// Your activity, one document per day: the day's timetable and fading player cards, worked out at its first load
// so they don't reshuffle, then what you did.
import { Types } from "mongoose";
import Activity from "#models/activity/activity.mongo.ts";
import type { ActivityDoc } from "#models/activity/activity.mongo.ts";
import { XP } from "@retainlearn/core";
import type { Campus, ClassMode, Day, StudyDay } from "@retainlearn/core";
import { isDuplicateKey, oid } from "#models/db.ts";

export type PlannedPeriod = Campus["timetable"][number];
export type Fading = Campus["fading"];
// faded: back after days away, the player cards that started fading meanwhile (the coach's welcome back).
export type PlannedDay = { timetable: PlannedPeriod[]; fading: Fading; faded: number };
export type StoredDay = PlannedDay & { xp: number; answers: number; doneAt: Date | null };

// The day as the campus reads it. A period's why and set are kept as they were planned (planDay's shapes).
const fromDoc = (doc: ActivityDoc | null): StoredDay => ({
  timetable: (doc?.timetable ?? []).map(({ kind, setId, mode, arena, subject, topic, why, step, set, done }) => ({
    kind,
    ...(setId ? { setId: String(setId) } : {}),
    ...(mode ? { mode } : {}),
    ...(arena ? { arena, subject: subject ?? "", topic: topic ?? "" } : {}),
    why,
    ...(step ? { step } : {}),
    done: done ?? false,
    set: set ?? null,
  })) as PlannedPeriod[],
  fading: (doc?.fading ?? []).map(({ category, topic, count }) => ({ category: category ?? "", topic: topic ?? "", count: count ?? 0 })),
  faded: doc?.faded ?? 0,
  xp: doc?.xp ?? 0,
  answers: doc?.answers ?? 0,
  doneAt: doc?.doneAt ?? null,
});

// Today's activity. At the day's first load the timetable and fading player cards are drawn up by plan() and kept. A plan
// with no classes isn't kept: a new player's first class can put something on today's timetable at the next load.
// Planning again is cheap then, since there's next to nothing to read.
export async function activityOf(userId: string, day: Day, plan: () => Promise<PlannedDay>): Promise<StoredDay> {
  const filter = { userId: oid(userId), day };
  const found = await Activity.findOne(filter).lean<ActivityDoc>();
  if (found?.timetable?.length) return fromDoc(found);
  const { timetable, fading, faded } = await plan();
  if (!timetable.length) return { ...fromDoc(found), fading, faded };
  try {
    const saved = await Activity.findOneAndUpdate(
      filter,
      { $set: { timetable: timetable.map((p) => (p.kind === "class" ? { ...p, setId: oid(p.setId) } : p)), fading, faded } },
      { upsert: true, returnDocument: "after" },
    ).lean<ActivityDoc>();
    return fromDoc(saved);
  } catch (error) {
    if (!isDuplicateKey(error)) throw error;
    return fromDoc(await Activity.findOne(filter).lean<ActivityDoc>()); // planned by another load at the same moment
  }
}

// Today's timetable planned again at the next load, as following a path or testing out of its step changes its first
// period; unless a period is done already today, which keeps today as it is (the path's step comes from tomorrow).
export async function replanToday(userId: string, day: Day): Promise<void> {
  await Activity.updateOne({ userId: oid(userId), day, "timetable.done": { $ne: true } }, { $set: { timetable: [] } });
}

// The days you studied from a day on (up to another, when given), the oldest first: one read on the userId + day index.
// A day whose document a campus visit made, with nothing answered, isn't one.
export async function studyDays(userId: string, from: Day, to?: Day): Promise<StudyDay[]> {
  return Activity.find({ userId: oid(userId), day: { $gte: from, ...(to ? { $lte: to } : {}) }, answers: { $gt: 0 } }, { _id: 0, day: 1, answers: 1 })
    .sort({ day: 1 })
    .lean<StudyDay[]>();
}

// The first day you studied, if any: the first on the userId + day index.
export async function firstStudyDay(userId: string): Promise<Day | null> {
  const first = await Activity.findOne({ userId: oid(userId), answers: { $gt: 0 } }, { _id: 0, day: 1 }).sort({ day: 1 }).lean<{ day: Day }>();
  return first?.day ?? null;
}

// Answers and XP from a saved batch, added to the day.
export async function countAnswers(userId: string, day: Day, answers: number, xp: number): Promise<void> {
  await Activity.updateOne({ userId: oid(userId), day }, { $inc: { answers, xp } }, { upsert: true });
}

// A finished class ticks off its period on the day's timetable (the first one for that set and kind of class not
// done yet). When that was the last one, the timetable's bonus XP is given, once. Returns the bonus given (0 or 50).
export async function finishPeriod(userId: string, day: Day, setId: string, mode: ClassMode, at: Date): Promise<number> {
  const filter = { userId: oid(userId), day };
  const ticked = await Activity.findOneAndUpdate(
    { ...filter, timetable: { $elemMatch: { kind: "class", setId: oid(setId), mode, done: false } } },
    { $set: { "timetable.$.done": true } },
    { returnDocument: "after" },
  ).lean<ActivityDoc>();
  return ringBell(filter, ticked, at);
}

// A match or the daily penalties played ticks off the day's match period (any match counts, whichever was planned: the
// timetable is a suggestion). Returns the bonus given (0 or 50).
export async function finishMatchPeriod(userId: string, day: Day, at: Date): Promise<number> {
  const filter = { userId: oid(userId), day };
  const ticked = await Activity.findOneAndUpdate({ ...filter, timetable: { $elemMatch: { kind: "match", done: false } } }, { $set: { "timetable.$.done": true } }, { returnDocument: "after" }).lean<ActivityDoc>();
  return ringBell(filter, ticked, at);
}

// After a set's quizzes are reset, there's nothing left to retry in it, so today's periods to retry what was missed
// there could never be done: they come off the timetable. If the rest is all done, the bell rings, as when the last
// period is done. (Left empty, the timetable is drawn up again at the campus's next load.) Returns the bonus given.
export async function dropRetryPeriods(userId: string, day: Day, setId: string, at: Date): Promise<number> {
  const filter = { userId: oid(userId), day };
  const retry = { kind: "class", setId: oid(setId), mode: "retryMissed", done: false };
  const pulled = await Activity.findOneAndUpdate({ ...filter, timetable: { $elemMatch: retry } }, { $pull: { timetable: retry } }, { returnDocument: "after" }).lean<ActivityDoc>();
  return ringBell(filter, pulled, at);
}

// The last bell: once every period on the day's timetable is done, its bonus XP, given once. Returns the bonus given
// (0 or 50).
async function ringBell(filter: { userId: Types.ObjectId; day: Day }, day: ActivityDoc | null, at: Date): Promise<number> {
  if (!day?.timetable?.length || !day.timetable.every((p) => p.done)) return 0;
  const bonus = await Activity.updateOne({ ...filter, doneAt: { $exists: false } }, { $set: { doneAt: at }, $inc: { xp: XP.timetableDone } });
  return bonus.modifiedCount ? XP.timetableDone : 0;
}
