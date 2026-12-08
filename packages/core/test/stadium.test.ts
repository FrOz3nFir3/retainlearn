import { test } from "node:test";
import assert from "node:assert/strict";
import {
  ANSWER_TIME,
  ANSWER_SLACK_MS,
  BOTS,
  MATCH,
  PENALTIES,
  READY,
  TRAINING,
  advance,
  affordable,
  answerCard,
  answerSeconds,
  arenaKey,
  botAnswer,
  botChoice,
  botMove,
  botReply,
  costOf,
  dealHand,
  difficultyOf,
  examinerBot,
  isUnlocked,
  leastMatchMs,
  matchReadiness,
  meetBots,
  opponentCards,
  outcomeOf,
  passTurn,
  penaltiesShareLine,
  penaltyPoints,
  plainText,
  playCard,
  playerCardStats,
  poolCardOf,
  powerOf,
  reasonsOf,
  replayMatch,
  roleOf,
  seeded,
  startMatch,
  timeParts,
  todaysPenalties,
  trainingCards,
  trophiesAfter,
  trophyChange,
  takeTimeOut,
  yourCard,
} from "@retainlearn/core";
import type { AnswerPick, AskedAbout, MatchAction, MatchCard, MatchSetup, MatchState } from "@retainlearn/core";
import { IST, noon } from "./helpers.ts";

const when = { today: "2026-11-29", timeZone: IST };
const hex = (n: number) => n.toString(16).padStart(24, "0");

// ---------- Timing, cost and power ----------

test("plainText drops tags and the code block's header bar, and reads entities", () => {
  const html = '<p>What&nbsp;is <b>this</b>?</p><pre><div class="code-block-header">JavaScript</div><code>a &lt; b</code></pre><p>&#39;x&#x27;</p>';
  assert.equal(plainText(html), "What is this ? a < b 'x'");
  assert.equal(plainText(null), "");
  // As the editor writes it: the header's styling classes after its own.
  const edited = '<div class="code-block-wrapper relative" data-language="javascript"><div class="code-block-header flex justify-between items-center px-3 py-2"><span class="language-label">JavaScript</span></div><pre><code>let a = 1;</code></pre></div>';
  assert.equal(plainText(edited), "let a = 1;");
});

test("a question made to repeat its opening tags is still read in one pass", () => {
  const hostile = {
    question: `${"<pre".repeat(50_000)}${'<div class="code-block-header"'.repeat(20_000)}`,
    answer: "<p>A</p>",
    wrongAnswers: ["<br     ".repeat(20_000), "&#".repeat(50_000)],
  };
  const started = performance.now();
  timeParts(hostile);
  plainText(hostile.question);
  assert.ok(performance.now() - started < 1000, `took ${Math.round(performance.now() - started)} ms`);
});

test("a short question is easy, 15 s, and costs 1; code makes it medium; tracing long code makes it hard", () => {
  const short = { question: "<p>What is 2 + 2?</p>", answer: "<p>4</p>", wrongAnswers: ["<p>5</p>", "<p>3</p>"] };
  assert.equal(difficultyOf(short).level, "easy");
  assert.equal(timeParts(short).seconds, ANSWER_TIME.min);
  assert.equal(costOf(short), 1);
  const code = { question: "<p>Which declares a constant?</p><pre><code>const a = 1;\nlet b = 2;</code></pre>", answer: "<p>const</p>", wrongAnswers: ["<p>let</p>"] };
  assert.equal(difficultyOf(code).level, "medium");
  const lines = Array.from({ length: 12 }, (_, i) => `console.log(${i});`).join("\n");
  const trace = { question: `<p>What will be logged?</p><pre><code>${lines}</code></pre>`, answer: "<p>0 to 11</p>", wrongAnswers: ["<p>nothing</p>"] };
  assert.equal(difficultyOf(trace).level, "hard");
  const parts = timeParts(trace);
  assert.equal(parts.trace, true);
  assert.equal(parts.parts.code, Math.round(12 * 2.5));
  assert.equal(parts.seconds % ANSWER_TIME.step, 0);
  assert.equal(costOf(trace), 3);
});

test("an author's difficulty wins over the estimate, and the clock stays between 15 and 120 seconds", () => {
  const tagged = { question: "<p>Q</p>", answer: "<p>A</p>", wrongAnswers: ["<p>B</p>"], difficulty: "hard" as const };
  assert.deepEqual(difficultyOf(tagged), { level: "hard", tagged: true });
  const long = { question: `<p>${"word ".repeat(2000)}</p>`, answer: "<p>A</p>", wrongAnswers: ["<p>B</p>"] };
  assert.equal(timeParts(long).seconds, ANSWER_TIME.max);
  assert.equal(answerSeconds(30, true), 45);
  assert.equal(answerSeconds(30), 30);
});

test("power is 1 + cost + a level bonus, and the role follows the cost", () => {
  assert.equal(powerOf(1, 1), 2);
  assert.equal(powerOf(4, 5), 7);
  assert.equal(powerOf(2, 3), 4);
  assert.deepEqual([1, 2, 3, 4].map(roleOf), ["Winger", "Runner", "Captain", "Star Striker"]);
});

test("a fading player card plays a level lower, and its pips, power and star all say so", () => {
  const q = { question: "<p>What is 2 + 2?</p>", answer: "<p>4</p>", wrongAnswers: ["<p>5</p>"] };
  const fresh = playerCardStats(q, { level: 4, refreshedAt: noon("2026-11-28") }, when);
  assert.equal(fresh.level, 4);
  assert.equal(fresh.star, true);
  assert.equal(fresh.fading, false);
  const fading = playerCardStats(q, { level: 4, refreshedAt: noon("2026-11-01") }, when);
  assert.equal(fading.fading, true);
  assert.equal(fading.level, 3);
  assert.equal(fading.heldLevel, 4);
  assert.equal(fading.star, false);
  assert.equal(fading.power, powerOf(fading.cost, 3));
});

// ---------- Bots ----------

test("a seed always gives the same sequence, and another seed another", () => {
  const a = seeded("abc");
  const b = seeded("abc");
  const run = Array.from({ length: 5 }, () => a());
  assert.deepEqual(run, Array.from({ length: 5 }, () => b()));
  assert.notDeepEqual(run, Array.from({ length: 5 }, seeded("abd")));
  assert.ok(run.every((n) => n >= 0 && n < 1));
});

test("the stadium's three bots come from one seed, with no name or colour twice", () => {
  const bots = meetBots("k3x9");
  assert.deepEqual(meetBots("k3x9"), bots);
  const all = Object.values(bots);
  assert.equal(new Set(all.map((b) => b.name)).size, 3);
  assert.equal(new Set(all.map((b) => b.color)).size, 3);
  assert.deepEqual(all.map((b) => b.level), ["rookie", "scholar", "master"]);
  assert.equal(examinerBot().name, "Professor Quill");
});

test("a bot's chance of knowing a card falls with its cost, as the PLAN measured (Rookie 68/56/42/31%)", () => {
  const steady = { ...meetBots("s").rookie, temperament: "steady" as const };
  const random = seeded("odds");
  const share = (cost: number) => {
    let right = 0;
    for (let i = 0; i < 4000; i++) if (botAnswer(steady, { cost, options: 3 }, random).correct) right++;
    return right / 4000;
  };
  [0.68, 0.56, 0.44, 0.32].forEach((expected, i) => assert.ok(Math.abs(share(i + 1) - expected) < 0.03, `cost ${i + 1}`));
});

test("a bot's wrong answer is one of the card's, and with none to pick it runs out of time", () => {
  const bot = meetBots("w").rookie;
  const random = seeded("wrong");
  for (let i = 0; i < 200; i++) {
    const answer = botAnswer(bot, { cost: 4, options: 2 }, random);
    if (answer.correct) assert.equal(answer.picked, "answer");
    else if (answer.timedOut) assert.equal(answer.picked, null);
    else assert.ok(answer.picked === 0 || answer.picked === 1);
  }
  const none = botAnswer(bot, { cost: 4, options: 0 }, () => 0.99);
  assert.deepEqual([none.correct, none.timedOut, none.picked], [false, true, null]);
});

test("the ladder: the Rookie is open, each next bot opens when the one before is beaten", () => {
  assert.equal(isUnlocked("rookie", []), true);
  assert.equal(isUnlocked("scholar", []), false);
  assert.equal(isUnlocked("scholar", ["rookie"]), true);
  assert.equal(isUnlocked("master", ["rookie"]), false);
});

// ---------- Dealing ----------

const card = (n: number, cost: number, extra: Partial<MatchCard> = {}): MatchCard => ({ id: hex(n), setId: hex(900), cost, level: 1, power: powerOf(cost, 1), seconds: 30, options: 3, ...extra });

test("your 8 come from what the match is on first, topped up from the topic, with a spread of costs", () => {
  const scope = [card(1, 1), card(2, 1), card(3, 1), card(4, 2), card(5, 3)];
  const topic = [...scope, card(6, 1), card(7, 2), card(8, 2), card(9, 4), card(10, 3)];
  const hand = dealHand(scope, topic, seeded("deal"));
  assert.equal(hand.length, MATCH.deck);
  assert.equal(new Set(hand.map((c) => c.id)).size, MATCH.deck);
  for (const c of scope) assert.ok(hand.includes(c), "every card of the scope is dealt first");
  assert.ok(hand.filter((c) => c.cost <= 1).length <= 4);
});

test("the bot asks what you missed, then your fading cards, then what you've answered least, leaving out your 8", () => {
  const pool = Array.from({ length: 14 }, (_, i) => card(i + 1, (i % 4) + 1));
  const about = (id: string): AskedAbout => {
    const n = parseInt(id, 16);
    return { answered: n, missed: n === 13 || n === 12, card: n <= 10, fading: n === 11 };
  };
  const yours = new Set([hex(1), hex(2)]);
  const theirs = opponentCards(pool, "scholar", about, yours, seeded("theirs"));
  assert.equal(theirs.length, MATCH.deck);
  assert.ok(!theirs.some((c) => yours.has(c.id)));
  assert.deepEqual(theirs.slice(0, 3).map((c) => c.reason), ["missed", "missed", "fading"]);
  assert.deepEqual(reasonsOf(theirs), { missed: 2, fading: 1, new: 0, rotation: 5 });
  for (const c of theirs) {
    assert.ok(c.level >= BOTS.scholar.levels[0] && c.level <= BOTS.scholar.levels[1]);
    assert.equal(c.power, powerOf(c.cost, c.level));
  }
  // A pool too small without your 8 takes them back.
  const small = opponentCards(pool.slice(0, 9), "rookie", about, new Set(pool.slice(0, 3).map((c) => c.id)), seeded("s"));
  assert.equal(small.length, MATCH.deck);
});

test("a question off the pool keeps its id, set, cost, standard time and number of wrong answers", () => {
  const q = { _id: hex(5), question: "<p>2 + 2?</p>", answer: "<p>4</p>", wrongAnswers: ["<p>5</p>", "<p>3</p>"] };
  const pooled = poolCardOf(q, hex(9));
  assert.deepEqual(pooled, { id: hex(5), setId: hex(9), cost: 1, seconds: 15, options: 2 });
  assert.equal(yourCard(pooled, 3).power, powerOf(1, 3));
});

// ---------- The turns ----------

const decks = () => ({
  mine: Array.from({ length: 8 }, (_, i) => card(i + 1, (i % 3) + 1)),
  theirs: Array.from({ length: 8 }, (_, i) => card(i + 101, (i % 3) + 1)),
});

test("each side's first turn has 3 energy, every later one 2 more, and a pass gains 1", () => {
  const { mine, theirs } = decks();
  let s = startMatch(mine, theirs, "me");
  assert.equal(s.me.energy, MATCH.startEnergy);
  s = advance(passTurn(s) as MatchState) as MatchState;
  assert.equal(s.turn, 2);
  assert.equal(s.active, "bot");
  assert.equal(s.bot.energy, MATCH.startEnergy, "going second doesn't start with 5");
  assert.equal(s.me.energy, MATCH.startEnergy + MATCH.passEnergy);
  s = advance(passTurn(s) as MatchState) as MatchState;
  assert.equal(s.me.energy, MATCH.startEnergy + MATCH.passEnergy + MATCH.energyPerTurn);
});

test("a card you can't afford or don't hold can't be sent; a miss is a goal, a stop gains energy", () => {
  const { mine, theirs } = decks();
  const s = startMatch(mine, theirs, "me");
  assert.equal(playCard(s, hex(999)), null);
  assert.equal(playCard({ ...s, me: { ...s.me, energy: 0 } }, hex(1)), null);
  const played = playCard(s, hex(3)) as MatchState; // cost 3
  assert.equal(played.me.energy, 0);
  const goal = answerCard(played, 0) as MatchState;
  assert.equal(goal.me.points, card(3, 3).power);
  assert.equal(goal.play?.result, "goal");
  const stop = answerCard(played, "answer") as MatchState;
  assert.equal(stop.me.points, 0);
  assert.equal(stop.bot.energy, MATCH.startEnergy + MATCH.stopEnergy);
  assert.equal(answerCard(played, 3), null, "no such wrong answer");
  // The card is used up and the next one drawn.
  const after = advance(goal) as MatchState;
  assert.equal(after.me.hand.length, MATCH.hand);
  assert.ok(!after.me.hand.some((c) => c.id === hex(3)));
});

test("goals count double from turn 10, and points stop at 20", () => {
  const { mine, theirs } = decks();
  const s = { ...startMatch(mine, theirs, "me"), turn: MATCH.doubleFrom };
  const goal = answerCard(playCard(s, hex(2)) as MatchState, null) as MatchState;
  assert.equal(goal.me.points, card(2, 2).power * 2);
  const near = answerCard(playCard({ ...s, me: { ...s.me, points: 19 } }, hex(2)) as MatchState, null) as MatchState;
  assert.equal(near.me.points, MATCH.points);
  assert.equal((advance(near) as MatchState).winner, "me");
});

test("a tie at full time goes to a golden goal, won by the first goal; still tied after it, a draw", () => {
  const { mine, theirs } = decks();
  const base = startMatch(mine, theirs, "me");
  const tiedAtTwelve: MatchState = { ...base, turn: MATCH.turns, active: "bot", me: { ...base.me, points: 8 }, bot: { ...base.bot, points: 8 } };
  const golden = advance(passTurn(tiedAtTwelve) as MatchState) as MatchState;
  assert.equal(golden.goldenGoal, true);
  assert.equal(golden.turn, MATCH.turns + 1);
  assert.equal(golden.phase, "choose");
  const scored = advance(answerCard(playCard({ ...golden, me: { ...golden.me, energy: 5 } }, hex(1)) as MatchState, 1) as MatchState) as MatchState;
  assert.deepEqual([scored.phase, scored.winner], ["over", "me"]);
  const lastGolden: MatchState = { ...golden, turn: MATCH.turns + MATCH.goldenGoalTurns };
  const drawn = advance(passTurn(lastGolden) as MatchState) as MatchState;
  assert.deepEqual([drawn.phase, drawn.winner], ["over", "draw"]);
  const notTied: MatchState = { ...tiedAtTwelve, bot: { ...tiedAtTwelve.bot, points: 9 } };
  assert.equal((advance(passTurn(notTied) as MatchState) as MatchState).winner, "bot");
});

// ---------- Checking a match ----------

const setupOf = (seed: string, overrides: Partial<MatchSetup> = {}): MatchSetup => ({
  ...decks(),
  first: "bot",
  seed,
  bot: meetBots(seed).master,
  relaxed: false,
  extraTime: false,
  yourMisses: new Set([hex(102), hex(105)]),
  ...overrides,
});

// A match played as the browser plays it: you send your first affordable card (or pass), and answer the bot's cards
// as `answer` says; the bot moves and answers from the seed.
function playThrough(setup: MatchSetup, answer: (card: MatchCard, i: number) => { picked: AnswerPick; ms: number; timeOut?: boolean }) {
  let s = startMatch(setup.mine, setup.theirs, setup.first);
  const actions: MatchAction[] = [];
  let answered = 0;
  while (s.phase !== "over") {
    if (s.active === "me") {
      const mine = affordable(s.me)[0];
      if (mine) {
        actions.push({ kind: "play", card: mine.id });
        s = playCard(s, mine.id) as MatchState;
        s = answerCard(s, botReply(s, setup.bot, setup.seed).picked) as MatchState;
      } else {
        actions.push({ kind: "pass" });
        s = passTurn(s) as MatchState;
      }
    } else {
      const theirs = botMove(s, setup.bot, setup.seed, setup.yourMisses);
      if (!theirs) s = passTurn(s) as MatchState;
      else {
        s = playCard(s, theirs.id) as MatchState;
        const a = answer(theirs, answered++);
        if (a.timeOut) s = takeTimeOut(s) as MatchState;
        actions.push({ kind: "answer", ...a });
        s = answerCard(s, a.picked) as MatchState;
      }
    }
    s = advance(s) as MatchState;
  }
  return { state: s, actions };
}

test("a match replayed from what you did ends exactly as it did on the screen", () => {
  for (const seed of ["a1", "b2", "c3", "zz9"]) {
    const setup = setupOf(seed);
    const live = playThrough(setup, (_, i) => ({ picked: i % 3 === 0 ? 0 : "answer", ms: 4000 }));
    const replayed = replayMatch(setup, live.actions);
    assert.ok(typeof replayed !== "string", typeof replayed === "string" ? replayed : "");
    assert.deepEqual(replayed.state, live.state);
    assert.equal(replayed.finished, true);
    assert.equal(outcomeOf(replayed), live.state.winner === "me" ? "win" : live.state.winner === "draw" ? "draw" : "loss");
    assert.equal(replayed.answers.length, live.actions.filter((a) => a.kind === "answer").length);
    const sent = live.actions.filter((a) => a.kind === "play").length;
    assert.ok(leastMatchMs(replayed) >= sent * 4000, "the bot thinks at least 4 s over each card you send");
  }
});

test("an answer after its clock ran out counts as none; your time-out and extra time give longer; relaxed has no clock", () => {
  const setup = setupOf("late", { first: "bot" });
  const late = card(101, 1).seconds * 1000 + ANSWER_SLACK_MS + 1;
  const live = playThrough(setup, (_, i) => ({ picked: "answer", ms: i === 0 ? late : 3000 }));
  const replayed = replayMatch(setup, live.actions);
  assert.ok(typeof replayed !== "string");
  assert.equal(replayed.answers[0]?.correct, false);
  assert.equal(replayed.turns.find((t) => t.by === "bot" && t.cardId)?.timedOut, true);
  const withTimeOut = live.actions.map((a, i) => (i === live.actions.findIndex((b) => b.kind === "answer") && a.kind === "answer" ? { ...a, timeOut: true } : a));
  const saved = replayMatch(setup, withTimeOut);
  assert.ok(typeof saved !== "string");
  assert.equal(saved.answers[0]?.correct, true);
  const extra = replayMatch({ ...setup, extraTime: true }, live.actions);
  assert.ok(typeof extra !== "string");
  assert.equal(extra.answers[0]?.correct, true);
  const relaxed = replayMatch({ ...setup, relaxed: true }, live.actions);
  assert.ok(typeof relaxed !== "string");
  assert.equal(relaxed.answers[0]?.correct, true);
  assert.equal(typeof replayMatch({ ...setup, relaxed: true }, withTimeOut), "string", "no time-out in a relaxed match");
});

test("a replay refuses a card you don't hold, a move out of turn, and moves after the final whistle", () => {
  const setup = setupOf("bad", { first: "me" });
  assert.match(replayMatch(setup, [{ kind: "play", card: hex(555) }]) as string, /hold/);
  assert.match(replayMatch(setup, [{ kind: "answer", picked: "answer", ms: 1 }]) as string, /your turn to send/);
  const live = playThrough(setup, () => ({ picked: "answer", ms: 2000 }));
  assert.match(replayMatch(setup, [...live.actions, { kind: "pass" }]) as string, /after the final whistle/);
});

test("a match you leave is a loss, with what you'd answered so far", () => {
  const setup = setupOf("left");
  const live = playThrough(setup, () => ({ picked: "answer", ms: 2000 }));
  const partly = replayMatch(setup, live.actions.slice(0, 3));
  assert.ok(typeof partly !== "string");
  assert.equal(partly.finished, false);
  assert.equal(outcomeOf(partly), "loss");
  assert.ok(partly.answers.length <= 3);
});

test("trophies: +30, +5 or -10 for a timed match, none for relaxed or an exam, never below 0", () => {
  assert.equal(trophyChange("win", { relaxed: false, exam: false }), 30);
  assert.equal(trophyChange("loss", { relaxed: false, exam: false }), -10);
  assert.equal(trophyChange("win", { relaxed: true, exam: false }), 0);
  assert.equal(trophyChange("win", { relaxed: false, exam: true }), 0);
  assert.equal(trophiesAfter(4, -10), 0);
});

test("a topic is ready with 20 questions and 8 of your cards; a set or path alone needs 12", () => {
  assert.deepEqual(matchReadiness({ arena: 19, scope: null, cards: 10 }), { kind: "questions", has: 19, needs: READY.arena });
  assert.deepEqual(matchReadiness({ arena: 30, scope: 11, cards: 10 }), { kind: "questions", has: 11, needs: READY.scope });
  assert.deepEqual(matchReadiness({ arena: 30, scope: null, cards: 7 }), { kind: "cards", has: 7, needs: READY.cards });
  assert.deepEqual(matchReadiness({ arena: 30, scope: 12, cards: 8 }), { kind: "ready" });
  assert.equal(arenaKey("Programming", "  Java  Script "), "programming/java script");
});

test("botChoice: a Rookie sends its cheapest, a Master aims at your misses", () => {
  const { mine, theirs } = decks();
  const s = { ...startMatch(mine, theirs, "bot"), bot: { ...startMatch(mine, theirs, "bot").bot, energy: 10 } };
  const rookie = botChoice(meetBots("x").rookie, s, new Set(), seeded("r"));
  assert.equal(rookie?.cost, Math.min(...s.bot.hand.map((c) => c.cost)));
  const target = s.bot.hand[2]?.id ?? "";
  const aims = Array.from({ length: 40 }, (_, i) => botChoice(meetBots("x").master, s, new Set([target]), seeded(`m${i}`))?.id === target).filter(Boolean).length;
  assert.ok(aims > 20, "most often at the question you missed");
});

// ---------- The daily penalties ----------

test("today's penalties are the same for everyone in a topic, another day others, each answer order a shuffle", () => {
  const pool = Array.from({ length: 40 }, (_, i) => ({ id: hex(i + 1), options: 3 }));
  const today = todaysPenalties(pool, "2026-11-29", "programming/javascript");
  assert.equal(today.length, PENALTIES.count);
  assert.deepEqual(todaysPenalties(pool.toReversed(), "2026-11-29", "programming/javascript"), today, "whatever order the pool comes in");
  assert.notDeepEqual(todaysPenalties(pool, "2026-11-30", "programming/javascript").map((p) => p.question.id), today.map((p) => p.question.id));
  for (const p of today) assert.deepEqual(p.order.toSorted((a, b) => String(a).localeCompare(String(b))), [0, 1, 2, "answer"]);
  assert.equal(todaysPenalties(pool.slice(0, 3), "2026-11-29", "k").length, 3);
});

test("a goal is 60 and up to 40 more the quicker it came; a miss is nothing", () => {
  assert.equal(penaltyPoints(false, 1000, 30), 0);
  assert.equal(penaltyPoints(true, 0, 30), 100);
  assert.equal(penaltyPoints(true, 15_000, 30), 80);
  assert.equal(penaltyPoints(true, 40_000, 30), 60);
  const line = penaltiesShareLine({ day: "2026-11-29", topic: "JavaScript", goals: [true, false, true, true, false], score: 312, address: "https://retainlearn.com/stadium" });
  assert.equal(line, "RetainLearn daily penalties 2026-11-29 (JavaScript): 3/5 ⚽❌⚽⚽❌ 312 points\nhttps://retainlearn.com/stadium");
});

// ---------- Training ----------

test("training takes your fading cards, the longest-forgotten first, up to 10", () => {
  const cards = [
    { id: hex(1), progress: { level: 2, refreshedAt: noon("2026-11-20") } },
    { id: hex(2), progress: { level: 2, refreshedAt: noon("2026-11-28") } }, // fresh
    { id: hex(3), progress: { level: 1, refreshedAt: noon("2026-10-01") } },
    { id: hex(4), progress: { level: 1, refreshedAt: null } },
    { id: hex(5), progress: { level: 0 } }, // not a player card
  ];
  assert.deepEqual(trainingCards(cards, when).map((c) => c.id), [hex(4), hex(3), hex(1)]);
  const many = Array.from({ length: 15 }, (_, i) => ({ id: hex(i + 10), progress: { level: 1, refreshedAt: noon("2026-10-01") } }));
  assert.equal(trainingCards(many, when).length, TRAINING.cards);
});
