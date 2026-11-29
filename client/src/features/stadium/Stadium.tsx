// The stadium (/stadium, PLAN 5.3, the prototype's screens/arena/Stadium.jsx): what you play on is chosen once, in the
// "Questions from" bar at the top, for both tabs; it's remembered for next time (and your other devices), and a link
// (?subject=…&topic=…, with &set= or &path=) chooses for you. Play: Up next (the match to play, or what you need
// first), today's penalties and training (or your cards), and the bots of the topic's ladder. Player cards: yours in
// what you play on. In 3D, a panel over the campus (D-20), as the paths list.
// Fixed from the prototype: the bots are met once a visit (switching tabs drew new ones), and a link naming only a
// topic keeps your study set or path in it (it reset them).
import { useEffect, useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { BOTS, BOT_LEVELS, MATCH, PENALTIES, READY, TEMPERAMENTS, arenaKey, isUnlocked, matchReadiness, meetBots, newSeed, unlockedBy } from "@retainlearn/core";
import type { Bot } from "@retainlearn/core";
import { useSession } from "#app/session.ts";
import { Button, buttonClass } from "#components/ui/Button.tsx";
import { Chip } from "#components/ui/Chip.tsx";
import { Empty } from "#components/ui/Empty.tsx";
import { Icon } from "#components/ui/Icon.tsx";
import type { IconName } from "#components/ui/Icon.tsx";
import { Page } from "#components/ui/Page.tsx";
import { TabPanel, Tabs, useTabsId } from "#components/ui/Tabs.tsx";
import { browserTimeZone } from "#features/campus/campusApi.ts";
import { useWorld } from "#features/campus/view.ts";
import { classPath, setPath } from "#features/classes/modes.ts";
import { cx } from "#utils/cx.ts";
import { matchHref, penaltiesHref, stadiumHref, trainingHref } from "./addresses.ts";
import type { StadiumPlace } from "./addresses.ts";
import { ScopePicker } from "./ScopePicker.tsx";
import { StadiumCards } from "./StadiumCards.tsx";
import { initials, scopeIn } from "./stadiumView.ts";
import type { Scope } from "./stadiumView.ts";
import { ROW, ROWS, SCOPE_BAR, SCOPE_MARK, STADIUM_DESCRIPTION, STADIUM_TITLE, STADIUM_WIDTH, StadiumSkeleton, TILE, TILES, UP_NEXT } from "./StadiumSkeleton.tsx";
import { useGetStadiumQuery, useSaveStadiumChoiceMutation } from "./stadiumApi.ts";

const plural = (n: number, word: string) => `${n.toLocaleString("en")} ${word}${n === 1 ? "" : "s"}`;

type Tab = "play" | "cards";

export default function Stadium() {
  const [params, setParams] = useSearchParams();
  const signedIn = useSession() === "in";
  const tz = browserTimeZone();
  const subject = params.get("subject");
  const topic = params.get("topic");
  const hub = useGetStadiumQuery({ tz, subject, topic });
  const [saveChoice] = useSaveStadiumChoiceMutation();
  const world = useWorld();
  const overWorld = world.shown && world.view.kind === "stadium";
  const tabsId = useTabsId();
  const tab: Tab = params.get("tab") === "cards" ? "cards" : "play";
  const [picking, setPicking] = useState(false);
  // The bots you'd meet at each level this visit: a name, colour and temperament each, from one seed (no name twice).
  const [seed] = useState(() => newSeed());
  const bots = useMemo(() => meetBots(seed), [seed]);

  const data = hub.data;
  const arena = data?.arenas.find((a) => a.key === data.chosen) ?? null;
  // What it's on within the topic: the address's study set or path when it names this topic (all of it: &all=1), else
  // (a link naming only the topic, or none) the one you chose last there.
  const inLast = arena && data?.last && arenaKey(data.last.subject, data.last.topic) === arena.key ? data.last : null;
  const named = Boolean(subject && topic && arena && arenaKey(subject, topic) === arena.key);
  const explicit = named && (params.has("set") || params.has("path") || params.has("all"));
  const pick = explicit ? { set: params.get("set"), path: params.get("path") } : { set: inLast?.set ?? null, path: inLast?.path ?? null };
  const scope = arena ? scopeIn(arena, pick) : null;

  // Remembered: what's on the page, once it isn't what was remembered.
  const shownKey = scope ? `${scope.arena.key}|${scope.set?._id ?? ""}|${scope.path?._id ?? ""}` : null;
  const lastKey = data?.last ? `${arenaKey(data.last.subject, data.last.topic)}|${data.last.set ?? ""}|${data.last.path ?? ""}` : null;
  useEffect(() => {
    if (!signedIn || !scope || shownKey === lastKey) return;
    void saveChoice({ tz, subject: scope.place.subject, topic: scope.place.topic, ...(scope.place.set ? { set: scope.place.set } : {}), ...(scope.place.path ? { path: scope.place.path } : {}) });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once each time what's shown changes
  }, [signedIn, shownKey, lastKey]);

  if (!data) {
    if (hub.isError) {
      return (
        <Page title={STADIUM_TITLE.title} eyebrow={STADIUM_TITLE.eyebrow} back={overWorld ? "/" : false} description={STADIUM_DESCRIPTION} width={STADIUM_WIDTH} panel={overWorld ? "side" : undefined}>
          <Empty icon="swords" title="The stadium didn't load" body="Check your connection, then try again." action={<Button tone="primary" onClick={() => void hub.refetch()}>Try again</Button>} />
        </Page>
      );
    }
    return <StadiumSkeleton />;
  }

  // Chosen in the picker: its topic, and all of it or a study set or path in it (in the address, the history kept clean).
  const choose = (place: StadiumPlace) => {
    const next = new URLSearchParams({ subject: place.subject, topic: place.topic });
    if (place.set) next.set("set", place.set);
    else if (place.path) next.set("path", place.path);
    else next.set("all", "1");
    if (tab === "cards") next.set("tab", "cards");
    setParams(next, { replace: true });
    setPicking(false);
  };
  const setTab = (value: Tab) => {
    const next = new URLSearchParams(params);
    if (value === "cards") next.set("tab", "cards");
    else next.delete("tab");
    next.delete("page");
    setParams(next, { replace: true });
  };

  return (
    <Page
      title={STADIUM_TITLE.title}
      eyebrow={STADIUM_TITLE.eyebrow}
      back={overWorld ? "/" : false}
      description={STADIUM_DESCRIPTION}
      width={STADIUM_WIDTH}
      panel={overWorld ? "side" : undefined}
      actions={
        arena && (
          <Chip tone="bell">
            <Icon name="trophy" className="size-3.5" />
            <span className="sr-only">Trophies in {arena.topic}:</span> {arena.trophies}
          </Chip>
        )
      }
    >
      {!arena || !scope ? (
        <Empty icon="swords" title="No topics to play in yet" body="A topic opens here once its study sets have quiz questions. Add quizzes to a study set and its topic comes to the stadium." />
      ) : (
        <>
          <QuestionsFrom scope={scope} onChange={() => setPicking(true)} />
          <div className="mt-2">
            <Tabs
              label="The stadium"
              idBase={tabsId}
              value={tab}
              onChange={setTab}
              tabs={[
                { value: "play", label: "Play" },
                { value: "cards", label: "Player cards", count: scope.view.cards },
              ]}
            />
          </div>
          <TabPanel idBase={tabsId} value={tab}>
            <div className="pt-4">{tab === "play" ? <Play scope={scope} bots={bots} seed={seed} signedIn={signedIn} onCards={() => setTab("cards")} /> : <StadiumCards scope={scope} />}</div>
          </TabPanel>
          {picking && <ScopePicker arenas={data.arenas} scope={scope} onPick={choose} onClose={() => setPicking(false)} />}
        </>
      )}
    </Page>
  );
}

// What the page is on, and the one place to change it. The topic is what's played; its subject the line under.
function QuestionsFrom({ scope, onChange }: { scope: Scope; onChange: () => void }) {
  const { arena } = scope;
  const what = scope.set || scope.path ? `${arena.topic}: ${scope.name}` : `All of ${arena.topic}`;
  const line = arena.questions < READY.arena ? `${arena.questions} of ${READY.arena} questions so far` : `faced ${scope.view.answered} of ${plural(scope.view.questions, "question")}`;
  return (
    <button type="button" onClick={onChange} aria-label={`Questions from ${what}. Change`} className={cx(SCOPE_BAR, "transition-colors hover:border-brand/40 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand")}>
      <span className={SCOPE_MARK} aria-hidden="true">
        {initials(arena.topic)}
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-[11px] font-semibold text-ink/50">Questions from</span>
        <span className="flex min-w-0 items-center gap-1.5 font-semibold">
          {scope.path && <Icon name="path" className="size-3.5 shrink-0 text-brand" />}
          <span className="truncate">{what}</span>
        </span>
        <span className="block truncate text-xs text-ink/55">{`${arena.subject}, ${line}`}</span>
      </span>
      <span className="flex shrink-0 items-center gap-1 text-sm font-semibold text-brand">
        Change <Icon name="chevronDown" className="size-4" />
      </span>
    </button>
  );
}

type Next = { icon: IconName; label: string; note: string; to: string; state?: object };

// Play: Up next (as in a classroom: the match to play next, the first bot you haven't beaten from the Rookie up, or what
// you need before you can play), the daily penalties and training (your fading cards; with none, your cards), then the
// topic's bots.
function Play({ scope, bots, seed, signedIn, onCards }: { scope: Scope; bots: Record<(typeof BOT_LEVELS)[number], Bot>; seed: string; signedIn: boolean; onCards: () => void }) {
  const { arena } = scope;
  const here = stadiumHref(scope.place);
  const narrowed = Boolean(scope.set || scope.path);
  const readiness = matchReadiness({ arena: arena.questions, scope: narrowed ? scope.view.questions : null, cards: arena.cards });
  const canPlay = signedIn && readiness.kind === "ready";
  // Where to earn cards or add questions: the study set you play on, else the topic's with the most questions you
  // haven't answered.
  const learnIn = scope.set ?? arena.sets.toSorted((a, b) => b.questions - b.answered - (a.questions - a.answered))[0];
  const beaten = (level: Bot["level"]) => arena.beaten.includes(level);
  const rival = bots[BOT_LEVELS.find((level) => isUnlocked(level, arena.beaten) && !beaten(level)) ?? "master"];
  const next: Next =
    readiness.kind === "questions"
      ? {
          icon: "plus",
          label: learnIn ? `Add quizzes to ${learnIn.title}` : `Add quizzes in ${arena.topic}`,
          note: `Matches need ${readiness.needs} questions here, so they stay varied. There are ${readiness.has}.`,
          to: learnIn ? `${setPath(learnIn._id)}/edit` : here,
        }
      : !signedIn
        ? { icon: "user", label: "Sign in to play", note: "Your cards come from the questions you've answered.", to: "/sign-in", state: { returnTo: here } }
        : readiness.kind === "cards"
          ? {
              icon: "quiz",
              label: learnIn ? `Take a quiz in ${learnIn.title}` : `Take a quiz in ${arena.topic}`,
              note: `A match deals you ${MATCH.deck} cards; you have ${arena.cards} in ${arena.topic}. Each right answer is one.`,
              to: learnIn ? classPath(learnIn._id, "quiz") : here,
              state: { returnTo: here },
            }
          : { icon: "swords", label: `Play ${rival.name}`, note: `${BOTS[rival.level].name} bot, questions from ${scope.name}`, to: matchHref(scope.place, { level: rival.level, seed }) };
  const fading = scope.view.fading;
  const daily = arena.penalties;

  return (
    <div className="space-y-4">
      <Link to={next.to} state={next.state} aria-label={`Up next: ${next.label}`} className={UP_NEXT}>
        <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-white/15">
          <Icon name={next.icon} className="size-5" />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block text-[11px] font-semibold text-white/70">Up next</span>
          <span className="block text-[15px] leading-tight">{next.label}</span>
          <span className="block text-xs font-medium text-white/75">{next.note}</span>
        </span>
        <Icon name="chevronRight" className="size-5 shrink-0" />
      </Link>

      <div className={TILES}>
        <Tile
          icon="ball"
          label="Daily penalties"
          note={
            daily
              ? `Done today: ${daily.goals.filter(Boolean).length} of ${daily.goals.length} scored, ${daily.score} points`
              : arena.listed < READY.penalties
                ? `They need ${READY.penalties} questions in the topic's listed study sets`
                : `${PENALTIES.count} ${arena.topic} penalties, the same for everyone today. One try`
          }
          to={arena.listed >= READY.penalties ? penaltiesHref(scope.place) : null}
        />
        {signedIn && fading > 0 ? (
          <Tile icon="clock" label="Training" note={`${plural(fading, "fading card")}: train ${fading === 1 ? "it" : "them"} back to full strength`} to={trainingHref(scope.place)} />
        ) : (
          <Tile icon="cards" label="Your cards" note={!signedIn ? "Sign in to collect them" : scope.view.cards ? `${scope.view.cards} here, all at full strength` : "Each quiz question you get right is one"} onClick={onCards} />
        )}
      </div>

      {arena.questions >= READY.arena && (
        <section aria-labelledby="stadium-opponents">
          <h2 id="stadium-opponents" className="mb-1.5 text-xs font-semibold text-ink/50">
            Opponents in {arena.topic}
          </h2>
          <ul className={ROWS}>
            {BOT_LEVELS.map((level) => {
              const bot = bots[level];
              const open = isUnlocked(level, arena.beaten);
              const isNext = canPlay && bot === rival;
              const before = unlockedBy(level);
              return (
                <li key={level} className={cx(ROW, isNext && "bg-brand/5")}>
                  <span className="grid size-9 shrink-0 place-items-center rounded-full text-white" style={{ background: open ? bot.color : "#B8BBD4" }} aria-hidden="true">
                    <Icon name="bot" className="size-4" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-x-1.5">
                      <span className="text-sm font-semibold">{bot.name}</span>
                      <span className="text-xs text-ink/50">{BOTS[level].name} bot</span>
                      {isNext && <span className="rounded-full bg-brand/10 px-1.5 py-0.5 text-[10px] font-bold text-brand">Up next</span>}
                      {beaten(level) && <Chip tone="mint">Beaten</Chip>}
                    </div>
                    <p className="text-xs text-pretty text-ink/55">{open ? `${BOTS[level].blurb} ${TEMPERAMENTS[bot.temperament].blurb}` : `Beat the ${before ? BOTS[before].name : ""} bot to unlock`}</p>
                  </div>
                  {open ? (
                    canPlay ? (
                      <Link to={matchHref(scope.place, { level, seed })} aria-label={`Play ${bot.name}, the ${BOTS[level].name} bot`} className={cx(buttonClass("quiet", "sm"), "shrink-0")}>
                        Play
                      </Link>
                    ) : (
                      <span className={cx(buttonClass("quiet", "sm"), "shrink-0 opacity-45")} aria-hidden="true">
                        Play
                      </span>
                    )
                  ) : (
                    <span className="shrink-0 text-ink/35">
                      <Icon name="lock" className="size-4" />
                      <span className="sr-only">Locked</span>
                    </span>
                  )}
                </li>
              );
            })}
          </ul>
          <p className="mt-2 text-[11px] leading-relaxed text-pretty text-ink/45">
            Opponents ask what you missed and what's fading first, then what you've faced least, so nothing repeats until you've faced the rest. Bots are always labelled as bots; live players arrive once enough people are
            online.
          </p>
        </section>
      )}
    </div>
  );
}

// The other things to do here, as the classroom's buttons under its Up next: a link, a button, or neither (not yet).
function Tile({ icon, label, note, to, onClick }: { icon: IconName; label: string; note: string; to?: string | null; onClick?: () => void }) {
  const inside = (
    <>
      <Icon name={icon} className="size-4.5" />
      <span className="text-[13px] leading-tight">{label}</span>
      <span className="text-[11px] font-medium text-ink/50">{note}</span>
    </>
  );
  if (onClick) {
    return (
      <button type="button" onClick={onClick} className={TILE}>
        {inside}
      </button>
    );
  }
  return to ? (
    <Link to={to} className={TILE}>
      {inside}
    </Link>
  ) : (
    <div aria-disabled="true" className={cx(TILE, "cursor-not-allowed opacity-45")}>
      {inside}
    </div>
  );
}
