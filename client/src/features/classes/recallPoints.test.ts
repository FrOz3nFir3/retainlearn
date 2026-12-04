// A flashcard's recall points with its editors' changes on top (the prototype's data/points.js): what a review asks
// once a point is renamed, left out, split into its bullets, or a part no point asked is made one. Working the points
// out reads HTML in a browser, so these start from an answer already worked out. Each test is a rule written as an
// example.
import { test } from "node:test";
import assert from "node:assert/strict";
import type { AnswerAnalysis, AnswerBlock, RecallPoint } from "./recallPoints.ts";
import { knownKeys, orphanedOverrides, recallPoints, withOverrides } from "./recallPoints.ts";

const point = (key: string, at: number, more: Partial<RecallPoint> = {}): RecallPoint => ({ key, kind: "label", label: key, cue: true, html: `<p>${key}</p>`, section: null, items: 1, at, ...more });
const block = (at: number, more: Partial<AnswerBlock> = {}): AnswerBlock => ({ kind: "text", text: "", html: "", at, section: null, role: "point", key: null, suggest: null, lang: null, ...more });

// "Closures keep their scope" (the opening), a list of three bullets, a note after it, and code.
const list = point("main›Kinds (3 items)", 1, {
  kind: "list",
  items: 3,
  parts: [
    { html: "Function scope", text: "Function scope" },
    { html: "Block scope", text: "Block scope" },
    { html: "Module scope", text: "Module scope and what it holds" },
  ],
});
const analysis: AnswerAnalysis = {
  points: [point("main›(opening)", 0, { kind: "opening", label: "The short answer" }), list],
  blocks: [
    block(0),
    block(1, { kind: "list" }),
    block(2, { role: "note", text: "A closure is made each time a function is", key: "+main›A closure is made each time a function…", suggest: "A closure" }),
    block(3, { kind: "code", role: "note", text: "const add = (a) => (b) => a + b;", key: "+main›code const add = (a) => (b) =>…" }),
  ],
};
const keysOf = (points: RecallPoint[]) => points.map((p) => p.key);

test("with no changes, a review asks the points as they were worked out", () => {
  assert.equal(withOverrides(analysis, null), analysis.points);
  assert.equal(withOverrides(analysis, { mode: "auto", points: {} }), analysis.points);
});

test("a point left out isn't asked; a renamed one is asked by its new prompt, and keeps the one worked out", () => {
  const points = withOverrides(analysis, { mode: "auto", points: { "main›(opening)": { hidden: true }, "main›Kinds (3 items)": { label: "  Name the three scopes  " } } });
  assert.deepEqual(keysOf(points), ["main›Kinds (3 items)"]);
  assert.deepEqual([points[0]?.label, points[0]?.detected, points[0]?.cue], ["Name the three scopes", "main›Kinds (3 items)", true]);
});

test("a list split into its bullets: a point each, in order, asked by its prompt or else its first words (and marked as needing one)", () => {
  const points = withOverrides(analysis, { mode: "auto", points: { "main›Kinds (3 items)": { split: true }, "main›Kinds (3 items)›1": { label: "Scope of a var?" }, "main›Kinds (3 items)›2": { hidden: true } } });
  assert.deepEqual(keysOf(points), ["main›(opening)", "main›Kinds (3 items)›1", "main›Kinds (3 items)›3"]);
  assert.deepEqual(
    points.slice(1).map((p) => [p.label, p.cue, p.html]),
    [
      ["Scope of a var?", true, "Function scope"],
      ["Module scope and what it…", false, "Module scope"],
    ],
  );
});

test("a part no point asked, made a point: asked by its prompt, else the term it defines, else its first words, where it is in the answer", () => {
  const note = "+main›A closure is made each time a function…";
  const code = "+main›code const add = (a) => (b) =>…";
  const points = withOverrides(analysis, { mode: "auto", points: { [code]: { add: true }, [note]: { add: true } } });
  assert.deepEqual(keysOf(points), ["main›(opening)", "main›Kinds (3 items)", note, code]);
  assert.deepEqual(
    points.slice(2).map((p) => [p.kind, p.label, p.cue]),
    [
      ["added", "A closure", true],
      ["added", "const add = (a) =>…", false],
    ],
  );
  const named = withOverrides(analysis, { mode: "auto", points: { [code]: { add: true, label: "Write add, curried" } } });
  assert.deepEqual([named.at(-1)?.label, named.at(-1)?.cue], ["Write add, curried", true]);
  assert.equal(withOverrides(analysis, { mode: "auto", points: { [note]: { add: true, hidden: true } } }).length, 2, "added, then left out");
});

test("reviewed as one card, a flashcard has no points, whatever else was changed", () => {
  assert.deepEqual(recallPoints({ answer: "<p>Anything</p>", recall: { mode: "whole", points: { "main›(opening)": { label: "Kept for later" } } } }), []);
});

test("the keys a change can name are the points, a list's bullets and the parts no point asks; changes to keys the answer lost are orphans", () => {
  assert.deepEqual(
    [...knownKeys(analysis)],
    ["main›(opening)", "main›Kinds (3 items)", "main›Kinds (3 items)›1", "main›Kinds (3 items)›2", "main›Kinds (3 items)›3", "+main›A closure is made each time a function…", "+main›code const add = (a) => (b) =>…"],
  );
  assert.deepEqual(orphanedOverrides(analysis, { mode: "auto", points: { "main›(opening)": { hidden: true }, "main›Gone": { label: "Was here" } } }), ["main›Gone"]);
  assert.deepEqual(withOverrides(analysis, { mode: "auto", points: { "main›Gone": { hidden: true } } }), analysis.points, "an orphan changes nothing");
});
