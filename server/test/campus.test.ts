// The campus: one call for everything it shows. The player is made at the first visit, with its
// subjects from the progress already there (the copy from the old app). Today's timetable is drawn up at the day's
// first load and kept; finishing its classes ticks them off, and finishing them all gives the bonus, once.
import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import type { Types } from "mongoose";
import { dayAfter, dayKey } from "@retainlearn/core";
import type { Campus, SavedAnswers } from "@retainlearn/core";
import { startApi } from "./helpers.js";
import { ids, PASSWORD } from "./fixtures.js";
import Player from "#models/players/players.mongo.ts";
import Progress from "#models/progress/progress.mongo.ts";
import Users from "#models/users/users.mongo.js";

const IST = "Asia/Kolkata";
const js = String(ids.js);

let t: Awaited<ReturnType<typeof startApi>>;
let lee: Record<string, string>;
let ada: Record<string, string>;
before(async () => {
  t = await startApi();
  lee = await t.signIn("lee_learner");
  ada = await t.signIn("ada_author");
});
after(async () => {
  await t?.stop();
});

const campus = async (who: Record<string, string>): Promise<Campus> =>
  (await t.api(`/api/campus?tz=${encodeURIComponent(IST)}`, { headers: who })).json() as Promise<Campus>;
const finishClass = async (who: Record<string, string>, classKey: string, itemId: string): Promise<SavedAnswers> =>
  (
    await t.api(`/api/study-sets/${js}/answers`, {
      method: "POST",
      headers: who,
      body: JSON.stringify({ timeZone: IST, classKey, mode: "review", seq: 1, finished: true, answers: [{ kind: "flashcard", itemId, knew: true, ms: 5000 }] }),
    })
  ).json() as Promise<SavedAnswers>;

test("the campus is for signed-in players, with the browser's time zone", async () => {
  assert.equal((await t.api(`/api/campus?tz=${IST}`)).status, 401);
  const noZone = await t.api("/api/campus", { headers: lee });
  assert.equal(noZone.status, 400);
  assert.match(((await noZone.json()) as { error: string }).error, /^query\.tz: /);
  assert.equal((await t.api("/api/campus?tz=Mars/Olympus_Mons", { headers: lee })).status, 400);
});

test("the first visit makes the player: nothing studied yet, so no subjects and nothing on the timetable", async () => {
  const first = await campus(ada);
  assert.equal(first.day, dayKey(new Date(), IST));
  assert.deepEqual(
    { xp: first.player.xp, level: first.player.level, streak: first.player.streak, timeZone: first.player.settings.timeZone, toured: first.player.coach.toured },
    { xp: 0, level: 1, streak: { count: 0, freezes: 0, keptToday: false }, timeZone: IST, toured: false },
  );
  assert.deepEqual([first.subjects, first.timetable, first.today], [[], [], { xp: 0, answers: 0 }]);
  assert.ok(await Player.exists({ _id: ids.author }));
});

test("after a class, the campus shows the subject, today's timetable, XP and streak", async () => {
  await finishClass(lee, "review:round-1:a", String(ids.constCard));
  const now = await campus(lee);
  assert.deepEqual({ xp: now.player.xp, level: now.player.level, streak: now.player.streak }, { xp: 6, level: 1, streak: { count: 1, freezes: 0, keptToday: true } });
  assert.deepEqual(
    now.subjects.map(({ category, plot, started, missed, status }) => ({ category, plot, started, missed, status })),
    [{ category: "Programming", plot: 0, started: 1, missed: 0, status: "warm" }],
  );
  // The set is 1 of 2 flashcards in, and nothing more pressing: carry on with it.
  assert.deepEqual(now.timetable, [
    {
      kind: "class",
      setId: js,
      mode: "review",
      why: { kind: "continue", n: 1, of: 2 },
      done: false,
      set: { topic: "JavaScript", subtopic: "Fundamentals", category: "Programming" },
    },
  ]);
  assert.deepEqual(now.today, { xp: 6, answers: 1 });
});

test("finishing the timetable's class ticks it off, and finishing the whole timetable gives its bonus, once", async () => {
  const done = await finishClass(lee, "review:round-1:b", String(ids.loopCard));
  assert.deepEqual(done.finished, { streak: 1, firstToday: false, timetableDone: true });
  assert.equal(done.xp, 6 + 50);
  const now = await campus(lee);
  assert.equal(now.timetable[0]?.done, true);
  assert.deepEqual(now.today, { xp: 6 + 56, answers: 2 });
  assert.equal(now.player.xp, 62);
  assert.deepEqual(now.player.unlocks, ["fountain"], "the first rung bell puts up the fountain");

  const again = await finishClass(lee, "review:round-1:c", String(ids.loopCard));
  assert.deepEqual(again.finished, { streak: 1, firstToday: false, timetableDone: false });
  assert.equal(again.xp, 6, "no second bonus");
  assert.deepEqual((await campus(lee)).player.unlocks, ["fountain"], "once");
});

test("a player made from the old app's copied progress gets its subjects, and a timetable from them", async () => {
  await Users.create({ username: "copied_learner", email: "copied@example.test", name: "Copied Learner", password: PASSWORD });
  const copied = await t.signIn("copied_learner");
  const userId = (await Users.findOne({ username: "copied_learner" }).lean<{ _id: Types.ObjectId }>())?._id;
  const fiveDaysAgo = new Date(Date.now() - 5 * 24 * 60 * 60 * 1000);
  await Progress.create({
    userId,
    setId: ids.bio,
    setInfo: { category: "Biology", topic: "Cells", subtopic: "Basics", flashcards: 1, questions: 0 },
    flashcards: { [String(ids.cellCard)]: { seenAt: fiveDaysAgo, missedOn: null } },
    lastAt: fiveDaysAgo,
    copiedAt: new Date(),
  });

  const first = await campus(copied);
  assert.deepEqual(
    first.subjects.map(({ category, plot, started, mastery, status }) => ({ category, plot, started, mastery, status })),
    [{ category: "Biology", plot: 0, started: 1, mastery: 1, status: "cold" }],
  );
  assert.deepEqual(
    first.timetable.map((p) => ({ setId: p.kind === "class" ? p.setId : null, mode: p.mode, why: p.why })),
    [{ setId: String(ids.bio), mode: "review", why: { kind: "cold", n: 5 } }],
    "a set gone quiet for 5 days climbs back",
  );
});

test("what the classroom shows of each round is one of your settings, saved as you pick it", async () => {
  const patch = (body: object) => t.api(`/api/campus/settings?tz=${encodeURIComponent(IST)}`, { method: "PATCH", headers: ada, body: JSON.stringify(body) });
  assert.equal((await patch({ studyView: "quiz" })).status, 200);
  assert.equal((await campus(ada)).player.settings.studyView, "quiz");
  assert.equal((await patch({ studyView: "everything" })).status, 400);
  assert.equal((await patch({})).status, 200, "nothing to change is fine");
  assert.equal((await campus(ada)).player.settings.studyView, "quiz");
  assert.equal((await t.api(`/api/campus/settings?tz=${encodeURIComponent(IST)}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: "{}" })).status, 401);
});

test("the colour scheme is one of your settings too", async () => {
  const patch = (body: object) => t.api(`/api/campus/settings?tz=${encodeURIComponent(IST)}`, { method: "PATCH", headers: ada, body: JSON.stringify(body) });
  assert.equal((await patch({ theme: "dark" })).status, 200);
  assert.equal((await campus(ada)).player.settings.theme, "dark");
  assert.equal((await patch({ theme: "purple" })).status, 400);
});

test("what the coach has told you is kept: the line heard today, a day of Later, and the tour given", async () => {
  const patch = (body: object) => t.api(`/api/campus/coach?tz=${encodeURIComponent(IST)}`, { method: "PATCH", headers: ada, body: JSON.stringify(body) });
  const today = dayKey(new Date(), IST);
  assert.equal((await patch({ heard: `${today}|period:0:x`, toured: true })).status, 200);
  assert.equal((await patch({ quiet: today })).status, 200);
  assert.deepEqual((await campus(ada)).player.coach, { heard: `${today}|period:0:x`, quiet: today, toured: true, days: null, awayUntil: null, pick: null }, "no plan yet: every day, as before");
  assert.equal((await patch({ quiet: "tomorrow" })).status, 400, "a day is a date");
  assert.equal((await patch({ toured: false })).status, 400, "the tour can't be taken back");
  assert.equal((await t.api(`/api/campus/coach?tz=${encodeURIComponent(IST)}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: "{}" })).status, 401);
});

test("what you tell your coach is kept: the days they come, a break of up to a month, and the coach you picked", async () => {
  const patch = (body: object) => t.api(`/api/campus/coach?tz=${encodeURIComponent(IST)}`, { method: "PATCH", headers: ada, body: JSON.stringify(body) });
  const coach = async () => (await campus(ada)).player.coach;
  const today = dayKey(new Date(), IST);
  const priya = { name: "Priya", look: 4, top: "#14B8A6" };
  assert.equal((await patch({ days: [1, 3] })).status, 200);
  assert.equal((await patch({ awayUntil: dayAfter(today, 7) })).status, 200);
  assert.equal((await patch({ pick: priya })).status, 200);
  assert.deepEqual(await coach(), { ...(await coach()), days: [1, 3], awayUntil: dayAfter(today, 7), pick: priya });
  assert.equal((await patch({ days: [] })).status, 200);
  assert.deepEqual((await coach()).days, [], "never walking over is kept as a choice, not as every day");
  assert.equal((await patch({ awayUntil: today })).status, 400, "a break ends after today");
  assert.equal((await patch({ awayUntil: dayAfter(today, 32) })).status, 400, "a break is a month at most");
  assert.equal((await patch({ awayUntil: dayAfter(today, 31) })).status, 200);
  assert.equal((await patch({ awayUntil: null })).status, 200);
  assert.equal((await coach()).awayUntil, null, "back from the break");
  assert.equal((await patch({ pick: { ...priya, look: 2 } })).status, 400, "look 2 is you");
  assert.equal((await patch({ pick: { ...priya, name: "Bob" } })).status, 400, "a name from the roster");
  assert.deepEqual((await coach()).pick, priya, "a refused pick changes nothing");
});

test("back after days away: how many, and the streak that ended meanwhile", async () => {
  const days = (n: number) => dayKey(new Date(Date.now() - n * 864e5), IST);
  await Player.updateOne({ _id: ids.author }, { $set: { "streak.count": 6, "streak.lastDay": days(4), "streak.freezes": 0 } });
  assert.deepEqual((await campus(ada)).player.away, { days: 4, endedStreak: 6, faded: 0 });
  await Player.updateOne({ _id: ids.author }, { $set: { "streak.lastDay": days(1) } });
  assert.equal((await campus(ada)).player.away, null, "yesterday isn't away");
});

test("back after days away: the player cards that started fading meanwhile, counted as the day is planned and kept", async () => {
  await Users.create({ username: "away_learner", email: "away@example.test", name: "Away Learner", password: PASSWORD });
  const away = await t.signIn("away_learner");
  const userId = (await Users.findOne({ username: "away_learner" }).lean<{ _id: Types.ObjectId }>())?._id;
  const ago = (n: number) => new Date(Date.now() - n * 864e5);
  const card = (level: number, refreshed: number) => ({ level, refreshedAt: ago(refreshed), right: 1 });
  // The last class was 5 days ago. Since then a level 2 card (fresh for 3 days) remembered 6 days ago, and a level 1
  // card remembered that day, started fading; a level 1 card remembered 10 days ago was fading already; a level 5 card
  // is still fresh; and a question never got right isn't a player card.
  await Progress.create({
    userId,
    setId: ids.bio,
    setInfo: { category: "Biology", topic: "Cells", subtopic: "Basics", flashcards: 1, questions: 5 },
    flashcards: { [String(ids.cellCard)]: { seenAt: ago(5), missedOn: null } },
    questions: { a: card(2, 6), b: card(1, 5), c: card(1, 10), d: card(5, 6), e: { level: 0, wrong: 1 } },
    lastAt: ago(5),
  });
  await Player.create({ _id: userId, settings: { timeZone: IST }, subjects: [{ category: "Biology", plot: 0, started: 1, lastAt: ago(5) }], streak: { count: 3, lastDay: dayKey(ago(5), IST) } });

  const first = await campus(away);
  assert.deepEqual(first.player.away, { days: 5, endedStreak: 3, faded: 2 });
  assert.deepEqual(first.fading, [{ category: "Biology", topic: "Cells", count: 3 }], "all three fading now, in their topic");
  assert.ok(first.timetable.length, "the day is planned, so it's kept");
  assert.deepEqual((await campus(away)).player.away, { days: 5, endedStreak: 3, faded: 2 }, "the next load reads it from the day");
});

test("a class left halfway today comes with its set's subtopic and how far it got", async () => {
  const key = `quiz:1:${Date.now().toString(36)}`;
  const questionId = String(((await (await t.api(`/api/study-sets/${js}`)).json()) as { questions: { _id: string }[] }).questions[0]!._id);
  const res = await t.api(`/api/study-sets/${js}/answers`, {
    method: "POST",
    headers: lee,
    body: JSON.stringify({ timeZone: IST, classKey: key, mode: "quiz", seq: 1, finished: false, answers: [{ kind: "question", itemId: questionId, correct: true, ms: 3000 }], resume: { ids: [questionId, questionId + "x".slice(1), questionId], index: 1 } }),
  });
  assert.equal(res.status, 200);
  const left = (await campus(lee)).player.classLeft;
  assert.deepEqual({ key: left?.key, mode: left?.mode, category: left?.category, subtopic: left?.subtopic, index: left?.index, of: left?.of }, { key, mode: "quiz", category: "Programming", subtopic: "Fundamentals", index: 1, of: 3 });
});
