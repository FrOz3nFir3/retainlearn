// Database migrations. Each runs once, in order, and is recorded; a dry run writes nothing; one that fails
// isn't recorded and holds back the ones after it; one server at a time runs them. And the real ones: on an empty
// database they make every index the models declare, they keep the indexes Mongoose made before them, and they
// won't make a value unique while two accounts share it.
import "./setup-env.js"; // first: the app reads its settings when it's imported
import { after, before, beforeEach, mock, test } from "node:test";
import assert from "node:assert/strict";
import { readdir } from "node:fs/promises";
import { setTimeout as wait } from "node:timers/promises";
import mongoose from "mongoose";
import { initMongoDB, mongoDisconnect } from "../src/services/mongo.js";
import { assertLocalRetainlearn } from "../scripts/local-only.js";
import { migrationStatus, runAtStartup, runMigrations, shouldRunMigrations } from "../src/migrations/runner.js";
import migrations from "../src/migrations/index.js";
import * as editingMigration from "../src/migrations/0008-editing.js";
import * as editingAgainMigration from "../src/migrations/0009-editing-again.js";
import * as fieldNamesMigration from "../src/migrations/0010-field-names.js";
import * as oldFieldsMigration from "../src/migrations/0011-old-fields.js";
import Users from "../src/models/users/users.mongo.js";
import StudySet from "../src/models/studySets/studySets.mongo.ts";
import StudySetReport from "../src/models/studySetReports/studySetReports.mongo.js";

let db;
before(async () => {
  // Each test drops this database, so it must be the local test one, whatever the environment says.
  assertLocalRetainlearn(process.env.MONGO_URI, { exact: "retainlearn_test" });
  await initMongoDB();
  db = mongoose.connection.db;
});
beforeEach(() => db.dropDatabase());
after(() => mongoDisconnect());

const quiet = () => {};
const everyId = migrations.map((migration) => migration.id);
const recorded = async () => (await db.collection("migrations").find().sort({ _id: 1 }).toArray()).map((m) => m._id);
const locks = () => db.collection("migrations_lock").countDocuments();
// A made-up migration that notes each time it runs.
const step = (id, calls = []) => ({ id, description: `step ${id}`, up: async () => void calls.push(id) });

test("new migrations run in order, once each, and each is recorded", async () => {
  const calls = [];
  const first = [step("0001-a", calls), step("0002-b", calls)];
  assert.deepEqual((await runMigrations(db, { list: first, log: quiet })).ran, ["0001-a", "0002-b"]);
  const later = [...first, step("0003-c", calls)];
  assert.deepEqual((await runMigrations(db, { list: later, log: quiet })).ran, ["0003-c"]);
  assert.deepEqual((await runMigrations(db, { list: later, log: quiet })).ran, []);
  assert.deepEqual(calls, ["0001-a", "0002-b", "0003-c"]);

  const records = await db.collection("migrations").find().sort({ _id: 1 }).toArray();
  assert.deepEqual(records.map((m) => m._id), ["0001-a", "0002-b", "0003-c"]);
  assert.ok(records.every((m) => m.description && m.ranAt instanceof Date && m.ms >= 0));
  assert.equal(await locks(), 0, "the lock is let go");
});

test("a dry run says what each would do and writes nothing, not even the lock", async () => {
  const adds = {
    id: "0001-adds",
    description: "adds a document",
    up: async (db, { dryRun, log }) => {
      if (dryRun) return log("would add one document");
      await db.collection("things").insertOne({ made: true });
    },
  };
  const lines = [];
  const result = await runMigrations(db, { list: [adds], dryRun: true, log: (text) => lines.push(text) });
  assert.deepEqual(result, { ran: [], pending: ["0001-adds"], problems: 0 });
  assert.deepEqual(lines, ["0001-adds will run: adds a document", "  would add one document"]);
  assert.deepEqual(await db.listCollections().toArray(), [], "no collection was made");
});

test("a migration that fails isn't recorded, the ones after it wait, and the next run starts again from it", async () => {
  const calls = [];
  let broken = true;
  const flaky = {
    id: "0002-flaky",
    description: "fails the first time",
    up: async () => {
      calls.push("0002-flaky");
      if (broken) throw new Error("the network dropped");
    },
  };
  const list = [step("0001-a", calls), flaky, step("0003-c", calls)];

  await assert.rejects(runMigrations(db, { list, log: quiet }), /^Error: 0002-flaky stopped: the network dropped$/);
  assert.deepEqual(await recorded(), ["0001-a"]);
  assert.equal(await locks(), 0, "the lock is let go");

  broken = false;
  assert.deepEqual((await runMigrations(db, { list, log: quiet })).ran, ["0002-flaky", "0003-c"]);
  assert.deepEqual(calls, ["0001-a", "0002-flaky", "0002-flaky", "0003-c"]);
});

test("one server at a time runs them, and a lock left by a server that stopped is taken over", async () => {
  // Two servers starting together: the migration runs once.
  let runs = 0;
  const slow = {
    id: "0001-slow",
    description: "takes a moment",
    up: async () => {
      runs++;
      await wait(100);
    },
  };
  const both = await Promise.all([runMigrations(db, { list: [slow], log: quiet }), runMigrations(db, { list: [slow], log: quiet })]);
  assert.equal(runs, 1);
  assert.deepEqual(both.flatMap((result) => result.ran), ["0001-slow"]);

  // Another server holds the lock: this one leaves the migrations to it.
  await db.collection("migrations_lock").insertOne({ _id: "lock", owner: "another server", renewedAt: new Date() });
  const blocked = await runMigrations(db, { list: [step("0002-b")], log: quiet });
  assert.equal(blocked.locked, true);
  assert.deepEqual(blocked.ran, []);

  // That server stopped part-way 11 minutes ago: its lock is taken over.
  await db.collection("migrations_lock").updateOne({ _id: "lock" }, { $set: { renewedAt: new Date(Date.now() - 11 * 60 * 1000) } });
  assert.deepEqual((await runMigrations(db, { list: [step("0002-b")], log: quiet })).ran, ["0002-b"]);
  assert.equal(await locks(), 0);
});

test("at startup, a migration that fails is logged and shown in /api/health, and the server carries on", async () => {
  const broken = {
    id: "0001-broken",
    description: "fails",
    up: async () => {
      throw new Error("no");
    },
  };
  const errors = mock.method(console, "error", () => {});
  try {
    await runAtStartup(db, { list: [broken], log: quiet });
    assert.equal(errors.mock.callCount(), 1);
  } finally {
    mock.restoreAll();
  }
  assert.deepEqual(migrationStatus(), { state: "failed" });

  await runAtStartup(db, { list: [step("0001-fixed")], log: quiet });
  assert.deepEqual(migrationStatus(), { state: "done", latest: "0001-fixed" });
});

test("at startup, while another server holds the lock, this one looks again and runs them once it's let go", async () => {
  // A deploy can stop a server part-way, leaving its lock: the next server mustn't give up on the migrations.
  await db.collection("migrations_lock").insertOne({ _id: "lock", owner: "another server", renewedAt: new Date() });
  await runAtStartup(db, { list: [step("0001-a")], log: quiet, retryEvery: 20, retryFor: 2000 });
  assert.deepEqual(migrationStatus(), { state: "running on another server" });

  await db.collection("migrations_lock").deleteOne({ _id: "lock" });
  for (let i = 0; i < 50 && migrationStatus().state !== "done"; i++) await wait(20);
  assert.deepEqual(migrationStatus(), { state: "done", latest: "0001-a" });
  assert.deepEqual(await recorded(), ["0001-a"]);
});

test("the deployed server runs them; a development server only when its database is on this machine", () => {
  const remote = "mongodb://user:secret@db.example.net:27017/app";
  assert.equal(shouldRunMigrations({ nodeEnv: "production", uri: remote }), true);
  assert.equal(shouldRunMigrations({ nodeEnv: "development", uri: "mongodb://localhost:27017/retainlearn" }), true);
  assert.equal(shouldRunMigrations({ nodeEnv: "development", uri: "mongodb://127.0.0.1:27017/retainlearn" }), true);
  assert.equal(shouldRunMigrations({ nodeEnv: "development", uri: remote }), false);
  assert.equal(shouldRunMigrations({ nodeEnv: "development", uri: "mongodb+srv://cluster0.example.net/app" }), false);
  assert.equal(shouldRunMigrations({ nodeEnv: "development", uri: "" }), false);
});

test("on an empty database, the migrations make every index the models declare, and no others", async () => {
  // Every model, including any added later.
  const models = new URL("../src/models/", import.meta.url);
  for (const file of await readdir(models, { recursive: true })) {
    if (/\.mongo\.(js|ts)$/.test(file)) await import(new URL(file, models)); // JavaScript today, TypeScript for the new ones
  }
  assert.ok(mongoose.modelNames().length >= 3, mongoose.modelNames().join(", "));

  await runMigrations(db, { log: quiet });
  for (const name of mongoose.modelNames()) {
    const { toCreate, toDrop } = await mongoose.model(name).diffIndexes();
    assert.deepEqual({ toCreate, toDrop }, { toCreate: [], toDrop: [] }, `${name}: the indexes declared and made differ`);
  }
});

test("running them again changes nothing, and 0001 is safe to run again by itself", async () => {
  assert.deepEqual((await runMigrations(db, { log: quiet })).ran, everyId);
  assert.deepEqual((await runMigrations(db, { log: quiet })).ran, []);

  // 0001 again straight after itself (before 0002 renames card_reports), as when a failed run is tried again.
  await db.dropDatabase();
  await runMigrations(db, { list: [migrations[0]], log: quiet });
  const made = await db.collection("users").indexes();
  const lines = [];
  await migrations[0].up(db, { dryRun: false, log: (text) => lines.push(text), fail: (text) => assert.fail(text) });
  assert.equal(lines.length, 4);
  assert.ok(lines.every((line) => line.endsWith(": already there")), lines.join("\n"));
  assert.deepEqual(await db.collection("users").indexes(), made);
});

test("0001 keeps the indexes Mongoose made, and won't make emails unique while two accounts share one", async () => {
  const users = db.collection("users");
  await users.createIndex({ username: 1 }, { unique: true, background: true }); // as Mongoose made it
  await users.insertMany([
    { username: "one", email: "shared@example.test" },
    { username: "two", email: "shared@example.test" },
    { username: "three", email: "three@example.test", googleId: "google-3" },
  ]);

  const lines = [];
  const problems = [];
  const plan = await runMigrations(db, { dryRun: true, log: (text) => lines.push(text), problem: (text) => problems.push(text) });
  assert.equal(plan.problems, 1);
  assert.deepEqual(problems, ["0001-indexes: users email (unique): 1 value(s) belong to more than one document. Make them unique first."]);
  assert.match(lines.join("\n"), /users username \(unique\): already there/);
  assert.match(lines.join("\n"), /users googleId \(unique\): will be made/);
  assert.doesNotMatch([...lines, ...problems].join("\n"), /shared@example/, "no one's email is printed");
  const names = async () => (await users.indexes()).map((index) => index.name).sort();
  assert.deepEqual(await names(), ["_id_", "username_1"], "the dry run made no index");
  assert.deepEqual((await db.listCollections().toArray()).map((c) => c.name), ["users"], "nor any collection");

  await assert.rejects(runMigrations(db, { log: quiet }), /0001-indexes stopped: users email/);
  assert.deepEqual(await recorded(), []);

  // Once the email is sorted out, it runs. The two accounts without a Google id don't clash.
  await users.updateOne({ username: "two" }, { $set: { email: "two@example.test" } });
  assert.deepEqual((await runMigrations(db, { log: quiet })).ran, everyId);
  await assert.rejects(users.insertOne({ username: "four", email: "three@example.test" }), { code: 11000 });
  await assert.rejects(users.insertOne({ username: "five", email: "five@example.test", googleId: "google-3" }), { code: 11000 });
});

test("0001 leaves an index on the same fields with other options alone: that's sorted out by hand", async () => {
  await db.collection("users").createIndex({ email: 1 }); // not unique
  const problems = [];
  await runMigrations(db, { dryRun: true, log: quiet, problem: (text) => problems.push(text) });
  assert.deepEqual(problems, [
    '0001-indexes: users email (unique): the index "email_1" is on the same fields with other options (not unique). Drop it by hand first.',
  ]);
  await assert.rejects(runMigrations(db, { log: quiet }), /email_1/);
  const email = (await db.collection("users").indexes()).find((index) => index.name === "email_1");
  assert.ok(email && !email.unique, "left as it was");
});

test("0001 replaces an older googleId index with other options, as production has, once no two accounts share one", async () => {
  const users = db.collection("users");
  await users.createIndex({ googleId: 1 }, { unique: true, sparse: true }); // an older form
  await users.insertMany([
    { username: "one", email: "one@example.test", googleId: "google-1" },
    { username: "two", email: "two@example.test", googleId: "google-2" },
    { username: "three", email: "three@example.test" },
    { username: "four", email: "four@example.test" },
  ]);
  const googleIndex = async () => (await users.indexes()).find((index) => index.name === "googleId_1");

  const lines = [];
  const plan = await runMigrations(db, { dryRun: true, log: (text) => lines.push(text), problem: assert.fail });
  assert.equal(plan.problems, 0);
  assert.ok(
    lines.includes(
      '  users googleId (unique): will replace "googleId_1" (unique, sparse) with one that\'s unique, only where {"googleId":{"$exists":true}}; no value is shared',
    ),
    lines.join("\n"),
  );
  assert.equal((await googleIndex()).sparse, true, "the dry run left it as it was");

  assert.deepEqual((await runMigrations(db, { log: quiet })).ran, everyId);
  const replaced = await googleIndex();
  assert.equal(replaced.sparse, undefined);
  assert.deepEqual(replaced.partialFilterExpression, { googleId: { $exists: true } });
  assert.deepEqual(await Users.diffIndexes(), { toDrop: [], toCreate: [] }, "now as the model declares");
  await assert.rejects(users.insertOne({ username: "five", email: "five@example.test", googleId: "google-1" }), { code: 11000 });
});

test("0001 keeps the old googleId index while two accounts share a Google id", async () => {
  const users = db.collection("users");
  await users.createIndex({ googleId: 1 }); // not unique
  await users.insertMany([
    { username: "one", email: "one@example.test", googleId: "google-1" },
    { username: "two", email: "two@example.test", googleId: "google-1" },
  ]);
  const problems = [];
  await runMigrations(db, { dryRun: true, log: quiet, problem: (text) => problems.push(text) });
  assert.deepEqual(problems, ["0001-indexes: users googleId (unique): 1 value(s) belong to more than one document. Make them unique first."]);

  await assert.rejects(runMigrations(db, { log: quiet }), /users googleId/);
  const kept = (await users.indexes()).find((index) => index.name === "googleId_1");
  assert.ok(kept && !kept.unique && !kept.partialFilterExpression, "not dropped");
  assert.deepEqual(await recorded(), []);
});

test("0002 renames cards and card_reports with their documents and indexes, and gives reports the new field names", async () => {
  const [setA, setB, lee, ada] = [1, 2, 3, 4].map(() => new mongoose.Types.ObjectId());
  await db.collection("cards").insertMany([{ _id: setA, "main-topic": "A" }, { _id: setB, "main-topic": "B" }]);
  // card_reports as Phase 0 left it: the old field names, and its unique index on them.
  const oldReports = db.collection("card_reports");
  await oldReports.createIndex({ card: 1, reporter: 1 }, { unique: true, background: true });
  await oldReports.insertMany([
    { card: setA, reporter: lee, reason: "spam", note: "", createdAt: new Date("2026-11-01") },
    { card: setA, reporter: ada, reason: "wrong", note: "typo", createdAt: new Date("2026-11-02") },
  ]);

  const lines = [];
  await runMigrations(db, { dryRun: true, log: (text) => lines.push(text), problem: assert.fail });
  for (const line of [
    "  cards → study_sets: will be renamed, with its 2 document(s) and its indexes",
    "  card_reports → study_set_reports: will be renamed, with its 2 document(s) and its indexes",
    '  study_set_reports: its index "card_1_reporter_1" on card + reporter will be dropped for one on setId + by',
    "  study_set_reports: 2 report(s) will get the new field names (setId, by, at)",
  ]) {
    assert.ok(lines.includes(line), `${line}\nnot in:\n${lines.join("\n")}`);
  }
  const names = async () => (await db.listCollections({}, { nameOnly: true }).toArray()).map((c) => c.name).sort();
  assert.deepEqual(await names(), ["card_reports", "cards"], "the dry run renamed nothing");

  assert.deepEqual((await runMigrations(db, { log: quiet })).ran, everyId);
  assert.ok(!(await names()).some((name) => name === "cards" || name === "card_reports"));
  assert.equal(await StudySet.countDocuments(), 2, "the study set model reads study_sets");
  const reports = await db.collection("study_set_reports").find({}, { projection: { _id: 0 } }).sort({ at: 1 }).toArray();
  assert.deepEqual(reports, [
    { setId: setA, by: lee, reason: "spam", note: "", at: new Date("2026-11-01") },
    { setId: setA, by: ada, reason: "wrong", note: "typo", at: new Date("2026-11-02") },
  ]);
  assert.deepEqual(await StudySetReport.diffIndexes(), { toDrop: [], toCreate: [] }, "only the index on setId + by");
  await assert.rejects(StudySetReport.create({ setId: setA, by: lee, reason: "other" }), { code: 11000 });
});

test("0002 won't merge cards into a study_sets that's already there: that's sorted out by hand", async () => {
  await db.collection("cards").insertOne({ "main-topic": "old" });
  await db.collection("study_sets").insertOne({ "main-topic": "new" });
  const problems = [];
  await runMigrations(db, { dryRun: true, log: quiet, problem: (text) => problems.push(text) });
  assert.deepEqual(problems, ["0002-study-set-names: cards → study_sets: both are here. Sort it out by hand first."]);
  await assert.rejects(runMigrations(db, { log: quiet }), /0002-study-set-names stopped: cards → study_sets/);
  assert.deepEqual(await recorded(), ["0001-indexes"], "0001 ran; 0002 waits");
  assert.equal(await db.collection("cards").countDocuments(), 1);
  assert.equal(await db.collection("study_sets").countDocuments(), 1);
});

test("0003 makes answers a time series and expires suggestions by themselves, and is safe to run again", async () => {
  // Up to 0003, then 0003 again straight after itself (0008 later replaces one of its indexes).
  await runMigrations(db, { list: migrations.slice(0, 3), log: quiet });
  const [answers] = await db.listCollections({ name: "answers" }).toArray();
  assert.equal(answers.type, "timeseries");
  assert.deepEqual(
    { timeField: answers.options.timeseries.timeField, metaField: answers.options.timeseries.metaField },
    { timeField: "at", metaField: "meta" },
  );
  const expiry = (await db.collection("study_set_suggestions").indexes()).find((index) => index.expireAfterSeconds !== undefined);
  assert.deepEqual({ key: expiry.key, seconds: expiry.expireAfterSeconds }, { key: { expiresAt: 1 }, seconds: 0 });

  const lines = [];
  await migrations[2].up(db, { dryRun: false, log: (text) => lines.push(text), fail: (text) => assert.fail(text) });
  assert.equal(lines.length, 6);
  assert.ok(lines.every((line) => line.endsWith(": already there")), lines.join("\n"));
});

test("0003 won't take over an ordinary collection called answers: that's sorted out by hand", async () => {
  await db.createCollection("answers");
  const problems = [];
  await runMigrations(db, { dryRun: true, log: quiet, problem: (text) => problems.push(text) });
  assert.deepEqual(problems, [
    '0003-new-collections: answers (time series on at, by meta): "answers" is already there as an ordinary collection. Sort it out by hand first.',
  ]);
  await assert.rejects(runMigrations(db, { log: quiet }), /0003-new-collections stopped: answers/);
  assert.deepEqual(await recorded(), ["0001-indexes", "0002-study-set-names"], "0001 and 0002 ran; 0003 waits");
});

// A study set with three flashcards and three questions, and an account with today's study history for it, plus an
// entry for a set deleted since, and a flashcard and a question deleted since. Stored as the old app stores them.
async function studied() {
  const newId = () => new mongoose.Types.ObjectId();
  const t = { lee: newId(), ada: newId(), set: newId(), goneSet: newId(), f: [newId(), newId(), newId()], q: [newId(), newId(), newId()] };
  await db.collection("study_sets").insertOne({
    _id: t.set,
    category: "Programming",
    "main-topic": "JavaScript",
    "sub-topic": "Basics",
    review: t.f.map((_id) => ({ _id, question: "<p>Q</p>", answer: "<p>A</p>" })),
    quizzes: t.q.map((_id) => ({ _id, quizQuestion: "<p>Q</p>", quizAnswer: "<p>A</p>", options: [] })),
    updatedAt: new Date("2026-11-01T00:00:00Z"),
  });
  await db.collection("users").insertMany([
    {
      _id: t.lee,
      username: "lee_learner",
      email: "lee@example.test",
      studying: [
        {
          cardId: t.set,
          review: {
            lastReviewedCardNo: 2,
            weakCards: [
              { flashcardId: t.f[1], addedAt: new Date("2026-11-09T23:30:00Z") },
              { flashcardId: t.f[2], addedAt: new Date("2026-11-10T08:00:00Z") },
              { flashcardId: newId(), addedAt: new Date("2026-11-10T08:00:00Z") }, // deleted from the set since
            ],
            updatedAt: new Date("2026-11-10T09:00:00Z"),
          },
          quiz: {
            timesStarted: 3,
            timesFinished: 2,
            attempts: [
              { quizId: t.q[0], timesCorrect: 2, timesIncorrect: 1, struggling: false },
              { quizId: t.q[1], timesCorrect: 1, timesIncorrect: 2, struggling: true },
              { quizId: t.q[2], timesCorrect: 0, timesIncorrect: 1, struggling: false },
              { quizId: newId(), timesCorrect: 1, timesIncorrect: 0, struggling: false }, // deleted from the set since
            ],
            updatedAt: new Date("2026-11-12T20:00:00Z"),
          },
        },
        { cardId: t.goneSet, review: { lastReviewedCardNo: 5, updatedAt: new Date("2026-10-01") }, quiz: {} },
      ],
    },
    { _id: t.ada, username: "ada_author", email: "ada@example.test", studying: [] },
  ]);
  return t;
}

test("0004 copies each account's study history into progress, for the sets that still exist, and leaves the old data as it is", async () => {
  const t = await studied();
  const lines = [];
  await runMigrations(db, { dryRun: true, log: (text) => lines.push(text), problem: assert.fail });
  for (const line of [
    "  progress: 1 document(s) will be made, from 1 account(s) with a study history",
    "  progress: 1 entr(y/ies) for study set(s) deleted since, left out",
    "  progress: 2 flashcard(s) or question(s) deleted from their sets since, left out",
  ]) {
    assert.ok(lines.includes(line), `${line}\nnot in:\n${lines.join("\n")}`);
  }
  assert.equal(await db.collection("progress").countDocuments(), 0, "the dry run made nothing");

  assert.deepEqual((await runMigrations(db, { list: migrations.slice(0, 4), log: quiet })).ran, everyId.slice(0, 4)); // up to 0004 (0011 removes the old data later)
  const docs = await db.collection("progress").find({}, { projection: { _id: 0 } }).toArray();
  assert.equal(docs.length, 1);
  const { copiedAt, createdAt, updatedAt, ...copied } = docs[0];
  assert.ok(copiedAt instanceof Date);
  assert.deepEqual([createdAt, updatedAt], [copiedAt, copiedAt]);
  const [f1, f2, f3] = t.f.map(String);
  const [q1, q2, q3] = t.q.map(String);
  assert.deepEqual(copied, {
    userId: t.lee,
    setId: t.set,
    setInfo: { category: "Programming", topic: "JavaScript", subtopic: "Basics", flashcards: 3, questions: 3, version: Date.parse("2026-11-01T00:00:00Z") },
    // The first 2 flashcards were reviewed (lastReviewedCardNo). The 2nd and 3rd were marked weak: missed on the
    // (UTC) day they were marked.
    flashcards: {
      [f1]: { seenAt: new Date("2026-11-10T09:00:00Z"), missedOn: null },
      [f2]: { seenAt: new Date("2026-11-10T09:00:00Z"), missedOn: "2026-11-09" },
      [f3]: { seenAt: new Date("2026-11-10T08:00:00Z"), missedOn: "2026-11-10" },
    },
    questions: {
      [q1]: { level: 1, refreshedAt: new Date("2026-11-12T20:00:00Z"), right: 2, wrong: 1, missedOn: null }, // a player card
      [q2]: { level: 0, right: 1, wrong: 2, missedOn: "2026-11-12" }, // marked struggling
      [q3]: { level: 0, right: 0, wrong: 1, missedOn: null }, // never got right
    },
    quiz: { started: 3, finished: 2 },
    lastAt: new Date("2026-11-12T20:00:00Z"),
  });

  const lee = await db.collection("users").findOne({ _id: t.lee });
  assert.equal(lee.studying.length, 2, "the old study history stays");
  assert.equal(lee.studying[0].quiz.attempts.length, 4);
});

test("0004 makes only missing documents: it never overwrites progress that's there, and running it again changes nothing", async () => {
  const t = await studied();
  await runMigrations(db, { list: migrations.slice(0, 4), log: quiet }); // up to 0004 (0011 removes the old data later)
  // The new app saves to the copied document.
  await db.collection("progress").updateOne({ userId: t.lee, setId: t.set }, { $set: { [`questions.${t.q[2]}.right`]: 1, updatedAt: new Date() } });
  const saved = await db.collection("progress").findOne({ userId: t.lee, setId: t.set });

  const lines = [];
  await migrations[3].up(db, { dryRun: false, log: (text) => lines.push(text), fail: (text) => assert.fail(text) });
  assert.deepEqual(await db.collection("progress").findOne({ userId: t.lee, setId: t.set }), saved);
  assert.equal(await db.collection("progress").countDocuments(), 1);
  assert.ok(lines.includes("progress: 0 document(s) made, from 1 account(s) with a study history"), lines.join("\n"));
  assert.ok(lines.includes("progress: 1 already there, kept as they are"), lines.join("\n"));
});

test("0004 says so when there's no study history to copy", async () => {
  const lines = [];
  await runMigrations(db, { log: (text) => lines.push(text) });
  assert.ok(lines.includes("  progress: no study history to copy"), lines.join("\n"));
});

// After the first copy, Lee carries on in the old app: reviews the set's third flashcard, and starts another set.
async function studiedSince(t) {
  const t2 = { set: new mongoose.Types.ObjectId(), f: new mongoose.Types.ObjectId() };
  await db.collection("study_sets").insertOne({
    _id: t2.set,
    category: "Biology",
    "main-topic": "Cells",
    "sub-topic": "Organelles",
    review: [{ _id: t2.f, question: "<p>Q</p>", answer: "<p>A</p>" }],
    quizzes: [],
    updatedAt: new Date("2026-11-01T00:00:00Z"),
  });
  const users = db.collection("users");
  await users.updateOne({ _id: t.lee }, { $set: { "studying.0.review.lastReviewedCardNo": 3, "studying.0.review.updatedAt": new Date("2026-11-20T10:00:00Z") } });
  await users.updateOne({ _id: t.lee }, { $push: { studying: { cardId: t2.set, review: { lastReviewedCardNo: 1, updatedAt: new Date("2026-11-21T10:00:00Z") }, quiz: {} } } });
  return t2;
}
const firstCopy = migrations.slice(0, 4); // up to 0004

test("0005 brings over what's been studied in the old app since the first copy: sets started since, and copies refreshed", async () => {
  const t = await studied();
  await runMigrations(db, { list: firstCopy, log: quiet });
  const first = await db.collection("progress").findOne({ userId: t.lee, setId: t.set });
  const t2 = await studiedSince(t);

  const lines = [];
  await runMigrations(db, { dryRun: true, log: (text) => lines.push(text), problem: assert.fail });
  const plan = "  progress: 1 document(s) will be made and 1 copied again (studied in the old app since), from 1 account(s) with a study history";
  assert.ok(lines.includes(plan), lines.join("\n"));
  assert.deepEqual(await db.collection("progress").findOne({ userId: t.lee, setId: t.set }), first, "the dry run wrote nothing");

  // 0005 runs next, as it did on production: before 0010, which renames the sets' fields it reads.
  const { ran } = await runMigrations(db, { list: migrations.slice(0, 5), log: quiet });
  assert.equal(ran[0], "0005-copy-progress-again", ran.join(", "));
  const again = await db.collection("progress").findOne({ userId: t.lee, setId: t.set });
  const [f1, f2, f3] = t.f.map(String);
  const reviewed = new Date("2026-11-20T10:00:00Z");
  assert.deepEqual(again.flashcards, {
    [f1]: { seenAt: reviewed, missedOn: null },
    [f2]: { seenAt: reviewed, missedOn: "2026-11-09" },
    [f3]: { seenAt: reviewed, missedOn: "2026-11-10" },
  });
  assert.deepEqual(again.questions, first.questions, "the quiz didn't change");
  assert.deepEqual(again.lastAt, reviewed);
  assert.ok(again.copiedAt > first.copiedAt);
  assert.deepEqual([again.createdAt, again.updatedAt], [first.createdAt, again.copiedAt]);
  const made = await db.collection("progress").findOne({ userId: t.lee, setId: t2.set });
  assert.deepEqual(made.flashcards, { [String(t2.f)]: { seenAt: new Date("2026-11-21T10:00:00Z"), missedOn: null } });
  assert.equal(made.setInfo.category, "Biology");
  assert.equal((await db.collection("users").findOne({ _id: t.lee })).studying.length, 3, "the old study history stays");

  // Running it again changes nothing.
  const before = await db.collection("progress").find().sort({ _id: 1 }).toArray();
  const rerun = [];
  await migrations[4].up(db, { dryRun: false, log: (text) => rerun.push(text), fail: (text) => assert.fail(text) });
  assert.deepEqual(await db.collection("progress").find().sort({ _id: 1 }).toArray(), before);
  assert.ok(rerun.includes("progress: 2 unchanged since they were copied"), rerun.join("\n"));
});

test("0005 keeps what the new app has written, and says how many players are made already", async () => {
  const t = await studied();
  await runMigrations(db, { list: firstCopy, log: quiet });
  // The new app saves to the copied document, and makes a player.
  await db.collection("progress").updateOne({ userId: t.lee, setId: t.set }, { $set: { [`questions.${t.q[2]}.right`]: 1, updatedAt: new Date() } });
  await db.collection("players").insertOne({ _id: t.lee, subjects: [] });
  const saved = await db.collection("progress").findOne({ userId: t.lee, setId: t.set });
  await studiedSince(t);

  const lines = [];
  await runMigrations(db, { log: (text) => lines.push(text) });
  assert.deepEqual(await db.collection("progress").findOne({ userId: t.lee, setId: t.set }), saved, "the new app's progress wins");
  for (const line of [
    "  players: 1 made already; their subjects' summaries refresh with each one's next class",
    "  progress: 1 document(s) made and 0 copied again, from 1 account(s) with a study history",
    "  progress: 1 written by the new app since, kept as they are",
  ]) {
    assert.ok(lines.includes(line), `${line}\nnot in:\n${lines.join("\n")}`);
  }
});

test("0008 gives each set its content version and copies its history and suggestions out, as they were; again, it changes nothing", async () => {
  const sets = db.collection("study_sets");
  const [set, lee, logId, itemId] = [new mongoose.Types.ObjectId(), new mongoose.Types.ObjectId(), new mongoose.Types.ObjectId(), new mongoose.Types.ObjectId()];
  const updatedAt = new Date("2026-11-20T10:00:00Z");
  const log = { _id: logId, eventType: "updated", timestamp: new Date("2026-11-19T09:00:00Z"), user: lee, summary: "Edited flashcard 2", changes: [{ field: "answer", cardId: "x", oldValue: "a", newValue: "b" }] };
  const item = { _id: itemId, changeType: "edit", field: "answer", oldValue: "a", newValue: "c", targetId: "x", submittedBy: lee, submittedAt: new Date("2026-11-25T08:00:00Z"), expiresAt: new Date("2026-12-10T08:00:00Z") };
  await sets.insertOne({ _id: set, "main-topic": "JavaScript", "sub-topic": "Basics", category: "Programming", review: [], quizzes: [], logs: [log], reviewQueue: [item], updatedAt });
  await sets.insertOne({ "main-topic": "CSS", "sub-topic": "Basics", category: "Programming", review: [], quizzes: [], updatedAt });

  const lines = [];
  await runMigrations(db, { dryRun: true, log: (text) => lines.push(text), problem: assert.fail });
  for (const line of [
    "  study_sets: 2 set(s) will get their content version (contentAt) from updatedAt",
    "  study_set_history: 1 entry will be copied from the sets' logs",
    "  study_set_suggestions: 1 suggestion(s) will be copied from the sets' review queues, as legacy ones",
  ]) {
    assert.ok(lines.includes(line), `${line}\nnot in:\n${lines.join("\n")}`);
  }
  assert.equal(await db.collection("study_set_history").countDocuments(), 0, "the dry run copied nothing");

  await runMigrations(db, { list: migrations.slice(0, 8), log: quiet }); // up to 0008 (0011 removes the old data later)
  assert.deepEqual((await sets.find({}, { projection: { contentAt: 1, updatedAt: 1 } }).toArray()).map((s) => [s.contentAt, s.updatedAt]), [
    [updatedAt, updatedAt],
    [updatedAt, updatedAt],
  ]);
  assert.deepEqual(await db.collection("study_set_history").findOne({ _id: logId }), { _id: logId, setId: set, at: log.timestamp, by: lee, kind: "updated", summary: "Edited flashcard 2", changes: log.changes, v: 1 });
  const legacy = await db.collection("study_set_suggestions").findOne({ _id: itemId });
  assert.deepEqual(
    { by: legacy.by, status: legacy.status, sentAt: legacy.sentAt, expiresAt: legacy.expiresAt, changes: legacy.changes, newValue: legacy.legacy.newValue },
    { by: lee, status: "legacy", sentAt: item.submittedAt, expiresAt: item.expiresAt, changes: [], newValue: "c" },
  );
  assert.equal((await sets.findOne({ _id: set })).logs.length, 1, "the old data stays");

  // The suggestions' indexes: the reads they serve, and one open suggestion per person per set, kept by the database.
  const suggestions = db.collection("study_set_suggestions");
  const indexes = await suggestions.indexes();
  const indexOn = (key) => indexes.find((index) => JSON.stringify(index.key) === JSON.stringify(key));
  assert.ok(indexOn({ setId: 1, status: 1, sentAt: -1 }), "a set's open ones, the latest sent first");
  assert.ok(indexOn({ by: 1, sentAt: -1 }), "someone's lately, for the daily cap");
  assert.equal(indexOn({ setId: 1, at: -1 }), undefined, "0003's setId + at went");
  const mine = { setId: set, by: lee, at: new Date(), sentAt: new Date(), changes: [] };
  await suggestions.insertOne({ ...mine, status: "open" });
  await assert.rejects(suggestions.insertOne({ ...mine, status: "open" }), { code: 11000 }, "a second open one is refused");
  await suggestions.insertOne({ ...mine, status: "declined" }); // decided ones don't count

  // The second copy (with the new editor): only what the old one wrote since.
  await sets.updateOne({ _id: set }, { $push: { logs: { ...log, _id: new mongoose.Types.ObjectId(), summary: "Since" } } });
  const again = [];
  await editingMigration.up(db, { dryRun: false, log: (text) => again.push(text), fail: assert.fail });
  assert.ok(again.includes("study_set_history: 1 entry was copied from the sets' logs"), again.join("\n"));
  assert.equal(await db.collection("study_set_history").countDocuments(), 2);
  const quiet2 = [];
  await editingMigration.up(db, { dryRun: false, log: (text) => quiet2.push(text), fail: assert.fail });
  assert.ok(quiet2.every((line) => line.endsWith(": already there")), quiet2.join("\n"));
});

test("0009 copies what the old editor wrote since 0008, removes the legacy suggestions it decided since, and indexes a person's sets", async () => {
  const sets = db.collection("study_sets");
  const suggestions = db.collection("study_set_suggestions");
  const oid = () => new mongoose.Types.ObjectId();
  const [set, gone, lee] = [oid(), oid(), oid()];
  const updatedAt = new Date("2026-11-20T10:00:00Z");
  const item = () => ({ _id: oid(), changeType: "edit", field: "answer", oldValue: "a", newValue: "c", targetId: "x", submittedBy: lee, submittedAt: new Date(), expiresAt: new Date(Date.now() + 5 * 864e5) });
  const [waiting, rejected, declined, ofGoneSet] = [item(), item(), item(), item()];
  const named = (topic) => ({ "main-topic": topic, "sub-topic": "Basics", category: "Programming", review: [], quizzes: [], author: lee, updatedAt });
  await sets.insertOne({ _id: set, ...named("JavaScript"), logs: [], reviewQueue: [waiting, rejected, declined] });
  await sets.insertOne({ _id: gone, ...named("CSS"), reviewQueue: [ofGoneSet] });
  await runMigrations(db, { list: migrations.slice(0, 8), log: quiet }); // up to 0008: all four copied, as legacy ones
  assert.equal(await suggestions.countDocuments({ status: "legacy" }), 4);

  // Since: the old editor rejected one (it left the queue) and saved (a history entry); a reviewer declined one with the
  // new API (it's still in the old queue); a set was deleted.
  const since = { _id: oid(), eventType: "updated", timestamp: new Date(), user: lee, summary: "Edited since 0008", changes: [] };
  await sets.updateOne({ _id: set }, { $pull: { reviewQueue: { _id: rejected._id } }, $push: { logs: since } });
  await suggestions.updateOne({ _id: declined._id }, { $set: { status: "declined" } });
  await sets.deleteOne({ _id: gone });

  const lines = [];
  await runMigrations(db, { dryRun: true, log: (text) => lines.push(text), problem: assert.fail });
  for (const line of [
    "  study_set_history: 1 entry will be copied from the sets' logs",
    "  study_set_suggestions: 2 legacy suggestion(s) decided in the old editor since 0008 will be removed",
  ]) {
    assert.ok(lines.includes(line), `${line}\nnot in:\n${lines.join("\n")}`);
  }
  assert.equal(await suggestions.countDocuments(), 4, "the dry run removed nothing");

  await runMigrations(db, { list: migrations.slice(0, 9), log: quiet }); // up to 0009 (0011 removes the old data later)
  const left = await suggestions.find({}, { projection: { status: 1 } }).sort({ _id: 1 }).toArray();
  assert.deepEqual(
    left.map((s) => [String(s._id), s.status]),
    [
      [String(waiting._id), "legacy"],
      [String(declined._id), "declined"],
    ],
    "the one still waiting stays, and so does the one decided with the new API",
  );
  assert.equal((await db.collection("study_set_history").findOne({ _id: since._id }))?.summary, "Edited since 0008");
  assert.equal((await sets.findOne({ _id: set })).reviewQueue.length, 2, "the old queue stays");
  const indexed = (await sets.indexes()).some((index) => JSON.stringify(index.key) === JSON.stringify({ author: 1, updatedAt: -1 }));
  assert.ok(indexed, "a person's sets, the last changed first");

  const again = [];
  await editingAgainMigration.up(db, { dryRun: false, log: (text) => again.push(text), fail: assert.fail });
  assert.ok(again.every((line) => line.endsWith(": already there")), again.join("\n"));
});

test("0010 gives the sets' fields the API's names and makes the name index; a set with both keeps the old values; again, it changes nothing", async () => {
  const sets = db.collection("study_sets");
  const oid = () => new mongoose.Types.ObjectId();
  const [old, both, fresh, card, q1, q2] = [oid(), oid(), oid(), oid(), oid(), oid()];
  const updatedAt = new Date("2026-12-01T10:00:00Z");
  const flashcard = { _id: card, question: "<p>Q</p>", answer: "<p>A</p>" };
  await sets.insertMany([
    {
      _id: old,
      "main-topic": "JavaScript",
      "sub-topic": "Basics",
      category: "Programming",
      review: [flashcard],
      quizzes: [
        { _id: q1, quizQuestion: "<p>One?</p>", quizAnswer: "Yes", options: [{ _id: oid(), value: "No" }, { _id: oid(), value: "Maybe" }], minimumOptions: 2, flashcardId: card },
        { _id: q2, quizQuestion: "<p>Two?</p>", quizAnswer: "No", options: [{ _id: oid(), value: "Yes" }], minimumOptions: 2, flashcardId: null, difficulty: "hard", explanation: "<p>Because.</p>" },
      ],
      updatedAt,
    },
    // Saved under the old names by the server before 0010's, after it had new ones: the old ones are the newer.
    { _id: both, topic: "Stale", subtopic: "Stale", "main-topic": "CSS", "sub-topic": "Basics", category: "Programming", flashcards: [], review: [flashcard], questions: [], quizzes: [], updatedAt },
    { _id: fresh, topic: "HTML", subtopic: "Basics", category: "Programming", flashcards: [], questions: [], updatedAt },
  ]);
  await runMigrations(db, { list: migrations.slice(0, 9), log: quiet }); // up to 0009
  const freshBefore = await sets.findOne({ _id: fresh });

  const lines = [];
  await runMigrations(db, { dryRun: true, log: (text) => lines.push(text), problem: assert.fail });
  for (const line of ["  study_sets: 2 set(s) will get the new field names", "  study_sets category + topic + subtopic (unique): will be made; no value is shared"]) {
    assert.ok(lines.includes(line), `${line}\nnot in:\n${lines.join("\n")}`);
  }
  assert.equal(await sets.countDocuments({ "main-topic": { $exists: true } }), 2, "the dry run renamed nothing");

  await runMigrations(db, { log: quiet });
  const { _id, contentAt, ...renamed } = await sets.findOne({ _id: old });
  assert.deepEqual(renamed, {
    topic: "JavaScript",
    subtopic: "Basics",
    category: "Programming",
    flashcards: [flashcard],
    questions: [
      { _id: q1, question: "<p>One?</p>", answer: "Yes", wrongAnswers: ["No", "Maybe"], flashcardId: card },
      { _id: q2, question: "<p>Two?</p>", answer: "No", wrongAnswers: ["Yes"], flashcardId: null, difficulty: "hard", explanation: "<p>Because.</p>" },
    ],
    updatedAt,
  });
  const kept = await sets.findOne({ _id: both });
  assert.deepEqual([kept.topic, kept.subtopic, kept.flashcards, "main-topic" in kept, "review" in kept], ["CSS", "Basics", [flashcard], false, false], "the old values win, as the code reads them");
  assert.deepEqual(await sets.findOne({ _id: fresh }), freshBefore, "a set with only the new names is left as it is");
  const index = (await sets.indexes()).find((i) => JSON.stringify(i.key) === JSON.stringify({ category: 1, topic: 1, subtopic: 1 }));
  assert.equal(index?.unique, true, "one set to a name");
  await assert.rejects(sets.insertOne({ category: "Programming", topic: "JavaScript", subtopic: "Basics" }), (error) => error.code === 11000);

  const everything = await sets.find().sort({ _id: 1 }).toArray();
  const again = [];
  await fieldNamesMigration.up(db, { dryRun: false, log: (text) => again.push(text), fail: assert.fail });
  assert.deepEqual(again, ["study_sets category + topic + subtopic (unique): already there"]);
  assert.deepEqual(await sets.find().sort({ _id: 1 }).toArray(), everything);
});

test("0010 renames the fields but won't make the name index while two sets share a name: that's sorted out by hand", async () => {
  const sets = db.collection("study_sets");
  const twin = () => ({ "main-topic": "JavaScript", "sub-topic": "Basics", category: "Programming", review: [], quizzes: [], updatedAt: new Date() });
  await sets.insertMany([twin(), twin()]);
  await runMigrations(db, { list: migrations.slice(0, 9), log: quiet });

  const problems = [];
  await runMigrations(db, { dryRun: true, log: quiet, problem: (text) => problems.push(text) });
  assert.deepEqual(problems, ["0010-field-names: study_sets category + topic + subtopic (unique): 1 name(s) belong to more than one set. Make them unique first."]);

  await assert.rejects(runMigrations(db, { log: quiet }), /0010-field-names stopped: study_sets category \+ topic \+ subtopic \(unique\): 1 value\(s\) belong to more than one document/);
  assert.equal(await sets.countDocuments({ topic: "JavaScript", "main-topic": { $exists: false } }), 2, "renamed: the code reads either name");
  assert.ok(!(await sets.indexes()).some((i) => i.key.topic), "no name index yet");
  assert.ok(!(await recorded()).includes("0010-field-names"), "it runs again at the next start");
});

// A set with an old history entry and an old queue item, as the old editor stored them.
async function editedTheOldWay() {
  const ids = { set: new mongoose.Types.ObjectId(), log: new mongoose.Types.ObjectId(), item: new mongoose.Types.ObjectId(), lee: new mongoose.Types.ObjectId() };
  await db.collection("study_sets").insertOne({
    _id: ids.set,
    "main-topic": "CSS",
    "sub-topic": "Grid",
    category: "Programming",
    review: [],
    quizzes: [],
    logs: [{ _id: ids.log, eventType: "updated", timestamp: new Date("2026-11-19T09:00:00Z"), user: ids.lee, summary: "Edited", changes: [] }],
    reviewQueue: [{ _id: ids.item, changeType: "edit", field: "answer", submittedBy: ids.lee, submittedAt: new Date("2026-11-25T08:00:00Z") }],
    updatedAt: new Date("2026-11-20T10:00:00Z"),
  });
  return ids;
}

test("0011 removes the old fields once each entry is in its new collection; again, it changes nothing", async () => {
  const t = await studied();
  const old = await editedTheOldWay();
  await runMigrations(db, { list: migrations.slice(0, 10), log: quiet }); // up to 0010: everything copied
  const before = { progress: await db.collection("progress").countDocuments(), history: await db.collection("study_set_history").countDocuments(), suggestions: await db.collection("study_set_suggestions").countDocuments() };

  const lines = [];
  await runMigrations(db, { dryRun: true, log: (text) => lines.push(text), problem: assert.fail });
  for (const line of [
    "  study_sets: will remove the logs and review queues of 1 set (1 log entry, all in study_set_history; 1 queue item, all in study_set_suggestions)",
    "  users: will remove the studying lists of 2 accounts (2 entries: 1 in progress, 1 for sets deleted since)",
  ]) {
    assert.ok(lines.includes(line), `${line}\nnot in:\n${lines.join("\n")}`);
  }
  assert.equal((await db.collection("users").findOne({ _id: t.lee })).studying.length, 2, "the dry run removed nothing");

  assert.deepEqual((await runMigrations(db, { log: quiet })).ran, ["0011-old-fields"]);
  assert.equal(await db.collection("users").countDocuments({ studying: { $exists: true } }), 0);
  assert.equal(await db.collection("study_sets").countDocuments({ $or: [{ logs: { $exists: true } }, { reviewQueue: { $exists: true } }] }), 0);
  const set = await db.collection("study_sets").findOne({ _id: old.set });
  assert.equal(set.topic, "CSS", "the rest of the set stays");
  assert.deepEqual(
    { progress: await db.collection("progress").countDocuments(), history: await db.collection("study_set_history").countDocuments(), suggestions: await db.collection("study_set_suggestions").countDocuments() },
    before,
    "the copies stay",
  );

  const again = [];
  await oldFieldsMigration.up(db, { dryRun: false, log: (text) => again.push(text), fail: assert.fail });
  assert.deepEqual(again, ["no old fields left"]);
});

test("0011 removes nothing while an old entry has no copy", async () => {
  const old = await editedTheOldWay();
  await runMigrations(db, { list: migrations.slice(0, 10), log: quiet });
  await db.collection("study_set_history").deleteOne({ _id: old.log }); // as if the copy had been missed

  const problems = [];
  await runMigrations(db, { dryRun: true, log: quiet, problem: (text) => problems.push(text) });
  assert.equal(problems.length, 1);
  assert.match(problems[0], /old entries without their copy: 1 of the sets' logs \(study_set_history\), 0 of their review queues/);
  await assert.rejects(runMigrations(db, { log: quiet }), /0011-old-fields stopped: old entries without their copy: 1 of the sets' logs/);
  const set = await db.collection("study_sets").findOne({ _id: old.set });
  assert.deepEqual([set.logs.length, set.reviewQueue.length], [1, 1], "nothing was removed");
  assert.ok(!(await recorded()).includes("0011-old-fields"), "it runs again at the next start");
});

test("every numbered file in src/migrations is in the list, in order", async () => {
  const files = (await readdir(new URL("../src/migrations/", import.meta.url))).filter((file) => /^\d{4}-.+\.js$/.test(file)).sort();
  assert.deepEqual(migrations.map((migration) => `${migration.id}.js`), files);
  assert.ok(migrations.every((migration) => migration.description && typeof migration.up === "function"));
});
