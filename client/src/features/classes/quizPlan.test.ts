// What a quiz asks: the next round by default, a chosen round, a mixed quiz, your pick, or a retry of what you missed;
// and each question's options. Each test is a rule written as an example.
import { test } from "node:test";
import assert from "node:assert/strict";
import { answerQuestion } from "@retainlearn/core";
import type { ProgressView, StudySetContent } from "@retainlearn/core";
import { MAX_OPTIONS, answerOptions, planQuiz, quizEnd } from "./quizPlan.ts";

const when = { today: "2026-11-24", timeZone: "Asia/Kolkata" };
const fixed = () => 0;
const whole = () => 4;

// 8 flashcards with a question each: two rounds of 4.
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
  flashcards: Array.from({ length: 8 }, (_, i) => ({ _id: `f${i + 1}`, question: `<p>Flashcard ${i + 1}</p>`, answer: "<p>A</p>", recall: null })),
  questions: Array.from({ length: 8 }, (_, i) => ({ _id: `q${i + 1}`, question: `<p>Q ${i + 1}</p>`, answer: "Yes", wrongAnswers: ["No", "Maybe", "Never", "Always"], flashcardId: `f${i + 1}`, difficulty: null, explanation: "" })),
};
const progress = (questions: ProgressView["questions"]): ProgressView => ({ setId: "s", flashcards: {}, questions, order: null, quiz: { started: 0, finished: 0 }, classInProgress: null, lastAt: null });
const ids = (qs: { _id: string }[]) => qs.map((q) => q._id).sort();

test("a quiz is the next round with questions not answered yet, or the round asked for", () => {
  const first = planQuiz(set, null, false, when, {}, whole, fixed);
  assert.deepEqual([first.title, first.round, ids(first.questions)], ["Round 1 of 2", 1, ["q1", "q2", "q3", "q4"]]);

  const roundOneDone = progress(Object.fromEntries(["q1", "q2", "q3", "q4"].map((id) => [id, { level: 1, refreshedAt: "2026-11-24T06:00:00Z", missedOn: null }])));
  assert.equal(planQuiz(set, roundOneDone, false, when, {}, whole, fixed).round, 2);
  assert.equal(planQuiz(set, null, false, when, { round: 2 }, whole, fixed).round, 2);
});

test("a quiz opened from outside the classroom always has something to ask: with three stars everywhere, your fading cards first (a mixed quiz), else round 1 again", () => {
  const held = (refreshedAt: string) => progress(Object.fromEntries(set.questions.map((q) => [q._id, { level: 1, refreshedAt, missedOn: null }])));
  const fading = planQuiz(set, held("2026-10-01T06:00:00Z"), false, when, {}, whole, fixed);
  assert.deepEqual([fading.title, fading.mix], ["Mixed quiz", true], "kept as a mixed quiz, so it's carried on as one");
  assert.ok(fading.questions.length > 0, "the fading cards are asked");

  const freshToday = planQuiz(set, held("2026-11-24T06:00:00Z"), false, when, {}, whole, fixed);
  assert.deepEqual([freshToday.title, freshToday.round, ids(freshToday.questions)], ["Round 1 of 2", 1, ["q1", "q2", "q3", "q4"]]);

  assert.equal(planQuiz(set, null, false, when, { round: 9 }, whole, fixed).round, 1, "an old address's round the set no longer has: the next round");
  const empty = planQuiz({ ...set, questions: [] }, null, false, when, {}, whole, fixed);
  assert.deepEqual([empty.title, empty.questions.length], [null, 0], "only a set without questions has no quiz");
});

test("a retry asks only what you missed, or the missed questions you picked", () => {
  const missed = progress({ q2: { level: 0, missedOn: "2026-11-23" }, q7: { level: 1, missedOn: "2026-11-24" }, q3: { level: 1, missedOn: null } });
  assert.deepEqual(ids(planQuiz(set, missed, true, when, {}, whole, fixed).questions), ["q2", "q7"]);
  assert.deepEqual(ids(planQuiz(set, missed, true, when, { picked: new Set(["q7", "q3"]) }, whole, fixed).questions), ["q7"]);
});

test("your pick asks exactly the questions you chose", () => {
  assert.deepEqual(ids(planQuiz(set, null, false, when, { picked: new Set(["q5", "q1"]) }, whole, fixed).questions), ["q1", "q5"]);
});

test("a question's options are its answer and at most three wrong ones, so the answer is always there", () => {
  for (const random of [() => 0, () => 0.99, Math.random]) {
    const options = answerOptions(set.questions[0]!, random);
    assert.equal(options.length, MAX_OPTIONS);
    assert.equal(options.filter((o) => o.correct).length, 1);
    assert.equal(options.find((o) => o.correct)?.html, "Yes");
  }
});

test("a path's step: a round's worth of its questions, the ones you don't hold first, not the ones you missed; a test out of it; a retry kept to it", () => {
  const step = { flashcards: new Set(set.flashcards.map((f) => f._id)), questions: new Set(["q1", "q2", "q3", "q4", "q5", "q6", "q7"]), testOut: false };
  const at = (day: string) => ({ level: 1, refreshedAt: `${day}T06:00:00Z`, missedOn: null });
  const held = progress({ q1: at("2026-11-20"), q2: at("2026-11-10"), q3: at("2026-11-15") });
  const quiz = planQuiz(set, held, false, when, { step }, whole, fixed);
  assert.deepEqual([quiz.title, quiz.round, ids(quiz.questions)], ["Quiz", null, ["q2", "q4", "q5", "q6", "q7"]]);
  // q4 missed and not held waits for a retry; q3 missed but held is still asked.
  const someMissed = progress({ ...held.questions, q3: { ...at("2026-11-15"), missedOn: "2026-11-23" }, q4: { level: 0, refreshedAt: null, missedOn: "2026-11-23" } });
  assert.deepEqual(ids(planQuiz(set, someMissed, false, when, { step }, whole, fixed).questions), ["q2", "q3", "q5", "q6", "q7"]);
  // Two rounds of 4 flashcards: all 7 of its questions, as it has fewer than 10.
  const test = planQuiz(set, null, false, when, { step: { ...step, testOut: true } }, whole, fixed);
  assert.deepEqual([test.title, ids(test.questions)], ["Skip test", ["q1", "q2", "q3", "q4", "q5", "q6", "q7"]]);
  const missed = progress({ q1: { level: 0, refreshedAt: null, missedOn: "2026-11-23" }, q8: { level: 0, refreshedAt: null, missedOn: "2026-11-23" } });
  assert.deepEqual(ids(planQuiz(set, missed, true, when, { step }, whole, fixed).questions), ["q1"]);
});

test("a round's end: the round as it stands, its quiz's next round, the cards won, the flashcards behind the misses", () => {
  const at = { at: new Date("2026-11-24T10:00:00Z"), timeZone: when.timeZone };
  const mine = { q1: answerQuestion(undefined, true, at), q2: answerQuestion(undefined, true, at), q3: answerQuestion(undefined, false, at), q4: answerQuestion(undefined, true, at) };
  const reward = (kind: "new" | "none" | "kept") => ({ kind, from: 0, to: 0 });
  const answers = [
    { id: "q1", correct: true, reward: reward("new") },
    { id: "q2", correct: true, reward: reward("new") },
    { id: "q3", correct: false, reward: reward("none") },
    { id: "q4", correct: true, reward: reward("kept") },
  ];
  const end = quizEnd({ set, progress: null, mine, when, round: 1, quizOnly: true, answers });
  assert.equal(end.rounds.length, 2);
  assert.deepEqual([end.here?.right, end.here?.total], [3, 4]);
  assert.deepEqual(end.onward && [end.onward.round.n, end.onward.mode], [2, "quiz"]);
  assert.deepEqual([end.won.length, end.fresh, end.missedNow], [2, 2, 1]);
  assert.deepEqual(end.behind, ["f3"]);
  assert.ok(end.mastery.after > end.mastery.before);
});

test("a quiz that isn't a round (a retry, your pick) has no round's panel and no next round", () => {
  const end = quizEnd({ set, progress: null, mine: {}, when, round: null, quizOnly: true, answers: [] });
  assert.equal(end.here, undefined);
  assert.equal(end.onward, null);
  assert.deepEqual(end.behind, []);
});
