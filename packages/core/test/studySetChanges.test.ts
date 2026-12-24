import { test } from "node:test";
import assert from "node:assert/strict";
import { Changes, answerText, applyChanges, changeNeeds, diffSets, missingNeeds, reverseChanges, summarizeChanges } from "@retainlearn/core";
import type { Change, EditableSet, Flashcard, Question } from "@retainlearn/core";

// Ids as MongoDB makes them: 24 hexadecimal digits.
const id = (n: number) => n.toString(16).padStart(24, "0");
const card = (n: number, extra: Partial<Flashcard> = {}): Flashcard => ({ _id: id(n), question: `<p>Flashcard ${n}?</p>`, answer: `<p>Answer ${n}</p>`, recall: null, ...extra });
const question = (n: number, flashcard: number | null, extra: Partial<Question> = {}): Question => ({
  _id: id(100 + n),
  question: `<p>Question ${n}?</p>`,
  answer: `<p>Right ${n}</p>`,
  wrongAnswers: [`<p>Wrong ${n}a</p>`, `<p>Wrong ${n}b</p>`, `<p>Wrong ${n}c</p>`],
  flashcardId: flashcard === null ? null : id(flashcard),
  difficulty: null,
  explanation: "",
  ...extra,
});
const setOf = (flashcards: Flashcard[], questions: Question[]): EditableSet => ({ topic: "JavaScript", subtopic: "Fundamentals", category: "Programming", description: "", flashcards, questions });
const base = () => setOf([card(1), card(2), card(3)], [question(1, 1), question(2, 2)]);
const fields = ({ _id, ...rest }: Flashcard) => rest;
const qFields = ({ _id, ...rest }: Question) => rest;
const statuses = (applied: ReturnType<typeof applyChanges>) => applied.results.map((r) => (r.status === "clash" ? `clash:${r.reason}` : r.status));

test("a save's changes: a schema for what's sent, refusing what can't be right", () => {
  const ok: Change[] = [{ kind: "addFlashcard", id: id(9), flashcard: fields(card(9)) }];
  assert.equal(Changes.safeParse(ok).success, true);
  assert.equal(Changes.safeParse([]).success, false, "nothing to save");
  const unexplained = { kind: "addQuestion", id: id(200), question: { ...qFields(question(9, null)) } };
  assert.match(Changes.safeParse([unexplained]).error?.issues[0]?.message ?? "", /Link the flashcard/, "a new question needs a link or an explanation");
  assert.equal(Changes.safeParse([{ ...unexplained, question: { ...unexplained.question, explanation: "<p>Because.</p>" } }]).success, true);
  assert.equal(Changes.safeParse([{ kind: "editFlashcard", id: id(1), before: { question: "a" }, after: { answer: "b" } }]).success, false, "an edit names the same fields before and after");
  assert.equal(Changes.safeParse([ok[0], ok[0]]).success, false, "each new item its own id");
  assert.equal(Changes.safeParse([{ kind: "orderFlashcards", before: [id(1), id(2)], after: [id(1), id(1)] }]).success, false, "an order names each item once");
  assert.equal(Changes.safeParse(Array.from({ length: 201 }, (_, i) => ({ kind: "addFlashcard", id: id(1000 + i), flashcard: fields(card(1000 + i)) }))).success, false, "200 at most");
});

test("applying: adds where asked, a question linked to a flashcard added in the same save, edits from what the editor saw", () => {
  const changes: Change[] = [
    { kind: "addFlashcard", id: id(9), at: 1, flashcard: fields(card(9)) },
    { kind: "editFlashcard", id: id(3), before: { answer: "<p>Answer 3</p>" }, after: { answer: "<p>Better 3</p>" } },
    { kind: "addQuestion", id: id(209), question: qFields(question(9, 9)) },
    { kind: "editQuestion", id: id(101), before: { difficulty: null }, after: { difficulty: "hard" } },
  ];
  const { set, results, problems } = applyChanges(base(), changes);
  assert.deepEqual(problems, []);
  assert.deepEqual(results.map((r) => r.status), ["applied", "applied", "applied", "applied"]);
  assert.deepEqual(set.flashcards.map((f) => f._id), [id(1), id(9), id(2), id(3)]);
  assert.equal(set.flashcards[3]?.answer, "<p>Better 3</p>");
  assert.equal(set.questions.at(-1)?.flashcardId, id(9));
  assert.equal(set.questions[0]?.difficulty, "hard");
});

test("someone changed the same item meanwhile: that change clashes, with the item as it is now; the rest still apply", () => {
  const theirs = applyChanges(base(), [{ kind: "editFlashcard", id: id(2), before: { answer: "<p>Answer 2</p>" }, after: { answer: "<p>Theirs</p>" } }]).set;
  const mine: Change[] = [
    { kind: "editFlashcard", id: id(2), before: { answer: "<p>Answer 2</p>" }, after: { answer: "<p>Mine</p>" } },
    { kind: "editFlashcard", id: id(3), before: { question: "<p>Flashcard 3?</p>" }, after: { question: "<p>Mine 3?</p>" } },
  ];
  const applied = applyChanges(theirs, mine);
  assert.deepEqual(statuses(applied), ["clash:changed", "applied"]);
  const clash = applied.results[0];
  assert.equal(clash?.status === "clash" && (clash.now as Flashcard).answer, "<p>Theirs</p>", "the clash shows their version");
  assert.equal(applied.set.flashcards[1]?.answer, "<p>Theirs</p>", "theirs isn't overwritten");
  assert.equal(applied.set.flashcards[2]?.question, "<p>Mine 3?</p>");
});

test("two editors at once on different items: both apply", () => {
  const a = applyChanges(base(), [{ kind: "deleteQuestion", id: id(102), before: qFields(question(2, 2)) }]).set;
  const b = applyChanges(a, [{ kind: "editQuestion", id: id(101), before: { explanation: "" }, after: { explanation: "<p>Why</p>" } }]);
  assert.deepEqual(statuses(b), ["applied"]);
  assert.deepEqual(b.set.questions.map((q) => q._id), [id(101)]);
});

test("a save repeated (one that stopped half way, then sent again): what was made counts as done, the rest applies", () => {
  const save: Change[] = [
    { kind: "addFlashcard", id: id(9), flashcard: fields(card(9)) },
    { kind: "editFlashcard", id: id(1), before: { answer: "<p>Answer 1</p>" }, after: { answer: "<p>New 1</p>" } },
    { kind: "deleteQuestion", id: id(102), before: qFields(question(2, 2)) },
  ];
  const once = applyChanges(base(), save);
  const twice = applyChanges(once.set, save);
  assert.deepEqual(statuses(twice), ["already", "already", "already"]);
  assert.deepEqual(twice.set, once.set);
});

test("deleting: a flashcard with its linked questions deleted first; one still linked clashes; one already gone is done", () => {
  const both: Change[] = [
    { kind: "deleteQuestion", id: id(101), before: qFields(question(1, 1)) },
    { kind: "deleteFlashcard", id: id(1), before: fields(card(1)) },
  ];
  assert.deepEqual(statuses(applyChanges(base(), both)), ["applied", "applied"]);
  assert.deepEqual(statuses(applyChanges(base(), [both[1] as Change])), ["clash:linked"], "a question still links to it");
  const gone = applyChanges(base(), both).set;
  assert.deepEqual(statuses(applyChanges(gone, both)), ["already", "already"]);
  // Someone edited it meanwhile: deleting what they changed would lose their work.
  const edited = applyChanges(base(), [{ kind: "editFlashcard", id: id(3), before: { answer: "<p>Answer 3</p>" }, after: { answer: "<p>Edited</p>" } }]).set;
  assert.deepEqual(statuses(applyChanges(edited, [{ kind: "deleteFlashcard", id: id(3), before: fields(card(3)) }])), ["clash:changed"]);
});

test("a link to a flashcard that's gone clashes; what's wrong with the result is a problem that refuses the save", () => {
  const without = applyChanges(base(), [{ kind: "deleteFlashcard", id: id(3), before: fields(card(3)) }]).set;
  const link: Change = { kind: "addQuestion", id: id(209), question: qFields(question(9, 3)) };
  assert.deepEqual(statuses(applyChanges(without, [link])), ["clash:unlinked"]);
  const wrong = applyChanges(base(), [{ kind: "editQuestion", id: id(101), before: { wrongAnswers: question(1, 1).wrongAnswers }, after: { wrongAnswers: ["<p>Right 1</p>", "<p>Wrong</p>"] } }]);
  assert.deepEqual(wrong.problems, ["Question 1 offers its right answer as a wrong one too."]);
  const same = applyChanges(base(), [{ kind: "editQuestion", id: id(101), before: { wrongAnswers: question(1, 1).wrongAnswers }, after: { wrongAnswers: ["<p>A</p>", "<p>a</p>"] } }]);
  assert.deepEqual(same.problems, ["Question 1's wrong answers must all be different."]);
  const empty = applyChanges(base(), [{ kind: "editFlashcard", id: id(1), before: { question: "<p>Flashcard 1?</p>" }, after: { question: "<p> </p>" } }]);
  assert.deepEqual(empty.problems, ["Flashcard 1 needs a question."]);
});

test("answers are compared by their text in any case, the same in every browser", () => {
  assert.equal(answerText("<p><strong>TITLE</strong> case</p>"), "title case");
  assert.equal(answerText("<p>Title case</p>"), answerText("<p>title <em>CASE</em></p>"));
  assert.notEqual(answerText("<p>Title</p>"), answerText("<p>Titles</p>"));
});

test("the details: applied from what the editor saw, clashing when someone changed them", () => {
  const rename: Change = { kind: "editDetails", before: { subtopic: "Fundamentals" }, after: { subtopic: "Basics" } };
  assert.equal(applyChanges(base(), [rename]).set.subtopic, "Basics");
  const theirs = applyChanges(base(), [{ kind: "editDetails", before: { subtopic: "Fundamentals" }, after: { subtopic: "Theirs" } }]).set;
  assert.deepEqual(statuses(applyChanges(theirs, [rename])), ["clash:changed"]);
  const before = { topic: "JavaScript", subtopic: "Fundamentals", category: "Programming" };
  const [spaced] = Changes.parse([{ kind: "editDetails", before, after: { topic: "  Java   Script ", subtopic: "Basics\t\tand more", category: "web  dev" } }]);
  assert.deepEqual(spaced?.kind === "editDetails" && spaced.after, { topic: "Java Script", subtopic: "Basics and more", category: "Web Dev" }, "names are kept with their spaces tidied");
});

test("an order: applied; already so; clashing when someone else reordered; items added meanwhile kept after, deleted ones left out", () => {
  const reverse: Change = { kind: "orderFlashcards", before: [id(1), id(2), id(3)], after: [id(3), id(2), id(1)] };
  const once = applyChanges(base(), [reverse]);
  assert.deepEqual(once.set.flashcards.map((f) => f._id), [id(3), id(2), id(1)]);
  assert.deepEqual(statuses(applyChanges(once.set, [reverse])), ["already"]);
  const theirs = applyChanges(base(), [{ kind: "orderFlashcards", before: [id(1), id(2), id(3)], after: [id(2), id(1), id(3)] }]).set;
  assert.deepEqual(statuses(applyChanges(theirs, [reverse])), ["clash:changed"]);
  const meanwhile = applyChanges(base(), [
    { kind: "addFlashcard", id: id(9), flashcard: fields(card(9)) },
    { kind: "deleteFlashcard", id: id(2), before: fields(card(2)) },
  ]);
  // Question 2 still links to flashcard 2, so that delete clashes: delete it first.
  assert.deepEqual(statuses(meanwhile), ["applied", "clash:linked"]);
  const changed = applyChanges(base(), [
    { kind: "addFlashcard", id: id(9), flashcard: fields(card(9)) },
    { kind: "deleteQuestion", id: id(102), before: qFields(question(2, 2)) },
    { kind: "deleteFlashcard", id: id(2), before: fields(card(2)) },
  ]).set;
  assert.deepEqual(applyChanges(changed, [reverse]).set.flashcards.map((f) => f._id), [id(3), id(1), id(9)]);
});

test("undo: each change's opposite, last first, puts the set back, a deleted flashcard and its question where they were", () => {
  const save: Change[] = [
    { kind: "editDetails", before: { description: "" }, after: { description: "<p>About</p>" } },
    { kind: "deleteQuestion", id: id(101), before: qFields(question(1, 1)) },
    { kind: "deleteFlashcard", id: id(1), before: fields(card(1)) },
    { kind: "addFlashcard", id: id(9), at: 0, flashcard: fields(card(9)) },
    { kind: "editFlashcard", id: id(2), before: { recall: null }, after: { recall: { mode: "whole", points: {} } } },
    { kind: "orderFlashcards", before: [id(9), id(2), id(3)], after: [id(3), id(9), id(2)] },
  ];
  const saved = applyChanges(base(), save);
  assert.deepEqual(saved.problems, []);
  const made = saved.results.filter((r) => r.status === "applied").map((r) => r.change);
  const undone = applyChanges(saved.set, reverseChanges(made));
  assert.deepEqual(undone.problems, []);
  assert.deepEqual(undone.set, base());
});

test("the draft: its changes from the set, which give the draft back when applied", () => {
  const original = base();
  const draft: EditableSet = {
    ...original,
    topic: "JS",
    flashcards: [card(9), card(3), card(1, { answer: "<p>Edited 1</p>" })],
    questions: [question(1, 1, { explanation: "<p>Why</p>" }), question(9, 9)],
  };
  const changes = diffSets(original, draft);
  assert.deepEqual(
    changes.map((c) => c.kind),
    ["editDetails", "deleteQuestion", "deleteFlashcard", "addFlashcard", "editFlashcard", "addQuestion", "editQuestion", "orderFlashcards"],
  );
  assert.equal(Changes.safeParse(changes).success, true, "what the server accepts");
  const applied = applyChanges(original, changes);
  assert.deepEqual(applied.problems, []);
  assert.deepEqual(applied.set, draft);
  assert.deepEqual(diffSets(original, original), [], "no changes, nothing to save");
});

test("asked the usual way only: switched on and off on items saved before it existed, without a clash", () => {
  const original = base(); // none says usualOnly: saved before there was such a thing
  const on: EditableSet = { ...original, flashcards: [card(1, { usualOnly: true }), card(2), card(3)], questions: [question(1, 1), question(2, 2, { usualOnly: true })] };
  const changes = diffSets(original, on);
  assert.deepEqual(changes, [
    { kind: "editFlashcard", id: id(1), before: { usualOnly: false }, after: { usualOnly: true } },
    { kind: "editQuestion", id: id(102), before: { usualOnly: false }, after: { usualOnly: true } },
  ]);
  assert.equal(Changes.safeParse(changes).success, true, "what the server accepts");
  const applied = applyChanges(original, changes);
  assert.deepEqual(statuses(applied), ["applied", "applied"]);
  assert.equal(applied.set.flashcards[0]?.usualOnly, true);
  const off = diffSets(applied.set, original);
  assert.deepEqual(off[0], { kind: "editFlashcard", id: id(1), before: { usualOnly: true }, after: { usualOnly: false } });
  assert.deepEqual(statuses(applyChanges(applied.set, off)), ["applied", "applied"]);
  assert.deepEqual(diffSets(original, { ...original, flashcards: [card(1, { usualOnly: false }), card(2), card(3)] }), [], "off is the same as never set");
  assert.equal(Changes.safeParse([{ kind: "addFlashcard", id: id(7), flashcard: fields(card(7)) }]).success, true, "an editor from before it existed still saves");
});

test("a save in a line, for its history", () => {
  const save: Change[] = [
    { kind: "addFlashcard", id: id(9), flashcard: fields(card(9)) },
    { kind: "addFlashcard", id: id(10), flashcard: fields(card(10)) },
    { kind: "editQuestion", id: id(101), before: { difficulty: null }, after: { difficulty: "easy" } },
  ];
  assert.equal(summarizeChanges(save), "Added 2 flashcards and edited 1 question");
  assert.equal(summarizeChanges([...save, { kind: "editDetails", before: { topic: "a" }, after: { topic: "b" } }, { kind: "orderQuestions", before: [], after: [] }]), "Added 2 flashcards, edited 1 question, changed the details and reordered the questions");
});

test("accepting part of a suggestion: a question linked to a new flashcard needs it; a deleted flashcard needs its questions' deletions", () => {
  const suggestion: Change[] = [
    { kind: "addFlashcard", id: id(9), flashcard: fields(card(9)) },
    { kind: "addQuestion", id: id(209), question: qFields(question(9, 9)) },
    { kind: "deleteQuestion", id: id(101), before: qFields(question(1, 1)) },
    { kind: "deleteFlashcard", id: id(1), before: fields(card(1)) },
  ];
  assert.deepEqual(changeNeeds(suggestion), [[], [0], [], [2]]);
  assert.deepEqual(missingNeeds(suggestion, new Set([1, 3])), [1, 3], "the question without its flashcard, the flashcard without its question's deletion");
  assert.deepEqual(missingNeeds(suggestion, new Set([0, 1, 2, 3])), []);
  assert.deepEqual(missingNeeds(suggestion, new Set([2])), [], "deleting the question alone is fine");
});
