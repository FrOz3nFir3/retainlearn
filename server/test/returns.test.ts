// Who comes back (npm run returns): worked out from the days each account studied, up to the last whole day.
import { test } from "node:test";
import assert from "node:assert/strict";
import { returnsReport } from "#services/returns.ts";

const LAST_DAY = "2026-12-24";
const studied = new Map([
  ["a", ["2026-11-02", "2026-11-01", "2026-11-08", "2026-12-01"]], // back the next day, a week on and a month on
  ["b", ["2026-12-20"]], // once, too recently for a week on to count
  ["c", ["2026-12-24"]], // first studied on the last day: nothing to count yet
  ["d", ["2026-12-21", "2026-12-22", "2026-12-23"]], // three days running
]);
const report = returnsReport(6, studied, LAST_DAY);

test("how many accounts studied, and how many came back on another day", () => {
  assert.deepEqual({ accounts: report.accounts, studied: report.studied, cameBack: report.cameBack }, { accounts: 6, studied: 4, cameBack: 2 });
});

test("back the day after the first day studied, a week after and a month after, counting only those far enough along", () => {
  assert.deepEqual(report.day1, { counted: 3, returned: 2 });
  assert.deepEqual(report.day7, { counted: 1, returned: 1 });
  assert.deepEqual(report.day30, { counted: 1, returned: 1 });
});

test("the last four weeks, the newest first: who studied, and on how many days between them", () => {
  assert.deepEqual(report.weeks, [
    { from: "2026-12-18", to: "2026-12-24", active: 3, days: 5 },
    { from: "2026-12-11", to: "2026-12-17", active: 0, days: 0 },
    { from: "2026-12-04", to: "2026-12-10", active: 0, days: 0 },
    { from: "2026-11-27", to: "2026-12-03", active: 1, days: 1 },
  ]);
});

test("current users who come back the next day, over the last 28 days (studied that day and on another in the week before)", () => {
  assert.deepEqual(report.current, { counted: 2, returned: 1 });
});

test("with no one studied, every count is nothing", () => {
  assert.deepEqual(returnsReport(0, new Map(), LAST_DAY), {
    accounts: 0,
    studied: 0,
    cameBack: 0,
    day1: { counted: 0, returned: 0 },
    day7: { counted: 0, returned: 0 },
    day30: { counted: 0, returned: 0 },
    weeks: [
      { from: "2026-12-18", to: "2026-12-24", active: 0, days: 0 },
      { from: "2026-12-11", to: "2026-12-17", active: 0, days: 0 },
      { from: "2026-12-04", to: "2026-12-10", active: 0, days: 0 },
      { from: "2026-11-27", to: "2026-12-03", active: 0, days: 0 },
    ],
    current: { counted: 0, returned: 0 },
  });
});
