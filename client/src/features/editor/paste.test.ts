// Pasting several flashcards or quiz questions (paste.ts): a spreadsheet's columns, quoted cells, blocks typed with a
// blank line between them, lists in an answer, markup kept as text, and what can't be read named by where it is.
import { test } from "node:test";
import assert from "node:assert/strict";
import { linesToHtml, pasteFlashcards, pasteQuestions, tsvRows } from "./paste.ts";

test("a spreadsheet's two columns are flashcards, one a row; a quoted cell keeps its line breaks", () => {
  const text = 'What is HTTP?\tA protocol\r\n"Two methods?"\t"- GET\n- POST"\n\n';
  assert.deepEqual(tsvRows(text), [
    ["What is HTTP?", "A protocol"],
    ["Two methods?", "- GET\n- POST"],
  ]);
  const { items, problems } = pasteFlashcards(text);
  assert.deepEqual(problems, []);
  assert.deepEqual(
    items.map((f) => [f.question, f.answer]),
    [
      ["<p>What is HTTP?</p>", "<p>A protocol</p>"],
      ["<p>Two methods?</p>", "<ul><li>GET</li><li>POST</li></ul>"],
    ],
  );
});

test("typed blocks: the question's line, then its answer, with bullets and numbers as lists", () => {
  const text = "Name the layers\nFrom the top:\n1. Application\n2) Transport\n* a note\nThe end\n\n\nWhat is 2 < 3?\n-5 is less";
  const { items, problems } = pasteFlashcards(text);
  assert.deepEqual(problems, []);
  assert.equal(items[0]?.answer, "<p>From the top:</p><ol><li>Application</li><li>Transport</li></ol><ul><li>a note</li></ul><p>The end</p>");
  // Markup is text: escaped, never read as HTML. "-5" isn't a bullet.
  assert.equal(items[1]?.question, "<p>What is 2 &lt; 3?</p>");
  assert.equal(items[1]?.answer, "<p>-5 is less</p>");
});

test("what can't be read is named by where it is", () => {
  assert.deepEqual(pasteFlashcards("Only a question\n\nQ\nA").problems, ["The flashcard on line 1 has no answer: put it on the lines under the question."]);
  assert.deepEqual(pasteFlashcards("Q\tA\nNo answer\t\n").problems, ["Row 2 has no answer: put it in the next column."]);
  // Quotes that never close are read as plain text.
  assert.deepEqual(tsvRows('"Unclosed\tA\nQ\tB'), [
    ['"Unclosed', "A"],
    ["Q", "B"],
  ]);
});

test("quiz questions: the question, the right answer, then 1 to 7 wrong ones, all different", () => {
  const blocks = pasteQuestions("Which method reads?\nGET\nPOST\nDELETE\n\nCapital of France?\nParis\nLyon");
  assert.deepEqual(blocks.problems, []);
  assert.deepEqual(blocks.items[0], { question: "<p>Which method reads?</p>", answer: "<p>GET</p>", wrongAnswers: ["<p>POST</p>", "<p>DELETE</p>"], flashcardId: null, difficulty: null, explanation: "" });
  assert.equal(blocks.items.length, 2);
  // Columns: empty cells at the end are left out.
  const columns = pasteQuestions("Capital of France?\tParis\tLyon\t\t\nCapital of Spain?\tMadrid\tSeville");
  assert.deepEqual(columns.problems, []);
  assert.deepEqual(columns.items[0]?.wrongAnswers, ["<p>Lyon</p>"]);
  assert.deepEqual(pasteQuestions("Q\nA").problems, ["The question on line 1 needs at least one wrong answer, on the lines under the right one."]);
  assert.deepEqual(pasteQuestions("Q\nA\nB\nC\nD\nE\nF\nG\nH\nI").problems, ["The question on line 1 has 8 wrong answers: 7 at most."]);
  assert.deepEqual(pasteQuestions("Q\nParis\nparis").problems, ["The question on line 1's answers must all be different."]);
});

test("blank lines end a list", () => {
  assert.equal(linesToHtml(["- a", "", "- b"]), "<ul><li>a</li></ul><ul><li>b</li></ul>");
});

test("a list indented with tabs, copied from a document, is still typed blocks, not columns", () => {
  const { items, problems } = pasteFlashcards("Name two methods\n\t- GET\n\t- POST\n\nWhat is REST?\nA style");
  assert.deepEqual(problems, []);
  assert.equal(items[0]?.answer, "<ul><li>GET</li><li>POST</li></ul>");
  assert.equal(items.length, 2);
});

test("flashcards take the first two columns; an export's extra columns (tags) are left out", () => {
  assert.equal(pasteFlashcards("Q\tA\ttag1 tag2").items[0]?.answer, "<p>A</p>");
});
