// The report card: your progress in every set you've started, your player's totals, and the days you studied, in one
// call. Four reads, side by side: your player by its id, your progress and your days on their userId indexes, and your
// paths' skills.
import type { Request, Response } from "express";
import { ReportCardQuery, STUDY_DAYS, dayAfter, dayKey } from "@retainlearn/core";
import type { ReportCard } from "@retainlearn/core";
import { inputOf } from "#middleware/validate.ts";
import { userIdOf } from "#middleware/routeHelpers.ts";
import { studyDays } from "#models/activity/activity.model.ts";
import { pathsOf, playerTotals } from "#models/players/players.model.ts";
import { reportCardSets } from "#models/progress/progress.model.ts";

export const reportCardInput = { query: ReportCardQuery };

// GET /api/report-card?tz=Asia/Kolkata
export async function getReportCard(req: Request, res: Response) {
  const { query } = inputOf<typeof reportCardInput>(res);
  const userId = userIdOf(req);
  const today = dayKey(new Date(), query.tz);
  const [totals, sets, paths, days] = await Promise.all([playerTotals(userId, today), reportCardSets(userId, { today, timeZone: query.tz }), pathsOf(userId), studyDays(userId, dayAfter(today, 1 - STUDY_DAYS))]);
  const skills = paths.skills.map((s) => ({ pathId: s.pathId, title: s.title, at: s.at.toISOString() }));
  res.json({ ...totals, sets, skills, days } satisfies ReportCard);
}
