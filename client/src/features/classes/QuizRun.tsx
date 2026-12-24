// A quiz under way: one question at a time, its options as buttons (or keys 1 to 4, A to D), what the answer did to
// your player card the moment it lands, and why on a miss. Each answer is saved as you go (useClassSaver), with what
// you picked, so leaving loses nothing: carried on, the answers given before show as they went, yours included. The
// last answer finishes the class as it's given (the streak, the timetable, a test out checked), so leaving before the
// results still counts it; "See results" shows them (QuizEnd.tsx). Beside each question, what it's worth: a new player
// card to win, or yours and its level, which turns over to what the answer did (a card won says the role it plays, in
// its colour). What an answer does is worked out here with the same rule the server uses (answerQuestion in
// packages/core), so the screen never waits for a save. A question you hold can come another way (think first, or true
// or false: formats.ts, QuizFormats.tsx), scored the same.
import { useEffect, useRef, useState } from "react";
import { answerQuestion, costOf, isPlayerCard, roleOf, testOutPass, xpForQuestion } from "@retainlearn/core";
import type { ClassMode, ProgressView, QuestionProgress, StudySetContent, When } from "@retainlearn/core";
import { useSignedIn } from "#app/hooks.ts";
import { Button } from "#components/ui/Button.tsx";
import { Icon } from "#components/ui/Icon.tsx";
import { RichText } from "#components/ui/RichText.tsx";
import { useTestOutOfStepMutation } from "#features/paths/pathsApi.ts";
import { PlayerCard } from "#features/stadium/PlayerCard.tsx";
import type { PlayerCardFace } from "#features/stadium/PlayerCard.tsx";
import { COST_COLOR } from "#features/stadium/stadiumView.ts";
import { cx } from "#utils/cx.ts";
import { browserTimeZone } from "#utils/format.ts";
import { AnswerOption } from "./AnswerOption.tsx";
import { ClassShell, Kbd, Resumed, useFocusHandOff } from "./ClassShell.tsx";
import { Pips } from "./Pips.tsx";
import { PIPS_UP_TO, QuizEnd } from "./QuizEnd.tsx";
import type { QuizEnding } from "./QuizEnd.tsx";
import type { QuizAnswer, QuizPlan, Reward } from "./quizPlan.ts";
import { answerOptions, questionCard } from "./quizPlan.ts";
import { quizFormats, trueFalseOf } from "./formats.ts";
import { formatOdds } from "./formatOdds.ts";
import { ThinkFirst, TrueFalseCard } from "./QuizFormats.tsx";
import { useWasCold } from "./Summary.tsx";
import { useClassSaver, useSaveProblem } from "./useClassSaver.ts";
import { Why } from "./Why.tsx";

const MAX_MS = 3_600_000;


// What an answer did to the question's player card.
function rewardOf(had: QuestionProgress | undefined, now: QuestionProgress, correct: boolean): Reward {
  const from = had?.level ?? 0;
  const to = now.level ?? 0;
  if (correct) return { kind: !isPlayerCard(had) ? "new" : to > from ? "level" : "kept", from, to };
  return { kind: isPlayerCard(had) ? "slip" : "none", from, to };
}

// A miss: what happens next.
const MISS_TEXT: Record<"slip" | "none", (r: Reward) => string> = {
  slip: (r) => `Not this time. Your player card slips to level ${r.to}, and it's on your retry list.`,
  none: () => "Not this time. It's on your retry list, and you'll earn the player card when you get it right.",
};

// A right answer, as the card it won, levelled up or kept: the card itself, so a quiz visibly builds your cards for
// the stadium. A guest's is theirs once they sign in (the class is kept on the device till then).
function RewardCard({ reward, card, guest }: { reward: Reward; card: PlayerCardFace & { role: string }; guest: boolean }) {
  const title = reward.kind === "new" ? "New card!" : reward.kind === "level" ? `Level ${reward.from} → ${reward.to}` : "Correct";
  const body =
    reward.kind === "new"
      ? `${guest ? "Sign in and it's yours" : "It's yours"} for the stadium: in a match it plays as a ${card.role} worth ${card.power}.`
      : reward.kind === "level"
        ? `Remembered after a gap, so it's stronger: worth ${card.power} in a match.`
        : "You hold this card already: come back to it after a day or more and it levels up.";
  return (
    <div className="flex items-center gap-4 rounded-2xl bg-mint-wash p-3 pr-4">
      <div className="shrink-0 motion-safe:animate-[kit-land_0.5s_both]">
        <PlayerCard card={card} size="mini" />
      </div>
      <div role="status" className="min-w-0">
        <p className="font-display text-lg font-semibold text-mint-ink">{title}</p>
        <p className="mt-0.5 text-sm text-mint-ink">{body}</p>
      </div>
    </div>
  );
}

// What a question is worth, beside it before you answer: a new player card to win (face down), or yours and its level
// (face up, in the colour of the role it plays, as the stadium shows it). Then what the answer did, as the card turns
// over: won (and the role it plays), levelled up, kept, or slipped. It never promises a level up: that needs
// remembering it after a gap. cost: the card's (core's costOf), which gives its role and colour.
function Stake({ held, cost, reward }: { held: QuestionProgress | undefined; cost: number; reward: Reward | null }) {
  const holds = isPlayerCard(held);
  const text = !reward
    ? holds
      ? `Your player card, level ${held?.level}`
      : "A new player card to win"
    : reward.kind === "new"
      ? `New card: ${roleOf(cost)}`
      : reward.kind === "level"
        ? `Level ${reward.from} → ${reward.to}`
        : reward.kind === "kept"
          ? `Kept, level ${reward.to}`
          : reward.kind === "slip"
            ? `Slips to level ${reward.to}`
            : "Not won yet";
  const faceUp = reward ? reward.kind !== "none" : holds;
  return (
    <span className={cx("ml-auto flex items-center gap-1.5 text-xs font-semibold", !reward ? "text-ink/65" : reward.kind === "none" || reward.kind === "slip" ? "text-rose-ink" : "text-mint-ink")}>
      <span
        key={reward?.kind ?? "before"}
        aria-hidden="true"
        className={cx(
          "grid h-7 w-5 place-items-center rounded-[5px] text-[10px] font-bold text-white shadow-sm ring-1 ring-black/10",
          !faceUp && "bg-night",
          reward && "motion-safe:animate-[kit-turn_0.5s_cubic-bezier(0.2,0.9,0.3,1.2)_both]",
        )}
        style={faceUp ? { background: COST_COLOR[cost] } : undefined}
      >
        {faceUp ? <span className="h-4 w-2.5 rounded-[2px] border border-white/60" /> : "?"}
      </span>
      {text}
    </span>
  );
}

// A question answered before you left a class you've carried on: right, missed, or not known (null); and what you
// picked, when the class said: the wrong answer's place among the question's, -1 for the right one (api.ts: picks).
export type Earlier = { id: string; correct: boolean | null; pick: number | null };
const NO_REWARD: Reward = { kind: "none", from: 0, to: 0 };

type Props = {
  set: StudySetContent;
  progress: ProgressView | null;
  mode: Extract<ClassMode, "quiz" | "retryMissed">;
  when: When;
  plan: QuizPlan;
  keyRound: string; // what the class is, in its sitting's key (resume.ts)
  earlier: readonly Earlier[]; // in a class carried on, the questions answered before you left
  resume: { key: string; seq: number } | null;
  onRestart?: () => void;
  // Testing out of a path's step (the skip test): its pass mark in the header, the answers checked by the server as the
  // class ends (80% right counts the step as done), and the summary says how it went.
  testOut?: { pathId: string; stepId: string } | null;
};

export function QuizRun({ set, progress, mode, when, plan, keyRound, earlier, resume, onRestart, testOut = null }: Props) {
  const wasCold = useWasCold(set.category);
  const questions = plan.questions;
  const start = earlier.length;
  const [options] = useState(() => questions.map((q) => answerOptions(q)));
  // How each question is asked: one you hold as a player card (and haven't missed since) can come another way in a
  // quiz, never in a retry or a skip test, nor one its editors ask the usual way only (formats.ts). Scored as a pick
  // from four either way.
  const [formats] = useState(() =>
    quizFormats(questions, (q) => mode === "quiz" && !testOut && !q.usualOnly && isPlayerCard(progress?.questions[q._id]) && progress?.questions[q._id]?.missedOn == null, formatOdds(), Math.random),
  );
  const [trueFalse] = useState(() => questions.map((q, i) => (formats[i] === "truefalse" ? trueFalseOf(q, Math.random) : null)));
  const [shown, setShown] = useState(false); // think first: its choices shown
  const [said, setSaid] = useState<boolean | null>(null); // true or false: what you said of the answer proposed
  const [fix, setFix] = useState<number | null>(null); // and, after a false to a wrong one, the right one you picked
  const saver = useClassSaver(set._id, mode, keyRound, resume);
  const problem = useSaveProblem(saver);
  const [marks, setMarks] = useState<{ correct: boolean | null }[]>(() => earlier.map((e) => ({ correct: e.correct })));
  const [picked, setPicked] = useState<number | null>(null);
  const [combo, setCombo] = useState(0);
  const [best, setBest] = useState(0);
  // This sitting's, for the end: in a class carried on, the earlier ones whose outcome is known come first.
  const [answers, setAnswers] = useState<QuizAnswer[]>(() =>
    earlier.flatMap((e) => {
      const wrong = e.pick != null && e.pick >= 0 ? questions.find((q) => q._id === e.id)?.wrongAnswers[e.pick] : undefined;
      return e.correct === null ? [] : [{ id: e.id, correct: e.correct, picked: wrong ?? null, reward: NO_REWARD }];
    }),
  );
  // What you picked for each question answered, in order, said with where the class stands (Earlier's pick).
  const picks = useRef<(number | null)[]>(earlier.map((e) => e.pick));
  const signedIn = useSignedIn();
  const [mine, setMine] = useState<Record<string, QuestionProgress>>(() => ({ ...(progress?.questions ?? {}) }));
  const [reward, setReward] = useState<Reward | null>(null);
  // The class's end, worked out as its last answer is given (QuizEnding), and whether you've gone on to see it.
  const [end, setEnd] = useState<QuizEnding | null>(null);
  const [atEnd, setAtEnd] = useState(false);
  const [sendTestOut] = useTestOutOfStepMutation();
  const need = testOutPass(questions.length);
  const xp = useRef(0);
  const shownAt = useRef(performance.now());
  const focus = useFocusHandOff(); // from an answer to Next, from Next to the next question, at the end to the summary

  useEffect(() => {
    saver.onSaved = (saved) => {
      xp.current += saved.xp;
    };
  }, [saver]);

  const answered = picked !== null;
  const index = Math.min(marks.length - (answered ? 1 : 0), questions.length - 1);
  const question = questions[index];
  const opts = options[index] ?? [];
  const format = formats[index] ?? "classic";
  const tf = format === "truefalse" ? (trueFalse[index] ?? null) : null;
  const cardNow = question ? mine[question._id] : undefined; // after your answer: its player card as it stands

  // A question answered, however it was asked: right or not, the answer you chose (null when you chose none: a false
  // said to the right one), and which option shows as picked.
  const settle = (correct: boolean, chosen: string | null, shownAs: number) => {
    // Never more answers than questions: an answer key pressed after the last answer isn't another one.
    if (answered || marks.length >= questions.length || !question) return;
    focus.handOff();
    const had = mine[question._id];
    const now = answerQuestion(had, correct, { at: new Date(), timeZone: when.timeZone });
    const next = [...marks, { correct }];
    setMine((m) => ({ ...m, [question._id]: now }));
    const got = rewardOf(had, now, correct);
    setReward(got);
    setPicked(shownAs);
    setCombo((c) => {
      const run = correct ? c + 1 : 0;
      setBest((b) => Math.max(b, run));
      return run;
    });
    setAnswers((list) => [...list, { id: question._id, correct, picked: chosen, reward: got }]);
    setMarks(next);
    const ms = Math.min(MAX_MS, Math.round(performance.now() - shownAt.current));
    const place = correct || chosen === null ? -1 : question.wrongAnswers.indexOf(chosen);
    picks.current = [...picks.current, correct || place >= 0 ? place : null];
    saver.record({ kind: "question", itemId: question._id, correct, ms, ...(format === "classic" ? {} : { format }) }, { ids: questions.map((q) => q._id), index: next.length, picks: picks.current });
    if (next.length >= questions.length) void finish([...answers, { id: question._id, correct }]);
  };
  // One of the four picked (think first: once its choices are shown).
  const pick = (i: number) => {
    const option = opts[i];
    if (!option || tf || (format === "thinkfirst" && !shown)) return;
    settle(option.correct, option.html, i);
  };
  const showChoices = () => {
    if (format !== "thinkfirst" || shown || answered) return;
    focus.handOff();
    setShown(true);
  };
  // True or false: true settles it; false to the right one is a miss; false to a wrong one asks for the right one.
  const say = (isAnswer: boolean) => {
    if (!tf || answered || said !== null) return;
    setSaid(isAnswer);
    if (isAnswer) settle(tf.proposed.correct, tf.proposed.html, 0);
    else if (tf.proposed.correct) settle(false, null, 0);
    else focus.handOff();
  };
  const fixWith = (i: number) => {
    const option = tf?.rest[i];
    if (!tf || !option || answered || said !== false || tf.proposed.correct) return;
    setFix(i);
    settle(option.correct, option.html, i);
  };

  // The last answer given: the class finishes there and then, and a test out is checked once it's saved (the server
  // marks the step from its answers). The results wait for "See results".
  const finish = async (all: readonly { id: string; correct: boolean }[]) => {
    const last = await saver.finish().catch(() => null);
    const passed = testOut
      ? await sendTestOut({ id: testOut.pathId, stepId: testOut.stepId, tz: when.timeZone ?? browserTimeZone(), answers: all.map((a) => ({ questionId: a.id, right: a.correct })) })
          .unwrap()
          .then((r) => r.passed)
          .catch(() => null)
      : null;
    setEnd({ xp: xp.current, finished: last?.finished, passed });
  };

  const next = () => {
    if (!answered) return;
    focus.handOff();
    setPicked(null);
    setReward(null);
    setShown(false);
    setSaid(null);
    setFix(null);
    shownAt.current = performance.now();
    if (marks.length >= questions.length) setAtEnd(true);
  };

  // Keys: 1 to 4 or A to D answer, Enter or → moves on (not also a click on the focused answer, which could answer the
  // next question for you). Think first: Space shows the choices (not on a button, which Space presses). True or false:
  // T or F, then 1 to 3 or A to C for the right one. Not with Cmd, Ctrl or Alt held: those are the browser's (Cmd+C
  // copies, it doesn't answer C).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as Element | null;
      if (atEnd || e.metaKey || e.ctrlKey || e.altKey || target?.closest?.("input, textarea, [contenteditable='true']")) return;
      if (answered) {
        if (e.key === "Enter" || e.key === "ArrowRight") {
          e.preventDefault();
          next();
        }
        return;
      }
      const key = e.key.toLowerCase();
      if (format === "thinkfirst" && !shown) {
        if (e.key === " " && !target?.closest?.("button, summary, a[href]")) {
          e.preventDefault();
          showChoices();
        }
        return;
      }
      if (tf) {
        if (said === null && (key === "t" || key === "f")) say(key === "t");
        else if (said === false) {
          const n = "123".includes(e.key) ? Number(e.key) - 1 : "abc".indexOf(key);
          if (n >= 0) fixWith(n);
        }
        return;
      }
      const n = "1234".includes(e.key) ? Number(e.key) - 1 : "abcd".indexOf(key);
      if (n >= 0) pick(n);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  const right = marks.filter((m) => m.correct).length;
  const pips = questions.length <= PIPS_UP_TO;

  if (atEnd) {
    return (
      <QuizEnd
        set={set}
        mode={mode}
        progress={progress}
        when={when}
        plan={plan}
        mine={mine}
        answers={answers}
        marks={marks}
        best={best}
        ending={end}
        testOut={testOut}
        wasCold={wasCold}
        problem={problem}
        headingRef={focus.takeFocus}
      />
    );
  }
  if (!question) return null;

  return (
    <ClassShell
      set={set}
      mode={mode}
      problem={problem}
      progressText={
        testOut
          ? `Skip test, ${need} right to pass${pips ? "" : ` · Question ${index + 1} of ${questions.length}`}`
          : pips
            ? (plan.title ?? "Quiz")
            : `${plan.title ? `${plan.title} · ` : ""}Question ${index + 1} of ${questions.length}`
      }
      progress={pips ? undefined : marks.length / questions.length}
      track={
        pips && (
          <div className="flex min-h-6 flex-wrap items-center gap-x-3 gap-y-1.5">
            <Pips marks={marks} total={questions.length} index={answered ? -1 : index} size="size-6" />
            {combo >= 2 && (
              <span key={combo} className="ml-auto rounded-full bg-bell-wash px-2.5 py-0.5 text-xs font-bold text-bell-ink motion-safe:animate-[kit-land_0.5s_both]">
                {combo} in a row
              </span>
            )}
          </div>
        )
      }
      bar={
        answered ? (
          <Button ref={focus.takeFocus} tone="primary" className="w-full sm:w-auto" onClick={next}>
            {marks.length < questions.length ? "Next question" : "See results"} <Kbd>Enter</Kbd>
          </Button>
        ) : format === "thinkfirst" && !shown ? (
          <span className="mr-auto text-sm text-ink/65">
            Think of the answer
            <span className="pointer-coarse:hidden">
              , then press <Kbd>Space</Kbd>
            </span>
          </span>
        ) : tf && said === null ? (
          <span className="mr-auto text-sm text-ink/65">
            True or false?
            <span className="pointer-coarse:hidden">
              {" "}
              Press <Kbd>T</Kbd> or <Kbd>F</Kbd>
            </span>
          </span>
        ) : (
          <span className="mr-auto text-sm text-ink/65">
            Pick an answer
            <span className="pointer-coarse:hidden">
              , or press <Kbd>1</Kbd>–<Kbd>{tf ? 3 : 4}</Kbd>
            </span>
          </span>
        )
      }
    >
      {onRestart && marks.length === start && start > 0 && (
        <Resumed text={`Picking up where you left off: ${start} of ${questions.length} answered, ${right} right.`} onRestart={onRestart} />
      )}
      <div key={index} ref={focus.takeFocus} tabIndex={-1} className="panel bg-surface p-5">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <p className="text-xs font-semibold text-brand-ink">Question {index + 1}</p>
          {/* A long quiz has a bar, not balls, in its header: its run of right answers is said here instead. */}
          {!pips && combo >= 2 && (
            <span key={combo} className="rounded-full bg-bell-wash px-2 py-0.5 text-xs font-bold text-bell-ink motion-safe:animate-[kit-land_0.5s_both]">
              {combo} in a row
            </span>
          )}
          <Stake held={answered ? (progress?.questions[question._id] ?? undefined) : mine[question._id]} cost={costOf(question)} reward={answered ? reward : null} />
        </div>
        <RichText html={question.question} className="mt-1 text-[17px] font-medium text-ink" />
      </div>
      {tf ? (
        <div className="mt-3">
          <TrueFalseCard tf={tf} said={said} fix={fix} answered={answered} xp={signedIn ? xpForQuestion(true) : 0} fixRef={focus.takeFocus} onSay={say} onFix={fixWith} />
        </div>
      ) : format === "thinkfirst" && !shown ? (
        <div className="mt-3">
          <ThinkFirst onShow={showChoices} />
        </div>
      ) : (
        // Think first's choices take the focus as they come, when the button showing them had it.
        <div
          ref={format === "thinkfirst" ? focus.takeFocus : undefined}
          tabIndex={format === "thinkfirst" ? -1 : undefined}
          role={format === "thinkfirst" ? "group" : undefined}
          aria-label={format === "thinkfirst" ? "Choices" : undefined}
          className="mt-3 grid gap-2 outline-none"
        >
          {opts.map((option, i) => (
            <AnswerOption
              key={`${question._id}-${i}`}
              html={option.html}
              index={i}
              answered={answered}
              correct={option.correct}
              picked={picked === i}
              xp={signedIn ? xpForQuestion(option.correct) : 0} // a guest's XP comes once they sign in (Summary)
              onPick={() => pick(i)}
            />
          ))}
        </div>
      )}
      {answered && reward && (
        <div className="mt-4 space-y-3 motion-safe:animate-[kit-rise_0.35s_both]">
          {reward.kind === "none" || reward.kind === "slip" || !cardNow ? (
            <p role="status" className="rounded-2xl bg-rose-wash px-4 py-3 text-sm font-semibold text-rose-ink">
              {MISS_TEXT[reward.kind === "slip" ? "slip" : "none"](reward)}
            </p>
          ) : (
            <RewardCard reward={reward} card={questionCard(set, question, cardNow, when)} guest={!signedIn} />
          )}
          <details open={reward.kind === "none" || reward.kind === "slip"} className="panel bg-surface p-4">
            <summary className="flex cursor-pointer items-center gap-1.5 text-sm font-semibold text-brand-ink">
              <Icon name="review" className="size-4" /> Why?
            </summary>
            <Why question={question} flashcards={set.flashcards} className="mt-2" />
          </details>
        </div>
      )}
    </ClassShell>
  );
}
