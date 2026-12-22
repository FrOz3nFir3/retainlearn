// Your coach: the roster a coach is picked from, and the days they walk over to you. Each test is a rule written as an
// example.
import { test } from "node:test";
import assert from "node:assert/strict";
import { COACH_LOOKS, COACH_NAMES, COACH_TOPS, coachVisits, dayAfter, weekdayOf } from "@retainlearn/core";
import type { CoachPlan } from "@retainlearn/core";

test("a day's weekday, Sunday 0 to Saturday 6, and the day some days after it", () => {
  assert.equal(weekdayOf("2026-12-20"), 0, "a Sunday");
  assert.equal(weekdayOf("2026-12-22"), 2, "a Tuesday");
  assert.equal(weekdayOf("2026-12-26"), 6, "a Saturday");
  assert.equal(dayAfter("2026-12-30", 3), "2027-01-02", "across a year");
  assert.equal(dayAfter("2028-02-28", 1), "2028-02-29", "a leap day");
});

test("with no plan the coach walks over every day, as before", () => {
  for (const day of ["2026-12-20", "2026-12-22", "2026-12-26"]) assert.equal(coachVisits({ days: null, awayUntil: null }, day), true);
});

test("on the days you picked only; with none picked, never", () => {
  const monWed = { days: [1, 3], awayUntil: null };
  assert.equal(coachVisits(monWed, "2026-12-21"), true, "a Monday");
  assert.equal(coachVisits(monWed, "2026-12-22"), false, "a Tuesday");
  assert.equal(coachVisits(monWed, "2026-12-23"), true, "a Wednesday");
  assert.equal(coachVisits({ days: [], awayUntil: null }, "2026-12-21"), false);
});

test("not while you're on a break: they come again on the day it ends", () => {
  const away = { days: null, awayUntil: "2026-12-25" };
  assert.equal(coachVisits(away, "2026-12-24"), false);
  assert.equal(coachVisits(away, "2026-12-25"), true);
  assert.equal(coachVisits({ days: [1], awayUntil: "2026-12-25" }, "2026-12-28"), true, "after a break, your days again: a Monday");
});

test("a coach from a server that doesn't keep a plan yet (while a deploy is under way): every day, as before", () => {
  assert.equal(coachVisits({} as CoachPlan, "2026-12-22"), true);
});

test("the roster: names, looks and colours to pick from, never your own look", () => {
  assert.equal(new Set(COACH_NAMES).size, COACH_NAMES.length, "no name twice");
  assert.ok(COACH_NAMES.length >= 8 && COACH_LOOKS.length >= 4 && COACH_TOPS.length >= 4, "enough for four coaches to choose from");
  assert.ok(!(COACH_LOOKS as readonly number[]).includes(2), "look 2 is you");
  for (const top of COACH_TOPS) assert.match(top, /^#[0-9A-F]{6}$/);
});
