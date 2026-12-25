// A subject's page: each set with your progress from the report card, the subject's numbers, what's up next
// there, and the order that puts what needs you first.
import { test } from "node:test";
import assert from "node:assert/strict";
import type { ReportCard, ReportCardSet, Subject } from "@retainlearn/core";
import { SETS_PER_PAGE, alsoNeedsAttention, byTopic, holdsTopics, inBuilding, inTopic, matchesSearch, ordered, pickedTopic, roomsPage, subjectProgress, topicsMatching, upNextHere } from "./subjectProgress.ts";

const when = { today: "2026-11-24", timeZone: "UTC" };
const subject: Subject = {
  name: "Programming",
  sets: [
    { _id: "js", topic: "JavaScript", subtopic: "Fundamentals", flashcards: 4, questions: 2 },
    { _id: "css", topic: "CSS", subtopic: "Grid layout", flashcards: 4, questions: 0 },
    { _id: "go", topic: "Go", subtopic: "Channels", flashcards: 3, questions: 0 },
    { _id: "empty", topic: "Rust", subtopic: "Ownership", flashcards: 0, questions: 0 },
  ],
};
const studied = (over: Partial<ReportCardSet>): ReportCardSet => ({
  setId: "js",
  category: "Programming",
  topic: "JavaScript",
  subtopic: "Fundamentals",
  flashcardCount: 4,
  questionCount: 2,
  flashcards: {},
  fadingFlashcards: 0,
  questions: {},
  quiz: { started: 0, finished: 0 },
  lastAt: "2026-11-23T10:00:00.000Z",
  ...over,
});
const card = (sets: ReportCardSet[]): ReportCard => ({ xp: 0, level: 1, streak: { count: 0, freezes: 0 }, subjects: 1, trophies: 0, sets, skills: [], days: [], years: [] });

const css = studied({ setId: "css", topic: "CSS", subtopic: "Grid layout", flashcards: { f1: { seenAt: "2026-11-23T10:00:00Z" } } });
const js = studied({ flashcards: { f1: { seenAt: "2026-11-20T10:00:00Z", missedOn: "2026-11-20" } }, questions: { q1: { level: 0, right: 0, wrong: 1, missedOn: "2026-11-23" } } });
const elsewhere = studied({ setId: "bio", category: "Biology" });

test("each set gets your progress from the report card, and the subject its numbers; signed out, none", () => {
  const { rooms, stats } = subjectProgress(subject, card([js, css, elsewhere]), when);
  assert.deepEqual(
    rooms.map((r) => [r.set._id, r.status.key]),
    [
      ["js", "missed"],
      ["css", "inProgress"],
      ["go", "new"],
      ["empty", "empty"],
    ],
  );
  assert.deepEqual({ started: stats.started, missed: stats.missed }, { started: 2, missed: 2 }, "only this subject's sets");
  const out = subjectProgress(subject, null, when);
  assert.deepEqual(out.rooms.map((r) => r.status.key), ["new", "new", "new", "empty"]);
  assert.equal(out.stats.started, 0);
});

test("up next here: the most missed first, then what you're part way through, then the first not started", () => {
  const next = (sets: ReportCardSet[]) => upNextHere(subjectProgress(subject, card(sets), when).rooms)?.set._id ?? null;
  assert.equal(next([js, css]), "js", "2 missed");
  assert.equal(next([css]), "css", "1 of 4 flashcards seen so far");
  assert.equal(next([]), "js", "not started yet");
  const seenAll = { f1: { seenAt: "2026-11-23T10:00:00Z" }, f2: { seenAt: "2026-11-23T10:00:00Z" }, f3: { seenAt: "2026-11-23T10:00:00Z" } };
  const done = [
    studied({ flashcards: { ...seenAll, f4: { seenAt: "2026-11-23T10:00:00Z" } } }),
    studied({ setId: "css", flashcards: { ...seenAll, f4: { seenAt: "2026-11-23T10:00:00Z" } } }),
    studied({ setId: "go", flashcards: seenAll }),
  ];
  assert.equal(next(done), null, "nothing missed, nothing left to see, nothing new: all caught up");
});

test("flashcards fading make a set fading, and up next counts them with its fading player cards", () => {
  const seen = { f1: { seenAt: "2026-11-10T10:00:00Z" }, f2: { seenAt: "2026-11-10T10:00:00Z" }, f3: { seenAt: "2026-11-10T10:00:00Z" } };
  const go = studied({ setId: "go", topic: "Go", subtopic: "Channels", flashcards: seen, fadingFlashcards: 2 });
  const cssOne = studied({ setId: "css", topic: "CSS", subtopic: "Grid layout", flashcards: { ...seen, f4: { seenAt: "2026-11-10T10:00:00Z" } }, fadingFlashcards: 1 });
  const { rooms } = subjectProgress(subject, card([go, cssOne]), when);
  const room = rooms.find((r) => r.set._id === "go");
  assert.deepEqual([room?.status, room?.fadingFlashcards], [{ key: "fading", label: "Fading" }, 2], "no player cards fading: no number");
  assert.equal(upNextHere(rooms)?.set._id, "go", "2 fading before 1");
});

test("needs attention puts missed sets first and empty ones last; building order keeps the order they were added", () => {
  const { rooms } = subjectProgress(subject, card([js, css]), when);
  assert.deepEqual(ordered(rooms, "attention").map((r) => r.set._id), ["js", "css", "go", "empty"]);
  assert.deepEqual(ordered(rooms, "building").map((r) => r.set._id), ["js", "css", "go", "empty"]);
  const flipped = subjectProgress({ ...subject, sets: subject.sets.toReversed() }, card([js, css]), when).rooms;
  assert.deepEqual(ordered(flipped, "attention").map((r) => r.set._id), ["js", "css", "go", "empty"]);
});

test("search matches every word typed in a set's titles, in any case", () => {
  const set = subject.sets[1]!;
  assert.ok(matchesSearch(set, "grid"));
  assert.ok(matchesSearch(set, "CSS  layout"));
  assert.ok(!matchesSearch(set, "flex"));
});

test("also needing attention: the other sets with something missed, fading or half done, most pressing first, never Up next's", () => {
  const go = studied({ setId: "go", topic: "Go", subtopic: "Channels", flashcards: { f1: { seenAt: "2026-11-23T10:00:00Z" } } });
  const { rooms } = subjectProgress(subject, card([js, css, go]), when);
  const next = upNextHere(rooms);
  assert.equal(next?.set._id, "js", "the missed one is Up next");
  assert.deepEqual(
    alsoNeedsAttention(rooms, next).map((r) => r.set._id),
    ["css", "go"],
    "the half-done ones, not Up next's, not the empty one",
  );
  assert.deepEqual(alsoNeedsAttention(rooms, next, 1).map((r) => r.set._id), ["css"], "up to the most asked for");
  assert.deepEqual(alsoNeedsAttention(subjectProgress(subject, null, when).rooms, null), [], "signed out: none");
});

test("9 sets a page, the list's and the building's floors alike: the page asked for, or the one a set is on", () => {
  const many: Subject = { name: "Big", sets: Array.from({ length: 20 }, (_, i) => ({ _id: `s${i}`, topic: "T", subtopic: `Set ${i}`, flashcards: 2, questions: 0 })) };
  const { rooms } = subjectProgress(many, null, when);
  assert.equal(SETS_PER_PAGE, 9);
  const first = roomsPage(rooms, { page: null });
  assert.deepEqual([first.page, first.pages, first.items.length, first.newRoom], [1, 3, 9, false], "a full page has no room for a new set");
  assert.equal(roomsPage(rooms, { page: null, roomId: "s12" }).page, 2, "a classroom's floor: the page its set is on");
  const last = roomsPage(rooms, { page: 9 });
  assert.deepEqual([last.page, last.items.length, last.newRoom], [3, 2, true], "a page past the last is the last, where a new set has its room");
  assert.equal(roomsPage(rooms.slice(0, 2), { page: null, search: "Set" }).newRoom, false, "not while searching");
});

// Topics inside a subject: Programming with JavaScript and Python, which someone may study one of.
const languages: Subject = {
  name: "Programming",
  sets: [
    { _id: "js1", topic: "JavaScript", subtopic: "Basics", flashcards: 2, questions: 0 },
    { _id: "py1", topic: "Python", subtopic: "Basics", flashcards: 2, questions: 0 },
    { _id: "js2", topic: "javascript", subtopic: "Closures", flashcards: 2, questions: 0 },
    { _id: "js3", topic: "JavaScript", subtopic: "Promises", flashcards: 2, questions: 0 },
    { _id: "js4", topic: "JavaScript", subtopic: "Modules", flashcards: 2, questions: 0 },
    { _id: "py2", topic: "Python", subtopic: "Lists", flashcards: 2, questions: 0 },
  ],
};
const topics = [
  { name: "JavaScript", sets: 4 },
  { name: "Python", sets: 2 },
];

test("the topic picked: the one asked for, All when asked with none, else the one topic you study", () => {
  assert.equal(pickedTopic(topics, "python", null), "Python", "as the subject names it");
  assert.equal(pickedTopic(topics, "", ["Python"]), null, "All, asked for");
  assert.equal(pickedTopic(topics, "Rust", null), null, "not one of its topics: All");
  assert.equal(pickedTopic(topics, null, ["python"]), "Python", "the one you study");
  assert.equal(pickedTopic(topics, null, ["Python", "JavaScript"]), null);
  assert.equal(pickedTopic(topics, null, null), null);
  assert.equal(pickedTopic([{ name: "JavaScript", sets: 4 }], "JavaScript", null), null, "one topic: nothing to pick");
});

test("your building holds the topics you study; a topic's rooms; grouped, each topic from a floor of its own", () => {
  const { rooms } = subjectProgress(languages, null, when);
  assert.deepEqual(inBuilding(rooms, ["Python"]).map((r) => r.set._id), ["py1", "py2"]);
  assert.equal(inBuilding(rooms, null).length, 6);
  assert.deepEqual(inTopic(rooms, "JAVASCRIPT").map((r) => r.set._id), ["js1", "js2", "js3", "js4"]);
  assert.equal(holdsTopics(rooms), true);
  assert.equal(holdsTopics(inTopic(rooms, "Python")), false);
  assert.deepEqual(byTopic(rooms).map((r) => r.set._id), ["js1", "js2", "js3", "js4", "py1", "py2"]);

  const grouped = roomsPage(rooms, { page: null, grouped: true });
  assert.deepEqual(grouped.slots.map((r) => r?.set._id ?? null), ["js1", "js2", "js3", "js4", null, null, "py1", "py2"], "Python starts on a floor of its own");
  assert.deepEqual(grouped.floors, ["JavaScript", "JavaScript", "Python"]);
  assert.deepEqual([grouped.items.length, grouped.pages, grouped.newRoom], [6, 1, true], "the new set's room after the last, in the space left");
  const flat = roomsPage(rooms, { page: null });
  assert.deepEqual([flat.slots.length, flat.floors], [6, [null, null]], "not grouped: in their order, floors by number");

  const sets = ["A", "B", "C", "D", "E", "F", "G"].map((topic, i) => ({ _id: `s${i}`, topic, subtopic: "Basics", flashcards: 1, questions: 0 }));
  const many = subjectProgress({ name: "Programming", sets }, null, when).rooms;
  assert.equal(holdsTopics(many.slice(0, 6)), true, "six topics: a floor each");
  assert.equal(holdsTopics(many), false, "seven: a floor each would leave most places empty, so in the building's order");
});

test("the topics a search names: every word in the name, in any case, the biggest first; none in a one-topic subject", () => {
  const topics = [{ name: "Python", sets: 2 }, { name: "Python Web", sets: 5 }, { name: "Rust", sets: 3 }];
  assert.deepEqual(topicsMatching(topics, "PYTH").map((t) => t.name), ["Python Web", "Python"]);
  assert.deepEqual(topicsMatching(topics, "web python").map((t) => t.name), ["Python Web"]);
  assert.deepEqual(topicsMatching(topics, " "), []);
  assert.deepEqual(topicsMatching([{ name: "Python", sets: 2 }], "python"), [], "one topic: no topics to go to");
});
