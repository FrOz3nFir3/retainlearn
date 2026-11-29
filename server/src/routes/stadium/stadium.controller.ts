// /api/stadium (Phase 4): the stadium's page, your player cards, matches against bots, the daily penalties and
// training. What each does is in services/stadium.ts; here, the requests and answers.
import type { Request, Response } from "express";
import {
  CampusQuery,
  MatchFinish,
  MatchKickoff,
  MatchParams,
  NewMatch,
  PenaltiesFinish,
  PenaltiesQuery,
  PenaltiesStart,
  PlayerCardsQuery,
  SaveTraining,
  StadiumQuery,
  StadiumScope,
  TrainingQuery,
  dayKey,
} from "@retainlearn/core";
import type { When } from "@retainlearn/core";
import { inputOf } from "#middleware/validate.ts";
import { userIdOf } from "#middleware/routeHelpers.ts";
import { playerOf, setStadiumLast } from "#models/players/players.model.ts";
import { matchOf } from "#models/matches/matches.model.ts";
import { penaltiesTryById } from "#models/dailyPenalties/dailyPenalties.model.ts";
import { subjectsFromProgress } from "#services/campus.ts";
import {
  beginPenalties,
  dealMatch,
  endPenalties,
  finishMatch,
  isRefused,
  kickOffMatch,
  penaltiesView,
  playerCardsPage,
  saveTraining,
  stadiumHub,
  trainingView,
} from "#services/stadium.ts";
import type { Refused } from "#services/stadium.ts";

export const hubInput = { query: StadiumQuery };
export const choiceInput = { query: CampusQuery, body: StadiumScope };
export const cardsInput = { query: PlayerCardsQuery };
export const newMatchInput = { query: CampusQuery, body: NewMatch };
export const kickoffInput = { params: MatchParams, query: CampusQuery, body: MatchKickoff };
export const finishMatchInput = { params: MatchParams, query: CampusQuery, body: MatchFinish };
export const penaltiesInput = { query: PenaltiesQuery };
export const startPenaltiesInput = { query: CampusQuery, body: PenaltiesStart };
export const finishPenaltiesInput = { params: MatchParams, query: CampusQuery, body: PenaltiesFinish };
export const trainingInput = { query: TrainingQuery };
export const saveTrainingInput = { query: CampusQuery, body: SaveTraining };

// Signed in or not, on the routes everyone can read (auth.middleware.js puts the token on req when there's one).
const viewerOf = (req: Request): string | null => (req as Request & { token?: { id?: string } }).token?.id ?? null;
const todayIn = (tz: string): When => ({ today: dayKey(new Date(), tz), timeZone: tz });
const reply = (res: Response, result: unknown, status = 200) =>
  isRefused(result) ? res.status((result as Refused).status).json({ error: (result as Refused).error }) : res.status(status).json(result);
// Your player, made at your first visit if it isn't yet: what a match or the penalties change lives there.
const ensurePlayer = (userId: string, tz: string, when: When) => playerOf(userId, tz, () => subjectsFromProgress(userId, when));

// GET /api/stadium?tz=…&subject=…&topic=…
export async function getHub(req: Request, res: Response) {
  const { query } = inputOf<typeof hubInput>(res);
  res.json(await stadiumHub(viewerOf(req), query, todayIn(query.tz)));
}

// PUT /api/stadium/choice?tz=…  { subject, topic, set?, path? }
export async function putChoice(req: Request, res: Response) {
  const { query, body } = inputOf<typeof choiceInput>(res);
  const me = userIdOf(req);
  await ensurePlayer(me, query.tz, todayIn(query.tz));
  await setStadiumLast(me, { subject: body.subject, topic: body.topic, set: body.set ?? null, path: body.path ?? null });
  res.json({ ok: true });
}

// GET /api/stadium/cards?tz=…&subject=…&topic=…[&set=…|&path=…]&search=…&show=…&page=…
export async function getCards(req: Request, res: Response) {
  const { query } = inputOf<typeof cardsInput>(res);
  reply(res, await playerCardsPage(userIdOf(req), query, todayIn(query.tz)));
}

// POST /api/stadium/matches?tz=…  NewMatch
export async function postMatch(req: Request, res: Response) {
  const { query, body } = inputOf<typeof newMatchInput>(res);
  const me = userIdOf(req);
  const when = todayIn(query.tz);
  await ensurePlayer(me, query.tz, when);
  reply(res, await dealMatch(me, body, when, new Date()), 201);
}

// POST /api/stadium/matches/:id/kickoff?tz=…  { relaxed }
export async function postKickoff(req: Request, res: Response) {
  const { params, body } = inputOf<typeof kickoffInput>(res);
  const match = await matchOf(params.id, userIdOf(req));
  if (!match) return res.status(404).json({ error: "There's no such match." });
  reply(res, await kickOffMatch(match, body.relaxed, new Date()));
}

// POST /api/stadium/matches/:id/finish?tz=…  MatchFinish
export async function postMatchFinish(req: Request, res: Response) {
  const { params, query, body } = inputOf<typeof finishMatchInput>(res);
  const me = userIdOf(req);
  const match = await matchOf(params.id, me);
  if (!match) return res.status(404).json({ error: "There's no such match." });
  reply(res, await finishMatch(me, match, body, todayIn(query.tz), new Date()));
}

// GET /api/stadium/penalties?tz=…&subject=…&topic=…
export async function getPenalties(req: Request, res: Response) {
  const { query } = inputOf<typeof penaltiesInput>(res);
  reply(res, await penaltiesView(viewerOf(req), query, todayIn(query.tz)));
}

// POST /api/stadium/penalties?tz=…  { subject, topic }
export async function postPenalties(req: Request, res: Response) {
  const { query, body } = inputOf<typeof startPenaltiesInput>(res);
  const me = userIdOf(req);
  const when = todayIn(query.tz);
  await ensurePlayer(me, query.tz, when);
  reply(res, await beginPenalties(me, body, when, new Date()), 201);
}

// POST /api/stadium/penalties/:id/finish?tz=…  { shots }
export async function postPenaltiesFinish(req: Request, res: Response) {
  const { params, query, body } = inputOf<typeof finishPenaltiesInput>(res);
  const me = userIdOf(req);
  const tried = await penaltiesTryById(params.id, me);
  if (!tried) return res.status(404).json({ error: "There are no such penalties." });
  reply(res, await endPenalties(me, tried, body.shots, todayIn(query.tz), new Date()));
}

// GET /api/stadium/training?tz=…&subject=…&topic=…[&set=…|&path=…]
export async function getTraining(req: Request, res: Response) {
  const { query } = inputOf<typeof trainingInput>(res);
  reply(res, await trainingView(userIdOf(req), query, todayIn(query.tz)));
}

// POST /api/stadium/training?tz=…  SaveTraining
export async function postTraining(req: Request, res: Response) {
  const { query, body } = inputOf<typeof saveTrainingInput>(res);
  const me = userIdOf(req);
  const when = todayIn(query.tz);
  await ensurePlayer(me, query.tz, when);
  reply(res, await saveTraining(me, body, when, new Date()));
}
