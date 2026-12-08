// The campus (PLAN 14.10): everything it shows, in one call. Two point reads on most loads (your player and today's
// activity); at the day's first load the timetable and fading cards are drawn up from your progress, and kept.
import type { Request, Response } from "express";
import { AddSubject, CampusQuery, CoachPatch, SettingsPatch, SubjectParams, dayKey, daysSince, subjectStatus } from "@retainlearn/core";
import type { AddedSubject, Campus, When } from "@retainlearn/core";
import { inputOf } from "#middleware/validate.ts";
import { userIdOf } from "#middleware/routeHelpers.ts";
import { SUBJECTS_ADDED_MAX, addSubject, campusPlayer, playerOf, removeSubject, updateCoach, updateSettings } from "#models/players/players.model.ts";
import { activityOf } from "#models/activity/activity.model.ts";
import { classLeftDetail } from "#models/progress/progress.model.ts";
import { setCounts } from "#models/studySets/studySets.model.ts";
import { followedPath, planToday, subjectSummary, subjectsFromProgress } from "#services/campus.ts";
import { stadiumPeriod } from "#services/stadium.ts";

export const campusInput = { query: CampusQuery };
export const addSubjectInput = { query: CampusQuery, body: AddSubject };
export const removeSubjectInput = { params: SubjectParams };
export const settingsInput = { query: CampusQuery, body: SettingsPatch };
export const coachInput = { query: CampusQuery, body: CoachPatch };

// GET /api/campus?tz=Asia/Kolkata
export async function getCampus(req: Request, res: Response) {
  const { query } = inputOf<typeof campusInput>(res);
  const userId = userIdOf(req);
  const when: When = { today: dayKey(new Date(), query.tz), timeZone: query.tz };
  const player = await playerOf(userId, query.tz, () => subjectsFromProgress(userId, when));
  const subjects = player.subjects ?? [];
  const shown = campusPlayer(player, when.today);
  // A class left halfway today: what the coach says of it, read alongside today's plan.
  const left = shown.classLeft?.day === when.today ? shown.classLeft : null;
  // The path you follow: where you are along it, and its current step, today's first period when the day is planned.
  const followed = await followedPath(userId, player.paths, when);
  // Back after days away: the player cards that started fading since your last class are counted as the day is planned
  // (from the progress read for it), and kept with it.
  const since = shown.away ? (player.streak?.lastDay ?? null) : null;
  const [day, detail, sets] = await Promise.all([
    activityOf(userId, when.today, async () => {
      const categories = subjects.map((s) => s.category);
      return planToday(userId, categories, when, followed?.period ?? null, await stadiumPeriod(userId, categories, when), since);
    }),
    left ? classLeftDetail(userId, left.setId, left.key) : null,
    setCounts(subjects.map((s) => s.category)),
  ]);
  res.json({
    day: when.today,
    player: {
      ...shown,
      classLeft: left && detail ? { ...left, ...detail } : shown.classLeft,
      away: shown.away && { ...shown.away, faded: day.faded },
      path: followed?.summary ?? null,
    },
    subjects: subjects.map((s) => ({
      category: s.category,
      plot: s.plot,
      started: s.started,
      mastery: s.mastery,
      missed: s.missed,
      lastAt: s.lastAt ? new Date(s.lastAt).toISOString() : null,
      status: subjectStatus({ empty: false, started: s.started, daysAgo: s.lastAt ? daysSince(s.lastAt, when) : null }),
      sets: sets.get(s.category) ?? 0,
    })),
    timetable: day.timetable,
    fading: day.fading,
    today: { xp: day.xp, answers: day.answers },
  } satisfies Campus);
}

// POST /api/campus/subjects?tz=…  { name }: the subject's building on your campus, before you study it. Your player is
// made first if this is before your first visit; the subject's summary is worked out, as after a class, in case you
// have progress in it already. 201 when it's put up, 200 when it was there.
export async function postSubject(req: Request, res: Response) {
  const { query, body } = inputOf<typeof addSubjectInput>(res);
  const userId = userIdOf(req);
  const when: When = { today: dayKey(new Date(), query.tz), timeZone: query.tz };
  const player = await playerOf(userId, query.tz, () => subjectsFromProgress(userId, when));
  const answer = { name: body.name } satisfies AddedSubject;
  if (player.subjects?.some((s) => s.category === body.name)) return res.json(answer);
  const added = await addSubject(userId, await subjectSummary(userId, body.name, when));
  if (added === "full") return res.status(409).json({ error: `Your campus has ${SUBJECTS_ADDED_MAX} subjects, the most it can hold. Take one away first.` });
  res.status(added === "added" ? 201 : 200).json(answer);
}

// DELETE /api/campus/subjects/:name: the subject's building taken down, while you haven't started it. 409 when you
// have: it stays, with your progress.
export async function deleteSubject(req: Request, res: Response) {
  const { params } = inputOf<typeof removeSubjectInput>(res);
  const removed = await removeSubject(userIdOf(req), params.name);
  if (removed === "kept") return res.status(409).json({ error: "You've started studying this subject, so it stays on your campus." });
  res.status(204).end();
}

// PATCH /api/campus/settings?tz=…  { studyView }: some of your settings, the ones sent. Your player is made first if
// this is before your first visit. Answers with what was saved.
export async function patchSettings(req: Request, res: Response) {
  const { query, body } = inputOf<typeof settingsInput>(res);
  const userId = userIdOf(req);
  const when: When = { today: dayKey(new Date(), query.tz), timeZone: query.tz };
  await playerOf(userId, query.tz, () => subjectsFromProgress(userId, when));
  await updateSettings(userId, body);
  res.json(body);
}

// PATCH /api/campus/coach?tz=…  { heard?, quiet?, toured? }: what the coach has told you, so it isn't told twice, and
// a day you said "Later". Your player is made first if this is before your first visit. Answers with what was saved.
export async function patchCoach(req: Request, res: Response) {
  const { query, body } = inputOf<typeof coachInput>(res);
  const userId = userIdOf(req);
  const when: When = { today: dayKey(new Date(), query.tz), timeZone: query.tz };
  await playerOf(userId, query.tz, () => subjectsFromProgress(userId, when));
  await updateCoach(userId, body);
  res.json(body);
}
