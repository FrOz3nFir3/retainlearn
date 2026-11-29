// Matches in the stadium (Phase 4): dealt, then finished or left. The rules that deal and check them are core's
// (match.ts); this keeps them.
import { Types } from "mongoose";
import Match from "#models/matches/matches.mongo.ts";
import type { MatchDoc } from "#models/matches/matches.mongo.ts";
import type { MatchCard } from "@retainlearn/core";

const oid = (id: string) => new Types.ObjectId(id);

// A match of yours still playing (one at most: a new one leaves it first). On the userId + status index.
export const playingMatch = (userId: string): Promise<MatchDoc | null> => Match.findOne({ userId: oid(userId), status: "playing" }).lean<MatchDoc>();

// Your matches dealt and never kicked off: dropped, as nothing of them counts.
export async function dropDealt(userId: string): Promise<void> {
  await Match.deleteMany({ userId: oid(userId), status: "dealt" });
}

// A match dealt, kicked off: timed or relaxed. Once only (false: it was kicked off already, or it's gone).
export async function kickOff(id: Types.ObjectId, choice: { relaxed: boolean; extraTime?: boolean | undefined }, at: Date): Promise<boolean> {
  const extra = choice.extraTime === undefined ? {} : { extraTime: choice.extraTime };
  const result = await Match.updateOne({ _id: id, status: "dealt" }, { $set: { status: "playing", relaxed: choice.relaxed, ...extra, startedAt: at } });
  return result.modifiedCount === 1;
}

export const matchOf = (id: string, userId: string): Promise<MatchDoc | null> =>
  Types.ObjectId.isValid(id) ? Match.findOne({ _id: oid(id), userId: oid(userId) }).lean<MatchDoc>() : Promise.resolve(null);

const stored = (c: MatchCard) => ({ ...c, id: oid(c.id), setId: oid(c.setId) });
// A card as core plays it, from the stored one.
export const cardOf = (c: MatchDoc["mine"][number]): MatchCard => ({
  id: String(c.id),
  setId: String(c.setId),
  cost: c.cost,
  level: c.level,
  power: c.power,
  seconds: c.seconds,
  options: c.options,
  ...(c.reason ? { reason: c.reason } : {}),
});

export type NewMatchDoc = Omit<MatchDoc, "_id" | "mine" | "theirs" | "misses" | "status" | "userId" | "setId" | "pathId" | "exam"> & {
  userId: string;
  setId: string | null;
  pathId: string | null;
  exam: string | null;
  mine: MatchCard[];
  theirs: MatchCard[];
  misses: string[];
};
export async function createMatch(match: NewMatchDoc): Promise<MatchDoc> {
  const { userId, setId, pathId, exam, mine, theirs, misses, ...rest } = match;
  const made = await Match.create({
    ...rest,
    userId: oid(userId),
    setId: setId ? oid(setId) : null,
    pathId: pathId ? oid(pathId) : null,
    exam: exam ? oid(exam) : null,
    mine: mine.map(stored),
    theirs: theirs.map(stored),
    misses: misses.map(oid),
    status: "dealt",
  });
  return made.toObject() as MatchDoc;
}

// A match still playing, ended as finished or left, with what came of it: once only (false: it had ended already, so
// nothing more may count).
export async function endMatch(
  id: Types.ObjectId,
  ending: Pick<MatchDoc, "outcome" | "points" | "goldenGoal" | "trophies" | "xp" | "turns" | "endedAt"> & { status: "finished" | "left" },
): Promise<boolean> {
  const result = await Match.updateOne({ _id: id, status: "playing" }, { $set: ending });
  return result.modifiedCount === 1;
}
