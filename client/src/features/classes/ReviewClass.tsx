// A review class: /study-sets/:id/review (?round=n or ?ids=…) and /study-sets/:id/review-missed (go over what
// you missed), either on a path's step of picked flashcards (?step=, its flashcards). While the set and your progress load, the class's skeleton. The same review left halfway today is
// carried on (resume.ts, keptReview), with the flashcards done before you left and the points marked on the one you
// were on, and the way to start afresh. The flashcards are chosen once, as the class starts, so saving (which
// updates your progress) never changes them under you. A set with no flashcards says where to add them.
import { useState } from "react";
import { Link, useParams, useSearchParams } from "react-router-dom";
import { dayKey } from "@retainlearn/core";
import type { ProgressView, StudySetContent, When } from "@retainlearn/core";
import { useSession } from "#app/session.ts";
import { buttonClass } from "#components/ui/Button.tsx";
import { Empty } from "#components/ui/Empty.tsx";
import { browserTimeZone } from "#features/campus/campusApi.ts";
import { useGetProgressQuery, useGetStudySetQuery } from "#features/classroom/classroomApi.ts";
import { useStepScope } from "#features/paths/useStepScope.ts";
import type { StepScope } from "#features/paths/useStepScope.ts";
import { ClassShell } from "./ClassShell.tsx";
import { ClassSkeleton } from "./ClassSkeleton.tsx";
import { guestProgress, keptSnapshot } from "./guestClasses.ts";
import { classPath, setPath } from "./modes.ts";
import { recallPoints } from "./recallPoints.ts";
import { carryOn, keyRound } from "./resume.ts";
import { keptReview, planReview } from "./reviewPlan.ts";
import type { FlashcardResult, ReviewPlan } from "./reviewPlan.ts";
import { ReviewRun } from "./ReviewRun.tsx";

type Mode = "review" | "reviewMissed";

export default function ReviewClass({ mode }: { mode: Mode }) {
  const { id = "" } = useParams();
  const [params] = useSearchParams();
  const session = useSession();
  const signedIn = session === "in";
  const set = useGetStudySetQuery(id);
  const progress = useGetProgressQuery(id, { skip: !signedIn });
  const scope = useStepScope(id);
  if (set.isError) {
    return (
      <div className="fixed inset-0 z-50 grid place-items-center bg-mist p-4">
        <Empty icon="x" title="This study set isn't here" body="It may have been deleted, or the link is wrong." action={<Link to="/subjects" className={buttonClass("primary")}>Find a set</Link>} />
      </div>
    );
  }
  if (!set.data || session === "checking" || (signedIn && progress.isLoading) || scope === undefined) return <ClassSkeleton label="Loading the review" mode={mode} />;
  return <ReviewStart key={`${mode}:${id}?${params}`} set={set.data} progress={progress.data ?? null} guest={!signedIn} mode={mode} params={params} scope={scope} />;
}

// done and marks: in a class carried on, how the flashcards done before you left went, and the points marked on the
// one you were on.
type Run = { plan: ReviewPlan; keyRound: string; done: (FlashcardResult | null)[]; marks: Record<string, boolean>; resume: { key: string; seq: number } | null; id: number };

type StartProps = { set: StudySetContent; progress: ProgressView | null; guest: boolean; mode: Mode; params: URLSearchParams; scope: StepScope | null };
function ReviewStart({ set, progress: fromServer, guest, mode, params, scope }: StartProps) {
  // A guest's progress is the classes they've tried on this device (guestClasses.ts), read as this class starts: what
  // the class keeps as it goes doesn't change it under the class, as a signed-in player's, read once, doesn't.
  const [kept] = useState(() => (guest ? guestProgress(set, keptSnapshot()) : null));
  const progress = guest ? kept : fromServer;
  const [when] = useState<When>(() => {
    const timeZone = browserTimeZone();
    return { today: dayKey(new Date(), timeZone), timeZone };
  });
  const ids = params.get("ids");
  const choice = { round: Number(params.get("round")) || null, picked: ids ? new Set(ids.split(",")) : null, step: scope?.flashcards ?? null };
  const fresh = (): Run => {
    const plan = planReview(set, progress, mode === "reviewMissed", when, choice, recallPoints);
    return { plan, keyRound: scope ? "step" : keyRound(plan.round), done: [], marks: {}, resume: null, id: Date.now() };
  };
  const [run, setRun] = useState<Run>(() => {
    const asked = fresh();
    const left = carryOn(progress?.classInProgress, mode, when.today, { round: asked.keyRound, ids: choice.step ?? choice.picked });
    if (!left) return asked;
    // Its flashcards as they were, in the asked class's round and title.
    const kept = keptReview(set, progress, mode === "reviewMissed", when, left, recallPoints);
    if (!kept) return asked;
    return { ...asked, plan: { ...asked.plan, flashcards: kept.flashcards }, done: kept.done, marks: kept.marks, resume: { key: left.key, seq: left.seq }, id: 0 };
  });

  if (!run.plan.flashcards.length) {
    return (
      <ClassShell set={set} mode={mode}>
        <Empty
          icon="review"
          title={mode === "reviewMissed" ? "Nothing you missed right now" : "No flashcards in this set yet"}
          body={mode === "reviewMissed" ? "Nice. Carry on with a regular review instead." : "Add the first flashcard from the teacher's desk."}
          action={
            mode === "reviewMissed" ? (
              <Link to={`${classPath(set._id, "review")}${scope ? `?step=${scope.pathId}.${scope.stepId}` : ""}`} className={buttonClass("primary")}>
                Start a regular review
              </Link>
            ) : (
              <Link to={`${setPath(set._id)}/edit`} className={buttonClass("primary")}>
                Add flashcards
              </Link>
            )
          }
        />
      </ClassShell>
    );
  }
  return (
    <ReviewRun
      key={run.id}
      set={set}
      progress={progress}
      mode={mode}
      when={when}
      plan={run.plan}
      keyRound={run.keyRound}
      done={run.done}
      marks={run.marks}
      resume={run.resume}
      onRestart={run.resume ? () => setRun(fresh()) : undefined}
    />
  );
}
