// /api/stadium (Phase 4): the stadium's page and today's penalties for everyone (a guest takes them in the browser,
// nothing kept); your cards, matches, the penalties' one try and training for whoever's signed in.
import { Router } from "express";
import { requireAuthenticationWithCSRF } from "#middleware/auth.middleware.js";
import { validate } from "#middleware/validate.ts";
import { jsonErrors } from "#middleware/routeHelpers.ts";
import {
  cardsInput,
  choiceInput,
  finishMatchInput,
  finishPenaltiesInput,
  getCards,
  getHub,
  getPenalties,
  getTraining,
  hubInput,
  kickoffInput,
  newMatchInput,
  penaltiesInput,
  postKickoff,
  postMatch,
  postMatchFinish,
  postPenalties,
  postPenaltiesFinish,
  postTraining,
  putChoice,
  saveTrainingInput,
  startPenaltiesInput,
  trainingInput,
} from "./stadium.controller.ts";

const stadiumRouter = Router();
const signedIn = requireAuthenticationWithCSRF;

stadiumRouter.get("/", validate(hubInput), getHub);
stadiumRouter.put("/choice", signedIn, validate(choiceInput), putChoice);
stadiumRouter.get("/cards", signedIn, validate(cardsInput), getCards);
stadiumRouter.post("/matches", signedIn, validate(newMatchInput), postMatch);
stadiumRouter.post("/matches/:id/kickoff", signedIn, validate(kickoffInput), postKickoff);
stadiumRouter.post("/matches/:id/finish", signedIn, validate(finishMatchInput), postMatchFinish);
stadiumRouter.get("/penalties", validate(penaltiesInput), getPenalties);
stadiumRouter.post("/penalties", signedIn, validate(startPenaltiesInput), postPenalties);
stadiumRouter.post("/penalties/:id/finish", signedIn, validate(finishPenaltiesInput), postPenaltiesFinish);
stadiumRouter.get("/training", signedIn, validate(trainingInput), getTraining);
stadiumRouter.post("/training", signedIn, validate(saveTrainingInput), postTraining);
stadiumRouter.use(jsonErrors);

export default stadiumRouter;
