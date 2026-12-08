// Training (/stadium/training, PLAN 5.3b, the prototype's Training.jsx), full screen: your fading player cards, back to
// full strength. A card fades when you haven't answered it for a while, and plays a level weaker in matches; answering
// it again is what brings it back. A session is your fading cards in what you play on (the stadium's "Questions
// from"), up to 10, the longest-forgotten first, fixed when it starts, in an empty stadium where each card's player
// takes on a drill. Right, and the card is back to full strength (and up a level); a miss leaves it fading, on your list
// to go over. No clock and no score: that's a match and the daily penalties. Each answer is saved as it's given,
// numbered within the session, so one sent twice counts once; the next card comes by itself once the drill has played
// out (4 s after a right answer, 8 after a miss, to read the answer; Why? holds it). On the 3D pitch where the stadium
// is played in 3D (the squad in training bibs on the touchline, each card's player on its drill, its role over it),
// else on a flat one.
import { useEffect, useEffectEvent, useMemo, useRef, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { playerCardStats } from "@retainlearn/core";
import type { PlayerCardView } from "@retainlearn/core";
import { problemOf } from "#api/problem.ts";
import { useSession } from "#app/session.ts";
import { Icon } from "#components/ui/Icon.tsx";
import { RichText } from "#components/ui/RichText.tsx";
import { browserTimeZone, useToday } from "#features/campus/campusApi.ts";
import { cx } from "#utils/cx.ts";
import { stadiumHref, trainingHref } from "./addresses.ts";
import type { StadiumPlace } from "./addresses.ts";
import { YOUR_COLOR } from "./Board.tsx";
import { FrameMessage, MatchFrame } from "./MatchSkeleton.tsx";
import { FlatPitch, NextButton } from "./PenaltiesSkeleton.tsx";
import { TurnPitch } from "./Pitch3d.tsx";
import { PlayerCard } from "./PlayerCard.tsx";
import type { SceneStage } from "./scene/PitchScene.tsx";
import { useGetTrainingQuery, useSaveTrainingMutation } from "./stadiumApi.ts";
import { COST_COLOR, LETTERS, shuffledAnswers } from "./stadiumView.ts";
import type { Shown } from "./stadiumView.ts";
import { START, Squad, TrainingIntro, TrainingLayout, TrainingSkeleton } from "./TrainingSkeleton.tsx";
import { WhyDialog } from "./WhyDialog.tsx";

// The drills: one a card at random, never the same twice in a row, as a real session mixes them.
const DRILLS = {
  dribble: { name: "Cone dribble", miss: "Lost it on a cone!" },
  gates: { name: "Passing gate", miss: "Hit the gate!" },
  juggle: { name: "Keepy-uppies", miss: "Dropped it!" },
  target: { name: "Target practice", miss: "Missed the target!" },
} as const;
type Drill = keyof typeof DRILLS;
function drillsFor(n: number): Drill[] {
  const kinds = Object.keys(DRILLS) as Drill[];
  const out: Drill[] = [];
  for (let i = 0; i < n; i++) {
    const open = kinds.filter((k) => k !== out[i - 1]);
    out.push(open[Math.floor(Math.random() * open.length)] ?? "dribble");
  }
  return out;
}
// The next card comes by itself this many seconds after a right answer, or after a miss (the answer to read).
const WAIT = { right: 4, miss: 8 };
const COACH_COLOR = "#0EA5A4"; // the empty goal's net, on the 3D pitch
// An answer not saved is sent again after these pauses (the same number, so it counts once).
const RETRY_MS = [0, 1_000, 3_000, 10_000];

type Item = { card: PlayerCardView; options: Shown[]; drill: Drill };
// after: the card as it is now (once saved); problem: it couldn't be saved.
type Answer = { pick: Shown["pick"]; correct: boolean; after: PlayerCardView | null; problem: string | null };
const newSessionKey = () => `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;

// A new address (another topic, set or path) starts a new session.
export default function Training() {
  const [params] = useSearchParams();
  return <Session key={params.toString()} />;
}

function Session() {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const tz = browserTimeZone();
  const when = useToday();
  const session = useSession();
  const place: StadiumPlace = { subject: params.get("subject") ?? "", topic: params.get("topic") ?? "", set: params.get("set"), path: params.get("path") };
  const asked = Boolean(place.subject && place.topic);
  // Fresh each time it opens: a card trained last time isn't fading now.
  const view = useGetTrainingQuery({ tz, ...place }, { skip: session !== "in" || !asked, refetchOnMountOrArgChange: true });
  const [save] = useSaveTrainingMutation();
  const back = stadiumHref(asked ? place : null);
  const [key] = useState(newSessionKey);

  const preview = useMemo<Item[]>(() => {
    const cards = view.data?.cards ?? [];
    const drills = drillsFor(cards.length);
    return cards.map((card, i) => ({ card, options: shuffledAnswers(card), drill: drills[i] ?? "dribble" }));
  }, [view.data]);
  const [run, setRun] = useState<Item[] | null>(null); // the session's cards, fixed when it starts
  const items = run ?? preview;
  const [index, setIndex] = useState(0);
  const [answers, setAnswers] = useState<Answer[]>([]);
  const [done, setDone] = useState(false);
  const [next, setNext] = useState<number | null>(null);
  const [why, setWhy] = useState(false);
  const shownAt = useRef(0);
  const current = items[index];
  const mine = answers[index];
  const playing = run !== null && !done;
  const restored = answers.filter((a) => a.correct).length;

  // Each answer saved as it's given; tried again after a pause if it didn't get through, not if it was turned away.
  const send = async (i: number, card: PlayerCardView, correct: boolean, ms: number) => {
    const note = (change: Partial<Answer>) => setAnswers((all) => all.map((a, j) => (j === i ? { ...a, ...change } : a)));
    for (const pause of RETRY_MS) {
      if (pause) await new Promise((resolve) => setTimeout(resolve, pause));
      try {
        const saved = await save({ tz, session: key, seq: i + 1, answers: [{ setId: card.setId, questionId: card._id, correct, ms }] }).unwrap();
        const progress = saved.questions[card._id];
        note({ after: progress ? { ...card, ...playerCardStats(card, progress, when) } : null, problem: null });
        return;
      } catch (e) {
        const status = (e as { status?: unknown } | null)?.status;
        if (typeof status === "number" && status < 500) return note({ problem: problemOf(e, "This answer wasn't saved.") });
      }
    }
    note({ problem: "This answer wasn't saved: check your connection." });
  };
  // The card on its drill, for the 3D pitch: from when it showed, and how it went. landed: the last one the pitch has
  // shown the end of (counting from 1), so the call waits for the drill in 3D.
  const [stage, setStage] = useState<SceneStage | null>(null);
  const [landed, setLanded] = useState(0);
  const called = Boolean(mine) && landed > index;
  const show = (i: number, item: Item | undefined) => {
    const at = performance.now();
    shownAt.current = at;
    if (item) setStage({ id: i + 1, by: "me", cost: item.card.cost, level: item.card.level, power: item.card.power, start: at, end: null, drill: item.drill });
  };
  const pick = (o: Shown) => {
    if (!playing || !current || mine) return;
    const correct = o.pick === "answer";
    const ms = Math.round(performance.now() - shownAt.current);
    setAnswers((all) => (all.length > index ? all : [...all, { pick: o.pick, correct, after: null, problem: null }]));
    setStage((st) => (st && st.id === index + 1 && !st.resolvedAt ? { ...st, result: correct ? "goal" : "stop", resolvedAt: performance.now() } : st));
    void send(index, current.card, correct, ms);
  };
  // A card's drill played out on the pitch (the flat one at once; in 3D once it's come off or not): the call, and the
  // next card comes by itself a few seconds later.
  const land = (id: number) => {
    const answer = answers[id - 1];
    if (!answer) return;
    setLanded(id);
    setNext(answer.correct ? WAIT.right : WAIT.miss);
  };
  const goOn = () => {
    setNext(null);
    setWhy(false);
    if (index + 1 >= items.length) return setDone(true);
    setIndex(index + 1);
    show(index + 1, items[index + 1]);
  };
  const start = () => {
    setRun(preview);
    show(0, preview[0]);
  };
  // The squad on the touchline, for the 3D pitch: each card's player, in a training bib until it's back to full strength.
  const squad = useMemo(() => items.map((it, i) => ({ id: it.card._id, cost: it.card.cost, number: 2 + ((i * 7) % 23), restored: answers[i]?.correct === true })), [items, answers]);

  // Drill done: the next card (or the end) a few seconds later, held while Why? is open.
  const goOnNow = useEffectEvent(goOn);
  useEffect(() => {
    if (next == null || why) return;
    if (next <= 0) return goOnNow();
    const t = setTimeout(() => setNext((n) => (n == null ? n : n - 1)), 1000);
    return () => clearTimeout(t);
  }, [next, why]);
  // Keys: 1 to 4 (or A to D) pick an answer; Enter, after the drill, for the next (a focused button takes its own).
  const onKey = useEffectEvent((e: KeyboardEvent) => {
    const target = e.target as Element | null;
    if (why || e.metaKey || e.ctrlKey || e.altKey || target?.closest("input, textarea, select, [contenteditable]")) return;
    if (!mine) {
      const n = /^[1-9]$/.test(e.key) ? Number(e.key) - 1 : LETTERS.indexOf(e.key.toUpperCase());
      const option = n >= 0 ? current?.options[n] : undefined;
      if (option) pick(option);
    } else if (e.key === "Enter" && called && !target?.closest("button, a")) goOn();
  });
  useEffect(() => {
    if (!playing) return;
    const listen = (e: KeyboardEvent) => onKey(e);
    window.addEventListener("keydown", listen);
    return () => window.removeEventListener("keydown", listen);
  }, [playing]);

  // ---------- The screen ----------
  const backLink = (
    <Link to={back} className="ml-auto rounded-xl bg-surface px-4 py-2 text-sm font-semibold text-ink">
      Back to the stadium
    </Link>
  );
  if (session === "out" || !asked || view.isError) {
    const why =
      session === "out"
        ? "Training brings your own fading player cards back to full strength: sign in to train yours."
        : view.isError
          ? problemOf(view.error, "Your fading cards didn't load. Check your connection, then try again.")
          : "Choose a topic in the stadium first.";
    return <FrameMessage title="Training" message={why} back={back} backLabel="Back to the stadium" signIn={session === "out" ? trainingHref(place) : null} />;
  }
  if (session === "checking" || !view.data) return <TrainingSkeleton />;

  // What it's on, by name (a server from before the name, while a release is going out: the address's topic).
  const scope = view.data.scope ?? { subject: place.subject, topic: place.topic, set: null, path: null };
  const on = scope.set?.title ?? scope.path?.title ?? null;
  let body: React.ReactNode;
  let footer: React.ReactNode;
  if (!items.length) {
    body = (
      <div className="py-6 text-center">
        <Icon name="check" className="mx-auto size-8 text-mint" />
        <h2 className="mt-2 font-semibold">Nothing is fading in {on ?? scope.topic}</h2>
        <p className="mt-1 text-sm text-white/60">Every card plays at full strength. Cards fade when you haven't answered them for a while.</p>
      </div>
    );
    footer = <div className="flex">{backLink}</div>;
  } else if (done) {
    body = (
      <div>
        <div className="text-center" role="status">
          <p className="text-xs text-white/55">Training done</p>
          <h2 className="font-display text-3xl font-semibold">
            {restored} of {items.length} back to full strength
          </h2>
          <p className="mt-1 text-sm text-white/65">
            {restored === items.length ? "Your whole squad plays at full strength again." : `${items.length - restored} still fading: they're on your list to go over, and you can train them again.`}
          </p>
        </div>
        <ul className="kit-deal mt-4 grid grid-cols-3 justify-items-center gap-2 sm:grid-cols-4" aria-label="Your cards now">
          {items.map((it, i) => (
            <li key={it.card._id}>
              <PlayerCard card={answers[i]?.after ?? it.card} size="mini" dim={!answers[i]?.correct} />
            </li>
          ))}
        </ul>
      </div>
    );
    footer = <div className="flex">{backLink}</div>;
  } else if (!run || !current) {
    const more = view.data.fading - items.length;
    body = (
      <TrainingIntro
        topic={scope.topic}
        count={items.length}
        squad={
          <>
            <Squad cards={items.map((it) => it.card)} answers={answers} now={null} />
            {more > 0 && <p className="mt-2 text-xs text-white/55">{more === 1 ? "1 more is fading" : `${more} more are fading`}: train again after these to bring them back too.</p>}
          </>
        }
      />
    );
    footer = <StartButton onStart={start} />;
  } else {
    const { card } = current;
    body = (
      <div key={index} className="motion-safe:animate-[kit-rise_0.2s_ease-out_both]">
        <div className="mb-2 flex items-center gap-2 text-xs text-white/60">
          <span className="font-semibold text-white">
            Card {index + 1} of {items.length}
          </span>
          <span className="rounded-full bg-white/10 px-2 py-0.5 font-semibold text-white/80">{DRILLS[current.drill].name}</span>
          <span className="ml-auto">{restored} back to full strength</span>
        </div>
        <Squad cards={items.map((it) => it.card)} answers={answers} now={index} />
        {/* The card in one line, not a whole card: a long question needs the room. */}
        <p className={cx("mt-2.5 flex items-center gap-2 rounded-xl px-2.5 py-1.5 text-xs", !mine ? "bg-amber-400/10 text-amber-100" : mine.problem ? "bg-rose-400/15 text-rose-100" : mine.correct ? "bg-emerald-400/15 text-emerald-100" : "bg-rose-400/15 text-rose-100")}>
          <span className="shrink-0 rounded-md px-1.5 py-0.5 font-bold text-white" style={{ background: COST_COLOR[card.cost] }}>
            {card.cost} {card.role}
          </span>
          <span className="min-w-0 truncate">
            {!mine ? (
              <>
                <Icon name="clock" className="mr-1 inline size-3.5 align-[-2px]" />
                Fading: worth {card.power} for now. Answer right to bring it back.
              </>
            ) : mine.problem ? (
              mine.problem
            ) : mine.correct ? (
              <>
                <strong>Back to full strength</strong>
                {mine.after ? `: worth ${mine.after.power}${mine.after.heldLevel > card.heldLevel ? `, up a level (${card.heldLevel} to ${mine.after.heldLevel})` : ""}.` : "."}
              </>
            ) : (
              <>
                <strong>Still fading</strong>
                {mine.after && mine.after.heldLevel < card.heldLevel ? `: down to level ${mine.after.heldLevel}` : ""}. It's on your list to go over.
              </>
            )}
          </span>
        </p>
        <div className="mt-3 rounded-3xl bg-surface p-4 text-ink shadow-2xl">
          <RichText html={card.question} className="text-base font-medium" />
          <div className="mt-3 grid gap-2" role="group" aria-label="Answers">
            {current.options.map((o, i) => {
              const right = Boolean(mine) && o.pick === "answer";
              const wrong = mine?.pick === o.pick && o.pick !== "answer";
              return (
                <button
                  key={String(o.pick)}
                  type="button"
                  disabled={Boolean(mine)}
                  onClick={() => pick(o)}
                  className={cx(
                    "flex items-start gap-2.5 rounded-2xl border px-3.5 py-2.5 text-left text-sm transition-colors",
                    right ? "border-mint/60 bg-mint-wash" : wrong ? "border-rose-400 bg-rose-wash" : mine ? "border-ink/5 opacity-50" : "border-ink/10 enabled:hover:border-brand/60",
                  )}
                >
                  <span className={cx("mt-px grid size-6 shrink-0 place-items-center rounded-md text-[11px] font-bold", right ? "bg-mint text-white" : wrong ? "bg-rose-500 text-white" : "bg-ink/6 text-ink/55")} aria-hidden="true">
                    {LETTERS[i]}
                  </span>
                  <RichText html={o.html} className="min-w-0 flex-1 text-sm" />
                  {right && <span className="sr-only">The right answer</span>}
                  {wrong && <span className="sr-only">Your answer</span>}
                </button>
              );
            })}
          </div>
        </div>
      </div>
    );
    footer = !mine ? (
      <p className="pb-1 text-xs text-white/55">No clock: take your time. Pick an answer, or press 1 to {Math.min(current.options.length, 9)}.</p>
    ) : (
      <div>
        {next != null && (
          <div className="mb-2 flex items-center gap-2 text-[11px] text-white/55">
            <div className="h-1 flex-1 overflow-hidden rounded-full bg-white/10" aria-hidden="true">
              <div className="h-full rounded-full bg-white/45 transition-[width] duration-1000 ease-linear" style={{ width: `${(next / (mine.correct ? WAIT.right : WAIT.miss)) * 100}%` }} />
            </div>
            <span className="shrink-0 tabular-nums">{why ? "Waiting while you read" : `${index + 1 < items.length ? "Next card" : "The end"} in ${next}s, Why? holds it`}</span>
          </div>
        )}
        <div className="flex items-center gap-2.5">
          {/* There from the answer on, out of sight until the drill's done, so the call is read out as it comes. */}
          <span role="status" className={called ? cx("truncate rounded-full px-3 py-1 text-sm font-bold", mine.correct ? "bg-mint" : "bg-rose-500") : "sr-only"}>
            {called && (mine.correct ? "Card back to full strength" : `${DRILLS[current.drill].miss} Still fading`)}
          </span>
          <button type="button" className="shrink-0 rounded-lg bg-white/10 px-3 py-1.5 text-sm font-semibold hover:bg-white/20" onClick={() => setWhy(true)}>
            Why?
          </button>
          <NextButton onNext={called ? goOn : null}>{index + 1 < items.length ? "Next card" : "Finish"}</NextButton>
        </div>
      </div>
    );
  }

  return (
    <MatchFrame>
      <TrainingLayout
        topic={scope.topic}
        on={on}
        onBack={() => navigate(back)}
        pitch={
          <TurnPitch
            mode="training"
            stage={playing ? stage : null}
            label={current?.card.role ?? ""}
            flat={<FlatPitch call={playing && mine ? (mine.correct ? "goal" : "save") : null} />}
            banner={
              playing &&
              mine &&
              current && (
                <div key={index} className="pointer-events-none absolute inset-x-0 top-[14%] grid place-items-center">
                  <span className={cx("rounded-2xl px-5 py-2 font-display text-3xl font-bold shadow-xl motion-safe:animate-[kit-land_0.4s_ease-out_both]", mine.correct ? "bg-mint text-white" : "bg-white text-night")}>
                    {mine.correct ? "Back to full strength!" : DRILLS[current.drill].miss}
                  </span>
                </div>
              )
            }
            results={answers.map((a) => a.correct)}
            score={(counted) => ({ left: "RESTORED", right: "TO GO", me: counted.filter(Boolean).length, bot: items.length - counted.length, sub: `TRAINING: ${scope.topic.toUpperCase()}` })}
            team={{ me: YOUR_COLOR, bot: COACH_COLOR }}
            keeper="Coach"
            winner={done && items.length > 0 && restored === items.length ? "me" : null}
            squad={squad}
            onLand={land}
          />
        }
        body={body}
        bodyKey={`${Boolean(run)}-${index}-${done}`}
        footer={footer}
      />
      {why && current && mine && (
        <WhyDialog
          question={current.card}
          right={mine.correct}
          picked={current.options.find((o) => o.pick === mine.pick)?.html ?? null}
          who="You"
          paused={next != null}
          waits="Training waits while you read"
          back="Back to training"
          onClose={() => setWhy(false)}
          onContinue={called ? goOn : null}
        />
      )}
    </MatchFrame>
  );
}

function StartButton({ onStart }: { onStart: () => void }) {
  const ref = useRef<HTMLButtonElement>(null);
  useEffect(() => ref.current?.focus({ preventScroll: true }), []);
  return (
    <div className="flex">
      <button ref={ref} type="button" className={START} onClick={onStart}>
        <Icon name="ball" className="size-4" /> Start training
      </button>
    </div>
  );
}

