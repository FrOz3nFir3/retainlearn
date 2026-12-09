// The path's step a class carries (?step=pathId.stepId): its path is loaded for the step's flashcards and questions (a
// picked step's own: core's stepItems), its name, and whether this class tests out of it (?testout=1).
// scope: undefined while the path loads, or when it didn't load (failed: the class waits for it, with a way to try
// again, rather than become the set's own); null when no step is asked for, or it isn't one of the path's steps on this
// set, or the path is gone (the class is then the set's own).
import { useSearchParams } from "react-router-dom";
import { skipToken } from "@reduxjs/toolkit/query";
import { stepItems } from "@retainlearn/core";
import { isGone } from "#api/problem.ts";
import { parseStep, stepName } from "./pathView.ts";
import { useGetPathQuery } from "./pathsApi.ts";

export type StepScope = { pathId: string; stepId: string; name: string; flashcards: Set<string>; questions: Set<string>; testOut: boolean };
export type StepScopeLoad = { scope: StepScope | null | undefined; failed: boolean; retry: () => void };

export function useStepScope(setId: string): StepScopeLoad {
  const [params] = useSearchParams();
  const asked = parseStep(params.get("step"));
  const path = useGetPathQuery(asked?.pathId ?? skipToken);
  const retry = () => void path.refetch();
  if (!asked) return { scope: null, failed: false, retry };
  const view = path.currentData; // this path's (data is the last one's while another loads)
  if (!view) {
    if (path.isError && !isGone(path.error)) return { scope: undefined, failed: true, retry };
    return { scope: path.isError ? null : undefined, failed: false, retry };
  }
  const step = view.steps.find((s) => s.id === asked.stepId && s.setId === setId);
  if (!step?.set) return { scope: null, failed: false, retry };
  const items = stepItems(step, step.set);
  return {
    scope: {
      pathId: asked.pathId,
      stepId: asked.stepId,
      name: stepName(step),
      flashcards: new Set(items.flashcards.map((f) => String(f._id))),
      questions: new Set(items.questions.map((q) => String(q._id))),
      testOut: params.get("testout") === "1",
    },
    failed: false,
    retry,
  };
}
