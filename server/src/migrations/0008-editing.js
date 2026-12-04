// The editing API (PLAN 14.14, point 7): what it reads that today's data doesn't have yet.
// - Each study set's `contentAt`, the content's version, from `updatedAt` where it has none (updatedAt itself is left as
//   it is).
// - Its history: each set's `logs[]` copied into `study_set_history` as `v: 1` entries, as they were written (the same
//   _id; timestamp → at, user → by, eventType → kind).
// - Its suggestions: each set's `reviewQueue[]` items copied into `study_set_suggestions` as legacy suggestions, as they
//   were (the same _id), which can only be declined and go when they'd have expired. Empty on production (2026-12-01).
// - The suggestions' indexes for the new reads: a set's open ones, the latest sent first; one open per person per set;
//   yours lately, for the daily cap. The `setId + at` index from 0003 goes.
// Copies only add what isn't there yet (by _id), so running it again changes nothing, and the second copy as the old
// editor goes (0009, with the new one) only adds what it wrote since. The old `logs` and `reviewQueue` stay in the sets
// until you decide (D-15).
import { ensureIndex } from "./ensureIndex.js";

export const id = "0008-editing";
export const description = "the editing API: each set's content version, its history and suggestions copied out (the old data stays), the suggestions' indexes";

const SUGGESTION_DAYS = 15;
const list = (value) => (Array.isArray(value) ? value : []);

// A history entry from one of a set's `logs[]` entries, as it was written.
export function historyFrom(setId, log, now = new Date()) {
  return {
    _id: log._id,
    setId,
    at: log.timestamp ?? now,
    by: log.user ?? null,
    kind: ["created", "updated", "deleted"].includes(log.eventType) ? log.eventType : "updated",
    summary: typeof log.summary === "string" && log.summary ? log.summary : "Edited",
    changes: list(log.changes),
    v: 1,
  };
}

// A legacy suggestion from one of a set's `reviewQueue[]` items, as it was.
export function suggestionFrom(setId, item, now = new Date()) {
  const sentAt = item.submittedAt ?? now;
  const { changeType, field, oldValue, newValue, oldDisplayText, newDisplayText, targetId, metadata } = item;
  return {
    _id: item._id,
    setId,
    by: item.submittedBy,
    at: sentAt,
    sentAt,
    expiresAt: item.expiresAt ?? new Date(new Date(sentAt).getTime() + SUGGESTION_DAYS * 864e5),
    version: 0,
    note: "",
    status: "legacy",
    changes: [],
    legacy: { changeType, field, oldValue, newValue, oldDisplayText, newDisplayText, targetId, metadata },
  };
}

// Adds the documents whose _id isn't in the collection yet; how many were (or, in a dry run, would be) added.
export async function copyIn(collection, docs, dryRun) {
  if (!docs.length) return 0;
  if (dryRun) return docs.length - (await collection.countDocuments({ _id: { $in: docs.map((d) => d._id) } }));
  const result = await collection.bulkWrite(
    docs.map((doc) => ({ updateOne: { filter: { _id: doc._id }, update: { $setOnInsert: doc }, upsert: true } })),
    { ordered: false },
  );
  return result.upsertedCount;
}

// The content versions, and the history and suggestions copied out: this migration's, and 0009's second copy.
export async function copyOut(db, { dryRun, log }) {
  const sets = db.collection("study_sets");

  const unversioned = { contentAt: { $exists: false } };
  const toVersion = await sets.countDocuments(unversioned);
  if (toVersion) {
    if (dryRun) log(`study_sets: ${toVersion} set(s) will get their content version (contentAt) from updatedAt`);
    else {
      await sets.updateMany(unversioned, [{ $set: { contentAt: { $ifNull: ["$updatedAt", "$$NOW"] } } }]);
      log(`study_sets: ${toVersion} set(s) got their content version (contentAt)`);
    }
  }

  const history = db.collection("study_set_history");
  const suggestions = db.collection("study_set_suggestions");
  const now = new Date();
  let entries = 0;
  let items = 0;
  const withOld = sets.find({ $or: [{ "logs.0": { $exists: true } }, { "reviewQueue.0": { $exists: true } }] }, { projection: { logs: 1, reviewQueue: 1 } });
  for await (const set of withOld) {
    entries += await copyIn(history, list(set.logs).map((entry) => historyFrom(set._id, entry, now)), dryRun);
    items += await copyIn(suggestions, list(set.reviewQueue).map((item) => suggestionFrom(set._id, item, now)), dryRun);
  }
  if (entries) log(`study_set_history: ${entries} entr${entries === 1 ? "y" : "ies"} ${dryRun ? "will be" : entries === 1 ? "was" : "were"} copied from the sets' logs`);
  if (items) log(`study_set_suggestions: ${items} suggestion(s) ${dryRun ? "will be" : "were"} copied from the sets' review queues, as legacy ones`);
}

export async function up(db, ctx) {
  const { dryRun, log } = ctx;
  await copyOut(db, ctx);
  const suggestions = db.collection("study_set_suggestions");

  await ensureIndex(db, "study_set_suggestions", { setId: 1, status: 1, sentAt: -1 }, {}, ctx);
  await ensureIndex(db, "study_set_suggestions", { setId: 1, by: 1 }, { unique: true, partialFilterExpression: { status: "open" } }, ctx);
  await ensureIndex(db, "study_set_suggestions", { by: 1, sentAt: -1 }, {}, ctx);
  const old = (await suggestions.indexes().catch(() => [])).find((index) => JSON.stringify(index.key) === JSON.stringify({ setId: 1, at: -1 }));
  if (old) {
    if (dryRun) log(`study_set_suggestions setId + at: will be dropped (the open ones are read by setId + status + sentAt)`);
    else {
      await suggestions.dropIndex(old.name);
      log("study_set_suggestions setId + at: dropped");
    }
  }
}
