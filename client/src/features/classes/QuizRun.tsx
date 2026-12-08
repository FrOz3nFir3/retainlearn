// A quiz under way (the prototype's QuizClass): one question at a time, its options as buttons (or keys 1 to 4, A to
// D), what the answer did to your player card the moment it lands, and why on a miss. Each answer is saved as you go
// (useClassSaver), with what you picked, so leaving loses nothing: carried on, the answers given before show as they
// went, yours included. The last answer finishes the class as it's given (the streak, the timetable, a test out
// checked), so leaving before the results still counts it; "See results" shows them. Beside each question, what it's
// worth: a new player card to win, or yours and its level, which turns over to what the answer did (a card won says
// the role it plays, in its colour). What an answer does is worked out here with the same rule the server uses
// (answerQuestion in packages/core), so the screen never waits for a save. The end (the prototype's): a round's stars
// landing (else the balls), the best run, the round's panel with every round to jump to, the player cards won (dealt
// in one by one), every answer (yours and the right one, for a miss), and the ways on: the flashcards behind your
// misses, retry what you missed, the next round (in the order you study, as the classroom's Up next). And the XP the
// server counted, the streak and the timetable.
import { useEffect, useRef, useState } from "react";
import { answerQuestion, cardTopic, costOf, isPlayerCard, nextRound, placeQuestions, playerCardStats, reviewLoad, roleOf, roundState, setRounds, studySetStats, testOutPass, upNext, xpForQuestion } from "@retainlearn/core";
import type { ClassMode, ProgressView, QuestionProgress, SavedAnswers, StudySetContent, When } from "@retainlearn/core";
import { Link } from "react-router-dom";
import { useSignedIn } from "#app/hooks.ts";
import { Button, buttonClass } from "#components/ui/Button.tsx";
import { Stars } from "#features/classroom/Stars.tsx";
import { useStudyView } from "#features/classroom/useStudyView.ts";
import { cx } from "#utils/cx.ts";
import { Icon } from "#components/ui/Icon.tsx";
import { toast } from "#components/ui/Toast.tsx";
import { browserTimeZone } from "#features/campus/campusApi.ts";
import { useTestOutOfStepMutation } from "#features/paths/pathsApi.ts";
import { stadiumHref } from "#features/stadium/addresses.ts";
import { PlayerCard } from "#features/stadium/PlayerCard.tsx";
import type { PlayerCardFace } from "#features/stadium/PlayerCard.tsx";
import { useGetStadiumQuery } from "#features/stadium/stadiumApi.ts";
import { COST_COLOR, stadiumReady } from "#features/stadium/stadiumView.ts";
import { RichText } from "#components/ui/RichText.tsx";
import { AnswerOption } from "./AnswerOption.tsx";
import { ClassShell, Kbd, Resumed, SAVE_FAILED, useReturnTo } from "./ClassShell.tsx";
import { classPath } from "./modes.ts";
import { Pips } from "./Pips.tsx";
import { recallPoints } from "./recallPoints.ts";
import { RoundStrip } from "./RoundStrip.tsx";
import type { QuizPlan } from "./quizPlan.ts";
import { answerOptions } from "./quizPlan.ts";
import { Summary, useWasCold } from "./Summary.tsx";
import { useClassSaver, useSaveFailed } from "./useClassSaver.ts";
import { Why } from "./Why.tsx";

const PIPS_UP_TO = 12; // more balls than this won't fit a phone's row: a longer quiz shows a bar instead
const MAX_MS = 3_600_000;

type Reward = { kind: "new" | "level" | "kept" | "slip" | "none"; from: number; to: number };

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

// A right answer, as the card it won, levelled up or kept (the prototype's Reward): the card itself, so a quiz visibly
// builds your cards for the stadium. A guest's is theirs once they sign in (the class is kept on the device till then).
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
        <p className="mt-0.5 text-sm text-mint-ink/80">{body}</p>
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
    <span className={cx("ml-auto flex items-center gap-1.5 text-xs font-semibold", !reward ? "text-ink/55" : reward.kind === "none" || reward.kind === "slip" ? "text-rose-ink" : "text-mint-ink")}>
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

// picked: the answer you chose; for one given before you left, the wrong one you picked, when the class said (else null).
type Answer = { id: string; correct: boolean; picked: string | null; reward: Reward };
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
  // Testing out of a path's step (the prototype's skip test): its pass mark in the header, the answers checked by the
  // server as the class ends (80% right counts the step as done), and the summary says how it went.
  testOut?: { pathId: string; stepId: string } | null;
};

export function QuizRun({ set, progress, mode, when, plan, keyRound, earlier, resume, onRestart, testOut = null }: Props) {
  const wasCold = useWasCold(set.category);
  const questions = plan.questions;
  const start = earlier.length;
  const [options] = useState(() => questions.map((q) => answerOptions(q)));
  const saver = useClassSaver(set._id, mode, keyRound, resume);
  const problem = useSaveFailed(saver) ? SAVE_FAILED : null;
  const [marks, setMarks] = useState<{ correct: boolean | null }[]>(() => earlier.map((e) => ({ correct: e.correct })));
  const [picked, setPicked] = useState<number | null>(null);
  const [combo, setCombo] = useState(0);
  const [best, setBest] = useState(0);
  // This sitting's, for the end: in a class carried on, the earlier ones whose outcome is known come first.
  const [answers, setAnswers] = useState<Answer[]>(() =>
    earlier.flatMap((e) => {
      const wrong = e.pick != null && e.pick >= 0 ? questions.find((q) => q._id === e.id)?.wrongAnswers[e.pick] : undefined;
      return e.correct === null ? [] : [{ id: e.id, correct: e.correct, picked: wrong ?? null, reward: NO_REWARD }];
    }),
  );
  // What you picked for each question answered, in order, said with where the class stands (Earlier's pick).
  const picks = useRef<(number | null)[]>(earlier.map((e) => e.pick));
  const signedIn = useSignedIn();
  const { view } = useStudyView(signedIn);
  const returnTo = useReturnTo(set._id);
  const [mine, setMine] = useState<Record<string, QuestionProgress>>(() => ({ ...(progress?.questions ?? {}) }));
  const [reward, setReward] = useState<Reward | null>(null);
  // The class's end, worked out as its last answer is given: its last batch answered (what the server said of the
  // streak and the timetable, if it said) and, testing out, whether the step passed (null: it wasn't checked). And
  // whether you've gone on to see it.
  const [end, setEnd] = useState<{ xp: number; finished?: SavedAnswers["finished"]; passed: boolean | null } | null>(null);
  const [atEnd, setAtEnd] = useState(false);
  const [sendTestOut] = useTestOutOfStepMutation();
  const need = testOutPass(questions.length);
  const xp = useRef(0);
  const shownAt = useRef(performance.now());
  // A match ready in the set's topic, for "Play them in the stadium" at the end.
  const hub = useGetStadiumQuery({ tz: browserTimeZone() }, { skip: !signedIn });
  const stadium = signedIn ? stadiumReady(hub.data, set) : null;
  // A question as its player card, as it stands after your answer (the stadium's card).
  const cardOf = (q: (typeof questions)[number], now: QuestionProgress) => ({
    ...playerCardStats(q, now, when),
    topic: cardTopic(q.flashcardId ? set.flashcards.find((f) => f._id === q.flashcardId)?.question : undefined, set.subtopic),
    question: q.question,
  });

  useEffect(() => {
    saver.onSaved = (saved) => {
      xp.current += saved.xp;
    };
  }, [saver]);

  const answered = picked !== null;
  const index = Math.min(marks.length - (answered ? 1 : 0), questions.length - 1);
  const question = questions[index];
  const opts = options[index] ?? [];
  const cardNow = question ? mine[question._id] : undefined; // after your answer: its player card as it stands

  const pick = (i: number) => {
    const option = opts[i];
    // Never more answers than questions: an answer key pressed after the last answer isn't another one.
    if (answered || marks.length >= questions.length || !question || !option) return;
    const had = mine[question._id];
    const now = answerQuestion(had, option.correct, { at: new Date(), timeZone: when.timeZone });
    const next = [...marks, { correct: option.correct }];
    setMine((m) => ({ ...m, [question._id]: now }));
    const got = rewardOf(had, now, option.correct);
    setReward(got);
    setPicked(i);
    setCombo((c) => {
      const run = option.correct ? c + 1 : 0;
      setBest((b) => Math.max(b, run));
      return run;
    });
    setAnswers((list) => [...list, { id: question._id, correct: option.correct, picked: option.html, reward: got }]);
    setMarks(next);
    const ms = Math.min(MAX_MS, Math.round(performance.now() - shownAt.current));
    const place = option.correct ? -1 : question.wrongAnswers.indexOf(option.html);
    picks.current = [...picks.current, option.correct || place >= 0 ? place : null];
    saver.record({ kind: "question", itemId: question._id, correct: option.correct, ms }, { ids: questions.map((q) => q._id), index: next.length, picks: picks.current });
    if (next.length >= questions.length) void finish([...answers, { id: question._id, correct: option.correct }]);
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
    setPicked(null);
    setReward(null);
    shownAt.current = performance.now();
    if (marks.length >= questions.length) setAtEnd(true);
  };

  // A test out's verdict, said as its results show.
  const testingOut = testOut !== null;
  useEffect(() => {
    if (!testingOut || !atEnd || !end) return;
    if (end.passed === null) toast("The test wasn't checked. Check your connection, then take it again.", "bell");
    else toast(end.passed ? "Step passed. Next step unlocked" : "Not quite. Study this step first", end.passed ? "night" : "bell");
  }, [testingOut, atEnd, end]);

  // Keys: 1 to 4 or A to D answer, Enter or → moves on (not also a click on the focused answer, which could answer the
  // next question for you).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (atEnd || (e.target as Element | null)?.closest?.("input, textarea, [contenteditable='true']")) return;
      const n = "1234".includes(e.key) ? Number(e.key) - 1 : "abcd".indexOf(e.key.toLowerCase());
      if (!answered && n >= 0) pick(n);
      else if (answered && (e.key === "Enter" || e.key === "ArrowRight")) {
        e.preventDefault();
        next();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  const right = marks.filter((m) => m.correct).length;
  const pips = questions.length <= PIPS_UP_TO;

  if (atEnd) {
    // The set's rounds as they stand now, for the round's panel and what's next.
    const after = { setId: set._id, order: progress?.order ?? null, flashcards: progress?.flashcards ?? {}, questions: mine, quiz: progress?.quiz ?? { started: 0, finished: 0 }, classInProgress: null, lastAt: null };
    const rounds = setRounds(set, progress?.order, (f) => reviewLoad(recallPoints(f).length));
    const states = rounds.map((r) => roundState(r, after, when));
    const here = plan.round ? states[rounds.findIndex((r) => r.n === plan.round)] : undefined;
    const quizOnly = view === "quiz" || !set.flashcards.length;
    const onward = plan.round ? (quizOnly ? (() => {
      const r = nextRound(rounds, states);
      return r ? { round: r, mode: "quiz" as const } : null;
    })() : upNext(rounds, states)) : null;
    const won = answers.filter((a) => a.reward.kind === "new" || a.reward.kind === "level");
    const fresh = won.filter((a) => a.reward.kind === "new").length;
    const missedNow = Object.values(mine).filter((q) => q.missedOn != null).length;
    // The flashcards behind your misses: each missed question's own, or, linked to none, the one it's closest to.
    const { flashcardOf } = placeQuestions(set);
    const behind = [...new Set(answers.filter((a) => !a.correct).map((a) => flashcardOf.get(a.id)).filter((id): id is string => !!id))];
    const textOfQuestion = (id: string) => questions.find((q) => q._id === id);
    const passed = end?.passed ?? null;
    const result = end && {
      xp: end.xp,
      streak: end.finished?.streak,
      firstToday: end.finished?.firstToday,
      timetableDone: end.finished?.timetableDone,
      masteryBefore: studySetStats(set, progress, when).mastery,
      masteryAfter: studySetStats(set, { ...progress, questions: mine }, when).mastery,
      earned: fresh,
    };
    return (
      <ClassShell set={set} mode={mode} progress={1} problem={problem}>
        {result ? (
          <Summary
            setId={set._id}
            category={set.category}
            warmAgain={wasCold}
            title={testOut ? (passed ? "Step passed" : passed === false ? "Not passed yet" : "Test finished") : plan.round ? `Round ${plan.round} done` : plan.title ? `${plan.title}: done` : "Quiz finished"}
            result={result}
            hero={
              <div className="flex flex-col items-center gap-2 rounded-2xl bg-mist px-4 py-4 text-center">
                {here ? <Stars count={here.stars} landing className="[&_svg]:size-12" /> : questions.length <= PIPS_UP_TO && <Pips marks={marks} total={questions.length} index={-1} />}
                <p className="text-sm font-semibold">
                  {right} of {marks.length} right{best >= 3 ? `, best run ${best} in a row` : ""}
                </p>
              </div>
            }
            lines={
              testOut
                ? [["Skip test", passed ? `Passed (${need} needed): this step is done, the next one is open` : passed === false ? `Not yet: ${need} needed. Study it, then try again` : "Not checked"]]
                : []
            }
            extra={
              <>
                {here && plan.round && (
                  <div className="panel bg-surface p-4">
                    <p className="font-semibold">
                      Round {plan.round} of {rounds.length}: {here.right} of {here.total} held as player cards
                    </p>
                    <p className="text-sm text-ink/55">{here.stars === 3 ? "Three stars. This round is done." : "Answer the rest right for three stars. What you missed comes back in “Retry what you missed”."}</p>
                    <RoundStrip setId={set._id} rounds={rounds} states={states} current={plan.round} kind="quiz" returnTo={returnTo} />
                  </div>
                )}
                {won.length > 0 && (
                  <div className="panel bg-surface p-4">
                    <p className="mb-2 text-sm font-semibold">
                      {fresh ? `${fresh} new player card${fresh === 1 ? "" : "s"}` : "Stronger player cards"}
                      {fresh && won.length > fresh ? `, ${won.length - fresh} levelled up` : ""}
                    </p>
                    {/* Dealt in one by one, 90 ms apart, each turning over as it comes (the prototype's); with reduced
                        motion they're simply there (guide: dynamic-sibling-animations). Nothing in it takes the focus,
                        so the row does, for scrolling it with the arrow keys (guide: natural-interactions). */}
                    <ul tabIndex={0} className="flex gap-2 overflow-x-auto pb-1 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand" aria-label="The player cards this quiz won">
                      {won.map((a) => {
                        const q = textOfQuestion(a.id);
                        const now = mine[a.id];
                        return q && now ? (
                          <li key={a.id} className="shrink-0 motion-safe:animate-[kit-deal_0.55s_cubic-bezier(0.2,0.9,0.3,1.2)_both] motion-safe:[animation-delay:calc((sibling-index()-1)*90ms)]">
                            <PlayerCard card={cardOf(q, now)} size="mini" />
                          </li>
                        ) : null;
                      })}
                    </ul>
                    {stadium && (
                      <Link to={stadiumHref({ subject: set.category, topic: stadium.topic })} className="mt-3 inline-block text-sm font-semibold text-brand hover:underline">
                        Play them in the stadium
                      </Link>
                    )}
                  </div>
                )}
                {answers.length > 0 && (
                  <div className="panel bg-surface p-4">
                    <h3 className="mb-2 text-sm font-semibold">Your answers</h3>
                    <ol className="space-y-3">
                      {answers.map((a) => {
                        const q = textOfQuestion(a.id);
                        return (
                          <li key={a.id} className="rounded-xl border border-ink/[0.07] p-3 text-sm">
                            <div className="flex items-start gap-2">
                              <Icon name={a.correct ? "check" : "x"} className={cx("mt-0.5 size-4 shrink-0", a.correct ? "text-mint" : "text-danger")} strokeWidth={2.4} />
                              <span className="sr-only">{a.correct ? "Right: " : "Missed: "}</span>
                              <RichText html={q?.question ?? ""} className="min-w-0 flex-1 !text-sm" />
                            </div>
                            {!a.correct && (
                              <div className="mt-2 grid gap-1 pl-6 text-[13px]">
                                {a.picked !== null && (
                                  <div className="flex gap-1 text-rose-ink">
                                    <span className="shrink-0 font-semibold">You:</span> <RichText html={a.picked} className="min-w-0 !text-[13px] !text-rose-ink" />
                                  </div>
                                )}
                                <div className="flex gap-1 text-mint-ink">
                                  <span className="shrink-0 font-semibold">Answer:</span> <RichText html={q?.answer ?? ""} className="min-w-0 !text-[13px] !text-mint-ink" />
                                </div>
                              </div>
                            )}
                          </li>
                        );
                      })}
                    </ol>
                  </div>
                )}
              </>
            }
            actions={
              !testOut && (
              <>
                {behind.length > 0 && (
                  <Link to={`${classPath(set._id, "review")}?ids=${behind.join(",")}`} state={{ returnTo }} className={buttonClass("quiet")}>
                    Review the flashcard{behind.length === 1 ? "" : "s"} behind your misses
                  </Link>
                )}
                {/* Missed in this class, a retry included: what you missed, again (as the prototype). */}
                {missedNow > 0 && answers.some((a) => !a.correct) && (
                  <Link to={classPath(set._id, "retryMissed")} state={{ returnTo }} className={buttonClass("quiet")}>
                    Retry what you missed ({missedNow})
                  </Link>
                )}
                {onward && (
                  <Link to={`${classPath(set._id, onward.mode)}?round=${onward.round.n}`} state={{ returnTo }} className={buttonClass("quiet")}>
                    {onward.mode === "review" ? "Review" : "Quiz"} round {onward.round.n}
                  </Link>
                )}
              </>
              )
            }
          />
        ) : (
          <p className="text-center text-sm text-ink/60" role="status">
            Saving your answers…
          </p>
        )}
      </ClassShell>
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
          <Button tone="primary" data-autofocus className="w-full sm:w-auto" onClick={next}>
            {marks.length < questions.length ? "Next question" : "See results"} <Kbd>Enter</Kbd>
          </Button>
        ) : (
          <span className="mr-auto text-sm text-ink/50">
            Pick an answer
            <span className="pointer-coarse:hidden">
              , or press <Kbd>1</Kbd>–<Kbd>4</Kbd>
            </span>
          </span>
        )
      }
    >
      {onRestart && marks.length === start && start > 0 && (
        <Resumed text={`Picking up where you left off: ${start} of ${questions.length} answered, ${right} right.`} onRestart={onRestart} />
      )}
      <div className="panel bg-surface p-5">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <p className="text-xs font-semibold text-brand">Question {index + 1}</p>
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
      <div className="mt-3 grid gap-2">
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
      {answered && reward && (
        <div className="mt-4 space-y-3 motion-safe:animate-[kit-rise_0.35s_both]">
          {reward.kind === "none" || reward.kind === "slip" || !cardNow ? (
            <p role="status" className="rounded-2xl bg-rose-wash px-4 py-3 text-sm font-semibold text-rose-ink">
              {MISS_TEXT[reward.kind === "slip" ? "slip" : "none"](reward)}
            </p>
          ) : (
            <RewardCard reward={reward} card={cardOf(question, cardNow)} guest={!signedIn} />
          )}
          <details open={reward.kind === "none" || reward.kind === "slip"} className="panel bg-surface p-4">
            <summary className="flex cursor-pointer items-center gap-1.5 text-sm font-semibold text-brand">
              <Icon name="review" className="size-4" /> Why?
            </summary>
            <Why question={question} flashcards={set.flashcards} className="mt-2" />
          </details>
        </div>
      )}
    </ClassShell>
  );
}
