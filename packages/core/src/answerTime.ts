// How long a question gets in timed play (matches and the daily penalties), and what it's worth as a player card: its
// cost in energy, the points a goal from it scores, and the footballer it plays as (PLAN 5.2, 5.4). Authors will tag a
// question's difficulty (step 6, the editor); until then it's estimated from the content. On top of the thinking time
// comes the time to read it: prose at about 200 words a minute, code by the line, and more per line when the question
// asks you to trace the code ("what will be logged?"). Later, with enough answers, measured times replace the estimate.
// Ported from the prototype's game/timing.js and game/cards.js. The server and the browser both time a question with
// these, so the clock the server checks an answer against is the one the screen showed.
import { effectiveLevel, isFading } from "./playerCards.ts";
import type { QuestionProgress, When } from "./types.ts";

// A question's content as a study set has it (StudySetContent's questions): HTML from the editor.
export type QuestionContent = { question: string; answer: string; wrongAnswers: readonly string[]; difficulty?: Difficulty | null };

export const DIFFICULTIES = ["easy", "medium", "hard"] as const;
export type Difficulty = (typeof DIFFICULTIES)[number];

// think: seconds to work it out, on top of reading. costs: a player card's cost, the higher one from `long` seconds.
export const DIFFICULTY: Record<Difficulty, { label: string; think: number; costs: readonly [number, number]; long: number }> = {
  easy: { label: "Easy", think: 8, costs: [1, 2], long: 30 },
  medium: { label: "Medium", think: 15, costs: [2, 3], long: 45 },
  hard: { label: "Hard", think: 25, costs: [3, 4], long: 70 },
};

// The answer clock: between 15 and 120 seconds in steps of 5; a match's one time-out adds 20; extra time is x1.5.
export const ANSWER_TIME = { min: 15, max: 120, step: 5, timeOut: 20, extra: 1.5 } as const;

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };
const CODE_HEADER = /<div class="code-block-header"[\s\S]*?<\/div>/gi; // the editor's "JavaScript" bar over a code block
const CODE = /<pre[\s\S]*?<\/pre>/gi;

// Plain text from the editor's HTML, with a space at every block edge so "demonstrate:</p><p>The effect" doesn't run
// together. No DOM: the server runs it too.
export function plainText(html: string | null | undefined): string {
  if (!html) return "";
  return html
    .replace(CODE_HEADER, " ")
    .replace(/<\/(p|li|div|pre|h[1-6]|ul|ol|blockquote)>|<br\s*\/?>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (entity, name: string) => {
      if (name[0] !== "#") return ENTITIES[name.toLowerCase()] ?? entity;
      const code = name[1] === "x" || name[1] === "X" ? parseInt(name.slice(2), 16) : parseInt(name.slice(1), 10);
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : entity;
    })
    .replace(/\s+/g, " ")
    .trim();
}

// The lines of code in the HTML's code blocks, blank ones left out.
const linesIn = (html = ""): number =>
  [...html.matchAll(CODE)].reduce(
    (n, [pre]) =>
      n +
      pre
        .replace(CODE_HEADER, "")
        .replace(/<br\s*\/?>/gi, "\n")
        .replace(/<[^>]+>/g, "")
        .split("\n")
        .filter((line) => line.trim()).length,
    0,
  );
const proseWords = (html = ""): number => plainText(html.replace(CODE, " ")).split(" ").filter(Boolean).length;

// "What will be logged / printed / returned…" over a code block: you have to run the code in your head.
const TRACE = /\b(log|logs|logged|print|printed|output|outputs|console|return|returns|returned|result|evaluates?|order of)\b/i;
export const isTrace = (q: Pick<QuestionContent, "question">): boolean => linesIn(q.question) > 0 && TRACE.test(plainText(q.question.replace(CODE, " ")));

const partsOf = (q: QuestionContent): string[] => [q.question, q.answer, ...q.wrongAnswers];

// A question's difficulty: its author's, or an estimate from its content (tagged says which).
export function difficultyOf(q: QuestionContent): { level: Difficulty; tagged: boolean } {
  if (q.difficulty && DIFFICULTIES.includes(q.difficulty)) return { level: q.difficulty, tagged: true };
  const all = partsOf(q);
  const code = all.reduce((n, html) => n + linesIn(html), 0);
  const words = all.reduce((n, html) => n + proseWords(html), 0);
  const level: Difficulty = isTrace(q) ? (code >= 10 ? "hard" : "medium") : code > 0 || words > 70 ? "medium" : "easy";
  return { level, tagged: false };
}

// A question's standard time, and what it's made of (the editor will show the breakdown: "45 s: 15 to think, 7 to read,
// 18 to trace 7 lines, 4 for options").
export function timeParts(q: QuestionContent) {
  const { level, tagged } = difficultyOf(q);
  const all = partsOf(q);
  const lines = all.reduce((n, html) => n + linesIn(html), 0);
  const trace = isTrace(q);
  const parts = {
    think: DIFFICULTY[level].think,
    read: Math.round(all.reduce((n, html) => n + proseWords(html), 0) / 3.3),
    code: Math.round(lines * (trace ? 2.5 : 1.2)),
    options: all.length - 1,
  };
  const raw = parts.think + parts.read + parts.code + parts.options;
  const seconds = Math.min(ANSWER_TIME.max, Math.max(ANSWER_TIME.min, Math.ceil(raw / ANSWER_TIME.step) * ANSWER_TIME.step));
  return { level, tagged, trace, lines, parts, seconds };
}

// The seconds a question's answer clock gives, with extra time (x1.5) if you've asked for it.
export const answerSeconds = (standard: number, extraTime = false): number => Math.round(standard * (extraTime ? ANSWER_TIME.extra : 1));

// A player card's cost in energy, 1 to 4: its difficulty's lower cost, or the higher one for a long read.
const costFrom = ({ level, seconds }: { level: Difficulty; seconds: number }): number => DIFFICULTY[level].costs[seconds >= DIFFICULTY[level].long ? 1 : 0];
export const costOf = (q: QuestionContent): number => costFrom(timeParts(q));

// What a goal from a player card is worth: 1 + its cost + a bonus for its level (2 to 7). A well-remembered hard card
// scores most.
export const powerOf = (cost: number, level: number): number => 1 + cost + Math.floor((Math.max(1, level) - 1) / 2);

// What a player card plays as on the pitch, by its cost: the same footballers in every topic. Looks only: a goal's
// points come from its power.
export const ROLES = { 1: "Winger", 2: "Runner", 3: "Captain", 4: "Star Striker" } as const;
export type Role = (typeof ROLES)[keyof typeof ROLES];
export const roleOf = (cost: number): Role => ROLES[Math.min(4, Math.max(1, Math.round(cost))) as 1 | 2 | 3 | 4];

// From level 4 of 5 a player card wears a gold star.
export const STAR_LEVEL = 4;

// A player card as the stadium shows it: its cost, the level it plays at (one lower while it's fading: the pips and the
// words both say this one, where the prototype's words gave the other) and the level you hold it at, its power,
// whether it's fading, its role and star, and its standard time and difficulty.
export type PlayerCardStats = {
  cost: number;
  level: number;
  heldLevel: number;
  power: number;
  fading: boolean;
  role: Role;
  star: boolean;
  seconds: number;
  difficulty: Difficulty;
  tagged: boolean;
};
export function playerCardStats(q: QuestionContent, progress: QuestionProgress | null | undefined, when: When): PlayerCardStats {
  const time = timeParts(q);
  const cost = costFrom(time);
  const level = effectiveLevel(progress, when);
  return {
    cost,
    level,
    heldLevel: progress?.level ?? 0,
    power: powerOf(cost, level),
    fading: isFading(progress, when),
    role: roleOf(cost),
    star: level >= STAR_LEVEL,
    seconds: time.seconds,
    difficulty: time.level,
    tagged: time.tagged,
  };
}
