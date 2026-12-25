import { test } from "node:test";
import assert from "node:assert/strict";
import { MAX_RECALL_POINTS, WHOLE_KEY, answerQuestion, applyAnswers, linkedQuestionIds, refreshPlayerCard, reviewFlashcard } from "@retainlearn/core";
import { IST, noon } from "./helpers.ts";

const inIndia = (at: Date) => ({ at, timeZone: IST });

test("getting a question right for the first time earns a player card at level 1", () => {
  assert.deepEqual(answerQuestion(undefined, true, inIndia(noon("2026-11-20"))), {
    level: 1,
    refreshedAt: noon("2026-11-20"),
    right: 1,
    missedOn: null,
  });
});

test("a card moves up a level only when you remember it on a later day, up to level 5", () => {
  let q = answerQuestion(undefined, true, inIndia(noon("2026-11-20")));
  q = answerQuestion(q, true, inIndia(new Date("2026-11-20T12:00:00Z"))); // 17:30 the same day in India
  assert.equal(q.level, 1);
  assert.equal(q.right, 2);
  for (const day of ["2026-11-21", "2026-11-23", "2026-11-30", "2026-12-16", "2027-01-20"]) q = answerQuestion(q, true, inIndia(noon(day)));
  assert.equal(q.level, 5);
});

test("a miss drops a card a level, never below 1, and puts the question on what you missed today", () => {
  const was = { level: 3, refreshedAt: noon("2026-11-10"), right: 3, wrong: 0, missedOn: null };
  assert.deepEqual(answerQuestion(was, false, inIndia(noon("2026-11-20"))), {
    level: 2,
    refreshedAt: noon("2026-11-10"),
    right: 3,
    wrong: 1,
    missedOn: "2026-11-20",
  });
  assert.equal(answerQuestion({ level: 1, refreshedAt: noon("2026-11-10") }, false, inIndia(noon("2026-11-20"))).level, 1);
  assert.deepEqual(answerQuestion(undefined, false, inIndia(noon("2026-11-20"))), { level: 0, wrong: 1, missedOn: "2026-11-20" });
});

test("getting a missed question right takes it off what you missed", () => {
  assert.deepEqual(answerQuestion({ level: 0, wrong: 1, missedOn: "2026-11-19" }, true, inIndia(noon("2026-11-20"))), {
    level: 1,
    refreshedAt: noon("2026-11-20"),
    right: 1,
    wrong: 1,
    missedOn: null,
  });
});

test("the day turns over where the player is", () => {
  const was = { level: 1, refreshedAt: new Date("2026-11-20T18:00:00Z") }; // 23:30 on the 20th in India
  const at = new Date("2026-11-20T19:00:00Z"); // 00:30 on the 21st in India, but still the 20th in UTC
  assert.equal(answerQuestion(was, true, { at, timeZone: IST }).level, 2);
  assert.equal(answerQuestion(was, true, { at, timeZone: "UTC" }).level, 1);
  assert.equal(answerQuestion(was, false, { at, timeZone: IST }).missedOn, "2026-11-21");
});

test("a reviewed flashcard is seen, goes on what you missed unless you recalled all of it, and keeps one mark per recall point", () => {
  let f = reviewFlashcard(undefined, false, {
    ...inIndia(noon("2026-11-20")),
    points: [
      { key: "a", knew: true },
      { key: "b", knew: false },
    ],
  });
  assert.equal(f.missedOn, "2026-11-20");
  assert.deepEqual(f.seenAt, noon("2026-11-20"));
  f = reviewFlashcard(f, true, { ...inIndia(noon("2026-11-22")), points: [{ key: "b", knew: true }] });
  assert.equal(f.missedOn, null);
  assert.deepEqual(f.seenAt, noon("2026-11-22"));
  assert.deepEqual(f.points, [
    { key: "a", knew: true, at: noon("2026-11-20"), level: 1 },
    { key: "b", knew: true, at: noon("2026-11-22"), level: 1 },
  ]);
});

test("a flashcard keeps its latest 60 recall marks, so keys left by an edited answer don't pile up", () => {
  assert.equal(MAX_RECALL_POINTS, 60);
  const marks = (from: number, n: number) => Array.from({ length: n }, (_, i) => ({ key: `p${from + i}`, knew: true }));
  let f = reviewFlashcard(undefined, true, { ...inIndia(noon("2026-11-20")), points: marks(0, 60) });
  f = reviewFlashcard(f, true, { ...inIndia(noon("2026-11-21")), points: [...marks(60, 5), { key: "p0", knew: false }] });
  assert.equal(f.points?.length, MAX_RECALL_POINTS);
  assert.deepEqual(f.points?.slice(0, 2).map((p) => p.key), ["p6", "p7"], "the oldest marks went first");
  assert.deepEqual(f.points?.at(-1), { key: "p0", knew: false, at: noon("2026-11-21"), level: 0 }, "marked again: kept, as the newest");
});

test("a card of 45 points keeps a mark for each", () => {
  const points = Array.from({ length: 45 }, (_, i) => ({ key: `s›p${i}`, knew: true }));
  assert.equal(reviewFlashcard(undefined, true, { ...inIndia(noon("2026-11-20")), points }).points?.length, 45);
});

test("each point's mark keeps its step: up when known on a later day, back to the start when missed", () => {
  let f = reviewFlashcard(undefined, true, { ...inIndia(noon("2026-11-20")), points: [{ key: "s›x", knew: true }] });
  assert.equal(f.points?.[0]?.level, 1);
  f = reviewFlashcard(f, true, { ...inIndia(noon("2026-11-24")), points: [{ key: "s›x", knew: true }] });
  assert.equal(f.points?.[0]?.level, 2);
  f = reviewFlashcard(f, true, { ...inIndia(new Date("2026-11-24T12:00:00Z")), points: [{ key: "s›x", knew: true }] });
  assert.equal(f.points?.[0]?.level, 2, "again the same day: no step");
  f = reviewFlashcard(f, false, { ...inIndia(noon("2026-11-30")), points: [{ key: "s›x", knew: false }] });
  assert.equal(f.points?.[0]?.level, 0);
});

test("a card goes on what you missed by all its points' latest marks, not only the ones this review asked", () => {
  const thirteen = Array.from({ length: 13 }, (_, i) => ({ key: `s›p${i}`, knew: true }));
  let f = reviewFlashcard(undefined, true, { ...inIndia(noon("2026-11-20")), points: thirteen });
  assert.equal(f.missedOn, null);
  f = reviewFlashcard(f, false, { ...inIndia(noon("2026-11-24")), points: [{ key: "s›p0", knew: false }, { key: "s›p1", knew: false }] });
  assert.equal(f.missedOn, null, "11 of 13 known: off the list, and the 2 come back tomorrow");
  assert.deepEqual(f.points?.filter((p) => p.level === 0).map((p) => p.key), ["s›p0", "s›p1"]);
  const ten = Array.from({ length: 10 }, (_, i) => ({ key: `t›p${i}`, knew: i < 7 }));
  assert.equal(reviewFlashcard(undefined, false, { ...inIndia(noon("2026-11-20")), points: ten }).missedOn, "2026-11-20", "a full review: 7 of 10 is under 80%");
});

test("marks for points edited away are dropped when the review names the card's points", () => {
  let f = reviewFlashcard(undefined, true, { ...inIndia(noon("2026-11-20")), points: [{ key: "s›x", knew: true }, { key: "s›y", knew: true }] });
  f = reviewFlashcard(f, true, { ...inIndia(noon("2026-11-24")), points: [{ key: "s›x", knew: true }], keys: ["s›x", "s›z"] });
  assert.deepEqual(f.points?.map((p) => p.key), ["s›x"]);
});

test("a card reviewed whole keeps one mark of its own, and a review by points replaces it", () => {
  let f = reviewFlashcard(undefined, true, inIndia(noon("2026-11-20")));
  assert.deepEqual(f.points, [{ key: WHOLE_KEY, knew: true, at: noon("2026-11-20"), level: 1 }]);
  assert.equal(f.missedOn, null);
  f = reviewFlashcard(f, false, inIndia(noon("2026-11-24")));
  assert.deepEqual(f.points, [{ key: WHOLE_KEY, knew: false, at: noon("2026-11-24"), level: 0 }]);
  assert.equal(f.missedOn, "2026-11-24", "whole: on the list when not known");
  f = reviewFlashcard(f, true, { ...inIndia(noon("2026-11-25")), points: [{ key: "s›x", knew: true }, { key: "s›y", knew: true }] });
  assert.deepEqual(f.points?.map((p) => p.key), ["s›x", "s›y"]);
});

test("a review's linked quiz questions move up only when it knew most of the points it asked", () => {
  const set = { questions: [{ _id: "q1", flashcardId: "f1" }] };
  const thirteen = Array.from({ length: 13 }, (_, i) => ({ key: `s›p${i}`, knew: true, at: noon("2026-11-10"), level: 2 }));
  const p = { flashcards: { f1: { seenAt: noon("2026-11-10"), missedOn: null, points: thirteen } }, questions: { q1: { level: 2, refreshedAt: noon("2026-11-10"), right: 2, wrong: 0, missedOn: null } } };
  const missedBoth = applyAnswers(p, set, [{ kind: "flashcard", itemId: "f1", knew: false, points: [{ key: "s›p0", knew: false }, { key: "s›p1", knew: false }] }], inIndia(noon("2026-11-20")));
  assert.equal(missedBoth.flashcards.f1?.missedOn, null, "11 of 13: not on the list");
  assert.equal(missedBoth.questions.q1, undefined, "its quiz question wasn't refreshed");
  const knewBoth = applyAnswers(p, set, [{ kind: "flashcard", itemId: "f1", knew: true, points: [{ key: "s›p0", knew: true }, { key: "s›p1", knew: true }] }], inIndia(noon("2026-11-20")));
  assert.equal(knewBoth.questions.q1?.level, 3);
});

test("a batch passes the card's points on, so marks edited away go", () => {
  const p = { flashcards: { f1: { seenAt: noon("2026-11-10"), points: [{ key: "s›old", knew: true, at: noon("2026-11-10"), level: 1 }] } } };
  const result = applyAnswers(p, { questions: [] }, [{ kind: "flashcard", itemId: "f1", knew: true, points: [{ key: "s›new", knew: true }], keys: ["s›new"] }], inIndia(noon("2026-11-20")));
  assert.deepEqual(result.flashcards.f1?.points?.map((m) => m.key), ["s›new"]);
});

test("recalling a flashcard whole refreshes its linked questions' player cards, and only player cards", () => {
  const was = { level: 2, refreshedAt: noon("2026-11-10"), right: 2, missedOn: null };
  assert.deepEqual(refreshPlayerCard(was, inIndia(noon("2026-11-20"))), { ...was, level: 3, refreshedAt: noon("2026-11-20") });
  const sameDay = new Date("2026-11-10T12:00:00Z");
  assert.deepEqual(refreshPlayerCard(was, inIndia(sameDay)), { ...was, refreshedAt: sameDay }, "the same day: refreshed, not moved up");
  const notACard = { level: 0, wrong: 1, missedOn: "2026-11-19" };
  assert.equal(refreshPlayerCard(notACard, inIndia(noon("2026-11-20"))), notACard);
  assert.equal(refreshPlayerCard(undefined, inIndia(noon("2026-11-20"))), undefined);
});

test("a flashcard's linked questions are the ones that name it, whatever form the ids take", () => {
  const objectId = (hex: string) => ({ toString: () => hex });
  const set = {
    questions: [
      { _id: "q1", flashcardId: "f1" },
      { _id: "q2", flashcardId: "f2" },
      { _id: "q3" },
      { _id: objectId("q4"), flashcardId: objectId("f1") },
    ],
  };
  assert.deepEqual(linkedQuestionIds(set, "f1"), ["q1", "q4"]);
  assert.deepEqual(linkedQuestionIds(set, objectId("f2")), ["q2"]);
  assert.deepEqual(linkedQuestionIds(set, "f9"), []);
});

test("a batch of answers changes only the items it touched, earns cards and XP, and refreshes the cards of known flashcards", () => {
  const set = { questions: [{ _id: "q1", flashcardId: "f1" }, { _id: "q2", flashcardId: "f2" }, { _id: "q3" }] };
  const p = {
    questions: {
      q1: { level: 2, refreshedAt: noon("2026-11-10"), right: 2, wrong: 0, missedOn: null },
      q2: { level: 0, wrong: 1, missedOn: "2026-11-19" },
    },
  };
  const four = ["a", "b", "c", "d"].map((key) => ({ key, knew: true }));
  const result = applyAnswers(
    p,
    set,
    [
      { kind: "question", itemId: "q2", correct: true }, // a new player card
      { kind: "question", itemId: "q3", correct: false }, // missed
      { kind: "flashcard", itemId: "f1", knew: false, points: [...four, { key: "e", knew: false }] }, // 4 of 5: known
    ],
    inIndia(noon("2026-11-20")),
  );
  assert.deepEqual(Object.keys(result.questions).sort(), ["q1", "q2", "q3"]);
  assert.equal(result.questions.q2?.level, 1);
  assert.equal(result.questions.q3?.missedOn, "2026-11-20");
  assert.equal(result.questions.q1?.level, 3, "f1 was known, so the card of its linked question moved up");
  assert.deepEqual(Object.keys(result.flashcards), ["f1"]);
  assert.equal(result.flashcards.f1?.missedOn, null);
  assert.equal(result.earned, 1);
  assert.equal(result.xp, 12 + 3 + (4 + 2 * 5));
  assert.equal(p.questions.q2.level, 0, "the progress it was given is left alone");
});

test("answering the same question twice in one batch builds on the first answer", () => {
  const result = applyAnswers(
    undefined,
    { questions: [{ _id: "q1" }] },
    [
      { kind: "question", itemId: "q1", correct: false },
      { kind: "question", itemId: "q1", correct: true },
    ],
    inIndia(noon("2026-11-20")),
  );
  assert.deepEqual(result.questions.q1, { level: 1, refreshedAt: noon("2026-11-20"), right: 1, wrong: 1, missedOn: null });
  assert.equal(result.earned, 1);
});
