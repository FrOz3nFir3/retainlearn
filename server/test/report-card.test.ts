// The report card: your progress in every set you've started, and your player's totals, in one call, for
// signed-in players. Reading it never makes a player.
import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { STUDY_DAYS, dayAfter, dayKey } from "@retainlearn/core";
import type { ReportCard, StudySetContent } from "@retainlearn/core";
import { startApi } from "./helpers.js";
import { ids } from "./fixtures.js";
import Activity from "#models/activity/activity.mongo.ts";
import Player from "#models/players/players.mongo.ts";
import Progress from "#models/progress/progress.mongo.ts";

const IST = "Asia/Kolkata";
const js = String(ids.js);

let t: Awaited<ReturnType<typeof startApi>>;
let lee: Record<string, string>;
before(async () => {
  t = await startApi();
  lee = await t.signIn("lee_learner");
});
after(async () => {
  await t?.stop();
});

const reportCard = async (): Promise<ReportCard> => (await t.api(`/api/report-card?tz=${encodeURIComponent(IST)}`, { headers: lee })).json() as Promise<ReportCard>;

test("the report card is for signed-in players, with the browser's time zone", async () => {
  assert.equal((await t.api(`/api/report-card?tz=${encodeURIComponent(IST)}`)).status, 401);
  assert.equal((await t.api("/api/report-card", { headers: lee })).status, 400);
});

test("before any class it's empty, and reading it makes no player", async () => {
  assert.deepEqual(await reportCard(), { xp: 0, level: 1, streak: { count: 0, freezes: 0 }, subjects: 0, trophies: 0, sets: [], skills: [], days: [], years: [] });
  assert.equal(await Player.exists({ _id: ids.learner }), null);
});

test("after a class it lists the set with its titles, counts and progress, and the player's XP, streak and subjects", async () => {
  const set = (await (await t.api(`/api/study-sets/${js}`)).json()) as StudySetContent;
  const questionId = set.questions[0]!._id;
  const body = { timeZone: IST, classKey: "quiz:1:a", mode: "quiz", seq: 1, finished: true, answers: [{ kind: "question", itemId: questionId, correct: true, ms: 1000 }] };
  assert.equal((await t.api(`/api/study-sets/${js}/answers`, { method: "POST", headers: lee, body: JSON.stringify(body) })).status, 200);

  const card = await reportCard();
  assert.deepEqual({ level: card.level, streak: card.streak.count, subjects: card.subjects }, { level: 1, streak: 1, subjects: 1 });
  assert.ok(card.xp > 0);
  assert.equal(card.sets.length, 1);
  const [studied] = card.sets;
  assert.deepEqual(
    { setId: studied?.setId, category: studied?.category, topic: studied?.topic, subtopic: studied?.subtopic, flashcardCount: studied?.flashcardCount, questionCount: studied?.questionCount, quiz: studied?.quiz },
    { setId: js, category: "Programming", topic: "JavaScript", subtopic: "Fundamentals", flashcardCount: 2, questionCount: 1, quiz: { started: 1, finished: 1 } },
  );
  assert.equal(studied?.questions[questionId]?.level, 1);
  assert.ok(studied?.lastAt);
});

test("each flashcard comes as when you saw it and when you missed it, without its recall-point marks", async () => {
  const set = (await (await t.api(`/api/study-sets/${js}`)).json()) as StudySetContent;
  const flashcardId = set.flashcards[0]!._id;
  const body = {
    timeZone: IST,
    classKey: "review:1:a",
    mode: "review",
    seq: 1,
    finished: true,
    answers: [{ kind: "flashcard", itemId: flashcardId, knew: false, points: [{ key: "block-scoped", knew: false }], ms: 1000 }],
  };
  assert.equal((await t.api(`/api/study-sets/${js}/answers`, { method: "POST", headers: lee, body: JSON.stringify(body) })).status, 200);

  const flashcard = (await reportCard()).sets.find((s) => s.setId === js)?.flashcards[flashcardId];
  assert.ok(flashcard?.seenAt && flashcard.missedOn, "seen, and missed");
  assert.deepEqual(Object.keys(flashcard).sort(), ["missedOn", "seenAt"], "no recall-point marks");
  const progress = (await (await t.api(`/api/study-sets/${js}/progress`, { headers: lee })).json()) as { flashcards: Record<string, { points?: unknown[] }> };
  assert.equal(progress.flashcards[flashcardId]?.points?.length, 1, "the classroom still gets them");
});

test("each set says how many of its flashcards are fading, counted from their marks, which stay off the wire", async () => {
  const set = (await (await t.api(`/api/study-sets/${js}`)).json()) as StudySetContent;
  const [old, fresh] = set.flashcards.map((f) => f._id);
  const tenDaysAgo = new Date(Date.now() - 10 * 86_400_000);
  const mark = (at: Date) => ({ key: "Scope›let", knew: true, at, level: 1 }); // known once: back after 3 days
  await Progress.updateOne(
    { userId: ids.learner, setId: ids.js },
    { $set: { [`flashcards.${old}`]: { seenAt: tenDaysAgo, missedOn: null, points: [mark(tenDaysAgo)] }, [`flashcards.${fresh}`]: { seenAt: new Date(), missedOn: null, points: [mark(new Date())] } } },
  );
  const studied = (await reportCard()).sets.find((s) => s.setId === js);
  assert.equal(studied?.fadingFlashcards, 1);
  assert.deepEqual(Object.keys(studied?.flashcards[String(old)] ?? {}).sort(), ["missedOn", "seenAt"], "no recall-point marks");
});

test("the days you studied: the last 53 weeks' days with answers, the oldest first, and only yours", async () => {
  const today = dayKey(new Date(), IST);
  const day = (n: number) => dayAfter(today, -n);
  await Activity.insertMany([
    { userId: ids.learner, day: day(3), answers: 7, xp: 60 },
    { userId: ids.learner, day: day(10), answers: 0, xp: 0 }, // a campus visit, nothing answered
    { userId: ids.learner, day: day(STUDY_DAYS - 1), answers: 2, xp: 20 }, // the first day the report card goes back to
    { userId: ids.learner, day: day(STUDY_DAYS), answers: 5, xp: 40 }, // a day too far back
    { userId: ids.author, day: day(2), answers: 9, xp: 80 }, // someone else's
  ]);
  try {
    const { days } = await reportCard();
    const answersToday = days.find((d) => d.day === today)?.answers ?? 0;
    assert.ok(answersToday >= 2, "today's classes, from the tests above");
    assert.deepEqual(days, [
      { day: day(STUDY_DAYS - 1), answers: 2 },
      { day: day(3), answers: 7 },
      { day: today, answers: answersToday },
    ]);
  } finally {
    await Activity.deleteMany({ day: { $ne: today } });
  }
});

test("earlier years: each year you studied in before this one, the newest first, and a year's days on their own", async () => {
  const year = Number(dayKey(new Date(), IST).slice(0, 4));
  await Activity.insertMany([
    { userId: ids.learner, day: `${year - 2}-03-01`, answers: 4, xp: 30 },
    { userId: ids.learner, day: `${year - 1}-06-01`, answers: 6, xp: 50 },
    { userId: ids.learner, day: `${year - 1}-07-01`, answers: 0, xp: 0 }, // a campus visit, nothing answered
    { userId: ids.author, day: `${year - 3}-01-01`, answers: 9, xp: 80 }, // someone else's
  ]);
  try {
    assert.deepEqual((await reportCard()).years, [year - 1, year - 2]);
    const daysIn = async (y: number) => (await t.api(`/api/report-card/days?year=${y}`, { headers: lee })).json();
    assert.deepEqual(await daysIn(year - 1), { days: [{ day: `${year - 1}-06-01`, answers: 6 }] });
    assert.deepEqual(await daysIn(year - 3), { days: [] }, "only yours");
    assert.equal((await t.api("/api/report-card/days?year=1999", { headers: lee })).status, 400);
    assert.equal((await t.api(`/api/report-card/days?year=${year - 1}`)).status, 401);
  } finally {
    await Activity.deleteMany({ day: { $lt: `${year}-01-01` } });
  }
});

test("your days on your public profile: hidden unless you show them, then the last 53 weeks' on your own calendar", async () => {
  const today = dayKey(new Date(), IST);
  const days = async (username: string) => t.api(`/api/users/${username}/days`);
  assert.deepEqual(await (await days("lee_learner")).json(), { days: null }, "off unless you turn it on");
  assert.equal((await days("nobody_here")).status, 404);
  const patch = (body: object) => t.api(`/api/campus/settings?tz=${encodeURIComponent(IST)}`, { method: "PATCH", headers: lee, body: JSON.stringify(body) });
  assert.equal((await patch({ showStudyDays: true })).status, 200);
  await Activity.insertMany([
    { userId: ids.learner, day: dayAfter(today, -2), answers: 3, xp: 30 },
    { userId: ids.learner, day: dayAfter(today, -STUDY_DAYS), answers: 5, xp: 40 }, // a day too far back
  ]);
  try {
    const shown = (await (await days("lee_learner")).json()) as { days: { day: string; answers: number }[]; today: string };
    assert.equal(shown.today, today, "the owner's day, in the time zone the campus saved");
    assert.deepEqual(shown.days.map((d) => d.day), [dayAfter(today, -2), today]);
    assert.equal((await patch({ showStudyDays: false })).status, 200);
    assert.deepEqual(await (await days("lee_learner")).json(), { days: null }, "and hidden again");
  } finally {
    await Activity.deleteMany({ day: { $ne: today } });
  }
});
