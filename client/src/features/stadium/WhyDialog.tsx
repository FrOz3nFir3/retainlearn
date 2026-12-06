// "Why?" in the stadium (the prototype's WhyModal), the same in a match, the daily penalties and training: the question,
// what was picked when it was wrong, the answer, and why: its editors' explanation, shown at once, or the part of its
// flashcard that explains it (its set read when it opens). waits and back: what the screen behind does while you read,
// and the way back to it.
import type { StadiumQuestion } from "@retainlearn/core";
import { plainText } from "@retainlearn/core";
import { Button } from "#components/ui/Button.tsx";
import { Dialog } from "#components/ui/Dialog.tsx";
import { RichText } from "#components/ui/RichText.tsx";
import { Why } from "#features/classes/Why.tsx";
import { useGetStudySetQuery } from "#features/classroom/classroomApi.ts";
import { clip } from "./PlayerCard.tsx";

const NO_FLASHCARDS: readonly never[] = [];

type Props = {
  question: Pick<StadiumQuestion, "_id" | "setId" | "question" | "answer" | "wrongAnswers" | "flashcardId" | "explanation">;
  right: boolean;
  picked: string | null; // the wrong answer picked (its HTML), or null when time ran out
  who: string; // who picked it: "You", or the bot's name
  paused: boolean; // the screen behind waits while you read
  onClose: () => void;
  onContinue?: (() => void) | null;
  waits?: string;
  back?: string;
};

export function WhyDialog({ question, right, picked, who, paused, onClose, onContinue, waits = "The match waits while you read", back = "Back to the board" }: Props) {
  const { data: set } = useGetStudySetQuery(question.setId);
  return (
    <Dialog
      title={right ? "Why it's right" : "Why that's the answer"}
      eyebrow={clip(plainText(question.question), 90)}
      onClose={onClose}
      wide
      footer={
        <>
          {paused && <span className="mr-auto text-xs text-ink/50">{waits}</span>}
          <Button onClick={onClose}>{back}</Button>
          {onContinue && (
            <Button tone="primary" onClick={onContinue}>
              Continue
            </Button>
          )}
        </>
      }
    >
      <div className="space-y-2.5">
        <RichText html={question.question} className="text-sm" />
        {!right && (
          <div className="rounded-xl bg-rose-wash px-3 py-2 text-sm">
            <span className="text-rose-ink">{who} picked: </span>
            {picked == null ? "nothing: time ran out" : <RichText html={picked} className="inline text-sm [&>*]:inline" />}
          </div>
        )}
        <div className="rounded-xl bg-mint-wash px-3 py-2 text-sm">
          <span className="text-mint-ink">Answer: </span>
          <RichText html={question.answer} className="inline text-sm font-semibold [&>*]:inline" />
        </div>
        {set || plainText(question.explanation) ? (
          <Why question={question} flashcards={set?.flashcards ?? NO_FLASHCARDS} />
        ) : (
          <p className="text-sm text-ink/50">Finding the flashcard that explains it…</p>
        )}
      </div>
    </Dialog>
  );
}
