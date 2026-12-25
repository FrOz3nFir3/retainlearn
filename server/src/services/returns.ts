// Who comes back: the report behind `npm run returns`, worked out from the days each account studied (a day with an
// answer saved, as the report card counts it). Read-only. The measures, so they can be compared week to week:
// - day1, day7, day30: of the accounts whose first day studied is at least that many days before the last day, how
//   many studied again exactly that many days after it (the usual day-1, day-7 and day-30 return);
// - weeks: the last four weeks of 7 days, the newest first: how many people studied, and on how many days between
//   them (days / active is the days a week of someone who studies);
// - current: Duolingo's "current users" who come back: someone who studied on a day and on another in the 6 days
//   before it, and studied the next day too, over the last 28 days.
// The last day is the last whole day (yesterday), so a day still going doesn't count as missed.
import { dayAfter } from "@retainlearn/core";
import type { Day } from "@retainlearn/core";
import Activity from "#models/activity/activity.mongo.ts";
import Users from "#models/users/users.mongo.js";

export type Returned = { counted: number; returned: number };
export type ReturnsWeek = { from: Day; to: Day; active: number; days: number };
export type Returns = {
  accounts: number;
  studied: number; // accounts that studied on at least one day
  cameBack: number; // of those, the ones that studied on another day too
  day1: Returned;
  day7: Returned;
  day30: Returned;
  weeks: ReturnsWeek[];
  current: Returned;
};

const WEEKS = 4;
const CURRENT_DAYS = 28;

// studied: each account's days studied, in any order.
export function returnsReport(accounts: number, studied: ReadonlyMap<string, readonly Day[]>, lastDay: Day): Returns {
  const people = [...studied.values()].map((days) => new Set(days.filter((day) => day <= lastDay))).filter((days) => days.size > 0);
  const firstOf = (days: Set<Day>) => [...days].toSorted()[0]!;
  const returnedAfter = (n: number): Returned => {
    const counted = people.filter((days) => dayAfter(firstOf(days), n) <= lastDay);
    return { counted: counted.length, returned: counted.filter((days) => days.has(dayAfter(firstOf(days), n))).length };
  };
  const weeks = Array.from({ length: WEEKS }, (_, i): ReturnsWeek => {
    const to = dayAfter(lastDay, -7 * i);
    const from = dayAfter(to, -6);
    const inWeek = people.map((days) => [...days].filter((day) => day >= from && day <= to).length).filter((n) => n > 0);
    return { from, to, active: inWeek.length, days: inWeek.reduce((sum, n) => sum + n, 0) };
  });
  const current: Returned = { counted: 0, returned: 0 };
  for (let back = CURRENT_DAYS - 1; back >= 0; back--) {
    const day = dayAfter(lastDay, -back);
    const before = dayAfter(day, -1);
    const isCurrent = (days: Set<Day>) => days.has(before) && Array.from({ length: 6 }, (_, i) => dayAfter(before, -1 - i)).some((d) => days.has(d));
    for (const days of people.filter(isCurrent)) {
      current.counted++;
      if (days.has(day)) current.returned++;
    }
  }
  return {
    accounts,
    studied: people.length,
    cameBack: people.filter((days) => days.size > 1).length,
    day1: returnedAfter(1),
    day7: returnedAfter(7),
    day30: returnedAfter(30),
    weeks,
    current,
  };
}

// The report from the database: two reads, the accounts counted and each account's days studied.
export async function readReturns(lastDay: Day): Promise<Returns> {
  const [accounts, rows] = await Promise.all([
    Users.countDocuments(),
    Activity.aggregate<{ _id: unknown; days: Day[] }>([{ $match: { answers: { $gt: 0 } } }, { $group: { _id: "$userId", days: { $push: "$day" } } }]),
  ]);
  return returnsReport(accounts, new Map(rows.map((row) => [String(row._id), row.days])), lastDay);
}
