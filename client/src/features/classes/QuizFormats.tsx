// A question you hold, asked another way (formats.ts): think first (its options come once you've thought of the
// answer: Space, or the button), or true or false (T or F), where saying false to a wrong answer means picking the
// right one next (1 to 3). QuizRun keeps the answer and scores it as it would a pick from four.
import type { Ref } from "react";
import { Button } from "#components/ui/Button.tsx";
import { RichText } from "#components/ui/RichText.tsx";
import { cx } from "#utils/cx.ts";
import { AnswerOption } from "./AnswerOption.tsx";
import { Kbd } from "./ClassShell.tsx";
import type { TrueFalse } from "./formats.ts";

// Before the options: a nudge to think of the answer, and the button that shows them.
export function ThinkFirst({ onShow }: { onShow: () => void }) {
  return (
    <div className="panel flex flex-col items-center gap-3 bg-surface p-5 text-center">
      <p className="text-sm text-ink/70">Think of the answer first, then check it against the choices.</p>
      <Button tone="primary" onClick={onShow}>
        Show choices <Kbd>Space</Kbd>
      </Button>
    </div>
  );
}

// said: what you said of the proposed answer (null before). fix: the right one picked from the rest after a false
// (its place, null before). answered: the question is settled (right or wrong).
type Props = {
  tf: TrueFalse;
  said: boolean | null;
  fix: number | null;
  answered: boolean;
  xp: number;
  fixRef?: Ref<HTMLDivElement>;
  onSay: (isAnswer: boolean) => void;
  onFix: (i: number) => void;
};

export function TrueFalseCard({ tf, said, fix, answered, xp, fixRef, onSay, onFix }: Props) {
  const fixing = said === false && !tf.proposed.correct;
  const right = tf.proposed.correct ? tf.proposed : tf.rest.find((o) => o.correct);
  return (
    <div className="space-y-3">
      <div className="panel bg-surface p-4">
        <p className="text-sm font-semibold text-ink/70">Is this the answer?</p>
        {/* Once settled: the answer (a tick, glowing when you said true), or ruled out (faded), or a true said to a
            wrong one (a cross). Picked means you said it was the answer. */}
        {answered ? (
          <div className="mt-2 grid gap-2">
            <AnswerOption html={tf.proposed.html} index={0} answered correct={tf.proposed.correct} picked={said === true} xp={said === true && tf.proposed.correct ? xp : 0} onPick={() => {}} />
          </div>
        ) : (
          <RichText html={tf.proposed.html} className={cx("mt-2 rounded-2xl border border-ink/10 px-4 py-3 text-[15px]", fixing && "text-ink/65 line-through decoration-ink/40")} />
        )}
        {!answered && said === null && (
          <div role="group" aria-label="Is this the answer?" className="mt-3 flex flex-wrap gap-2">
            {/* Alike, so neither looks like the one to press. */}
            <Button icon="check" className="flex-1 sm:flex-none" onClick={() => onSay(true)}>
              True <Kbd>T</Kbd>
            </Button>
            <Button icon="x" className="flex-1 sm:flex-none" onClick={() => onSay(false)}>
              False <Kbd>F</Kbd>
            </Button>
          </div>
        )}
      </div>
      {fixing && (
        <div ref={fixRef} tabIndex={-1} role="group" aria-label="Which one is right" className="space-y-2 outline-none">
          <p className="text-sm font-semibold">Right, it isn't. Which one is?</p>
          <div className="grid gap-2">
            {tf.rest.map((option, i) => (
              <AnswerOption key={option.html} html={option.html} index={i} answered={answered} correct={option.correct} picked={fix === i} xp={option.correct ? xp : 0} onPick={() => onFix(i)} />
            ))}
          </div>
        </div>
      )}
      {answered && said === true && !tf.proposed.correct && right && (
        <div className="grid gap-2">
          <p className="text-sm font-semibold">The answer:</p>
          <AnswerOption html={right.html} index={0} answered correct picked={false} xp={0} onPick={() => {}} />
        </div>
      )}
    </div>
  );
}
