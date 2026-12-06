// Pasting several flashcards or quiz questions at once (PLAN 14.14, point 3): from a spreadsheet's columns, an export
// (Quizlet's and Anki's are tab-separated), or a document typed as blocks with a blank line between them. Read into
// items, with what can't be read named by where it is. What's pasted is text, escaped into HTML here: any markup in
// it shows as typed.
import { EDITING, plainText } from "@retainlearn/core";
import type { FlashcardFields, QuestionFields } from "@retainlearn/core";

export type Pasted<T> = { items: T[]; problems: string[] };

const escape = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
// Spaces, tabs and the no-break spaces documents paste, each run as one space.
const tidy = (s: string) => s.replace(/[ \t\u00a0]+/g, " ").trim();

// Rows of cells from tab-separated text, as spreadsheets copy it: a cell in quotes can hold tabs, line breaks and
// doubled quotes. Quotes that never close are read as plain text, one row per line.
export function tsvRows(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch !== '"') cell += ch;
      else if (text[i + 1] === '"') {
        cell += '"';
        i++;
      } else quoted = false;
    } else if (ch === '"' && cell === "") quoted = true;
    else if (ch === "\t") {
      row.push(cell);
      cell = "";
    } else if (ch === "\n") {
      row.push(cell);
      rows.push(row);
      row = [];
      cell = "";
    } else if (ch !== "\r") cell += ch;
  }
  if (quoted) return text.split(/\r?\n/).map((line) => line.split("\t")).filter((r) => r.some((c) => c.trim()));
  if (cell || row.length) rows.push([...row, cell]);
  return rows.filter((r) => r.some((c) => c.trim()));
}

// Lines as HTML: lines starting "- ", "* " or "• " a bulleted list, "1. " or "1) " a numbered one, the rest paragraphs.
export function linesToHtml(lines: readonly string[]): string {
  const blocks: { tag: "p" | "ul" | "ol"; items: string[] }[] = [];
  let open: "ul" | "ol" | null = null;
  for (const raw of lines) {
    const line = tidy(raw);
    const item = /^(?:[-*•]|(\d{1,3})[.)])\s+(.+)$/.exec(line);
    const last = blocks.at(-1);
    if (!line) open = null;
    else if (item) {
      const tag = item[1] ? "ol" : "ul";
      if (open === tag && last) last.items.push(item[2] ?? "");
      else blocks.push({ tag, items: [item[2] ?? ""] });
      open = tag;
    } else {
      blocks.push({ tag: "p", items: [line] });
      open = null;
    }
  }
  return blocks.map((b) => (b.tag === "p" ? `<p>${escape(b.items[0] ?? "")}</p>` : `<${b.tag}>${b.items.map((i) => `<li>${escape(i)}</li>`).join("")}</${b.tag}>`)).join("");
}

// Blocks of lines with a blank line between them, each with the line it starts on.
function blocksOf(text: string): { lines: string[]; line: number }[] {
  const blocks: { lines: string[]; line: number }[] = [];
  let current: { lines: string[]; line: number } | null = null;
  text.split(/\r?\n/).forEach((raw, i) => {
    if (!raw.trim()) current = null;
    else if (current) current.lines.push(raw);
    else blocks.push((current = { lines: [raw], line: i + 1 }));
  });
  return blocks;
}

// Columns (a spreadsheet, an export) when most rows have two cells or more, else typed blocks: a tab that only
// indents a line (a list copied from a document) doesn't make columns.
function columnsOf(text: string): string[][] | null {
  if (!text.includes("\t")) return null;
  const rows = tsvRows(text);
  const split = rows.filter((r) => r.filter((c) => c.trim()).length >= 2).length;
  return split * 2 >= rows.length ? rows : null;
}

const tooLong = (...html: string[]) => html.some((h) => h.length > EDITING.html);
// What two answers are compared by: their text, in any case.
const plain = (html: string) => plainText(html).toLocaleLowerCase();

// Flashcards: columns (the question, then its answer; more columns are left out), or blocks (the question on the first
// line, its answer on the lines under it).
export function pasteFlashcards(text: string): Pasted<FlashcardFields> {
  const items: FlashcardFields[] = [];
  const problems: string[] = [];
  const rows = columnsOf(text);
  const tabs = !!rows;
  const add = (where: string, question: readonly string[], answer: readonly string[]) => {
    const q = linesToHtml(question);
    const a = linesToHtml(answer);
    if (!q) problems.push(`${where} has no question.`);
    else if (!a) problems.push(`${where} has no answer: ${tabs ? "put it in the next column" : "put it on the lines under the question"}.`);
    else if (tooLong(q, a)) problems.push(`${where} is too long: keep each side to ${EDITING.html.toLocaleString("en")} characters.`);
    else items.push({ question: q, answer: a, recall: null });
  };
  if (rows) rows.forEach((row, i) => add(`Row ${i + 1}`, (row[0] ?? "").split("\n"), (row[1] ?? "").split("\n")));
  else for (const b of blocksOf(text)) add(`The flashcard on line ${b.line}`, b.lines.slice(0, 1), b.lines.slice(1));
  return { items, problems };
}

// Quiz questions: columns (question, right answer, wrong answers), or blocks (the question, the right answer, then
// each wrong answer, one to a line).
export function pasteQuestions(text: string): Pasted<QuestionFields> {
  const items: QuestionFields[] = [];
  const problems: string[] = [];
  const rows = columnsOf(text);
  const tabs = !!rows;
  const add = (where: string, cells: readonly string[]) => {
    const [question = "", answer = "", ...rest] = cells.map((c, i) => (i === 0 ? linesToHtml(c.split("\n")) : linesToHtml([c])));
    const wrongAnswers = rest.filter(Boolean);
    const all = [answer, ...wrongAnswers].map(plain);
    if (!question) problems.push(`${where} has no question.`);
    else if (!answer) problems.push(`${where} has no right answer: ${tabs ? "put it in the next column" : "put it on the line under the question"}.`);
    else if (!wrongAnswers.length) problems.push(`${where} needs at least one wrong answer, ${tabs ? "in the columns after the right one" : "on the lines under the right one"}.`);
    else if (wrongAnswers.length > EDITING.wrongAnswers.max) problems.push(`${where} has ${wrongAnswers.length} wrong answers: ${EDITING.wrongAnswers.max} at most.`);
    else if (new Set(all).size !== all.length) problems.push(`${where}'s answers must all be different.`);
    else if (tooLong(question, answer, ...wrongAnswers)) problems.push(`${where} is too long: keep each part to ${EDITING.html.toLocaleString("en")} characters.`);
    else items.push({ question, answer, wrongAnswers, flashcardId: null, difficulty: null, explanation: "" });
  };
  if (rows) rows.forEach((row, i) => add(`Row ${i + 1}`, row));
  else for (const b of blocksOf(text)) add(`The question on line ${b.line}`, b.lines);
  return { items, problems };
}
