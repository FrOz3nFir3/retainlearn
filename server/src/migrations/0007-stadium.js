// The stadium (Phase 4): the indexes of its two collections, which start empty. A match of yours still playing (left
// when you start another) and your matches lately; one daily penalties try per person, topic and day, and a topic's
// table for a day, best first.
// Also: today's activity had a `daily` list for the daily penalties, never written to (the penalties have their own
// collection, so the table can be read from it). Days made since hold it empty; it goes.
import { ensureIndex } from "./ensureIndex.js";

export const id = "0007-stadium";
export const description = "the indexes for matches and the daily penalties (still empty), and activity's unused daily list";

export async function up(db, ctx) {
  const { dryRun, log } = ctx;
  await ensureIndex(db, "matches", { userId: 1, status: 1 }, {}, ctx);
  await ensureIndex(db, "matches", { userId: 1, startedAt: -1 }, {}, ctx);
  await ensureIndex(db, "daily_penalties", { userId: 1, arena: 1, day: 1 }, { unique: true }, ctx);
  await ensureIndex(db, "daily_penalties", { arena: 1, day: 1, score: -1 }, {}, ctx);

  const activity = db.collection("activity");
  const unused = { daily: { $exists: true } };
  const filled = await activity.countDocuments({ "daily.0": { $exists: true } });
  if (filled) return ctx.fail(`activity: ${filled} day(s) have a daily penalties result in the old place; nothing writes there, so look before removing it`);
  const holding = await activity.countDocuments(unused);
  if (!holding) return;
  if (dryRun) return log(`activity: ${holding} day(s) will lose their empty, unused daily list`);
  await activity.updateMany(unused, { $unset: { daily: "" } });
  log(`activity: removed the empty, unused daily list from ${holding} day(s)`);
}
