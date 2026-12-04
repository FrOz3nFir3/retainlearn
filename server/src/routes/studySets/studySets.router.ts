// /api/study-sets: studying a set, and making and editing one. Its content and history are public, like its page; your
// progress and answers are your own; saving changes is for its reviewers, suggesting them for everyone else signed in
// (PLAN 14.14, point 7).
import { Router } from "express";
import { requireAuthenticationWithCSRF } from "#middleware/auth.middleware.js";
import { validate } from "#middleware/validate.ts";
import { jsonErrors } from "#middleware/routeHelpers.ts";
import { answersInput, deleteQuizProgress, getProgress, getStudySet, orderInput, postAnswers, putOrder, resetQuizInput, setInput } from "./studySets.controller.ts";
import {
  addReviewersInput,
  changesInput,
  deleteMySuggestion,
  deleteReviewer,
  getHistory,
  getReviewerSearch,
  getReviewers,
  getSuggestions,
  historyInput,
  newSetInput,
  postChanges,
  postReport,
  postReview,
  postReviewers,
  postStudySet,
  postUndo,
  putMySuggestion,
  removeReviewerInput,
  reportInput,
  reviewInput,
  reviewerSearchInput,
  setOnlyInput,
  suggestInput,
  undoInput,
} from "./editing.controller.ts";

const studySetsRouter = Router();
const signedIn = requireAuthenticationWithCSRF;

studySetsRouter.post("/", signedIn, validate(newSetInput), postStudySet);
studySetsRouter.get("/:id", validate(setInput), getStudySet);
studySetsRouter.get("/:id/progress", signedIn, validate(setInput), getProgress);
studySetsRouter.delete("/:id/progress/quiz", signedIn, validate(resetQuizInput), deleteQuizProgress);
studySetsRouter.post("/:id/answers", signedIn, validate(answersInput), postAnswers);
studySetsRouter.put("/:id/order", signedIn, validate(orderInput), putOrder);

studySetsRouter.post("/:id/changes", signedIn, validate(changesInput), postChanges);
studySetsRouter.get("/:id/suggestions", signedIn, validate(setOnlyInput), getSuggestions);
studySetsRouter.put("/:id/suggestions/mine", signedIn, validate(suggestInput), putMySuggestion);
studySetsRouter.delete("/:id/suggestions/mine", signedIn, validate(setOnlyInput), deleteMySuggestion);
studySetsRouter.post("/:id/suggestions/:suggestionId/review", signedIn, validate(reviewInput), postReview);
studySetsRouter.get("/:id/history", validate(historyInput), getHistory);
studySetsRouter.post("/:id/history/:entryId/undo", signedIn, validate(undoInput), postUndo);
studySetsRouter.get("/:id/reviewers", signedIn, validate(setOnlyInput), getReviewers);
studySetsRouter.get("/:id/reviewers/search", signedIn, validate(reviewerSearchInput), getReviewerSearch);
studySetsRouter.post("/:id/reviewers", signedIn, validate(addReviewersInput), postReviewers);
studySetsRouter.delete("/:id/reviewers/:username", signedIn, validate(removeReviewerInput), deleteReviewer);
studySetsRouter.post("/:id/report", signedIn, validate(reportInput), postReport);
studySetsRouter.use(jsonErrors);

export default studySetsRouter;
