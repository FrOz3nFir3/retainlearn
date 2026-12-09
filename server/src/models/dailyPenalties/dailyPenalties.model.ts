// The daily penalties (Phase 4, PLAN 5.7): one try per player, topic and day, and a topic's table for a day.
import { Types } from "mongoose";
import DailyPenalties from "#models/dailyPenalties/dailyPenalties.mongo.ts";
import type { DailyPenaltiesDoc } from "#models/dailyPenalties/dailyPenalties.mongo.ts";
import type { Day, PenaltiesDone, PenaltiesTable } from "@retainlearn/core";

const oid = (id: string) => new Types.ObjectId(id);
const isDuplicateKey = (error: unknown) => (error as { code?: number } | null)?.code === 11000;

// Your tries on a day, by topic: the ones done, as the stadium shows them (one begun and never finished scores 0).
export async function penaltiesOn(userId: string, day: Day): Promise<Map<string, PenaltiesDone>> {
  const tries = await DailyPenalties.find({ userId: oid(userId), day }, { arena: 1, status: 1, score: 1, shots: 1, questions: 1 }).lean<DailyPenaltiesDoc[]>();
  return new Map(tries.map((t) => [t.arena, doneOf(t)]));
}

// A try as the stadium shows it: its score, and each penalty's goal or miss (the ones not taken are misses).
export const doneOf = (t: Pick<DailyPenaltiesDoc, "score" | "shots" | "questions">): PenaltiesDone => ({
  score: t.score ?? 0,
  goals: (t.questions ?? []).map((_, i) => Boolean(t.shots?.[i]?.goal)),
});

export const penaltiesTry = (userId: string, arena: string, day: Day): Promise<DailyPenaltiesDoc | null> =>
  DailyPenalties.findOne({ userId: oid(userId), arena, day }).lean<DailyPenaltiesDoc>();

export const penaltiesTryById = (id: string, userId: string): Promise<DailyPenaltiesDoc | null> =>
  Types.ObjectId.isValid(id) ? DailyPenalties.findOne({ _id: oid(id), userId: oid(userId) }).lean<DailyPenaltiesDoc>() : Promise.resolve(null);

// Today's try begun, once: "taken" when you've begun one in this topic today already (the unique index decides).
export async function startPenalties(input: {
  userId: string;
  arena: string;
  subject: string;
  topic: string;
  day: Day;
  extraTime: boolean;
  questions: { questionId: string; setId: string; seconds: number; options: number }[];
  at: Date;
}): Promise<DailyPenaltiesDoc | "taken"> {
  try {
    const made = await DailyPenalties.create({
      userId: oid(input.userId),
      arena: input.arena,
      subject: input.subject,
      topic: input.topic,
      day: input.day,
      extraTime: input.extraTime,
      questions: input.questions.map((q) => ({ questionId: oid(q.questionId), setId: oid(q.setId), seconds: q.seconds, options: q.options })),
      status: "started",
      startedAt: input.at,
    });
    return made.toObject() as DailyPenaltiesDoc;
  } catch (error) {
    if (isDuplicateKey(error)) return "taken";
    throw error;
  }
}

// A try begun, finished with its shots: once only (false: it was finished already).
export async function finishPenalties(id: Types.ObjectId, result: Pick<DailyPenaltiesDoc, "shots" | "score" | "goals"> & { doneAt: Date }): Promise<boolean> {
  const updated = await DailyPenalties.updateOne({ _id: id, status: "started" }, { $set: { ...result, status: "done" } });
  return updated.modifiedCount === 1;
}

export const TABLE_ROWS = 10;

// A topic's table for a day: the best TABLE_ROWS finished tries (a tie to whoever finished first), with their players'
// public names, and your place. One aggregation, and a count for your place.
export async function penaltiesTable(arena: string, day: Day, userId: string | null): Promise<PenaltiesTable> {
  type Row = { _id: Types.ObjectId; userId: Types.ObjectId; score: number; goals: number; username?: string; name?: string };
  const [result] = await DailyPenalties.aggregate<{ top: Row[]; players: { n: number }[] }>([
    { $match: { arena, day, status: "done" } },
    { $sort: { score: -1, doneAt: 1, _id: 1 } },
    {
      $facet: {
        top: [
          { $limit: TABLE_ROWS },
          // Only the public name leaves the users collection (PLAN 14.11, MongoDB rule 5).
          { $lookup: { from: "users", localField: "userId", foreignField: "_id", pipeline: [{ $project: { _id: 0, username: 1, name: 1 } }], as: "u" } },
          { $project: { userId: 1, score: 1, goals: 1, username: { $arrayElemAt: ["$u.username", 0] }, name: { $arrayElemAt: ["$u.name", 0] } } },
        ],
        players: [{ $count: "n" }],
      },
    },
  ]);
  const rows = (result?.top ?? []).map((row, i) => ({
    rank: i + 1,
    username: row.username ?? "",
    name: row.name || row.username || "A former player",
    score: row.score ?? 0,
    goals: row.goals ?? 0,
    you: userId != null && String(row.userId) === userId,
  }));
  let you: PenaltiesTable["you"] = null;
  if (userId) {
    const mine = await DailyPenalties.findOne({ userId: oid(userId), arena, day, status: "done" }, { score: 1, doneAt: 1 }).lean<DailyPenaltiesDoc>();
    if (mine) {
      const ahead = await DailyPenalties.countDocuments({ arena, day, status: "done", $or: [{ score: { $gt: mine.score } }, { score: mine.score, doneAt: { $lt: mine.doneAt } }] });
      you = { rank: ahead + 1, score: mine.score ?? 0 };
    }
  }
  return { rows, you, players: result?.players[0]?.n ?? 0 };
}
