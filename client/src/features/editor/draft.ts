// The editor's unsaved changes (PLAN 14.14): the set as it was read and the changes made to it. Nothing reaches the
// database until they're saved (the set's editors) or sent as a suggestion (anyone else); until then they're kept on
// this device, per account and set, so a reload or a closed tab loses nothing. The draft is the set with the changes
// applied (core's applyChanges); the changes are always what core's diffSets finds between the set and the draft, one
// per item (and one for the details, one per new order), so they're what the screen marks and what a save sends.
// When the set moves on (someone else saved), the changes are applied again to it: those whose item someone else
// changed meanwhile clash, and wait for the person to keep the other version or use theirs. Plain functions, tested
// without a browser (draft.test.ts); useDraft.ts holds them in a screen.
import { applyChanges, Changes, diffSets, EDITING } from "@retainlearn/core";
import type { Change, Clash, Details, EditableSet, Flashcard, FlashcardFields, Question, QuestionFields, StudySetContent } from "@retainlearn/core";

export type Item = Flashcard | Question;
export type ItemKind = "flashcard" | "question";
export type Mark = "new" | "edited" | "deleted";

export const editableOf = (set: StudySetContent | EditableSet): EditableSet => ({
  topic: set.topic,
  subtopic: set.subtopic,
  category: set.category,
  description: set.description,
  flashcards: set.flashcards,
  questions: set.questions,
});
export const detailsOf = (set: EditableSet): Details => ({ topic: set.topic, subtopic: set.subtopic, category: set.category, description: set.description });

// An id for a new flashcard or question, made here so later changes in the same save can point at it (a question linked
// to a new flashcard): ObjectId's shape, its time and then random, which the server keeps.
export const newItemId = (): string => `${Math.floor(Date.now() / 1000).toString(16).padStart(8, "0")}${crypto.randomUUID().replaceAll("-", "").slice(0, 16)}`;
export const newFlashcard = (fields: Partial<FlashcardFields> = {}): Flashcard => ({ _id: newItemId(), question: "", answer: "", recall: null, ...fields });
export const newQuestion = (fields: Partial<QuestionFields> = {}): Question => ({
  _id: newItemId(),
  question: "",
  answer: "",
  wrongAnswers: [""],
  flashcardId: null,
  difficulty: null,
  explanation: "",
  ...fields,
});

const listOf = (set: EditableSet, kind: ItemKind): Item[] => (kind === "flashcard" ? set.flashcards : set.questions);
const withList = (set: EditableSet, kind: ItemKind, list: Item[]): EditableSet => (kind === "flashcard" ? { ...set, flashcards: list as Flashcard[] } : { ...set, questions: list as Question[] });
const kindOf = (change: Change): ItemKind => (change.kind.endsWith("Flashcard") || change.kind === "orderFlashcards" ? "flashcard" : "question");

// ---------- What the changes say ----------

export type Marks = { flashcards: Map<string, Mark>; questions: Map<string, Mark>; details: (keyof Details)[]; order: { flashcards: boolean; questions: boolean } };
export function marksOf(changes: readonly Change[]): Marks {
  const marks: Marks = { flashcards: new Map(), questions: new Map(), details: [], order: { flashcards: false, questions: false } };
  for (const c of changes) {
    if (c.kind === "editDetails") marks.details = Object.keys(c.after) as (keyof Details)[];
    else if (c.kind === "orderFlashcards") marks.order.flashcards = true;
    else if (c.kind === "orderQuestions") marks.order.questions = true;
    else (kindOf(c) === "flashcard" ? marks.flashcards : marks.questions).set(c.id, c.kind.startsWith("add") ? "new" : c.kind.startsWith("edit") ? "edited" : "deleted");
  }
  return marks;
}

// The draft's items in its order, with the set's deleted ones shown where they were (after the item before them in the
// set), so a deleted item keeps its place, with its Undo. index: its place in the draft, null when it's deleted.
export type Row<T extends Item> = { item: T; index: number | null };
export function rowsOf<T extends Item>(base: readonly T[], draft: readonly T[]): Row<T>[] {
  const rows: Row<T>[] = draft.map((item, index) => ({ item, index }));
  const kept = new Set(draft.map((item) => item._id));
  base.forEach((item, i) => {
    if (kept.has(item._id)) return;
    const before = base[i - 1];
    rows.splice(before ? rows.findIndex((r) => r.item._id === before._id) + 1 : 0, 0, { item, index: null });
  });
  return rows;
}

// Whether a save deletes enough to ask first: 10 or more of a list, or 3 or more that are a quarter of it.
export function bigDelete(base: EditableSet, changes: readonly Change[]): { flashcards: number; questions: number } | null {
  const flashcards = changes.filter((c) => c.kind === "deleteFlashcard").length;
  const questions = changes.filter((c) => c.kind === "deleteQuestion").length;
  const big = (n: number, of: number) => n >= 10 || (n >= 3 && n * 4 >= of);
  return big(flashcards, base.flashcards.length) || big(questions, base.questions.length) ? { flashcards, questions } : null;
}

// What stops the changes being saved or sent, said as the server would (it checks the same): the rules for a list of
// changes, then what's wrong with the items they add or change. The question a rule is about is named.
export function problemsOf(base: EditableSet, changes: readonly Change[]): string[] {
  if (!changes.length) return [];
  const { set, problems } = applyChanges(base, changes);
  const parsed = Changes.safeParse(changes);
  const rules = parsed.success
    ? []
    : parsed.error.issues.map((issue) => {
        const change = changes[Number(issue.path[0])];
        const at = change && "id" in change ? listOf(set, kindOf(change)).findIndex((item) => item._id === change.id) : -1;
        return at < 0 ? issue.message : `${kindOf(change as Change) === "flashcard" ? "Flashcard" : "Question"} ${at + 1}: ${issue.message}`;
      });
  return [...new Set([...rules, ...problems])];
}

// How many more items a paste can add before the changes pass what one save takes.
export const roomFor = (changes: readonly Change[]): number => Math.max(0, EDITING.changes - changes.length);

// ---------- Changing the draft ----------

// New items at a place (the end without one).
export function addItems(draft: EditableSet, kind: ItemKind, items: readonly Item[], at?: number): EditableSet {
  const list = [...listOf(draft, kind)];
  list.splice(at ?? list.length, 0, ...items);
  return withList(draft, kind, list);
}
export function editItem(draft: EditableSet, kind: ItemKind, id: string, fields: Partial<FlashcardFields> | Partial<QuestionFields>): EditableSet {
  return withList(
    draft,
    kind,
    listOf(draft, kind).map((item) => (item._id === id ? ({ ...item, ...fields } as Item) : item)),
  );
}
// Deleting a flashcard deletes the questions linked to it, as the editor always has: nothing is left pointing at it.
export function deleteItems(draft: EditableSet, kind: ItemKind, ids: readonly string[]): EditableSet {
  const gone = new Set(ids);
  if (kind === "question") return { ...draft, questions: draft.questions.filter((q) => !gone.has(q._id)) };
  return { ...draft, flashcards: draft.flashcards.filter((f) => !gone.has(f._id)), questions: draft.questions.filter((q) => !q.flashcardId || !gone.has(q.flashcardId)) };
}
// The questions a flashcard's delete takes with it.
export const linkedTo = (draft: EditableSet, ids: readonly string[]): Question[] => draft.questions.filter((q) => q.flashcardId !== null && ids.includes(q.flashcardId));

export function moveItem(draft: EditableSet, kind: ItemKind, id: string, to: number): EditableSet {
  const list = [...listOf(draft, kind)];
  const from = list.findIndex((item) => item._id === id);
  if (from < 0 || to < 0 || to >= list.length || from === to) return draft;
  const [item] = list.splice(from, 1) as [Item];
  list.splice(to, 0, item);
  return withList(draft, kind, list);
}
export const editDetails = (draft: EditableSet, fields: Partial<Details>): EditableSet => ({ ...draft, ...fields });

// ---------- Undoing one change ----------

// An item back as it is in the set: a new one taken out, an edited one as it was, a deleted one back where it was. What
// depends on it follows, so nothing points at a flashcard that isn't there: taking out a new flashcard takes out the new
// questions linked to it and gives the set's own their link back; a deleted flashcard comes back with the questions
// deleted with it; a question comes back with the flashcard it's linked to in the set.
export function undoItem(base: EditableSet, draft: EditableSet, kind: ItemKind, id: string): EditableSet {
  const was = listOf(base, kind).find((item) => item._id === id);
  const now = listOf(draft, kind).find((item) => item._id === id);
  if (!was) {
    if (!now || kind === "question") return deleteItems(draft, "question", [id]);
    const inSet = new Map(base.questions.map((q) => [q._id, q]));
    const there = (link: string | null) => (link && draft.flashcards.some((f) => f._id === link && f._id !== id) ? link : null);
    return {
      ...draft,
      flashcards: draft.flashcards.filter((f) => f._id !== id),
      questions: draft.questions.flatMap((q) => {
        if (q.flashcardId !== id) return [q];
        const own = inSet.get(q._id);
        return own ? [{ ...q, flashcardId: there(own.flashcardId) }] : [];
      }),
    };
  }
  if (kind === "flashcard") {
    const back = now ? withList(draft, kind, draft.flashcards.map((f) => (f._id === id ? was : f))) : putBack(base, draft, kind, was);
    return now ? back : base.questions.filter((q) => q.flashcardId === id).reduce((d, q) => putBack(base, d, "question", q), back);
  }
  const question = was as Question;
  const link = question.flashcardId;
  const flashcard = link && !draft.flashcards.some((f) => f._id === link) ? base.flashcards.find((f) => f._id === link) : undefined;
  const withFlashcard = flashcard ? putBack(base, draft, "flashcard", flashcard) : draft;
  return now ? withList(withFlashcard, kind, withFlashcard.questions.map((q) => (q._id === id ? question : q))) : putBack(base, withFlashcard, kind, question);
}
// An item of the set put back in the draft (when it isn't there), after the nearest item before it in the set.
function putBack(base: EditableSet, draft: EditableSet, kind: ItemKind, item: Item): EditableSet {
  const list = [...listOf(draft, kind)];
  if (list.some((x) => x._id === item._id)) return draft;
  const order = listOf(base, kind).map((x) => x._id);
  const before = order
    .slice(0, order.indexOf(item._id))
    .reverse()
    .find((x) => list.some((y) => y._id === x));
  list.splice(before ? list.findIndex((x) => x._id === before) + 1 : 0, 0, item);
  return withList(draft, kind, list);
}

// The set's own order back, for the items it has; new ones keep their places.
export function undoOrder(base: EditableSet, draft: EditableSet, kind: ItemKind): EditableSet {
  const list = listOf(draft, kind);
  const place = new Map(listOf(base, kind).map((item, i) => [item._id, i]));
  const kept = list.filter((item) => place.has(item._id)).sort((a, b) => (place.get(a._id) ?? 0) - (place.get(b._id) ?? 0));
  let k = 0;
  return withList(
    draft,
    kind,
    list.map((item) => (place.has(item._id) ? (kept[k++] as Item) : item)),
  );
}

export const undoDetails = (base: EditableSet, draft: EditableSet): EditableSet => ({ ...draft, ...detailsOf(base) });

// ---------- When the set moves on ----------

// The changes applied again to the set as it is now (with the clashes still waiting, which may apply now): the rest of
// them, said again against it (their before values now), and the ones that clash with what someone else changed.
export function rebase(base: EditableSet, changes: readonly Change[], clashes: readonly Clash[] = []): { changes: Change[]; clashes: Clash[] } {
  const { set, results } = applyChanges(base, [...changes, ...clashes.map((c) => c.change)]);
  return { changes: diffSets(base, set), clashes: results.filter((r): r is Clash => r.status === "clash") };
}

// One clash, among the rest: its item (or the details, or a list's order).
export const clashKey = (clash: Clash): string => `${clash.change.kind}:${"id" in clash.change ? clash.change.id : ""}`;

// An edit whose only change was a link to a flashcard that's gone has nothing left to use.
const linkOnly = (clash: Clash) => clash.reason === "unlinked" && clash.change.kind === "editQuestion" && Object.keys(clash.change.after).every((k) => k === "flashcardId");
// Whether a clash can be settled your way: an edit, a delete, a new question whose flashcard is gone (kept unlinked) or
// an order can; a change to an item that's gone, a new item whose id is taken, or a link to a flashcard that's gone can't.
export const canUseMine = (clash: Clash): boolean => clash.reason !== "gone" && clash.reason !== "taken" && !linkOnly(clash);

// Your version of a clashing change, made in the draft over the other one: your edit's values (a link to a flashcard
// that's gone left as it is now), your delete (with what it takes), your new question unlinked, your order.
export function applyMine(draft: EditableSet, clash: Clash): EditableSet {
  const c = clash.change;
  switch (c.kind) {
    case "editFlashcard":
      return editItem(draft, "flashcard", c.id, c.after);
    case "editQuestion": {
      const { flashcardId: _link, ...rest } = c.after;
      return editItem(draft, "question", c.id, clash.reason === "unlinked" ? rest : c.after);
    }
    case "editDetails":
      return editDetails(draft, c.after);
    case "deleteFlashcard":
      return deleteItems(draft, "flashcard", [c.id]);
    case "deleteQuestion":
      return deleteItems(draft, "question", [c.id]);
    case "addFlashcard":
      return draft.flashcards.some((f) => f._id === c.id) ? draft : addItems(draft, "flashcard", [{ _id: c.id, ...c.flashcard }], c.at);
    case "addQuestion":
      return draft.questions.some((q) => q._id === c.id) ? draft : addItems(draft, "question", [{ _id: c.id, ...c.question, flashcardId: null }], c.at);
    case "orderFlashcards":
    case "orderQuestions": {
      const kind = kindOf(c);
      const wanted = new Map(c.after.map((id, i) => [id, i]));
      const list = listOf(draft, kind);
      const placed = list.filter((item) => wanted.has(item._id)).sort((a, b) => (wanted.get(a._id) ?? 0) - (wanted.get(b._id) ?? 0));
      return withList(draft, kind, [...placed, ...list.filter((item) => !wanted.has(item._id))]);
    }
  }
}

// ---------- Kept on this device ----------

// Per account and set, for a month at most, and gone when you sign out (forgetUnsaved), so whoever uses this browser
// next doesn't find them. Storage can be blocked or full (private browsing, a setting): then nothing is kept, and the
// changes last as long as the page.
export const KEEP_DAYS = 30;
const PREFIX = "retainlearn:unsaved:";
export const keptKey = (username: string, setId: string): string => `${PREFIX}${username}:${setId}`;
// version: the set's, that the changes are against; at: when they last changed.
export type Kept = { version: number; changes: Change[]; clashes: Clash[]; at: number };
const isKept = (value: unknown): value is Kept & { v: 1 } => {
  const k = value as Partial<Kept & { v: number }> | null;
  return k?.v === 1 && typeof k.version === "number" && typeof k.at === "number" && Array.isArray(k.changes) && Array.isArray(k.clashes);
};
const fresh = (kept: Kept, now: number) => now - kept.at < KEEP_DAYS * 864e5 && (kept.changes.length > 0 || kept.clashes.length > 0);

// What's kept for a set, when it's from this app (an older shape is let go) and this month. raw: a storage event's value.
export function readKept(username: string, setId: string, now = Date.now(), raw?: string | null): Kept | null {
  try {
    const value: unknown = JSON.parse((raw === undefined ? localStorage.getItem(keptKey(username, setId)) : raw) ?? "null");
    if (isKept(value) && fresh(value, now)) return { version: value.version, changes: value.changes, clashes: value.clashes, at: value.at };
  } catch {
    // Not kept.
  }
  return null;
}
// Keeps them (nothing to keep: the copy goes). false when storage refused them.
export function writeKept(username: string, setId: string, kept: Kept | null): boolean {
  try {
    if (kept && (kept.changes.length || kept.clashes.length)) localStorage.setItem(keptKey(username, setId), JSON.stringify({ v: 1, ...kept }));
    else localStorage.removeItem(keptKey(username, setId));
    return true;
  } catch {
    return false;
  }
}
// Every set's copy that's past its month (or all of them, signing out).
function forget(all: boolean, now = Date.now()): void {
  try {
    for (let i = localStorage.length - 1; i >= 0; i--) {
      const key = localStorage.key(i);
      if (!key?.startsWith(PREFIX)) continue;
      const value: unknown = all ? null : JSON.parse(localStorage.getItem(key) ?? "null");
      if (all || !isKept(value) || !fresh(value, now)) localStorage.removeItem(key);
    }
  } catch {
    // Nothing kept.
  }
}
export const forgetOldUnsaved = (now = Date.now()): void => forget(false, now);
export const forgetUnsaved = (): void => forget(true);
