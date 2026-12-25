import express from "express";
import { httpGetPublicUserByUsername } from "./user.controller.js";
import { authoredInput, getAuthoredSets } from "../studySets/studySets.controller.ts";
import { validate } from "../../middleware/validate.ts";
import { createCacheMiddleware } from "../../middleware/cache.middleware.js";
import { getPublicStudyDays, publicDaysInput } from "../reportCard/reportCard.controller.ts";

const usersRouter = express.Router();

// Public profiles, cached, and the days someone studied when they show them, not cached. (Searching for people to add as a set's reviewers is GET /api/study-sets/:id/reviewers/search.)
usersRouter.get("/:username", createCacheMiddleware.users(), httpGetPublicUserByUsername);
usersRouter.get("/:username/cards", validate(authoredInput), createCacheMiddleware.cards(), getAuthoredSets);
usersRouter.get("/:username/days", validate(publicDaysInput), getPublicStudyDays);

export default usersRouter;
