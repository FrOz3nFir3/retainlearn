// What a review asks: a round's flashcards you haven't seen (else all of them again), your pick, going over what you
// missed with only the points you missed, or a path's step; and a class carried on, with how the flashcards done
// before you left went. Each test is a rule written as an example.
import { test } from "node:test";
import assert from "node:assert/strict";
import type { ProgressView, StudySetContent } from "@retainlearn/core";
import type { RecallPoint } from "./recallPoints.ts";
import { classPath } from "./modes.ts";
import { byPoints, keptReview, planReview, pointsResult, reviewEnd } from "./reviewPlan.ts";

const when = { today: "2026-11-24", timeZone: "Asia/Kolkata" };
const point = (key: string): RecallPoint => ({ key, kind: "label", label: key, cue: true, html: `<p>${key}</p>`, section: null, items: 1, at: 0 });
// Every answer has three recall points, a, b and c, so a round closes at 6 flashcards (18 points, past 16).
const pointsOf = () => [point("a"), point("b"), point("c")];

const set: StudySetContent = {
  _id: "s",
  category: "Programming",
  topic: "JavaScript",
  subtopic: "Basics",
  description: "",
  listed: true,
  version: 1,
  author: null,
  updatedBy: null,
  createdAt: null,
  updatedAt: null,
  reviewers: 0,
  flashcards: Array.from({ length: 10 }, (_, i) => ({ _id: `f${i + 1}`, question: `<p>Flashcard ${i + 1}</p>`, answer: "<ul><li>a</li></ul>", recall: null })),
  questions: [],
};
const progress = (flashcards: ProgressView["flashcards"]): ProgressView => ({ setId: "s", flashcards, questions: {}, order: null, quiz: { started: 0, finished: 0 }, classInProgress: null, lastAt: null });
const ids = (plan: { flashcards: { _id: string }[] }) => plan.flashcards.map((c) => c._id);

test("a review is the next round's flashcards you haven't seen, and the whole round again once you've seen them all", () => {
  const first = planReview(set, null, "all", when, {}, pointsOf);
  assert.deepEqual([first.title, first.round, ids(first)], ["Round 1 of 2", 1, ["f1", "f2", "f3", "f4", "f5", "f6"]]);
  assert.ok(first.flashcards.every(byPoints), "three points each: reviewed point by point");
  // Questions linked to no flashcard make a round of their own at the end, with nothing in it to review.
  const unlinked = { ...set, questions: [{ _id: "q1", question: "<p>Q</p>", answer: "A", wrongAnswers: ["B"], flashcardId: null, difficulty: null, explanation: "" }] };
  assert.equal(planReview(unlinked, null, "all", when, {}, pointsOf).title, "Round 1 of 2");

  const someSeen = progress({ f1: { seenAt: "2026-11-23T06:00:00Z", missedOn: null }, f2: { seenAt: "2026-11-23T06:00:00Z", missedOn: null } });
  assert.deepEqual(ids(planReview(set, someSeen, "all", when, { round: 1 }, pointsOf)), ["f3", "f4", "f5", "f6"]);
  const allSeen = progress(Object.fromEntries(["f1", "f2", "f3", "f4", "f5", "f6"].map((id) => [id, { seenAt: "2026-11-23T06:00:00Z", missedOn: null }])));
  const again = planReview(set, allSeen, "all", when, { round: 1 }, pointsOf);
  assert.deepEqual([again.again, ids(again).length], [true, 6]);
});

test("going over what you missed asks only the points you missed last time, on up to four flashcards", () => {
  const missed = progress({
    f2: { seenAt: "2026-11-23T06:00:00Z", missedOn: "2026-11-23", points: [{ key: "a", knew: true, at: "2026-11-23T06:00:00Z" }, { key: "b", knew: false, at: "2026-11-23T06:00:00Z" }] },
    f5: { seenAt: "2026-11-23T06:00:00Z", missedOn: "2026-11-23" },
    f9: { seenAt: "2026-11-23T06:00:00Z", missedOn: null },
  });
  const plan = planReview(set, missed, "missed", when, {}, pointsOf);
  assert.deepEqual(ids(plan), ["f2", "f5"]);
  assert.deepEqual(plan.flashcards[0]?.points.map((p) => p.key), ["b"], "only the point missed");
  assert.equal(plan.flashcards[0]?.focused, "missed");
  assert.deepEqual(plan.flashcards[1]?.points.map((p) => p.key), ["a", "b", "c"], "no record of its points: all of them");
});

test("your pick reviews exactly the flashcards you chose, in your order", () => {
  const mine = { ...progress({}), order: ["f7", "f3"] };
  assert.deepEqual(ids(planReview(set, mine, "all", when, { picked: new Set(["f3", "f7"]) }, pointsOf)), ["f7", "f3"]);
});

test("a flashcard with fewer than two recall points is reviewed whole", () => {
  const plan = planReview(set, null, "all", when, {}, () => [point("only")]);
  assert.equal(byPoints(plan.flashcards[0]!), false);
});

test("a path's step: its flashcards you haven't seen, else all of them, four at most and about 20 points; what you missed kept to it", () => {
  const step = new Set(["f1", "f2", "f3", "f4", "f5", "f6", "f7"]);
  const seen = { seenAt: "2026-11-23T06:00:00Z", missedOn: null, points: [] };
  const plan = planReview(set, progress({ f1: seen, f2: seen }), "all", when, { step }, pointsOf);
  assert.deepEqual(
    [plan.title, ids(plan), plan.again, plan.picked],
    ["This step", ["f3", "f4", "f5", "f6"], false, false],
    "not your pick: nothing is offered after it",
  );
  const allSeen = progress(Object.fromEntries([...step].map((id) => [id, seen])));
  const again = planReview(set, allSeen, "all", when, { step }, pointsOf);
  assert.deepEqual([ids(again), again.again], [["f1", "f2", "f3", "f4"], true]);
  const sixPoints = () => ["a", "b", "c", "d", "e", "f"].map(point);
  assert.deepEqual(ids(planReview(set, null, "all", when, { step }, sixPoints)), ["f1", "f2", "f3"], "a fourth would pass 20 points");
  const missed = { seenAt: "2026-11-23T06:00:00Z", missedOn: "2026-11-23", points: [] };
  assert.deepEqual(ids(planReview(set, progress({ f1: missed, f9: missed }), "missed", when, { step }, pointsOf)), ["f1"]);
});

test("a class carried on keeps its flashcards as they were asked, how the ones done today went, and the points marked on the one it's on", () => {
  // f2 has one recall point, so it's reviewed whole.
  const mixed = (f: { _id: string }) => (f._id === "f2" ? [point("only")] : pointsOf());
  const today = "2026-11-24T06:00:00.000Z";
  const mine = progress({
    // Reviewed today point by point, asking a and b: c's mark is from an earlier day.
    f1: { seenAt: today, missedOn: "2026-11-24", points: [{ key: "a", knew: true, at: today }, { key: "b", knew: false, at: today }, { key: "c", knew: true, at: "2026-11-20T06:00:00Z" }] },
    f2: { seenAt: today, missedOn: "2026-11-24" },
    f3: { seenAt: "2026-11-23T06:00:00Z", missedOn: null }, // its batch never arrived: your progress doesn't say
  });
  const left = { ids: ["f2", "f1", "f3", "f5", "f4"], index: 3, marks: [{ key: "a", knew: true }, { key: "gone", knew: false }] };
  const kept = keptReview(set, mine, "all", when, left, mixed);
  assert.ok(kept);
  assert.deepEqual(ids(kept), left.ids, "in the order it was asked");
  assert.deepEqual(kept.flashcards[1]?.points.map((p) => p.key), ["a", "b"], "the points it asked");
  assert.deepEqual(
    kept.done.map((r) => r && [r.knew, r.known, r.weight, r.missed]),
    [[false, 0, 1, ["The whole flashcard"]], [false, 1, 2, ["b"]], null],
  );
  assert.deepEqual(kept.marks, { a: true }, "a mark for a point the flashcard no longer has is dropped");
  const allMarked = { ...left, marks: ["a", "b", "c"].map((key) => ({ key, knew: true })) };
  assert.deepEqual(keptReview(set, mine, "all", when, allMarked, mixed)?.marks, {}, "all of its points marked, yet not saved: its answer has changed, so it's asked afresh");
  assert.equal(keptReview(set, mine, "all", when, { ...left, ids: [...left.ids, "f99"] }, mixed), null, "a flashcard gone from the set: start afresh");
});

test("a flashcard reviewed point by point is known from 80% of them, and names the ones you missed with their part", () => {
  const card = { ...set.flashcards[0]!, focused: false as const, points: [point("a"), point("b"), point("c"), point("d"), { ...point("var"), section: "Hoisting - how it works" }] };
  const four = pointsResult(card, { a: true, b: true, c: true, d: true, var: false });
  assert.deepEqual([four.knew, four.known, four.weight, four.missed], [true, 4, 5, ["Hoisting › var"]]);
  assert.equal(pointsResult(card, { a: true, b: true, c: true }).knew, false);
});

test("a review's end offers what comes next: the round's quiz, a retry of what you missed, or your pick's questions", () => {
  // A question on each of the first round's six flashcards.
  const quizzed: StudySetContent = { ...set, questions: Array.from({ length: 6 }, (_, i) => ({ _id: `q${i + 1}`, question: "<p>Q</p>", answer: "A", wrongAnswers: ["B"], flashcardId: `f${i + 1}`, difficulty: null, explanation: "" })) };
  const seen = Object.fromEntries(["f1", "f2", "f3", "f4", "f5", "f6"].map((id) => [id, { seenAt: new Date("2026-11-24T08:00:00Z"), missedOn: null }]));
  const round1 = planReview(quizzed, null, "all", when, {}, pointsOf);
  const end = reviewEnd({ set: quizzed, progress: null, mine: seen, when, mode: "review", plan: round1, pointsOf });
  assert.deepEqual([end.round?.n, end.next?.to, end.next?.title], [1, `${classPath("s", "quiz")}?round=1`, "Next: quiz round 1"]);
  // Going over what you missed, with two quiz questions missed: a retry of them.
  const missed = { ...progress({}), questions: { q1: { missedOn: "2026-11-23" }, q2: { missedOn: "2026-11-23" } } } as ProgressView;
  const over = reviewEnd({ set: quizzed, progress: missed, mine: {}, when, mode: "reviewMissed", plan: { ...round1, round: null, picked: false }, pointsOf });
  assert.deepEqual([over.next?.to, over.next?.title], [classPath("s", "retryMissed"), "Next: retry 2 quiz questions you missed"]);
  // Your pick: the questions on the flashcards you picked.
  const pick = reviewEnd({ set: quizzed, progress: null, mine: {}, when, mode: "review", plan: { flashcards: round1.flashcards.slice(0, 2), round: null, picked: true }, pointsOf });
  assert.equal(pick.next?.to, `${classPath("s", "quiz")}?ids=q1,q2`);
  // A path's step: nothing next.
  assert.equal(reviewEnd({ set: quizzed, progress: null, mine: {}, when, mode: "review", plan: { flashcards: round1.flashcards, round: null, picked: false }, pointsOf }).next, null);
});

// A mark on a recall point: known at a step, on a day (noon in India).
const mark = (key: string, day: string, level = 1, knew = true) => ({ key, knew, at: `${day}T06:30:00Z`, level });
const marked = (...marks: ReturnType<typeof mark>[]) => ({ seenAt: "2026-11-01T06:30:00Z", missedOn: null, points: marks });

test("fading flashcards ask only their points that are due", () => {
  const plan = planReview(set, progress({ f1: marked(mark("a", "2026-11-10"), mark("b", "2026-11-23", 3), mark("c", "2026-11-23", 3)) }), "due", when, {}, pointsOf);
  assert.deepEqual([plan.title, ids(plan)], ["Fading flashcards", ["f1"]]);
  assert.deepEqual(plan.flashcards[0]?.points.map((p) => p.key), ["a"]);
  assert.equal(plan.flashcards[0]?.focused, "due");
});

test("a fading flashcard also asks its points that have never been marked", () => {
  const plan = planReview(set, progress({ f1: marked(mark("a", "2026-11-10"), mark("b", "2026-11-23", 3)) }), "due", when, {}, pointsOf);
  assert.deepEqual(plan.flashcards[0]?.points.map((p) => p.key), ["a", "c"]);
});

test("a flashcard whose due point was edited away asks all of its points once", () => {
  const plan = planReview(set, progress({ f1: marked(mark("old", "2026-11-10"), mark("a", "2026-11-23", 3), mark("b", "2026-11-23", 3), mark("c", "2026-11-23", 3)) }), "due", when, {}, pointsOf);
  assert.deepEqual(plan.flashcards[0]?.points.map((p) => p.key), ["a", "b", "c"]);
  assert.equal(plan.flashcards[0]?.focused, false);
});

test("a backlog comes a class at a time: four flashcards at most, and about 20 points", () => {
  const all = Object.fromEntries(set.flashcards.map((f) => [f._id, marked(mark("a", "2026-11-10"), mark("b", "2026-11-10"), mark("c", "2026-11-10"))]));
  assert.equal(planReview(set, progress(all), "due", when, {}, pointsOf).flashcards.length, 4);
  const fifteen = () => Array.from({ length: 15 }, (_, i) => point(`p${i}`));
  const long = Object.fromEntries(set.flashcards.map((f) => [f._id, marked(...fifteen().map((p) => mark(p.key, "2026-11-10")))]));
  assert.equal(planReview(set, progress(long), "due", when, {}, fifteen).flashcards.length, 1, "the first always; a second would pass 20 points");
});

test("the most overdue for its gap comes first", () => {
  const plan = planReview(set, progress({ f2: marked(mark("a", "2026-10-19", 4)), f5: marked(mark("a", "2026-11-21", 0, false)) }), "due", when, {}, pointsOf);
  assert.deepEqual(ids(plan), ["f5", "f2"]);
});

test("nothing fading, or nothing studied, asks nothing", () => {
  assert.deepEqual(planReview(set, null, "due", when, {}, pointsOf).flashcards, []);
  assert.deepEqual(planReview(set, progress({ f1: marked(mark("a", "2026-11-23", 3)) }), "due", when, {}, pointsOf).flashcards, []);
});

test("a flashcard seen whole long ago, with no marks, comes back whole", () => {
  const plan = planReview(set, progress({ f3: { seenAt: "2026-11-01T06:30:00Z", missedOn: null } }), "due", when, {}, () => [point("only")]);
  assert.deepEqual(ids(plan), ["f3"]);
  assert.equal(byPoints(plan.flashcards[0]!), false);
});

test("after fading flashcards, the end offers the mixed quiz when player cards are fading too", () => {
  const quizzed = { ...set, questions: [{ _id: "q1", question: "<p>Q</p>", answer: "A", wrongAnswers: ["B"], flashcardId: "f1", difficulty: null, explanation: "" }] };
  const withCard = { ...progress({}), questions: { q1: { level: 1, refreshedAt: "2026-11-10T06:30:00Z", right: 1, wrong: 0, missedOn: null } } };
  const end = reviewEnd({ set: quizzed, progress: withCard, mine: {}, when, mode: "review", plan: { flashcards: [], round: null, picked: false }, pointsOf, due: true });
  assert.deepEqual(end.next, { to: `${classPath("s", "quiz")}?mix=1`, title: "Next: the mixed quiz", body: "Your fading player cards, asked first." });
  const none = reviewEnd({ set: quizzed, progress: progress({}), mine: {}, when, mode: "review", plan: { flashcards: [], round: null, picked: false }, pointsOf, due: true });
  assert.equal(none.next, null);
});
