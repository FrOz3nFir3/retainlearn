// A review class: /study-sets/:id/review (?round=n, ?ids=… or ?due=1 for the flashcards fading) and
// /study-sets/:id/review-missed (go over what you missed), either on a path's step of picked flashcards (?step=, its
// flashcards). ClassLoader loads the set, your
// progress and the step first. The same review left halfway today is carried on (resume.ts, keptReview), with the
// flashcards done before you left and the points marked on the one you were on, and the way to start afresh. The
// flashcards are chosen once, as the class starts, so saving (which updates your progress) never changes them under
// you. A set with no flashcards says where to add them.
import { useState } from "react";
import { Link } from "react-router-dom";
import { dayKey } from "@retainlearn/core";
import type { When } from "@retainlearn/core";
import { buttonClass } from "#components/ui/Button.tsx";
import { Empty } from "#components/ui/Empty.tsx";
import { browserTimeZone } from "#utils/format.ts";
import { ClassLoader } from "./ClassLoader.tsx";
import type { LoadedClass } from "./ClassLoader.tsx";
import { ClassShell } from "./ClassShell.tsx";
import { guestProgress, keptSnapshot } from "./guestClasses.ts";
import { classPath, setPath } from "./modes.ts";
import { recallPoints } from "./recallPoints.ts";
import { carryOn, keyRound } from "./resume.ts";
import { keptReview, planReview } from "./reviewPlan.ts";
import type { FlashcardResult, ReviewPlan } from "./reviewPlan.ts";
import { ReviewRun } from "./ReviewRun.tsx";

type Mode = "review" | "reviewMissed";

export default function ReviewClass({ mode }: { mode: Mode }) {
  return (
    <ClassLoader mode={mode} label="Loading the review">
      {(loaded) => <ReviewStart {...loaded} mode={mode} />}
    </ClassLoader>
  );
}

// done and marks: in a class carried on, how the flashcards done before you left went, and the points marked on the
// one you were on.
type Run = { plan: ReviewPlan; keyRound: string; done: (FlashcardResult | null)[]; marks: Record<string, boolean>; resume: { key: string; seq: number } | null; id: number };

function ReviewStart({ set, progress: loaded, guest, mode, params, scope }: LoadedClass & { mode: Mode }) {
  // Your progress as the class starts, kept for the class: a guest's from the classes tried on this device
  // (guestClasses.ts), a signed-in player's as loaded. Each batch saved updates the loaded copy (classesApi.ts), which
  // must change neither the flashcards nor the summary's "before".
  const [progress] = useState(() => (guest ? guestProgress(set, keptSnapshot()) : loaded));
  const [when] = useState<When>(() => {
    const timeZone = browserTimeZone();
    return { today: dayKey(new Date(), timeZone), timeZone };
  });
  const ids = params.get("ids");
  const due = mode === "review" && !scope && params.get("due") === "1";
  const ask = mode === "reviewMissed" ? "missed" : due ? "due" : "all";
  const choice = { round: Number(params.get("round")) || null, picked: ids ? new Set(ids.split(",")) : null, step: scope?.flashcards ?? null };
  const fresh = (): Run => {
    const plan = planReview(set, progress, ask, when, choice, recallPoints);
    return { plan, keyRound: scope ? "step" : due ? "due" : keyRound(plan.round), done: [], marks: {}, resume: null, id: Date.now() };
  };
  const [run, setRun] = useState<Run>(() => {
    const asked = fresh();
    const left = carryOn(progress?.classInProgress, mode, when.today, { round: asked.keyRound, ids: choice.step ?? choice.picked });
    if (!left) return asked;
    // Its flashcards as they were, in the asked class's round and title.
    const kept = keptReview(set, progress, ask, when, left, recallPoints);
    if (!kept) return asked;
    return { ...asked, plan: { ...asked.plan, flashcards: kept.flashcards }, done: kept.done, marks: kept.marks, resume: { key: left.key, seq: left.seq }, id: 0 };
  });

  if (!run.plan.flashcards.length) {
    return (
      <ClassShell set={set} mode={mode}>
        <Empty
          icon="review"
          title={mode === "reviewMissed" ? "Nothing you missed right now" : due ? "Nothing fading right now" : "No flashcards in this set yet"}
          body={
            mode === "reviewMissed"
              ? "Nice. Carry on with a regular review instead."
              : due
                ? "Everything you've reviewed is fresh. Carry on with a round instead."
                : "Add the first flashcard from the teacher's desk."
          }
          action={
            mode === "reviewMissed" || due ? (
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
      due={due}
      done={run.done}
      marks={run.marks}
      resume={run.resume}
      onRestart={run.resume ? () => setRun(fresh()) : undefined}
    />
  );
}
