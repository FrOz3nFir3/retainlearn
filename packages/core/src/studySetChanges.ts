// Editing a study set: what a save, a suggestion, an accepted suggestion or an undo changes, as a
// list of changes, and the rules for applying them. The server applies them to the set (saves, accepts, undos); the
// editor applies them to show its unsaved changes over the set, and turns its draft into them when it saves
// (diffSets). Each edit and delete carries the values it was made from (`before`): a change to an item someone else
// changed meanwhile comes back as a clash, with the item as it is now, while the other changes still apply; and a
// change that's already been made counts as done, so repeating a save that stopped half way finishes it. No DOM: the
// server runs it too.
import { DIFFICULTIES, plainText } from "./answerTime.ts";
import { ObjectIdHex, SubjectName, z } from "./schemas.ts";
import { tidySpaces } from "./topics.ts";

// What an answer is compared by wherever answers must differ (the editor's dialog, a paste, the save): its text, the
// tags dropped, in any case. One rule, so the editor never allows what the save then refuses. toLowerCase, not
// toLocaleLowerCase: in a Turkish browser "I" would lower to "ı" and stop matching "i".
export const answerText = (html: string): string => plainText(html).toLowerCase();

export const STUDY_SET_TOPIC_MAX = 60;
export const STUDY_SET_SUBTOPIC_MAX = 120;
// The limits of one save or suggestion (and the server's 1 MB body limit): how many changes, how many wrong answers a
// question offers, how much HTML one field holds, how many recall points a flashcard's overrides name (and their keys:
// the keys progress keeps, up to 120 characters before a number, "#2", or a bullet's, "›3"; a part's up to 140), and
// the suggestions' own: a note, how many a person sends a day, and how long a waiting one lasts.
export const EDITING = {
  changes: 200,
  wrongAnswers: { min: 1, max: 7 },
  html: 50_000,
  recallPoints: 60,
  recallKey: 160,
  recallLabel: 200,
  items: 1_000,
  note: 500,
  suggestionsPerDay: 20,
  suggestionDays: 15,
} as const;

const Html = z.string().max(EDITING.html, `Keep each part to ${EDITING.html.toLocaleString("en")} characters.`);

// How a flashcard's answer is reviewed, when a person changes what the app worked out: as recall points
// ("auto", each point as it was worked out unless named here) or as one card ("whole"). Per point, by its key: a prompt
// of its own, hidden, split into its bullets, or a part that wasn't asked made a point.
export const RecallPoint = z.object({
  label: z.string().trim().min(1).max(EDITING.recallLabel).optional(),
  hidden: z.literal(true).optional(),
  split: z.literal(true).optional(),
  add: z.literal(true).optional(),
});
export const RecallOverrides = z.object({
  mode: z.enum(["auto", "whole"]),
  points: z
    .record(z.string().min(1).max(EDITING.recallKey), RecallPoint)
    .refine((points) => Object.keys(points).length <= EDITING.recallPoints, `Up to ${EDITING.recallPoints} recall points.`),
});
export type RecallOverrides = z.infer<typeof RecallOverrides>;

// An item's fields as an edit changes them. A question's difficulty: null is Auto (estimated from its content); its
// explanation: HTML, "" for none. usualOnly: a class asks it the usual way, never in another format (a gap to fill,
// true or false…); off, or not there (an item saved before it existed, an editor from before), is the same.
export const FlashcardFields = z.object({ question: Html, answer: Html, recall: RecallOverrides.nullable(), usualOnly: z.boolean().optional() });
export const QuestionFields = z.object({
  question: Html,
  answer: Html,
  wrongAnswers: z.array(Html).min(EDITING.wrongAnswers.min, "Give at least one wrong answer.").max(EDITING.wrongAnswers.max, `Up to ${EDITING.wrongAnswers.max} wrong answers.`),
  flashcardId: ObjectIdHex.nullable(),
  difficulty: z.enum(DIFFICULTIES).nullable(),
  explanation: Html,
  usualOnly: z.boolean().optional(),
});
// A set's topic and subtopic, made or renamed: given back with their spaces tidied (tidySpaces), as every set's were
// saved (checked on production 2026-12-04), so a name with extra spaces can't pass the duplicate-name check.
export const SetTopic = z.string().trim().min(1, "Give the set a topic.").max(STUDY_SET_TOPIC_MAX, `Keep the topic to ${STUDY_SET_TOPIC_MAX} characters.`).transform(tidySpaces);
export const SetSubtopic = z
  .string()
  .trim()
  .min(1, "Say which part of the topic it covers.")
  .max(STUDY_SET_SUBTOPIC_MAX, `Keep it to ${STUDY_SET_SUBTOPIC_MAX} characters.`)
  .transform(tidySpaces);
export const DetailsFields = z.object({ topic: SetTopic, subtopic: SetSubtopic, category: SubjectName, description: Html });
export type FlashcardFields = z.infer<typeof FlashcardFields>;
export type QuestionFields = z.infer<typeof QuestionFields>;
export type Details = z.infer<typeof DetailsFields>;
export type Flashcard = { _id: string } & FlashcardFields;
export type Question = { _id: string } & QuestionFields;
// What changes edit: the set's details and its items, in order.
export type EditableSet = Details & { flashcards: Flashcard[]; questions: Question[] };

const Ids = z.array(ObjectIdHex).max(EDITING.items);
// at: where a new item goes (from 0; the end without it), and where a deleted one was (filled in as it's applied, so an
// undo puts it back there).
const At = z.number().int().min(0).max(EDITING.items).optional();
export const Change = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("addFlashcard"), id: ObjectIdHex, at: At, flashcard: FlashcardFields }),
  z.object({ kind: z.literal("editFlashcard"), id: ObjectIdHex, before: FlashcardFields.partial(), after: FlashcardFields.partial() }),
  z.object({ kind: z.literal("deleteFlashcard"), id: ObjectIdHex, at: At, before: FlashcardFields }),
  z.object({ kind: z.literal("addQuestion"), id: ObjectIdHex, at: At, question: QuestionFields }),
  z.object({ kind: z.literal("editQuestion"), id: ObjectIdHex, before: QuestionFields.partial(), after: QuestionFields.partial() }),
  z.object({ kind: z.literal("deleteQuestion"), id: ObjectIdHex, at: At, before: QuestionFields }),
  z.object({ kind: z.literal("editDetails"), before: DetailsFields.partial(), after: DetailsFields.partial() }),
  z.object({ kind: z.literal("orderFlashcards"), before: Ids, after: Ids }),
  z.object({ kind: z.literal("orderQuestions"), before: Ids, after: Ids }),
]);
export type Change = z.infer<typeof Change>;
type Edit = Extract<Change, { before: object; after: object }>;
const isEdit = (c: Change): c is Extract<Change, { kind: "editFlashcard" | "editQuestion" | "editDetails" }> => c.kind === "editFlashcard" || c.kind === "editQuestion" || c.kind === "editDetails";

// A list of changes as a save or a suggestion sends it: 1 to 200, each edit naming the same fields before and after, a
// new question linked to a flashcard or explained, no id added twice, and an order naming each id once.
export const Changes = z
  .array(Change)
  .min(1, "There's nothing to save.")
  .max(EDITING.changes, `Save up to ${EDITING.changes} changes at a time.`)
  .superRefine((changes, ctx) => {
    const added = new Set<string>();
    changes.forEach((change, i) => {
      const at = (message: string) => ctx.addIssue({ code: "custom", path: [i], message });
      if (isEdit(change)) {
        const keys = Object.keys(change.after);
        if (!keys.length) at("An edit changes something.");
        if (keys.length !== Object.keys(change.before).length || keys.some((k) => !(k in change.before))) at("An edit names the same fields before and after.");
      }
      if (change.kind === "addFlashcard" || change.kind === "addQuestion") {
        if (added.has(change.id)) at("Each new item has its own id.");
        added.add(change.id);
      }
      if (change.kind === "addQuestion" && change.question.flashcardId === null && !plainText(change.question.explanation)) {
        at("Link the flashcard that teaches this question, or write an explanation.");
      }
      if ((change.kind === "orderFlashcards" || change.kind === "orderQuestions") && (new Set(change.after).size !== change.after.length || new Set(change.before).size !== change.before.length)) {
        at("An order names each item once.");
      }
    });
  });

// ---------- Applying ----------

// Equal values: text, lists of text, recall overrides (whatever their keys' order; a field not there is the same as
// one left out), null; a switch that's off is the same as one not there (usualOnly).
const bare = (v: unknown) => (v === undefined || v === false ? null : v);
function same(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (a === null || b === null || typeof a !== "object" || typeof b !== "object") return bare(a) === bare(b);
  if (Array.isArray(a) || Array.isArray(b)) return Array.isArray(a) && Array.isArray(b) && a.length === b.length && a.every((x, i) => same(x, b[i]));
  const keys = new Set([...Object.keys(a), ...Object.keys(b)].filter((k) => (a as Record<string, unknown>)[k] !== undefined || (b as Record<string, unknown>)[k] !== undefined));
  return [...keys].every((k) => same((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k]));
}
const sameFields = (item: object, fields: object): boolean => Object.keys(fields).every((k) => same((item as Record<string, unknown>)[k], (fields as Record<string, unknown>)[k]));

// What became of a change: applied, already made (done before: nothing to do), or a clash: its item changed meanwhile
// ("changed"), is gone ("gone"), is still linked to by a question ("linked": a flashcard to delete), points at a
// flashcard that's gone ("unlinked"), or its id is taken ("taken"). now: the item as it is now (null when it's gone).
export type ClashReason = "changed" | "gone" | "linked" | "unlinked" | "taken";
export type ChangeResult =
  | { index: number; status: "applied" | "already"; change: Change }
  | { index: number; status: "clash"; change: Change; reason: ClashReason; now: Flashcard | Question | Details | string[] | null };
export type Clash = Extract<ChangeResult, { status: "clash" }>;
// The set after the changes that applied, what became of each change, and what's wrong with the result (a problem
// refuses the whole save: an empty question, a wrong answer that's the right one…).
export type Applied = { set: EditableSet; results: ChangeResult[]; problems: string[] };

const detailsOf = (set: EditableSet): Details => ({ topic: set.topic, subtopic: set.subtopic, category: set.category, description: set.description });

export function applyChanges(set: EditableSet, changes: readonly Change[]): Applied {
  let details = detailsOf(set);
  const flashcards = [...set.flashcards];
  const questions = [...set.questions];
  const touched = { flashcards: new Set<string>(), questions: new Set<string>(), details: false };
  const results: ChangeResult[] = changes.map((change, index): ChangeResult => {
    const done = (status: "applied" | "already", made: Change = change): ChangeResult => ({ index, status, change: made });
    const clash = (reason: ClashReason, now: Flashcard | Question | Details | string[] | null): ChangeResult => ({ index, status: "clash", change, reason, now });
    switch (change.kind) {
      case "addFlashcard":
      case "addQuestion": {
        const list: (Flashcard | Question)[] = change.kind === "addFlashcard" ? flashcards : questions;
        const fields = change.kind === "addFlashcard" ? change.flashcard : change.question;
        const there = list.find((item) => item._id === change.id);
        if (there) return sameFields(there, fields) ? done("already") : clash("taken", there);
        if (change.kind === "addQuestion" && change.question.flashcardId && !flashcards.some((f) => f._id === change.question.flashcardId)) return clash("unlinked", null);
        const at = Math.min(change.at ?? list.length, list.length);
        list.splice(at, 0, { _id: change.id, ...fields } as Flashcard & Question);
        (change.kind === "addFlashcard" ? touched.flashcards : touched.questions).add(change.id);
        return done("applied", { ...change, at });
      }
      case "editFlashcard":
      case "editQuestion": {
        const list: (Flashcard | Question)[] = change.kind === "editFlashcard" ? flashcards : questions;
        const i = list.findIndex((item) => item._id === change.id);
        const item = list[i];
        if (!item) return clash("gone", null);
        if (sameFields(item, change.after)) return done("already");
        if (!sameFields(item, change.before)) return clash("changed", item);
        const link = (change.after as Partial<QuestionFields>).flashcardId;
        if (change.kind === "editQuestion" && link && !flashcards.some((f) => f._id === link)) return clash("unlinked", item);
        list[i] = { ...item, ...change.after } as Flashcard & Question;
        (change.kind === "editFlashcard" ? touched.flashcards : touched.questions).add(change.id);
        return done("applied");
      }
      case "deleteFlashcard":
      case "deleteQuestion": {
        const list: (Flashcard | Question)[] = change.kind === "deleteFlashcard" ? flashcards : questions;
        const i = list.findIndex((item) => item._id === change.id);
        const item = list[i];
        if (!item) return done("already");
        if (!sameFields(item, change.before)) return clash("changed", item);
        if (change.kind === "deleteFlashcard" && questions.some((q) => q.flashcardId === change.id)) return clash("linked", item);
        list.splice(i, 1);
        return done("applied", { ...change, at: i });
      }
      case "editDetails": {
        if (sameFields(details, change.after)) return done("already");
        if (!sameFields(details, change.before)) return clash("changed", details);
        details = { ...details, ...change.after };
        touched.details = true;
        return done("applied");
      }
      case "orderFlashcards":
      case "orderQuestions": {
        const list: (Flashcard | Question)[] = change.kind === "orderFlashcards" ? flashcards : questions;
        const next = reorder(list, change.before, change.after);
        if (next === "clash") return clash("changed", list.map((item) => item._id));
        if (next === "already") return done("already");
        list.splice(0, list.length, ...next);
        return done("applied");
      }
    }
  });
  const result: EditableSet = { ...details, flashcards, questions };
  return { set: result, results, problems: problemsOf(result, touched) };
}

// A new order for a list, given the order the editor saw (before) and the one it wants (after). It applies when the
// items both orders know are still in the order the editor saw them (nobody reordered meanwhile): the list then takes
// after's order, the items someone added meanwhile kept after them in their own order, ones deleted meanwhile left out.
// "already" when the list is in after's order; "clash" when someone else reordered it.
function reorder<T extends { _id: string }>(list: readonly T[], before: readonly string[], after: readonly string[]): T[] | "already" | "clash" {
  const ids = list.map((item) => item._id);
  const inOrder = (order: readonly string[], keep: ReadonlySet<string>) => order.filter((id) => keep.has(id));
  const here = new Set(ids);
  const wanted = inOrder(after, here);
  if (same(inOrder(ids, new Set(after)), wanted)) return "already";
  if (!same(inOrder(before, here), inOrder(ids, new Set(before)))) return "clash";
  const byId = new Map(list.map((item) => [item._id, item]));
  const placed = new Set(wanted);
  return [...wanted.map((id) => byId.get(id) as T), ...list.filter((item) => !placed.has(item._id))];
}

// What's wrong with the items a save added or changed, said plainly: no item without its text, wrong answers that are
// all different and none of them the right one, a link to a flashcard that's there.
function problemsOf(set: EditableSet, touched: { flashcards: Set<string>; questions: Set<string>; details: boolean }): string[] {
  const problems = new Set<string>();
  const blank = (html: string) => !plainText(html);
  const flashcardIds = new Set(set.flashcards.map((f) => f._id));
  set.flashcards.forEach((f, i) => {
    if (!touched.flashcards.has(f._id)) return;
    if (blank(f.question)) problems.add(`Flashcard ${i + 1} needs a question.`);
    if (blank(f.answer)) problems.add(`Flashcard ${i + 1} needs an answer.`);
  });
  set.questions.forEach((q, i) => {
    if (!touched.questions.has(q._id)) return;
    const name = `Question ${i + 1}`;
    if (blank(q.question)) problems.add(`${name} needs a question.`);
    if (blank(q.answer)) problems.add(`${name} needs its right answer.`);
    const answer = answerText(q.answer);
    const wrong = q.wrongAnswers.map(answerText);
    if (wrong.some((w) => !w)) problems.add(`${name} has an empty wrong answer.`);
    if (new Set(wrong).size !== wrong.length) problems.add(`${name}'s wrong answers must all be different.`);
    if (answer && wrong.includes(answer)) problems.add(`${name} offers its right answer as a wrong one too.`);
    if (q.flashcardId && !flashcardIds.has(q.flashcardId)) problems.add(`${name} is linked to a flashcard that isn't in the set.`);
  });
  return [...problems];
}

// ---------- Undo, the draft, what it says ----------

// The changes that undo a save: each one's opposite, last first. From the changes as the save applied them (a deleted
// item's place filled in), so a deleted item goes back where it was.
export function reverseChanges(applied: readonly Change[]): Change[] {
  return applied
    .map((change): Change => {
      switch (change.kind) {
        case "addFlashcard":
          return { kind: "deleteFlashcard", id: change.id, before: change.flashcard };
        case "addQuestion":
          return { kind: "deleteQuestion", id: change.id, before: change.question };
        case "deleteFlashcard":
          return { kind: "addFlashcard", id: change.id, ...(change.at === undefined ? {} : { at: change.at }), flashcard: change.before };
        case "deleteQuestion":
          return { kind: "addQuestion", id: change.id, ...(change.at === undefined ? {} : { at: change.at }), question: change.before };
        case "orderFlashcards":
        case "orderQuestions":
          return { ...change, before: change.after, after: change.before };
        default:
          return { ...change, before: change.after, after: change.before } as Edit;
      }
    })
    .reverse();
}

// The changes from a set to the editor's draft of it, in the order they apply: the details; deleted questions, then
// flashcards (a flashcard's questions go before it); new flashcards, then edited ones; new questions (which may link to
// a new flashcard), then edited ones; then an order, where the items the set already had moved among themselves. Each
// edit names only the fields that changed.
export function diffSets(original: EditableSet, draft: EditableSet): Change[] {
  const changes: Change[] = [];
  const changed = <T extends object>(from: T, to: T, keys: readonly (keyof T)[]) => keys.filter((k) => !same(from[k], to[k]));
  const pick = <T extends object>(item: T, keys: readonly (keyof T)[]) => Object.fromEntries(keys.map((k) => [k, item[k]])) as Partial<T>;
  const detailKeys = ["topic", "subtopic", "category", "description"] as const;
  const details = changed(detailsOf(original), detailsOf(draft), detailKeys);
  if (details.length) changes.push({ kind: "editDetails", before: pick(detailsOf(original), details), after: pick(detailsOf(draft), details) });
  // usualOnly as true or false, so an edit names it on both sides; a new or deleted item names it only when it's on
  // (lean), as off is the same as not there.
  const flashcardFields = (f: Flashcard): FlashcardFields => ({ question: f.question, answer: f.answer, recall: f.recall, usualOnly: f.usualOnly === true });
  const questionFields = (q: Question): QuestionFields => ({
    question: q.question,
    answer: q.answer,
    wrongAnswers: q.wrongAnswers,
    flashcardId: q.flashcardId,
    difficulty: q.difficulty,
    explanation: q.explanation,
    usualOnly: q.usualOnly === true,
  });
  const lean = <T extends { usualOnly?: boolean }>(fields: T): T => {
    const { usualOnly, ...rest } = fields;
    return (usualOnly ? fields : rest) as T;
  };
  const ids = (list: readonly { _id: string }[]) => new Set(list.map((item) => item._id));
  const [oldF, newF, oldQ, newQ] = [ids(original.flashcards), ids(draft.flashcards), ids(original.questions), ids(draft.questions)];
  for (const q of original.questions) if (!newQ.has(q._id)) changes.push({ kind: "deleteQuestion", id: q._id, before: lean(questionFields(q)) });
  for (const f of original.flashcards) if (!newF.has(f._id)) changes.push({ kind: "deleteFlashcard", id: f._id, before: lean(flashcardFields(f)) });
  draft.flashcards.forEach((f, at) => {
    if (!oldF.has(f._id)) changes.push({ kind: "addFlashcard", id: f._id, at, flashcard: lean(flashcardFields(f)) });
  });
  const flashcardKeys = ["question", "answer", "recall", "usualOnly"] as const;
  for (const f of draft.flashcards) {
    const was = original.flashcards.find((o) => o._id === f._id);
    const keys = was ? changed(flashcardFields(was), flashcardFields(f), flashcardKeys) : [];
    if (was && keys.length) changes.push({ kind: "editFlashcard", id: f._id, before: pick(flashcardFields(was), keys), after: pick(flashcardFields(f), keys) });
  }
  draft.questions.forEach((q, at) => {
    if (!oldQ.has(q._id)) changes.push({ kind: "addQuestion", id: q._id, at, question: lean(questionFields(q)) });
  });
  const questionKeys = ["question", "answer", "wrongAnswers", "flashcardId", "difficulty", "explanation", "usualOnly"] as const;
  for (const q of draft.questions) {
    const was = original.questions.find((o) => o._id === q._id);
    const keys = was ? changed(questionFields(was), questionFields(q), questionKeys) : [];
    if (was && keys.length) changes.push({ kind: "editQuestion", id: q._id, before: pick(questionFields(was), keys), after: pick(questionFields(q), keys) });
  }
  const moved = (from: readonly { _id: string }[], to: readonly { _id: string }[], kept: ReadonlySet<string>, mine: ReadonlySet<string>) =>
    !same(
      from.filter((x) => mine.has(x._id)).map((x) => x._id),
      to.filter((x) => kept.has(x._id)).map((x) => x._id),
    );
  if (moved(original.flashcards, draft.flashcards, oldF, newF)) changes.push({ kind: "orderFlashcards", before: original.flashcards.map((f) => f._id), after: draft.flashcards.map((f) => f._id) });
  if (moved(original.questions, draft.questions, oldQ, newQ)) changes.push({ kind: "orderQuestions", before: original.questions.map((q) => q._id), after: draft.questions.map((q) => q._id) });
  return changes;
}

// A save in a line, for its history entry: "Added 12 flashcards and edited 2 questions".
export function summarizeChanges(changes: readonly Change[]): string {
  const count = (kind: Change["kind"]) => changes.filter((c) => c.kind === kind).length;
  const items = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;
  const parts = [
    ...(["add", "edit", "delete"] as const).flatMap((verb) => {
      const said = { add: "added", edit: "edited", delete: "deleted" }[verb];
      const f = count(`${verb}Flashcard`);
      const q = count(`${verb}Question`);
      const what = [f ? items(f, "flashcard") : "", q ? items(q, "question") : ""].filter(Boolean).join(" and ");
      return what ? [`${said} ${what}`] : [];
    }),
    ...(count("editDetails") ? ["changed the details"] : []),
    ...(count("orderFlashcards") ? ["reordered the flashcards"] : []),
    ...(count("orderQuestions") ? ["reordered the questions"] : []),
  ];
  const line = parts.length > 1 ? `${parts.slice(0, -1).join(", ")} and ${parts.at(-1)}` : (parts[0] ?? "changed nothing");
  return line.charAt(0).toUpperCase() + line.slice(1);
}

// What each change needs accepted with it, by index, for a reviewer accepting part of a suggestion: a question linked to
// a flashcard the suggestion adds needs that flashcard; a flashcard the suggestion deletes needs the deletions of its
// questions that the suggestion makes. So declining a new flashcard declines what points at it.
export function changeNeeds(changes: readonly Change[]): number[][] {
  const addedAt = new Map<string, number>();
  const deletedQuestions = new Map<string, number>();
  changes.forEach((c, i) => {
    if (c.kind === "addFlashcard") addedAt.set(c.id, i);
    if (c.kind === "deleteQuestion") deletedQuestions.set(c.id, i);
  });
  return changes.map((c) => {
    const link = c.kind === "addQuestion" ? c.question.flashcardId : c.kind === "editQuestion" ? (c.after.flashcardId ?? null) : null;
    if (link && addedAt.has(link)) return [addedAt.get(link) as number];
    if (c.kind === "deleteFlashcard") {
      return changes.flatMap((d, i) => (d.kind === "deleteQuestion" && d.before.flashcardId === c.id && deletedQuestions.get(d.id) === i ? [i] : []));
    }
    return [];
  });
}

// The changes (by index) that a choice to accept leaves without something they need: accepting them is refused.
export function missingNeeds(changes: readonly Change[], accepted: ReadonlySet<number>): number[] {
  const needs = changeNeeds(changes);
  return [...accepted].filter((i) => (needs[i] ?? []).some((n) => !accepted.has(n))).sort((a, b) => a - b);
}
