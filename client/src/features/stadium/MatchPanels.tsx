// A match's panels: your hand, a card of yours read, the card in play (answering it, the bot answering yours, the reveal
// and its Why), the story so far, the result and its recap, and the quick emotes (the intro before kick-off is in
// MatchSkeleton.tsx, which shows it while the match is dealt). Match.tsx puts them on the screen and runs the match.
import { useEffect, useMemo, useRef, useState } from "react";
import { ANSWER_TIME, BOTS, STAR_LEVEL, plainText, roleOf, timeParts } from "@retainlearn/core";
import type { AnswerPick, Bot, MatchQuestion, MatchResult, MatchStart, PlayerCardView, Side } from "@retainlearn/core";
import { Button } from "#components/ui/Button.tsx";
import { Chip } from "#components/ui/Chip.tsx";
import { Icon } from "#components/ui/Icon.tsx";
import { Menu, MenuButton, MenuCheckbox, MenuSeparator } from "#components/ui/Menu.tsx";
import { RichText } from "#components/ui/RichText.tsx";
import { Why } from "#features/classes/Why.tsx";
import { whySource } from "#features/classes/why.ts";
import { useGetStudySetQuery } from "#features/classroom/classroomApi.ts";
import { cx } from "#utils/cx.ts";
import { plural } from "#utils/format.ts";
import { EMOTES, EMOTE_COOL_DOWN_MS } from "./botLines.ts";
import { CardDetails, PlayerCard, clip } from "./PlayerCard.tsx";
import { COST_COLOR, LETTERS, REASONS, focusOnMount } from "./stadiumView.ts";
import type { Shown } from "./stadiumView.ts";
import { AnswerButton, Answers, NextBar } from "./Turn.tsx";

// What happened on a turn, for the story so far and the recap.
export type Entry = { turn: number; by: Side; card: MatchQuestion | null; picked: AnswerPick; result: "pass" | "stop" | "goal"; points: number; shown: Shown[] };

const excerpt = (html: string, n: number) => clip(plainText(html), n);
// A match card as "Your card" shows it.
export const cardView = (c: MatchQuestion): PlayerCardView => {
  const time = timeParts(c);
  return { ...c, heldLevel: c.level, fading: c.fading ?? false, role: roleOf(c.cost), star: c.level >= STAR_LEVEL, difficulty: time.level, tagged: time.tagged, seconds: c.seconds };
};

// Your hand. On your turn: tap to read a card, tap again (or Play) to play it. On the bot's it's dimmed but readable,
// to plan the next. While a card is in play it shrinks to a strip you can tap to read a card, except while you answer.
export function Hand({
  hand,
  compact,
  inPlay,
  selected,
  myTurn,
  playable,
  locked,
  onTap,
  onRead,
}: {
  hand: MatchQuestion[];
  compact: boolean;
  inPlay: string | null;
  selected: string | null;
  myTurn: boolean;
  playable: ReadonlySet<string>;
  locked: boolean;
  onTap: (c: MatchQuestion) => void;
  onRead: (c: MatchQuestion) => void;
}) {
  if (compact) {
    return (
      <ul className={cx("mx-auto flex max-w-2xl gap-1.5 px-4 pt-1 transition-opacity", locked && "opacity-50")} aria-label="Your hand">
        {hand.map((c) =>
          c.id === inPlay ? (
            <li key={c.id} className="grid h-9 min-w-0 flex-1 place-items-center rounded-lg border border-dashed border-white/25 text-[11px] text-white/50">
              In play
            </li>
          ) : (
            <li key={c.id} className="min-w-0 flex-1">
              <button
                type="button"
                disabled={locked}
                onClick={() => onRead(c)}
                aria-label={`Read your card: ${excerpt(c.question, 80)}`}
                className="flex h-9 w-full items-center gap-1.5 rounded-lg bg-white/10 px-2 text-left text-[11px] enabled:hover:bg-white/20"
              >
                <span className="grid size-5 shrink-0 place-items-center rounded-full text-[10px] font-bold" style={{ background: COST_COLOR[c.cost] }}>
                  {c.cost}
                </span>
                <span className="truncate text-white/70">{excerpt(c.question, 48)}</span>
              </button>
            </li>
          ),
        )}
      </ul>
    );
  }
  return (
    <ul className="mx-auto flex max-w-2xl items-end justify-center gap-2 px-3 pt-1" aria-label="Your hand">
      {hand.map((c) => (
        <li key={c.id} className="w-1/4 max-w-[8.5rem]">
          <PlayerCard card={{ ...c, fading: c.fading ?? false }} size="hand" selected={c.id === selected} dim={!myTurn || !playable.has(c.id)} onClick={() => onTap(c)} />
        </li>
      ))}
    </ul>
  );
}

// Wide screens, between plays: the story of the match so far.
export function Idle({ log, botName, myTurn }: { log: Entry[]; botName: string; myTurn: boolean }) {
  const plays = log.toReversed();
  return (
    <div>
      <p className="text-sm font-semibold">{myTurn ? "Your turn: tap a card to read it, then play it." : `${botName} is choosing a card…`}</p>
      <h3 className="mt-4 text-xs font-semibold text-white/50">This match</h3>
      {plays.length ? (
        <ul className="mt-1.5 space-y-1.5 text-xs">
          {plays.map((l, i) => (
            <li key={i} className="flex items-center gap-2 rounded-xl bg-white/5 px-2.5 py-2">
              <span className={cx("shrink-0 rounded-full px-1.5 py-0.5 text-[10px] font-bold", l.result !== "goal" ? "bg-white/15" : l.by === "me" ? "bg-mint" : "bg-rose-500")}>
                {l.result === "pass" ? "Pass" : l.result === "goal" ? `Goal +${l.points}` : "Stop"}
              </span>
              <span className="shrink-0 text-white/55">{l.by === "me" ? "You" : botName}</span>
              <span className="min-w-0 flex-1 truncate text-white/80">{l.card ? excerpt(l.card.question, 70) : "passed for +1 energy"}</span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="mt-1 text-xs text-white/50">Nothing played yet.</p>
      )}
    </div>
  );
}

// One of your cards, read: its answer is yours to read.
export function Preview({ card, doubled, peek, myTurn, canPlay, energy }: { card: MatchQuestion; doubled: boolean; peek: boolean; myTurn: boolean; canPlay: boolean; energy: number }) {
  const { data: set } = useGetStudySetQuery(card.setId);
  return (
    <div className="motion-safe:animate-[kit-rise_0.2s_ease-out_both]">
      <p className="mb-2 text-xs text-white/60">
        Your card. Its answer is yours to read.
        {doubled && <strong className="text-bell"> Goals count double now: worth {card.power * 2}.</strong>}
      </p>
      <div className="text-ink">
        <CardDetails card={cardView(card)} set={set} reveal={peek} />
      </div>
      {!canPlay && <p className="mt-2 text-xs text-white/55">{myTurn ? `It needs ${card.cost} energy; you have ${energy}.` : "Wait for your turn to play it."}</p>}
    </div>
  );
}

export function PreviewActions({ card, myTurn, canPlay, peek, onPeek, onPlay, onPutBack }: { card: MatchQuestion; myTurn: boolean; canPlay: boolean; peek: boolean; onPeek: () => void; onPlay: () => void; onPutBack: () => void }) {
  // Play gets the focus, without scrolling the card out of view.
  const play = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (canPlay) play.current?.focus({ preventScroll: true });
  }, [card.id, canPlay]);
  return (
    <div className="flex flex-wrap items-center gap-2">
      <Button ref={play} tone="amber" disabled={!canPlay} onClick={onPlay}>
        {myTurn ? `Play for ${card.cost} energy` : "Your turn next"}
      </Button>
      <Button tone="dark" icon="eye" aria-pressed={peek} onClick={onPeek}>
        {peek ? "Hide answer" : "Show answer"}
      </Button>
      <Button tone="dark" className="ml-auto" onClick={onPutBack}>
        Put back
      </Button>
    </div>
  );
}

// The card in play: who sent it and what it's worth, the question and its answers. Answering yours (the bot's card),
// the bot answering yours (you can see which answer it's looking at, and show yourself the right one: it's your card),
// then the reveal: only the pick and the right answer stay up ("Show all" brings back the rest), and Why's first lines.
export function Question({
  entry,
  phase,
  botName,
  doubled,
  relaxed,
  looking,
  onAnswer,
  onWhy,
}: {
  entry: Entry;
  phase: "answer" | "reveal";
  botName: string;
  doubled: boolean;
  relaxed: boolean;
  looking: Exclude<AnswerPick, null> | null;
  onAnswer: (pick: Exclude<AnswerPick, null>) => void;
  onWhy: () => void;
}) {
  const [allShown, setAllShown] = useState(false);
  const [key, setKey] = useState(false);
  const card = entry.card;
  if (!card) return <p className="py-6 text-center text-lg font-semibold">{entry.by === "me" ? "You passed" : `${botName} passed`} (+1 energy)</p>;
  const reveal = phase === "reveal";
  const byMe = entry.by === "me";
  const answering = phase === "answer" && !byMe;
  const reason = !byMe && card.reason ? REASONS[card.reason] : null;
  const shown = reveal && !allShown ? entry.shown.filter((o) => o.pick === "answer" || o.pick === entry.picked) : entry.shown;
  const role = roleOf(card.cost);
  return (
    <div className="motion-safe:animate-[kit-rise_0.2s_ease-out_both]">
      <div className="mb-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-white/60">
        <span>{byMe ? `You sent a ${role} (a ${card.cost}-cost card)` : `${botName} sent a ${role} at you (a ${card.cost}-cost card)`}</span>
        {reason && <span className="rounded-full bg-white/10 px-2 py-0.5 font-semibold text-white/80">{reason.label}</span>}
        <span className="ml-auto flex items-center gap-1 font-semibold text-amber-200">
          <Icon name="ball" className="size-3.5" /> {byMe ? "+" : `${botName} +`}
          {card.power * (doubled ? 2 : 1)} if {byMe ? `${botName} misses` : "you miss"}
        </span>
      </div>
      {answering && <p className="mb-2 text-xs font-semibold text-bell">{relaxed ? `No clock: the ${role} waits at halfway until you answer.` : `Answer before the ${role} reaches your goal.`}</p>}
      <div className="rounded-3xl bg-surface p-4 text-ink shadow-2xl">
        <RichText html={card.question} className="text-base font-medium" />
        <Answers>
          {shown.map((o) => {
            const i = entry.shown.indexOf(o);
            const picked = reveal && o.pick === entry.picked;
            const right = reveal && o.pick === "answer";
            const wrong = picked && o.pick !== "answer";
            const looked = phase === "answer" && byMe && looking === o.pick;
            const keyed = key && phase === "answer" && byMe && o.pick === "answer";
            return (
              <AnswerButton
                key={String(o.pick)}
                index={i}
                html={o.html}
                look={right ? "right" : wrong ? "wrong" : keyed ? "keyed" : looked ? "looked" : reveal ? "faded" : "plain"}
                className={keyed && looked ? "ring-2 ring-brand/25" : undefined}
                disabled={!answering}
                onPick={() => onAnswer(o.pick)}
              >
                {picked && <span className="shrink-0 self-center rounded-full bg-night px-2 py-0.5 text-[10px] font-bold text-white">{byMe ? `${botName} picked` : "You picked"}</span>}
                {looked && <span className="shrink-0 self-center text-[10px] font-semibold text-brand-ink">{botName}?</span>}
                {keyed && <span className="shrink-0 self-center text-[10px] font-semibold text-mint-ink">Answer</span>}
                {right && !picked && <span className="sr-only">The right answer</span>}
              </AnswerButton>
            );
          })}
        </Answers>
        {phase === "answer" && byMe && (
          <Button tone="link" className="mt-2.5 inline-flex items-center gap-1.5 text-xs" onClick={() => setKey(!key)} aria-pressed={key}>
            <Icon name="eye" className="size-3.5" /> {key ? "Hide the answer" : "Show the answer (it's your card)"}
          </Button>
        )}
        {reveal && (entry.picked === null || shown.length < entry.shown.length) && (
          <div className="mt-2.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
            {entry.picked === null && <span className="font-semibold text-rose-ink">{byMe ? `${botName} ran out of time.` : "Time ran out."}</span>}
            {shown.length < entry.shown.length && (
              <Button tone="link" onClick={() => setAllShown(true)}>
                Show all {entry.shown.length} answers
              </Button>
            )}
          </div>
        )}
      </div>
      {reveal && <WhyTeaser entry={entry} card={card} onOpen={onWhy} />}
    </div>
  );
}

// The first lines of the why (its editors' explanation, else the part of its flashcard that answers it), right under
// the answer; the whole of it opens in a pop-up. For every question, yours too: seeing why the answer is right is the
// lesson, whoever answered.
function WhyTeaser({ entry, card, onOpen }: { entry: Entry; card: MatchQuestion; onOpen: () => void }) {
  const { data: set } = useGetStudySetQuery(card.setId);
  const source = useMemo(() => (set ? whySource(card, set.flashcards) : null), [set, card]);
  const explanation = plainText(card.explanation);
  const wrong = entry.result === "goal";
  const youMissed = wrong && entry.by !== "me";
  const letter = LETTERS[entry.shown.findIndex((o) => o.pick === "answer")];
  return (
    <button
      type="button"
      onClick={onOpen}
      className={cx("mt-3 w-full rounded-2xl p-3.5 text-left ring-1 transition-colors", youMissed ? "bg-amber-400/15 ring-amber-300/40 hover:bg-amber-400/25" : "bg-white/6 ring-white/10 hover:bg-white/10")}
    >
      <span className="flex items-center gap-2 text-xs font-semibold">
        <Icon name="review" className="size-3.5 text-bell" />
        <span className="min-w-0 truncate">
          {wrong ? `Why it's ${letter}` : "Why"}
          {source && !explanation && <span className="font-normal text-white/55">{`, flashcard ${source.index + 1}${source.passage.title ? `: ${source.passage.title}` : ""}`}</span>}
        </span>
      </span>
      <span className="mt-1 line-clamp-2 block text-sm text-white/80">{explanation || (source ? plainText(source.passage.html) : set ? "Nothing explains this question yet." : "…")}</span>
      <span className="mt-1.5 inline-flex items-center gap-1 text-xs font-semibold text-bell">
        Read why <Icon name="chevronRight" className="size-3.5" />
      </span>
    </button>
  );
}

// Under the card in play: your clock (and your one time-out), the bot thinking, or after the answer what came of it,
// Why?, Continue, and the countdown to the next turn ("Why? pauses it"). What came of it is said by a status that's in
// the page from the question on, empty until then, so it's read out as it comes (guide: toast).
export function QuestionFooter({
  entry,
  phase,
  botName,
  clock,
  timeOuts,
  thinkingSince,
  revealLeft,
  revealTotal,
  onTimeOut,
  onWhy,
  onContinue,
}: {
  entry: Entry;
  phase: "answer" | "reveal";
  botName: string;
  clock: { limit: number; left: number } | null;
  timeOuts: number;
  thinkingSince: number | null;
  revealLeft: number | null;
  revealTotal: number;
  onTimeOut: () => void;
  onWhy: () => void;
  onContinue: () => void;
}) {
  const byMe = entry.by === "me";
  const reveal = phase === "reveal";
  const chip = !reveal || !entry.card ? null : entry.result === "goal" ? (byMe ? `Goal! You +${entry.points}` : `Goal! ${botName} +${entry.points}`) : byMe ? `Stopped: ${botName} knew it` : "Stopped! +1 energy";
  return (
    <div>
      {!reveal ? (
        byMe ? (
          <Thinking name={botName} since={thinkingSince} />
        ) : clock ? (
          <Timer clock={clock} timeOuts={timeOuts} onTimeOut={onTimeOut} />
        ) : (
          <p className="pb-1 text-xs text-white/55">No clock in a relaxed match. Pick an answer, or press 1 to {entry.shown.length}.</p>
        )
      ) : (
        revealLeft != null && (
          <NextBar left={revealLeft} total={revealTotal}>
            Next turn in {revealLeft}s{entry.card ? ", Why? pauses it" : ""}
          </NextBar>
        )
      )}
      <div className="flex items-center gap-2.5">
        <span role="status" className={chip ? cx("truncate rounded-full px-3 py-1 text-sm font-bold", entry.result === "goal" ? (byMe ? "bg-mint" : "bg-rose-500") : "bg-sky-500") : "sr-only"}>
          {chip}
        </span>
        {reveal && entry.card && (
          <Button tone="dark" className="shrink-0" onClick={onWhy}>
            Why?
          </Button>
        )}
        {reveal && (
          <Button ref={focusOnMount} tone="surface" className="ml-auto shrink-0" onClick={onContinue}>
            Continue
          </Button>
        )}
      </div>
    </div>
  );
}

// How long the bot has been thinking.
function Thinking({ name, since }: { name: string; since: number | null }) {
  const [, tick] = useState(0);
  useEffect(() => {
    const t = setInterval(() => tick((n) => n + 1), 500);
    return () => clearInterval(t);
  }, []);
  const seconds = since ? Math.floor((performance.now() - since) / 1000) : 0;
  return (
    <div className="flex items-center gap-2 pb-1 text-sm text-white/65">
      <span className="size-2 rounded-full bg-bell motion-safe:animate-[kit-pulse_1s_ease-in-out_infinite]" /> {name} is thinking…
      <span className="ml-auto text-xs text-white/50 tabular-nums">{seconds}s</span>
    </div>
  );
}

// Your answer clock: the bar, the seconds left (said aloud at 10 and 5), and your one time-out.
function Timer({ clock, timeOuts, onTimeOut }: { clock: { limit: number; left: number }; timeOuts: number; onTimeOut: () => void }) {
  const low = clock.left <= 5;
  return (
    <div className="flex items-center gap-2.5 pb-1">
      <div className="h-2 flex-1 overflow-hidden rounded-full bg-white/15" aria-hidden="true">
        <div className={cx("h-full rounded-full transition-[width] duration-1000 ease-linear", low ? "bg-rose-500" : "bg-bell")} style={{ width: `${(clock.left / clock.limit) * 100}%` }} />
      </div>
      <span className={cx("w-9 text-right text-sm font-bold tabular-nums", low ? "text-rose-400" : "text-white/80")} aria-hidden="true">
        {clock.left}s
      </span>
      <span className="sr-only" aria-live="polite">
        {clock.left === 10 || clock.left === 5 ? `${clock.left} seconds left` : ""}
      </span>
      {timeOuts > 0 && (
        <Button tone="dark" size="sm" className="shrink-0" onClick={onTimeOut}>
          Time-out +{ANSWER_TIME.timeOut}s
        </Button>
      )}
    </div>
  );
}

// Quick emotes (as in Clash Royale): a few fixed reactions, a short cool-down, and the bot's can be muted. The kit's menu
// (guide: menu): the emotes are its commands, disabled while the last one cools down, and muting the bot is a check box.
export function EmoteMenu({ muted, onEmote, onMute }: { muted: boolean; onEmote: (text: string) => void; onMute: () => void }) {
  const [cool, setCool] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => void (timer.current && clearTimeout(timer.current)), []);
  const send = (text: string) => {
    if (cool) return;
    onEmote(text);
    setCool(true);
    timer.current = setTimeout(() => setCool(false), EMOTE_COOL_DOWN_MS);
  };
  return (
    <Menu
      label="Send a quick emote"
      trigger="😊"
      triggerClassName="grid size-10 place-items-center rounded-xl text-lg hover:bg-white/10 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white aria-expanded:bg-white/10"
    >
      {EMOTES.map((e) => (
        <MenuButton key={e} disabled={cool} onSelect={() => send(e)}>
          {e}
        </MenuButton>
      ))}
      <MenuSeparator />
      <MenuCheckbox checked={muted} onToggle={onMute}>
        Mute the bot
      </MenuCheckbox>
    </Menu>
  );
}

// The final whistle: who won and how, the score, trophies and XP (once the server has counted it), a skill earned or a
// bot unlocked, every question you were asked (open one: your pick, the answer and why), and the ones you played.
export function Result({
  log,
  winner,
  goldenGoal,
  points,
  bot,
  result,
  error,
  exam,
}: {
  log: Entry[];
  winner: Side | "draw" | null;
  goldenGoal: boolean;
  points: Record<Side, number>;
  bot: Bot;
  result: MatchResult | null;
  error: string | null;
  exam: MatchStart["exam"];
}) {
  const faced = log.filter((l) => l.by === "bot" && l.card);
  const played = log.filter((l) => l.by === "me" && l.card);
  const right = faced.filter((l) => l.result === "stop").length;
  return (
    <div className="rounded-3xl bg-surface p-4 text-ink motion-safe:animate-[kit-rise_0.3s_ease-out_both]">
      <div className="text-center" role="status">
        <p className="text-sm text-ink/65">
          {winner === "draw" ? "It's a draw" : winner === "me" ? "You won" : `${bot.name} won`}
          {goldenGoal && (winner === "draw" ? " after extra time" : " on a golden goal")}
        </p>
        <p className="font-display text-3xl font-semibold tabular-nums">
          {points.me} : {points.bot}
        </p>
        {result ? (
          <div className="mt-2 flex flex-wrap justify-center gap-2 text-sm">
            <span className="rounded-full bg-bell-wash px-2.5 py-1 font-semibold text-bell-ink">
              {result.trophies ? `${result.trophies.change > 0 ? "+" : ""}${result.trophies.change} trophies` : exam ? "No trophies in an exam" : "Relaxed: no trophies"}
            </span>
            <span className="rounded-full bg-brand/10 px-2.5 py-1 font-semibold text-brand-ink">+{result.xp} XP</span>
            {result.unlocked && <span className="rounded-full bg-mint-wash px-2.5 py-1 font-semibold text-mint-ink">{BOTS[result.unlocked].name} bot unlocked</span>}
          </div>
        ) : error ? (
          <p className="mt-2 rounded-xl bg-rose-wash px-3 py-2 text-sm text-rose-ink">{error}</p>
        ) : (
          <p className="mt-2 text-sm text-ink/65">Counting it…</p>
        )}
        {result?.skill && <p className="mt-2 rounded-xl bg-mint-wash px-3 py-2 text-sm font-semibold text-mint-ink">Skill earned: {result.skill.title}</p>}
      </div>

      <section className="mt-4">
        <h3 className="text-xs font-semibold text-ink/65">
          {bot.name} asked you {faced.length}: {right} right
        </h3>
        <ul className="mt-1.5 divide-y divide-ink/6 overflow-hidden rounded-2xl border border-ink/8">
          {faced.map((l, i) => (
            <Recap key={`${l.card?.id}-${i}`} entry={l} />
          ))}
        </ul>
        <p className="mt-1.5 text-xs text-ink/65">
          {faced.length > right ? "What you missed is on your list to go over, so your timetable brings it back. " : ""}
          {result?.earned ? `${plural(result.earned, "new player card")}.` : ""}
        </p>
      </section>

      {played.length > 0 && (
        <section className="mt-4">
          <h3 className="text-xs font-semibold text-ink/65">You played {played.length}</h3>
          <ul className="mt-1.5 space-y-1 text-sm">
            {played.map((l, i) => (
              <li key={`${l.card?.id}-${i}`} className="flex items-center gap-2">
                <span className={cx("shrink-0 rounded-full px-2 py-0.5 text-[11px] font-semibold", l.result === "goal" ? "bg-mint-wash text-mint-ink" : "bg-ink/5 text-ink/65")}>
                  {l.result === "goal" ? `Goal +${l.points}` : "Stopped"}
                </span>
                <span className="min-w-0 flex-1 truncate text-ink/75">{l.card && excerpt(l.card.question, 90)}</span>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}

// One question you were asked: what you picked, the answer, and why.
function Recap({ entry }: { entry: Entry }) {
  const [open, setOpen] = useState(false);
  const card = entry.card;
  const { data: set } = useGetStudySetQuery(card?.setId ?? "", { skip: !open || !card });
  if (!card) return null;
  const right = entry.result === "stop";
  const picked = entry.shown.find((o) => o.pick === entry.picked);
  const reason = card.reason ? REASONS[card.reason] : null;
  return (
    <li>
      <button type="button" className="flex w-full items-center gap-2.5 px-3 py-2.5 text-left hover:bg-ink/2" onClick={() => setOpen(!open)} aria-expanded={open}>
        <span className={cx("grid size-6 shrink-0 place-items-center rounded-full", right ? "bg-mint-wash text-mint-ink" : "bg-rose-wash text-rose-ink")}>
          <Icon name={right ? "check" : "x"} className="size-3.5" />
          <span className="sr-only">{right ? "Right" : "Missed"}</span>
        </span>
        <span className="min-w-0 flex-1 truncate text-sm">{excerpt(card.question, 90)}</span>
        {reason && <Chip tone={reason.tone}>{reason.label}</Chip>}
        <Icon name={open ? "chevronUp" : "chevronDown"} className="size-4 shrink-0 text-ink/40" />
      </button>
      {open && (
        <div className="space-y-2 px-3 pb-3">
          <RichText html={card.question} className="text-sm" />
          {!right && (
            <div className="rounded-xl bg-rose-wash px-3 py-2 text-sm">
              <span className="text-rose-ink">You picked: </span>
              {picked ? <RichText html={picked.html} className="inline text-sm [&>*]:inline" /> : "nothing: time ran out"}
            </div>
          )}
          <div className="rounded-xl bg-mint-wash px-3 py-2 text-sm">
            <span className="text-mint-ink">Answer: </span>
            <RichText html={card.answer} className="inline text-sm font-semibold [&>*]:inline" />
          </div>
          {set && <Why question={card} flashcards={set.flashcards} />}
        </div>
      )}
    </li>
  );
}
