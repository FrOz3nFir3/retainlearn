// A match in the stadium (PLAN 5.4): you and a bot take turns, each turn sending one player card at the other side, who
// must answer it. A miss is a goal worth the card's power; a right answer stops it, and whoever stopped it gains an
// energy point. First to 20 wins, over 12 turns (6 each), the last three doubled; a tie at full time goes to a golden
// goal of up to 4 more turns.
//
// Played in the browser on these rules, and checked by the server: it deals both sides and keeps them, and at the end
// replays what you did (replayMatch) with the same seed, so the bot does exactly what it did on your screen, before
// anything counts.
import { ANSWER_TIME, answerSeconds, costOf, powerOf, timeParts } from "./answerTime.ts";
import type { QuestionContent } from "./answerTime.ts";
import { BOTS, botAnswer, botChoice, botThinkMs, seeded } from "./bots.ts";
import type { Bot, BotAnswer, BotLevel } from "./bots.ts";

export const MATCH = {
  points: 20, // first to this wins
  turns: 12, // 6 each
  doubleFrom: 10, // goals count double from this turn on
  goldenGoalTurns: 4, // a tie at full time: up to this many more turns, the first goal winning
  startEnergy: 3, // each side's first turn
  energyPerTurn: 2, // added at the start of each later turn
  maxEnergy: 10,
  hand: 4, // cards held at a time
  deck: 8, // cards dealt each match
  passEnergy: 1, // what passing gains
  stopEnergy: 1, // what stopping a card gains
  timeOuts: 1, // one answer a match gets ANSWER_TIME.timeOut more seconds
  pickSeconds: 30, // to send a card on your turn (x1.5 with extra time)
} as const;

// What a match needs: a topic with READY.arena questions, READY.cards of your player cards there to deal, and a study
// set or a path on its own READY.scope questions. The daily penalties need READY.penalties in a topic's listed sets.
export const READY = { arena: 20, cards: 8, scope: 12, penalties: 5 } as const;

export const OUTCOMES = ["win", "draw", "loss"] as const;
export type Outcome = (typeof OUTCOMES)[number];
// A timed match against a bot moves your trophies in its topic (never below 0); relaxed matches and exams don't.
export const TROPHIES: Record<Outcome, number> = { win: 30, draw: 5, loss: -10 };
// A match finished, relaxed or not (one you leave earns none).
export const MATCH_XP: Record<Outcome, number> = { win: 40, draw: 25, loss: 15 };

// A topic in the stadium: a subject's main topic, as its study sets name it, in any case and spacing.
export const topicKey = (topic: string): string => topic.trim().replace(/\s+/g, " ").toLowerCase();
// Its key, as your standing there is kept: "programming/javascript".
export const arenaKey = (subject: string, topic: string): string => `${subject.trim().toLowerCase()}/${topicKey(topic)}`;

// A card as a match plays it: one of a set's questions, its cost, level and power, its standard seconds (answerTime.ts),
// and how many wrong answers it offers (the bot picks among them by number). reason: why the bot holds it (theirs only).
export type OpponentReason = "missed" | "fading" | "new" | "rotation";
export type MatchCard = { id: string; setId: string; cost: number; level: number; power: number; seconds: number; options: number; reason?: OpponentReason };

// One of a set's questions as a match can deal it, before anyone holds it.
export type PoolCard = Omit<MatchCard, "level" | "power" | "reason">;
export const poolCardOf = (q: QuestionContent & { _id: string }, setId: string): PoolCard => ({
  id: q._id,
  setId,
  cost: costOf(q),
  seconds: timeParts(q).seconds,
  options: q.wrongAnswers.length,
});
// Yours, at the level it plays at (one lower while it's fading: playerCardStats).
export const yourCard = (card: PoolCard, level: number): MatchCard => ({ ...card, level, power: powerOf(card.cost, level) });

// ---------- Dealing ----------

// Not the shared shuffle (random.ts): a match is replayed from its seed to check it, so its deal must stay the one this
// gives (a match under way while a new release went out would otherwise be refused).
const shuffled = <T>(list: readonly T[], random: () => number): T[] =>
  list
    .map((item) => [random(), item] as const)
    .sort((a, b) => a[0] - b[0])
    .map(([, item]) => item);

// Your 8, dealt fresh each match: from what the match is on first (a study set's or a path's cards), topped up from the
// whole topic when that holds fewer than 8, with a spread of costs so there's always something to play (up to 2 cheap,
// 2 middling and 2 dear, then any), otherwise at random, so every card gets its turn.
export function dealHand<C extends { id: string; cost: number }>(scope: readonly C[], topic: readonly C[], random: () => number = Math.random): C[] {
  const spread = (list: readonly C[], n: number): C[] => {
    const pick: C[] = [];
    const take = (fits: (c: C) => boolean, k: number) => {
      for (const c of list) {
        if (k <= 0) return;
        if (fits(c) && !pick.includes(c)) {
          pick.push(c);
          k--;
        }
      }
    };
    take((c) => c.cost <= 1, Math.min(2, n));
    take((c) => c.cost === 2, Math.min(2, n - pick.length));
    take((c) => c.cost >= 3, Math.min(2, n - pick.length));
    take(() => true, n - pick.length);
    return pick;
  };
  const first = spread(shuffled(scope, random), MATCH.deck);
  const dealt = new Set(first.map((c) => c.id));
  return [...first, ...spread(shuffled(topic.filter((c) => !dealt.has(c.id)), random), MATCH.deck - first.length)];
}

// What you know of a question, for choosing what the bot asks: how often you've answered it (anywhere), whether it's
// on what you missed, whether it's one of your player cards and fading.
export type AskedAbout = { answered: number; missed: boolean; card: boolean; fading: boolean };

// The bot's 8: the questions it will ask you, from the match's pool (the topic's, or a study set's or a path's). Not a
// lucky dip: up to 2 you missed, up to 2 of your cards that are fading, then the ones you've answered least, so nothing
// comes back until the rest of the pool has had its turn (ties go to questions that suit the bot's level). Your own 8
// are left out (you can read their answers) unless the pool is too small without them. Each comes at a level in the
// bot's range, which sets its power.
export function opponentCards(
  pool: readonly PoolCard[],
  level: BotLevel,
  about: (id: string) => AskedAbout,
  yours: ReadonlySet<string>,
  random: () => number = Math.random,
): MatchCard[] {
  const bot = BOTS[level];
  const all = pool.map((q) => ({ q, a: about(q.id), r: random() }));
  type Candidate = (typeof all)[number];
  const fits = (c: Candidate) => c.q.cost >= bot.costs[0] && c.q.cost <= bot.costs[1];
  const rotation = (a: Candidate, b: Candidate) => a.a.answered - b.a.answered || Number(fits(b)) - Number(fits(a)) || a.r - b.r;
  const usable = all.filter((c) => !yours.has(c.q.id));
  const picked: Candidate[] = [];
  const take = (list: readonly Candidate[], count: number) => {
    for (const c of list) {
      if (picked.length >= MATCH.deck || count <= 0) return;
      if (picked.includes(c)) continue;
      picked.push(c);
      count--;
    }
  };
  take(usable.filter((c) => c.a.missed).sort(rotation), 2);
  take(usable.filter((c) => c.a.fading).sort(rotation), 2);
  take(usable.toSorted(rotation), MATCH.deck);
  take(all.filter((c) => yours.has(c.q.id)).sort(rotation), MATCH.deck);
  return picked.map(({ q, a }) => {
    const cardLevel = bot.levels[0] + Math.floor(random() * (bot.levels[1] - bot.levels[0] + 1));
    const reason: OpponentReason = a.missed ? "missed" : a.fading ? "fading" : a.answered === 0 && !a.card ? "new" : "rotation";
    return { ...q, level: cardLevel, power: powerOf(q.cost, cardLevel), reason };
  });
}

// ---------- The turns ----------

export type Side = "me" | "bot";
// A side: its points, its energy, the cards it holds and the ones still to draw.
export type Team = { points: number; energy: number; hand: MatchCard[]; pile: MatchCard[] };
// An answer: the right one, a wrong one by its number in the question, or none (out of time).
export type AnswerPick = "answer" | number | null;
export type Play = { by: Side; card: MatchCard | null; result: "pass" | "stop" | "goal" | null; picked?: AnswerPick; points: number };
export type MatchState = {
  turn: number;
  active: Side;
  me: Team & { timeOuts: number };
  bot: Team;
  phase: "choose" | "answer" | "reveal" | "over";
  play: Play | null;
  goldenGoal: boolean;
  winner: Side | "draw" | null;
};

const withTeam = (s: MatchState, side: Side, team: Team): MatchState => (side === "me" ? { ...s, me: { ...s.me, ...team } } : { ...s, bot: { ...team } });

// The kick-off: both sides' 8 in the order dealt (the first 4 held), and who goes first.
export function startMatch(mine: readonly MatchCard[], theirs: readonly MatchCard[], first: Side): MatchState {
  const team = (deck: readonly MatchCard[]): Team => ({ points: 0, energy: MATCH.startEnergy, hand: deck.slice(0, MATCH.hand), pile: deck.slice(MATCH.hand) });
  return { turn: 1, active: first, me: { ...team(mine), timeOuts: MATCH.timeOuts }, bot: team(theirs), phase: "choose", play: null, goldenGoal: false, winner: null };
}

export const isDoubled = (s: Pick<MatchState, "turn">): boolean => s.turn >= MATCH.doubleFrom;
export const affordable = (team: Team): MatchCard[] => team.hand.filter((c) => c.cost <= team.energy);
export const nextCard = (team: Team): MatchCard | null => team.pile[0] ?? null;

// The side whose turn it is sends a card it holds and can afford. Null: not allowed now.
export function playCard(s: MatchState, cardId: string): MatchState | null {
  if (s.phase !== "choose") return null;
  const team = s[s.active];
  const card = team.hand.find((c) => c.id === cardId);
  if (!card || card.cost > team.energy) return null;
  return { ...withTeam(s, s.active, { ...team, energy: team.energy - card.cost }), play: { by: s.active, card, result: null, points: 0 }, phase: "answer" };
}

// The side whose turn it is passes, and gains an energy point when the turn ends.
export function passTurn(s: MatchState): MatchState | null {
  if (s.phase !== "choose") return null;
  return { ...s, play: { by: s.active, card: null, result: "pass", points: 0 }, phase: "reveal" };
}

// Your one time-out of the match, on the bot's card you're answering.
export function takeTimeOut(s: MatchState): MatchState | null {
  if (s.phase !== "answer" || s.play?.by !== "bot" || s.me.timeOuts < 1) return null;
  return { ...s, me: { ...s.me, timeOuts: s.me.timeOuts - 1 } };
}

// The card in play answered. Wrong, or out of time: a goal for the side that sent it, worth its power, doubled from turn
// 10 (never past 20). Right: stopped, and the side that answered gains an energy point.
export function answerCard(s: MatchState, picked: AnswerPick): MatchState | null {
  if (s.phase !== "answer" || !s.play?.card) return null;
  const { by, card } = s.play;
  if (typeof picked === "number" && (picked < 0 || picked >= card.options || !Number.isInteger(picked))) return null;
  const defender: Side = by === "me" ? "bot" : "me";
  const correct = picked === "answer";
  const points = correct ? 0 : card.power * (isDoubled(s) ? 2 : 1);
  const scored = withTeam(s, by, { ...s[by], points: Math.min(MATCH.points, s[by].points + points) });
  const target = scored[defender];
  const stopped = withTeam(scored, defender, { ...target, energy: Math.min(MATCH.maxEnergy, target.energy + (correct ? MATCH.stopEnergy : 0)) });
  return { ...stopped, play: { ...s.play, result: correct ? "stop" : "goal", picked, points }, phase: "reveal" };
}

// After the reveal: the card played is used up (a question never comes back in the same match) and its side draws, or a
// pass gains its energy point; then the end is checked, or the turn goes over, the next side gaining its energy (from
// each side's second turn: from the match's turn 2, whoever went second would start with 5).
export function advance(s: MatchState): MatchState | null {
  if (s.phase !== "reveal" || !s.play) return null;
  const { by, card } = s.play;
  let team: Team = s[by];
  if (card) {
    const [drawn, ...rest] = team.pile;
    const hand = team.hand.filter((c) => c.id !== card.id);
    team = { ...team, hand: drawn ? [...hand, drawn] : hand, pile: rest };
  } else {
    team = { ...team, energy: Math.min(MATCH.maxEnergy, team.energy + MATCH.passEnergy) };
  }
  const after = withTeam({ ...s, play: null }, by, team);
  const tied = after.me.points === after.bot.points;
  const lastTurn = after.turn >= MATCH.turns + (s.goldenGoal ? MATCH.goldenGoalTurns : 0);
  const reached = after.me.points >= MATCH.points || after.bot.points >= MATCH.points;
  const spent = [after.me, after.bot].every((t) => !t.hand.length && !t.pile.length);
  if (reached || spent || (s.goldenGoal && !tied) || (lastTurn && (!tied || s.goldenGoal))) {
    return { ...after, phase: "over", winner: tied ? "draw" : after.me.points > after.bot.points ? "me" : "bot" };
  }
  const active: Side = by === "me" ? "bot" : "me";
  const turn = after.turn + 1;
  const next = after[active];
  const energy = turn > 2 ? Math.min(MATCH.maxEnergy, next.energy + MATCH.energyPerTurn) : next.energy;
  return withTeam({ ...after, goldenGoal: s.goldenGoal || lastTurn, turn, active, phase: "choose" }, active, { ...next, energy });
}

// ---------- The bot's turns ----------

// The bot's draws for one turn come from their own sequence, so the same match and turn always give the same draws,
// whatever else the screen does meanwhile.
const turnRandom = (seed: string, turn: number) => seeded(`${seed}|turn|${turn}`);

// The card the bot sends on its turn, or null when it passes (it can afford none).
export const botMove = (s: MatchState, bot: Bot, seed: string, yourMisses: ReadonlySet<string>): MatchCard | null => botChoice(bot, s, yourMisses, turnRandom(seed, s.turn));

// The bot's answer to the card you sent this turn.
export function botReply(s: MatchState, bot: Bot, seed: string): BotAnswer {
  if (!s.play?.card) throw new Error("No card in play to answer");
  return botAnswer(bot, s.play.card, turnRandom(seed, s.turn));
}

// ---------- Checking a match ----------

// What you did, in order, as the browser sends it to be checked: on your turns, the card you sent or a pass; on the
// bot's, your answer to its card (picked, how long it took in ms, and whether you used your time-out on it).
export type MatchAction = { kind: "play"; card: string } | { kind: "pass" } | { kind: "answer"; picked: AnswerPick; ms: number; timeOut?: boolean };

// A turn as it went: who sent what, and what came of it. ms and timedOut: your answers' (to the bot's cards). botMs:
// how long the bot visibly took over yours (botThinkMs), which the screen waits out.
export type MatchTurn = {
  turn: number;
  by: Side;
  cardId: string | null;
  result: "pass" | "stop" | "goal";
  picked: AnswerPick;
  points: number;
  ms?: number;
  timedOut?: boolean;
  botMs?: number;
};

export type MatchSetup = {
  mine: readonly MatchCard[];
  theirs: readonly MatchCard[];
  first: Side;
  seed: string;
  bot: Bot;
  relaxed: boolean;
  extraTime: boolean;
  yourMisses: ReadonlySet<string>; // what the bot's tricky aim looks for: the questions you'd missed at kick-off
};

export type Replayed = {
  state: MatchState;
  turns: MatchTurn[];
  // Your answers to the bot's cards: whether right (in time), and how long each took.
  answers: { card: MatchCard; correct: boolean; ms: number }[];
  finished: boolean; // false: the actions stop before the final whistle (you left)
};

// A slack on each answer clock for the screen's own timing (the clock and the click are measured in the browser).
export const ANSWER_SLACK_MS = 1500;

// The match replayed from its kick-off with what you did: every card you sent must be one you held and could afford, on
// your turn; every answer must come on the bot's. The bot does what it did on the screen, from the same seed. An
// answer given after its clock ran out counts as none (a goal for the bot), as on the screen; relaxed matches have no
// clock. Actions that stop before the final whistle are a match you left. A string says what doesn't fit.
export function replayMatch(setup: MatchSetup, actions: readonly MatchAction[]): Replayed | string {
  let s = startMatch(setup.mine, setup.theirs, setup.first);
  const turns: MatchTurn[] = [];
  const answers: Replayed["answers"] = [];
  let i = 0;
  const step = (next: MatchState | null, what: string): MatchState | string => next ?? `Turn ${s.turn}: ${what}`;
  while (s.phase !== "over") {
    if (s.active === "me") {
      const action = actions[i];
      if (!action) return { state: s, turns, answers, finished: false };
      i++;
      if (action.kind === "pass") {
        const passed = step(passTurn(s), "a pass isn't possible now");
        if (typeof passed === "string") return passed;
        s = passed;
        turns.push({ turn: s.turn, by: "me", cardId: null, result: "pass", picked: null, points: 0 });
      } else if (action.kind === "play") {
        const played = step(playCard(s, action.card), "that card isn't one you hold and can afford");
        if (typeof played === "string") return played;
        const reply = botReply(played, setup.bot, setup.seed);
        const sent = played.play?.card;
        const answered = step(answerCard(played, reply.picked), "the bot's answer doesn't fit");
        if (typeof answered === "string") return answered;
        s = answered;
        turns.push({ turn: s.turn, by: "me", cardId: action.card, result: s.play?.result ?? "stop", picked: reply.picked, points: s.play?.points ?? 0, botMs: sent ? botThinkMs(reply, sent.seconds) : 0 });
      } else {
        return `Turn ${s.turn}: it was your turn to send a card`;
      }
    } else {
      const card = botMove(s, setup.bot, setup.seed, setup.yourMisses);
      if (!card) {
        s = passTurn(s) as MatchState;
        turns.push({ turn: s.turn, by: "bot", cardId: null, result: "pass", picked: null, points: 0 });
      } else {
        s = playCard(s, card.id) as MatchState;
        const action = actions[i];
        if (!action) return { state: s, turns, answers, finished: false };
        i++;
        if (action.kind !== "answer") return `Turn ${s.turn}: it was your turn to answer`;
        if (action.timeOut) {
          if (setup.relaxed) return `Turn ${s.turn}: a relaxed match has no clock to stop`;
          const paused = step(takeTimeOut(s), "your time-out was used already");
          if (typeof paused === "string") return paused;
          s = paused;
        }
        const seconds = answerSeconds(card.seconds, setup.extraTime) + (action.timeOut ? ANSWER_TIME.timeOut : 0);
        const timedOut = !setup.relaxed && action.ms > seconds * 1000 + ANSWER_SLACK_MS;
        const picked = timedOut ? null : action.picked;
        const answered = step(answerCard(s, picked), "there's no such answer");
        if (typeof answered === "string") return answered;
        s = answered;
        answers.push({ card, correct: picked === "answer", ms: action.ms });
        turns.push({ turn: s.turn, by: "bot", cardId: card.id, result: s.play?.result ?? "goal", picked, points: s.play?.points ?? 0, ms: action.ms, timedOut });
      }
    }
    s = advance(s) as MatchState;
  }
  if (i < actions.length) return "There are moves after the final whistle";
  return { state: s, turns, answers, finished: true };
}

// The least a match could have taken on the screen: the bot's visible thinking over each card you sent, which the
// screen waits out. A match checked as quicker than this wasn't played on a screen.
export const leastMatchMs = (r: Pick<Replayed, "turns">): number => r.turns.reduce((n, t) => n + (t.botMs ?? 0), 0);

// The result: a finished match by its points; one you left is a loss.
export const outcomeOf = (r: Pick<Replayed, "state" | "finished">): Outcome =>
  !r.finished ? "loss" : r.state.winner === "me" ? "win" : r.state.winner === "draw" ? "draw" : "loss";

// What a result moves your trophies by: nothing for a relaxed match or an exam.
export const trophyChange = (outcome: Outcome, { relaxed, exam }: { relaxed: boolean; exam: boolean }): number => (relaxed || exam ? 0 : TROPHIES[outcome]);
export const trophiesAfter = (trophies: number, change: number): number => Math.max(0, trophies + change);

// What you're asked in a match, sorted for its intro: how many of each reason ("2 missed before, 2 fading, 3 new to
// you, 1 rotation").
export function reasonsOf(cards: readonly Pick<MatchCard, "reason">[]): Record<OpponentReason, number> {
  const counts: Record<OpponentReason, number> = { missed: 0, fading: 0, new: 0, rotation: 0 };
  for (const c of cards) if (c.reason) counts[c.reason]++;
  return counts;
}

// Whether a topic (or a study set or path in it) is ready for a match, or what it needs first: more questions written,
// or more of your player cards there.
export type Readiness = { kind: "ready" } | { kind: "questions" | "cards"; has: number; needs: number };
export function matchReadiness({ arena, scope, cards }: { arena: number; scope: number | null; cards: number }): Readiness {
  if (arena < READY.arena) return { kind: "questions", has: arena, needs: READY.arena };
  if (scope != null && scope < READY.scope) return { kind: "questions", has: scope, needs: READY.scope };
  if (cards < READY.cards) return { kind: "cards", has: cards, needs: READY.cards };
  return { kind: "ready" };
}
