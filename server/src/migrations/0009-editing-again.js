// The old editor goes (PLAN 14.14, point 7: the new one replaces it), so what it wrote since 0008 is copied out too, the
// second copy 0008 planned:
// - each set's history entries and review-queue items written since, with 0008's copyOut, unchanged (only what isn't
//   copied yet, by _id), and a content version for any set still without one;
// - the legacy suggestions the old editor accepted or rejected since (their item is no longer in its set's queue, or
//   the set is gone), removed: they were decided there. Only copies still waiting (status "legacy") go; the old queue
//   itself stays in the sets until you decide (D-15);
// - the index for a person's study sets, the last changed first: their profile's list, and how many they made in the
//   last day (the cap on making them).
// Running it again changes nothing.
import { ensureIndex } from "./ensureIndex.js";
import { copyOut } from "./0008-editing.js";

export const id = "0009-editing-again";
export const description = "what the old editor wrote since 0008, copied out again (legacy suggestions it decided since removed); the index on a person's sets";

const list = (value) => (Array.isArray(value) ? value : []);

export async function up(db, ctx) {
  const { dryRun, log } = ctx;
  await copyOut(db, ctx);

  const suggestions = db.collection("study_set_suggestions");
  const waiting = await suggestions.find({ status: "legacy" }, { projection: { setId: 1 } }).toArray();
  if (waiting.length) {
    const setIds = [...new Map(waiting.map((s) => [String(s.setId), s.setId])).values()];
    const queued = new Set(
      (await db.collection("study_sets").find({ _id: { $in: setIds } }, { projection: { "reviewQueue._id": 1 } }).toArray()).flatMap((set) =>
        list(set.reviewQueue).map((item) => String(item._id)),
      ),
    );
    const decided = waiting.filter((s) => !queued.has(String(s._id))).map((s) => s._id);
    if (decided.length && dryRun) log(`study_set_suggestions: ${decided.length} legacy suggestion(s) decided in the old editor since 0008 will be removed`);
    else if (decided.length) {
      const { deletedCount } = await suggestions.deleteMany({ _id: { $in: decided }, status: "legacy" });
      log(`study_set_suggestions: ${deletedCount} legacy suggestion(s) decided in the old editor since 0008 were removed`);
    }
  }

  await ensureIndex(db, "study_sets", { author: 1, updatedAt: -1 }, {}, ctx);
}
