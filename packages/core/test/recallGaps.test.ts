import { test } from "node:test";
import assert from "node:assert/strict";
import { POINT_GAPS, WHOLE_KEY, dueKeys, fadingFlashcardCount, fadingFlashcardIds, isDue, isFadingFlashcard, stepOf, marksOf, nextLevel } from "@retainlearn/core";
import { IST, makeSet, noon } from "./helpers.ts";

const TODAY = "2026-12-24";
const on = (today: string) => ({ today, timeZone: IST });
const mark = (key: string, knew: boolean, day: string, level?: number) => ({ key, knew, at: noon(day), ...(level == null ? {} : { level }) });

test("a recall point comes back after 3, 7, 16, 35, 75 and then 150 days, and a missed one tomorrow", () => {
  assert.deepEqual(POINT_GAPS, [1, 3, 7, 16, 35, 75, 150]);
});

test("a point steps up when you know it on a later day, starts at the first step, and goes back to the start when missed", () => {
  const at = noon(TODAY);
  assert.equal(nextLevel(undefined, true, at, IST), 1, "known the first time: back in 3 days");
  assert.equal(nextLevel(undefined, false, at, IST), 0, "missed the first time: back tomorrow");
  assert.equal(nextLevel(mark("a›x", true, "2026-12-20", 1), true, at, IST), 2);
  assert.equal(nextLevel(mark("a›x", true, TODAY, 1), true, at, IST), 1, "known again the same day: no step");
  assert.equal(nextLevel(mark("a›x", true, "2026-07-01", 6), true, at, IST), 6, "the last step is the most");
  assert.equal(nextLevel(mark("a›x", true, "2026-12-01", 4), false, at, IST), 0);
  assert.equal(nextLevel(mark("a›x", false, "2026-12-20"), true, at, IST), 1, "known after a miss: the first step again");
  assert.equal(nextLevel(mark("a›x", false, TODAY, 0), true, at, IST), 0, "missed and then known the same day: still back tomorrow");
});

test("a later day is the learner's day, not the server's", () => {
  // 23:30 and then 00:15 in India: the same day in UTC, two days where the learner is.
  const was = { key: "a›x", knew: true, at: new Date("2026-12-23T18:00:00Z"), level: 2 };
  assert.equal(nextLevel(was, true, new Date("2026-12-23T18:45:00Z"), IST), 3);
  assert.equal(nextLevel(was, true, new Date("2026-12-23T18:45:00Z"), "UTC"), 2);
});

test("a mark saved before steps were kept counts as the first step if known, the start if missed", () => {
  assert.equal(stepOf(mark("a›x", true, TODAY)), 1);
  assert.equal(stepOf(mark("a›x", false, TODAY)), 0);
  assert.equal(stepOf(mark("a›x", true, TODAY, 4)), 4);
});

test("a point is due once its step's gap has passed", () => {
  assert.equal(isDue(mark("a›x", true, "2026-12-21", 1), on(TODAY)), true, "3 days at the first step");
  assert.equal(isDue(mark("a›x", true, "2026-12-22", 1), on(TODAY)), false);
  assert.equal(isDue(mark("a›x", false, "2026-12-23", 0), on(TODAY)), true, "missed yesterday");
  assert.equal(isDue(mark("a›x", false, TODAY, 0), on(TODAY)), false, "missed today waits a day");
  assert.equal(isDue(mark("a›x", true, "2026-07-28", 6), on(TODAY)), false, "149 days at the last step");
  assert.equal(isDue(mark("a›x", true, "2026-07-27", 6), on(TODAY)), true, "150 days");
  assert.equal(isDue(mark("a›x", true, "2026-12-21"), on(TODAY)), true, "an old mark: the first step");
});

test("a card seen with no marks counts as known once, on the day you saw it", () => {
  assert.deepEqual(marksOf({ seenAt: noon("2026-12-01") }), [{ key: WHOLE_KEY, knew: true, at: noon("2026-12-01"), level: 1 }]);
  assert.deepEqual(marksOf({ seenAt: noon("2026-12-01"), points: [] }), [{ key: WHOLE_KEY, knew: true, at: noon("2026-12-01"), level: 1 }]);
  assert.deepEqual(marksOf({ seenAt: noon("2026-12-01"), missedOn: "2026-12-01" }), [], "on the missed list: that brings it back");
  assert.deepEqual(marksOf({}), [], "never seen");
  assert.deepEqual(marksOf(undefined), []);
  const points = [mark("a›x", true, "2026-12-01", 2)];
  assert.deepEqual(marksOf({ seenAt: noon("2026-12-01"), points }), points);
});

test("a card is fading when one of its points is due, unless it's on the missed list", () => {
  const due = [mark("a›x", true, "2026-12-01", 1), mark("a›y", true, TODAY, 1)];
  assert.equal(isFadingFlashcard({ seenAt: noon("2026-12-01"), points: due }, on(TODAY)), true);
  assert.deepEqual(dueKeys({ seenAt: noon("2026-12-01"), points: due }, on(TODAY)), ["a›x"]);
  assert.equal(isFadingFlashcard({ seenAt: noon("2026-12-01"), missedOn: "2026-12-20", points: due }, on(TODAY)), false, "missed: asked by going over what you missed, not twice");
  assert.equal(isFadingFlashcard({ seenAt: noon("2026-12-14") }, on(TODAY)), true, "seen 10 days ago, no marks");
  assert.equal(isFadingFlashcard({ seenAt: noon("2026-12-23"), points: [mark("a›x", true, "2026-12-23", 1)] }, on(TODAY)), false);
  assert.equal(isFadingFlashcard(undefined, on(TODAY)), false);
});

test("the most overdue for its gap comes first", () => {
  const set = makeSet("s", "Biology", 3, 0);
  const p = {
    flashcards: {
      "s-f1": { seenAt: noon("2026-11-01"), points: [mark("a›x", true, "2026-11-18", 4)] }, // 36 days at a 35-day gap: barely late
      "s-f2": { seenAt: noon("2026-12-21"), points: [mark("a›x", false, "2026-12-21", 0)] }, // 3 days at a 1-day gap: twice its gap late
      "s-f3": { seenAt: noon("2026-12-23"), points: [mark("a›x", true, "2026-12-23", 1)] }, // fresh
    },
  };
  assert.deepEqual(fadingFlashcardIds(set, p, on(TODAY)), ["s-f2", "s-f1"]);
  assert.equal(fadingFlashcardCount(set, p, on(TODAY)), 2);
});

test("a counted set takes its progress as it is, and content leaves out cards no longer in the set", () => {
  const set = makeSet("s", "Biology", 1, 0);
  const p = { flashcards: { "s-f1": { seenAt: noon("2026-12-01") }, gone: { seenAt: noon("2026-12-01") } } };
  assert.deepEqual(fadingFlashcardIds(set, p, on(TODAY)), ["s-f1"]);
  assert.equal(fadingFlashcardCount({ _id: "s", category: "Biology", flashcards: 2, questions: 0 }, p, on(TODAY)), 2);
  assert.equal(fadingFlashcardCount(set, null, on(TODAY)), 0);
});
