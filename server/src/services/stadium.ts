// The stadium (Phase 4): the data its rules need, put together. Topics and their study sets, your progress and player
// cards in them, what a match, the daily penalties or training is on, and what each one changes when it's done. The
// rules are core's: dealing and checking a match (match.ts), a question's clock and a card's worth (answerTime.ts),
// the penalties (penalties.ts) and training (training.ts).
import type { Types } from "mongoose";
import {
  ANSWER_SLACK_MS,
  BOT_LEVELS,
  BOTS,
  CARDS_PER_PAGE,
  MATCH_XP,
  PENALTIES,
  READY,
  answerSeconds,
  arenaKey,
  cardTopic,
  dealHand,
  effectiveLevel,
  examinerBot,
  isFading,
  isPlayerCard,
  isUnlocked,
  leastMatchMs,
  matchReadiness,
  meetBots,
  newSeed,
  opponentCards,
  outcomeOf,
  pathProgress,
  penaltyPoints,
  plainText,
  playerCardStats,
  poolCardOf,
  replayMatch,
  stepItems,
  timeParts,
  todaysPenalties,
  trainingCards,
  trophyChange,
  unlockedBy,
  yourCard,
} from "@retainlearn/core";
import type {
  AskedAbout,
  Bot,
  BotLevel,
  GivenAnswer,
  MatchFinish,
  MatchResult,
  MatchStart,
  NewMatch,
  Outcome,
  PenaltiesResult,
  PenaltiesView,
  PenaltyQuestion,
  PlayerCardView,
  PlayerCardsPage,
  QuestionProgress,
  SaveTraining,
  SavedTraining,
  ScopeOn,
  StadiumArena,
  StadiumHub,
  StadiumPeriod,
  StadiumQuestion,
  StadiumScopeView,
  TrainingView,
  When,
  z,
} from "@retainlearn/core";
import { setsWithQuestions, stadiumSets, stepSetsOf } from "#models/studySets/studySets.model.ts";
import type { SetQuestions, StadiumSetRow } from "#models/studySets/studySets.model.ts";
import { allProgressOf, progressInSets, saveOutsideClass } from "#models/progress/progress.model.ts";
import type { ProgressForRules } from "#models/progress/progress.model.ts";
import { canSee, pathById, pathsInSubjects, versionOf } from "#models/paths/paths.model.ts";
import type { PathDoc } from "#models/paths/paths.mongo.ts";
import { addBellBonus, addSkill, addXp, finishStadium, pathsOf, stadiumOf } from "#models/players/players.model.ts";
import { countAnswers, finishMatchPeriod } from "#models/activity/activity.model.ts";
import { logStadiumAnswers } from "#models/answers/answers.model.ts";
import type { StadiumAnswer } from "#models/answers/answers.model.ts";
import { cardOf, createMatch, dropDealt, endMatch, kickOff, playingMatch } from "#models/matches/matches.model.ts";
import type { MatchDoc } from "#models/matches/matches.mongo.ts";
import { doneOf, finishPenalties, penaltiesOn, penaltiesTable, penaltiesTry, startPenalties } from "#models/dailyPenalties/dailyPenalties.model.ts";
import type { DailyPenaltiesDoc } from "#models/dailyPenalties/dailyPenalties.mongo.ts";
import { summaryAfter } from "#services/campus.ts";

// A refusal: its status and what to say.
export type Refused = { status: number; error: string };
const refuse = (status: number, error: string): Refused => ({ status, error });
export const isRefused = (x: unknown): x is Refused => typeof x === "object" && x !== null && "error" in x && "status" in x;

type ProgressBySetId = Record<string, ProgressForRules>;
const bySetId = (list: readonly ProgressForRules[]): ProgressBySetId => Object.fromEntries(list.map((p) => [p.setId, p]));
const questionIn = (progress: ProgressBySetId, setId: string, id: string): QuestionProgress | undefined => progress[setId]?.questions?.[id];

// ---------- Topics ----------

// A topic in the stadium: a subject's main topic, named as its first study set has it, and its sets.
export type Topic = { key: string; subject: string; topic: string; sets: StadiumSetRow[] };
export function topicsOf(rows: readonly StadiumSetRow[]): Map<string, Topic> {
  const topics = new Map<string, Topic>();
  for (const row of rows) {
    const key = arenaKey(row.category, row.topic);
    const topic = topics.get(key) ?? { key, subject: row.category, topic: row.topic, sets: [] };
    topic.sets.push(row);
    topics.set(key, topic);
  }
  return topics;
}

// Some of a topic's questions: a study set's (questionIds null: all of them), or a path step's.
type Part = { setId: string; questionIds: readonly string[] | null };
const wholeSets = (sets: readonly StadiumSetRow[]): Part[] => sets.map((s) => ({ setId: s._id, questionIds: s.questionIds }));

// How many questions some parts hold, how many are your player cards, fading, and answered (by you, anywhere).
function countsOf(parts: readonly Part[], progress: ProgressBySetId, when: When): Omit<StadiumScopeView, "_id" | "title"> {
  const counts = { questions: 0, cards: 0, fading: 0, answered: 0 };
  for (const part of parts) {
    for (const id of part.questionIds ?? []) {
      counts.questions++;
      const q = questionIn(progress, part.setId, id);
      if ((q?.right ?? 0) + (q?.wrong ?? 0) > 0) counts.answered++;
      if (isPlayerCard(q)) {
        counts.cards++;
        if (isFading(q, when)) counts.fading++;
      }
    }
  }
  return counts;
}

// Some topics' paths: their subjects' listed public ones and yours, each in the topic all of its steps are in, with the
// questions its steps hold (a question in two steps counted once) and its steps' names (a step's own, else its set's).
// One read of the paths, one of their steps' sets.
export type TopicPath = { doc: PathDoc; parts: Part[]; steps: { setId: string; title: string }[] };
async function pathsOfTopics(topics: readonly Topic[], userId: string | null): Promise<Map<string, TopicPath[]>> {
  const versions = (await pathsInSubjects([...new Set(topics.map((t) => t.subject))], userId))
    .filter((doc) => canSee(doc, userId))
    .map((doc) => ({ doc, version: versionOf(doc) }))
    .filter(({ version }) => version.steps.length > 0);
  const byTopic = new Map<string, TopicPath[]>();
  if (!versions.length) return byTopic;
  const sets = await stepSetsOf(versions.flatMap(({ version }) => version.steps.map((s) => s.setId)));
  for (const topic of topics) {
    const inTopic = new Set(topic.sets.map((s) => s._id));
    const here = versions
      .filter(({ version }) => version.category === topic.subject && version.steps.every((step) => inTopic.has(step.setId)))
      .map(({ doc, version }) => {
        const seen = new Set<string>();
        const parts = version.steps.map((step) => {
          const set = sets.get(step.setId);
          const ids = set ? stepItems(step, set).questions.map((q) => String(q._id)) : [];
          return { setId: step.setId, questionIds: ids.filter((id) => !seen.has(id) && Boolean(seen.add(id))) };
        });
        const steps = version.steps.map((step) => ({ setId: step.setId, title: step.title || sets.get(step.setId)?.title || "A study set" }));
        return { doc, parts, steps };
      })
      .filter((p) => p.parts.some((part) => part.questionIds.length));
    if (here.length) byTopic.set(topic.key, here);
  }
  return byTopic;
}
export const topicPaths = async (topic: Topic, userId: string | null): Promise<TopicPath[]> => (await pathsOfTopics([topic], userId)).get(topic.key) ?? [];

// ---------- The stadium's page ----------

export async function stadiumHub(userId: string | null, ask: { subject?: string | undefined; topic?: string | undefined }, when: When): Promise<StadiumHub> {
  const [progressList, player, tries] = userId
    ? await Promise.all([allProgressOf(userId), stadiumOf(userId), penaltiesOn(userId, when.today)])
    : [[], null, new Map<string, never>()];
  const progress = bySetId(progressList);
  const topics = topicsOf(await stadiumSets(userId, Object.keys(progress)));
  const paths = await pathsOfTopics([...topics.values()], userId);
  const standings = new Map((player?.arenas ?? []).map((a) => [a.key, a]));
  const yours = new Set(player?.subjects ?? []);
  const arenas: StadiumArena[] = [...topics.values()].map((t) => {
    const standing = standings.get(t.key);
    return {
      key: t.key,
      subject: t.subject,
      topic: t.topic,
      ...countsOf(wholeSets(t.sets), progress, when),
      listed: t.sets.filter((s) => s.listed).reduce((n, s) => n + s.questions, 0),
      trophies: standing?.trophies ?? 0,
      beaten: standing?.beaten ?? [],
      penalties: tries.get(t.key) ?? null,
      sets: t.sets.map((s) => ({ _id: s._id, title: s.subtopic, listed: s.listed, ...countsOf(wholeSets([s]), progress, when) })),
      paths: (paths.get(t.key) ?? []).map((p) => ({ _id: String(p.doc._id), title: p.doc.title, steps: p.steps, ...countsOf(p.parts, progress, when) })),
    };
  });
  const ready = (a: StadiumArena) => matchReadiness({ arena: a.questions, scope: null, cards: a.cards }).kind === "ready";
  arenas.sort((a, b) => Number(ready(b)) - Number(ready(a)) || Number(yours.has(b.subject)) - Number(yours.has(a.subject)) || b.cards - a.cards || b.questions - a.questions || a.key.localeCompare(b.key));
  const asked = ask.subject && ask.topic ? arenaKey(ask.subject, ask.topic) : null;
  const last = player?.last ? arenaKey(player.last.subject, player.last.topic) : null;
  const chosen = [asked, last, arenas[0]?.key].find((key): key is string => Boolean(key && topics.has(key))) ?? null;
  return { day: when.today, arenas, last: player?.last ?? null, extraTime: player?.extraTime ?? false, chosen };
}

// The day's match, the timetable's last period (PLAN 5.6): in your stadium topic (the one you chose last, when it's in
// one of your subjects and can be played in), else the topic of your subjects where you hold most cards (then the most
// questions). A match once you hold enough cards there, else its daily penalties; none without a topic to play in.
// Worked out at the day's first campus load, when the timetable is planned.
export async function stadiumPeriod(userId: string, subjects: readonly string[], when: When): Promise<StadiumPeriod | null> {
  if (!subjects.length) return null;
  const [progressList, player] = await Promise.all([allProgressOf(userId), stadiumOf(userId)]);
  const progress = bySetId(progressList);
  const topics = [...topicsOf(await stadiumSets(userId, Object.keys(progress))).values()].filter((t) => subjects.includes(t.subject));
  const playable = topics
    .map((t) => {
      const counts = countsOf(wholeSets(t.sets), progress, when);
      const ready = matchReadiness({ arena: counts.questions, scope: null, cards: counts.cards }).kind === "ready";
      const listed = t.sets.filter((s) => s.listed).reduce((n, s) => n + s.questions, 0);
      return { t, counts, ready, listed };
    })
    .filter((r) => r.ready || r.listed >= READY.penalties);
  const lastKey = player.last ? arenaKey(player.last.subject, player.last.topic) : null;
  const chosen =
    playable.find((r) => r.t.key === lastKey) ??
    playable.toSorted((a, b) => b.counts.cards - a.counts.cards || b.counts.questions - a.counts.questions || a.t.key.localeCompare(b.t.key))[0];
  return chosen ? { arena: chosen.t.key, subject: chosen.t.subject, topic: chosen.t.topic, ready: chosen.ready } : null;
}

// ---------- Questions and cards ----------

type Question = SetQuestions["questions"][number];
type Located = { set: SetQuestions; q: Question; view: StadiumQuestion };

// The questions of some parts, read from their sets, each as the stadium shows it: with its topic line (its flashcard's
// short topic, else the set's subtitle). A question no longer in its set is left out.
function questionsIn(content: ReadonlyMap<string, SetQuestions>, parts: readonly Part[]): Located[] {
  const found: Located[] = [];
  for (const part of parts) {
    const set = content.get(part.setId);
    if (!set) continue;
    const only = part.questionIds ? new Set(part.questionIds) : null;
    const flashcards = new Map(set.flashcards.map((f) => [f._id, f.question]));
    for (const q of set.questions) {
      if (only && !only.has(q._id)) continue;
      const topic = cardTopic(q.flashcardId ? flashcards.get(q.flashcardId) : undefined, set.subtopic);
      found.push({
        set,
        q,
        view: {
          _id: q._id,
          setId: set._id,
          subtopic: set.subtopic,
          topic,
          question: q.question,
          answer: q.answer,
          wrongAnswers: q.wrongAnswers,
          flashcardId: q.flashcardId,
          difficulty: q.difficulty,
          explanation: q.explanation,
        },
      });
    }
  }
  return found;
}

// What a match, your cards or training is on: a topic, or one of its study sets or paths (the ones you can see).
type ScopeAsk = { subject: string; topic: string; set?: string | undefined; path?: string | undefined };
type Scope = { topic: Topic; set: StadiumSetRow | null; path: TopicPath | null; parts: Part[] };
// A scope by name, for the screen.
const scopeOn = (scope: Scope): ScopeOn => ({
  subject: scope.topic.subject,
  topic: scope.topic.topic,
  set: scope.set ? { _id: scope.set._id, title: scope.set.subtopic } : null,
  path: scope.path ? { _id: String(scope.path.doc._id), title: scope.path.doc.title } : null,
});
async function scopeOf(userId: string, ask: ScopeAsk, studied: readonly string[]): Promise<Scope | Refused> {
  const topic = topicsOf(await stadiumSets(userId, studied)).get(arenaKey(ask.subject, ask.topic));
  if (!topic) return refuse(404, "There's no such topic in the stadium.");
  if (ask.set) {
    const set = topic.sets.find((s) => s._id === ask.set);
    return set ? { topic, set, path: null, parts: wholeSets([set]) } : refuse(404, "That study set isn't in this topic.");
  }
  if (ask.path) {
    const path = (await topicPaths(topic, userId)).find((p) => String(p.doc._id) === ask.path);
    return path ? { topic, set: null, path, parts: path.parts } : refuse(404, "That path isn't in this topic.");
  }
  return { topic, set: null, path: null, parts: wholeSets(topic.sets) };
}

const cardView = (l: Located, progress: ProgressBySetId, when: When): PlayerCardView => ({ ...l.view, ...playerCardStats(l.q, questionIn(progress, l.set._id, l.q._id), when) });

// GET /api/stadium/cards: your player cards in a scope, filtered and a page at a time.
export async function playerCardsPage(userId: string, query: ScopeAsk & { search: string; show: string; page: number }, when: When): Promise<PlayerCardsPage | Refused> {
  const progress = bySetId(await allProgressOf(userId));
  const scope = await scopeOf(userId, query, Object.keys(progress));
  if (isRefused(scope)) return scope;
  const content = await setsWithQuestions(scope.parts.map((p) => p.setId));
  const search = query.search.toLowerCase();
  const cards = questionsIn(content, scope.parts)
    .filter((l) => isPlayerCard(questionIn(progress, l.set._id, l.q._id)))
    .map((l) => cardView(l, progress, when))
    .filter((c) => !search || plainText(c.question).toLowerCase().includes(search) || plainText(c.answer).toLowerCase().includes(search));
  const counts = { all: cards.length, fading: cards.filter((c) => c.fading).length, cost: [1, 2, 3, 4].map((n) => cards.filter((c) => c.cost === n).length) };
  const shown = query.show === "all" ? cards : query.show === "fading" ? cards.filter((c) => c.fading) : cards.filter((c) => c.cost === Number(query.show.slice(4)));
  shown.sort((a, b) => Number(b.fading) - Number(a.fading) || b.level - a.level || (a._id < b._id ? -1 : 1));
  const from = (query.page - 1) * CARDS_PER_PAGE;
  return { cards: shown.slice(from, from + CARDS_PER_PAGE), total: shown.length, page: query.page, pages: Math.max(1, Math.ceil(shown.length / CARDS_PER_PAGE)), counts };
}

// ---------- Matches ----------

const aboutOf = (progress: ProgressBySetId, when: When) => (setOf: Map<string, string>) => (id: string): AskedAbout => {
  const q = questionIn(progress, setOf.get(id) ?? "", id);
  return { answered: (q?.right ?? 0) + (q?.wrong ?? 0), missed: q?.missedOn != null, card: isPlayerCard(q), fading: isFading(q, when) };
};

// A match of yours still playing (a tab closed mid-match) is left: a loss, unless it was relaxed or an exam.
async function leavePlaying(userId: string, when: When, at: Date): Promise<MatchStart["left"]> {
  const playing = await playingMatch(userId);
  if (!playing) return null;
  const change = trophyChange("loss", { relaxed: playing.relaxed ?? false, exam: Boolean(playing.exam) });
  if (!(await endMatch(playing._id, { status: "left", outcome: "loss", goldenGoal: false, trophies: change, xp: 0, turns: [], endedAt: at }))) return null;
  if (change) await finishStadium(userId, when.today, { keepStreak: false, subject: null, arena: { key: playing.arena, change, beaten: null } });
  return { outcome: "loss", trophies: change };
}

// POST /api/stadium/matches: dealt here. Your 8 from what the match is on, topped up from its topic (for a final exam,
// from its subject); the bot's 8 from what it's on (core's dealHand and opponentCards); who goes first; and the match's
// own seed, drawn here at kick-off (never the stadium's: a seed you chose could be one the bot plays badly). The bot's
// name, colour and temperament are the ones the stadium showed, from its seed.
export async function dealMatch(userId: string, body: z.infer<typeof NewMatch>, when: When, at: Date): Promise<MatchStart | Refused> {
  const progressList = await allProgressOf(userId);
  const progress = bySetId(progressList);
  const player = await stadiumOf(userId);

  let bot: Bot;
  let level: BotLevel;
  let exam: MatchStart["exam"] = null;
  let arena: string;
  let scopeView: MatchStart["scope"];
  let pool: Located[];
  let handFirst: Located[];
  let handRest: Located[];
  if (body.exam) {
    const doc = await pathById(body.exam);
    if (!doc || !canSee(doc, userId)) return refuse(404, "There's no such path. It may have been deleted, or be private.");
    if (!doc.exam) return refuse(409, "This path has no final exam.");
    const version = versionOf(doc);
    const sets = await stepSetsOf(version.steps.map((s) => s.setId));
    const along = pathProgress({ pathId: body.exam, category: version.category, steps: version.steps, sets, progress, testedOut: (await pathsOf(userId)).testedOut, when });
    if (!along.complete) return refuse(409, `Finish every step first: ${along.done} of ${along.total} done.`);
    const parts = version.steps.map((step) => {
      const set = sets.get(step.setId);
      return { setId: step.setId, questionIds: set ? stepItems(step, set).questions.map((q) => String(q._id)) : [] };
    });
    const subjectSets = progressList.filter((p) => p.setInfo.category === version.category).map((p) => p.setId);
    const content = await setsWithQuestions([...subjectSets, ...parts.map((p) => p.setId)]);
    pool = questionsIn(content, parts);
    handFirst = pool;
    handRest = questionsIn(content, [...new Set([...subjectSets, ...parts.map((p) => p.setId)])].map((setId) => ({ setId, questionIds: null })));
    if (pool.length < READY.scope) return refuse(409, `The final exam needs ${READY.scope} questions in the path; it has ${pool.length}.`);
    bot = examinerBot();
    level = "master";
    exam = { pathId: body.exam, title: version.title };
    arena = `exam:${body.exam}`;
    scopeView = { subject: version.category, topic: version.title, set: null, path: { _id: body.exam, title: version.title } };
  } else {
    const scope = await scopeOf(userId, body.scope as ScopeAsk, Object.keys(progress));
    if (isRefused(scope)) return scope;
    const content = await setsWithQuestions(scope.topic.sets.map((s) => s._id));
    const topicQuestions = questionsIn(content, wholeSets(scope.topic.sets));
    const narrowed = Boolean(scope.set || scope.path);
    pool = narrowed ? questionsIn(content, scope.parts) : topicQuestions;
    handFirst = pool;
    handRest = topicQuestions;
    const yours = topicQuestions.filter((l) => isPlayerCard(questionIn(progress, l.set._id, l.q._id))).length;
    const readiness = matchReadiness({ arena: topicQuestions.length, scope: narrowed ? pool.length : null, cards: yours });
    if (readiness.kind === "questions") return refuse(409, `Matches here need ${readiness.needs} questions; there are ${readiness.has}.`);
    if (readiness.kind === "cards") return refuse(409, `A match deals you ${readiness.needs} of your player cards here; you have ${readiness.has}. Each quiz question you get right is one.`);
    level = body.level;
    const beaten = player.arenas.find((a) => a.key === scope.topic.key)?.beaten ?? [];
    if (!isUnlocked(level, beaten)) return refuse(409, `Beat the ${BOTS[unlockedBy(level) ?? "rookie"].name} bot first.`);
    bot = meetBots(body.seed)[level];
    arena = scope.topic.key;
    scopeView = scopeOn(scope);
  }

  // Your cards, at the level each plays at (one lower while fading).
  const asCard = (l: Located) => {
    const p = questionIn(progress, l.set._id, l.q._id);
    return isPlayerCard(p) ? [{ ...yourCard(poolCardOf(l.q, l.set._id), effectiveLevel(p, when)), view: l.view }] : [];
  };
  const firstCards = handFirst.flatMap(asCard);
  const restCards = handRest.flatMap(asCard);
  if (new Set(restCards.map((c) => c.id)).size < READY.cards) return refuse(409, `A match deals you ${READY.cards} of your player cards; you have ${new Set(restCards.map((c) => c.id)).size}.`);
  const mine = dealHand(firstCards, restCards);
  const setOf = new Map(pool.map((l) => [l.q._id, l.set._id]));
  const theirs = opponentCards(
    pool.map((l) => poolCardOf(l.q, l.set._id)),
    level,
    aboutOf(progress, when)(setOf),
    new Set(mine.map((c) => c.id)),
  );
  const views = new Map(pool.map((l) => [l.q._id, l.view]));
  const misses = theirs.filter((c) => questionIn(progress, c.setId, c.id)?.missedOn != null).map((c) => c.id);

  await dropDealt(userId);
  const left = await leavePlaying(userId, when, at);
  const seed = newSeed();
  const first = Math.random() < 0.5 ? "me" : "bot";
  const relaxed = false; // chosen at kick-off
  const strip = ({ view: _view, ...card }: (typeof mine)[number]) => card;
  const doc = await createMatch({
    userId,
    day: when.today,
    arena,
    subject: scopeView.subject,
    topic: scopeView.topic,
    setId: scopeView.set?._id ?? null,
    pathId: exam ? null : (scopeView.path?._id ?? null),
    exam: exam?.pathId ?? null,
    bot,
    seed,
    relaxed,
    extraTime: player.extraTime,
    first,
    mine: mine.map(strip),
    theirs,
    misses,
    dealtAt: at,
  } as Parameters<typeof createMatch>[0]);
  return {
    _id: String(doc._id),
    bot,
    seed,
    relaxed,
    extraTime: player.extraTime,
    exam,
    scope: scopeView,
    first,
    mine: mine.map((c) => ({ ...c.view, ...strip(c), fading: isFading(questionIn(progress, c.setId, c.id), when) })),
    theirs: theirs.map((c) => ({ ...(views.get(c.id) as StadiumQuestion), ...c })),
    misses,
    left,
  };
}

// The bot as it was met, from the match (every match keeps one).
function botOf(stored: MatchDoc["bot"]): Bot {
  if (!stored) throw new Error("A match without its bot");
  return { level: stored.level, name: stored.name, color: stored.color, temperament: stored.temperament, examiner: stored.examiner ?? false };
}

// Answers given in the stadium, saved to each set's progress as a class's are (once per key and number), and what
// they changed: the questions, as they are now, and the player cards won.
async function saveStadiumAnswers(userId: string, key: string, seq: number, when: When, answers: readonly StadiumAnswer[], at: Date) {
  const sets = await setsWithQuestions(answers.map((a) => a.setId));
  const questions: Record<string, QuestionProgress> = {};
  let earned = 0;
  let xp = 0;
  let saved = false;
  for (const [setId, set] of sets) {
    const given: GivenAnswer[] = answers.filter((a) => a.setId === setId).map((a) => ({ kind: "question", itemId: a.questionId, correct: a.correct }));
    if (!given.length) continue;
    const change = await saveOutsideClass(userId, set, { key, seq, timeZone: when.timeZone ?? "UTC", answers: given }, at);
    saved ||= change.saved;
    Object.assign(questions, change.questions);
    earned += change.earned;
    xp += change.xp;
  }
  return { saved, questions, earned, xp };
}

// POST /api/stadium/matches/:id/finish: what you did, replayed from kick-off with the cards and seed kept here (core's
// replayMatch) and checked: the times your answers took must fit in how long the match has lasted. Then it counts,
// once: your trophies and the ladder (a timed match against a bot), XP (a match finished), your cards (the bot's
// questions you answered), the streak and the day's match period (a match finished), and a final exam won's skill.
// POST /api/stadium/matches/:id/kickoff: a match dealt, begun, timed or relaxed (a final exam is always timed).
export async function kickOffMatch(match: MatchDoc, choice: { relaxed: boolean; extraTime?: boolean | undefined }, at: Date): Promise<{ relaxed: boolean } | Refused> {
  if (match.status !== "dealt") return refuse(409, "This match has kicked off already.");
  if (choice.relaxed && match.exam) return refuse(400, "A final exam is always timed.");
  return (await kickOff(match._id, choice, at)) ? { relaxed: choice.relaxed } : refuse(409, "This match has kicked off already.");
}

export async function finishMatch(userId: string, match: MatchDoc, body: z.infer<typeof MatchFinish>, when: When, at: Date): Promise<MatchResult | Refused> {
  if (match.status === "dealt") return refuse(409, "This match hasn't kicked off yet.");
  if (match.status !== "playing") return refuse(409, "This match is over.");
  const replayed = replayMatch(
    {
      mine: match.mine.map(cardOf),
      theirs: match.theirs.map(cardOf),
      first: match.first,
      seed: match.seed,
      bot: botOf(match.bot),
      relaxed: match.relaxed ?? false,
      extraTime: match.extraTime ?? false,
      yourMisses: new Set((match.misses ?? []).map(String)),
    },
    body.actions,
  );
  if (typeof replayed === "string") return refuse(400, replayed);
  if (!replayed.finished && !body.left) return refuse(400, "The match isn't over yet: send left if you left it.");
  const lasted = at.getTime() - new Date(match.startedAt ?? match.dealtAt).getTime(); // from kick-off
  const took = replayed.answers.reduce((n, a) => n + a.ms, 0);
  if (took > lasted + ANSWER_SLACK_MS) return refuse(400, "Those answers took longer than the match has lasted.");
  // The bot thinks for at least 4 seconds over each card you send, and the screen waits for it: a match checked as
  // quicker than that wasn't played on one (a script dealing and finishing matches to farm trophies).
  if (lasted < leastMatchMs(replayed) * 0.9) return refuse(400, "That match was quicker than the bot can think.");

  const outcome: Outcome = outcomeOf(replayed);
  const isExam = Boolean(match.exam);
  const change = trophyChange(outcome, { relaxed: match.relaxed ?? false, exam: isExam });
  const standing = await stadiumOf(userId);
  const before = standing.arenas.find((a) => a.key === match.arena)?.beaten ?? [];
  const beat = outcome === "win" && !match.relaxed && !isExam ? botOf(match.bot).level : null;
  const unlocked = beat && !before.includes(beat) ? (BOT_LEVELS[BOT_LEVELS.indexOf(beat) + 1] ?? null) : null;
  const xp = replayed.finished ? MATCH_XP[outcome] : 0;
  const ended = await endMatch(match._id, {
    status: replayed.finished ? "finished" : "left",
    outcome,
    points: { me: replayed.state.me.points, bot: replayed.state.bot.points },
    goldenGoal: replayed.state.goldenGoal,
    trophies: change,
    xp,
    turns: replayed.turns,
    endedAt: at,
  });
  if (!ended) return refuse(409, "This match is over.");

  // What follows. The match has counted as ended by now, so a failure here is logged rather than refused.
  const answers: StadiumAnswer[] = replayed.answers.map((a) => ({ setId: a.card.setId, questionId: a.card.id, correct: a.correct, ms: a.ms }));
  let saved = { questions: {} as Record<string, QuestionProgress>, earned: 0 };
  let streak = { count: 0, firstToday: false };
  let trophies = 0;
  let bonus = 0;
  let skill: MatchResult["skill"] = null;
  try {
    saved = await saveStadiumAnswers(userId, `match:${String(match._id)}`, 1, when, answers, at);
    await Promise.all([logStadiumAnswers(userId, "match", answers, at), countAnswers(userId, when.today, answers.length, xp), addXp(userId, xp)]);
    if (replayed.finished) {
      bonus = await finishMatchPeriod(userId, when.today, at);
      await addBellBonus(userId, bonus);
    }
    // The subject's summary in the topics you study there, which a match leaves as they are.
    const onCampus = standing.topics.has(match.subject) ? { topics: standing.topics.get(match.subject) ?? null } : undefined;
    const subject = answers.length ? await summaryAfter(userId, { category: match.subject, topic: match.topic, kind: "match" }, onCampus, when) : null;
    const done = await finishStadium(userId, when.today, { keepStreak: replayed.finished, subject, arena: isExam ? null : { key: match.arena, change, beaten: beat } });
    streak = { count: done.streak.count, firstToday: done.firstToday };
    trophies = done.trophies;
    if (isExam && outcome === "win") {
      const earned = await addSkill(userId, { pathId: String(match.exam), title: match.topic, at });
      skill = { pathId: String(match.exam), title: earned.title, at: earned.at.toISOString() };
    }
  } catch (error) {
    console.error("After finishing a match:", error);
  }
  return {
    outcome,
    finished: replayed.finished,
    points: { me: replayed.state.me.points, bot: replayed.state.bot.points },
    goldenGoal: replayed.state.goldenGoal,
    trophies: match.relaxed || isExam ? null : { change, total: trophies },
    xp: xp + bonus,
    unlocked,
    skill,
    questions: saved.questions,
    earned: saved.earned,
    streak,
    timetableDone: bonus > 0,
  };
}

// ---------- The daily penalties ----------

type Today = { topic: Topic; picks: { located: Located; order: ("answer" | number)[]; seconds: number }[] };

// Today's five in a topic, from its listed sets (everyone takes the same): drawn by core's todaysPenalties.
async function todaysFive(subject: string, topic: string, when: When): Promise<Today | Refused> {
  const found = topicsOf(await stadiumSets(null, [])).get(arenaKey(subject, topic));
  if (!found) return refuse(404, "There's no such topic in the stadium.");
  const content = await setsWithQuestions(found.sets.map((s) => s._id));
  const located = questionsIn(content, wholeSets(found.sets));
  if (located.length < READY.penalties) return refuse(409, `The daily penalties need ${READY.penalties} questions in this topic's listed study sets; it has ${located.length}.`);
  const byId = new Map(located.map((l) => [l.q._id, l]));
  const picks = todaysPenalties(
    located.map((l) => ({ id: l.q._id, options: l.q.wrongAnswers.length })),
    when.today,
    found.key,
  );
  return {
    topic: found,
    picks: picks.map(({ question, order }) => {
      const l = byId.get(question.id) as Located;
      return { located: l, order, seconds: timeParts(l.q).seconds };
    }),
  };
}

const penaltyView = ({ located: { view, q }, order, seconds }: Today["picks"][number]): PenaltyQuestion => ({
  _id: view._id,
  setId: view.setId,
  subtopic: view.subtopic,
  topic: view.topic,
  flashcardId: view.flashcardId,
  difficulty: view.difficulty,
  explanation: view.explanation,
  question: view.question,
  options: order.map((pick) => ({ pick, text: pick === "answer" ? q.answer : (q.wrongAnswers[pick] ?? "") })),
  seconds,
});
const tryView = (t: DailyPenaltiesDoc) => ({ _id: String(t._id), status: t.status ?? "started", ...doneOf(t) });

// GET /api/stadium/penalties: today's five for everyone; your try and today's table, signed in (the table once your
// try is done).
export async function penaltiesView(userId: string | null, ask: { subject: string; topic: string }, when: When): Promise<PenaltiesView | Refused> {
  const today = await todaysFive(ask.subject, ask.topic, when);
  if (isRefused(today)) return today;
  const mine = userId ? await penaltiesTry(userId, today.topic.key, when.today) : null;
  return {
    day: when.today,
    subject: today.topic.subject,
    topic: today.topic.topic,
    questions: today.picks.map(penaltyView),
    you: mine ? tryView(mine) : null,
    table: mine?.status === "done" ? await penaltiesTable(today.topic.key, when.today, userId) : null,
  };
}

// POST /api/stadium/penalties: today's one try in a topic, begun.
export async function beginPenalties(userId: string, ask: { subject: string; topic: string }, when: When, at: Date): Promise<ReturnType<typeof tryView> | Refused> {
  const today = await todaysFive(ask.subject, ask.topic, when);
  if (isRefused(today)) return today;
  const started = await startPenalties({
    userId,
    arena: today.topic.key,
    subject: today.topic.subject,
    topic: today.topic.topic,
    day: when.today,
    extraTime: (await stadiumOf(userId)).extraTime,
    questions: today.picks.map((p) => ({ questionId: p.located.q._id, setId: p.located.set._id, seconds: p.seconds, options: p.located.q.wrongAnswers.length })),
    at,
  });
  if (started === "taken") return refuse(409, "You've taken today's penalties in this topic already. New ones tomorrow.");
  return tryView(started);
}

// POST /api/stadium/penalties/:id/finish: the shots marked here, against the clocks kept with the try (a shot after
// its clock ran out misses): a goal is 60 and up to 40 for speed (core's penaltyPoints); the ones not taken are
// misses. Once only. All five taken: XP, the streak and the day's match period. Today's questions are public (a guest
// takes them), so the times are the browser's; they must fit in how long the try has lasted.
export async function endPenalties(userId: string, t: DailyPenaltiesDoc, shots: readonly { picked: "answer" | number | null; ms: number }[], when: When, at: Date): Promise<PenaltiesResult | Refused> {
  if (t.status !== "started") return refuse(409, "These penalties are finished.");
  if (t.day !== when.today) return refuse(409, "These penalties were another day's.");
  const questions = t.questions ?? [];
  if (shots.length > questions.length) return refuse(400, "There are more shots than penalties.");
  const took = shots.reduce((n, s) => n + s.ms, 0);
  if (took > at.getTime() - new Date(t.startedAt).getTime() + ANSWER_SLACK_MS) return refuse(400, "Those shots took longer than the penalties have lasted.");
  const marked: { questionId: Types.ObjectId; setId: string; picked: "answer" | number | null; ms: number; goal: boolean; points: number }[] = [];
  for (const [i, shot] of shots.entries()) {
    const q = questions[i];
    if (!q?.questionId) break;
    if (typeof shot.picked === "number" && shot.picked >= (q.options ?? 0)) return refuse(400, `Penalty ${i + 1}: there's no such answer.`);
    const inTime = shot.ms <= answerSeconds(q.seconds ?? 0, t.extraTime ?? false) * 1000 + ANSWER_SLACK_MS;
    const goal = inTime && shot.picked === "answer";
    marked.push({ questionId: q.questionId, setId: String(q.setId), picked: shot.picked, ms: shot.ms, goal, points: penaltyPoints(goal, shot.ms, q.seconds ?? 0) });
  }
  const score = marked.reduce((n, s) => n + s.points, 0);
  const goals = marked.filter((s) => s.goal).length;
  const all = marked.length === questions.length;
  if (!(await finishPenalties(t._id, { shots: marked.map(({ setId: _setId, ...shot }) => shot), score, goals, doneAt: at }))) return refuse(409, "These penalties are finished.");

  const xp = all ? PENALTIES.xp : 0;
  let bonus = 0;
  let streak = { count: 0, firstToday: false };
  try {
    const answers = marked.map((s) => ({ setId: s.setId, questionId: String(s.questionId), correct: s.goal, ms: s.ms }));
    await Promise.all([logStadiumAnswers(userId, "penalties", answers, at), countAnswers(userId, when.today, answers.length, xp), addXp(userId, xp)]);
    if (all) {
      bonus = await finishMatchPeriod(userId, when.today, at);
      await addBellBonus(userId, bonus);
    }
    const done = await finishStadium(userId, when.today, { keepStreak: all, subject: null, arena: null });
    streak = { count: done.streak.count, firstToday: done.firstToday };
  } catch (error) {
    console.error("After finishing the daily penalties:", error);
  }
  return {
    score,
    goals: questions.map((_, i) => Boolean(marked[i]?.goal)),
    xp: xp + bonus,
    table: await penaltiesTable(t.arena, t.day, userId),
    streak,
    timetableDone: bonus > 0,
  };
}

// ---------- Training ----------

// GET /api/stadium/training: a session's cards, your fading ones in a scope (core's trainingCards).
export async function trainingView(userId: string, ask: ScopeAsk, when: When): Promise<TrainingView | Refused> {
  const progress = bySetId(await allProgressOf(userId));
  const scope = await scopeOf(userId, ask, Object.keys(progress));
  if (isRefused(scope)) return scope;
  const content = await setsWithQuestions(scope.parts.map((p) => p.setId));
  const located = questionsIn(content, scope.parts).map((l) => ({ id: l.q._id, l, progress: questionIn(progress, l.set._id, l.q._id) }));
  const fading = located.filter((c) => isFading(c.progress, when));
  return { cards: trainingCards(fading, when).map((c) => cardView(c.l, progress, when)), fading: fading.length, scope: scopeOn(scope) };
}

// POST /api/stadium/training: a session's answers, each to one of your player cards in its set, saved as a class's are
// (once per session and batch number), with a quiz's XP. Training keeps no streak and no period.
export async function saveTraining(userId: string, body: z.infer<typeof SaveTraining>, when: When, at: Date): Promise<SavedTraining | Refused> {
  const progress = await progressInSets(userId, body.answers.map((a) => a.setId));
  const content = await setsWithQuestions(body.answers.map((a) => a.setId));
  for (const a of body.answers) {
    if (!content.get(a.setId)?.questions.some((q) => q._id === a.questionId)) return refuse(400, `${a.questionId} isn't one of that set's questions.`);
    if (!isPlayerCard(questionIn(progress, a.setId, a.questionId))) return refuse(400, `${a.questionId} isn't one of your player cards.`);
  }
  const saved = await saveStadiumAnswers(userId, `training:${body.session}`, body.seq, when, body.answers, at);
  if (!saved.saved) return { saved: false, questions: {}, xp: 0 };
  try {
    await Promise.all([logStadiumAnswers(userId, "training", body.answers, at), countAnswers(userId, when.today, body.answers.length, saved.xp), addXp(userId, saved.xp)]);
  } catch (error) {
    console.error("After saving training:", error);
  }
  return { saved: true, questions: saved.questions, xp: saved.xp };
}
