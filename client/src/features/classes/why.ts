// The "why" behind a quiz question (the prototype's data/match.js): which flashcard teaches it, and which part of that
// flashcard answers it, so "Why?" shows a few lines rather than a long answer whole. A question linked to a flashcard
// uses it; one linked to none gets the closest flashcard, as a guess, when one comes close enough, unless its editors
// wrote an explanation (that's its why, Why.tsx). The matching is core's (closestFlashcards.ts): the same guess puts a
// question linked to no flashcard in that flashcard's round.
// Splitting an answer into parts reads its HTML, which needs a browser (DOMParser): elsewhere an answer is one part.
import { WEAK_MATCH, closestFlashcards, closestPart } from "@retainlearn/core";
import { textOf } from "#utils/safeHtml.ts";

type Flashcard = { _id: string; question: string; answer: string };
type Question = { question: string; answer: string; wrongAnswers: readonly string[]; flashcardId?: string | null; explanation?: string };

const parser = typeof DOMParser === "undefined" ? null : new DOMParser();
const clean = (s: string) => s.replace(/\s+/g, " ").trim();
// A paragraph that's all (or nearly all) bold, and short: a part's title.
const isTitle = (el: Element) => {
  if (el.tagName !== "P") return false;
  const text = clean(el.textContent ?? "");
  const bold = clean([...el.querySelectorAll("strong, b")].map((s) => s.textContent ?? "").join(" "));
  return text.length >= 3 && text.length <= 90 && bold.length >= text.length * 0.8;
};

export type Passage = { title: string | null; html: string };
// An answer in parts: its bold-titled sections, or else paragraphs, each keeping the code block or list after it.
export function passages(answerHtml: string): Passage[] {
  if (!parser) return [{ title: null, html: answerHtml }];
  const blocks = [...parser.parseFromString(answerHtml, "text/html").body.children];
  const sections: Passage[] = [];
  for (const el of blocks) {
    const last = sections.at(-1);
    if (isTitle(el)) sections.push({ title: clean(el.textContent ?? "").replace(/[:.]$/, ""), html: "" });
    else if (last) last.html += el.outerHTML;
  }
  if (sections.filter((s) => s.html).length >= 2) {
    const intro = blocks
      .slice(0, blocks.findIndex(isTitle))
      .map((el) => el.outerHTML)
      .join("");
    return [...(intro ? [{ title: null, html: intro }] : []), ...sections.filter((s) => s.html)];
  }
  const out: (Passage & { attached: boolean })[] = [];
  for (const el of blocks) {
    const last = out.at(-1);
    if (["PRE", "UL", "OL", "DIV"].includes(el.tagName) && last && !last.attached) Object.assign(last, { html: last.html + el.outerHTML, attached: true });
    else out.push({ title: null, html: el.outerHTML, attached: false });
  }
  return out.map(({ title, html }) => ({ title, html }));
}

export const SHORT_ANSWER = 520; // characters of text: shown whole

// The part of a flashcard that answers a question. partial: there's more to read.
export function whyPassage(question: Question, flashcard: Flashcard): Passage & { partial: boolean } {
  const whole = { title: null, html: flashcard.answer, partial: false };
  if (textOf(flashcard.answer).length <= SHORT_ANSWER) return whole;
  const parts = passages(flashcard.answer);
  if (parts.length < 2) return whole;
  const part = parts[closestPart(question, parts)];
  return part ? { ...part, partial: true } : whole;
}

// Where a question's why comes from: its linked flashcard, or the closest one as a guess (null when none is close, or
// when its editors explained it: a guess next to their explanation would only muddle it).
export type WhySource = { index: number; flashcard: Flashcard; guess: boolean; passage: Passage & { partial: boolean } };
export function whySource(question: Question, flashcards: readonly Flashcard[]): WhySource | null {
  const linked = question.flashcardId ? flashcards.findIndex((f) => f._id === question.flashcardId) : -1;
  const guess = linked < 0 && !textOf(question.explanation ?? "") ? closestFlashcards(question, flashcards, 1)[0] : undefined;
  const index = linked >= 0 ? linked : guess && guess.score >= WEAK_MATCH ? guess.index : -1;
  const flashcard = flashcards[index];
  return flashcard ? { index, flashcard, guess: linked < 0, passage: whyPassage(question, flashcard) } : null;
}
