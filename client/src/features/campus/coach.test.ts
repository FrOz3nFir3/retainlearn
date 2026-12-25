// What the coach says, in which order, and when it's news. Each test is a rule written as an example.
import { test } from "node:test";
import assert from "node:assert/strict";
import type { Campus, CoachPick } from "@retainlearn/core";
import { coachChoices, coachFor, coachLines, daysSaid, isNews, planSaid } from "./coach.ts";

const DAY = "2026-11-27";
const SET = "0".repeat(23) + "1";
const campus = (over: { player?: Partial<Campus["player"]>; timetable?: Campus["timetable"]; fading?: Campus["fading"]; subjects?: Campus["subjects"] } = {}): Campus => ({
  day: DAY,
  player: {
    settings: { view3d: null, look: "kit", sky: "auto", theme: "system", studyView: "both", extraTime: false, showStudyDays: false, timeZone: "Asia/Kolkata" },
    coach: { heard: null, quiet: null, toured: true, days: null, awayUntil: null, pick: null },
    xp: 0,
    level: 1,
    streak: { count: 0, freezes: 0, keptToday: false },
    unlocks: [],
    classLeft: null,
    away: null,
    path: null,
    ...over.player,
  },
  subjects: over.subjects ?? [],
  timetable: over.timetable ?? [],
  fading: over.fading ?? [],
  today: { xp: 0, answers: 0 },
});
const period = (done: boolean, mode: "review" | "quiz" = "review") => ({ kind: "class" as const, setId: SET, mode, why: { kind: "missed" as const, n: 2 }, done, set: { topic: "JavaScript", subtopic: "Fundamentals", category: "Programming" } });

test("your coach is the same every day for you, and someone else's for someone else", () => {
  assert.deepEqual(coachFor("lee_learner"), coachFor("lee_learner"));
  assert.notDeepEqual(coachFor("lee_learner"), coachFor("ada_author"));
});

test("the coach you picked is your coach, the tour's too; with none, the one from your username", () => {
  const priya: CoachPick = { name: "Priya", look: 4, top: "#14B8A6" };
  assert.deepEqual(coachFor("lee", priya), { name: "Priya", variant: 4, top: "#14B8A6" });
  assert.deepEqual(coachFor("lee", null), coachFor("lee"));
  const [hello] = coachLines(campus({ player: { coach: { heard: null, quiet: null, toured: false, days: null, awayUntil: null, pick: priya } } }), "lee");
  assert.match(hello?.text ?? "", /^Hi, I'm Coach Priya!/);
});

test("nothing to do once you've started: good work, not just a quiet day", () => {
  const programming = { category: "Programming", plot: 0, started: 3, mastery: 0.9, missed: 0, lastAt: null, status: "warm" as const, sets: 2, topics: null, topicCount: 1 };
  const [line] = coachLines(campus({ subjects: [programming] }), "lee");
  assert.equal(line?.key, "fresh");
  assert.equal(line?.text, "All your cards are fresh and nothing's due. Good work! Pick something new, or play a match in the stadium.");
  assert.deepEqual(line?.act, { label: "Browse subjects", to: "/subjects" });
  assert.equal(coachLines(campus({ subjects: [{ ...programming, started: 0 }] }), "lee")[0]?.key, "quiet", "nothing started yet: a quiet day");
});

test("a first visit is the tour, then the news; the report card is always an option", () => {
  const lines = coachLines(campus({ player: { coach: { heard: null, quiet: null, toured: false, days: null, awayUntil: null, pick: null } }, timetable: [period(false)] }), "lee");
  assert.deepEqual(
    lines.map((l) => l.key),
    ["tour:1", "tour:2", "tour:3", `period:0:${SET}:review`, "report"],
  );
  assert.match(lines[0]?.text ?? "", /^Hi, I'm Coach \w+!/);
  assert.equal(lines[2]?.more, "What's on today?");
});

test("the next period: what, where, why and how long, and its class a tap away", () => {
  const [line] = coachLines(campus({ timetable: [period(true), period(false, "quiz")] }), "lee");
  assert.equal(line?.text, "Next on your timetable: Fundamentals, in Programming. 2 things you missed are due back. Quiz, about 3 minutes.");
  assert.deepEqual(line?.act, { label: "Let's go", to: `/study-sets/${SET}/quiz`, category: "Programming" }, "with its subject: the 3D campus walks you to its building");
  const programming = { category: "Programming", plot: 0, started: 1, mastery: 0.2, missed: 0, lastAt: null, status: "warm" as const, sets: 2, topics: null, topicCount: 2 };
  const [topical] = coachLines(campus({ timetable: [period(false)], subjects: [programming] }), "lee");
  assert.match(topical?.text ?? "", /^First up today: JavaScript · Fundamentals, in Programming\./, "a subject with two topics: the set's is said too");
  assert.equal(topical?.chip.label, "Next: JavaScript · Fundamentals");
});

test("a period for fading player cards opens a quiz of them (the mixed quiz, fading first), not the next round", () => {
  const fadingPeriod = { ...period(false, "quiz"), why: { kind: "fading" as const, n: 45 } };
  const [line] = coachLines(campus({ timetable: [fadingPeriod] }), "lee");
  assert.equal(line?.text, "First up today: Fundamentals, in Programming. 45 of its player cards are fading. Quiz, about 3 minutes.");
  assert.deepEqual(line?.act, { label: "Let's go", to: `/study-sets/${SET}/quiz?mix=1`, category: "Programming" });
});

test("back after days away comes first, without shaming, with the easiest way back in", () => {
  const lines = coachLines(
    campus({ player: { away: { days: 4, endedStreak: 6, faded: 2 } }, timetable: [period(false)], subjects: [{ category: "Programming", plot: 0, started: 1, mastery: 0.2, missed: 0, lastAt: null, status: "cold", sets: 2, topics: null, topicCount: 1 }], fading: [{ category: "Programming", topic: "JavaScript", count: 3 }] }),
    "lee",
  );
  assert.equal(lines[0]?.text, "Welcome back! You were away 4 days. 1 building went cold and 2 player cards started fading. Your 6-day streak ended, but one class today starts a new one.", "the cards that started fading while you were away, not all 3 fading");
  assert.equal(lines[0]?.act?.label, "Ease back in");
  const none = coachLines(campus({ player: { away: { days: 4, endedStreak: 0, faded: 0 } }, fading: [{ category: "Programming", topic: "JavaScript", count: 3 }] }), "lee");
  assert.equal(none[0]?.text, "Welcome back! You were away 4 days.", "fading already before you went: nothing new to say");
});

test("a class left halfway today: carried on in its round", () => {
  const lines = coachLines(campus({ player: { classLeft: { setId: SET, key: "quiz:2:abc", day: DAY, mode: "quiz", category: "Programming", subtopic: "Fundamentals", index: 2, of: 5 } } }), "lee");
  assert.equal(lines[0]?.text, "You left Fundamentals halfway, at 2 of 5 answered. Pick it up where you were?");
  assert.deepEqual(lines[0]?.act, { label: "Carry on", to: `/study-sets/${SET}/quiz?round=2`, category: "Programming" });
});

test("fading flashcards left halfway: carried on in the same short class", () => {
  const left = { setId: SET, key: "review:due:abc", day: DAY, mode: "review" as const, category: "Programming", subtopic: "Fundamentals", index: 1, of: 3 };
  const act = coachLines(campus({ player: { classLeft: left } }), "lee")[0]?.act;
  assert.deepEqual(act, { label: "Carry on", to: `/study-sets/${SET}/review?due=1`, category: "Programming" });
});

test("a path step's class left halfway: carried on in the step, when it's your path's current step on that set", () => {
  const PATH = "a".repeat(24);
  const path = (setId: string, step: string | null): Campus["player"]["path"] => ({ _id: PATH, title: "JavaScript basics", category: "Programming", done: 1, total: 3, current: { n: 2, stepId: "s2", setId, name: "Loops", category: "Programming", step }, setIds: [setId] });
  const left = (key: string, mode: "review" | "quiz") => ({ setId: SET, key, day: DAY, mode, category: "Programming", subtopic: "Fundamentals", index: 1, of: 4 });
  const actOf = (over: Partial<Campus["player"]>) => coachLines(campus({ player: over }), "lee")[0]?.act;
  assert.deepEqual(actOf({ classLeft: left("review:step:abc", "review"), path: path(SET, `${PATH}.s2`) }), { label: "Carry on", to: `/study-sets/${SET}/review?step=${PATH}.s2`, category: "Programming" }, "a step's picked flashcards");
  assert.deepEqual(actOf({ classLeft: left("quiz:testout:abc", "quiz"), path: path(SET, null) }), { label: "Carry on", to: `/study-sets/${SET}/quiz?testout=1&step=${PATH}.s2`, category: "Programming" }, "testing out of a step");
  assert.notEqual(actOf({ classLeft: left("review:step:abc", "review"), path: path("b".repeat(24), `${PATH}.s2`) })?.label, "Carry on", "the current step is on another set: which step isn't known");
  assert.notEqual(actOf({ classLeft: left("review:step:abc", "review"), path: null })?.label, "Carry on", "no path followed");
});

test("a timetable done rings the bell; fading cards say where, and training goes there; nothing at all is a quiet day", () => {
  const fading = [
    { category: "Biology", topic: "Cells", count: 1 },
    { category: "Programming", topic: "JavaScript", count: 4 },
  ];
  const done = coachLines(campus({ timetable: [period(true)], fading }), "lee");
  assert.deepEqual(
    done.map((l) => l.key),
    ["timetable-done", "fading:5", "report"],
  );
  assert.equal(done[1]?.text, "5 of your player cards are fading, most in JavaScript. A training session in the stadium gets them back to full strength.");
  assert.deepEqual(done[1]?.act, { label: "Train them", to: "/stadium/training?subject=Programming&topic=JavaScript", place: "stadium" }, "the 3D campus walks you to the stadium");
  assert.equal(done[1]?.chip.label, "Train 4 of 5 fading cards", "a session trains the topic with the most: its 4");
  assert.deepEqual(done[0]?.act, { label: "Play a match", to: "/stadium" });
  // Counted before topics were kept (today's first load, before this release): the stadium, and no "most in".
  const before = coachLines(campus({ fading: [{ category: "Programming", topic: "", count: 2 }] }), "lee").find((l) => l.key === "fading:2");
  assert.equal(before?.text, "2 of your player cards are fading. A training session in the stadium gets them back to full strength.");
  assert.deepEqual(before?.act, { label: "Train them", to: "/stadium", place: "stadium" });
  // More than a session trains (10, from the topic with the most): the chip and the line say so.
  const many = coachLines(campus({ fading: [{ category: "Programming", topic: "JavaScript", count: 60 }, { category: "Programming", topic: "Python", count: 28 }] }), "lee").find((l) => l.key === "fading:88");
  assert.equal(many?.chip.label, "Train 10 of 88 fading cards");
  assert.equal(many?.text, "88 of your player cards are fading, most in JavaScript. A training session in the stadium brings back 10 at a time, the longest-forgotten first.");
  assert.deepEqual(
    coachLines(campus(), "lee").map((l) => l.key),
    ["quiet", "report"],
  );
});

test("the day's match: a match in your stadium topic, or its daily penalties", () => {
  const match = { kind: "match" as const, arena: "programming/javascript", subject: "Programming", topic: "JavaScript", why: { kind: "stadium" as const }, done: false, set: null };
  const [line] = coachLines(campus({ timetable: [period(true), { ...match, mode: "match" }] }), "lee");
  assert.equal(line?.text, "Next on your timetable: a match in the stadium, on JavaScript. Your player cards against a bot, about 5 minutes.");
  assert.deepEqual(line?.act, { label: "To the stadium", to: "/stadium?subject=Programming&topic=JavaScript" });
  const [penalties] = coachLines(campus({ timetable: [{ ...match, mode: "penalties" }] }), "lee");
  assert.equal(penalties?.text, "First up today: Daily penalties on JavaScript. Five kicks, about 2 minutes.");
  assert.deepEqual(penalties?.act, { label: "Take them", to: "/stadium/penalties?subject=Programming&topic=JavaScript" });
});

test("news is a first line you haven't been told today", () => {
  assert.equal(isNews(null, DAY, "period:0:x"), true);
  assert.equal(isNews(`${DAY}|period:0:x`, DAY, "period:0:x"), false);
  assert.equal(isNews("2026-11-26|period:0:x", DAY, "period:0:x"), true, "yesterday's isn't today's");
  assert.equal(isNews(null, DAY, undefined), false);
});

test("four coaches to choose from: each a different look, a new name and a top of their own, never the coach you have", () => {
  const current = coachFor("lee");
  let seed = 0.37;
  const random = () => ((seed = (seed * 9301 + 0.49297) % 1), seed);
  for (let i = 0; i < 20; i++) {
    const choices = coachChoices(current, random);
    assert.equal(choices.length, 4);
    assert.equal(new Set(choices.map((c) => c.look)).size, 4, "four looks");
    assert.equal(new Set(choices.map((c) => c.name)).size, 4, "four names");
    assert.equal(new Set(choices.map((c) => c.top)).size, 4, "four tops (on the 2D campus a coach is their initial on their top)");
    assert.ok(choices.every((c) => c.look !== current.variant && c.name !== current.name && c.top !== current.top && c.look !== 2), JSON.stringify(choices));
  }
});

test("the days the coach comes, in words", () => {
  assert.equal(daysSaid(null), "every day");
  assert.equal(daysSaid([0, 1, 2, 3, 4, 5, 6]), "every day");
  assert.equal(daysSaid([]), "never");
  assert.equal(daysSaid([5, 1, 2, 3, 4]), "weekdays");
  assert.equal(daysSaid([6, 0]), "weekends");
  assert.equal(daysSaid([3, 1]), "Mondays and Wednesdays");
  assert.equal(daysSaid([0, 1, 5]), "Mondays, Fridays and Sundays", "the week starts on Monday");
});

test("what the coach says to each change of plan", () => {
  assert.equal(planSaid({ days: [1, 3] }), "Mondays and Wednesdays it is. The other days I'm at my office: tap me any time.");
  assert.equal(planSaid({ days: [0, 1, 2, 3, 4, 5, 6] }), "Every day it is. See you tomorrow!");
  assert.equal(planSaid({ days: [] }), "I won't come over, then. Tap me at my office whenever you want me.");
  assert.equal(planSaid({ awayUntil: "2026-12-29" }), "Enjoy the break! I'll come over again on Tuesday, December 29. Your cards will fade a little; we'll win them back.");
  assert.equal(planSaid({ awayUntil: "2026-12-25" }, [1]), "Enjoy the break! I'll come over again on Monday, December 28. Your cards will fade a little; we'll win them back.", "Mondays only: the first Monday from the day it ends");
  assert.equal(planSaid({ awayUntil: "2026-12-25" }, []), "Enjoy the break! I'm at my office whenever you want me. Your cards will fade a little; we'll win them back.", "they don't walk over at all");
  assert.equal(planSaid({ awayUntil: null }), "Welcome back! I'll come over as before.");
  assert.equal(planSaid({ pick: { name: "Priya", look: 4, top: "#14B8A6" } }), "Hi, I'm Coach Priya! Good to meet you.");
});
