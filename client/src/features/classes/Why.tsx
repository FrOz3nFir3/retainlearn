// "Why?" for a quiz question (the prototype's ui/Why.jsx): its editors' explanation first, when it has one, with its
// linked flashcard behind "Read flashcard N"; else the part of its flashcard that answers it, under the flashcard's
// question and the part's title, with the whole flashcard a tap away (why.ts finds the part). A question with neither
// gets the closest flashcard, said to be a guess, or else a note that nothing explains it yet.
import { useMemo, useState } from "react";
import { RichText } from "#components/ui/RichText.tsx";
import { cx } from "#utils/cx.ts";
import { textOf } from "#utils/safeHtml.ts";
import { whySource } from "./why.ts";
import type { WhySource } from "./why.ts";

type Props = {
  // explanation: HTML, "" for none.
  question: { question: string; answer: string; wrongAnswers: readonly string[]; flashcardId?: string | null; explanation: string };
  flashcards: readonly { _id: string; question: string; answer: string }[];
  className?: string;
};

export function Why({ question, flashcards, className }: Props) {
  const source = useMemo(() => whySource(question, flashcards), [question, flashcards]);
  const explained = textOf(question.explanation) !== "";
  if (!explained && !source) {
    return (
      <p className={cx("text-sm text-ink/60", className)}>
        Nothing explains this question yet: it has no explanation and isn't linked to a flashcard. Anyone can suggest one in the set's editor.
      </p>
    );
  }
  if (!explained && source) return <FlashcardPart source={source} className={className} />;
  return (
    <div className={className}>
      <p className="text-xs font-semibold text-ink/50">Explanation</p>
      <RichText html={question.explanation} className="mt-1 !text-sm" />
      {/* A native disclosure: the browser's find-in-page opens it, and it needs no state of its own. */}
      {source && (
        <details className="mt-2">
          <summary className="cursor-pointer text-sm font-semibold text-brand hover:underline">Read flashcard {source.index + 1}</summary>
          <FlashcardPart source={source} className="mt-3 border-t border-ink/[0.06] pt-3" />
        </details>
      )}
    </div>
  );
}

// The part of a flashcard that answers the question, with the whole flashcard a tap away.
function FlashcardPart({ source, className }: { source: WhySource; className?: string }) {
  const [whole, setWhole] = useState(false);
  return (
    <div className={className}>
      <p className="text-xs text-ink/50">
        {source.guess ? `The closest flashcard (${source.index + 1}): it isn't linked to this question yet` : `From flashcard ${source.index + 1}`}
        {!whole && source.passage.title && (
          <>
            {", "}
            <span className="font-semibold text-ink/70">{source.passage.title}</span>
          </>
        )}
      </p>
      <RichText html={source.flashcard.question} className="mt-1 line-clamp-2 !text-sm font-semibold" />
      <RichText html={whole ? source.flashcard.answer : source.passage.html} className="mt-2 !text-sm" />
      {source.passage.partial && (
        <button type="button" aria-expanded={whole} className="mt-2 cursor-pointer text-sm font-semibold text-brand hover:underline" onClick={() => setWhole((w) => !w)}>
          {whole ? "Show just the part that answers it" : "Read the whole flashcard"}
        </button>
      )}
    </div>
  );
}
