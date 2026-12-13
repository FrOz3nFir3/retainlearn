// The campus's summaries (PLAN 14.3b, 14.10), worked out with the shared rules from your progress and the study sets'
// counts: each subject's numbers, and today's timetable and fading cards (and, back after days away, those that started
// fading meanwhile).
import { dayKey, fadingByTopic, isFading, pathPeriod, pathProgress, planDay, studiesTopic, subjectStats, testedOutKey, topicsAfterClass, topicsOf } from "@retainlearn/core";
import type { CampusPath, Day, PathPeriod, StadiumPeriod, When } from "@retainlearn/core";
import { countedSets, stepSetsOf } from "#models/studySets/studySets.model.ts";
import type { CountedSet } from "#models/studySets/studySets.model.ts";
import { allProgressOf, progressInSets } from "#models/progress/progress.model.ts";
import type { ProgressForRules } from "#models/progress/progress.model.ts";
import type { SubjectSummary } from "#models/players/players.model.ts";
import type { PlayerDoc } from "#models/players/players.mongo.ts";
import { canSee, pathById, versionOf } from "#models/paths/paths.model.ts";
import type { PlannedDay } from "#models/activity/activity.model.ts";

const bySet = (progress: readonly ProgressForRules[]) => Object.fromEntries(progress.map((p) => [p.setId, p]));

function summaryOf(category: string, sets: readonly CountedSet[], progress: ReturnType<typeof bySet>, when: When): SubjectSummary {
  const stats = subjectStats(sets, progress, when);
  return {
    category,
    started: stats.started,
    mastery: stats.mastery,
    missed: stats.missedFlashcards + stats.missedQuestions,
    lastAt: stats.lastAt != null ? new Date(stats.lastAt) : null,
  };
}

// Every subject you've studied, from your progress: for a player made at its first visit.
export async function subjectsFromProgress(userId: string, when: When): Promise<SubjectSummary[]> {
  const progress = await allProgressOf(userId);
  const categories = [...new Set(progress.map((p) => p.setInfo.category).filter((c): c is string => Boolean(c)))];
  if (!categories.length) return [];
  const sets = await countedSets(categories, progress.map((p) => p.setId));
  return categories.map((category) => summaryOf(category, sets.filter((s) => s.category === category), bySet(progress), when));
}

// Your progress in a subject and its sets: its listed ones, and the ones you've studied.
async function subjectRead(userId: string, category: string) {
  const progress = await allProgressOf(userId, category);
  const sets = (await countedSets([category], progress.map((p) => p.setId))).filter((s) => s.category === category);
  return { progress: bySet(progress), sets };
}

// One subject's summary in the topics you study there (null: all of them): refreshed after a quiz is reset, worked out
// as it's put on your campus or its topics change.
export async function subjectSummary(userId: string, category: string, when: When, topics: readonly string[] | null): Promise<SubjectSummary> {
  const { progress, sets } = await subjectRead(userId, category);
  return summaryOf(category, sets.filter((s) => studiesTopic(topics, s.topic)), progress, when);
}

// A subject's summary after a class or a match in one of its topics, with the topics you study then. A class in a
// topic you don't study adds it; a match leaves them as they are (the stadium is its own place). A subject either puts
// on your campus starts with that topic, in a subject with two or more (topicsAfterClass). onCampus: the subject's
// entry on your campus, if it's there.
export async function summaryAfter(
  userId: string,
  played: { category: string; topic: string; kind: "class" | "match" },
  onCampus: { topics?: readonly string[] | null } | undefined,
  when: When,
): Promise<SubjectSummary & { topics: string[] | null }> {
  const { progress, sets } = await subjectRead(userId, played.category);
  const topics =
    played.kind === "match" && onCampus ? (onCampus.topics ? [...onCampus.topics] : null) : topicsAfterClass(onCampus?.topics, Boolean(onCampus), played.topic, topicsOf(sets).length);
  return { ...summaryOf(played.category, sets.filter((s) => studiesTopic(topics, s.topic)), progress, when), topics };
}

// Whether you've started a set in a subject, in any topic: a subject you have isn't taken off your campus. (Whether a
// set is started doesn't depend on the day, so any day will do.)
export async function startedIn(userId: string, category: string): Promise<boolean> {
  const { progress, sets } = await subjectRead(userId, category);
  return subjectStats(sets, progress, { today: dayKey(new Date(), "UTC"), timeZone: "UTC" }).started > 0;
}

// How many of your player cards in these sets started fading since a day: fading now, and not then.
function fadedSince(sets: readonly CountedSet[], progress: ReturnType<typeof bySet>, when: When, since: Day): number {
  const then: When = { today: since, timeZone: when.timeZone };
  return sets.reduce((n, set) => n + Object.values(progress[set._id]?.questions ?? {}).filter((q) => isFading(q, when) && !isFading(q, then)).length, 0);
}

// Today's timetable and fading cards across your subjects, for the day's first load: from the topics you study in
// each, so a set in another topic is never picked, not even as new; the path you follow still comes first,
// in any topic. Each class keeps its set's titles, so the campus shows them without looking the set up again. stadium:
// where the day's match is (the last period), worked out by the stadium (services/stadium.ts, stadiumPeriod). since:
// back after days away, your last day with a class; faded counts the player cards that started fading after it, for
// the coach's welcome back.
export async function planToday(
  userId: string,
  subjects: readonly { category: string; topics?: readonly string[] | null }[],
  when: When,
  path: PathPeriod | null = null,
  stadium: StadiumPeriod | null = null,
  since: Day | null = null,
): Promise<PlannedDay> {
  if (!subjects.length) return { timetable: [], fading: [], faded: 0 };
  const categories = subjects.map((s) => s.category);
  const studied = new Map(subjects.map((s) => [s.category, s.topics ?? null]));
  const progress = bySet(await allProgressOf(userId));
  const inSubjects = (await countedSets(categories, Object.keys(progress))).filter((s) => categories.includes(s.category));
  const sets = inSubjects.filter((s) => studiesTopic(studied.get(s.category), s.topic));
  const titles = new Map(inSubjects.map((s) => [s._id, { topic: s.topic, subtopic: s.subtopic, category: s.category }]));
  const timetable = planDay({ sets, progress, subjects: categories, today: when.today, timeZone: when.timeZone, path, stadium }).map((period) => ({
    ...period,
    set: period.kind === "class" ? (titles.get(period.setId) ?? null) : null,
  }));
  return { timetable, fading: fadingByTopic(sets, progress, when), faded: since ? fadedSince(sets, progress, when, since) : 0 };
}

// The path you follow (P2-07), while you can still see it: where you are along it, for the campus (its trail and tile),
// the coach and the report card, and its current step as today's first period (planToday). Three reads: the path, its
// steps' sets, and your progress in them; your test outs come with your player.
export async function followedPath(userId: string, paths: PlayerDoc["paths"] | undefined, when: When): Promise<{ summary: CampusPath; period: PathPeriod | null } | null> {
  const id = paths?.active ? String(paths.active) : null;
  if (!id) return null;
  const path = await pathById(id);
  if (!path || !canSee(path, userId)) return null;
  const version = versionOf(path);
  const sets = await stepSetsOf(version.steps.map((s) => s.setId));
  const progress = await progressInSets(userId, [...sets.keys()]);
  const along = pathProgress({ pathId: id, category: version.category, steps: version.steps, sets, progress, testedOut: paths?.testedOut ?? [], when });
  const current = along.current;
  return {
    summary: {
      _id: id,
      title: version.title,
      category: version.category,
      done: along.done,
      total: along.total,
      setIds: [...new Set(along.steps.map((s) => s.set._id))],
      current: current
        ? { n: along.steps.indexOf(current) + 1, stepId: current.step.id, setId: current.set._id, name: current.step.title || current.set.title, category: current.set.category, step: current.step.flashcardIds ? testedOutKey(id, current.step.id) : null }
        : null,
    },
    period: pathPeriod(id, version.title, along),
  };
}
