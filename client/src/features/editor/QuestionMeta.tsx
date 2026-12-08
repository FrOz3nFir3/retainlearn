// Small pieces the quiz question screens share (the prototype's QuizMeta): whether a question has a "why" (the flashcard
// that teaches it, or an explanation) for the people who miss it, its difficulty and answer time as a chip and in words,
// and the flashcards most likely to teach it, linked with one tap.
import { ANSWER_TIME, DIFFICULTY, WEAK_MATCH, timeParts } from "@retainlearn/core";
import type { Difficulty, QuestionContent } from "@retainlearn/core";
import { Chip } from "#components/ui/Chip.tsx";
import type { ChipTone } from "#components/ui/Chip.tsx";
import { Icon } from "#components/ui/Icon.tsx";
import { cx } from "#utils/cx.ts";
import { plural } from "#utils/format.ts";
import { textOf } from "#utils/safeHtml.ts";
import { isBlank } from "./shared.ts";

// linked: the linked flashcard's place (-1: none, or one that isn't in the set: missing).
export type Why = { linked: number; missing: boolean; explained: boolean; has: boolean };
export function whyOf(question: { flashcardId: string | null; explanation: string }, flashcards: readonly { _id: string }[]): Why {
  const linked = question.flashcardId ? flashcards.findIndex((f) => f._id === question.flashcardId) : -1;
  const explained = !isBlank(question.explanation);
  return { linked, missing: !!question.flashcardId && linked < 0, explained, has: linked >= 0 || explained };
}

const TONE: Record<Difficulty, ChipTone> = { easy: "mint", medium: "bell", hard: "rose" };

// A difficulty an editor picked is a solid chip; the estimate (Auto) a dashed one. On hover, which it is, in words.
export function DifficultyChip({ question }: { question: QuestionContent }) {
  const t = timeParts(question);
  const name = DIFFICULTY[t.level].label;
  return t.tagged ? (
    <span title={`Tagged ${name.toLowerCase()} by an editor. ${t.seconds} s to answer in matches.`} className="inline-flex">
      <Chip tone={TONE[t.level]}>
        <Icon name="clock" className="size-3" /> {name}, {t.seconds} s<span className="sr-only"> to answer in matches</span>
      </Chip>
    </span>
  ) : (
    <span title={`Difficulty estimated from the content. ${t.seconds} s to answer in matches. Set a difficulty to override.`} className="inline-flex">
      {/* Dashed as an outline, not a border: every chip stays one height, as the skeleton's rows are. */}
      <Chip className="!bg-transparent outline-1 -outline-offset-1 outline-ink/25 outline-dashed">
        <Icon name="clock" className="size-3" /> Auto: {name}, {t.seconds} s<span className="sr-only"> to answer in matches</span>
      </Chip>
    </span>
  );
}

// "15 s to think, 12 s to read, 15 s to trace 6 lines of code, 3 s for the options, rounded up".
export function timeText(t: ReturnType<typeof timeParts>): string {
  const bits = [`${t.parts.think} s to think`];
  if (t.parts.read) bits.push(`${t.parts.read} s to read`);
  if (t.lines) bits.push(`${t.parts.code} s to ${t.trace ? "trace" : "read"} ${plural(t.lines, "line")} of code`);
  bits.push(`${t.parts.options} s for the options`);
  const raw = t.parts.think + t.parts.read + t.parts.code + t.parts.options;
  if (raw < ANSWER_TIME.min) bits.push(`raised to the ${ANSWER_TIME.min} s minimum`);
  else if (raw > ANSWER_TIME.max) bits.push(`kept to the ${ANSWER_TIME.max} s most`);
  else if (t.seconds > raw) bits.push("rounded up");
  return bits.join(", ");
}

// Up to three likely flashcards, best first (core's closestFlashcards), each a toggle: value is the one linked.
type Props = {
  picks: readonly { index: number; score: number }[];
  flashcards: readonly { _id: string; question: string }[];
  value: string | null;
  onPick: (id: string) => void;
};
export function LinkPicks({ picks, flashcards, value, onPick }: Props) {
  const weak = (picks[0]?.score ?? 1) < WEAK_MATCH;
  return (
    <ul className="space-y-1.5">
      {weak && <li className="text-xs text-orange-ink">No flashcard covers this well. Pick the closest anyway, or write an explanation instead.</li>}
      {picks.map((p, i) => {
        const flashcard = flashcards[p.index];
        if (!flashcard) return null;
        const chosen = value === flashcard._id;
        return (
          <li key={flashcard._id}>
            <button
              type="button"
              aria-pressed={chosen}
              onClick={() => onPick(flashcard._id)}
              className={cx(
                "flex min-h-11 w-full cursor-pointer items-start gap-2.5 rounded-xl border px-3 py-2 text-left text-sm transition-colors focus-visible:outline-2 focus-visible:outline-brand",
                chosen ? "border-brand bg-brand/[0.06]" : "border-ink/10 bg-surface hover:border-brand/50 hover:bg-brand/[0.03]",
              )}
            >
              <span aria-hidden="true" className="grid size-7 shrink-0 place-items-center rounded-lg bg-brand/10 text-xs font-bold text-brand tabular-nums">
                {p.index + 1}
              </span>
              <span className="min-w-0 flex-1">
                <span className="flex flex-wrap items-center gap-1.5 text-[11px] text-ink/50">
                  {i === 0 && <Chip tone={weak ? "orange" : "brand"}>{weak ? "Closest" : "Best match"}</Chip>}
                  Flashcard {p.index + 1}
                </span>
                <span className="mt-0.5 line-clamp-2 font-medium">{textOf(flashcard.question) || "No question yet"}</span>
              </span>
              <span aria-hidden="true" className="flex shrink-0 items-center gap-1 self-center text-xs font-semibold text-brand">
                {chosen ? (
                  <>
                    <Icon name="check" className="size-4" /> Linked
                  </>
                ) : (
                  "Link"
                )}
              </span>
            </button>
          </li>
        );
      })}
    </ul>
  );
}
