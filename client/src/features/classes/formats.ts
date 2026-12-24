// The other ways a class asks something you've seen before, so a class isn't the same two moves every time, and some
// of the points you'd rate yourself are checked instead. New things are learned the usual way: only a question you
// hold as a player card (and haven't missed since) or a recall point you've marked before can come another way, about
// one in three of them (FORMAT_ODDS), never the same way twice in a row. None of them makes a class easier:
// - in a quiz, think first (the options come once you've thought of the answer), or true or false, where saying false
//   to a wrong answer means picking the right one next (a guess lands about one time in three);
// - in a review, fill the gap (a term blanked in one of the point's sentences, its choices shown once you've thought
//   of it), or match the pairs (three or four of a flashcard's prompts to their first sentences).
// Each is made from what the set already has (a question's wrong answers, the terms its flashcards put in bold or
// code), so its authors write nothing new. Plain functions with the shuffle passed in (formats.test.ts), but for
// segmentsOf, which reads a point's HTML in the browser.
import { shuffled } from "@retainlearn/core";
import type { PointFormat, QuestionFormat } from "@retainlearn/core";
import type { AnswerOption, QuizQuestion } from "./quizPlan.ts";

export const FORMAT_ODDS = 1 / 3;
export type QuizFormat = "classic" | QuestionFormat;

const textOf = (html: string) => html.replace(/<[^>]*>/g, " ").replace(/&nbsp;/g, " ").replace(/\s+/g, " ").trim();
const wordsIn = (text: string) => (text.match(/\S+/g) ?? []).length;
const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

// Options that only make sense beside the others ("all of the above", "both A and B", a bare "both"), which a true
// or false shows alone.
const LEANS = [/\b(all|none|both|neither) of (the )?(above|these|them|those)\b/i, /\b(both )?[A-D] (and|&) [A-D]\b/, /^(both|neither|all|none)( of them)?\.?$/i];
export const leansOnOthers = (q: { answer: string; wrongAnswers: readonly string[] }): boolean =>
  [q.answer, ...q.wrongAnswers].some((html) => LEANS.some((pattern) => pattern.test(textOf(html))));

// What true or false needs (the editor says so too): three wrong answers, none leaning on the others.
export const fitsTrueFalse = (q: { answer: string; wrongAnswers: readonly string[] }) => q.wrongAnswers.length >= 3 && !leansOnOthers(q);

// How each of a quiz's questions is asked. eligible: held as a player card and not missed, in a class that allows it.
export function quizFormats(questions: readonly QuizQuestion[], eligible: (q: QuizQuestion) => boolean, odds: number, random: () => number): QuizFormat[] {
  let last: QuizFormat = "classic";
  return questions.map((q) => {
    if (!eligible(q) || random() >= odds) return (last = "classic");
    const fits = (["thinkfirst", "truefalse"] as const).filter((f) => f !== last && (f !== "truefalse" || fitsTrueFalse(q)));
    const format = fits[Math.floor(random() * fits.length)];
    return (last = format ?? "classic");
  });
}

// A true or false: the answer proposed about half the time, else one of its wrong answers; and, for a wrong one, what
// the fix-it step offers: the right answer and two other wrong ones (none when the right one is proposed).
export type TrueFalse = { proposed: AnswerOption; rest: AnswerOption[] };
export function trueFalseOf(q: QuizQuestion, random: () => number): TrueFalse {
  const right = random() < 0.5;
  const answer = { html: q.answer, correct: true };
  if (right) return { proposed: answer, rest: [] };
  const [proposed, ...others] = shuffled(q.wrongAnswers, random).map((html) => ({ html, correct: false }));
  return { proposed: proposed ?? answer, rest: shuffled([answer, ...others.slice(0, 2)], random) };
}

// A point's text as it reads, in runs: plain, or a term (bold, or code inline). Block ends are line breaks, and code
// blocks are left out (they aren't sentences). Needs the browser's DOMParser: none, and there's nothing to read.
export type Segment = { text: string; term: "bold" | "code" | null };
const parser = typeof DOMParser === "undefined" ? null : new DOMParser();
const BLOCKS = new Set(["P", "LI", "DIV", "BR", "UL", "OL", "H1", "H2", "H3", "H4", "H5", "H6", "BLOCKQUOTE", "TR"]);
export function segmentsOf(html: string): Segment[] {
  if (!parser) return [];
  const out: Segment[] = [];
  const add = (text: string, term: Segment["term"]) => {
    const prev = out[out.length - 1];
    if (prev && prev.term === term && text !== "\n" && prev.text !== "\n") prev.text += text;
    else out.push({ text, term });
  };
  const walk = (node: Node, term: Segment["term"]) => {
    for (const child of node.childNodes) {
      if (child.nodeType === 3) {
        const text = (child.textContent ?? "").replace(/\s+/g, " ");
        if (text) add(text, term);
        continue;
      }
      if (!(child instanceof Element)) continue;
      const tag = child.tagName;
      if (tag === "PRE" || tag === "SCRIPT" || tag === "STYLE" || tag === "TEMPLATE") {
        add("\n", null);
        continue;
      }
      walk(child, tag === "CODE" ? "code" : (tag === "STRONG" || tag === "B") && term !== "code" ? "bold" : term);
      if (BLOCKS.has(tag)) add("\n", null);
    }
  };
  walk(parser.parseFromString(html, "text/html").body, null);
  return out;
}

// The runs split into sentences: at a full stop, question or exclamation mark followed by a space, or a line break,
// only in plain text (a term like Object.freeze stays whole). Blank sentences are dropped.
export function sentencesOf(segments: readonly Segment[]): Segment[][] {
  const out: Segment[][] = [];
  let current: Segment[] = [];
  const end = () => {
    if (current.some((s) => s.text.trim())) out.push(current);
    current = [];
  };
  for (const segment of segments) {
    if (segment.term) {
      current.push({ ...segment });
      continue;
    }
    segment.text.split(/(?<=[.!?])\s+|\n+/).forEach((part, i) => {
      if (i > 0) end();
      const text = current.length ? part : part.trimStart();
      if (text) current.push({ text, term: null });
    });
  }
  end();
  return out;
}

// A term: a bold or code run of 1 to 4 words, 2 to 40 characters, without the punctuation after it ("Hoisting:"); not
// a word in bold for emphasis ("do **not** use"), which would make a gap with nothing to learn.
export type Term = { text: string; code: boolean };
const termText = (text: string) => text.trim().replace(/[\s:;,.!?]+$/, "");
const EMPHASIS = new Set(
  "not no never always only all any each every both none must should cannot can't don't doesn't isn't aren't won't also very just still even more most less least important note warning same different"
    .split(" "),
);
const isTerm = (text: string) => text.length >= 2 && text.length <= 40 && wordsIn(text) <= 4 && !EMPHASIS.has(text.toLowerCase());
// A set's terms skip the bold that leads a line: a label ("Use Case:", "Why?"), which would make a choice no one would
// pick.
export function termsOf(sentences: readonly Segment[][]): Term[] {
  const seen = new Set<string>();
  const out: Term[] = [];
  const inside = sentences.flatMap((sentence) => {
    const first = sentence.findIndex((s) => s.text.trim());
    return sentence.filter((s, i) => !(i === first && s.term === "bold"));
  });
  for (const segment of inside) {
    const text = segment.term ? termText(segment.text) : "";
    if (!isTerm(text) || seen.has(text.toLowerCase())) continue;
    seen.add(text.toLowerCase());
    out.push({ text, code: segment.term === "code" });
  }
  return out;
}

// A gap: a term blanked in a sentence of 6 to 30 words (never the term a line starts with, its label; never one the
// sentence has twice), with three other terms of the set to choose from, all of its kind (words or code), nearest in
// length first (none the sentence holds). Null when no sentence has one with three others to go with it. gapsOf: every
// gap the sentences can make, each with the terms (up to six) its three other choices are drawn from: what gapOf picks
// from, and what the editor shows.
export type Gap = { before: string; after: string; answer: Term; options: Term[] };
export type GapChance = { before: string; after: string; answer: Term; others: Term[] };
const OPTIONS = 4;
export function gapsOf(sentences: readonly Segment[][], pool: readonly Term[]): GapChance[] {
  return sentences.flatMap((sentence) => {
    const whole = sentence.map((s) => s.text).join("");
    const words = wordsIn(whole);
    if (words < 6 || words > 30) return [];
    const first = sentence.findIndex((s) => s.text.trim());
    return sentence.flatMap((segment, i): GapChance[] => {
      const text = segment.term ? termText(segment.text) : "";
      const times = text ? whole.toLowerCase().split(text.toLowerCase()).length - 1 : 0;
      if (i === first || !isTerm(text) || times !== 1) return [];
      const answer = { text, code: segment.term === "code" };
      const others = pool
        .filter((t) => t.code === answer.code && t.text.toLowerCase() !== answer.text.toLowerCase() && !whole.toLowerCase().includes(t.text.toLowerCase()))
        .sort((a, b) => Math.abs(a.text.length - answer.text.length) - Math.abs(b.text.length - answer.text.length))
        .slice(0, 6);
      if (others.length < OPTIONS - 1) return [];
      const lead = segment.text.match(/^\s*/)?.[0] ?? "";
      const tail = segment.text.slice(lead.length + answer.text.length);
      return [{ before: sentence.slice(0, i).map((s) => s.text).join("") + lead, after: tail + sentence.slice(i + 1).map((s) => s.text).join(""), answer, others }];
    });
  });
}
export function gapOf(sentences: readonly Segment[][], pool: readonly Term[], random: () => number): Gap | null {
  const chance = shuffled(gapsOf(sentences, pool), random)[0];
  if (!chance) return null;
  const { others, ...gap } = chance;
  return { ...gap, options: shuffled([gap.answer, ...shuffled(others, random).slice(0, OPTIONS - 1)], random) };
}

// Match the pairs: three or four prompts (four chosen at random from more), each to its first sentence, with the
// prompt's own words masked so the pair isn't given away; prompts in reading order, sentences shuffled. Null with fewer
// than three that have something left to show.
export type Match = { keys: string[]; labels: { key: string; label: string }[]; texts: { key: string; text: string }[] };
const MATCH_MAX = 4;
const TEXT_MAX = 110;
// A longer prompt's own words: four letters or more, but for the commonest.
const COMMON = new Set(["about", "does", "from", "have", "into", "that", "them", "they", "this", "what", "when", "with", "your"]);
const wordsOf = (label: string) => label.split(/[^\p{L}\p{N}]+/u).filter((w) => w.length >= 4 && !COMMON.has(w.toLowerCase()));
function firstSentence(text: string, label: string): string {
  const sentence = text.trim().split(/(?<=[.!?])\s/)[0] ?? "";
  const whole = termText(label);
  let masked = whole.length >= 2 ? sentence.replace(new RegExp(escape(whole), "gi"), "…") : sentence;
  for (const word of wordsOf(whole)) masked = masked.replace(new RegExp(`(?<![\\p{L}\\p{N}])${escape(word)}(?![\\p{L}\\p{N}])`, "giu"), "…");
  if (masked.length <= TEXT_MAX) return masked;
  return `${masked.slice(0, TEXT_MAX).replace(/\s+\S*$/, "")}…`;
}
// The points a match can pair (each prompt and sentence once, with something left to show): what matchOf picks from,
// and what the editor shows.
type MatchPoint = { key: string; label: string; text: string };
export function matchable(points: readonly MatchPoint[]): MatchPoint[] {
  const labels = new Set<string>();
  const texts = new Set<string>();
  return points.flatMap((p) => {
    const text = firstSentence(p.text, p.label);
    const label = termText(p.label).toLowerCase();
    if (!text.replace(/…/g, "").trim() || labels.has(label) || texts.has(text)) return [];
    labels.add(label);
    texts.add(text);
    return [{ key: p.key, label: p.label, text }];
  });
}
export function matchOf(points: readonly MatchPoint[], random: () => number): Match | null {
  const usable = matchable(points);
  if (usable.length < 3) return null;
  const chosen = usable.length > MATCH_MAX ? shuffled(usable, random).slice(0, MATCH_MAX).sort((a, b) => usable.indexOf(a) - usable.indexOf(b)) : usable;
  return {
    keys: chosen.map((p) => p.key),
    labels: chosen.map(({ key, label }) => ({ key, label })),
    texts: shuffled(chosen.map(({ key, text }) => ({ key, text })), random),
  };
}

// How a review's flashcards ask their points: a gap on some, and at most one match a flashcard (from the point it
// starts on, with the points after it that you've marked before and that have a real prompt). seen: the points you've
// marked before. pool: the set's terms (termsOf over its flashcards).
export type CardFormats = { gaps: Record<string, Gap>; match: Match | null };
type FormatPoint = { key: string; label: string; cue: boolean; sentences: Segment[][] };
const sentenceText = (sentences: readonly Segment[][]) => sentences.map((s) => s.map((x) => x.text).join("")).join(" ");

// Read from the HTML (browser only), the same for a class and the editor's preview: a set's terms, from its flashcards'
// answers; a recall point as the formats take it.
export const termsOfAnswers = (answers: readonly string[]): Term[] => termsOf(answers.flatMap((html) => sentencesOf(segmentsOf(html))));
export const formatPointOf = (p: { key: string; label: string; cue: boolean; html: string }): FormatPoint => ({ key: p.key, label: p.label, cue: p.cue, sentences: sentencesOf(segmentsOf(p.html)) });
export const matchPointOf = (p: FormatPoint): MatchPoint => ({ key: p.key, label: p.label, text: sentenceText(p.sentences) });
export function reviewFormats(cards: readonly { id: string; points: readonly FormatPoint[]; seen: ReadonlySet<string> }[], pool: readonly Term[], odds: number, random: () => number): Record<string, CardFormats> {
  let last: PointFormat | "classic" = "classic";
  const out: Record<string, CardFormats> = {};
  for (const card of cards) {
    const gaps: Record<string, Gap> = {};
    let match: Match | null = null;
    card.points.forEach((point, at) => {
      if (match?.keys.includes(point.key)) return;
      if (!card.seen.has(point.key) || random() >= odds) {
        last = "classic";
        return;
      }
      const ways: (() => void)[] = [];
      const gap = last !== "gap" ? gapOf(point.sentences, pool, random) : null;
      if (gap) ways.push(() => void (gaps[point.key] = gap));
      if (last !== "match" && !match && point.cue) {
        const next = card.points.slice(at).filter((p) => p.cue && card.seen.has(p.key) && !gaps[p.key]).slice(0, MATCH_MAX);
        const found = matchOf(next.map(matchPointOf), random);
        if (found?.keys.includes(point.key)) ways.push(() => void (match = found));
      }
      const way = ways[Math.floor(random() * ways.length)];
      if (!way) {
        last = "classic";
        return;
      }
      way();
      last = gaps[point.key] ? "gap" : "match";
    });
    out[card.id] = { gaps, match };
  }
  return out;
}
