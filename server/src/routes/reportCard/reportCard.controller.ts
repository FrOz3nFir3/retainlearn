// The report card: your progress in every set you've started, your player's totals, and the days you studied, in one
// call. Five reads, side by side: your player by its id, your progress, your days and your first day on their userId
// indexes, and your paths' skills. And the days of an earlier year, on their own; and someone's days on their public
// profile, when they show them.
import type { Request, Response } from "express";
import { ReportCardQuery, STUDY_DAYS, StudyDaysQuery, dayAfter, dayKey, z } from "@retainlearn/core";
import type { PublicStudyDays, ReportCard, StudyDaysReply } from "@retainlearn/core";
import { inputOf } from "#middleware/validate.ts";
import { userIdOf } from "#middleware/routeHelpers.ts";
import { firstStudyDay, studyDays } from "#models/activity/activity.model.ts";
import { pathsOf, playerTotals, studyDaysShownIn } from "#models/players/players.model.ts";
import { reportCardSets } from "#models/progress/progress.model.ts";
import { findUserByUsername } from "#models/users/users.model.js";

export const reportCardInput = { query: ReportCardQuery };
export const studyDaysInput = { query: StudyDaysQuery };
export const publicDaysInput = { params: z.object({ username: z.string().min(1).max(100) }) };

// GET /api/report-card?tz=Asia/Kolkata
export async function getReportCard(req: Request, res: Response) {
  const { query } = inputOf<typeof reportCardInput>(res);
  const userId = userIdOf(req);
  const today = dayKey(new Date(), query.tz);
  const [totals, sets, paths, days, first] = await Promise.all([
    playerTotals(userId, today),
    reportCardSets(userId, { today, timeZone: query.tz }),
    pathsOf(userId),
    studyDays(userId, dayAfter(today, 1 - STUDY_DAYS)),
    firstStudyDay(userId),
  ]);
  const skills = paths.skills.map((s) => ({ pathId: s.pathId, title: s.title, at: s.at.toISOString() }));
  res.json({ ...totals, sets, skills, days, years: yearsBefore(today, first) } satisfies ReportCard);
}

// Each year from your first day's up to the one before today's, the newest first.
function yearsBefore(today: string, first: string | null): number[] {
  const thisYear = Number(today.slice(0, 4));
  const from = first ? Number(first.slice(0, 4)) : thisYear;
  return Array.from({ length: Math.max(0, thisYear - from) }, (_, i) => thisYear - 1 - i);
}

// GET /api/report-card/days?year=2025
export async function getStudyDays(req: Request, res: Response) {
  const { query } = inputOf<typeof studyDaysInput>(res);
  res.json({ days: await studyDays(userIdOf(req), `${query.year}-01-01`, `${query.year}-12-31`) } satisfies StudyDaysReply);
}

// GET /api/users/:username/days (the users' router): public, and not cached, so turning it off hides them at once.
export async function getPublicStudyDays(_req: Request, res: Response) {
  const { params } = inputOf<typeof publicDaysInput>(res);
  const user = await findUserByUsername(params.username, { _id: 1 });
  if (!user) return res.status(404).json({ error: "User not found" });
  const timeZone = await studyDaysShownIn(String(user._id));
  if (!timeZone) return res.json({ days: null } satisfies PublicStudyDays);
  const today = dayKey(new Date(), timeZone);
  res.json({ days: await studyDays(String(user._id), dayAfter(today, 1 - STUDY_DAYS)), today } satisfies PublicStudyDays);
}
