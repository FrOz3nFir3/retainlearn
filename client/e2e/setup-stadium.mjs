// For the stadium checks, once after a fresh seed: a JavaScript set with 24 questions (each linked to a flashcard, two
// wrong answers), so the topic has enough for matches, and Lee holding its first 10 as player cards at level 2 (7
// remembered yesterday, 3 long ago: fading). Prints the set's id.
// Needs: a fresh seed (no API). Writes to retainlearn_e2e only (lib.mjs's guard).
// Run from client/: node e2e/setup-stadium.mjs
import { ObjectId, withE2eDatabase } from "./lib.mjs";

await withE2eDatabase(async (db) => {
  const ada = await db.collection("users").findOne({ username: "ada_author" });
  const lee = await db.collection("users").findOne({ username: "lee_learner" });
  if (!ada || !lee) throw new Error("seed first: no ada_author or lee_learner");

  const DAY = 24 * 60 * 60 * 1000;
  const setId = new ObjectId();
  const flashcards = Array.from({ length: 24 }, () => new ObjectId());
  const questions = Array.from({ length: 24 }, () => new ObjectId());
  const topics = ["closures", "the event loop", "promises", "hoisting", "scope", "this", "prototypes", "modules"];
  await db.collection("study_sets").insertOne({
    _id: setId,
    topic: "JavaScript",
    subtopic: "Deep dive",
    category: "Programming",
    description: "Closures, the event loop and more, for the stadium checks.",
    author: ada._id,
    reviewers: [ada._id],
    flashcards: flashcards.map((_id, i) => ({ _id, question: `<p>Explain ${topics[i % topics.length]}, part ${Math.floor(i / topics.length) + 1}</p>`, answer: `<p>All about ${topics[i % topics.length]}.</p>` })),
    questions: questions.map((_id, i) => ({
      _id,
      question: i % 6 === 5 ? `<p>What will be logged?</p><pre><code>console.log(${i} + 1);\nconsole.log("done");</code></pre>` : `<p>Question ${i}: is ${topics[i % topics.length]} part of JavaScript?</p>`,
      answer: i % 6 === 5 ? `<p>${i + 1}, then done</p>` : "<p>Yes</p>",
      wrongAnswers: ["<p>No</p>", "<p>Only in browsers</p>"],
      flashcardId: flashcards[i],
    })),
    createdAt: new Date(),
    updatedAt: new Date(),
  });
  const now = Date.now();
  await db.collection("progress").insertOne({
    userId: lee._id,
    setId,
    setInfo: { category: "Programming", topic: "JavaScript", subtopic: "Deep dive", flashcards: 24, questions: 24 },
    flashcards: {},
    questions: Object.fromEntries(questions.slice(0, 10).map((q, i) => [String(q), { level: 2, refreshedAt: new Date(now - (i < 7 ? 1 : 30) * DAY), right: 1, wrong: 0, missedOn: null }])),
    quiz: { started: 0, finished: 0 },
    lastAt: new Date(now - DAY),
    createdAt: new Date(now - DAY),
    updatedAt: new Date(now - DAY),
  });
  console.log(JSON.stringify({ setId: String(setId) }));
});
