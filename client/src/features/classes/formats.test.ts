// The other ways a class asks something you've seen before: which items get one, and how each is made from what the
// set already has (a question's wrong answers, a recall point's sentences). Reading a point's HTML needs a browser,
// so these start from its text already read into segments. Each test is a rule written as an example.
import { test } from "node:test";
import assert from "node:assert/strict";
import type { QuizQuestion } from "./quizPlan.ts";
import type { Segment, Term } from "./formats.ts";
import { gapOf, gapsOf, leansOnOthers, matchable, matchOf, matchPointOf, quizFormats, reviewFormats, sentencesOf, termsOf, trueFalseOf } from "./formats.ts";

const question = (id: string, answer = "<p>A block-scoped binding</p>", wrongAnswers = ["<p>A global</p>", "<p>A function</p>", "<p>A loop</p>"]): QuizQuestion =>
  ({ _id: id, question: `<p>Question ${id}?</p>`, answer, wrongAnswers, flashcardId: null, explanation: "", difficulty: null }) as unknown as QuizQuestion;
const always = (n: number) => () => n;
const plain = (text: string): Segment => ({ text, term: null });
const bold = (text: string): Segment => ({ text, term: "bold" });
const code = (text: string): Segment => ({ text, term: "code" });
const term = (text: string, isCode = false): Term => ({ text, code: isCode });
const POOL = [term("capturing"), term("bubbling"), term("delegation"), term("hoisting"), term("Object.freeze", true)];
const PHASE = [plain("During the "), bold("capturing"), plain(" phase, the event travels from the window down to its target.")];

test("a question you don't hold, or that's on your missed list, is asked the usual way", () => {
  assert.deepEqual(quizFormats([question("a"), question("b")], () => false, 1, always(0)), ["classic", "classic"]);
});

test("with every question eligible and sure to get one, the formats take turns: never the same twice in a row", () => {
  const formats = quizFormats(["a", "b", "c", "d"].map((id) => question(id)), () => true, 1, always(0));
  assert.deepEqual(formats, ["thinkfirst", "truefalse", "thinkfirst", "truefalse"]);
});

test("no chance, no format", () => {
  assert.deepEqual(quizFormats([question("a")], () => true, 0, always(0)), ["classic"]);
});

test("a question whose options lean on each other is never true or false", () => {
  const leaning = question("a", "<p>All of the above</p>");
  assert.deepEqual(quizFormats([leaning, question("b", "<p>All of the above</p>")], () => true, 1, always(0.9)), ["thinkfirst", "classic"]);
});

test("a question with fewer than three wrong answers is never true or false: its fix-it step has nothing to pick", () => {
  assert.deepEqual(quizFormats([question("a", "<p>Yes</p>", ["<p>No</p>"]), question("b", "<p>Yes</p>", ["<p>No</p>"])], () => true, 1, always(0.9)), ["thinkfirst", "classic"]);
});

test("options that lean on each other: the above, these, A and B, a bare both; not a real answer that starts with both", () => {
  for (const text of ["All of the above", "<p>None of these</p>", "Both A and B", "<p>Both</p>", "neither"]) assert.equal(leansOnOthers(question("a", "<p>x</p>", ["<p>y</p>", text])), true, text);
  assert.equal(leansOnOthers(question("a", "<p>Both <code>var</code> and <code>let</code> are hoisted</p>")), false);
  assert.equal(leansOnOthers(question("a")), false);
});

test("more options that lean on the others: the above without of, none of the options, all are correct, an encoded &", () => {
  for (const option of ["All the above", "<p>None of the options</p>", "All are correct", "<p>Both A &amp; B</p>", "None of the answers"]) {
    assert.equal(leansOnOthers({ answer: option, wrongAnswers: ["A loop", "A block"] }), true, option);
  }
  assert.equal(leansOnOthers({ answer: "All arrays are objects", wrongAnswers: ["A loop", "A block"] }), false, "a real answer that starts with all");
});

test("true or false proposes the right answer about half the time", () => {
  const tf = trueFalseOf(question("a"), always(0));
  assert.deepEqual(tf.proposed, { html: "<p>A block-scoped binding</p>", correct: true });
  assert.deepEqual(tf.rest, [], "nothing to fix when it's right");
});

test("true or false proposing a wrong answer keeps the right one and two other wrong ones for the fix-it step", () => {
  const q = question("a");
  const tf = trueFalseOf(q, always(0.9));
  assert.equal(tf.proposed.correct, false);
  assert.ok(q.wrongAnswers.includes(tf.proposed.html));
  assert.equal(tf.rest.length, 3);
  assert.equal(tf.rest.filter((o) => o.correct).length, 1);
  assert.ok(!tf.rest.some((o) => o.html === tf.proposed.html), "not the one just ruled out");
  assert.equal(new Set(tf.rest.map((o) => o.html)).size, 3);
});

test("sentences split at their full stops, never inside a term", () => {
  const sentences = sentencesOf([plain("Use "), code("Object.freeze"), plain(" to lock it. Then move on.\nA new line starts another.")]);
  assert.deepEqual(sentences, [[plain("Use "), code("Object.freeze"), plain(" to lock it.")], [plain("Then move on.")], [plain("A new line starts another.")]]);
});

test("the terms a set has: its bold and code words, short ones, each once, without the punctuation after them", () => {
  assert.deepEqual(termsOf([[plain("It moves "), bold("declarations:"), plain(" up.")], [code("let"), plain(" and "), bold("hoisting"), bold("a very long bold phrase that is not a term")], [plain("Then "), bold("Declarations"), plain(" again.")]]), [
    term("declarations"),
    term("let", true),
    term("hoisting"),
  ]);
});

test("a bold label leading a line isn't a term, so it's never offered as a choice", () => {
  assert.deepEqual(termsOf([[bold("Use Case:"), plain(" caching "), bold("results"), plain(".")], [bold("Why?"), plain(" it's fast.")]]), [term("results")]);
});

test("a gap blanks a term inside a sentence, with three other terms from the set to choose from", () => {
  const gap = gapOf([PHASE], POOL, always(0));
  assert.ok(gap);
  assert.deepEqual(gap.answer, term("capturing"));
  assert.equal(gap.before, "During the ");
  assert.equal(gap.after, " phase, the event travels from the window down to its target.");
  assert.equal(gap.options.length, 4);
  assert.ok(gap.options.some((o) => o.text === "capturing"));
  assert.equal(new Set(gap.options.map((o) => o.text.toLowerCase())).size, 4);
});

test("a gap never blanks a line's leading label", () => {
  assert.equal(gapOf([[bold("Scope:"), plain(" variables declared with let live inside their block.")]], POOL, always(0)), null);
});

test("a gap needs a sentence of 6 to 30 words", () => {
  assert.equal(gapOf([[plain("The "), bold("capturing"), plain(" phase.")]], POOL, always(0)), null);
  assert.equal(gapOf([[plain("The "), bold("capturing"), plain(` phase ${"and so on ".repeat(15)}.`)]], POOL, always(0)), null);
});

test("the editor's preview: every gap a point can make, each with the terms its choices are drawn from", () => {
  const sentence = [plain("During the "), bold("capturing"), plain(" phase, the event travels from the "), bold("window"), plain(" down to its target.")];
  const chances = gapsOf([sentence], [...POOL, term("document"), term("element")]);
  assert.deepEqual(
    chances.map((c) => [c.before, c.answer.text, c.after.slice(0, 7), c.others.map((o) => o.text)]),
    [
      ["During the ", "capturing", " phase,", ["bubbling", "delegation", "hoisting", "document", "element"]],
      ["During the capturing phase, the event travels from the ", "window", " down t", ["element", "bubbling", "hoisting", "document", "delegation"]],
    ],
  );
  assert.deepEqual(gapsOf([sentence], [term("capturing"), term("window"), term("bubbling")]), [], "none with fewer than three to choose from");
});

test("the editor's preview: the points a match can pair, each with what it says", () => {
  assert.deepEqual(matchable([pt("a", "Closure:", "A closure keeps its scope. More."), pt("b", "Hoisting", "Declarations move up."), pt("c", "Hoisting", "Twice.")]), [
    { key: "a", label: "Closure:", text: "A … keeps its scope." },
    { key: "b", label: "Hoisting", text: "Declarations move up." },
  ]);
});

test("a gap's choices are all of its kind: words with a word, code with code, as one of the other kind is easy to rule out", () => {
  assert.equal(gapOf([PHASE], [term("capturing"), term("bubbling"), term("hoisting"), term("Object.freeze", true)], always(0)), null);
});

test("a code gap's choices are code of its shape: a name with names, a call with calls; an expression or a symbol is never one", () => {
  const c = (t: string) => term(t, true);
  const pool = [c("Number"), c("String"), c("Object"), c("Symbol"), c("0 == 0"), c("{...}"), c(".then()"), c("fetch()"), c("JSON.parse()")];
  const [name] = gapsOf([[plain("A Boolean compared with anything else becomes a "), code("bigint"), plain(" first, then compared.")]], pool);
  assert.deepEqual(name?.others.map((o) => o.text), ["Number", "String", "Object", "Symbol"]);
  const [call] = gapsOf([[plain("Get the value out of a promise with "), code("Promise.all()"), plain(" or with await instead.")]], pool);
  assert.deepEqual(new Set(call?.others.map((o) => o.text)), new Set([".then()", "fetch()", "JSON.parse()"]));
  assert.deepEqual(gapsOf([[plain("The check "), code("[] == 0"), plain(" is true because both become zero.")]], [...pool, c("1 == 1"), c("2 == 2")]), [], "an expression");
  assert.deepEqual(gapsOf([[plain("A block is written between "), code("{}"), plain(" and holds its own scope.")]], [...pool, c("[]"), c("()")]), [], "a symbol");
});

test("a word in bold for emphasis is never a gap, nor one of the choices", () => {
  assert.equal(gapOf([[plain("Arrow functions do "), bold("not"), plain(" have their own this binding at all.")]], POOL, always(0)), null);
  assert.equal(gapOf([[plain("You should "), bold("Always"), plain(" declare variables before you use them anywhere.")]], POOL, always(0)), null);
  assert.deepEqual(termsOf([[bold("never"), plain(" do it, "), bold("only"), plain(" with "), bold("closures"), plain(".")]]), [term("closures")]);
});

test("a phrase in bold for emphasis is never a gap either: do not, not at all, must not", () => {
  assert.equal(gapOf([[plain("Arrow functions "), bold("do not"), plain(" have their own this binding at all.")]], POOL, always(0)), null);
  assert.deepEqual(termsOf([[bold("not at all"), plain(" and "), bold("must not"), plain(", but "), bold("only one"), plain(" default export.")]]), [term("only one")]);
});

test("a gap needs three other terms, and a term written twice in its sentence can't be one", () => {
  assert.equal(gapOf([PHASE], [term("capturing"), term("bubbling"), term("hoisting")], always(0)), null);
  assert.equal(gapOf([[plain("In the "), bold("capturing"), plain(" phase, capturing listeners run before any other listener does.")]], POOL, always(0)), null);
});

test("a gap never blanks a term the card already shows: in the point's prompt or the flashcard's question", () => {
  const closure = [plain("A "), bold("closure"), plain(" is a function kept together with the scope it was made in.")];
  assert.deepEqual(gapsOf([closure], POOL, ["closure", "What does a function keep?"]), [], "the prompt says it");
  assert.deepEqual(gapsOf([closure], POOL, ["The short answer", "What is a closure in JavaScript?"]), [], "the question says it");
  assert.equal(gapsOf([closure], POOL, ["The short answer", "What does a function keep?"]).length, 1, "nothing on the card says it");
  const view = [plain("A typed array is read and written through a "), bold("view"), plain(" of its buffer.")];
  assert.deepEqual(gapsOf([view], POOL, ["Views", "What are typed arrays?"]), [], "a plural in the prompt says it too");
  const outer = [plain("It also keeps a reference to its "), bold("outer lexical environment"), plain(", where the function was written.")];
  assert.deepEqual(gapsOf([outer], POOL, ["Lexical Environment", "How are names found?"]), [], "a term holding the prompt is mostly given away");
});

test("a gap's choices are never the answer's own plural or tense: picking one isn't wrong", () => {
  const spread = [plain("The spread syntax "), bold("expands"), plain(" an iterable into its separate elements.")];
  const [chance] = gapsOf([spread], [...POOL, term("expand"), term("Expanded"), term("gathers")]);
  assert.ok(chance);
  assert.deepEqual(chance.others.map((o) => o.text).filter((t) => /^expand/i.test(t)), []);
  assert.ok(chance.others.some((o) => o.text === "gathers"));
});

test("a review never gaps a term the heading over the point shows", () => {
  const card = { id: "c1", question: "<p>How does an event travel?</p>", points: [{ ...gapPoint("p1"), label: "First", section: "The capturing phase" }], seen: new Set(["p1"]) };
  assert.deepEqual(reviewFormats([card], POOL, 1, always(0)).c1!.gaps, {});
});

test("a review never gaps a term its flashcard's question or the point's prompt shows", () => {
  const card = (question: string) => ({ id: "c1", question, points: [{ ...gapPoint("p1"), label: "Phases" }], seen: new Set(["p1"]) });
  assert.deepEqual(reviewFormats([card("<p>What is the <strong>capturing</strong> phase?</p>")], POOL, 1, always(0)).c1!.gaps, {});
  assert.deepEqual(Object.keys(reviewFormats([card("<p>How does an event travel?</p>")], POOL, 1, always(0)).c1!.gaps), ["p1"]);
});

const pt = (key: string, label: string, text: string) => ({ key, label, text });

test("match the pairs shows a point's first sentence only: a list's next items don't run on into it", () => {
  const listed = { key: "a", label: "Bubbling", cue: true, sentences: [[plain("The event climbs back up the page")], [plain("listeners run on the way up")]] };
  assert.deepEqual(matchable([matchPointOf(listed)]), [{ key: "a", label: "Bubbling", text: "The event climbs back up the page" }]);
});

test("match the pairs leaves out a first sentence that's only a fragment, or mostly masked", () => {
  assert.deepEqual(
    matchable([
      pt("a", "New Binding", "(highest)"),
      pt("b", "Scope: Block-scoped", ", identical to let."),
      pt("c", "Global Object Property", "When var is used in the global scope, it creates a property on the global object."),
      pt("d", "Hoisting", "Declarations move to the top of their scope."),
    ]).map((p) => p.key),
    ["d"],
  );
});

test("match the pairs: each prompt to its first sentence, with the prompt's own words masked", () => {
  const match = matchOf([pt("a", "Closure:", "A closure keeps the scope it was made in. More here."), pt("b", "Hoisting", "Declarations move to the top."), pt("c", "TDZ", "The time before a let is declared.")], always(0));
  assert.ok(match);
  assert.deepEqual(match.keys, ["a", "b", "c"]);
  assert.deepEqual(match.labels, [{ key: "a", label: "Closure:" }, { key: "b", label: "Hoisting" }, { key: "c", label: "TDZ" }]);
  assert.deepEqual(new Set(match.texts.map((t) => t.text)), new Set(["A … keeps the scope it was made in.", "Declarations move to the top.", "The time before a let is declared."]));
});

test("match the pairs masks each word of a longer prompt too, so a word in common doesn't give the pair away", () => {
  const match = matchOf(
    [pt("a", "Bubbling phase", "The event climbs back up, running bubbling listeners."), pt("b", "Target phase", "It reaches its target, the element clicked."), pt("c", "Stopping it", "Calling stopPropagation() ends it for good.")],
    always(0),
  );
  assert.ok(match);
  assert.deepEqual(new Set(match.texts.map((t) => t.text)), new Set(["The event climbs back up, running … listeners.", "It reaches its …, the element clicked.", "Calling stopPropagation() ends it for good."]));
});

test("match the pairs needs three prompts, and takes four at most", () => {
  assert.equal(matchOf([pt("a", "A1", "One."), pt("b", "B1", "Two.")], always(0)), null);
  const six = ["a", "b", "c", "d", "e", "f"].map((k) => pt(k, `Label ${k}`, `What ${k} says, in short.`));
  assert.equal(matchOf(six, always(0))?.keys.length, 4);
});

// A flashcard's points for reviewFormats: a key, a prompt (cue: a real one), and its sentences.
const point = (key: string, sentences: Segment[][], cue = false) => ({ key, label: `Prompt ${key}`, cue, sentences });
const gapPoint = (key: string) => point(key, [PHASE]);

test("a point you've never marked is asked the usual way", () => {
  assert.deepEqual(reviewFormats([{ id: "c1", question: "", points: [gapPoint("p1")], seen: new Set() }], POOL, 1, always(0)), { c1: { gaps: {}, match: null } });
});

test("no chance, no format in the review either", () => {
  assert.deepEqual(reviewFormats([{ id: "c1", question: "", points: [gapPoint("p1")], seen: new Set(["p1"]) }], POOL, 0, always(0)), { c1: { gaps: {}, match: null } });
});

test("never two gaps in a row: the point after one is asked the usual way", () => {
  const card = { id: "c1", question: "", points: ["p1", "p2", "p3", "p4"].map(gapPoint), seen: new Set(["p1", "p2", "p3", "p4"]) };
  assert.deepEqual(Object.keys(reviewFormats([card], POOL, 1, always(0)).c1!.gaps), ["p1", "p3"]);
});

test("at most one match a flashcard, covering the points it matches", () => {
  const keys = ["p1", "p2", "p3", "p4", "p5", "p6", "p7", "p8"];
  const card = { id: "c1", question: "", points: keys.map((k) => point(k, [[plain(`What ${k} says, in a sentence.`)]], true)), seen: new Set(keys) };
  const formats = reviewFormats([card], POOL, 1, always(0)).c1!;
  assert.deepEqual(formats.match?.keys, ["p1", "p2", "p3", "p4"]);
  assert.deepEqual(formats.gaps, {});
});
