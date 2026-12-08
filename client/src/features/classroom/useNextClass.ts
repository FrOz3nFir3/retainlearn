// A study set's next class from outside its classroom: the class the classroom's Up next would start (core's
// studyPlan), worked out from the set's content and your progress the classroom's way, and coming back to the page it
// was opened from. Two ways to offer it:
// - useUpNext: the class itself, shown as the classroom's Up next button shows it (UpNext.tsx), where a page puts one
//   set's next class first (the subject page's "Up next here", your path's Up next). The set and your progress are
//   fetched as the page opens, side by side, and stay in the cache for the class.
// - useNextClass: one tap on a set in a list (the subject page's "Also needs attention" and its sets' cards: the
//   prototype's "the classes one tap away"), with nothing fetched for a set until it's wanted: ahead of the tap with
//   prefetch (on hover or focus), else on the tap, while the button says so.
// A set whose content or progress fails to load offers its classroom instead. No stadium is offered here: a set with
// fading player cards goes to Training from the subject page itself (Subject.tsx), and the classroom offers matches.
import { useMemo, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { skipToken } from "@reduxjs/toolkit/query";
import { isClassStep, reviewLoad, roundState, setRounds, shortTopic, studyPlan } from "@retainlearn/core";
import type { NextStep, ProgressView, StudySetContent, StudyView, When } from "@retainlearn/core";
import { useAppDispatch } from "#app/hooks.ts";
import { useSession } from "#app/session.ts";
import { useToday } from "#features/campus/campusApi.ts";
import { setPath, stepPath } from "#features/classes/modes.ts";
import { recallPoints } from "#features/classes/recallPoints.ts";
import { textOf } from "#utils/safeHtml.ts";
import { classroomApi, useGetProgressQuery, useGetStudySetQuery } from "./classroomApi.ts";
import type { SetRound } from "./Rounds.tsx";
import type { UpNextView } from "./UpNext.tsx";
import { useStudyView } from "./useStudyView.ts";

const loadOf = (f: StudySetContent["flashcards"][number]) => reviewLoad(recallPoints(f).length);

// A set's rounds, in your order, and the classroom's plan for them (with no stadium: see above).
function planOf(set: StudySetContent, progress: ProgressView | null, view: StudyView, when: When) {
  const rounds: SetRound[] = setRounds(set, progress?.order ?? null, loadOf);
  return { rounds, plan: studyPlan({ rounds, states: rounds.map((r) => roundState(r, progress, when)), progress, when, view, loadOf }) };
}

// A plan's next step as the Up next button shows it: in Both, a round also says its first topic. view: the plan's (what
// the set has decides it in the end). to: where the step goes.
export function upNextView(next: NextStep, rounds: readonly SetRound[], view: StudyView, to: string): UpNextView {
  const first = next.round ? rounds[next.round - 1]?.flashcards[0] : undefined;
  const topic = first ? shortTopic(textOf(first.question)) : "quiz questions";
  return { to, icon: next.icon, label: next.kind === "round" && view === "both" && next.round ? `${next.label}: ${topic}` : next.label, note: next.note, steps: next.steps };
}

// The next class in a set (setId; null asks for none), for a signed-in player: your settings too are asked for only
// with a set (a visitor's page passes none, and has no campus to ask for). loading: still being worked out (show
// UpNextSkeleton in its place).
export function useUpNext(setId: string | null): { next: UpNextView | null; loading: boolean } {
  const set = useGetStudySetQuery(setId ?? skipToken);
  const progress = useGetProgressQuery(setId ?? skipToken);
  const study = useStudyView(setId !== null);
  const when = useToday();
  // currentData: this set's, never the one asked for before (Up next here moves on as you study).
  const content = set.currentData;
  const mine = progress.currentData;
  const next = useMemo(() => {
    if (!setId || !content || !mine || study.loading) return null;
    const { rounds, plan } = planOf(content, mine, study.view, when);
    if (!plan.next) return null;
    return upNextView(plan.next, rounds, plan.view, isClassStep(plan.next.action) ? stepPath(setId, plan.next.action) : setPath(setId));
  }, [setId, content, mine, study.loading, study.view, when]);
  if (!setId) return { next: null, loading: false };
  const classroom = (note: string): UpNextView => ({ to: setPath(setId), icon: "review", label: "Open its classroom", note });
  if (set.isError || progress.isError) return { next: classroom("What's next didn't load: its classroom shows it"), loading: false };
  if (!content || !mine || study.loading) return { next: null, loading: true };
  return { next: next ?? classroom("Nothing to study in it yet"), loading: false };
}

export function useNextClass(): { open: (setId: string) => Promise<void>; prefetch: (setId: string) => void; opening: string | null } {
  const dispatch = useAppDispatch();
  const navigate = useNavigate();
  const { pathname, search } = useLocation();
  const when = useToday();
  // The one-tap classes are a signed-in player's, so your settings are only asked for then (a visitor's page asked the
  // API for a campus it can't have).
  const { view } = useStudyView(useSession() === "in");
  const prefetchSet = classroomApi.usePrefetch("getStudySet");
  const prefetchProgress = classroomApi.usePrefetch("getProgress");
  const [opening, setOpening] = useState<string | null>(null);

  // A query's data, from the cache or fetched, then let go (the cache keeps it a while, for the class to use).
  const read = async <T,>(start: () => { unwrap: () => Promise<T>; unsubscribe: () => void }): Promise<T> => {
    const sub = start();
    try {
      return await sub.unwrap();
    } finally {
      sub.unsubscribe();
    }
  };

  const open = async (setId: string) => {
    if (opening) return;
    setOpening(setId);
    const returnTo = `${pathname}${search}`;
    try {
      const [set, progress] = await Promise.all([
        read<StudySetContent>(() => dispatch(classroomApi.endpoints.getStudySet.initiate(setId))),
        read<ProgressView>(() => dispatch(classroomApi.endpoints.getProgress.initiate(setId))),
      ]);
      const { plan } = planOf(set, progress, view, when);
      navigate(plan.next && isClassStep(plan.next.action) ? stepPath(setId, plan.next.action) : setPath(setId), { state: { returnTo } });
    } catch {
      navigate(setPath(setId));
    } finally {
      setOpening(null);
    }
  };

  const prefetch = (setId: string) => {
    prefetchSet(setId);
    prefetchProgress(setId);
  };
  return { open, prefetch, opening };
}
