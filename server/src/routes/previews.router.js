import express from "express";
import { getPreview, previewInput } from "#controllers/previews.controller.ts";
import { validate } from "#middleware/validate.ts";

const previewsRouter = express.Router();

previewsRouter.get("/", validate(previewInput), getPreview);

export default previewsRouter;
