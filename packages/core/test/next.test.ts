// What to do next in a study set: one next step, in the order next.ts gives. Each test is a rule written as an example.
import { test } from "node:test";
import assert from "node:assert/strict";
import { roundState, setRounds, studyPlan } from "@retainlearn/core";
import type { ClassInProgress, StudyView } from "@retainlearn/core";
import { IST, cardsFirst, makeSet, noon, reviewedFirst } from "./helpers.ts";

const when = { today: "2026-11-24", timeZone: IST };
const whole = () => 4;
// 8 flashcards with a question each: two rounds of 4.
const set = makeSet("s", "Programming", 8, 8);
const rounds = setRounds(set, null, whole);
type P = Parameters<typeof studyPlan>[0]["progress"];
const plan = (progress: P, view: StudyView = "both") => studyPlan({ rounds, states: rounds.map((r) => roundState(r, progress, when)), progress, when, view, loadOf: whole });
const left = (over: Partial<ClassInProgress>): ClassInProgress => ({ key: "review:2:abc", mode: "review", day: when.today, seq: 1, ids: ["s-f5", "s-f6", "s-f7", "s-f8"], index: 1, ...over });

test("a new set: round 1, its review first, then its quiz", () => {
  const p = plan(null);
  assert.equal(p.next?.label, "Round 1");
  assert.deepEqual(p.next?.steps, [
    { text: "Review · 4 flashcards", state: "now" },
    { text: "Quiz · 4 questions", state: "later" },
  ]);
  assert.deepEqual(p.next?.action, { mode: "review", round: 1 });
  assert.equal(p.current, 1);
  assert.equal(p.currentTag, "Up next");
});

test("a class left halfway today comes first, in its round", () => {
  const p = plan({ flashcards: reviewedFirst(set, 4), classInProgress: left({}) });
  assert.equal(p.next?.label, "Continue review round 2");
  assert.equal(p.next?.note, "Flashcard 2 of 4");
  assert.deepEqual(p.next?.action, { mode: "review", round: 2 });
  assert.equal(p.current, 2);
});

test("not one only opened, left another day, or of picked items", () => {
  assert.notEqual(plan({ classInProgress: left({ index: 0 }) }).next?.kind, "continue");
  assert.notEqual(plan({ classInProgress: left({ day: "2026-11-23" }) }).next?.kind, "continue");
  assert.notEqual(plan({ classInProgress: left({ key: "reviewMissed:pick:abc", mode: "reviewMissed" }) }).next?.kind, "continue");
});

test("what you missed before today comes before the rounds; today's misses wait", () => {
  const before = plan({ flashcards: { ...reviewedFirst(set, 4), "s-f2": { seenAt: noon("2026-11-20"), missedOn: "2026-11-20" } } });
  assert.equal(before.next?.label, "Go over what you missed");
  assert.equal(before.next?.note, "1 flashcard from before today");
  assert.deepEqual(before.next?.action, { mode: "reviewMissed", ids: ["s-f2"] });
  assert.equal(before.currentTag, "Next round");

  const today = plan({ flashcards: { ...reviewedFirst(set, 4), "s-f2": { seenAt: noon("2026-11-24"), missedOn: "2026-11-24" } } });
  assert.equal(today.next?.kind, "round");
  assert.equal(today.others[0]?.label, "Go over what you missed");
});

test("in Review only or Quiz only, the next round of that", () => {
  const review = plan(null, "review");
  assert.equal(review.next?.label, "Review round 1");
  assert.equal(review.next?.note, "4 flashcards, about 16 recall points");
  const quiz = plan(null, "quiz");
  assert.equal(quiz.next?.label, "Quiz round 1");
  assert.equal(quiz.next?.note, "4 quiz questions");
});

test("every round done: today's misses, then a mixed quiz, then round 1 again", () => {
  const all = { flashcards: reviewedFirst(set, 8) };
  const missedToday = plan({ ...all, questions: { ...cardsFirst(set, 8, 1, "2026-11-20"), "s-q3": { level: 0, right: 0, wrong: 1, missedOn: "2026-11-24" } } });
  assert.equal(missedToday.next?.label, "Retry what you missed");
  assert.equal(missedToday.next?.note, "Every round is done. Missed: 1 quiz question");

  const mixed = plan({ ...all, questions: cardsFirst(set, 8, 1, "2026-11-20") });
  assert.equal(mixed.next?.label, "Mixed quiz");
  assert.deepEqual(mixed.next?.action, { mode: "quiz", mix: true });
  assert.equal(mixed.current, null);

  // Everything remembered today: nothing to mix until tomorrow.
  const again = plan({ ...all, questions: cardsFirst(set, 8, 1, "2026-11-24") });
  assert.equal(again.next?.label, "Review again");
  assert.deepEqual(again.next?.action, { mode: "review", round: 1 });
});

test("a match ready in the stadium: Up next once every round is done and nothing comes before it, else among the others", () => {
  const withStadium = (progress: P, stadium: { set: boolean; topic: string } | null, view: StudyView = "both") =>
    studyPlan({ rounds, states: rounds.map((r) => roundState(r, progress, when)), progress, when, view, loadOf: whole, stadium });
  const all = { flashcards: reviewedFirst(set, 8) };
  // Every round done, everything remembered today: no misses, nothing to mix yet.
  const done = withStadium({ ...all, questions: cardsFirst(set, 8, 1, "2026-11-24") }, { set: false, topic: "JavaScript" });
  assert.equal(done.next?.label, "Play in the stadium");
  assert.equal(done.next?.note, "Every round is done. Matches on all of JavaScript");
  assert.deepEqual(done.next?.action, { stadium: { set: false } });

  // A mixed quiz comes first; the stadium waits among the others, on this set when it's enough for a match alone.
  const mixed = withStadium({ ...all, questions: cardsFirst(set, 8, 1, "2026-11-20") }, { set: true, topic: "JavaScript" });
  assert.equal(mixed.next?.kind, "mixed");
  assert.deepEqual(
    mixed.others.map((o) => [o.label, o.note]),
    [["Play in the stadium", "Matches on this study set"]],
  );

  // Not without a player card from here, nor in Review only.
  assert.ok(![withStadium(all, { set: false, topic: "JavaScript" }).next, ...withStadium(all, { set: false, topic: "JavaScript" }).others].some((s) => s?.kind === "stadium"));
  const reviewOnly = withStadium({ ...all, questions: cardsFirst(set, 8, 1, "2026-11-24") }, { set: false, topic: "JavaScript" }, "review");
  assert.ok(![reviewOnly.next, ...reviewOnly.others].some((s) => s?.kind === "stadium"));
});

test("a mixed quiz needs three questions that can be mixed, not just three player cards", () => {
  // Three held, but two remembered today: one to mix.
  const progress = { flashcards: reviewedFirst(set, 8), questions: { ...cardsFirst(set, 8, 1, "2026-11-24"), ...cardsFirst(set, 1, 1, "2026-11-20") } };
  assert.ok(!plan(progress).others.some((o) => o.kind === "mixed"));
});

test("a set of questions only shows quizzes, whatever the view", () => {
  const quizOnly = makeSet("q", "Programming", 0, 5);
  const qRounds = setRounds(quizOnly, null, whole);
  const p = studyPlan({ rounds: qRounds, states: qRounds.map((r) => roundState(r, null, when)), progress: null, when, view: "both", loadOf: whole });
  assert.equal(p.view, "quiz");
  assert.equal(p.next?.label, "Quiz round 1");
});

// The first n flashcards known once, 10 days ago: each is due back (3 days at the first step).
const fadingFirst = (n: number) =>
  Object.fromEntries(set.flashcards.slice(0, n).map((f) => [f._id, { seenAt: noon("2026-11-14"), missedOn: null, points: [{ key: "s›a", knew: true, at: noon("2026-11-14"), level: 1 }] }]));

test("fading flashcards come after what you missed and before the next round, a class's worth at a time", () => {
  const p = plan({ flashcards: fadingFirst(2) });
  assert.equal(p.next?.kind, "fading");
  assert.equal(p.next?.label, "Keep 2 flashcards fresh");
  assert.equal(p.next?.note, "Before they fade");
  assert.deepEqual(p.next?.action, { mode: "review", due: true });
  assert.equal(p.currentTag, "Next round");
  assert.equal(plan({ flashcards: fadingFirst(8) }).next?.label, "Keep 4 flashcards fresh", "what one class takes, not the pile");

  const missedToo = plan({ flashcards: { ...fadingFirst(2), "s-f5": { seenAt: noon("2026-11-20"), missedOn: "2026-11-20" } } });
  assert.equal(missedToo.next?.kind, "missed");
  assert.equal(missedToo.others[0]?.kind, "fading");
  assert.notEqual(plan({ flashcards: fadingFirst(2) }, "quiz").next?.kind, "fading", "Quiz only: no reviews");
});
