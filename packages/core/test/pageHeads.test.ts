import { test } from "node:test";
import assert from "node:assert/strict";
import { pathHead, setHead, subjectHead, tabTitle } from "@retainlearn/core";

test("a study set's page is called by its topic and subtopic, and an unlisted one stays out of search", () => {
  const set = { topic: "JavaScript", subtopic: "Promises", category: "Programming", description: "", listed: true };
  assert.deepEqual(setHead(set), { title: "JavaScript: Promises", description: "Study JavaScript: Promises, in Programming, with flashcards and quizzes.", noindex: false });
  assert.equal(setHead({ ...set, description: "All about promises." }).description, "All about promises.");
  assert.equal(setHead({ ...set, listed: false }).noindex, true);
});

test("a subject's page counts its sets, flashcards and questions, and one with no sets stays out of search", () => {
  const subject = { name: "Programming", sets: 5, flashcards: 1001, questions: 1 };
  assert.deepEqual(subjectHead(subject), {
    title: "Programming",
    description: "Study Programming on RetainLearn: 5 study sets, 1,001 flashcards, 1 question, reviewed and quizzed until they stick.",
    noindex: false,
  });
  assert.equal(subjectHead({ ...subject, sets: 0 }).noindex, true);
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
