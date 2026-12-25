// The addresses of classes: a timetable period's, and a suggested step's.
import { test } from "node:test";
import assert from "node:assert/strict";
import { periodPath, stepPath } from "./modes.ts";

test("a period for fading flashcards opens the short review of them; one for fading player cards, the mixed quiz", () => {
  assert.equal(periodPath({ setId: "s", mode: "review", why: { kind: "fadingFlashcards", n: 2 } }), "/study-sets/s/review?due=1");
  assert.equal(periodPath({ setId: "s", mode: "quiz", why: { kind: "fading", n: 2 } }), "/study-sets/s/quiz?mix=1");
  assert.equal(periodPath({ setId: "s", mode: "review", why: { kind: "cold", n: 4 } }), "/study-sets/s/review");
  assert.equal(periodPath({ setId: "s", mode: "review", step: "p.1" }), "/study-sets/s/review?step=p.1");
});

test("a suggested step names its round, its mixed quiz, its fading flashcards or its items", () => {
  assert.equal(stepPath("s", { mode: "review", round: 2 }), "/study-sets/s/review?round=2");
  assert.equal(stepPath("s", { mode: "quiz", mix: true }), "/study-sets/s/quiz?mix=1");
  assert.equal(stepPath("s", { mode: "review", due: true }), "/study-sets/s/review?due=1");
  assert.equal(stepPath("s", { mode: "reviewMissed", ids: ["a", "b"] }), "/study-sets/s/review-missed?ids=a,b");
});
