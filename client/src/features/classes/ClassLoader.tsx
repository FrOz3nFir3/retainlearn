// What a class needs before it starts, loaded the same way for a quiz and a review: the set, your progress in it
// (signed in), and the path's step it's on (?step=, useStepScope). While they load, the class's skeleton. A set that
// isn't there says so. One that didn't load, or whose progress or step didn't, says that instead, with a way to try
// again: a class planned without your progress would plan as if you'd never studied the set, and a step's class (a
// test out above all) would turn into the whole set's.
// Each visit to the address is a new class, keyed by the visit: "Retry what you missed" at the end of a retry links to
// the address it's on. The class starts from what was loaded as it starts; later saves and fetches don't change it.
import { Fragment } from "react";
import type { ReactNode } from "react";
import { Link, useLocation, useParams, useSearchParams } from "react-router-dom";
import type { ClassMode, ProgressView, StudySetContent } from "@retainlearn/core";
import { isGone } from "#api/problem.ts";
import { useSession } from "#app/session.ts";
import { Button, buttonClass } from "#components/ui/Button.tsx";
import { Empty } from "#components/ui/Empty.tsx";
import { useGetProgressQuery, useGetStudySetQuery } from "#features/classroom/classroomApi.ts";
import { useStepScope } from "#features/paths/useStepScope.ts";
import type { StepScope } from "#features/paths/useStepScope.ts";
import { ClassSkeleton } from "./ClassSkeleton.tsx";

export type LoadedClass = { set: StudySetContent; progress: ProgressView | null; guest: boolean; params: URLSearchParams; scope: StepScope | null };

type Props = { mode: ClassMode; label: string; children: (loaded: LoadedClass) => ReactNode };

export function ClassLoader({ mode, label, children }: Props) {
  const { id = "" } = useParams();
  const [params] = useSearchParams();
  const visit = useLocation().key;
  const session = useSession();
  const signedIn = session === "in";
  const set = useGetStudySetQuery(id);
  const progress = useGetProgressQuery(id, { skip: !signedIn });
  const step = useStepScope(id);
  // This address's (currentData: data is the last address's while a new one loads). Only a first load fails the
  // class: once it has what it needs, a later fetch that fails leaves it be.
  const content = set.currentData;
  const mine = progress.currentData;
  const setFailed = !content && set.isError;
  const progressFailed = signedIn && !mine && progress.isError;
  if (setFailed && isGone(set.error)) {
    return (
      <Full>
        <Empty icon="x" title="This study set isn't here" body="It may have been deleted, or the link is wrong." action={<Link to="/subjects" className={buttonClass("primary")}>Find a set</Link>} />
      </Full>
    );
  }
  if (setFailed || progressFailed || step.failed) {
    const retry = () => {
      if (setFailed) void set.refetch();
      if (progressFailed) void progress.refetch();
      if (step.failed) step.retry();
    };
    return (
      <Full>
        <Empty icon="x" title="This class didn't load" body="Check your connection, then try again." action={<Button tone="primary" onClick={retry}>Try again</Button>} />
      </Full>
    );
  }
  if (!content || session === "checking" || (signedIn && !mine) || step.scope === undefined) return <ClassSkeleton label={label} mode={mode} />;
  return (
    <Fragment key={`${mode}:${id}?${params}:${visit}`}>
      {children({ set: content, progress: signedIn ? (mine ?? null) : null, guest: !signedIn, params, scope: step.scope })}
    </Fragment>
  );
}

// A class is the whole screen: so is what it says when it can't start.
function Full({ children }: { children: ReactNode }) {
  return <div className="fixed inset-0 z-50 grid place-items-center bg-mist p-4">{children}</div>;
}
