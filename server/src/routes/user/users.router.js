import express from "express";
import { httpGetPublicUserByUsername } from "./user.controller.js";
import { authoredInput, getAuthoredSets } from "../studySets/studySets.controller.ts";
import { validate } from "../../middleware/validate.ts";
import { createCacheMiddleware } from "../../middleware/cache.middleware.js";

const usersRouter = express.Router();

// Public profiles, cached. (Searching for people to add as a set's reviewers is GET /api/study-sets/:id/reviewers/search.)
usersRouter.get("/:username", createCacheMiddleware.users(), httpGetPublicUserByUsername);
usersRouter.get("/:username/cards", validate(authoredInput), createCacheMiddleware.cards(), getAuthoredSets);

export default usersRouter;
