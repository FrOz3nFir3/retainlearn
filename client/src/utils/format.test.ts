import assert from "node:assert/strict";
import { test } from "node:test";
import { dayName, daysAgoInWords, fullDate, ordinal, pct, plural } from "./format.ts";

test("a count says its noun, one or many, with its thousands", () => {
  assert.deepEqual([plural(1, "card"), plural(3, "card"), plural(0, "card"), plural(1204, "flashcard"), plural(2, "quiz", "quizzes")], ["1 card", "3 cards", "0 cards", "1,204 flashcards", "2 quizzes"]);
});

test("a share is a whole percentage, and a moment's date is in words", () => {
  assert.deepEqual([pct(0.873), pct(1), pct(0)], ["87%", "100%", "0%"]);
  assert.equal(fullDate("2026-11-29T12:00:00.000Z"), "November 29, 2026");
});

test("a place reads 1st, 2nd, 3rd, then th, the teens included", () => {
  assert.deepEqual([1, 2, 3, 4, 11, 12, 13, 21, 22, 23, 101, 111, 112].map(ordinal), ["1st", "2nd", "3rd", "4th", "11th", "12th", "13th", "21st", "22nd", "23rd", "101st", "111th", "112th"]);
});

test("a day is its date in words, whatever the time zone", () => {
  assert.equal(dayName("2026-11-29"), "Sunday, November 29");
  assert.equal(dayName("2027-01-01"), "Friday, January 1");
});

test("days ago in words: days, then weeks, months and years", () => {
  assert.deepEqual([0, 1, 3, 7, 20, 45, 400].map(daysAgoInWords), ["today", "yesterday", "3 days ago", "last week", "2 weeks ago", "last month", "last year"]);
});
