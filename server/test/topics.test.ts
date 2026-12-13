// Topics inside a subject: a subject's topics on the Subjects page and its search, which topics you study
// on your campus (what your building, its numbers and the timetable hold), a class in another topic adding it, and the
// search inside a subject's cards.
import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";
import type { AddedSubject, Campus, SubjectSearch, SubjectsPage } from "@retainlearn/core";
import { startApi } from "./helpers.js";
import { ids } from "./fixtures.js";
import StudySet from "../src/models/studySets/studySets.mongo.ts";

const IST = "Asia/Kolkata";
const tz = `tz=${encodeURIComponent(IST)}`;
const oid = () => new mongoose.Types.ObjectId();
const python = { set: oid(), card: oid(), question: oid() };

let t: Awaited<ReturnType<typeof startApi>>;
let lee: Record<string, string>;
before(async () => {
  t = await startApi();
  lee = await t.signIn("lee_learner");
  // Programming gets a Python set beside the fixtures' JavaScript one, and a Rust set nobody sees yet (a new account's).
  await StudySet.collection.insertMany([
    {
      _id: python.set,
      topic: "Python",
      subtopic: "Basics",
      category: "Programming",
      author: ids.author,
      reviewers: [ids.author],
      flashcards: [{ _id: python.card, question: "<p>What does <code>len()</code> return?</p>", answer: "<p>How many items a list, a string or a dictionary holds.</p>" }],
      questions: [{ _id: python.question, question: "<p>Which keyword starts a function?</p>", answer: "def", wrongAnswers: ["func", "lambda inside"], flashcardId: null }],
    },
    {
      topic: "Rust",
      subtopic: "Ownership",
      category: "Programming",
      author: ids.author,
      flashcards: [{ _id: oid(), question: "<p>Who owns a value?</p>", answer: "<p>One variable at a time.</p>" }],
      questions: [],
      listed: false,
      listAt: new Date("2099-01-01"),
    },
  ]);
});
after(async () => {
  await t?.stop();
});

const json = async <T>(path: string, init?: RequestInit): Promise<T> => (await t.api(path, init)).json() as Promise<T>;
const campus = (who = lee) => json<Campus>(`/api/campus?${tz}`, { headers: who });
const programming = async (who = lee) => (await campus(who)).subjects.find((s) => s.category === "Programming");
const add = (body: object) => t.api(`/api/campus/subjects?${tz}`, { method: "POST", headers: lee, body: JSON.stringify(body) });
const study = (topics: string[] | null, name = "Programming") =>
  t.api(`/api/campus/subjects/${encodeURIComponent(name)}?${tz}`, { method: "PATCH", headers: lee, body: JSON.stringify({ topics }) });
const classesToday = async () => (await campus()).timetable.flatMap((p) => (p.kind === "class" ? [p.set?.topic] : []));
const finishClass = (who: Record<string, string>, setId: string, itemId: string, classKey: string) =>
  t.api(`/api/study-sets/${setId}/answers`, {
    method: "POST",
    headers: who,
    body: JSON.stringify({ timeZone: IST, classKey, mode: "review", seq: 1, finished: true, answers: [{ kind: "flashcard", itemId, knew: true, ms: 5000 }] }),
  });

test("a subject lists its listed sets' topics; search finds a subject by a topic, and says which", async () => {
  const listing = async (query = "") => (await json<SubjectsPage>(`/api/subjects?${query}`)).subjects.find((s) => s.name === "Programming");
  assert.deepEqual((await listing())?.topics, [
    { name: "JavaScript", sets: 1 },
    { name: "Python", sets: 1 },
  ]);
  assert.equal((await listing())?.sets, 2, "not the Rust set nobody sees yet");
  assert.equal((await listing("search=PY"))?.found, "Python");
  assert.equal((await listing("search=java"))?.found, "JavaScript");
  assert.equal((await listing("search=prog"))?.found, null, "found by its name: it opens on all of it");
  assert.equal(await listing("search=rust"), undefined, "an unlisted set's topic isn't one yet");
  assert.deepEqual((await json<SubjectsPage>("/api/subjects?search=cells")).subjects.map((s) => [s.name, s.found]), [["Biology", null]], "one topic: nothing to mark");
});

test("the search inside a subject: sets by name, flashcards by question or answer, quiz questions by question alone", async () => {
  const search = (query: string) => json<SubjectSearch>(`/api/subjects/Programming/search?${query}`);
  const found = (r: SubjectSearch) => ({ sets: r.sets.map((s) => s.subtopic), flashcards: r.flashcards.map((f) => f.itemId), questions: r.questions.map((q) => q.itemId) });

  const byConst = await search("q=CONST");
  assert.deepEqual(found(byConst), { sets: [], flashcards: [String(ids.constCard)], questions: [byConst.questions[0]?.itemId ?? "?"] });
  assert.deepEqual(byConst.flashcards[0], { setId: String(ids.js), topic: "JavaScript", subtopic: "Fundamentals", itemId: String(ids.constCard), text: "What does const declare?", answer: null });
  assert.equal(byConst.questions[0]?.text, "Can a const binding be reassigned?");

  const byAnswer = await search("q=call%20stack");
  assert.deepEqual(byAnswer.flashcards.map((f) => [f.itemId, f.answer]), [[String(ids.loopCard), "Runs queued callbacks once the call stack is empty."]], "found by its answer, shown with it");
  assert.deepEqual(found(await search("q=lambda")), { sets: [], flashcards: [], questions: [] }, "a quiz question's answers stay unseen");
  assert.deepEqual(found(await search("q=owns")), { sets: [], flashcards: [], questions: [] }, "not an unlisted set's");
  assert.deepEqual(found(await search("q=python%20basics")), { sets: ["Basics"], flashcards: [], questions: [] }, "a set by its topic and name");
  assert.deepEqual((await search("q=what%20return")).flashcards.map((f) => f.itemId), [String(python.card)], "every word, anywhere in it");
  assert.deepEqual(found(await search("q=what&topic=python")), { sets: [], flashcards: [String(python.card)], questions: [] }, "one topic's sets");
  assert.deepEqual((await search("q=what")).total, { sets: 0, flashcards: 3, questions: 0 });
  assert.equal((await t.api("/api/subjects/Programming/search?q=%20")).status, 400);
  assert.equal((await t.api(`/api/subjects/Programming/search?q=${"x".repeat(101)}`)).status, 400);
});

test("a subject put on your campus with one topic: its building, numbers and timetable hold just that topic", async () => {
  assert.equal((await add({ name: "Programming", topics: ["Rust"] })).status, 400, "not one of its topics (nobody sees Rust yet)");
  const res = await add({ name: "programming", topics: ["python"] });
  assert.equal(res.status, 201);
  assert.deepEqual((await res.json()) as AddedSubject, { name: "Programming", topics: ["Python"] }, "named as the subject names it");
  const subject = await programming();
  assert.deepEqual([subject?.sets, subject?.topics, subject?.topicCount], [1, ["Python"], 2]);
  assert.deepEqual(await classesToday(), ["Python"], "never JavaScript, not even as new");
  assert.deepEqual((await (await add({ name: "Programming" })).json()) as AddedSubject, { name: "Programming", topics: ["Python"] }, "there already: its topics stay");
});

test("changing the topics you study: only the subject's own, every one of them is all, and today is planned again", async () => {
  assert.equal((await study([])).status, 400, "at least one");
  assert.equal((await study(["Rust"])).status, 400);
  assert.equal((await study(["Python"], "Biology")).status, 404, "not on your campus");
  assert.equal((await t.api(`/api/campus/subjects/Programming?${tz}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: '{"topics":null}' })).status, 401);

  const res = await study(["javascript"]);
  assert.deepEqual((await res.json()) as AddedSubject, { name: "Programming", topics: ["JavaScript"] });
  assert.deepEqual(await classesToday(), ["JavaScript"], "with nothing done yet, today is drawn up again");
  assert.deepEqual((await (await study(["Python", "JAVASCRIPT"])).json()) as AddedSubject, { name: "Programming", topics: null });
  assert.deepEqual([(await programming())?.sets, (await programming())?.topics], [2, null]);
});

test("a class in a topic you don't study adds it; taking a subject off goes by your progress in every topic", async () => {
  await study(["Python"]);
  assert.equal((await finishClass(lee, String(ids.js), String(ids.constCard), "review:js:1")).status, 200);
  const subject = await programming();
  assert.deepEqual([subject?.topics, subject?.started, subject?.sets], [["Python", "JavaScript"], 1, 2]);

  await study(["Python"]);
  assert.equal((await programming())?.started, 0, "its numbers count the topics you study");
  assert.equal((await t.api("/api/campus/subjects/Programming", { method: "DELETE", headers: lee })).status, 409, "your JavaScript keeps it on your campus");
});

test("a class that puts a subject on your campus starts it with its topic, in a subject with two or more", async () => {
  const ada = await t.signIn("ada_author");
  assert.equal((await finishClass(ada, String(python.set), String(python.card), "review:py:1")).status, 200);
  const subject = await programming(ada);
  assert.deepEqual([subject?.topics, subject?.sets, subject?.started], [["Python"], 1, 1]);
});
