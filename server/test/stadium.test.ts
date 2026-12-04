// The stadium (Phase 4, TRACKER step 5, the 14 decisions of 2026-11-29): its page for everyone, your player cards,
// training, the daily penalties (one try, the same five for everyone, the table), and matches dealt here and checked
// by replaying them (trophies, the ladder, leaving, relaxed, the final exam's refusals).
import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";
import { advance, affordable, answerCard, botMove, botReply, meetBots, passTurn, playCard, startMatch, timeParts } from "@retainlearn/core";
import type {
  AnswerPick,
  Campus,
  MatchAction,
  MatchResult,
  MatchStart,
  MatchState,
  NewPath,
  PenaltiesResult,
  PenaltiesTry,
  PenaltiesView,
  PlayerCardsPage,
  ReportCard,
  SavedTraining,
  StadiumHub,
  TrainingView,
} from "@retainlearn/core";
import { startApi } from "./helpers.js";
import { ids } from "./fixtures.js";
import Cards from "../src/models/cards/cards.mongo.js";
import Progress from "#models/progress/progress.mongo.ts";
import Match from "#models/matches/matches.mongo.ts";

const { ObjectId } = mongoose.Types;
const tz = `tz=${encodeURIComponent("Asia/Kolkata")}`;
const js = "subject=Programming&topic=JavaScript";

// A second JavaScript set: 24 questions, each linked to a flashcard, two wrong answers each. With the fixtures' one,
// the topic holds 25 questions, enough for matches (20).
const deep = new ObjectId();
const flashcards = Array.from({ length: 24 }, () => new ObjectId());
const questions = Array.from({ length: 24 }, () => new ObjectId());
const DAY = 24 * 60 * 60 * 1000;

let t: Awaited<ReturnType<typeof startApi>>;
let ada: Record<string, string>;
let lee: Record<string, string>;
before(async () => {
  t = await startApi();
  await Cards.collection.insertOne({
    _id: deep,
    "main-topic": "javascript ", // spelled another way: the same topic
    "sub-topic": "Deep dive",
    category: "Programming",
    author: ids.author,
    reviewers: [ids.author],
    review: flashcards.map((f, i) => ({ _id: f, question: `<p>Explain closures, part ${i}</p>`, answer: "<p>A</p>" })),
    quizzes: questions.map((q, i) => ({ _id: q, quizQuestion: `<p>Question ${i}?</p>`, quizAnswer: "Yes", options: [{ value: "No" }, { value: "Maybe" }], flashcardId: flashcards[i] })),
  });
  // Lee holds the first 10 as player cards at level 2: 7 remembered yesterday, 3 long ago (fading).
  const now = Date.now();
  await Progress.collection.insertOne({
    userId: ids.learner,
    setId: deep,
    setInfo: { category: "Programming", topic: "JavaScript", subtopic: "Deep dive", flashcards: 24, questions: 24 },
    flashcards: {},
    questions: Object.fromEntries(questions.slice(0, 10).map((q, i) => [String(q), { level: 2, refreshedAt: new Date(now - (i < 7 ? 1 : 30) * DAY), right: 1, wrong: 0, missedOn: null }])),
    lastAt: new Date(now - DAY),
    updatedAt: new Date(now - DAY),
  });
  ada = await t.signIn("ada_author");
  lee = await t.signIn("lee_learner");
});
after(async () => {
  await t?.stop();
});

const send = (method: string, path: string, who: Record<string, string> | null, body?: unknown) =>
  t.api(path, { method, headers: who ?? { "Content-Type": "application/json" }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
const read = async <T>(res: Response, status = 200): Promise<T> => {
  assert.equal(res.status, status, `${res.status}: ${await res.clone().text()}`);
  return (await res.json()) as T;
};
const leeCards = new Set(questions.slice(0, 10).map(String));

// ---------- The stadium's page and your cards ----------

test("the stadium's page, for a visitor: its topics (one spelling of a topic, however its sets write it) and their questions", async () => {
  const hub = await read<StadiumHub>(await t.api(`/api/stadium?${tz}`));
  const javascript = hub.arenas.find((a) => a.key === "programming/javascript");
  assert.ok(javascript);
  assert.deepEqual([javascript.topic, javascript.questions, javascript.listed, javascript.cards, javascript.trophies], ["JavaScript", 25, 25, 0, 0]);
  assert.equal(hub.chosen, "programming/javascript");
  assert.deepEqual(javascript.sets.map((s) => [s.title, s.questions]), [["Fundamentals", 1], ["Deep dive", 24]]);
  assert.deepEqual(javascript.paths, []);
  assert.equal(hub.last, null);
});

test("signed in, your cards, fading cards and answered questions in each topic; your cards a page at a time", async () => {
  const hub = await read<StadiumHub>(await send("GET", `/api/stadium?${tz}`, lee));
  const javascript = hub.arenas.find((a) => a.key === "programming/javascript");
  assert.deepEqual([javascript?.cards, javascript?.fading, javascript?.answered], [10, 3, 10]);
  assert.equal(hub.arenas[0]?.key, "programming/javascript", "a topic ready for matches comes first");

  assert.equal((await t.api(`/api/stadium/cards?${tz}&${js}`)).status, 401);
  const page = await read<PlayerCardsPage>(await send("GET", `/api/stadium/cards?${tz}&${js}`, lee));
  assert.equal(page.total, 10);
  assert.equal(page.counts.fading, 3);
  assert.deepEqual(page.cards.slice(0, 3).map((c) => c.fading), [true, true, true], "the fading first");
  const card = page.cards.find((c) => !c.fading);
  assert.ok(card);
  assert.deepEqual([card.level, card.cost, card.role, card.topic], [2, 1, "Winger", "Closures, part " + card.question.match(/\d+/)?.[0]]);
  assert.equal((await read<PlayerCardsPage>(await send("GET", `/api/stadium/cards?${tz}&${js}&show=fading`, lee))).total, 3);
  const found = await read<PlayerCardsPage>(await send("GET", `/api/stadium/cards?${tz}&${js}&search=${encodeURIComponent("question 7")}`, lee));
  assert.deepEqual(found.cards.map((c) => c.question), ["<p>Question 7?</p>"]);
  assert.equal((await send("GET", `/api/stadium/cards?${tz}&${js}&set=${String(deep)}`, lee)).status, 200);
  assert.equal((await send("GET", `/api/stadium/cards?${tz}&${js}&set=${String(ids.bio)}`, lee)).status, 404, "a set from another topic");
  assert.equal((await send("GET", `/api/stadium/cards?${tz}&subject=Programming&topic=Python`, lee)).status, 404);
});

test("what you chose to play on is remembered", async () => {
  await read(await send("PUT", `/api/stadium/choice?${tz}`, lee, { subject: "Programming", topic: "JavaScript", set: String(deep) }));
  const hub = await read<StadiumHub>(await send("GET", `/api/stadium?${tz}`, lee));
  assert.deepEqual(hub.last, { subject: "Programming", topic: "JavaScript", set: String(deep), path: null });
  assert.equal((await send("PUT", `/api/stadium/choice?${tz}`, lee, { subject: "Programming", topic: "JavaScript", set: String(deep), path: String(deep) })).status, 400);
});

// ---------- Training ----------

test("training: your fading cards, answered back to full strength once (a batch sent twice counts once)", async () => {
  const session = await read<TrainingView>(await send("GET", `/api/stadium/training?${tz}&${js}`, lee));
  assert.equal(session.fading, 3);
  assert.deepEqual(session.scope, { subject: "Programming", topic: "JavaScript", set: null, path: null }, "what it's on, by name");
  assert.deepEqual(new Set(session.cards.map((c) => c._id)), new Set(questions.slice(7, 10).map(String)));
  const answers = session.cards.map((c) => ({ setId: c.setId, questionId: c._id, correct: true, ms: 3000 }));
  const saved = await read<SavedTraining>(await send("POST", `/api/stadium/training?${tz}`, lee, { session: "train-1", seq: 1, answers }));
  assert.equal(saved.saved, true);
  assert.equal(saved.xp, 36);
  for (const c of session.cards) assert.equal(saved.questions[c._id]?.level, 3, "restored and up a level");
  const twice = await read<SavedTraining>(await send("POST", `/api/stadium/training?${tz}`, lee, { session: "train-1", seq: 1, answers }));
  assert.equal(twice.saved, false);
  const after = await read<TrainingView>(await send("GET", `/api/stadium/training?${tz}&${js}`, lee));
  assert.equal(after.fading, 0);
  const notACard = { setId: String(deep), questionId: String(questions[20]), correct: true, ms: 1000 };
  assert.equal((await send("POST", `/api/stadium/training?${tz}`, lee, { session: "train-2", seq: 1, answers: [notACard] })).status, 400);
});

// ---------- The daily penalties ----------

test("the daily penalties: the same five for everyone today, one try, scored here, and today's table", async () => {
  const visitor = await read<PenaltiesView>(await t.api(`/api/stadium/penalties?${tz}&${js}`));
  assert.equal(visitor.questions.length, 5);
  for (const q of visitor.questions) assert.equal(q.options.filter((o) => o.pick === "answer").length, 1);
  assert.deepEqual([visitor.you, visitor.table], [null, null]);
  const mine = await read<PenaltiesView>(await send("GET", `/api/stadium/penalties?${tz}&${js}`, lee));
  assert.deepEqual(mine.questions, visitor.questions, "the same for everyone, answers in the same order");
  assert.equal((await t.api(`/api/stadium/penalties?${tz}&subject=Biology&topic=Cells`)).status, 409, "a topic with too few questions");

  const begun = await read<PenaltiesTry>(await send("POST", `/api/stadium/penalties?${tz}`, lee, { subject: "Programming", topic: "JavaScript" }), 201);
  assert.equal((await send("POST", `/api/stadium/penalties?${tz}`, lee, { subject: "Programming", topic: "JavaScript" })).status, 409, "one try a day");
  const wrong = (i: number) => mine.questions[i]?.options.find((o) => o.pick !== "answer")?.pick ?? null;
  const shots = mine.questions.map((_, i) => ({ picked: i < 3 ? "answer" : wrong(i), ms: 1 }));
  const done = await read<PenaltiesResult>(await send("POST", `/api/stadium/penalties/${begun._id}/finish?${tz}`, lee, { shots }));
  assert.deepEqual(done.goals, [true, true, true, false, false]);
  assert.equal(done.score, 300);
  assert.ok(done.xp >= 20);
  assert.deepEqual(done.table.rows.map((r) => [r.rank, r.username, r.score, r.you]), [[1, "lee_learner", 300, true]]);
  assert.deepEqual(done.table.you, { rank: 1, score: 300 });
  assert.equal((await send("POST", `/api/stadium/penalties/${begun._id}/finish?${tz}`, lee, { shots })).status, 409, "once only");
  const after = await read<PenaltiesView>(await send("GET", `/api/stadium/penalties?${tz}&${js}`, lee));
  assert.deepEqual([after.you?.status, after.you?.score, after.table?.players], ["done", 300, 1]);
  const hub = await read<StadiumHub>(await send("GET", `/api/stadium?${tz}`, lee));
  assert.deepEqual(hub.arenas.find((a) => a.key === "programming/javascript")?.penalties, { score: 300, goals: done.goals });
});

test("a penalty after its clock ran out misses, and shots can't take longer than the try has lasted", async () => {
  const begun = await read<PenaltiesTry>(await send("POST", `/api/stadium/penalties?${tz}`, ada, { subject: "Programming", topic: "JavaScript" }), 201);
  const tooLong = [{ picked: "answer", ms: 60 * 60 * 1000 }];
  assert.equal((await send("POST", `/api/stadium/penalties/${begun._id}/finish?${tz}`, ada, { shots: tooLong })).status, 400);
  const left = await read<PenaltiesResult>(await send("POST", `/api/stadium/penalties/${begun._id}/finish?${tz}`, ada, { shots: [{ picked: "answer", ms: 1 }] }));
  assert.deepEqual(left.goals, [true, false, false, false, false], "left after one: the rest are misses");
  assert.equal(left.xp, 0, "XP for taking all five");
  assert.equal(left.table.rows[0]?.username, "lee_learner");
  assert.equal(left.table.you?.rank, 2);
});

// The browser shows a question's clock and a card's cost from the question it's sent, and the server replays a match
// from the stored one: both must read the same level (core's timeParts), so the editors' level comes with each question.
test("a question's level and explanation, as its editors set them, come with it, and its clock follows that level", async () => {
  const deepOnes = <Q extends { setId: string }>(questions: Q[]) => questions.filter((q) => q.setId === String(deep));
  const auto = deepOnes((await read<PenaltiesView>(await t.api(`/api/stadium/penalties?${tz}&${js}`))).questions);
  assert.ok(auto.length > 0, "today's five include the second set's questions");
  for (const q of auto) assert.deepEqual([q.difficulty, q.explanation], [null, ""]);

  await Cards.collection.updateOne({ _id: deep }, { $set: { "quizzes.$[].difficulty": "hard", "quizzes.$[].explanation": "<p>Because it is.</p>" } });
  try {
    const hard = deepOnes((await read<PenaltiesView>(await t.api(`/api/stadium/penalties?${tz}&${js}`))).questions);
    for (const q of hard) {
      assert.deepEqual([q.difficulty, q.explanation], ["hard", "<p>Because it is.</p>"]);
      const content = { question: q.question, answer: "Yes", wrongAnswers: ["No", "Maybe"], difficulty: q.difficulty };
      assert.equal(q.seconds, timeParts(content).seconds, "the clock the browser works out is the server's");
      assert.ok(q.seconds > (auto.find((a) => a._id === q._id)?.seconds ?? Infinity), "a hard question gets longer than its estimate");
    }
    const cards = await read<PlayerCardsPage>(await send("GET", `/api/stadium/cards?${tz}&${js}`, lee));
    assert.ok(cards.cards.every((c) => c.difficulty === "hard" && c.explanation === "<p>Because it is.</p>"), "and on your player cards");
  } finally {
    await Cards.collection.updateOne({ _id: deep }, { $set: { "quizzes.$[].difficulty": null, "quizzes.$[].explanation": "" } });
  }
});

// ---------- Matches ----------

// A match as the browser plays it, from what the server dealt: you send your first affordable card (or pass) and
// answer the bot's cards as `answer` says; the bot moves and answers from the match's seed.
function playThrough(m: MatchStart, answer: (i: number) => AnswerPick, stopAfter = Infinity) {
  const setup = { bot: m.bot, seed: m.seed, misses: new Set(m.misses) };
  let s: MatchState = startMatch(m.mine, m.theirs, m.first);
  const actions: MatchAction[] = [];
  let answered = 0;
  while (s.phase !== "over" && actions.length < stopAfter) {
    if (s.active === "me") {
      const card = affordable(s.me)[0];
      if (card) {
        actions.push({ kind: "play", card: card.id });
        s = playCard(s, card.id) as MatchState;
        s = answerCard(s, botReply(s, setup.bot, setup.seed).picked) as MatchState;
      } else {
        actions.push({ kind: "pass" });
        s = passTurn(s) as MatchState;
      }
    } else {
      const theirs = botMove(s, setup.bot, setup.seed, setup.misses);
      if (!theirs) s = passTurn(s) as MatchState;
      else {
        s = playCard(s, theirs.id) as MatchState;
        const picked = answer(answered++);
        actions.push({ kind: "answer", picked, ms: 1 });
        s = answerCard(s, picked) as MatchState;
      }
    }
    s = advance(s) as MatchState;
  }
  return { state: s, actions };
}
const newMatch = (body: object, who = lee) => send("POST", `/api/stadium/matches?${tz}`, who, { scope: { subject: "Programming", topic: "JavaScript" }, level: "rookie", seed: "abc123", ...body });
const kickOff = async (m: MatchStart, relaxed = false) => read<{ relaxed: boolean }>(await send("POST", `/api/stadium/matches/${m._id}/kickoff?${tz}`, lee, { relaxed }));
// Dealt and kicked off, timed unless relaxed.
const played = async (body: object = {}, relaxed = false) => {
  const m = await read<MatchStart>(await newMatch(body), 201);
  await kickOff(m, relaxed);
  return m;
};
// The browser waits out the bot's thinking; here a match is played at once, so it's dated as if it had been played.
const finish = async (m: MatchStart, body: object, { instant = false } = {}) => {
  if (!instant) await Match.updateOne({ _id: new ObjectId(m._id) }, { $set: { startedAt: new Date(Date.now() - 30 * 60 * 1000) } });
  return send("POST", `/api/stadium/matches/${m._id}/finish?${tz}`, lee, body);
};

test("a match: needs signing in, 8 of your cards, and the bot's level unlocked", async () => {
  assert.equal((await newMatch({}, null as unknown as Record<string, string>)).status, 401);
  assert.equal((await newMatch({}, ada)).status, 409, "Ada holds no cards here");
  const locked = await newMatch({ level: "scholar" });
  assert.equal(locked.status, 409);
  assert.match(((await locked.json()) as { error: string }).error, /Beat the Rookie bot first/);
  assert.equal((await newMatch({ scope: { subject: "Programming", topic: "JavaScript", set: String(ids.js) } })).status, 409, "one question is too few to play a set on");
});

test("a match is dealt here, played in the browser, and counts once it's replayed and checked", async () => {
  const m = await read<MatchStart>(await newMatch({}), 201);
  assert.equal(m.mine.length, 8);
  assert.equal(m.theirs.length, 8);
  assert.ok(m.mine.every((c) => leeCards.has(c.id) && c._id === c.id), "your 8 are your player cards");
  assert.ok(!m.theirs.some((c) => m.mine.some((mine) => mine.id === c.id)), "the bot asks what you don't hold");
  assert.equal(m.bot.name, meetBots("abc123").rookie.name, "the bot the stadium showed");
  assert.notEqual(m.seed, "abc123", "the match's own seed, drawn here");
  assert.equal(m.left, null);
  assert.equal((await finish(m, { actions: [] })).status, 409, "not before kick-off");
  await kickOff(m);
  assert.equal((await send("POST", `/api/stadium/matches/${m._id}/kickoff?${tz}`, lee, { relaxed: true })).status, 409, "kicked off once");

  const live = playThrough(m, (i) => (i % 2 ? "answer" : 0));
  const result = await read<MatchResult>(await finish(m, { actions: live.actions }));
  const outcome = live.state.winner === "me" ? "win" : live.state.winner === "draw" ? "draw" : "loss";
  assert.equal(result.outcome, outcome);
  assert.equal(result.finished, true);
  assert.deepEqual(result.points, { me: live.state.me.points, bot: live.state.bot.points });
  assert.deepEqual(result.trophies, { change: { win: 30, draw: 5, loss: -10 }[outcome], total: Math.max(0, { win: 30, draw: 5, loss: -10 }[outcome]) });
  assert.ok(result.xp >= { win: 40, draw: 25, loss: 15 }[outcome]);
  assert.equal(result.unlocked, outcome === "win" ? "scholar" : null);
  const answeredRight = live.actions.filter((a) => a.kind === "answer" && a.picked === "answer").length;
  assert.ok(Object.keys(result.questions).length > 0 || answeredRight === 0);
  assert.equal((await finish(m, { actions: live.actions })).status, 409, "once only");
  const hub = await read<StadiumHub>(await send("GET", `/api/stadium?${tz}`, lee));
  assert.equal(hub.arenas.find((a) => a.key === "programming/javascript")?.trophies, result.trophies?.total);
  const card = await read<ReportCard>(await send("GET", `/api/report-card?${tz}`, lee));
  assert.equal(card.trophies, result.trophies?.total, "the report card's total");
});

test("a match that doesn't add up is refused; one left halfway is a loss, its answers kept; one never kicked off is dropped", async () => {
  // Dealt, then another dealt before kick-off: the first is dropped, nothing counts.
  const unplayed = await read<MatchStart>(await newMatch({}), 201);
  const forged = await played();
  assert.equal(forged.left, null, "a match never kicked off isn't a loss");
  assert.equal((await finish(unplayed, { actions: [] })).status, 404, "it's gone");
  const quick = await finish(forged, { actions: playThrough(forged, () => "answer").actions }, { instant: true });
  assert.equal(quick.status, 400);
  assert.match(((await quick.json()) as { error: string }).error, /quicker than the bot can think/, "a script dealing and finishing matches at once");
  const notHeld = forged.first === "me" ? [{ kind: "play", card: String(questions[23]) }] : [{ kind: "pass" }];
  assert.equal((await finish(forged, { actions: notHeld })).status, 400);
  const unfinished = playThrough(forged, () => "answer", 2);
  assert.equal((await finish(forged, { actions: unfinished.actions })).status, 400, "not over, and not said to be left");

  // Starting another leaves the one still playing.
  const next = await played();
  assert.equal(next.left?.outcome, "loss");
  assert.equal((await finish(forged, { actions: unfinished.actions, left: true })).status, 409, "it was left already");
  const half = playThrough(next, () => "answer", 3);
  const left = await read<MatchResult>(await finish(next, { actions: half.actions, left: true }));
  assert.deepEqual([left.outcome, left.finished, left.xp], ["loss", false, 0]);
  assert.equal(left.trophies?.change, -10);
});

test("a relaxed match moves no trophies; the final exam is refused for a path without one, or not finished", async () => {
  const relaxed = await played({}, true);
  const done = await read<MatchResult>(await finish(relaxed, { actions: playThrough(relaxed, () => "answer").actions }));
  assert.equal(done.trophies, null);
  assert.ok(done.xp >= 15);

  const step = { id: "s1", setId: String(deep), flashcardIds: null, title: "" };
  const path = (exam: boolean) => ({ title: exam ? "With an exam" : "No exam", category: "Programming", description: "", visibility: "public", exam, steps: [step] });
  const noExam = (await read<NewPath>(await send("POST", "/api/paths", ada, path(false)), 201))._id;
  const withExam = (await read<NewPath>(await send("POST", "/api/paths", ada, path(true)), 201))._id;
  const hub = await read<StadiumHub>(await send("GET", `/api/stadium?${tz}`, lee));
  const here = hub.arenas.find((a) => a.key === "programming/javascript")?.paths.find((p) => p._id === withExam);
  assert.deepEqual([here?.title, here?.questions, here?.steps], ["With an exam", 24, [{ setId: String(deep), title: "Deep dive" }]], "a path is in the topic all its steps are in");
  const exam = (id: string, more: object = {}) => send("POST", `/api/stadium/matches?${tz}`, lee, { exam: id, level: "master", seed: "x", ...more });
  assert.match(((await (await exam(noExam)).json()) as { error: string }).error, /no final exam/);
  assert.match(((await (await exam(withExam)).json()) as { error: string }).error, /Finish every step first/);
});

test("the campus: extra time is a setting, and the day ends with a match in your stadium topic", async () => {
  await read(await send("PATCH", `/api/campus/settings?${tz}`, lee, { extraTime: true }));
  const campus = await read<Campus>(await send("GET", `/api/campus?${tz}`, lee));
  assert.equal(campus.player.settings.extraTime, true);
  const last = campus.timetable.at(-1);
  assert.deepEqual(last?.kind === "match" ? [last.arena, last.topic, last.mode, last.why] : last, ["programming/javascript", "JavaScript", "match", { kind: "stadium" }]);
});
