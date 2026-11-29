import assert from "node:assert/strict";
import { test } from "node:test";
import { dayName, ordinal } from "./format.ts";

test("a place reads 1st, 2nd, 3rd, then th, the teens included", () => {
  assert.deepEqual([1, 2, 3, 4, 11, 12, 13, 21, 22, 23, 101, 111, 112].map(ordinal), ["1st", "2nd", "3rd", "4th", "11th", "12th", "13th", "21st", "22nd", "23rd", "101st", "111th", "112th"]);
});

test("a day is its date in words, whatever the time zone", () => {
  assert.equal(dayName("2026-11-29"), "Sunday, November 29");
  assert.equal(dayName("2027-01-01"), "Friday, January 1");
});
