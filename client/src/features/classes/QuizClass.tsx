// A quiz class: /study-sets/:id/quiz (?round=n, ?mix=1 or ?ids=…) and /study-sets/:id/retry-missed (retry what
// you missed); either on a path's step (?step=, its questions), or testing out of one (?testout=1&step=). ClassLoader
// loads the set, your progress and the step first. The same class left halfway today is carried on (resume.ts), with
// the answers given before (what you picked, where the class said), and the way to start afresh. The questions are
// chosen once, as the class starts, so saving answers (which updates your progress) never reshuffles them. A class
// with no questions says where to add them, or, on a step whose questions all wait for a retry, takes you there.
import { useState } from "react";
import { Link } from "react-router-dom";
import { dayKey, reviewLoad } from "@retainlearn/core";
import type { When } from "@retainlearn/core";
import { buttonClass } from "#components/ui/Button.tsx";
import { Empty } from "#components/ui/Empty.tsx";
import { browserTimeZone } from "#utils/format.ts";
import { ClassLoader } from "./ClassLoader.tsx";
import type { LoadedClass } from "./ClassLoader.tsx";
import { ClassShell } from "./ClassShell.tsx";
import { guestProgress, keptSnapshot } from "./guestClasses.ts";
import { classPath, setPath } from "./modes.ts";
import { planQuiz } from "./quizPlan.ts";
import type { QuizPlan } from "./quizPlan.ts";
import { QuizRun } from "./QuizRun.tsx";
import type { Earlier } from "./QuizRun.tsx";
import { recallPoints } from "./recallPoints.ts";
import { answeredBefore, carryOn, keyRound } from "./resume.ts";

type Mode = "quiz" | "retryMissed";

export default function QuizClass({ mode }: { mode: Mode }) {
  return (
    <ClassLoader mode={mode} label="Loading the quiz">
      {(loaded) => <QuizStart {...loaded} mode={mode} />}
    </ClassLoader>
  );
}

// earlier: in a class carried on, the questions answered before leaving and how they went (resume.ts).
type Run = { plan: QuizPlan; keyRound: string; start: number; earlier: Earlier[]; resume: { key: string; seq: number } | null; id: number };

function QuizStart({ set, progress: loaded, guest, mode, params, scope }: LoadedClass & { mode: Mode }) {
  // Your progress as the class starts, kept for the class: a guest's from the classes tried on this device
  // (guestClasses.ts), a signed-in player's as loaded. Each batch saved updates the loaded copy (classesApi.ts), which
  // must change neither the questions nor the summary's "before".
  const [progress] = useState(() => (guest ? guestProgress(set, keptSnapshot()) : loaded));
  const [when] = useState<When>(() => {
    const timeZone = browserTimeZone();
    return { today: dayKey(new Date(), timeZone), timeZone };
  });
  const ids = params.get("ids");
  const step = scope ? { flashcards: scope.flashcards, questions: scope.questions, testOut: scope.testOut && mode === "quiz" } : null;
  const choice = { round: Number(params.get("round")) || null, mix: params.get("mix") === "1", picked: ids ? new Set(ids.split(",")) : null, step };
  // A step's class, and a test out, carry on as themselves: their own round in the class's key, among the step's items.
  const fresh = (): Run => {
    const plan = planQuiz(set, progress, mode === "retryMissed", when, choice, (f) => reviewLoad(recallPoints(f).length));
    return { plan, keyRound: step ? (step.testOut ? "testout" : "step") : keyRound(plan.round, choice.mix), start: 0, earlier: [], resume: null, id: Date.now() };
  };
  const [run, setRun] = useState<Run>(() => {
    const asked = fresh();
    const left = carryOn(progress?.classInProgress, mode, when.today, { round: asked.keyRound, ids: step?.questions ?? choice.picked });
    if (!left) return asked;
    const byId = new Map(set.questions.map((q) => [q._id, q]));
    const questions = left.ids.flatMap((qid) => byId.get(qid) ?? []);
    if (questions.length !== left.ids.length) return asked;
    // How each went: as you picked, where the class said, else as your progress has it.
    const earlier = left.ids.slice(0, left.index).map((qid, i) => {
      const pick = left.picks?.[i] ?? null;
      return { id: qid, correct: pick === null ? answeredBefore(progress?.questions[qid], when) : pick === -1, pick };
    });
    return { ...asked, plan: { ...asked.plan, questions }, start: left.index, earlier, resume: { key: left.key, seq: left.seq }, id: 0 };
  });

  if (!run.plan.questions.length) {
    const onStep = scope ? `?step=${scope.pathId}.${scope.stepId}` : "";
    // A step whose questions are all ones you missed: they wait for a retry (planQuiz).
    const waiting = mode === "quiz" && step !== null && !step.testOut && set.questions.some((q) => step.questions.has(q._id));
    return (
      <ClassShell set={set} mode={mode}>
        <Empty
          icon="quiz"
          title={mode === "retryMissed" ? "Nothing to retry" : waiting ? "Retry these first" : "No quiz questions yet"}
          body={
            mode === "retryMissed"
              ? "Every question you missed has been answered right since. Take a regular quiz instead."
              : waiting
                ? "Every question in this step is one you missed. Get them right in a retry, and they're back in its quiz."
                : step
                  ? "No quiz questions are linked to this step's flashcards yet. Link some from the teacher's desk."
                  : "This set has no questions yet. Add some from the teacher's desk."
          }
          action={
            mode === "retryMissed" ? (
              <Link to={`${classPath(set._id, "quiz")}${onStep}`} className={buttonClass("primary")}>
                Take a quiz
              </Link>
            ) : waiting ? (
              <Link to={`${classPath(set._id, "retryMissed")}${onStep}`} className={buttonClass("primary")}>
                Retry what you missed
              </Link>
            ) : (
              <Link to={`${setPath(set._id)}/edit?view=questions`} className={buttonClass("primary")}>
                {step ? "Link questions" : "Add questions"}
              </Link>
            )
          }
        />
      </ClassShell>
    );
  }
  return (
    <QuizRun
      key={run.id}
      set={set}
      progress={progress}
      mode={mode}
      when={when}
      plan={run.plan}
      keyRound={run.keyRound}
      earlier={run.earlier}
      resume={run.resume}
      onRestart={run.resume ? () => setRun(fresh()) : undefined}
      testOut={scope && step?.testOut ? { pathId: scope.pathId, stepId: scope.stepId } : null}
    />
  );
}
