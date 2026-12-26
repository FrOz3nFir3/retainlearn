// The sitemap names the pages worth a search engine's visitors: a listed study set with at least five flashcards and
// quiz questions together, and a subject with one such set. An empty set (its author hasn't filled it yet) still opens
// and is listed in the app, but waits outside the sitemap until it's filled. Each set's date is when its content last
// changed, and caches keep the sitemap for an hour.
import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { ObjectId } from "mongodb";
import { startApi } from "./helpers.js";
import { ids } from "./fixtures.js";
import StudySet from "#models/studySets/studySets.mongo.ts";

const full = new ObjectId("000000000000000000000e01");
const empty = new ObjectId("000000000000000000000e02");
const changed = new Date("2026-03-04T05:06:07.000Z");

let t: Awaited<ReturnType<typeof startApi>>;
before(async () => {
  t = await startApi();
  const set = (_id: ObjectId, category: string, flashcards: object[]) => ({
    _id, category, topic: "Rivers", subtopic: "Basics", description: "", author: ids.author, reviewers: [ids.author], flashcards, questions: [], contentAt: changed,
  });
  const card = (n: number) => ({ _id: new ObjectId(), question: `<p>Question ${n}?</p>`, answer: `<p>Answer ${n}.</p>` });
  await StudySet.collection.insertMany([set(full, "Geography", [1, 2, 3, 4, 5].map(card)), set(empty, "Astronomy", [])]);
  await StudySet.collection.updateOne({ _id: full }, { $set: { updatedAt: new Date("2026-12-01T00:00:00.000Z") } });
});
after(async () => {
  await t?.stop();
});

const read = async () => {
  const res = await t.api("/api/sitemap.xml");
  assert.equal(res.status, 200);
  return { xml: await res.text(), cache: res.headers.get("cache-control") };
};

test("a set with five flashcards and questions is in the sitemap, with its subject; an empty one and its subject wait", async () => {
  const { xml } = await read();
  assert.ok(xml.includes(`/study-sets/${full}</loc>`));
  assert.ok(xml.includes("/subjects/Geography</loc>"));
  assert.ok(!xml.includes(String(empty)));
  assert.ok(!xml.includes("/subjects/Astronomy"));
  assert.ok(!xml.includes(String(ids.js)), "the fixtures' set has three, too few");
});

test("a set's date is when its flashcards or questions last changed, not its last save", async () => {
  const { xml } = await read();
  const entry = xml.slice(xml.indexOf(`/study-sets/${full}</loc>`));
  assert.match(entry.slice(0, entry.indexOf("</url>")), new RegExp(`<lastmod>${changed.toISOString()}</lastmod>`));
});

test("caches keep the sitemap for an hour", async () => {
  assert.equal((await read()).cache, "public, max-age=3600");
});
