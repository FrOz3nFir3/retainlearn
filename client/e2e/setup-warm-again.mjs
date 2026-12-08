// For warm-again.mjs, once after a fresh seed: Lee studies the JavaScript set once (a finished review through the API),
// then his Programming is made cold by moving that study 6 days back (his player's subject and his progress). Prints
// what it saved and moved, and how Programming stands now.
// Needs: a fresh seed; the API. Writes to retainlearn_e2e only (lib.mjs's guard).
// Run from client/: node e2e/setup-warm-again.mjs
import { ObjectId, apiAs, withE2eDatabase } from "./lib.mjs";

const SET = "000000000000000000000b01";
const CONST_CARD = "000000000000000000000c01";
const LEE = "000000000000000000000a02";
// Days are counted in this machine's time zone, as the browser's are in warm-again.mjs.
const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
const lee = await apiAs("lee_learner");
await lee(`/campus?tz=${encodeURIComponent(tz)}`);
const r = await lee(`/study-sets/${SET}/answers`, { method: "POST", body: JSON.stringify({ timeZone: tz, classKey: `review:1:${Date.now().toString(36)}`, mode: "review", seq: 1, finished: true, answers: [{ kind: "flashcard", itemId: CONST_CARD, knew: true, ms: 4000 }] }) });
console.log("class saved:", r.status);
if (!r.ok) process.exitCode = 1;
await withE2eDatabase(async (db) => {
  const past = new Date(Date.now() - 6 * 864e5);
  const leeId = new ObjectId(LEE);
  const p = await db.collection("players").updateOne({ _id: leeId, "subjects.category": "Programming" }, { $set: { "subjects.$.lastAt": past } });
  const q = await db.collection("progress").updateOne({ userId: leeId, setId: new ObjectId(SET) }, { $set: { lastAt: past } });
  console.log("moved back:", p.modifiedCount, q.modifiedCount);
});
const campus = await (await lee(`/campus?tz=${encodeURIComponent(tz)}`)).json();
console.log("Programming is now:", campus.subjects.find((s) => s.category === "Programming")?.status);
