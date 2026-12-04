// The editor's unsaved changes (draft.ts): undoing one change with what depends on it, the set moving on under them,
// settling a clash, what stops a save, and the copy kept on this device. Each test is a rule written as an example.
import { test } from "node:test";
import assert from "node:assert/strict";
import { applyChanges, diffSets } from "@retainlearn/core";
import type { Clash, EditableSet, Flashcard, Question } from "@retainlearn/core";
import {
  bigDelete,
  canUseMine,
  deleteItems,
  editItem,
  forgetOldUnsaved,
  forgetUnsaved,
  keptKey,
  marksOf,
  moveItem,
  problemsOf,
  readKept,
  rebase,
  rowsOf,
  undoItem,
  undoOrder,
  applyMine,
  writeKept,
  addItems,
} from "./draft.ts";

const id = (n: number) => n.toString(16).padStart(24, "0");
const flashcard = (n: number): Flashcard => ({ _id: id(n), question: `<p>Card ${n}</p>`, answer: `<p>Answer ${n}</p>`, recall: null });
const question = (n: number, link: number | null, more: Partial<Question> = {}): Question => ({
  _id: id(n),
  question: `<p>Question ${n}</p>`,
  answer: "<p>Right</p>",
  wrongAnswers: ["<p>Wrong</p>"],
  flashcardId: link === null ? null : id(link),
  difficulty: null,
  explanation: "",
  ...more,
});
// Three flashcards (1, 2, 3) and four questions: 11 and 12 on flashcard 1, 13 on 2, 14 on 3.
const base: EditableSet = {
  topic: "Closures",
  subtopic: "Scope",
  category: "Computer Science",
  description: "",
  flashcards: [flashcard(1), flashcard(2), flashcard(3)],
  questions: [question(11, 1), question(12, 1), question(13, 2), question(14, 3)],
};
const ids = (list: readonly { _id: string }[]) => list.map((item) => item._id);
const changesTo = (draft: EditableSet) => diffSets(base, draft);

test("a new flashcard taken out takes its new questions with it, and gives the set's own questions their link back", () => {
  const added = flashcard(4);
  let draft = addItems(base, "flashcard", [added]);
  draft = addItems(draft, "question", [question(15, 4)]);
  draft = editItem(draft, "question", id(13), { flashcardId: id(4) });
  const undone = undoItem(base, draft, "flashcard", id(4));
  assert.deepEqual(ids(undone.flashcards), ids(base.flashcards));
  assert.deepEqual(ids(undone.questions), ids(base.questions), "the new question goes, the set's own stays where it is");
  assert.equal(undone.questions.find((q) => q._id === id(13))?.flashcardId, id(2), "with its link as it was");
  assert.deepEqual(changesTo(undone), []);
});

test("a deleted flashcard comes back where it was, with the questions deleted with it", () => {
  const draft = deleteItems(base, "flashcard", [id(1)]);
  assert.deepEqual(ids(draft.questions), [id(13), id(14)], "deleting it took its questions");
  const undone = undoItem(base, draft, "flashcard", id(1));
  assert.deepEqual(ids(undone.flashcards), ids(base.flashcards));
  assert.deepEqual(ids(undone.questions), ids(base.questions));
  assert.deepEqual(changesTo(undone), []);
});

test("a deleted question comes back with the flashcard it's linked to, and an edited one as it was", () => {
  const draft = deleteItems(base, "flashcard", [id(2)]);
  const undone = undoItem(base, draft, "question", id(13));
  assert.deepEqual(ids(undone.flashcards), ids(base.flashcards), "flashcard 2 is back for it");
  assert.deepEqual(changesTo(undone), []);
  const edited = editItem(base, "question", id(14), { question: "<p>Changed</p>", difficulty: "hard" });
  assert.deepEqual(changesTo(undoItem(base, edited, "question", id(14))), []);
});

test("the set's own order comes back, new items keeping their places", () => {
  let draft = moveItem(base, "flashcard", id(3), 0);
  draft = addItems(draft, "flashcard", [flashcard(4)], 1);
  assert.deepEqual(ids(draft.flashcards), [id(3), id(4), id(1), id(2)]);
  assert.equal(marksOf(changesTo(draft)).order.flashcards, true);
  const undone = undoOrder(base, draft, "flashcard");
  assert.deepEqual(ids(undone.flashcards), [id(1), id(4), id(2), id(3)]);
  assert.deepEqual(
    changesTo(undone).map((c) => c.kind),
    ["addFlashcard"],
  );
});

test("each item's mark, and the deleted ones shown where they were", () => {
  let draft = deleteItems(base, "flashcard", [id(1)]);
  draft = editItem(draft, "flashcard", id(3), { answer: "<p>New answer</p>" });
  draft = addItems(draft, "flashcard", [flashcard(4)]);
  const marks = marksOf(changesTo(draft));
  assert.deepEqual([...marks.flashcards], [
    [id(1), "deleted"],
    [id(4), "new"],
    [id(3), "edited"],
  ]);
  assert.deepEqual([...marks.questions], [
    [id(11), "deleted"],
    [id(12), "deleted"],
  ]);
  const rows = rowsOf(base.flashcards, draft.flashcards);
  assert.deepEqual(
    rows.map((r) => [r.item._id, r.index]),
    [
      [id(1), null],
      [id(2), 0],
      [id(3), 1],
      [id(4), 2],
    ],
  );
});

test("when the set moves on, the changes apply to it; one to an item someone else changed clashes until it's settled", () => {
  let draft = editItem(base, "flashcard", id(1), { answer: "<p>Mine</p>" });
  draft = editItem(draft, "flashcard", id(2), { question: "<p>Mine too</p>" });
  draft = deleteItems(draft, "question", [id(14)]);
  const theirs = applyChanges(base, [{ kind: "editFlashcard", id: id(1), before: { answer: "<p>Answer 1</p>" }, after: { answer: "<p>Theirs</p>" } }]).set;
  const moved = rebase(theirs, changesTo(draft));
  assert.deepEqual(
    moved.changes.map((c) => c.kind),
    ["deleteQuestion", "editFlashcard"],
    "the rest still apply",
  );
  const [clash] = moved.clashes as [Clash];
  assert.equal(clash.reason, "changed");
  assert.deepEqual(clash.now, theirs.flashcards[0]);
  assert.equal(canUseMine(clash), true);
  const mine = applyMine(applyChanges(theirs, moved.changes).set, clash);
  assert.equal(mine.flashcards[0]?.answer, "<p>Mine</p>");
  // Kept waiting instead, it applies once the other change is undone.
  const again = rebase(base, moved.changes, moved.clashes);
  assert.deepEqual(again.clashes, []);
  assert.deepEqual(applyChanges(base, again.changes).set, draft);
});

test("settling a clash your way: a delete of an item someone changed, an order, a question whose new flashcard is gone", () => {
  const draft = moveItem(deleteItems(base, "question", [id(13)]), "question", id(14), 0);
  const theirs = applyChanges(base, [
    { kind: "editQuestion", id: id(13), before: { difficulty: null }, after: { difficulty: "easy" } },
    { kind: "orderQuestions", before: ids(base.questions), after: [id(12), id(11), id(13), id(14)] },
  ]).set;
  const moved = rebase(theirs, changesTo(draft));
  assert.deepEqual(
    moved.clashes.map((c) => [c.change.kind, c.reason]),
    [
      ["deleteQuestion", "changed"],
      ["orderQuestions", "changed"],
    ],
  );
  const settled = moved.clashes.reduce(applyMine, applyChanges(theirs, moved.changes).set);
  assert.deepEqual(ids(settled.questions), [id(14), id(11), id(12)]);

  const linked = addItems(addItems(base, "flashcard", [flashcard(4)]), "question", [question(15, 4)]);
  const withoutIt = { ...base, flashcards: base.flashcards.filter((f) => f._id !== id(4)) };
  const lost = rebase(withoutIt, changesTo(linked).filter((c) => c.kind !== "addFlashcard"));
  const [unlinked] = lost.clashes as [Clash];
  assert.equal(unlinked.reason, "unlinked");
  assert.equal(applyMine(withoutIt, unlinked).questions.at(-1)?.flashcardId, null, "kept, unlinked");
  assert.equal(canUseMine({ ...unlinked, reason: "gone" }), false);
});

test("what stops a save: a new question with neither a link nor an explanation, named; an empty answer", () => {
  let draft = addItems(base, "question", [question(15, null)]);
  draft = editItem(draft, "flashcard", id(2), { answer: "<p></p>" });
  assert.deepEqual(problemsOf(base, changesTo(draft)), ["Question 5: Link the flashcard that teaches this question, or write an explanation.", "Flashcard 2 needs an answer."]);
  assert.deepEqual(problemsOf(base, []), []);
});

test("a big delete asks first: 10 or more, or 3 or more that are a quarter of the list", () => {
  assert.equal(bigDelete(base, changesTo(deleteItems(base, "question", [id(11)]))), null);
  assert.deepEqual(bigDelete(base, changesTo(deleteItems(base, "flashcard", [id(1)]))), null, "one flashcard and its two questions");
  assert.deepEqual(bigDelete(base, changesTo(deleteItems(base, "flashcard", [id(1), id(2)]))), { flashcards: 2, questions: 3 });
});

test("kept on this device per account and set, for a month, and all of it gone on signing out", () => {
  const store = new Map<string, string>();
  const storage = {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => void store.set(key, value),
    removeItem: (key: string) => void store.delete(key),
    key: (i: number) => [...store.keys()][i] ?? null,
    get length() {
      return store.size;
    },
  };
  Object.defineProperty(globalThis, "localStorage", { value: storage, configurable: true });
  const changes = changesTo(deleteItems(base, "question", [id(11)]));
  const now = Date.UTC(2026, 11, 4);
  assert.equal(writeKept("ada", "set1", { version: 5, changes, clashes: [], at: now }), true);
  writeKept("ada", "set2", { version: 1, changes, clashes: [], at: now - 31 * 864e5 });
  writeKept("lee", "set1", { version: 5, changes, clashes: [], at: now });
  assert.deepEqual(readKept("ada", "set1", now), { version: 5, changes, clashes: [], at: now });
  assert.equal(readKept("ada", "set2", now), null, "past its month");
  assert.equal(readKept("ada", "set1", now, '{"version":5}'), null, "an older shape is let go");
  forgetOldUnsaved(now);
  assert.deepEqual([...store.keys()], [keptKey("ada", "set1"), keptKey("lee", "set1")]);
  writeKept("ada", "set1", { version: 6, changes: [], clashes: [], at: now });
  assert.equal(store.has(keptKey("ada", "set1")), false, "nothing to keep: the copy goes");
  store.set("retainlearn:guest-classes", "[]");
  forgetUnsaved();
  assert.deepEqual([...store.keys()], ["retainlearn:guest-classes"]);
});
