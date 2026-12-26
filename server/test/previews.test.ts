// Link previews and crawlers that don't run the app ask what a public page is called: a study set's, a subject's or a
// path's title and description, as a signed-out visitor would see it. Only once it's listed: a new account's set or
// path waits a while before it is (against spam), and until then its link shows the site's own preview.
import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { ObjectId } from "mongodb";
import { pathHead, setHead, subjectHead, tabTitle } from "@retainlearn/core";
import type { Preview } from "@retainlearn/core";
import { startApi } from "./helpers.js";
import { ids } from "./fixtures.js";
import StudySet from "#models/studySets/studySets.mongo.ts";
import Path from "#models/paths/paths.mongo.ts";

const unlisted = new ObjectId("000000000000000000000f01");
const science = new ObjectId("000000000000000000000f02");
const openPath = new ObjectId("000000000000000000000f03");
const secretPath = new ObjectId("000000000000000000000f04");
const newPath = new ObjectId("000000000000000000000f05");
const listedSet = new ObjectId("000000000000000000000f06");
const thinSet = new ObjectId("000000000000000000000f07");

let t: Awaited<ReturnType<typeof startApi>>;
before(async () => {
  t = await startApi();
  // Five flashcards each, but the thin one's: fewer and a set stays out of search (and has no preview).
  const five = [1, 2, 3, 4, 5].map((n) => ({ _id: new ObjectId(), question: `<p>Q${n}?</p>`, answer: `<p>A${n}.</p>` }));
  const set = (_id: ObjectId, category: string, topic: string, subtopic: string, more: object = {}) => ({
    _id, category, topic, subtopic, description: "", author: ids.author, contentAt: new Date(), reviewers: [ids.author], flashcards: five, questions: [], ...more,
  });
  await StudySet.collection.insertMany([
    set(unlisted, "Programming", "JavaScript", "Not listed yet", { listed: false, listAt: new Date("2099-01-01") }),
    set(science, "Computer Science", "Graphs", "Shortest paths", { description: "<p>Dijkstra &amp; friends</p>" }),
    set(listedSet, "Programming", "JavaScript", "Closures", { description: "Functions that remember." }),
    set(thinSet, "Astronomy", "Planets", "Rocky ones", { flashcards: five.slice(0, 2), questions: [] }),
  ]);
  const step = (id: string) => ({ id, setId: String(ids.js), flashcardIds: null, title: "" });
  await Path.collection.insertMany([
    { _id: openPath, title: "Web basics", category: "Programming", description: "", visibility: "public", steps: [step("s1"), step("s2")], authorId: ids.author, editorIds: [], deletedAt: null, contentAt: new Date() },
    { _id: secretPath, title: "My notes", category: "Programming", description: "", visibility: "private", steps: [step("s1")], authorId: ids.author, editorIds: [], deletedAt: null, contentAt: new Date() },
    { _id: newPath, title: "Brand new", category: "Programming", description: "", visibility: "public", steps: [step("s1")], authorId: ids.author, editorIds: [], deletedAt: null, contentAt: new Date(), listed: false, listAt: new Date("2099-01-01") },
  ]);
});
after(async () => {
  await t?.stop();
});

const preview = (path: string) => t.api(`/api/previews?path=${encodeURIComponent(path)}`);
const read = async (path: string): Promise<Preview> => {
  const res = await preview(path);
  assert.equal(res.status, 200, `${path}: ${res.status} ${await res.clone().text()}`);
  return (await res.json()) as Preview;
};

test("a listed set's preview is its page's title and description, kept by caches for an hour", async () => {
  const res = await preview(`/study-sets/${listedSet}`);
  assert.equal(res.status, 200);
  assert.equal(res.headers.get("cache-control"), "public, max-age=3600");
  const head = setHead({ topic: "JavaScript", subtopic: "Closures", category: "Programming", description: "Functions that remember.", listed: true, flashcards: 5, questions: 0 });
  assert.deepEqual(await res.json(), { title: tabTitle(head.title), description: head.description });
  assert.deepEqual(await read(`/study-sets/${listedSet}/`), await read(`/study-sets/${listedSet}`));
});

test("a set with fewer than five flashcards and questions, and a subject with only such sets, have no preview", async () => {
  assert.equal((await preview(`/study-sets/${thinSet}`)).status, 404);
  assert.equal((await preview("/subjects/Astronomy")).status, 404);
});

test("a set's HTML description comes as plain text; a set not listed yet has no preview", async () => {
  assert.equal((await read(`/study-sets/${science}`)).description, "Dijkstra & friends");
  assert.equal((await preview(`/study-sets/${unlisted}`)).status, 404);
});

test("a subject's preview counts its listed sets, with its name read from the link", async () => {
  const head = subjectHead({ name: "Computer Science", sets: 1, flashcards: 5, questions: 0, findable: 1 });
  assert.deepEqual(await read("/subjects/Computer%20Science"), { title: tabTitle(head.title), description: head.description });
  assert.equal((await preview("/subjects/Underwater%20Basketry")).status, 404);
  assert.equal((await preview("/subjects/%E0%A4%A")).status, 404);
});

test("a public path's preview says how many steps it has; a private one, or one not listed yet, has none", async () => {
  const head = pathHead({ title: "Web basics", category: "Programming", description: "", steps: 2, visible: true, listed: true });
  assert.deepEqual(await read(`/paths/${openPath}`), { title: tabTitle(head.title), description: head.description });
  assert.equal((await preview(`/paths/${secretPath}`)).status, 404);
  assert.equal((await preview(`/paths/${newPath}`)).status, 404);
});

test("anything else has no preview: unknown sets, other pages, a class inside a set", async () => {
  for (const path of [`/study-sets/${new ObjectId()}`, "/study-sets/nope", "/campus", "/subjects", `/study-sets/${ids.js}/review`, "https://example.com/study-sets/x"]) {
    assert.equal((await preview(path)).status, 404, path);
  }
  assert.equal((await t.api("/api/previews")).status, 400);
});
