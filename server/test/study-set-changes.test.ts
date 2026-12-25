// Editing a study set: its editors' saves, applied in one write with one history entry, clashing
// change by change with what others changed meanwhile; everyone else's one open suggestion, replaced or withdrawn, and
// its review change by change; undo; the limits; its reviewers and reports; and the content version, moved by edits
// only. Runs on the fixtures (fixtures.js): a set with its history and the old queue's suggestion, as 0008 copied them
// out.
import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";
import type {
  Change,
  Flashcard,
  Question,
  ReviewerSearchResult,
  StudySetContent,
  StudySetHistoryPage,
  StudySetMade,
  StudySetReviewers,
  StudySetSaved,
  StudySetSuggestions,
  SuggestionReviewed,
  SuggestionSent,
} from "@retainlearn/core";
import { startApi } from "./helpers.js";
import { ids, PASSWORD } from "./fixtures.js";
import Users from "../src/models/users/users.mongo.js";
import StudySetSuggestion from "#models/studySetSuggestions/studySetSuggestions.mongo.ts";
import StudySetReport from "../src/models/studySetReports/studySetReports.mongo.js";

const { ObjectId } = mongoose.Types;
const js = String(ids.js);
const bio = String(ids.bio);
const newId = () => String(new ObjectId());

let t: Awaited<ReturnType<typeof startApi>>;
let ada: Record<string, string>; // the author: an editor
let lee: Record<string, string>; // a learner
let omar: Record<string, string>; // another
before(async () => {
  t = await startApi();
  await Users.create([{ name: "Omar Other", username: "omar_other", email: "omar@example.test", password: PASSWORD }]);
  ada = await t.signIn("ada_author");
  lee = await t.signIn("lee_learner");
  omar = await t.signIn("omar_other");
});
after(async () => {
  await t?.stop();
});

const send = (method: string, path: string, who: Record<string, string> | null, body?: unknown) =>
  t.api(path, { method, headers: who ?? { "Content-Type": "application/json" }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
const read = async <T>(res: Response, status = 200): Promise<T> => {
  assert.equal(res.status, status, `${res.status}: ${await res.clone().text()}`);
  return (await res.json()) as T;
};
const contentOf = async (setId = js) => read<StudySetContent>(await send("GET", `/api/study-sets/${setId}`, null));
const save = async (who: Record<string, string>, changes: Change[], status = 200, setId = js) => {
  const { version } = await contentOf(setId);
  return read<StudySetSaved & { problems?: string[] }>(await send("POST", `/api/study-sets/${setId}/changes`, who, { version, changes }), status);
};
const cardFields = ({ _id, ...rest }: Flashcard) => rest;
const questionFields = ({ _id, ...rest }: Question) => rest;
const newCard = (text: string) => ({ question: `<p>${text}?</p>`, answer: `<p>${text}.</p>`, recall: null });

test("an editor's save applies in one write with one history entry; anyone else is told to suggest; a visitor to sign in", async () => {
  const before = await contentOf();
  const question = before.questions[0] as Question;
  const added = newId();
  const saved = await save(ada, [
    { kind: "addFlashcard", id: added, flashcard: newCard("What is hoisting") },
    { kind: "editQuestion", id: question._id, before: { difficulty: null, explanation: "" }, after: { difficulty: "easy", explanation: "<p>A const binding is fixed once made.</p>" } },
  ]);
  assert.deepEqual({ applied: saved.applied, clashes: saved.clashes }, { applied: 2, clashes: [] });
  const after = await contentOf();
  assert.ok(saved.version > before.version, "the content's version moved");
  assert.equal(after.version, saved.version);
  assert.equal(after.flashcards.at(-1)?._id, added);
  assert.deepEqual([after.questions[0]?.difficulty, after.questions[0]?.explanation], ["easy", "<p>A const binding is fixed once made.</p>"]);
  const history = await read<StudySetHistoryPage>(await send("GET", `/api/study-sets/${js}/history`, null));
  assert.deepEqual([history.entries[0]?.kind, history.entries[0]?.summary, history.entries[0]?.by?.username, history.entries[0]?.v], ["saved", "Added 1 flashcard and edited 1 question", "ada_author", 2]);

  const change: Change = { kind: "editFlashcard", id: added, before: { answer: "<p>What is hoisting.</p>" }, after: { answer: "<p>Lee's answer.</p>" } };
  assert.match((await read<{ error: string }>(await send("POST", `/api/study-sets/${js}/changes`, lee, { version: after.version, changes: [change] }), 403)).error, /suggest/);
  assert.equal((await send("POST", `/api/study-sets/${js}/changes`, null, { version: after.version, changes: [change] })).status, 401);
});

test("a change to an item someone else changed meanwhile clashes, with their version; the rest still save", async () => {
  const start = await contentOf();
  const [first, second] = start.flashcards as [Flashcard, Flashcard];
  await save(ada, [{ kind: "editFlashcard", id: first._id, before: { answer: first.answer }, after: { answer: "<p>Changed first.</p>" } }]);
  // A second editor's draft from before that save: the same flashcard, and another.
  const stale = await read<StudySetSaved>(
    await send("POST", `/api/study-sets/${js}/changes`, ada, {
      version: start.version,
      changes: [
        { kind: "editFlashcard", id: first._id, before: { answer: first.answer }, after: { answer: "<p>Mine instead.</p>" } },
        { kind: "editFlashcard", id: second._id, before: { question: second.question }, after: { question: "<p>A clearer question?</p>" } },
      ],
    }),
  );
  assert.equal(stale.applied, 1);
  assert.equal(stale.clashes.length, 1);
  const clash = stale.clashes[0];
  assert.equal(clash?.reason, "changed");
  assert.equal((clash?.now as Flashcard).answer, "<p>Changed first.</p>", "the clash shows their version");
  const now = await contentOf();
  assert.deepEqual([now.flashcards[0]?.answer, now.flashcards[1]?.question], ["<p>Changed first.</p>", "<p>A clearer question?</p>"]);
});

test("two saves at once, of different items: both apply", async () => {
  const { flashcards, version } = await contentOf(bio);
  const card = flashcards[0] as Flashcard;
  const [a, b] = await Promise.all([
    send("POST", `/api/study-sets/${bio}/changes`, ada, { version, changes: [{ kind: "addFlashcard", id: newId(), flashcard: newCard("What is a ribosome") }] }),
    send("POST", `/api/study-sets/${bio}/changes`, ada, { version, changes: [{ kind: "editFlashcard", id: card._id, before: { answer: card.answer }, after: { answer: "<p>The mitochondria.</p>" } }] }),
  ]);
  assert.deepEqual([(await read<StudySetSaved>(a)).applied, (await read<StudySetSaved>(b)).applied], [1, 1]);
  const now = await contentOf(bio);
  assert.equal(now.flashcards.length, 2);
  assert.equal(now.flashcards[0]?.answer, "<p>The mitochondria.</p>");
});

test("a save that would be wrong is refused whole; HTML is made safe", async () => {
  const { questions } = await contentOf();
  const question = questions[0] as Question;
  const wrong = await save(ada, [{ kind: "editQuestion", id: question._id, before: { wrongAnswers: question.wrongAnswers }, after: { wrongAnswers: ["No", "Yes"] } }], 400);
  assert.deepEqual(wrong.problems, ["Question 1 offers its right answer as a wrong one too."]);
  assert.deepEqual((await contentOf()).questions[0]?.wrongAnswers, question.wrongAnswers, "nothing changed");

  const unsafe = newId();
  await save(ada, [{ kind: "addFlashcard", id: unsafe, flashcard: { question: "<p>Safe?</p>", answer: '<p onclick="alert(1)">Yes <a href="https://example.com">see</a></p><script>alert(2)</script>', recall: null } }]);
  const stored = (await contentOf()).flashcards.find((f) => f._id === unsafe)?.answer ?? "";
  assert.doesNotMatch(stored, /onclick|<script/);
  assert.match(stored, /rel="nofollow ugc noopener noreferrer"/);
});

test("suggestions: one open per person, replaced when sent again, withdrawn; reviewers see every one, anyone else their own", async () => {
  const { flashcards, version } = await contentOf();
  const card = flashcards[0] as Flashcard;
  const edit = (answer: string): Change => ({ kind: "editFlashcard", id: card._id, before: { answer: card.answer }, after: { answer } });
  await read(await send("PUT", `/api/study-sets/${js}/suggestions/mine`, lee, { version, changes: [edit("<p>One.</p>"), { kind: "addFlashcard", id: newId(), flashcard: newCard("Two") }], note: "Clearer" }));
  const replaced = await read<{ suggestion: { changes: unknown[]; note: string } }>(await send("PUT", `/api/study-sets/${js}/suggestions/mine`, lee, { version, changes: [edit("<p>Better.</p>")] }));
  assert.deepEqual([replaced.suggestion.changes.length, replaced.suggestion.note], [1, ""]);
  assert.equal(await StudySetSuggestion.countDocuments({ setId: ids.js, by: ids.learner, status: "open" }), 1, "one open suggestion");

  const seen = await read<StudySetSuggestions>(await send("GET", `/api/study-sets/${js}/suggestions`, ada));
  assert.deepEqual(seen.suggestions.map((s) => [s.by?.username, s.status]), [["lee_learner", "open"], ["lee_learner", "legacy"]], "theirs, and the old editor's (copied by 0008)");
  assert.deepEqual((await read<StudySetSuggestions>(await send("GET", `/api/study-sets/${js}/suggestions`, omar))).suggestions, [], "someone else sees only their own");
  assert.match((await read<{ error: string }>(await send("PUT", `/api/study-sets/${js}/suggestions/mine`, ada, { version, changes: [edit("<p>X.</p>")] }), 409)).error, /save your changes/);

  await read(await send("DELETE", `/api/study-sets/${js}/suggestions/mine`, lee));
  assert.equal(await StudySetSuggestion.countDocuments({ setId: ids.js, by: ids.learner, status: "open" }), 0);
  assert.equal((await send("DELETE", `/api/study-sets/${js}/suggestions/mine`, lee)).status, 404);
});

test("a reviewer accepts part of a suggestion: live as one entry crediting both, the rest declined; a question needs its new flashcard", async () => {
  const { flashcards, version } = await contentOf();
  const card = flashcards[1] as Flashcard;
  const [newCardId, newQuestionId] = [newId(), newId()];
  const sent = await read<{ suggestion: { _id: string; changes: { _id: string }[] } }>(
    await send("PUT", `/api/study-sets/${js}/suggestions/mine`, lee, {
      version,
      changes: [
        { kind: "addFlashcard", id: newCardId, flashcard: newCard("What is a closure") },
        { kind: "addQuestion", id: newQuestionId, question: { question: "<p>Does a closure keep its scope?</p>", answer: "Yes", wrongAnswers: ["No"], flashcardId: newCardId, difficulty: null, explanation: "" } },
        { kind: "editFlashcard", id: card._id, before: { answer: card.answer }, after: { answer: "<p>Lee's take.</p>" } },
      ],
    }),
  );
  const [addCard, addQuestion, editCard] = sent.suggestion.changes.map((c) => c._id) as [string, string, string];
  const path = `/api/study-sets/${js}/suggestions/${sent.suggestion._id}/review`;
  assert.deepEqual((await read<{ needs: string[] }>(await send("POST", path, ada, { accept: [addQuestion] }), 400)).needs, [addQuestion]);
  assert.equal((await send("POST", path, lee, { accept: [addCard] })).status, 403, "only its reviewers decide");

  const reviewed = await read<SuggestionReviewed>(await send("POST", path, ada, { accept: [addCard, addQuestion], note: "Thanks: the answer stays as it is." }));
  assert.deepEqual([reviewed.status, reviewed.applied, reviewed.clashes], ["partly", 2, []]);
  const now = await contentOf();
  assert.ok(now.flashcards.some((f) => f._id === newCardId));
  assert.equal(now.questions.find((q) => q._id === newQuestionId)?.flashcardId, newCardId);
  assert.equal(now.flashcards.find((f) => f._id === card._id)?.answer, card.answer, "the declined one isn't applied");
  const entry = (await read<StudySetHistoryPage>(await send("GET", `/api/study-sets/${js}/history`, null))).entries[0];
  assert.deepEqual([entry?.kind, entry?.by?.username, entry?.suggestion?.by?.username], ["accepted", "ada_author", "lee_learner"]);
  const mine = (await read<StudySetSuggestions>(await send("GET", `/api/study-sets/${js}/suggestions`, lee))).suggestions.find((s) => s._id === sent.suggestion._id);
  assert.deepEqual(mine?.changes.map((c) => c.status), ["accepted", "accepted", "declined"], "whoever sent it sees what became of each change");
  assert.deepEqual([mine?.review?.by?.username, mine?.review?.note], ["ada_author", "Thanks: the answer stays as it is."], "and who decided, with their note");
  assert.equal((await send("POST", path, ada, { accept: [] })).status, 409, "decided already");
  void editCard;
});

test("a suggestion from the old editor can only be declined", async () => {
  const legacy = (await read<StudySetSuggestions>(await send("GET", `/api/study-sets/${js}/suggestions`, ada))).suggestions.find((s) => s.status === "legacy");
  assert.ok(legacy?.legacy?.summary);
  const path = `/api/study-sets/${js}/suggestions/${legacy?._id}/review`;
  assert.equal((await send("POST", path, ada, { accept: [newId()] })).status, 400);
  assert.equal((await read<SuggestionReviewed>(await send("POST", path, ada, { accept: [] }))).status, "declined");
});

test("undo: each change's opposite as a new save, a deleted flashcard and its question back where they were; again, it's refused", async () => {
  const start = await contentOf();
  const card = start.flashcards[0] as Flashcard;
  const linked = start.questions.find((q) => q.flashcardId === card._id) as Question;
  await save(ada, [
    { kind: "editDetails", before: { description: start.description }, after: { description: "<p>Shorter.</p>" } },
    { kind: "deleteQuestion", id: linked._id, before: questionFields(linked) },
    { kind: "deleteFlashcard", id: card._id, before: cardFields(card) },
  ]);
  const page = await read<StudySetHistoryPage>(await send("GET", `/api/study-sets/${js}/history`, null));
  const entry = page.entries[0];
  const undone = await read<StudySetSaved>(await send("POST", `/api/study-sets/${js}/history/${entry?._id}/undo`, ada));
  assert.deepEqual([undone.applied, undone.clashes], [3, []]);
  const back = await contentOf();
  assert.deepEqual({ description: back.description, flashcards: back.flashcards, questions: back.questions }, { description: start.description, flashcards: start.flashcards, questions: start.questions });
  assert.equal((await send("POST", `/api/study-sets/${js}/history/${entry?._id}/undo`, ada)).status, 409, "undone already");
  const after = await read<StudySetHistoryPage>(await send("GET", `/api/study-sets/${js}/history`, null));
  assert.deepEqual([after.entries[0]?.kind, after.entries[0]?.undoes, after.entries[1]?.undone?.by?.username], ["undo", entry?._id, "ada_author"]);
  const old = after.entries.find((e) => e.v === 1) ?? (await read<StudySetHistoryPage>(await send("GET", `/api/study-sets/${js}/history?search=Created`, null))).entries[0];
  assert.equal(old?.v, 1, "the old history came across (0008)");
  assert.equal((await send("POST", `/api/study-sets/${js}/history/${old?._id}/undo`, ada)).status, 409, "one from before can't be undone");
  assert.equal((await send("POST", `/api/study-sets/${js}/history/${entry?._id}/undo`, lee)).status, 403);
});

test("undo with a clash: an item changed since the save stays as it is now and is said; the rest is undone", async () => {
  const start = await contentOf();
  const [first, second] = start.flashcards as [Flashcard, Flashcard];
  const answerOf = (set: StudySetContent, card: Flashcard) => set.flashcards.find((f) => f._id === card._id)?.answer;
  await save(ada, [
    { kind: "editFlashcard", id: first._id, before: { answer: first.answer }, after: { answer: "<p>Saved.</p>" } },
    { kind: "editFlashcard", id: second._id, before: { answer: second.answer }, after: { answer: "<p>Saved too.</p>" } },
  ]);
  const entry = (await read<StudySetHistoryPage>(await send("GET", `/api/study-sets/${js}/history`, null))).entries[0];
  await save(ada, [{ kind: "editFlashcard", id: second._id, before: { answer: "<p>Saved too.</p>" }, after: { answer: "<p>Changed after.</p>" } }]);
  const undone = await read<StudySetSaved>(await send("POST", `/api/study-sets/${js}/history/${entry?._id}/undo`, ada));
  assert.equal(undone.applied, 1);
  assert.deepEqual(undone.clashes.map((c) => [c.reason, (c.now as Flashcard).answer]), [["changed", "<p>Changed after.</p>"]]);
  const now = await contentOf();
  assert.deepEqual([answerOf(now, first), answerOf(now, second)], [first.answer, "<p>Changed after.</p>"]);
  const history = await read<StudySetHistoryPage>(await send("GET", `/api/study-sets/${js}/history`, null));
  assert.equal(history.entries.find((e) => e._id === entry?._id)?.undone?.by?.username, "ada_author", "the save counts as undone");
  await save(ada, [{ kind: "editFlashcard", id: second._id, before: { answer: "<p>Changed after.</p>" }, after: { answer: second.answer } }]);
});

test("history pages by time and searches what entries say", async () => {
  const first = await read<StudySetHistoryPage>(await send("GET", `/api/study-sets/${js}/history`, null));
  assert.ok(first.entries.length > 0);
  const times = first.entries.map((e) => e.at);
  assert.deepEqual(times, [...times].sort().reverse(), "newest first");
  const older = await read<StudySetHistoryPage>(await send("GET", `/api/study-sets/${js}/history?before=${encodeURIComponent(times.at(-1) as string)}`, null));
  assert.ok(older.entries.every((e) => e.at < (times.at(-1) as string)));
  const found = await read<StudySetHistoryPage>(await send("GET", `/api/study-sets/${js}/history?search=undo`, null));
  assert.ok(found.entries.length === 0 || found.entries.every((e) => /undo/i.test(e.summary)));
  assert.equal((await send("GET", `/api/study-sets/${newId()}/history`, null)).status, 404);
});

test("the limits: 200 changes a save; a few suggestions a day per person", async () => {
  const { version } = await contentOf(bio);
  const tooMany = Array.from({ length: 201 }, () => ({ kind: "addFlashcard", id: newId(), flashcard: newCard("Many") }));
  assert.equal((await send("POST", `/api/study-sets/${bio}/changes`, ada, { version, changes: tooMany })).status, 400);
  // 20 sent by Omar today, to other sets (decided ones count too).
  const now = new Date();
  const omarId = (await Users.findOne({ username: "omar_other" }, { _id: 1 }).lean<{ _id: InstanceType<typeof ObjectId> }>())?._id;
  await StudySetSuggestion.collection.insertMany(
    Array.from({ length: 20 }, () => ({ setId: new ObjectId(), by: omarId, at: now, sentAt: now, expiresAt: new Date(now.getTime() + 864e5), status: "declined", changes: [] })),
  );
  const capped = await send("PUT", `/api/study-sets/${bio}/suggestions/mine`, omar, { version, changes: [{ kind: "addFlashcard", id: newId(), flashcard: newCard("One more") }] });
  assert.equal(capped.status, 429);
});

test("reviewers: listed for them only, added by username, never the author removed; the content version stays", async () => {
  const { version } = await contentOf(bio);
  assert.equal((await send("GET", `/api/study-sets/${bio}/reviewers`, lee)).status, 403);
  const added = await read<StudySetReviewers>(await send("POST", `/api/study-sets/${bio}/reviewers`, ada, { usernames: ["lee_learner"] }));
  assert.deepEqual(added.reviewers.map((r) => [r.username, r.author]), [["ada_author", true], ["lee_learner", false]]);
  assert.equal((await contentOf(bio)).version, version, "who reviews it isn't its content");
  assert.equal((await send("POST", `/api/study-sets/${bio}/reviewers`, ada, { usernames: ["nobody_here"] })).status, 404);
  assert.equal((await send("DELETE", `/api/study-sets/${bio}/reviewers/ada_author`, lee)).status, 400, "the author always reviews it");
  const removed = await read<StudySetReviewers>(await send("DELETE", `/api/study-sets/${bio}/reviewers/lee_learner`, ada));
  assert.deepEqual(removed.reviewers.map((r) => r.username), ["ada_author"]);
});

test("reporting a set: not your own, once per person", async () => {
  assert.equal((await send("POST", `/api/study-sets/${js}/report`, ada, { reason: "spam" })).status, 400);
  await read(await send("POST", `/api/study-sets/${js}/report`, lee, { reason: "wrong", note: "Question 1 is off" }));
  await read(await send("POST", `/api/study-sets/${js}/report`, lee, { reason: "spam" }));
  assert.equal(await StudySetReport.countDocuments({ setId: ids.js }), 1);
});

// Being an editor of one set gives no rights on another, whatever the request names (an editor's own set's id in its
// body or query is never read): only the set in the address counts.
test("an editor of another set has no rights on this one, whatever the request names; on their own set, they have", async () => {
  const leeSet = (await read<StudySetMade>(await send("POST", "/api/study-sets", lee, { topic: "Verbs", subtopic: "Basics", category: "Spanish" }), 201))._id;
  const reviewersOfJs = async () => (await read<StudySetReviewers>(await send("GET", `/api/study-sets/${js}/reviewers`, ada))).reviewers.map((r) => r.username);
  const before = await reviewersOfJs();
  const stray = { _id: leeSet, id: leeSet, setId: leeSet };
  assert.equal((await send("POST", `/api/study-sets/${js}/reviewers`, lee, { usernames: ["lee_learner"], ...stray })).status, 403);
  assert.equal((await send("DELETE", `/api/study-sets/${js}/reviewers/ada_author`, lee, stray)).status, 403);
  assert.equal((await send("GET", `/api/study-sets/${js}/reviewers/search?search=ada&id=${leeSet}`, lee)).status, 403);
  assert.equal((await send("POST", `/api/study-sets/${js}/suggestions/${newId()}/review`, lee, { accept: [], note: "", ...stray })).status, 403);
  assert.equal((await send("POST", `/api/study-sets/${js}/history/${String(ids.edited)}/undo`, lee, stray)).status, 403);
  assert.deepEqual(await reviewersOfJs(), before);

  // On their own set they find people and add them.
  const found = await read<ReviewerSearchResult>(await send("GET", `/api/study-sets/${leeSet}/reviewers/search?search=ada`, lee));
  assert.deepEqual(found, { people: [{ username: "ada_author", name: "Ada Author" }], more: false });
  assert.equal((await send("GET", `/api/study-sets/${leeSet}/reviewers/search?search=a`, lee)).status, 400, "at least 2 characters");
  const added = await read<StudySetReviewers>(await send("POST", `/api/study-sets/${leeSet}/reviewers`, lee, { usernames: ["ada_author"] }));
  assert.deepEqual(added.reviewers.map((r) => r.username), ["lee_learner", "ada_author"]);
  // Its making is in its history, and isn't something to undo.
  const [made] = (await read<StudySetHistoryPage>(await send("GET", `/api/study-sets/${leeSet}/history`, null))).entries;
  assert.equal(made?.kind, "created");
  const undo = await send("POST", `/api/study-sets/${leeSet}/history/${made?._id}/undo`, lee);
  assert.deepEqual([undo.status, await undo.json()], [409, { error: "There's nothing to undo in this entry." }]);
});

test("asked the usual way only: switched on for items saved before it existed, kept, and switched off again", async () => {
  const before = await contentOf();
  const [card, other] = before.flashcards;
  const [question] = before.questions;
  assert.ok(card && other && question);
  assert.ok(!("usualOnly" in card) && !("usualOnly" in question), "not there on items saved before it existed");
  const on: Change[] = [
    { kind: "editFlashcard", id: card._id, before: { usualOnly: false }, after: { usualOnly: true } },
    { kind: "editQuestion", id: question._id, before: { usualOnly: false }, after: { usualOnly: true } },
  ];
  const saved = await save(ada, on);
  assert.deepEqual([saved.applied, saved.clashes.length], [2, 0], "no clash: off is the same as never set");
  const now = await contentOf();
  assert.equal(now.flashcards.find((f) => f._id === card._id)?.usualOnly, true);
  assert.equal(now.questions.find((q) => q._id === question._id)?.usualOnly, true);
  assert.ok(!("usualOnly" in (now.flashcards.find((f) => f._id === other._id) ?? {})), "the others say nothing");

  const off: Change[] = [{ kind: "editFlashcard", id: card._id, before: { usualOnly: true }, after: { usualOnly: false } }];
  assert.equal((await save(ada, off)).applied, 1);
  assert.ok(!("usualOnly" in ((await contentOf()).flashcards.find((f) => f._id === card._id) ?? {})), "off: not there, as before");
  await save(ada, [{ kind: "editQuestion", id: question._id, before: { usualOnly: true }, after: { usualOnly: false } }]);
});

test("a flashcard's recall overrides keep their keys as the answer names its parts: dots, a leading $ or +, up to 160 characters", async () => {
  const keys = ["1. The Creation Phase›Scope", "$state in Svelte›(text)", "+main›code const x = 1; x.y…", `main›${"x".repeat(150)}#2`];
  const recall = { mode: "auto" as const, points: Object.fromEntries(keys.map((key, i) => [key, i % 2 ? { hidden: true as const } : { label: `Prompt ${i}`, split: true as const }])) };
  const id = newId();
  await save(ada, [{ kind: "addFlashcard", id, flashcard: { ...newCard("Where do the keys go"), recall } }]);
  assert.deepEqual((await contentOf()).flashcards.find((f) => f._id === id)?.recall, recall);
  const [entry] = (await read<StudySetHistoryPage>(await send("GET", `/api/study-sets/${js}/history`, null))).entries;
  assert.deepEqual((entry?.changes[0] as Extract<Change, { kind: "addFlashcard" }>).flashcard.recall, recall, "kept in history too");

  const whole = { mode: "whole" as const, points: recall.points };
  const { version } = await contentOf();
  const sent = await read<SuggestionSent>(await send("PUT", `/api/study-sets/${js}/suggestions/mine`, lee, { version, changes: [{ kind: "editFlashcard", id, before: { recall }, after: { recall: whole } }] }));
  assert.deepEqual(sent.suggestion.changes[0]?.change, { kind: "editFlashcard", id, before: { recall }, after: { recall: whole } }, "and in a suggestion");
  await read(await send("DELETE", `/api/study-sets/${js}/suggestions/mine`, lee));

  const tooLong = { mode: "auto", points: { [`main›${"x".repeat(160)}`]: { hidden: true } } };
  assert.equal((await send("POST", `/api/study-sets/${js}/changes`, ada, { version, changes: [{ kind: "editFlashcard", id, before: { recall }, after: { recall: tooLong } }] })).status, 400);
});

test("a flashcard deleted from a set leaves its learners' progress, so it never stays fading or missed", async () => {
  const card = newId();
  await save(ada, [{ kind: "addFlashcard", id: card, flashcard: newCard("What is a closure") }]);
  const answers = { timeZone: "UTC", classKey: "review:pick:gone", mode: "review", seq: 1, finished: true, answers: [{ kind: "flashcard", itemId: card, knew: true, ms: 1000 }] };
  assert.equal((await send("POST", `/api/study-sets/${js}/answers`, lee, answers)).status, 200);
  const progress = async () => read<{ flashcards: Record<string, unknown> }>(await send("GET", `/api/study-sets/${js}/progress`, lee));
  assert.ok((await progress()).flashcards[card], "seen");
  const added = (await contentOf()).flashcards.find((f) => f._id === card) as Flashcard;
  await save(ada, [{ kind: "deleteFlashcard", id: card, before: cardFields(added) }]);
  assert.equal((await progress()).flashcards[card], undefined, "gone from Lee's progress");
});
