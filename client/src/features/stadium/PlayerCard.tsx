// A player card, laid out like a playing card: the band says what it plays as on the pitch, in its cost's
// colour, with its energy cost on the coin (and a clock while it's fading: only the band greys, so the question stays
// readable); then the topic it's from and as much of the question as fits, its last line fading out; at its foot what
// a goal from it is worth and how well you know it (level pips, and a gold star from level 4). The same card
// everywhere: a quiz's "New card!", a quiz's end, your hand in a match and your cards. It holds up at 6rem wide (its
// own width decides, a container query). Read in full in "Your card" (CardDialog). The levels it shows are the ones it
// plays at.
import { useMemo, useState } from "react";
import type { ReactNode } from "react";
import { DIFFICULTY, STAR_LEVEL, plainText, roleOf } from "@retainlearn/core";
import type { PlayerCardView, StudySetContent } from "@retainlearn/core";
import { Button } from "#components/ui/Button.tsx";
import { Chip } from "#components/ui/Chip.tsx";
import { Dialog } from "#components/ui/Dialog.tsx";
import { Icon } from "#components/ui/Icon.tsx";
import { RichText } from "#components/ui/RichText.tsx";
import { Why } from "#features/classes/Why.tsx";
import { useGetStudySetQuery } from "#features/classroom/classroomApi.ts";
import { cx } from "#utils/cx.ts";
import { COST_COLOR, LETTERS } from "./stadiumView.ts";

// Each cost's deeper colour, for the band and the topic line; and its topic line's colour on the dark theme's cards
// (the deep ones are too dark there): each 4.5:1 or more on its card.
const COST_DEEP = ["", "#475569", "#0F766E", "#3730A3", "#6D3FB8"] as const;
const COST_LIGHT = ["", "#CBD5E1", "#5EEAD4", "#A5B4FC", "#C4B5FD"] as const;
const colorOf = (cost: number) => COST_COLOR[cost] ?? COST_COLOR[2];
const deepOf = (cost: number) => COST_DEEP[cost] ?? COST_DEEP[2];
const topicColorOf = (cost: number) => `light-dark(${deepOf(cost)}, ${COST_LIGHT[cost] ?? COST_LIGHT[2]})`;

// Cut at a whole word, so a card never ends mid-word ("what is the fina…"). The text is short (n characters at most).
export const clip = (text: string, n: number): string => (text.length > n ? `${text.slice(0, n).replace(/\s+\S*$/, "")}…` : text);

// What a card's face needs: its stats, its topic line and its question.
export type PlayerCardFace = Pick<PlayerCardView, "cost" | "level" | "power" | "fading" | "topic" | "question">;

const SIZES = {
  card: "h-36 w-28 sm:h-40 sm:w-32", // a card on its own: your cards, a quiz's end
  hand: "h-32 w-full sm:h-36", // in your hand, a grid column wide
  mini: "h-32 w-24", // a quiz's "New card!"
} as const;

const Star = ({ className }: { className?: string }) => (
  <svg viewBox="0 0 24 24" className={className} fill="currentColor" aria-hidden="true">
    <path d="M12 2.8l2.8 5.9 6.4.8-4.7 4.4 1.2 6.3L12 17.1l-5.7 3.1 1.2-6.3-4.7-4.4 6.4-.8z" />
  </svg>
);

type Props = {
  card: PlayerCardFace;
  size?: keyof typeof SIZES;
  selected?: boolean; // the one picked, raised and ringed
  dim?: boolean; // can't be played now, but can still be read
  disabled?: boolean;
  onClick?: () => void; // a card to tap: a button (to read it, or to play it), else a card on show
  label?: string; // a name of its own, for a card in a list that says more
};
export function PlayerCard({ card, size = "card", selected = false, dim = false, disabled = false, onClick, label }: Props) {
  const color = colorOf(card.cost);
  const deep = deepOf(card.cost);
  const star = card.level >= STAR_LEVEL;
  const role = roleOf(card.cost);
  const text = plainText(card.question);
  const name =
    label ?? `${role} card: ${clip(text, 80)}. Costs ${card.cost} energy, a goal is worth ${card.power}, level ${card.level} of 5${star ? ", gold star" : ""}${card.fading ? ", fading" : ""}`;
  const face: ReactNode = (
    <>
      <span className={cx("flex items-center gap-1.5 px-1.5 py-1 text-white", card.fading && "saturate-[0.3]")} style={{ background: `linear-gradient(135deg, ${deep} 50%, ${color})` }}>
        <span className="grid size-4.5 shrink-0 place-items-center rounded-full bg-white text-[10px] font-extrabold shadow-sm" style={{ color: deep }} aria-hidden="true">
          {card.cost}
        </span>
        <span className="min-w-0 flex-1 truncate text-[10.5px] font-bold">{role}</span>
        {card.fading && <Icon name="clock" className="size-3.5 shrink-0 text-amber-200" />}
      </span>
      <span className="flex min-h-0 flex-1 flex-col px-2 pt-1 pb-1.5">
        {card.topic && (
          <span className="truncate text-[10px] font-semibold" style={{ color: topicColorOf(card.cost) }}>
            {card.topic}
          </span>
        )}
        {/* As much of the question as the card has room for, its last line fading out (guide: teaser): an ellipsis
            cut words in half, and a fixed number of lines got sliced by the foot on a phone. */}
        <span className="mt-0.5 min-h-0 flex-1 overflow-clip text-[11px] leading-snug text-ink/85 [mask-image:linear-gradient(to_top,transparent,black_1lh)]">{clip(text, 160)}</span>
        <span className="mt-auto flex items-center justify-between gap-1 pt-1">
          <span className="flex items-center gap-0.5 text-[11px] font-bold text-bell-ink">
            <Icon name="ball" className="size-3.5" />
            {card.power}
          </span>
          <span className="flex items-center gap-1">
            <span className="flex gap-0.5">
              {Array.from({ length: 5 }, (_, i) => (
                <span key={i} className={cx("size-1.5 rounded-full", i < card.level ? star && "bg-bell" : "bg-ink/15")} style={i < card.level && !star ? { background: color } : undefined} />
              ))}
            </span>
            {star ? (
              <Star className="size-3 text-bell" />
            ) : (
              // The word goes on the narrowest cards (a quiz's "New card!"); the pips still show the level.
              <span className="text-[9px] font-bold whitespace-nowrap text-ink/65 @max-[6.75rem]:hidden">Lv {card.level}</span>
            )}
          </span>
        </span>
      </span>
    </>
  );
  const shape = cx(
    "@container relative flex shrink-0 flex-col overflow-hidden rounded-2xl border-2 bg-surface text-left shadow-[0_10px_24px_-12px_rgb(30_27_75/0.5)] select-none",
    SIZES[size],
    selected && "-translate-y-2 ring-4 ring-bell",
    dim && !selected && "opacity-55",
  );
  const border = { borderColor: star ? "var(--color-bell)" : color };
  if (!onClick) {
    return (
      <article aria-label={name} className={shape} style={border}>
        {face}
      </article>
    );
  }
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      aria-pressed={selected || undefined}
      aria-label={name}
      className={cx(shape, "transition-transform focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-ink motion-safe:enabled:hover:-translate-y-1.5 disabled:cursor-not-allowed disabled:opacity-45")}
      style={border}
    >
      {face}
    </button>
  );
}

// The answers in an order of their own for each card, never giving away which is right: the right one ("answer") and
// the wrong ones by number.
const hash = (s: string) => [...s].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7);
export function shownAnswers(card: Pick<PlayerCardView, "_id" | "answer" | "wrongAnswers">): { pick: "answer" | number; text: string }[] {
  return [{ pick: "answer" as const, text: card.answer }, ...card.wrongAnswers.map((text, i) => ({ pick: i, text }))].sort((a, b) => hash(`${card._id}${a.pick}`) - hash(`${card._id}${b.pick}`));
}

// Where a card comes from: its set, and the flashcard its question is linked to (a flashcard can have several
// questions, and each one you get right is a player card).
function Source({ card, set }: { card: PlayerCardView; set: StudySetContent | undefined }) {
  const index = set && card.flashcardId ? set.flashcards.findIndex((f) => f._id === card.flashcardId) : -1;
  const siblings = index >= 0 && set ? set.questions.filter((q) => q.flashcardId === card.flashcardId).length : 0;
  return (
    <p className="mt-2 text-xs text-ink/65">
      {set ? `${set.topic} › ${set.subtopic}` : card.subtopic}
      {set &&
        (index >= 0 ? (
          <>
            {", "}
            <span className="font-semibold text-ink/65">flashcard {index + 1}</span>
            {siblings > 1 ? `, one of its ${siblings} questions` : ", its only question"}
          </>
        ) : (
          ", not linked to a flashcard yet"
        ))}
    </p>
  );
}

// A card read in full: its stats, where it comes from, the question and its answers as an opponent sees them, and
// (reveal) which one is right.
export function CardDetails({ card, set, reveal = false }: { card: PlayerCardView; set: StudySetContent | undefined; reveal?: boolean }) {
  const answers = useMemo(() => shownAnswers(card), [card]);
  return (
    <div className="rounded-2xl border border-ink/8 bg-surface p-4">
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-semibold text-white" style={{ background: colorOf(card.cost) }}>
          {card.cost} energy
        </span>
        <Chip tone="bell">
          <Icon name="ball" className="size-3" /> worth {card.power}
        </Chip>
        <Chip>
          Plays as {card.role}
          {card.star && <Star className="size-3 text-bell" />}
        </Chip>
        {card.heldLevel > 0 && <Chip tone="bell">Level {card.level} of 5</Chip>}
        {card.fading && <Chip tone="orange">Fading</Chip>}
        <Chip>
          <Icon name="clock" className="size-3" /> {DIFFICULTY[card.difficulty].label}
          {card.tagged ? "" : " (estimated)"}, {card.seconds} s
        </Chip>
      </div>
      <Source card={card} set={set} />
      <RichText html={card.question} className="mt-1 text-[15px] font-medium" />
      <ul className="mt-3 grid gap-1.5">
        {answers.map((a, i) => {
          const right = reveal && a.pick === "answer";
          return (
            <li key={String(a.pick)} className={cx("flex items-start gap-2.5 rounded-xl border px-3 py-2", right ? "border-mint/50 bg-mint-wash" : "border-ink/10")}>
              <span className={cx("mt-px grid size-5 shrink-0 place-items-center rounded-md text-[10px] font-bold", right ? "bg-mint text-white" : "bg-ink/6 text-ink/65")} aria-hidden="true">
                {LETTERS[i]}
              </span>
              <RichText html={a.text} className="min-w-0 flex-1 text-sm" />
              {right && (
                <span className="flex items-center gap-1 text-xs font-semibold text-mint-ink">
                  <Icon name="check" className="size-4 shrink-0" />
                  Right answer
                </span>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}

// Flashcard → questions → player cards, for anyone wondering what a card is. Folded away: the cards say what they play
// as and their level, so this is for whoever asks.
export function HowCardsWork({ className }: { className?: string }) {
  return (
    <details className={cx("group rounded-2xl bg-ink/3 px-3 py-2 text-xs leading-relaxed text-ink/65", className)}>
      <summary className="flex cursor-pointer list-none items-center gap-1.5 font-semibold text-ink/75 [&::-webkit-details-marker]:hidden">
        <Icon name="cards" className="size-3.5" /> How player cards work
        <Icon name="chevronDown" className="ml-auto size-3.5 transition-transform group-open:rotate-180" />
      </summary>
      <div className="mt-2 flex flex-wrap items-center gap-1.5 text-ink/80">
        <Chip>
          <Icon name="review" className="size-3" /> Flashcard
        </Chip>
        <Icon name="chevronRight" className="size-3.5 text-ink/35" />
        <Chip>
          <Icon name="quiz" className="size-3" /> 1 or more questions
        </Chip>
        <Icon name="chevronRight" className="size-3.5 text-ink/35" />
        <Chip tone="brand">
          <Icon name="cards" className="size-3" /> a player card for each you get right
        </Chip>
      </div>
      <p className="mt-1.5">
        A flashcard is what you study. Authors write quiz questions for it and link them, and one flashcard can have several. Every question you answer right becomes a player card. Links, difficulty and recall points are
        set by people; the app only suggests.
      </p>
      <p className="mt-1.5">
        In a match a card plays as a footballer set by its cost, the same in every topic: 1 Winger, 2 Runner, 3 Captain, 4 Star Striker. A harder question is a bigger player whose goal is worth more, and a card you know well
        (level 4+) gets a gold star.
      </p>
    </details>
  );
}

// Reading one of your cards outside a match: the question, the answer on request, and why (from its set, read when the
// dialog opens). actions: buttons of the dialog's own (its study set, say).
export function CardDialog({ card, onClose, actions }: { card: PlayerCardView; onClose: () => void; actions?: ReactNode }) {
  const [reveal, setReveal] = useState(false);
  const { data: set } = useGetStudySetQuery(card.setId);
  const question = set?.questions.find((q) => q._id === card._id);
  return (
    <Dialog
      title="Your card"
      eyebrow="Read it, check the answer, then see where it comes from"
      onClose={onClose}
      footer={
        <>
          <Button className="mr-auto" icon="eye" aria-pressed={reveal} onClick={() => setReveal(!reveal)}>
            {reveal ? "Hide answer" : "Show answer"}
          </Button>
          {actions}
        </>
      }
    >
      <CardDetails card={card} set={set} reveal={reveal} />
      {reveal && set && question && <Why question={question} flashcards={set.flashcards} className="mt-3 rounded-2xl border border-ink/8 bg-surface p-4" />}
    </Dialog>
  );
}
