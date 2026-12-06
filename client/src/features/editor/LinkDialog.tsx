// The quiz questions with no "why", on one screen (PLAN 14.14, point 3; the prototype's WhySuggestions): each with the
// flashcards most likely to teach it (why.ts's closestFlashcards, from the words they share), linked with one tap, or
// every one still unlinked to its best match at once, to check after. The list stays as it opened, so a question you
// just linked keeps its place, with its link. Links go into your changes like any other edit.
import { useMemo, useState } from "react";
import { Button } from "#components/ui/Button.tsx";
import { Dialog } from "#components/ui/Dialog.tsx";
import { Icon } from "#components/ui/Icon.tsx";
import { WEAK_MATCH, closestFlashcards } from "#features/classes/why.ts";
import { plural } from "#utils/format.ts";
import { textOf } from "#utils/safeHtml.ts";
import { editItem } from "./draft.ts";
import { LinkPicks, whyOf } from "./QuestionMeta.tsx";
import type { Draft } from "./useDraft.ts";

type Props = {
  draft: Draft;
  ids: readonly string[];
  eyebrow: string;
  // Opens the question itself, to write its explanation.
  onExplain: (id: string) => void;
  onClose: () => void;
};

export function LinkDialog({ draft, ids, eyebrow, onExplain, onClose }: Props) {
  const [list] = useState(ids);
  const [said, setSaid] = useState("");
  const set = draft.draft;
  const items = useMemo(
    () =>
      list.flatMap((id) => {
        const index = set.questions.findIndex((q) => q._id === id);
        const question = set.questions[index];
        return question ? [{ question, index }] : [];
      }),
    [list, set.questions],
  );
  const picks = useMemo(() => new Map(items.map(({ question }) => [question._id, closestFlashcards(question, set.flashcards, 3)])), [items, set.flashcards]);
  // The unlinked ones whose best match is close enough to guess.
  const best = items.flatMap(({ question }) => {
    const top = picks.get(question._id)?.[0];
    const flashcard = top && top.score >= WEAK_MATCH ? set.flashcards[top.index] : undefined;
    return !question.flashcardId && flashcard ? [{ id: question._id, flashcardId: flashcard._id }] : [];
  });

  const link = (id: string, flashcardId: string | null) => draft.edit((d) => editItem(d, "question", id, { flashcardId }));
  const linkBest = () => {
    draft.edit((d) => best.reduce((next, b) => editItem(next, "question", b.id, { flashcardId: b.flashcardId }), d));
    setSaid(`Linked ${plural(best.length, "quiz question")} to their best match. Check each one.`);
  };

  return (
    <Dialog
      title={`Quiz questions with no "why"`}
      eyebrow={eyebrow}
      onClose={onClose}
      wide
      footer={
        <Button tone="primary" onClick={onClose}>
          Done
        </Button>
      }
    >
      <div className="space-y-3 text-sm">
        <p className="text-ink/65">
          Pick the flashcard that teaches each question: people who miss it are shown that flashcard. The suggestions come from the words they share, so check each one.
        </p>
        {!set.flashcards.length && <p className="rounded-xl bg-orange-wash px-3 py-2 text-orange-ink">This set has no flashcards yet. Add them first, or write an explanation for each question.</p>}
        {best.length > 1 && (
          <div className="flex flex-wrap items-center gap-2">
            <Button size="sm" icon="sparkle" onClick={linkBest}>
              Link each to its best match ({best.length})
            </Button>
            <span className="text-xs text-ink/55">Only the unlinked ones, with a close match.</span>
          </div>
        )}
        <p role="status" className="text-xs font-semibold text-mint-ink empty:hidden">
          {said}
        </p>
        {!items.length && <p className="text-ink/50">These quiz questions are no longer in your changes.</p>}
        <ul className="space-y-3">
          {items.map(({ question, index }) => {
            const why = whyOf(question, set.flashcards);
            const options = picks.get(question._id) ?? [];
            return (
              <li key={question._id} className="rounded-2xl border border-ink/[0.08] p-3 sm:p-4">
                <div className="flex gap-3">
                  <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-bell-wash text-sm font-bold text-bell-ink tabular-nums">{index + 1}</span>
                  <div className="min-w-0 flex-1">
                    <p className="line-clamp-3 font-semibold">{textOf(question.question) || "No question yet"}</p>
                    <p className="mt-0.5 line-clamp-1 text-[13px] text-mint-ink">
                      <span className="font-semibold">Answer:</span> {textOf(question.answer)}
                    </p>
                  </div>
                </div>
                <div className="mt-3">
                  {options.length ? (
                    <LinkPicks picks={options} flashcards={set.flashcards} value={question.flashcardId} onPick={(id) => link(question._id, question.flashcardId === id ? null : id)} />
                  ) : (
                    set.flashcards.length > 0 && <p className="text-xs text-ink/50">No flashcard in this set shares enough words with it.</p>
                  )}
                </div>
                <div className="mt-2 flex flex-wrap items-center gap-2 text-xs">
                  {why.linked >= 0 && (
                    <span className="flex items-center gap-1 font-semibold text-mint-ink">
                      <Icon name="check" className="size-3.5" /> Linked to flashcard {why.linked + 1}
                    </span>
                  )}
                  <span className="flex-1" />
                  <button type="button" className="min-h-6 cursor-pointer font-semibold text-brand hover:underline focus-visible:outline-2 focus-visible:outline-brand" onClick={() => onExplain(question._id)}>
                    {why.has ? "Edit the question" : "Write an explanation instead"}
                  </button>
                </div>
              </li>
            );
          })}
        </ul>
      </div>
    </Dialog>
  );
}
