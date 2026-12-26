import { test } from "node:test";
import assert from "node:assert/strict";
import { MIN_SET_ITEMS, pathHead, setHead, subjectHead, tabTitle, worthFinding } from "@retainlearn/core";

test("a set with fewer than five flashcards and quiz questions together is too thin to be found", () => {
  assert.equal(MIN_SET_ITEMS, 5);
  assert.equal(worthFinding({ flashcards: 0, questions: 0 }), false);
  assert.equal(worthFinding({ flashcards: 3, questions: 1 }), false);
  assert.equal(worthFinding({ flashcards: 3, questions: 2 }), true);
  assert.equal(worthFinding({ flashcards: 0, questions: 5 }), true);
});

test("a study set's page is called by its topic and subtopic, and an unlisted or thin one stays out of search", () => {
  const set = { topic: "JavaScript", subtopic: "Promises", category: "Programming", description: "", listed: true, flashcards: 3, questions: 2 };
  assert.deepEqual(setHead(set), { title: "JavaScript: Promises", description: "Study JavaScript: Promises, in Programming, with flashcards and quizzes.", noindex: false });
  assert.equal(setHead({ ...set, description: "All about promises." }).description, "All about promises.");
  assert.equal(setHead({ ...set, listed: false }).noindex, true);
  assert.equal(setHead({ ...set, flashcards: 0, questions: 0 }).noindex, true);
});

test("a subject's page counts its sets, flashcards and questions, and one with no set worth finding stays out of search", () => {
  const subject = { name: "Programming", sets: 5, flashcards: 1001, questions: 1, findable: 1 };
  assert.deepEqual(subjectHead(subject), {
    title: "Programming",
    description: "Study Programming on RetainLearn: 5 study sets, 1,001 flashcards, 1 question, reviewed and quizzed until they stick.",
    noindex: false,
  });
  assert.equal(subjectHead({ ...subject, findable: 0 }).noindex, true);
});

test("a path's page says how many steps it has, and a private or unlisted one stays out of search", () => {
  const path = { title: "Web basics", category: "Programming", description: "", steps: 1, visible: true, listed: true };
  assert.deepEqual(pathHead(path), { title: "Web basics", description: "A skill path in Programming on RetainLearn: 1 step, in order.", noindex: false });
  assert.equal(pathHead({ ...path, description: "From HTML to fetch." }).description, "From HTML to fetch.");
  assert.equal(pathHead({ ...path, visible: false }).noindex, true);
  assert.equal(pathHead({ ...path, listed: false }).noindex, true);
});

test("a page's tab title ends with the site's name", () => {
  assert.equal(tabTitle("Programming"), "Programming - RetainLearn");
});
