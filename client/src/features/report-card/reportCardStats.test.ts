// The report card's numbers: each set's row and the overview, from the report card's data.
import { test } from "node:test";
import assert from "node:assert/strict";
import type { ReportCard, ReportCardSet } from "@retainlearn/core";
import { hasQuizRecord, matchesSearch, overview, quizStanding, quizTotals, studiedSets, studyCalendar } from "./reportCardStats.ts";

const when = { today: "2026-11-24", timeZone: "UTC" };
const set = (over: Partial<ReportCardSet>): ReportCardSet => ({
  setId: "a",
  category: "Programming",
  topic: "JavaScript",
  subtopic: "Fundamentals",
  flashcardCount: 4,
  questionCount: 4,
  flashcards: {},
  fadingFlashcards: 0,
  questions: {},
  quiz: { started: 0, finished: 0 },
  lastAt: null,
  ...over,
});
const card = (sets: ReportCardSet[]): ReportCard => ({ xp: 120, level: 2, streak: { count: 3, freezes: 0 }, subjects: 2, trophies: 0, sets, skills: [], days: [], years: [] });

const js = set({
  setId: "js",
  flashcards: { f1: { seenAt: "2026-11-20T10:00:00Z" }, f2: { seenAt: "2026-11-20T10:00:00Z", missedOn: "2026-11-20" } },
  questions: {
    q1: { level: 2, refreshedAt: "2026-11-23T10:00:00Z", right: 2, wrong: 0 }, // fresh: level 2 stays fresh 3 days
    q2: { level: 1, refreshedAt: "2026-11-10T10:00:00Z", right: 1, wrong: 1 }, // fading
    q3: { level: 0, right: 0, wrong: 1, missedOn: "2026-11-23" },
  },
  quiz: { started: 2, finished: 1 },
  lastAt: "2026-11-23T10:00:00.000Z",
});
const css = set({ setId: "css", topic: "CSS", subtopic: "Grid layout", flashcards: { f9: { seenAt: "2026-11-24T08:00:00Z" } }, lastAt: "2026-11-24T08:00:00.000Z" });

test("each set's row: what you've reviewed and answered, your player cards, and its one status", () => {
  const [latest, earlier] = studiedSets(card([js, css]), when);
  assert.equal(latest?.set.setId, "css", "the most recently studied first");
  assert.equal(earlier?.set.setId, "js");
  assert.deepEqual(
    { reviewed: earlier?.stats.reviewed, right: earlier?.stats.right, wrong: earlier?.stats.wrong, playerCards: earlier?.playerCards, fading: earlier?.fading },
    { reviewed: 2, right: 3, wrong: 2, playerCards: 2, fading: 1 },
  );
  assert.deepEqual(earlier?.status, { key: "missed", label: "2 missed" }, "a flashcard and a question missed, before anything fading");
  assert.equal(latest?.status.key, "inProgress");
  const [only] = studiedSets(card([set({ setId: "go", flashcardCount: 1, questionCount: 0, flashcards: { f1: { seenAt: "2026-11-10T10:00:00Z" } }, fadingFlashcards: 1 })]), when);
  assert.deepEqual(only?.status, { key: "fading", label: "Fading" }, "a flashcard fading, no player card");
});

test("the overview adds the sets up: answers count every try, and accuracy is the share right", () => {
  const card2 = card([js, css]);
  assert.deepEqual(overview(card2, studiedSets(card2, when)), {
    subjects: 2,
    setsStarted: 2,
    flashcardsReviewed: 3,
    answers: 5,
    accuracy: 3 / 5,
    playerCards: 2,
    fading: 1,
  });
  assert.equal(overview(card([css]), studiedSets(card([css]), when)).accuracy, null, "no answers yet");
});

test("the search matches every word typed, in any of a set's titles, in any case", () => {
  const [row] = studiedSets(card([js]), when);
  assert.ok(row);
  assert.ok(matchesSearch(row, "fundamentals"));
  assert.ok(matchesSearch(row, "  JavaScript   fund "));
  assert.ok(matchesSearch(row, "programming"));
  assert.ok(!matchesSearch(row, "javascript grid"));
  assert.ok(matchesSearch(row, ""), "nothing typed matches everything");
});

test("a set's quizzes have something to reset once an answer, a miss or a quiz is recorded, and nothing after a reset", () => {
  assert.ok(hasQuizRecord(js));
  assert.ok(!hasQuizRecord(css));
  const afterReset = set({ questions: { q1: { level: 2, refreshedAt: "2026-11-23T10:00:00Z" } } });
  assert.ok(!hasQuizRecord(afterReset), "player cards alone aren't a record");
});

test("a quiz report's questions: a player card you missed is one to retry too, and counts in both totals", () => {
  const standings = [
    { level: 2, refreshedAt: "2026-11-23T10:00:00Z", right: 2, wrong: 0 },
    { level: 1, refreshedAt: "2026-11-20T10:00:00Z", right: 1, wrong: 1, missedOn: "2026-11-23" },
    { level: 0, right: 0, wrong: 1, missedOn: "2026-11-23" },
    undefined,
  ].map(quizStanding);
  assert.deepEqual(standings, [
    { card: true, retry: false },
    { card: true, retry: true },
    { card: false, retry: true },
    { card: false, retry: false },
  ]);
  assert.deepEqual(quizTotals(standings), { cards: 2, retry: 2, open: 1 });
});

// The days you studied, as weeks: today is Thursday 24 December 2026.
const TODAY = "2026-12-24";

test("the calendar is 53 weeks of Monday to Sunday, this week the last, with the days after today left blank", () => {
  const { weeks } = studyCalendar([], TODAY);
  assert.equal(weeks.length, 53);
  assert.ok(weeks.every((week) => week.length === 7));
  assert.equal(weeks[0]?.[0]?.day, "2025-12-22", "a Monday, 52 weeks before this week's");
  assert.deepEqual(
    weeks.at(-1)?.map((cell) => cell?.day ?? null),
    ["2026-12-21", "2026-12-22", "2026-12-23", "2026-12-24", null, null, null],
  );
});

test("a day's square gets darker with its answers: from 1, 10, 30 and 60 answers", () => {
  const days = [
    { day: "2026-12-14", answers: 1 },
    { day: "2026-12-15", answers: 9 },
    { day: "2026-12-16", answers: 10 },
    { day: "2026-12-17", answers: 29 },
    { day: "2026-12-18", answers: 30 },
    { day: "2026-12-19", answers: 60 },
  ];
  const week = studyCalendar(days, TODAY).weeks.at(-2);
  assert.deepEqual(
    week?.map((cell) => cell?.level),
    [1, 1, 2, 2, 3, 4, 0],
  );
});

test("the totals count the calendar's days only: days studied, answers, and days studied in the last 7", () => {
  const days = [
    { day: "2025-12-21", answers: 50 }, // the Sunday before the calendar starts
    { day: "2026-03-10", answers: 12 },
    { day: "2026-12-17", answers: 4 }, // a week before today: not one of the last 7 days, today among them
    { day: "2026-12-18", answers: 6 },
    { day: "2026-12-24", answers: 20 },
  ];
  const calendar = studyCalendar(days, TODAY);
  assert.deepEqual({ daysStudied: calendar.daysStudied, answers: calendar.answers, lastSevenDays: calendar.lastSevenDays }, { daysStudied: 4, answers: 42, lastSevenDays: 2 });
});

test("each month's short name sits over the week its first day falls in", () => {
  const { months } = studyCalendar([], TODAY);
  assert.equal(months.length, 12);
  assert.deepEqual(months[0], { week: 1, label: "Jan" }, "Thursday 1 January 2026, in the week from Monday 29 December");
  assert.deepEqual(months.at(-1), { week: 49, label: "Dec" }, "Tuesday 1 December, in the week from Monday 30 November");
});

test("by month, the newest first: only months with a day studied, each with its days and answers", () => {
  const days = [
    { day: "2026-03-10", answers: 12 },
    { day: "2026-12-17", answers: 4 },
    { day: "2026-12-24", answers: 20 },
  ];
  assert.deepEqual(studyCalendar(days, TODAY).byMonth, [
    { month: "2026-12", label: "December 2026", days: 2, answers: 24 },
    { month: "2026-03", label: "March 2026", days: 1, answers: 12 },
  ]);
});

test("a year's calendar: Monday on or before 1 January to Sunday on or after 31 December, the days outside it blank", () => {
  const calendar = studyCalendar([{ day: "2025-03-04", answers: 12 }, { day: "2026-01-02", answers: 5 }], "2026-12-24", 2025);
  assert.equal(calendar.weeks.length, 53);
  assert.deepEqual(calendar.weeks[0]?.slice(0, 3).map((cell) => cell?.day ?? null), [null, null, "2025-01-01"], "Monday 30 and Tuesday 31 December 2024 blank");
  const days = calendar.weeks.flat().flatMap((cell) => (cell ? [cell.day] : []));
  assert.deepEqual([days[0], days.at(-1), days.length], ["2025-01-01", "2025-12-31", 365]);
  assert.deepEqual({ daysStudied: calendar.daysStudied, answers: calendar.answers, lastSevenDays: calendar.lastSevenDays }, { daysStudied: 1, answers: 12, lastSevenDays: 0 });
  assert.deepEqual(calendar.byMonth, [{ month: "2025-03", label: "March 2025", days: 1, answers: 12 }]);
  assert.deepEqual([calendar.months.length, calendar.months[0]], [12, { week: 0, label: "Jan" }]);
});
