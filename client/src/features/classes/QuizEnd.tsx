// A quiz's end: a round's stars landing (else the balls), the best run, the round's panel with every round to jump to,
// the player cards won (dealt in one by one), every answer (yours and the right one, for a miss), and the ways on: the
// flashcards behind your misses, retry what you missed, the next round (in the order you study, as the classroom's Up
// next). And the XP the server counted, the streak and the timetable; testing out of a path's step, how it went. Until
// the last batch has been answered, "Saving your answers…". What it shows is worked out by quizEnd (quizPlan.ts).
import { useEffect } from "react";
import { Link } from "react-router-dom";
import { testOutPass } from "@retainlearn/core";
import type { ClassMode, ProgressView, QuestionProgress, SavedAnswers, StudySetContent, When } from "@retainlearn/core";
import { useSignedIn } from "#app/hooks.ts";
import { buttonClass } from "#components/ui/Button.tsx";
import { Icon } from "#components/ui/Icon.tsx";
import { RichText } from "#components/ui/RichText.tsx";
import { toast } from "#components/ui/Toast.tsx";
import { Stars } from "#features/classroom/Stars.tsx";
import { useStudyView } from "#features/classroom/useStudyView.ts";
import { stadiumHref } from "#features/stadium/addresses.ts";
import { PlayerCard } from "#features/stadium/PlayerCard.tsx";
import { useGetStadiumQuery } from "#features/stadium/stadiumApi.ts";
import { stadiumReady } from "#features/stadium/stadiumView.ts";
import { cx } from "#utils/cx.ts";
import { browserTimeZone } from "#utils/format.ts";
import { ClassShell, useReturnTo } from "./ClassShell.tsx";
import { classPath } from "./modes.ts";
import { Pips } from "./Pips.tsx";
import { questionCard, quizEnd } from "./quizPlan.ts";
import type { QuizAnswer, QuizPlan } from "./quizPlan.ts";
import { RoundStrip } from "./RoundStrip.tsx";
import { Summary } from "./Summary.tsx";

export const PIPS_UP_TO = 12; // more balls than this won't fit a phone's row: a longer quiz shows a bar instead

// The class's end, worked out as its last answer is given: its last batch answered (what the server said of the
// streak and the timetable, if it said) and, testing out, whether the step passed (null: it wasn't checked).
export type QuizEnding = { xp: number; finished?: SavedAnswers["finished"]; passed: boolean | null };

type Props = {
  set: StudySetContent;
  mode: Extract<ClassMode, "quiz" | "retryMissed">;
  progress: ProgressView | null; // as the class started
  when: When;
  plan: QuizPlan;
  mine: Record<string, QuestionProgress>; // your questions' progress now
  answers: readonly QuizAnswer[];
  marks: readonly { correct: boolean | null }[];
  best: number; // the longest run of right answers
  ending: QuizEnding | null; // null: still saving
  testOut: { pathId: string; stepId: string } | null;
  wasCold: boolean;
  problem: string | null;
  headingRef: (el: HTMLElement | null) => void;
};

export function QuizEnd({ set, mode, progress, when, plan, mine, answers, marks, best, ending, testOut, wasCold, problem, headingRef }: Props) {
  const signedIn = useSignedIn();
  const { view } = useStudyView(signedIn);
  const returnTo = useReturnTo(set._id);
  // A match ready in the set's topic, for "Play them in the stadium": asked for now, so it counts the player cards this
  // quiz won (each batch saved marks it out of date: classesApi.ts).
  const hub = useGetStadiumQuery({ tz: browserTimeZone() }, { skip: !signedIn });
  const stadium = signedIn ? stadiumReady(hub.data, set) : null;

  // A test out's verdict, said as its results show.
  const testingOut = testOut !== null;
  useEffect(() => {
    if (!testingOut || !ending) return;
    if (ending.passed === null) toast("The test wasn't checked. Check your connection, then take it again.", "bell");
    else toast(ending.passed ? "Step passed. Next step unlocked" : "Not quite. Study this step first", ending.passed ? "night" : "bell");
  }, [testingOut, ending]);

  const { rounds, states, here, onward, won, fresh, missedNow, behind, mastery } = quizEnd({ set, progress, mine, when, round: plan.round, quizOnly: view === "quiz" || !set.flashcards.length, answers });
  const questionOf = (id: string) => plan.questions.find((q) => q._id === id);
  const right = marks.filter((m) => m.correct).length;
  const need = testOutPass(plan.questions.length);
  const passed = ending?.passed ?? null;
  const result = ending && {
    xp: ending.xp,
    streak: ending.finished?.streak,
    firstToday: ending.finished?.firstToday,
    timetableDone: ending.finished?.timetableDone,
    masteryBefore: mastery.before,
    masteryAfter: mastery.after,
    earned: fresh,
  };
  return (
    <ClassShell set={set} mode={mode} progress={1} problem={problem}>
      {result ? (
        <Summary
          headingRef={headingRef}
          setId={set._id}
          category={set.category}
          warmAgain={wasCold}
          title={testOut ? (passed ? "Step passed" : passed === false ? "Not passed yet" : "Test finished") : plan.round ? `Round ${plan.round} done` : plan.title ? `${plan.title}: done` : "Quiz finished"}
          result={result}
          hero={
            <div className="flex flex-col items-center gap-2 rounded-2xl bg-mist px-4 py-4 text-center">
              {here ? <Stars count={here.stars} landing className="[&_svg]:size-12" /> : plan.questions.length <= PIPS_UP_TO && <Pips marks={marks} total={plan.questions.length} index={-1} />}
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
                  <p className="text-sm text-ink/65">{here.stars === 3 ? "Three stars. This round is done." : "Answer the rest right for three stars. What you missed comes back in “Retry what you missed”."}</p>
                  <RoundStrip setId={set._id} rounds={rounds} states={states} current={plan.round} kind="quiz" returnTo={returnTo} />
                </div>
              )}
              {won.length > 0 && (
                <div className="panel bg-surface p-4">
                  <p className="mb-2 text-sm font-semibold">
                    {fresh ? `${fresh} new player card${fresh === 1 ? "" : "s"}` : "Stronger player cards"}
                    {fresh && won.length > fresh ? `, ${won.length - fresh} levelled up` : ""}
                  </p>
                  {/* Dealt in one by one, 90 ms apart, each turning over as it comes; with reduced motion they're simply
                      there (guide: dynamic-sibling-animations). Nothing in it takes the focus, so the row does, for
                      scrolling it with the arrow keys (guide: natural-interactions). */}
                  <ul tabIndex={0} className="flex gap-2 overflow-x-auto pb-1 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-ink" aria-label="The player cards this quiz won">
                    {won.map((a) => {
                      const q = questionOf(a.id);
                      const now = mine[a.id];
                      return q && now ? (
                        <li key={a.id} className="shrink-0 motion-safe:animate-[kit-deal_0.55s_cubic-bezier(0.2,0.9,0.3,1.2)_both] motion-safe:[animation-delay:calc((sibling-index()-1)*90ms)]">
                          <PlayerCard card={questionCard(set, q, now, when)} size="mini" />
                        </li>
                      ) : null;
                    })}
                  </ul>
                  {stadium && (
                    <Link to={stadiumHref({ subject: set.category, topic: stadium.topic })} className="mt-3 inline-block text-sm font-semibold text-brand-ink hover:underline">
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
                      const q = questionOf(a.id);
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
                {/* Missed in this class, a retry included: what you missed, again. */}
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
        <p className="text-center text-sm text-ink/65" role="status">
          Saving your answers…
        </p>
      )}
    </ClassShell>
  );
}
