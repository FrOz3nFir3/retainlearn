// Your coach on the 2D campus: a card with their face, which says when they have something to tell you; a tap on it, or
// arriving with news, brings their speech box. The box: who's talking, one line typed out as they say it (tap it for
// the whole line; at once with reduced motion), and what you can do: the line's action (or the tour's Next, or Thanks),
// "Later" (no coming over again today), and under the line everything else they have for you, each a named one-tap
// option, with "Change plans" (the days they come over, a break, another coach). Esc or a tap outside ends the talk.
// What you've heard, a day of Later, the tour and your plans are kept on your player (PATCH /api/campus/coach), so a
// refresh or another device doesn't bring them back.
import { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { coachVisits, dayAfter } from "@retainlearn/core";
import type { Campus, CoachPick, CoachPlan, Day } from "@retainlearn/core";
import { Button } from "#components/ui/Button.tsx";
import { Dialog } from "#components/ui/Dialog.tsx";
import { cx } from "#utils/cx.ts";
import { prefersReducedMotion } from "#utils/motion.ts";
import { useSaveCoachMutation } from "./campusApi.ts";
import { COACH_CARD } from "./CampusSkeleton.tsx";
import { coachChoices, coachFor, coachLines, isNews, PLAN_NOT_SAVED, planSaid } from "./coach.ts";
import type { Coach, CoachAct, CoachLine, PlanChange } from "./coach.ts";
import { BREAKS, CoachChoices, DaysPicker, EVERY_DAY } from "./CoachPlans.tsx";

type Who = { name: string; top: string };

// What the talk needs for "Change plans": your plan, today, how a change is kept (false: it wasn't), and showing a
// coach before you choose them (null: back to yours).
export type CoachPlans = { plan: CoachPlan; day: Day; onSave: (change: PlanChange) => Promise<boolean>; onPreview: (pick: CoachPick | null) => void };

// The coach's face: their initial on the colour of their training top (in dark ink: the tops are bright).
export function CoachFace({ who, className }: { who: Who; className?: string }) {
  return (
    <span aria-hidden="true" className={cx("grid size-11 shrink-0 place-items-center rounded-2xl font-display text-lg font-semibold text-night shadow-sm", className)} style={{ background: who.top }}>
      {who.name[0]}
    </span>
  );
}

// The coach on your campus: who they are, their lines, and the talk (open, which line, and what it does). comes: they
// have news for you, and today is a day they walk over (your plan: the days you picked, not on a break). On the 2D page
// they come by themselves, a moment after the page; on the 3D campus they walk over first (walksUp: the scene's coach
// opens the talk as they arrive, scene/People.tsx). Choosing another coach in the talk shows each one in their place
// until you choose (preview), then they're yours.
export function useCoach(campus: Campus, username: string | null, { walksUp = false } = {}) {
  const { pick, days, awayUntil } = campus.player.coach;
  const plan: CoachPlan = { days, awayUntil };
  const [preview, setPreview] = useState<CoachPick | null>(null);
  const who = coachFor(username, preview ?? pick);
  const lines = coachLines(campus, username);
  const headline = lines[0]?.key;
  const news = isNews(campus.player.coach.heard, campus.day, headline);
  const [talk, setTalk] = useState<{ index: number } | null>(null);
  const [save] = useSaveCoachMutation();

  const open = () => {
    setTalk({ index: 0 });
    if (headline) void save({ heard: `${campus.day}|${headline}` });
  };
  // Ending the talk: Later keeps the coach away for the rest of the day; the tour, once given, isn't given again, and
  // the news told after it has been heard (it's the first line from now on).
  const done = (later = false) => {
    const tour = lines.filter((l) => l.key.startsWith("tour:")).length;
    const news = tour && talk && talk.index >= tour ? lines[tour]?.key : undefined;
    setTalk(null);
    setPreview(null);
    const patch = {
      ...(later ? { quiet: campus.day } : {}),
      ...(campus.player.coach.toured ? {} : { toured: true as const }),
      ...(news ? { heard: `${campus.day}|${news}` } : {}),
    };
    if (Object.keys(patch).length) void save(patch);
  };
  const next = () => setTalk((t) => (t ? { index: t.index + 1 } : t));

  // Arriving with news, on a day they walk over and you haven't said Later: the coach comes over, a moment after the page.
  const comes = news && campus.player.coach.quiet !== campus.day && coachVisits(plan, campus.day) && !talk;
  useEffect(() => {
    if (!comes || walksUp) return;
    const timer = setTimeout(open, 600);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once per piece of news
  }, [comes, headline, walksUp]);

  const line = talk ? (lines[talk.index] ?? lines[0]) : null;
  const kept = (change: PlanChange) =>
    save(change)
      .unwrap()
      .then(
        () => true,
        () => false,
      );
  const plans: CoachPlans = { plan, day: campus.day, onSave: kept, onPreview: setPreview };
  return { who, lines, line, news, comes, open, done, next, plans };
}

// The card that brings the coach: a "!" when they have news.
export function CoachCard({ who, news, onTalk }: { who: Who; news: boolean; onTalk: () => void }) {
  return (
    <button
      type="button"
      onClick={onTalk}
      aria-label={news ? `Coach ${who.name} has news: talk` : `Talk to Coach ${who.name}`}
      className={cx(COACH_CARD, "cursor-pointer transition-transform hover:-translate-y-0.5 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-ink motion-reduce:hover:translate-y-0")}
    >
      <CoachFace who={who} />
      <span className="min-w-0 flex-1">
        <span className="block font-display text-lg font-semibold">Coach {who.name}</span>
        <span className="block truncate text-xs text-ink/65">{news ? "Has something to tell you" : "Tap to talk: what's on today"}</span>
      </span>
      {news && <span className="grid size-6 shrink-0 place-items-center rounded-full bg-bell text-xs font-bold text-night">!</span>}
    </button>
  );
}

const same = (a: CoachLine["act"], b: CoachLine["act"]) => !!a && !!b && a.to === b.to;

// "Change plans": a short talk of tapped replies (no typing). What's changing, then the days they come over (and
// "That's it"), how long a break is (or, on one, that you're back), or another coach (each shown in their place as you
// tap them, and yours with "Choose"); then what they say to it, and Thanks.
type Step = "menu" | "days" | "break" | "pick" | { said: string };
const ASKED = { menu: "Sure. What would you like to change?", days: "Which days should I come over?", break: "How long are you off?", pick: "Who would you like? Tap one to see them." };

// The speech box: the line, its options, Later, and the way forward. onGo: what an option does instead of opening its
// page at once, when it takes it on (the 3D campus walks you to a class's building first). plans: brings "Change plans".
type TalkProps = { who: Coach; line: CoachLine; lines: CoachLine[]; onNext: () => void; onDone: (later?: boolean) => void; onGo?: (act: CoachAct) => boolean; plans?: CoachPlans };
export function CoachTalk({ who, line, lines, onNext, onDone, onGo, plans }: TalkProps) {
  const navigate = useNavigate();
  const [step, setStep] = useState<Step | null>(null);
  const [days, setDays] = useState<number[]>([]);
  const [choices, setChoices] = useState<CoachPick[]>([]);
  const [picked, setPicked] = useState<CoachPick | null>(null);
  const said = step === null ? line.text : typeof step === "string" ? ASKED[step] : step.said;
  const typed = useTyped(said, step === null ? line.key : `plans:${typeof step === "string" ? step : "said"}`);
  const also = line.more ? [] : lines.filter((l) => l !== line && l.act && !l.more && !same(l.act, line.act)).slice(0, 3);
  const canChange = !!plans && !line.more;
  const go = (act: CoachAct) => {
    onDone();
    if (!onGo?.(act)) navigate(act.to, { state: { returnTo: "/" } });
  };

  // Each step starts on its first reply or choice (the dialog does this only as it opens).
  const body = useRef<HTMLDivElement>(null);
  useEffect(() => {
    body.current?.closest("dialog")?.querySelector<HTMLElement>("[data-autofocus], input")?.focus();
  }, [step]);
  // However the talk goes (the 3D campus stays up behind other pages, so going back in the browser ends it without
  // onDone), a coach being shown goes back to yours.
  const onPreview = plans?.onPreview;
  useEffect(() => () => onPreview?.(null), [onPreview]);

  // They answer at once (the change shows at once too); if it wasn't kept, that answer becomes saying so, unless the
  // talk has moved on.
  const change = (c: PlanChange) => {
    if (!plans) return;
    const answer = { said: planSaid(c, plans.plan.days) };
    void plans.onSave(c).then((kept) => {
      if (!kept) setStep((s) => (s === answer ? { said: PLAN_NOT_SAVED } : s));
    });
    if ("pick" in c) plans.onPreview(null);
    setStep(answer);
  };
  const back = () => {
    if (step === "pick") {
      plans?.onPreview(null);
      setPicked(null);
    }
    setStep(step === "menu" ? null : "menu");
  };
  const away = plans?.plan.awayUntil && plans.plan.awayUntil > plans.day;

  const footer =
    step === null ? (
      <>
        {(also.length > 0 || canChange) && (
          // The options have a row of their own above Later and the line's button (side by side, a wrapped row of them
          // would stretch those two).
          <div role="group" aria-label="Also" className="flex w-full min-w-0 flex-wrap items-center gap-1.5">
            <span className="text-[11px] font-semibold text-ink/65">Also</span>
            {also.map((l) => (
              <Button key={l.key} size="sm" icon={l.chip.icon} className="!rounded-full" title={l.text} onClick={() => l.act && go(l.act)}>
                {l.chip.label}
              </Button>
            ))}
            {canChange && (
              <Button size="sm" icon="calendar" className="!rounded-full" title="The days I come over, a break, or another coach" onClick={() => setStep("menu")}>
                Change plans
              </Button>
            )}
          </div>
        )}
        <Button title="I won't come over again today. Tap me any time" onClick={() => onDone(true)}>
          Later
        </Button>
        {/* One way forward: the tour's Next, the line's action, or (a line with nothing to do) Thanks. */}
        {line.more ? (
          <Button tone="primary" data-autofocus onClick={onNext}>
            {line.more}
          </Button>
        ) : line.act ? (
          <Button tone="primary" icon={line.chip.icon} data-autofocus onClick={() => line.act && go(line.act)}>
            {line.act.label}
          </Button>
        ) : (
          <Button tone="primary" data-autofocus onClick={() => onDone()}>
            Thanks
          </Button>
        )}
      </>
    ) : typeof step === "object" ? (
      <Button tone="primary" data-autofocus onClick={() => onDone()}>
        Thanks
      </Button>
    ) : (
      <>
        <Button icon="arrowLeft" className="mr-auto" onClick={back}>
          Back
        </Button>
        {step === "days" && (
          <Button tone="primary" onClick={() => change({ days })}>
            That's it
          </Button>
        )}
        {step === "pick" && (
          <Button tone="primary" disabled={!picked} onClick={() => picked && change({ pick: picked })}>
            {picked ? `Choose ${picked.name}` : "Choose"}
          </Button>
        )}
      </>
    );

  return (
    <Dialog title={`Coach ${who.name}`} onClose={() => onDone()} placement="bottom" footer={footer}>
      <div ref={body}>
        <div className="flex items-start gap-3">
          <CoachFace who={who} />
          <p className="min-h-[2.75rem] flex-1 text-[15px] leading-snug" onClick={typed.finish}>
            {/* Read out as each line or step comes (the box stays open: it isn't announced as a new dialog). */}
            <span className="sr-only" aria-live="polite">
              {said}
            </span>
            <span aria-hidden="true">{typed.text}</span>
          </p>
        </div>
        {plans && step === "menu" && (
          <div role="group" aria-label="Replies" className="mt-4 grid gap-2">
            <Button
              data-autofocus
              className="w-full !justify-start"
              onClick={() => {
                setDays([...(plans.plan.days ?? EVERY_DAY)]);
                setStep("days");
              }}
            >
              Come on different days
            </Button>
            {away ? (
              <Button className="w-full !justify-start" onClick={() => change({ awayUntil: null })}>
                I'm back
              </Button>
            ) : (
              <Button className="w-full !justify-start" onClick={() => setStep("break")}>
                I'm taking a break
              </Button>
            )}
            <Button
              className="w-full !justify-start"
              onClick={() => {
                setChoices(coachChoices(who, Math.random));
                setStep("pick");
              }}
            >
              I'd like a new coach
            </Button>
          </div>
        )}
        {plans && step === "days" && <DaysPicker legend="Days I come over" value={days} onChange={setDays} className="mt-4" />}
        {plans && step === "break" && (
          <div role="group" aria-label="How long" className="mt-4 flex flex-wrap gap-2">
            {BREAKS.map(([n, label], i) => (
              <Button key={n} data-autofocus={i === 0 || undefined} onClick={() => change({ awayUntil: dayAfter(plans.day, n) })}>
                {label}
              </Button>
            ))}
          </div>
        )}
        {plans && step === "pick" && (
          <div className="mt-4">
            <CoachChoices
              legend="Coaches to choose from"
              choices={choices}
              value={picked?.name ?? null}
              onChange={(pick) => {
                setPicked(pick);
                plans.onPreview(pick);
              }}
              face={(pick) => <CoachFace who={pick} />}
            />
          </div>
        )}
      </div>
    </Dialog>
  );
}

// A line typed out as it's said, about 70 characters a second; finish() shows it all. At once with reduced motion.
function useTyped(text: string, key: string) {
  const [n, setN] = useState(() => (prefersReducedMotion() ? text.length : 0));
  useEffect(() => {
    if (prefersReducedMotion()) return setN(text.length);
    setN(0);
    const start = performance.now();
    let frame = 0;
    const step = (t: number) => {
      const k = Math.min(text.length, Math.floor(((t - start) / 1000) * 70));
      setN(k);
      if (k < text.length) frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, [key, text]);
  return { text: text.slice(0, n), finish: () => setN(text.length) };
}
