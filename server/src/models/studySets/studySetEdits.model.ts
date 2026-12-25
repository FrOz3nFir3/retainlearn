// Editing a study set: saves by its editors (its reviewers, its author among them), suggestions
// from everyone else and their review change by change, history with undo, its reviewers and reports. The rules are
// core's (studySetChanges.ts); here they meet the database:
// - a set is written in one update, on condition that nothing else wrote it since it was read (updatedAt, which every
//   write moves); if something did, the changes are applied again to the set as it is now, up to 3 times, so changes
//   to different items never clash. Its name is unique (an index): a rename to a name taken meanwhile is refused;
// - history and the suggestion's status are written next, as paths do: production's MongoDB is standalone, with no
//   transactions, and a change already made counts as done, so repeating one that stopped half way finishes it;
// - the cached lists of sets (profiles' "Study sets", tagged "Card") are cleared before the reply.
// Every HTML field a change brings is sanitised here, before it's compared or stored, as the old editor did. A new set
// is made here too, with its first history entry.
import { Types } from "mongoose";
import type { QueryFilter } from "mongoose";
import { DAY_MS, EDITING, HISTORY_PER_PAGE, applyChanges, changeNeeds, missingNeeds, reverseChanges, summarizeChanges } from "@retainlearn/core";
import type { Change, Clash, HistoryEntryView, PersonShown, StudySetReportBody, SuggestionStatus, SuggestionView } from "@retainlearn/core";
import StudySet from "#models/studySets/studySets.mongo.ts";
import StudySetHistory from "#models/studySetHistory/studySetHistory.mongo.ts";
import type { StudySetHistoryDoc } from "#models/studySetHistory/studySetHistory.mongo.ts";
import StudySetReport from "#models/studySetReports/studySetReports.mongo.js";
import StudySetSuggestion from "#models/studySetSuggestions/studySetSuggestions.mongo.ts";
import type { StudySetSuggestionDoc } from "#models/studySetSuggestions/studySetSuggestions.mongo.ts";
import Users from "#models/users/users.mongo.js";
import { TRUST, trustedFrom } from "#config/trust.config.js";
import { cacheService } from "#services/cache.js";
import { sanitizeHTML } from "#utils/dom.js";
import { escapeRegex } from "#utils/textNormalization.js";
import { EDITABLE_FIELDS, contentVersionOf, editableOf, insertStudySet, isNameTakenError, nameTaken, storedOf } from "./studySets.model.ts";
import type { SetName, StoredSet } from "./studySets.model.ts";
import { isDuplicateKey, oid } from "#models/db.ts";
import { forgetFlashcards } from "#models/progress/progress.model.ts";

const TRIES = 3;

// ---------- who ----------

// Whether someone edits the set: one of its reviewers (its author is one). False for a set that isn't there.
export const isEditorOf = async (setId: string, userId: string): Promise<boolean> => (await StudySet.exists({ _id: oid(setId), reviewers: oid(userId) })) !== null;
export const setExists = async (setId: string): Promise<boolean> => (await StudySet.exists({ _id: oid(setId) })) !== null;

// People as a set shows them, by id: their public name and username, nothing else.
async function peopleById(ids: readonly (Types.ObjectId | null | undefined)[]): Promise<Map<string, PersonShown>> {
  const wanted = [...new Set(ids.filter((id): id is Types.ObjectId => Boolean(id)).map(String))];
  if (!wanted.length) return new Map();
  const users = await Users.find({ _id: { $in: wanted.map(oid) } }, { username: 1, name: 1 }).lean<{ _id: Types.ObjectId; username?: string; name?: string }[]>();
  return new Map(users.filter((u) => u.username).map((u) => [String(u._id), { username: u.username as string, name: u.name || (u.username as string) }]));
}

// ---------- sanitising ----------

// A change with every HTML field it brings sanitised. `before` is left as it is: it's what the editor read, from what
// was stored (sanitised then), and it's compared with what's stored now.
function sanitised(change: Change): Change {
  const html = (value: string) => sanitizeHTML(value);
  const fields = <T extends Record<string, unknown>>(item: T): T => {
    const out: Record<string, unknown> = { ...item };
    for (const key of ["question", "answer", "explanation", "description"]) if (typeof out[key] === "string") out[key] = html(out[key] as string);
    if (Array.isArray(out.wrongAnswers)) out.wrongAnswers = (out.wrongAnswers as string[]).map(html);
    return out as T;
  };
  switch (change.kind) {
    case "addFlashcard":
      return { ...change, flashcard: fields(change.flashcard) };
    case "addQuestion":
      return { ...change, question: fields(change.question) };
    case "editFlashcard":
    case "editQuestion":
    case "editDetails":
      return { ...change, after: fields(change.after) } as Change;
    default:
      return change;
  }
}

// ---------- writing ----------

type Entry = { by: string; kind: "saved" | "accepted" | "undo"; suggestion?: { id: Types.ObjectId; by: Types.ObjectId }; undoes?: Types.ObjectId };
export type Written =
  | { status: "saved"; version: number; applied: number; clashes: Clash[]; made: Change[]; entryId: Types.ObjectId | null }
  | { status: "problems"; problems: string[] }
  | { status: "missing" }
  | { status: "busy" };

// Applies changes to a set and writes it, its history entry after it (see the top). Problems refuse it all; clashes
// are left out and returned.
async function write(setId: string, changes: readonly Change[], entry: Entry): Promise<Written> {
  for (let attempt = 0; attempt < TRIES; attempt++) {
    const stored = await StudySet.findById(oid(setId), EDITABLE_FIELDS).lean<StoredSet>();
    if (!stored) return { status: "missing" };
    const before = editableOf(stored);
    const { set, results, problems } = applyChanges(before, changes);
    if (problems.length) return { status: "problems", problems };
    const made = results.flatMap((r) => (r.status === "applied" ? [r.change] : []));
    const clashes = results.filter((r): r is Clash => r.status === "clash");
    const renamed = set.category !== before.category || set.topic !== before.topic || set.subtopic !== before.subtopic;
    if (renamed && (await nameTaken(set, stored._id))) return { status: "problems", problems: [takenMessage(set)] };
    if (!made.length) return { status: "saved", version: contentVersionOf(stored), applied: 0, clashes, made, entryId: null };
    const at = new Date();
    const condition = { _id: stored._id, updatedAt: stored.updatedAt ?? { $exists: false } };
    // A rename at the same moment as another set's, to the same name: the index lets one through.
    const result = await StudySet.updateOne(condition, { $set: { ...storedOf(set), contentAt: at, lastUpdatedBy: oid(entry.by) } }).catch((error: unknown) => {
      if (renamed && isNameTakenError(error)) return null;
      throw error;
    });
    if (!result) return { status: "problems", problems: [takenMessage(set)] };
    if (!result.matchedCount) continue; // something wrote the set meanwhile: again, from the set as it is now
    const history = await StudySetHistory.create({ setId: stored._id, at, by: oid(entry.by), kind: entry.kind, summary: summarizeChanges(made), changes: made, v: 2, ...(entry.suggestion ? { suggestion: entry.suggestion } : {}), ...(entry.undoes ? { undoes: entry.undoes } : {}) });
    await cacheService.invalidateByTags(["Card"]);
    await forgetFlashcards(String(stored._id), made.flatMap((c) => (c.kind === "deleteFlashcard" ? [c.id] : [])));
    return { status: "saved", version: at.getTime(), applied: made.length, clashes, made, entryId: history._id };
  }
  return { status: "busy" };
}

// An editor's save.
export const saveChanges = (setId: string, by: string, changes: readonly Change[]): Promise<Written> => write(setId, changes.map(sanitised), { by, kind: "saved" });

// ---------- a new set ----------

export type Made = { status: "made"; _id: string } | { status: "cap"; perDay: number } | { status: "taken" };
export const takenMessage = (name: SetName) => `${name.category} already has a set called ${name.topic}: ${name.subtopic}. Give this one another name.`;

// A new, empty set (its editor opens next), with a "created" entry in its history. New accounts make fewer a
// day, and theirs start unlisted until the account is trusted. A name already taken in that subject is refused.
export async function createStudySet(by: string, name: SetName): Promise<Made> {
  const author = oid(by);
  const listAt = trustedFrom(author);
  const isNew = listAt > new Date();
  const perDay = isNew ? TRUST.SETS_PER_DAY_NEW_ACCOUNT : TRUST.SETS_PER_DAY;
  const dayAgo = Types.ObjectId.createFromTime(Math.floor((Date.now() - DAY_MS) / 1000)); // a set's _id holds when it was made
  if ((await StudySet.countDocuments({ author, _id: { $gte: dayAgo } })) >= perDay) return { status: "cap", perDay };
  if (await nameTaken(name)) return { status: "taken" };
  const at = new Date();
  // Made at the same moment as another set of that name: the index lets one through.
  const setId = await insertStudySet(name, author, at, isNew ? { listed: false, listAt } : null).catch((error: unknown) => {
    if (isNameTakenError(error)) return null;
    throw error;
  });
  if (!setId) return { status: "taken" };
  await StudySetHistory.create({ setId, at, by: author, kind: "created", summary: "Created the set", changes: [], v: 2 });
  await cacheService.invalidateByTags(["Card"]);
  return { status: "made", _id: String(setId) };
}

// ---------- suggestions ----------

type SuggestionOut = Omit<StudySetSuggestionDoc, "changes"> & { changes: { _id: Types.ObjectId; change: Change; status: "open" | "accepted" | "declined" | "clashed" }[] };

// A suggestion as the editor shows it. people: names by id.
function suggestionView(doc: SuggestionOut, viewer: string, people: Map<string, PersonShown>): SuggestionView {
  const changes = doc.changes;
  const needs = changeNeeds(changes.map((c) => c.change));
  const legacy = doc.legacy as { field?: string; changeType?: string } | undefined;
  return {
    _id: String(doc._id),
    by: people.get(String(doc.by)) ?? null,
    mine: String(doc.by) === viewer,
    at: new Date(doc.at).toISOString(),
    sentAt: new Date(doc.sentAt).toISOString(),
    expiresAt: doc.expiresAt ? new Date(doc.expiresAt).toISOString() : null,
    version: doc.version ?? 0,
    note: doc.note ?? "",
    status: doc.status as SuggestionStatus,
    changes: changes.map((c, i) => ({ _id: String(c._id), change: c.change, status: c.status, needs: (needs[i] ?? []).map((n) => String(changes[n]?._id)) })),
    legacy: legacy ? { summary: `Suggested with the old editor: ${legacy.changeType ?? "a change"} to ${legacy.field ?? "the set"}` } : null,
    review: doc.reviewedAt ? { by: doc.reviewedBy ? (people.get(String(doc.reviewedBy)) ?? null) : null, at: new Date(doc.reviewedAt).toISOString(), note: doc.reviewNote ?? "" } : null,
  };
}

// The open suggestions, the latest sent first: every one for the set's editors; for anyone else, their own, open or
// decided (until it goes), so they see what became of it.
export async function suggestionsFor(setId: string, viewer: string, editor: boolean): Promise<SuggestionView[]> {
  const filter: QueryFilter<StudySetSuggestionDoc> = editor ? { setId: oid(setId), status: { $in: ["open", "legacy"] } } : { setId: oid(setId), by: oid(viewer) };
  const docs = await StudySetSuggestion.find(filter).sort({ sentAt: -1 }).limit(100).lean<SuggestionOut[]>();
  const people = await peopleById(docs.flatMap((d) => [d.by, d.reviewedBy]));
  return docs.map((d) => suggestionView(d, viewer, people));
}

export type Suggested = { status: "sent"; suggestion: SuggestionView; clashes: Clash[] } | { status: "problems"; problems: string[] } | { status: "missing" } | { status: "editor" } | { status: "cap" };

// Someone's one open suggestion for a set, made or replaced (sent back to the start of review). Checked against the set
// as it is: problems refuse it; clashes (items changed since the editor read them) are said, and kept for the reviewer.
export async function suggestChanges(setId: string, by: string, body: { version: number; changes: readonly Change[]; note: string }): Promise<Suggested> {
  const stored = await StudySet.findById(oid(setId), { ...EDITABLE_FIELDS, reviewers: 1 }).lean<StoredSet & { reviewers?: Types.ObjectId[] }>();
  if (!stored) return { status: "missing" };
  if ((stored.reviewers ?? []).some((id) => String(id) === by)) return { status: "editor" };
  const changes = body.changes.map(sanitised);
  const { results, problems } = applyChanges(editableOf(stored), changes);
  if (problems.length) return { status: "problems", problems };
  const now = new Date();
  const open: QueryFilter<StudySetSuggestionDoc> = { setId: stored._id, by: oid(by), status: "open" };
  const mine = await StudySetSuggestion.exists(open);
  if (!mine && (await StudySetSuggestion.countDocuments({ by: oid(by), sentAt: { $gte: new Date(now.getTime() - DAY_MS) } })) >= EDITING.suggestionsPerDay) return { status: "cap" };
  const update = {
    $set: { changes: changes.map((change) => ({ _id: new Types.ObjectId(), change, status: "open" })), version: body.version, note: body.note, sentAt: now, expiresAt: new Date(now.getTime() + EDITING.suggestionDays * DAY_MS) },
    $setOnInsert: { at: now },
  };
  let doc: SuggestionOut | null = null;
  try {
    doc = await StudySetSuggestion.findOneAndUpdate(open, update, { upsert: true, returnDocument: "after" }).lean<SuggestionOut>();
  } catch (error) {
    // Two sent at once: the unique index let one in; the other replaces it.
    if (!isDuplicateKey(error)) throw error;
    doc = await StudySetSuggestion.findOneAndUpdate(open, update, { returnDocument: "after" }).lean<SuggestionOut>();
  }
  if (!doc) return { status: "missing" };
  return { status: "sent", suggestion: suggestionView(doc, by, await peopleById([doc.by])), clashes: results.filter((r): r is Clash => r.status === "clash") };
}

// Withdrawn: gone. False when there was none open.
export const withdrawSuggestion = async (setId: string, by: string): Promise<boolean> => (await StudySetSuggestion.deleteOne({ setId: oid(setId), by: oid(by), status: "open" })).deletedCount > 0;

export type Reviewed =
  | { status: "reviewed"; outcome: SuggestionStatus; version: number; applied: number; clashes: Clash[] }
  | { status: "missing" }
  | { status: "decided" }
  | { status: "unknown"; ids: string[] }
  | { status: "needs"; ids: string[] }
  | { status: "legacy" }
  | { status: "problems"; problems: string[] }
  | { status: "busy" };

// A reviewer's decision on a suggestion, change by change: the accepted ones applied as one save, credited to both; the
// rest declined; an accepted one whose item changed meanwhile is "clashed" (not applied, said to both).
export async function reviewSuggestion(setId: string, suggestionId: string, reviewer: string, body: { accept: readonly string[]; note: string }): Promise<Reviewed> {
  const doc = await StudySetSuggestion.findOne({ _id: oid(suggestionId), setId: oid(setId) }).lean<SuggestionOut>();
  if (!doc) return { status: "missing" };
  if (doc.status !== "open" && doc.status !== "legacy") return { status: "decided" };
  const decided = { reviewedBy: oid(reviewer), reviewedAt: new Date(), reviewNote: body.note };
  if (doc.status === "legacy") {
    if (body.accept.length) return { status: "legacy" };
    await StudySetSuggestion.updateOne({ _id: doc._id, status: "legacy" }, { $set: { status: "declined", ...decided } });
    return { status: "reviewed", outcome: "declined", version: 0, applied: 0, clashes: [] };
  }
  const index = new Map(doc.changes.map((c, i) => [String(c._id), i]));
  const unknown = body.accept.filter((id) => !index.has(id));
  if (unknown.length) return { status: "unknown", ids: unknown };
  const accepted = new Set(body.accept.map((id) => index.get(id) as number));
  const changes = doc.changes.map((c) => c.change);
  const missing = missingNeeds(changes, accepted);
  if (missing.length) return { status: "needs", ids: missing.map((i) => String(doc.changes[i]?._id)) };
  let version = 0;
  let applied = 0;
  let clashes: Clash[] = [];
  const clashed = new Set<number>();
  if (accepted.size) {
    const order = [...accepted].sort((a, b) => a - b);
    const written = await write(setId, order.map((i) => changes[i] as Change), { by: reviewer, kind: "accepted", suggestion: { id: doc._id, by: doc.by } });
    if (written.status !== "saved") return written;
    ({ version, applied, clashes } = written);
    for (const clash of written.clashes) clashed.add(order[clash.index] as number);
  }
  const statuses = doc.changes.map((_, i) => (clashed.has(i) ? "clashed" : accepted.has(i) ? "accepted" : "declined"));
  const outcome: SuggestionStatus = statuses.every((s) => s === "accepted") ? "accepted" : statuses.every((s) => s !== "accepted") ? "declined" : "partly";
  const set = Object.fromEntries(statuses.map((s, i) => [`changes.${i}.status`, s]));
  await StudySetSuggestion.updateOne({ _id: doc._id, status: "open" }, { $set: { ...set, status: outcome, ...decided } });
  return { status: "reviewed", outcome, version, applied, clashes };
}

// ---------- history ----------

// A page of a set's history, the newest first (before: the time of the last one on the page before), searchable by
// what each entry says.
export async function historyOf(setId: string, query: { before?: string | undefined; search: string }): Promise<{ entries: HistoryEntryView[]; more: boolean }> {
  const docs = await StudySetHistory.find({
    setId: oid(setId),
    ...(query.before ? { at: { $lt: new Date(query.before) } } : {}),
    ...(query.search ? { summary: { $regex: escapeRegex(query.search), $options: "i" } } : {}),
  })
    .sort({ at: -1 })
    .limit(HISTORY_PER_PAGE + 1)
    .lean<StudySetHistoryDoc[]>();
  const page = docs.slice(0, HISTORY_PER_PAGE);
  const people = await peopleById(page.flatMap((d) => [d.by, d.suggestion?.by, d.undoneBy?.by]));
  const person = (id: Types.ObjectId | null | undefined) => (id ? (people.get(String(id)) ?? null) : null);
  return {
    entries: page.map((d) => ({
      _id: String(d._id),
      at: new Date(d.at).toISOString(),
      by: person(d.by),
      kind: d.kind as HistoryEntryView["kind"],
      summary: d.summary,
      v: d.v === 1 ? 1 : 2,
      changes: d.changes ?? [],
      suggestion: d.suggestion ? { _id: String(d.suggestion.id), by: person(d.suggestion.by) } : null,
      undoes: d.undoes ? String(d.undoes) : null,
      undone: d.undoneBy ? { by: person(d.undoneBy.by), at: new Date(d.undoneBy.at).toISOString() } : null,
    })),
    more: docs.length > HISTORY_PER_PAGE,
  };
}

export type Undone = Written | { status: "gone" } | { status: "done" } | { status: "old" } | { status: "empty" };

// A save undone: each of its changes' opposite, as a new save. "done" when it was undone already; "old" for an entry
// from before the editing API (its changes can't be reversed); "empty" for one with no changes (a set's making).
export async function undoEntry(setId: string, entryId: string, by: string): Promise<Undone> {
  const entry = await StudySetHistory.findOne({ _id: oid(entryId), setId: oid(setId) }).lean<StudySetHistoryDoc>();
  if (!entry) return { status: "gone" };
  if (entry.v !== 2) return { status: "old" };
  if (!entry.changes?.length) return { status: "empty" };
  if (entry.undoneBy) return { status: "done" };
  const written = await write(setId, reverseChanges(entry.changes as Change[]), { by, kind: "undo", undoes: entry._id });
  if (written.status === "saved" && written.entryId) {
    await StudySetHistory.updateOne({ _id: entry._id, undoneBy: { $exists: false } }, { $set: { undoneBy: { by: oid(by), at: new Date(), entryId: written.entryId } } });
  }
  return written;
}

// ---------- reviewers ----------

export async function reviewersOf(setId: string): Promise<{ username: string; name: string; author: boolean }[] | null> {
  const set = await StudySet.findById(oid(setId), { author: 1, reviewers: 1 }).lean<{ author?: Types.ObjectId; reviewers?: Types.ObjectId[] }>();
  if (!set) return null;
  const people = await peopleById(set.reviewers ?? []);
  return (set.reviewers ?? []).flatMap((id) => {
    const p = people.get(String(id));
    return p ? [{ ...p, author: String(id) === String(set.author) }] : [];
  });
}

export type ReviewersChanged = { status: "done" } | { status: "missing" } | { status: "unknown"; usernames: string[] } | { status: "author" };

export async function addReviewers(setId: string, usernames: readonly string[], by: string): Promise<ReviewersChanged> {
  const users = await Users.find({ username: { $in: usernames } }, { username: 1 }).lean<{ _id: Types.ObjectId; username: string }[]>();
  const found = new Set(users.map((u) => u.username));
  const unknown = usernames.filter((u) => !found.has(u));
  if (unknown.length) return { status: "unknown", usernames: unknown };
  const result = await StudySet.updateOne({ _id: oid(setId) }, { $addToSet: { reviewers: { $each: users.map((u) => u._id) } }, $set: { lastUpdatedBy: oid(by) } });
  return result.matchedCount ? { status: "done" } : { status: "missing" };
}

export async function removeReviewer(setId: string, username: string, by: string): Promise<ReviewersChanged> {
  const [set, user] = await Promise.all([
    StudySet.findById(oid(setId), { author: 1 }).lean<{ author?: Types.ObjectId }>(),
    Users.findOne({ username }, { _id: 1 }).lean<{ _id: Types.ObjectId }>(),
  ]);
  if (!set) return { status: "missing" };
  if (!user) return { status: "unknown", usernames: [username] };
  if (String(set.author) === String(user._id)) return { status: "author" };
  await StudySet.updateOne({ _id: oid(setId) }, { $pull: { reviewers: user._id }, $set: { lastUpdatedBy: oid(by) } });
  return { status: "done" };
}

// ---------- reports ----------

// "Report this set": one report per person per set (sending again changes nothing); once enough different people
// have reported it, the set is unlisted until someone looks. Not your own set.
export async function reportSet(setId: string, by: string, body: { reason: StudySetReportBody["reason"]; note: string }): Promise<"done" | "missing" | "own"> {
  const set = await StudySet.findById(oid(setId), { author: 1 }).lean<{ author?: Types.ObjectId }>();
  if (!set) return "missing";
  if (String(set.author) === by) return "own";
  await StudySetReport.updateOne({ setId: oid(setId), by: oid(by) }, { $setOnInsert: { reason: body.reason, note: body.note, at: new Date() } }, { upsert: true }).catch((error: unknown) => {
    if (!isDuplicateKey(error)) throw error; // the same report sent twice at once
  });
  const reports = await StudySetReport.countDocuments({ setId: oid(setId) });
  if (reports >= TRUST.REPORTS_TO_UNLIST && (await unlist(setId))) await cacheService.invalidateByTags(["Card"]);
  return "done";
}

// Takes a set out of the lists until it's listed by hand, a new account's set waiting to be listed by itself included:
// it no longer will be. Whether anything changed.
async function unlist(setId: string): Promise<boolean> {
  const result = await StudySet.updateOne({ _id: oid(setId), $or: [{ listed: { $ne: false } }, { listAt: { $exists: true } }] }, { $set: { listed: false }, $unset: { listAt: 1 } });
  return result.modifiedCount > 0;
}
