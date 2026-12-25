// /api/report-card: your report card, and the days you studied in an earlier year, for signed-in players.
import { Router } from "express";
import { requireAuthenticationWithCSRF } from "#middleware/auth.middleware.js";
import { validate } from "#middleware/validate.ts";
import { jsonErrors } from "#middleware/routeHelpers.ts";
import { getReportCard, getStudyDays, reportCardInput, studyDaysInput } from "./reportCard.controller.ts";

const reportCardRouter = Router();

reportCardRouter.get("/", requireAuthenticationWithCSRF, validate(reportCardInput), getReportCard);
reportCardRouter.get("/days", requireAuthenticationWithCSRF, validate(studyDaysInput), getStudyDays);
reportCardRouter.use(jsonErrors);

export default reportCardRouter;
