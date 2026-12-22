// The campus: everything it shows, in one call. Two point reads on most loads (your player and today's
// activity); at the day's first load the timetable and fading cards are drawn up from your progress, and kept.
import type { Request, Response } from "express";
import { AddSubject, BREAK_MAX_DAYS, CampusQuery, CoachPatch, SettingsPatch, SubjectParams, SubjectTopicsPatch, dayKey, daysBetween, daysSince, studiedTopics, studiesTopic, subjectStatus } from "@retainlearn/core";
import type { AddedSubject, Campus, When } from "@retainlearn/core";
import { inputOf } from "#middleware/validate.ts";
import { userIdOf } from "#middleware/routeHelpers.ts";
import { SUBJECTS_ADDED_MAX, addSubject, campusPlayer, campusTopicsOf, playerOf, removeSubject, setSubjectTopics, updateCoach, updateSettings } from "#models/players/players.model.ts";
import { activityOf, replanToday } from "#models/activity/activity.model.ts";
import { classLeftDetail } from "#models/progress/progress.model.ts";
import { subjectTopics } from "#models/studySets/studySets.model.ts";
import { followedPath, planToday, startedIn, subjectSummary, subjectsFromProgress } from "#services/campus.ts";
import { stadiumPeriod } from "#services/stadium.ts";

export const campusInput = { query: CampusQuery };
export const addSubjectInput = { query: CampusQuery, body: AddSubject };
export const subjectTopicsInput = { params: SubjectParams, query: CampusQuery, body: SubjectTopicsPatch };
export const removeSubjectInput = { params: SubjectParams };

const NOT_THE_SUBJECTS = { error: "Choose at least one of this subject's topics." };

// The topics to keep from the ones chosen (null: all of them): only the subject's own, null when they're all of them,
// and an empty list when none is (refused).
async function topicsToKeep(name: string, chosen: readonly string[] | null | undefined): Promise<string[] | null> {
  if (!chosen) return null;
  return studiedTopics(chosen, (await subjectTopics([name])).get(name) ?? []);
}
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
  const categories = subjects.map((s) => s.category);
  const [day, detail, topics] = await Promise.all([
    activityOf(userId, when.today, async () => planToday(userId, subjects, when, followed?.period ?? null, await stadiumPeriod(userId, categories, when), since)),
    left ? classLeftDetail(userId, left.setId, left.key) : null,
    subjectTopics(categories),
  ]);
  res.json({
    day: when.today,
    player: {
      ...shown,
      classLeft: left && detail ? { ...left, ...detail } : shown.classLeft,
      away: shown.away && { ...shown.away, faded: day.faded },
      path: followed?.summary ?? null,
    },
    subjects: subjects.map((s) => {
      const all = topics.get(s.category) ?? [];
      const studied = s.topics ? [...s.topics] : null;
      return {
        category: s.category,
        plot: s.plot,
        started: s.started,
        mastery: s.mastery,
        missed: s.missed,
        lastAt: s.lastAt ? new Date(s.lastAt).toISOString() : null,
        status: subjectStatus({ empty: false, started: s.started, daysAgo: s.lastAt ? daysSince(s.lastAt, when) : null }),
        sets: all.reduce((n, t) => n + (studiesTopic(studied, t.name) ? t.sets : 0), 0),
        topics: studied,
        topicCount: all.length,
      };
    }),
    timetable: day.timetable,
    fading: day.fading,
    today: { xp: day.xp, answers: day.answers },
  } satisfies Campus);
}

// POST /api/campus/subjects?tz=…  { name, topics? }: the subject's building on your campus, before you study it, with
// the topics you study there (left out: all). Your player is made first if this is before your first visit; the
// subject's summary is worked out, as after a class, in case you have progress in it already. 201 when it's put up,
// 200 when it was there (its topics as they were).
export async function postSubject(req: Request, res: Response) {
  const { query, body } = inputOf<typeof addSubjectInput>(res);
  const userId = userIdOf(req);
  const when: When = { today: dayKey(new Date(), query.tz), timeZone: query.tz };
  const player = await playerOf(userId, query.tz, () => subjectsFromProgress(userId, when));
  const there = player.subjects?.find((s) => s.category === body.name);
  if (there) return res.json({ name: body.name, topics: there.topics ? [...there.topics] : null } satisfies AddedSubject);
  const topics = await topicsToKeep(body.name, body.topics);
  if (topics?.length === 0) return res.status(400).json(NOT_THE_SUBJECTS);
  const added = await addSubject(userId, { ...(await subjectSummary(userId, body.name, when, topics)), topics });
  if (added === "full") return res.status(409).json({ error: `Your campus has ${SUBJECTS_ADDED_MAX} subjects, the most it can hold. Take one away first.` });
  res.status(added === "added" ? 201 : 200).json({ name: body.name, topics } satisfies AddedSubject);
}

// PATCH /api/campus/subjects/:name?tz=…  { topics }: the topics you study in a subject on your campus (null: all of
// them), with its summary in them. Today's timetable is drawn up again at the next load, unless a period of it is done.
export async function patchSubjectTopics(req: Request, res: Response) {
  const { params, query, body } = inputOf<typeof subjectTopicsInput>(res);
  const userId = userIdOf(req);
  const when: When = { today: dayKey(new Date(), query.tz), timeZone: query.tz };
  const notThere = { error: "This subject isn't on your campus." };
  if (!(await campusTopicsOf(userId, params.name))) return res.status(404).json(notThere);
  const topics = await topicsToKeep(params.name, body.topics);
  if (topics?.length === 0) return res.status(400).json(NOT_THE_SUBJECTS);
  // Taken off meanwhile: still not there.
  if (!(await setSubjectTopics(userId, { ...(await subjectSummary(userId, params.name, when, topics)), topics }))) return res.status(404).json(notThere);
  await replanToday(userId, when.today);
  res.json({ name: params.name, topics } satisfies AddedSubject);
}

// DELETE /api/campus/subjects/:name: the subject's building taken down, while you haven't started it in any topic
// (its summary counts only the topics you study, so your progress is read too). 409 when you have: it stays, with your
// progress.
export async function deleteSubject(req: Request, res: Response) {
  const { params } = inputOf<typeof removeSubjectInput>(res);
  const userId = userIdOf(req);
  const kept = (await startedIn(userId, params.name)) || (await removeSubject(userId, params.name)) === "kept";
  if (kept) return res.status(409).json({ error: "You've started studying this subject, so it stays on your campus." });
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

// PATCH /api/campus/coach?tz=…  { heard?, quiet?, toured?, days?, awayUntil?, pick? }: what the coach has told you,
// so it isn't told twice, a day you said "Later", and what you've told them (CoachPatch). A break ends 1 to
// BREAK_MAX_DAYS days after today where you are. Your player is made first if this is before your first visit.
// Answers with what was saved.
export async function patchCoach(req: Request, res: Response) {
  const { query, body } = inputOf<typeof coachInput>(res);
  const userId = userIdOf(req);
  const when: When = { today: dayKey(new Date(), query.tz), timeZone: query.tz };
  if (body.awayUntil) {
    const days = daysBetween(when.today, body.awayUntil);
    if (days < 1 || days > BREAK_MAX_DAYS) return res.status(400).json({ error: `A break ends 1 to ${BREAK_MAX_DAYS} days from today.` });
  }
  await playerOf(userId, query.tz, () => subjectsFromProgress(userId, when));
  await updateCoach(userId, body);
  res.json(body);
}
