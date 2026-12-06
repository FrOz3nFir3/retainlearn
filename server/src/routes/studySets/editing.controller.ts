// Making and editing a study set (PLAN 14.14, point 7): a new set (POST /api/study-sets), and under /api/study-sets/:id
// a save by its editors, suggestions from anyone else and their review, history with undo, its reviewers and reports.
// Editors are the set's reviewers (its author is one). The work is in studySetEdits.model.ts; here, who may, and what
// each outcome answers.
import type { Request, Response } from "express";
import {
  HistoryEntryParams,
  NewStudySet,
  REVIEWER_SEARCH_PER_PAGE,
  ReviewerParams,
  ReviewerSearchQuery,
  ReviewersAdd,
  SetParams,
  StudySetHistoryQuery,
  StudySetReport,
  StudySetSave,
  StudySetSuggest,
  SuggestionParams,
  SuggestionReview,
} from "@retainlearn/core";
import type { ReviewerSearchResult, StudySetHistoryPage, StudySetMade, StudySetReviewers, StudySetSaved, StudySetSuggestions, SuggestionReviewed, SuggestionSent } from "@retainlearn/core";
import { inputOf } from "#middleware/validate.ts";
import { userIdOf } from "#middleware/routeHelpers.ts";
import { searchUsers } from "#models/users/users.model.js";
import {
  addReviewers,
  createStudySet,
  historyOf,
  isEditorOf,
  removeReviewer,
  reportSet,
  reviewSuggestion,
  reviewersOf,
  saveChanges,
  setExists,
  suggestChanges,
  suggestionsFor,
  takenMessage,
  undoEntry,
  withdrawSuggestion,
} from "#models/studySets/studySetEdits.model.ts";
import type { Written } from "#models/studySets/studySetEdits.model.ts";

export const newSetInput = { body: NewStudySet };
export const changesInput = { params: SetParams, body: StudySetSave };
export const suggestInput = { params: SetParams, body: StudySetSuggest };
export const setOnlyInput = { params: SetParams };
export const reviewInput = { params: SuggestionParams, body: SuggestionReview };
export const historyInput = { params: SetParams, query: StudySetHistoryQuery };
export const undoInput = { params: HistoryEntryParams };
export const addReviewersInput = { params: SetParams, body: ReviewersAdd };
export const removeReviewerInput = { params: ReviewerParams };
export const reviewerSearchInput = { params: SetParams, query: ReviewerSearchQuery };
export const reportInput = { params: SetParams, body: StudySetReport };

const NOT_FOUND = { error: "There's no such study set." };
const EDITORS_ONLY = { error: "Only this set's reviewers can do that." };
const BUSY = { error: "Someone else is saving this set right now. Try again in a moment." };

// A write's outcome as the answer to it, for the save, an accepted suggestion and an undo.
function answerWrite(res: Response, written: Written): void {
  if (written.status === "missing") return void res.status(404).json(NOT_FOUND);
  if (written.status === "problems") return void res.status(400).json({ error: written.problems[0], problems: written.problems });
  if (written.status === "busy") return void res.status(503).json(BUSY);
  res.json({ version: written.version, applied: written.applied, clashes: written.clashes } satisfies StudySetSaved);
}

// POST /: a new set; its editor opens next.
export async function postStudySet(req: Request, res: Response) {
  const { body } = inputOf<typeof newSetInput>(res);
  const made = await createStudySet(userIdOf(req), body);
  if (made.status === "cap") return void res.status(429).json({ error: `You've created ${made.perDay} study sets in the last day, the most for now. Please try again tomorrow.` });
  if (made.status === "taken") return void res.status(409).json({ error: takenMessage(body) });
  res.status(201).json({ _id: made._id } satisfies StudySetMade);
}

// POST /:id/changes: an editor's save.
export async function postChanges(req: Request, res: Response) {
  const { params, body } = inputOf<typeof changesInput>(res);
  const me = userIdOf(req);
  if (!(await isEditorOf(params.id, me))) {
    const there = await setExists(params.id);
    return void res.status(there ? 403 : 404).json(there ? { error: "Only this set's reviewers save changes: suggest yours instead." } : NOT_FOUND);
  }
  answerWrite(res, await saveChanges(params.id, me, body.changes));
}

// GET /:id/suggestions: the open ones for its editors; your own for anyone else.
export async function getSuggestions(req: Request, res: Response) {
  const { params } = inputOf<typeof setOnlyInput>(res);
  const me = userIdOf(req);
  if (!(await setExists(params.id))) return void res.status(404).json(NOT_FOUND);
  res.json({ suggestions: await suggestionsFor(params.id, me, await isEditorOf(params.id, me)) } satisfies StudySetSuggestions);
}

// PUT /:id/suggestions/mine: your one open suggestion, made or replaced.
export async function putMySuggestion(req: Request, res: Response) {
  const { params, body } = inputOf<typeof suggestInput>(res);
  const sent = await suggestChanges(params.id, userIdOf(req), body);
  if (sent.status === "missing") return void res.status(404).json(NOT_FOUND);
  if (sent.status === "editor") return void res.status(409).json({ error: "You review this set: save your changes instead." });
  if (sent.status === "cap") return void res.status(429).json({ error: "You've sent a lot of suggestions today. Send more tomorrow." });
  if (sent.status === "problems") return void res.status(400).json({ error: sent.problems[0], problems: sent.problems });
  res.json({ suggestion: sent.suggestion, clashes: sent.clashes } satisfies SuggestionSent);
}

// DELETE /:id/suggestions/mine: withdrawn.
export async function deleteMySuggestion(req: Request, res: Response) {
  const { params } = inputOf<typeof setOnlyInput>(res);
  if (!(await withdrawSuggestion(params.id, userIdOf(req)))) return void res.status(404).json({ error: "You have no suggestion waiting for this set." });
  res.json({ withdrawn: true });
}

// POST /:id/suggestions/:suggestionId/review: a reviewer's decision, change by change.
export async function postReview(req: Request, res: Response) {
  const { params, body } = inputOf<typeof reviewInput>(res);
  const me = userIdOf(req);
  if (!(await isEditorOf(params.id, me))) return void res.status(403).json(EDITORS_ONLY);
  const reviewed = await reviewSuggestion(params.id, params.suggestionId, me, body);
  switch (reviewed.status) {
    case "missing":
      return void res.status(404).json({ error: "There's no such suggestion: it may have been withdrawn." });
    case "decided":
      return void res.status(409).json({ error: "This suggestion was decided already." });
    case "unknown":
      return void res.status(400).json({ error: "Some of those changes aren't in this suggestion." });
    case "needs":
      return void res.status(400).json({ error: "Some changes need others accepted with them (a question needs its new flashcard).", needs: reviewed.ids });
    case "legacy":
      return void res.status(400).json({ error: "A suggestion from the old editor can only be declined: make the change yourself if you want it." });
    case "reviewed":
      return void res.json({ status: reviewed.outcome, version: reviewed.version, applied: reviewed.applied, clashes: reviewed.clashes } satisfies SuggestionReviewed);
    default:
      return answerWrite(res, reviewed);
  }
}

// GET /:id/history: public, as the set is.
export async function getHistory(_req: Request, res: Response) {
  const { params, query } = inputOf<typeof historyInput>(res);
  if (!(await setExists(params.id))) return void res.status(404).json(NOT_FOUND);
  res.json((await historyOf(params.id, query)) satisfies StudySetHistoryPage);
}

// POST /:id/history/:entryId/undo: an editor undoes a save.
export async function postUndo(req: Request, res: Response) {
  const { params } = inputOf<typeof undoInput>(res);
  const me = userIdOf(req);
  if (!(await isEditorOf(params.id, me))) return void res.status(403).json(EDITORS_ONLY);
  const undone = await undoEntry(params.id, params.entryId, me);
  if (undone.status === "gone") return void res.status(404).json({ error: "There's no such entry in this set's history." });
  if (undone.status === "old") return void res.status(409).json({ error: "Edits from before this editor can't be undone from here." });
  if (undone.status === "empty") return void res.status(409).json({ error: "There's nothing to undo in this entry." });
  if (undone.status === "done") return void res.status(409).json({ error: "This was undone already." });
  answerWrite(res, undone);
}

// GET /:id/reviewers: for its reviewers only.
export async function getReviewers(req: Request, res: Response) {
  const { params } = inputOf<typeof setOnlyInput>(res);
  if (!(await isEditorOf(params.id, userIdOf(req)))) {
    const there = await setExists(params.id);
    return void res.status(there ? 403 : 404).json(there ? EDITORS_ONLY : NOT_FOUND);
  }
  res.json({ reviewers: (await reviewersOf(params.id)) ?? [] } satisfies StudySetReviewers);
}

// GET /:id/reviewers/search: people to add, for its reviewers only.
export async function getReviewerSearch(req: Request, res: Response) {
  const { params, query } = inputOf<typeof reviewerSearchInput>(res);
  if (!(await isEditorOf(params.id, userIdOf(req)))) {
    const there = await setExists(params.id);
    return void res.status(there ? 403 : 404).json(there ? EDITORS_ONLY : NOT_FOUND);
  }
  const found = await searchUsers(query.search, query.page, REVIEWER_SEARCH_PER_PAGE);
  res.json({ people: found.users.map((p: { username: string; name?: string }) => ({ username: p.username, name: p.name || p.username })), more: found.hasMore } satisfies ReviewerSearchResult);
}

// POST /:id/reviewers: more, by username.
export async function postReviewers(req: Request, res: Response) {
  const { params, body } = inputOf<typeof addReviewersInput>(res);
  const me = userIdOf(req);
  if (!(await isEditorOf(params.id, me))) return void res.status(403).json(EDITORS_ONLY);
  const added = await addReviewers(params.id, body.usernames, me);
  if (added.status === "unknown") return void res.status(404).json({ error: `There's no account called ${added.usernames.join(", ")}.` });
  if (added.status !== "done") return void res.status(404).json(NOT_FOUND);
  res.json({ reviewers: (await reviewersOf(params.id)) ?? [] } satisfies StudySetReviewers);
}

// DELETE /:id/reviewers/:username: one removed, never its author.
export async function deleteReviewer(req: Request, res: Response) {
  const { params } = inputOf<typeof removeReviewerInput>(res);
  const me = userIdOf(req);
  if (!(await isEditorOf(params.id, me))) return void res.status(403).json(EDITORS_ONLY);
  const removed = await removeReviewer(params.id, params.username, me);
  if (removed.status === "author") return void res.status(400).json({ error: "The author always reviews their own set." });
  if (removed.status === "unknown") return void res.status(404).json({ error: `There's no account called ${params.username}.` });
  if (removed.status !== "done") return void res.status(404).json(NOT_FOUND);
  res.json({ reviewers: (await reviewersOf(params.id)) ?? [] } satisfies StudySetReviewers);
}

// POST /:id/report: "Report this set".
export async function postReport(req: Request, res: Response) {
  const { params, body } = inputOf<typeof reportInput>(res);
  const reported = await reportSet(params.id, userIdOf(req), body);
  if (reported === "missing") return void res.status(404).json(NOT_FOUND);
  if (reported === "own") return void res.status(400).json({ error: "You can't report your own set." });
  res.json({ ok: true });
}
