// Fades some of Lee's JavaScript player cards again, for another run of the training checks (stadium-training.mjs,
// stadium-turns-3d.mjs): training brings fading cards back to full strength, so after a run there's nothing to train.
// A card fades once more days than its level's interval have passed since Lee last remembered it (core's isFading,
// with the days counted in this machine's time zone, as the browser's are); this moves that day back on the cards
// remembered longest ago until N are fading (3 unless given). Prints how many were fading before and after.
// Needs: a fresh seed, then setup-stadium.mjs (no API). Writes to retainlearn_e2e only (lib.mjs's guard).
// Run from client/: node e2e/setup-fading.mjs [N]
import { INTERVALS, dayKey, isFading, isPlayerCard } from "@retainlearn/core";
import { withE2eDatabase } from "./lib.mjs";

const want = Number(process.argv[2] ?? 3);
if (!Number.isInteger(want) || want < 1) {
  console.error("How many cards? node e2e/setup-fading.mjs 3");
  process.exit(1);
}
const DAY = 24 * 60 * 60 * 1000;
const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
const when = { today: dayKey(new Date(), timeZone), timeZone };

await withE2eDatabase(async (db) => {
  const lee = await db.collection("users").findOne({ username: "lee_learner" });
  if (!lee) throw new Error("seed first: no lee_learner");
  const progress = await db.collection("progress").find({ userId: lee._id, "setInfo.category": "Programming", "setInfo.topic": "JavaScript" }).toArray();
  const cards = progress.flatMap((p) => Object.entries(p.questions ?? {}).flatMap(([id, q]) => (isPlayerCard(q) ? [{ progressId: p._id, id, q }] : [])));
  const fading = cards.filter((c) => isFading(c.q, when)).length;
  // The fresh ones remembered longest ago (a card with no date is already fading).
  const toFade = cards
    .filter((c) => !isFading(c.q, when))
    .sort((a, b) => new Date(a.q.refreshedAt) - new Date(b.q.refreshedAt))
    .slice(0, Math.max(0, want - fading));
  if (toFade.length) {
    await db.collection("progress").bulkWrite(
      toFade.map(({ progressId, id, q }) => {
        // Two days past its level's interval, so it's fading whatever the hour and wherever the API counts the day.
        const days = INTERVALS[Math.min(Math.floor(q.level), INTERVALS.length) - 1] + 2;
        return { updateOne: { filter: { _id: progressId }, update: { $set: { [`questions.${id}.refreshedAt`]: new Date(Date.now() - days * DAY) } } } };
      }),
    );
  }
  console.log(`Lee's JavaScript player cards: ${cards.length}; fading before: ${fading}, now: ${fading + toFade.length}`);
  if (fading + toFade.length < want) {
    console.log(`Fewer than ${want} cards to fade: run setup-stadium.mjs first (after a fresh seed).`);
    process.exitCode = 1;
  }
});
