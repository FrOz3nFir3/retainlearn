// Which flashcard teaches a quiz question, from the words they share (the prototype's data/match.js): a question linked
// to no flashcard goes in the round of the flashcard closest to it (rounds.ts), "Why?" offers that flashcard as a guess
// (the client's why.ts), and the editor suggests links with it. Plain TF-IDF cosine over words and code identifiers: no
// index, no dependencies, no DOM.
// Measured in the prototype on the real Programming questions (146 linked by their author): the author's flashcard was
// the closest 60% of the time and in the closest 3 89% of the time, so a guess is always said to be one.
import { plainText } from "./answerTime.ts";
import type { QuestionContent } from "./answerTime.ts";
import type { FlashcardFields } from "./studySetChanges.ts";

// What's read of a question and of a flashcard: their HTML, from the editor (a made-up one in a test may have none).
export type QuestionText = Partial<Pick<QuestionContent, "question" | "answer" | "wrongAnswers">>;
export type FlashcardText = Partial<Pick<FlashcardFields, "question" | "answer">>;

const STOP = new Set(
  "the and for are was were that this with from into what which when will would should could does did has have had not but you your its it's they them their there then than can how why who use used using each also only just like more most some such very other about after before because between both during following given here many must same these those through under until while where whether being been value values code".split(
    " ",
  ),
);
// Words and identifiers, camelCase parts too ("getPrototypeOf" also counts as "prototype"), plurals folded.
export function terms(text: string): string[] {
  const out: string[] = [];
  for (const raw of text.match(/[A-Za-z_$][A-Za-z0-9_$]*/g) ?? []) {
    const parts = raw.length > 3 ? raw.split(/(?<=[a-z])(?=[A-Z])|_/).filter(Boolean) : [];
    for (const w of new Set([raw, ...(parts.length > 1 ? parts : [])])) {
      let t = w.toLowerCase();
      if (t.length > 4 && t.endsWith("s") && !t.endsWith("ss")) t = t.slice(0, -1);
      if (t.length > 2 && !STOP.has(t)) out.push(t);
    }
  }
  return out;
}

type Weighted = [tokens: string[], weight: number][];
type Stats = { idf: Map<string, number>; unseen: number };
type Vector = { v: Map<string, number>; norm: number };

// HTML's prose and its code blocks apart, as plain text: the names in a code sample say less about the topic, so they
// count for less. Cut at each </pre>, so the HTML is read in one pass: a regular expression searching ahead for the
// closing tag can take quadratic time on content made to repeat the opening one (answerTime.ts reads HTML the same
// way). A block that never closes isn't one.
function proseAndCode(html = ""): [prose: string, code: string] {
  const pieces = html.split(/<\/pre>/i);
  const last = pieces.pop() ?? "";
  let prose = "";
  let code = "";
  for (const piece of pieces) {
    const at = piece.toLowerCase().indexOf("<pre");
    prose += ` ${at < 0 ? piece : piece.slice(0, at)}`;
    if (at >= 0) code += ` ${piece.slice(at)}`;
  }
  return [plainText(`${prose} ${last}`), plainText(code)];
}

const weighted = (html: string | undefined, prose: number, code: number): Weighted => {
  const [p, c] = proseAndCode(html);
  return [
    [terms(p), prose],
    [terms(c), code],
  ];
};

function idfOf(docs: string[][]): Stats {
  const df = new Map<string, number>();
  for (const d of docs) for (const t of new Set(d)) df.set(t, (df.get(t) ?? 0) + 1);
  const n = docs.length;
  return { idf: new Map([...df].map(([t, k]) => [t, Math.log((n + 1) / (k + 1)) + 1])), unseen: Math.log(n + 1) + 1 };
}

function vectorize(parts: Weighted, { idf, unseen }: Stats): Vector {
  const tf = new Map<string, number>();
  for (const [tokens, weight] of parts) for (const t of tokens) tf.set(t, (tf.get(t) ?? 0) + weight);
  const v = new Map<string, number>();
  let norm = 0;
  for (const [t, n] of tf) {
    const w = Math.sqrt(n) * (idf.get(t) ?? unseen);
    v.set(t, w);
    norm += w * w;
  }
  return { v, norm: Math.sqrt(norm) };
}

function cosine(a: Vector, b: Vector): number {
  if (!a.norm || !b.norm) return 0;
  const [small, big] = a.v.size < b.v.size ? [a, b] : [b, a];
  let dot = 0;
  for (const [t, w] of small.v) dot += w * (big.v.get(t) ?? 0);
  return dot / (a.norm * b.norm);
}

const questionParts = (q: QuestionText, optionWeight: number): Weighted => [
  ...weighted(q.question, 1, 0.4),
  ...weighted(q.answer, 1, 0.4),
  ...(optionWeight ? (q.wrongAnswers ?? []).flatMap((o) => weighted(o, optionWeight, optionWeight * 0.4)) : []),
];

// One corpus per list of flashcards (a set's content is a new list after any change, so this stays honest).
const corpora = new WeakMap<readonly FlashcardText[], { stats: Stats; vectors: Vector[] }>();
function corpus(flashcards: readonly FlashcardText[]) {
  let c = corpora.get(flashcards);
  if (!c) {
    const docs = flashcards.map((f) => [...weighted(f.question, 2, 0.67), ...weighted(f.answer, 1, 1)]);
    const stats = idfOf(docs.map((parts) => parts.flatMap(([tokens]) => tokens)));
    c = { stats, vectors: docs.map((parts) => vectorize(parts, stats)) };
    corpora.set(flashcards, c);
  }
  return c;
}

// Below this, no flashcard really covers the question (or it's mostly code): no guess.
export const WEAK_MATCH = 0.08;

// The flashcards most likely to teach a question, best first: each one's place in the list, and how close (0 to 1).
export function closestFlashcards(question: QuestionText, flashcards: readonly FlashcardText[], limit = 3): { index: number; score: number }[] {
  if (!flashcards.length) return [];
  const { stats, vectors } = corpus(flashcards);
  const q = vectorize(questionParts(question, 0.5), stats);
  return vectors
    .map((v, index) => ({ index, score: cosine(q, v) }))
    .filter((r) => r.score >= 0.03)
    .sort((a, b) => b.score - a.score)
    .slice(0, limit);
}

// The part of a flashcard's answer that answers a question: its place in parts, or -1 when none shares a word with it.
// parts: the answer cut up (cutting it reads its HTML, which takes a browser: the client's why.ts), each with its bold
// title, if it has one, whose words count three times, as a title names its part's topic.
export function closestPart(question: QuestionText, parts: readonly { title: string | null; html: string }[]): number {
  const docs: Weighted[] = parts.map((p) => [[terms(p.title ?? ""), 3], ...weighted(p.html, 1, 0.6)]);
  const stats = idfOf(docs.map((d) => d.flatMap(([tokens]) => tokens)));
  const q = vectorize(questionParts(question, 0), stats);
  const best = docs.map((d, i) => ({ i, score: cosine(q, vectorize(d, stats)) })).sort((a, b) => b.score - a.score)[0];
  return best && best.score ? best.i : -1;
}
