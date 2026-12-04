// A change to a study set in words (the prototype's describeChange and describeRecall): a line naming what it changes,
// for the list of your changes, a suggestion's changes, the history and a clash. Items are named by their number in
// the set they're shown against, and their question's first words.
import type { Change, Details, EditableSet, FlashcardFields, QuestionFields, RecallOverrides } from "@retainlearn/core";
import { textOf } from "#utils/safeHtml.ts";
import { clip } from "./shared.ts";

export const FIELD_NAMES: Record<keyof FlashcardFields | keyof QuestionFields | keyof Details, string> = {
  question: "question",
  answer: "answer",
  recall: "how it's reviewed",
  wrongAnswers: "wrong answers",
  flashcardId: "linked flashcard",
  difficulty: "difficulty",
  explanation: "explanation",
  topic: "topic",
  subtopic: "subtopic",
  category: "subject",
  description: "description",
};

// "question", "question and answer", "question, answer and explanation".
export const listed = (words: readonly string[]): string => (words.length > 1 ? `${words.slice(0, -1).join(", ")} and ${words.at(-1)}` : (words[0] ?? ""));
const fieldsOf = (after: object): string => listed(Object.keys(after).map((k) => FIELD_NAMES[k as keyof typeof FIELD_NAMES] ?? k));

// One change's line: what (its kind and item) and about (the item's question, as text).
export type ChangeLine = { what: string; about: string };
export function describeChange(change: Change, set: EditableSet): ChangeLine {
  const number = (list: readonly { _id: string }[], id: string) => {
    const i = list.findIndex((item) => item._id === id);
    return i < 0 ? "" : ` ${i + 1}`;
  };
  const about = (html: string | undefined) => clip(textOf(html ?? ""), 120);
  switch (change.kind) {
    case "addFlashcard":
      return { what: `New flashcard${number(set.flashcards, change.id)}`, about: about(change.flashcard.question) };
    case "editFlashcard":
      return { what: `Flashcard${number(set.flashcards, change.id)}: ${fieldsOf(change.after)} changed`, about: about(set.flashcards.find((f) => f._id === change.id)?.question ?? change.before.question) };
    case "deleteFlashcard":
      return { what: "Deleted flashcard", about: about(change.before.question) };
    case "addQuestion":
      return { what: `New quiz question${number(set.questions, change.id)}`, about: about(change.question.question) };
    case "editQuestion":
      return { what: `Quiz question${number(set.questions, change.id)}: ${fieldsOf(change.after)} changed`, about: about(set.questions.find((q) => q._id === change.id)?.question ?? change.before.question) };
    case "deleteQuestion":
      return { what: "Deleted quiz question", about: about(change.before.question) };
    case "editDetails":
      return { what: `The set's ${fieldsOf(change.after)} changed`, about: "" };
    case "orderFlashcards":
      return { what: "The flashcards in a new order", about: "" };
    case "orderQuestions":
      return { what: "The quiz questions in a new order", about: "" };
  }
}

// ---------- Recall points ----------

// A point's name from its key (recallPoints.ts makes them): a bullet of a list, a part made a point, the opening, a
// part's text, or a label.
export function pointName(key: string): string {
  const bullet = /^([^+].*)›(\d+)$/.exec(key);
  if (bullet?.[1] && bullet[2]) return `bullet ${bullet[2]} of ${pointName(bullet[1])}`;
  const [section = "", ...rest] = key.replace(/^\+/, "").split("›");
  const name = rest
    .join("›")
    .replace(/#\d+$/, "")
    .replace(/^code /, "the code ");
  if (name === "(opening)") return "the opening";
  return `"${name === "(text)" ? section : name || key}"`;
}

// What a change to how a flashcard is reviewed does, as plain sentences ("hid "Scope"", "review as one card"). keys: the
// points and parts its answer has (overrides for others were dropped with an edit to the answer).
export function describeRecall(before: RecallOverrides | null | undefined, after: RecallOverrides | null | undefined, keys?: ReadonlySet<string>): string[] {
  const out: string[] = [];
  if ((after?.mode ?? "auto") !== (before?.mode ?? "auto")) out.push(after?.mode === "whole" ? "Review it as one card" : "Review it in recall points");
  const was = before?.points ?? {};
  const now = after?.points ?? {};
  let dropped = 0;
  for (const key of new Set([...Object.keys(was), ...Object.keys(now)])) {
    if (keys && !keys.has(key)) {
      if (!now[key]) dropped++;
      continue;
    }
    const b = was[key] ?? {};
    const a = now[key] ?? {};
    const name = pointName(key);
    if (!!a.add !== !!b.add) out.push(a.add ? `Make ${name} a point${a.label ? ` ("${a.label}")` : ""}` : `Stop asking ${name}`);
    if (!!a.split !== !!b.split) out.push(a.split ? `Split ${name} into a point per bullet` : `Join ${name} back into one point`);
    if (!!a.hidden !== !!b.hidden) out.push(`${a.hidden ? "Don't ask" : "Ask"} ${name}`);
    if ((a.label ?? "") !== (b.label ?? "") && !(a.add && !b.add)) out.push(a.label ? `Ask ${name} as "${a.label}"` : `Ask ${name} by its own words again`);
  }
  if (dropped) out.push(`Drop ${dropped === 1 ? "a change" : `${dropped} changes`} for points the answer no longer has`);
  return out;
}

// ---------- A new order ----------

// The items an order moved, fewest first: those outside the longest run that kept its order (the rest only shifted
// to make room). Each with where it went, from 1.
export function movedIn(before: readonly string[], after: readonly string[]): { id: string; to: number }[] {
  const place = new Map(before.map((id, i) => [id, i]));
  const kept = after.filter((id) => place.has(id));
  const at = kept.map((id) => place.get(id) as number);
  // Longest increasing run of their old places (patience sorting).
  const tails: number[] = [];
  const prev: number[] = new Array(at.length).fill(-1);
  at.forEach((p, i) => {
    let lo = 0;
    let hi = tails.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if ((at[tails[mid] as number] as number) < p) lo = mid + 1;
      else hi = mid;
    }
    if (lo > 0) prev[i] = tails[lo - 1] as number;
    tails[lo] = i;
  });
  const stayed = new Set<number>();
  for (let i = tails.at(-1) ?? -1; i >= 0; i = prev[i] as number) stayed.add(i);
  return kept.flatMap((id, i) => (stayed.has(i) ? [] : [{ id, to: after.indexOf(id) + 1 }]));
}
