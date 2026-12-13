import { test } from "node:test";
import assert from "node:assert/strict";
import { groupsTopics, largestFirst, setTitle, studiedTopics, studiesTopic, topicsAfterClass, topicsOf } from "@retainlearn/core";

const programming = [{ topic: "JavaScript" }, { topic: "Python" }, { topic: " javascript " }, { topic: "Python" }, { topic: "SQL" }];

test("a subject's topics: in the order they first appear, named by their first set, case and spacing ignored", () => {
  assert.deepEqual(topicsOf(programming), [
    { name: "JavaScript", sets: 2 },
    { name: "Python", sets: 2 },
    { name: "SQL", sets: 1 },
  ]);
  assert.deepEqual(topicsOf([]), []);
});

test("where only some topics show, the biggest come first, equals in the order they first appear", () => {
  const sets = [{ topic: "SQL" }, { topic: "Rust" }, { topic: "Python" }, { topic: "Rust" }, { topic: "Python" }, { topic: "Go" }];
  assert.deepEqual(
    largestFirst(topicsOf(sets)).map((t) => t.name),
    ["Rust", "Python", "SQL", "Go"],
  );
});

test("sets are grouped by topic only for a few topics: two to six", () => {
  assert.deepEqual(
    [0, 1, 2, 6, 7, 40].map((count) => groupsTopics(count)),
    [false, false, true, true, false, false],
  );
});

test("you study every topic while none are chosen, else only the chosen ones, in any case", () => {
  assert.equal(studiesTopic(null, "Python"), true);
  assert.equal(studiesTopic(undefined, "Python"), true);
  assert.equal(studiesTopic(["python "], "Python"), true);
  assert.equal(studiesTopic(["Python"], "JavaScript"), false);
});

test("a set is named with its topic only in a subject with two or more", () => {
  const set = { topic: "Python", subtopic: "Fundamentals" };
  assert.equal(setTitle(set, 1), "Fundamentals");
  assert.equal(setTitle(set, 2), "Python · Fundamentals");
});

test("the topics kept: the subject's own, once each and as it names them; every one of them keeps all", () => {
  const all = topicsOf(programming);
  assert.deepEqual(studiedTopics(["python", "PYTHON", "Rust"], all), ["Python"]);
  assert.equal(studiedTopics(["sql", "Python", "javascript"], all), null);
  assert.deepEqual(studiedTopics(["Rust"], all), []);
});

test("a class in a topic you don't study adds it; all stays all; a class puts a subject up with its topic", () => {
  assert.deepEqual(topicsAfterClass(["Python"], true, "javascript", 3), ["Python", "javascript"]);
  assert.deepEqual(topicsAfterClass(["Python"], true, "python", 3), ["Python"]);
  assert.equal(topicsAfterClass(null, true, "Python", 3), null);
  assert.deepEqual(topicsAfterClass(null, false, " Python ", 3), ["Python"]);
  assert.equal(topicsAfterClass(null, false, "JavaScript", 1), null);
});
