// Which flashcard teaches a question, from the words they share: each test is a rule written as an example.
import { test } from "node:test";
import assert from "node:assert/strict";
import { WEAK_MATCH, closestFlashcards, closestPart, terms } from "@retainlearn/core";

const flashcards = [
  { question: "<p>What does <code>const</code> declare?</p>", answer: "<p>A block-scoped binding that can't be reassigned.</p>" },
  { question: "<p>What does the event loop do?</p>", answer: "<p>It runs queued callbacks once the call stack is empty.</p>" },
  { question: "<p>How does <code>Array.prototype.reduce</code> work?</p>", answer: "<p>It folds an array into one value with an accumulator.</p>" },
];

test("words and identifiers: camelCase parts, plurals folded, common words left out", () => {
  assert.deepEqual(terms("getPrototypeOf returns the callbacks"), ["getprototypeof", "get", "prototype", "return", "callback"]);
});

test("the closest flashcard comes first; with nothing in common, none comes close", () => {
  const closest = closestFlashcards({ question: "<p>When does the event loop run queued callbacks?</p>", answer: "<p>When the call stack is empty</p>", wrongAnswers: [] }, flashcards);
  assert.equal(closest[0]?.index, 1);
  assert.ok((closest[0]?.score ?? 0) >= WEAK_MATCH);
  assert.deepEqual(closestFlashcards({ question: "<p>Which planet has rings?</p>", answer: "<p>Saturn</p>" }, flashcards), []);
});

test("words in a code block count for less than the words around it", () => {
  // The same four words each way round: the flashcard the prose is about comes first.
  assert.equal(closestFlashcards({ question: "<p>event loop</p><pre><code>accumulator folds</code></pre>" }, flashcards)[0]?.index, 1);
  assert.equal(closestFlashcards({ question: "<p>accumulator folds</p><pre><code>event loop</code></pre>" }, flashcards)[0]?.index, 2);
});

test("the part of an answer that answers a question: the one sharing its words, its title's counting most", () => {
  const parts = [
    { title: "Spread syntax", html: "<p>Copies an array's items into a new array.</p>" },
    { title: "Rest parameters", html: "<p>Collect any number of arguments into one array.</p>" },
  ];
  assert.equal(closestPart({ question: "<p>What do rest parameters collect?</p>", answer: "<p>The remaining arguments</p>" }, parts), 1);
  assert.equal(closestPart({ question: "<p>Which planet has rings?</p>" }, parts), -1);
});

test("HTML made to repeat its opening tags is still read in one pass", () => {
  const hostile = { question: "<pre".repeat(50_000), answer: `${"<pre><code>a".repeat(20_000)}`, wrongAnswers: ["</pre>".repeat(50_000)] };
  const started = performance.now();
  closestFlashcards(hostile, [{ question: hostile.question, answer: hostile.answer }, ...flashcards]);
  assert.ok(performance.now() - started < 1000, `took ${Math.round(performance.now() - started)} ms`);
});
