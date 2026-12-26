// The new endpoints' view of study sets, and the one place that reads and writes their stored fields: for
// studying, and for editing (editableOf, storedOf). They have the API's names since migration 0010.
import { Types } from "mongoose";
import StudySet from "#models/studySets/studySets.mongo.ts";
import { isDuplicateKey } from "#models/db.ts";
import { escapeRegex } from "#utils/textNormalization.js";
import { MIN_SET_ITEMS, SEARCH_FOUND_MAX, SETS_FOUND_MAX, SUBJECTS_PER_PAGE, plainText, sameTopic, topicsOf } from "@retainlearn/core";
import type { Difficulty, EditableSet, FoundStudySet, RecallOverrides, StepSet, StudySetContent, SubjectListing, SubjectSearch, SubjectSet, TopicCount } from "@retainlearn/core";

// The sets shown in the subjects, on a subject's page, in the sitemap and in paths: every set except unlisted
// ones whose day to be listed (`listAt`) hasn't come. Sets from before `listed` existed have no such field, so they show.
export const listedFilter = (now = new Date()) => ({ $or: [{ listed: { $ne: false } }, { listAt: { $lte: now } }] });
// The same as a yes/no, for a set already read.
export const isListed = (set: { listed?: boolean | null; listAt?: Date | null }, now = new Date()) => set.listed !== false || (set.listAt instanceof Date && set.listAt <= now);

// How many flashcards or questions a set has, in an aggregation.
const sizeOf = (list: "flashcards" | "questions") => ({ $size: { $ifNull: [`$${list}`, []] } });
// The sets worth a search engine's visitors (core's worthFinding), as a query: at least MIN_SET_ITEMS flashcards and
// questions together.
export const findableFilter = () => ({ $expr: { $gte: [{ $add: [sizeOf("flashcards"), sizeOf("questions")] }, MIN_SET_ITEMS] } });

// ---------- A set's name ----------

// A set's name: its subject, topic and subtopic. One set to a name (the schema's unique index on them). Checked when a
// set is made and when it's renamed (except: the set being renamed), to say so before the index refuses it.
export type SetName = { category: string; topic: string; subtopic: string };
export const nameTaken = async (name: SetName, except?: Types.ObjectId): Promise<boolean> =>
  (await StudySet.exists({ category: name.category, topic: name.topic, subtopic: name.subtopic, ...(except ? { _id: { $ne: except } } : {}) })) !== null;
// Whether a write was refused by the name's index: two sets made or renamed to one name at once. It's a set's only
// unique index besides _id.
export const isNameTakenError = isDuplicateKey;

// A new set: empty, its author its first reviewer (the schema's default), its content version from now. `listing`: a
// new account's set starts unlisted until the account is trusted.
export async function insertStudySet(name: SetName, author: Types.ObjectId, at: Date, listing: { listed: false; listAt: Date } | null): Promise<Types.ObjectId> {
  const set = await StudySet.create({ category: name.category, topic: name.topic, subtopic: name.subtopic, author, contentAt: at, ...listing });
  return set._id;
}

// ---------- Reading a set ----------

// A study set as the database holds it. Written by hand, not inferred from its schema (studySets.mongo.ts): the
// schema's type would promise every field with a default, but lean reads fill in no defaults, and description, recall,
// difficulty and explanation are missing from sets saved before those fields existed. Every set has a contentAt:
// migration 0008 gave one to the sets of the time, and a set gets it when made (production checked 2026-12-22).
type StoredFlashcard = { _id: Types.ObjectId; question?: string; answer?: string; recall?: RecallOverrides | null; usualOnly?: boolean };
type StoredQuestion = {
  _id: Types.ObjectId;
  question?: string;
  answer?: string;
  wrongAnswers?: string[];
  flashcardId?: Types.ObjectId | null;
  difficulty?: Difficulty | null;
  explanation?: string;
  usualOnly?: boolean;
};
export type StoredSet = {
  _id: Types.ObjectId;
  category: string;
  topic?: string;
  subtopic?: string;
  description?: string;
  listed?: boolean;
  listAt?: Date;
  updatedAt?: Date;
  contentAt?: Date;
  flashcards?: StoredFlashcard[];
  questions?: StoredQuestion[];
};

// The content's version: contentAt, moved only by edits.
const versionOf = (set: { contentAt?: Date }) => (set.contentAt ? new Date(set.contentAt).getTime() : 0);
export const contentVersionOf = versionOf;

// usualOnly: said only when on, in what's read and what's written (off is the same as not there).
const usualOnlyOf = (item: { usualOnly?: boolean }) => (item.usualOnly ? { usualOnly: true } : {});
const flashcardOf = (card: StoredFlashcard) => ({ _id: String(card._id), question: card.question ?? "", answer: card.answer ?? "", recall: card.recall ?? null, ...usualOnlyOf(card) });
const questionOf = (question: StoredQuestion) => ({
  _id: String(question._id),
  question: question.question ?? "",
  answer: question.answer ?? "",
  wrongAnswers: [...(question.wrongAnswers ?? [])],
  flashcardId: question.flashcardId ? String(question.flashcardId) : null,
  difficulty: question.difficulty ?? null,
  explanation: question.explanation ?? "",
  ...usualOnlyOf(question),
});

// What a save reads of a set: its details and items, and updatedAt, the condition its write goes on.
export const EDITABLE_FIELDS = { category: 1, topic: 1, subtopic: 1, description: 1, flashcards: 1, questions: 1, updatedAt: 1, contentAt: 1 };

// The set as core's editing rules take it (studySetChanges.ts).
export const editableOf = (set: StoredSet): EditableSet => ({
  topic: set.topic ?? "",
  subtopic: set.subtopic ?? "",
  category: set.category,
  description: set.description ?? "",
  flashcards: (set.flashcards ?? []).map(flashcardOf),
  questions: (set.questions ?? []).map(questionOf),
});

// What a save writes.
export const storedOf = (set: EditableSet) => ({
  topic: set.topic,
  subtopic: set.subtopic,
  category: set.category,
  description: set.description,
  flashcards: set.flashcards.map((card) => ({ _id: new Types.ObjectId(card._id), question: card.question, answer: card.answer, recall: card.recall, ...usualOnlyOf(card) })),
  questions: set.questions.map((question) => ({
    _id: new Types.ObjectId(question._id),
    question: question.question,
    answer: question.answer,
    wrongAnswers: [...question.wrongAnswers],
    flashcardId: question.flashcardId ? new Types.ObjectId(question.flashcardId) : null,
    difficulty: question.difficulty,
    explanation: question.explanation,
    ...usualOnlyOf(question),
  })),
});

// A person as a set shows them: their public name and username, nothing else (null when the account is gone).
type Shown = { username?: string; name?: string } | null | undefined;
const shown = (p: Shown) => (p?.username ? { username: p.username, name: p.name || p.username } : null);
const iso = (d: Date | undefined) => (d ? new Date(d).toISOString() : null);
// Who made a set and who changed it last, looked up in the same round trip, as their public name only. Only those two
// fields leave the users collection: the whole account was read, password hash included.
const person = (field: string) => [
  { $lookup: { from: "users", localField: field, foreignField: "_id", pipeline: [{ $project: { _id: 0, username: 1, name: 1 } }], as: field } },
  { $set: { [field]: { $let: { vars: { p: { $arrayElemAt: [`$${field}`, 0] } }, in: { username: "$$p.username", name: "$$p.name" } } } } },
];

// A study set's content, for studying it, with who made it and changed it last, when, and how many review its
// changes (a count: who they are is for its reviewers only). Null when there's no such set.
export async function studySetContent(id: string): Promise<StudySetContent | null> {
  const [set] = await StudySet.aggregate<Omit<StoredSet, "author"> & { createdAt?: Date; author?: Shown; lastUpdatedBy?: Shown; reviewers: number }>([
    { $match: { _id: new Types.ObjectId(id) } },
    {
      $project: {
        category: 1,
        topic: 1,
        subtopic: 1,
        description: 1,
        listed: 1,
        listAt: 1,
        createdAt: 1,
        updatedAt: 1,
        contentAt: 1,
        flashcards: 1,
        questions: 1,
        author: 1,
        lastUpdatedBy: 1,
        reviewers: { $size: { $ifNull: ["$reviewers", []] } },
      },
    },
    ...person("author"),
    ...person("lastUpdatedBy"),
  ]);
  if (!set) return null;
  return {
    _id: String(set._id),
    category: set.category,
    topic: set.topic ?? "",
    subtopic: set.subtopic ?? "",
    description: set.description ?? "",
    listed: isListed(set),
    version: versionOf(set),
    author: shown(set.author),
    updatedBy: shown(set.lastUpdatedBy),
    createdAt: iso(set.createdAt),
    updatedAt: iso(set.updatedAt),
    reviewers: set.reviewers,
    flashcards: (set.flashcards ?? []).map(flashcardOf),
    questions: (set.questions ?? []).map(questionOf),
  };
}

// A study set as the rules need it to apply answers: its category and titles, and its items' ids and links.
export type StudySetOutline = {
  _id: string;
  category: string;
  topic: string;
  subtopic: string;
  version: number;
  flashcards: { _id: string }[];
  questions: { _id: string; flashcardId: string | null }[];
};

export async function studySetOutline(id: string): Promise<StudySetOutline | null> {
  const set = await StudySet.findById(id, { category: 1, topic: 1, subtopic: 1, contentAt: 1, "flashcards._id": 1, "questions._id": 1, "questions.flashcardId": 1 }).lean<StoredSet>();
  if (!set) return null;
  return {
    _id: String(set._id),
    category: set.category,
    topic: set.topic ?? "",
    subtopic: set.subtopic ?? "",
    version: versionOf(set),
    flashcards: (set.flashcards ?? []).map((card) => ({ _id: String(card._id) })),
    questions: (set.questions ?? []).map((question) => ({ _id: String(question._id), flashcardId: question.flashcardId ? String(question.flashcardId) : null })),
  };
}

export const studySetExists = async (id: string): Promise<boolean> => (await StudySet.exists({ _id: id })) !== null;

// What a set's page is called (its link preview's title and description): its names, its description as kept (HTML)
// and whether it's listed now. One read of those fields only.
export async function setForHead(id: string): Promise<{ topic: string; subtopic: string; category: string; description: string; listed: boolean; flashcards: number; questions: number } | null> {
  if (!Types.ObjectId.isValid(id)) return null;
  type Head = Pick<StoredSet, "category" | "topic" | "subtopic" | "description" | "listed" | "listAt"> & { flashcards: number; questions: number };
  const [set] = await StudySet.aggregate<Head>([
    { $match: { _id: new Types.ObjectId(id) } },
    { $project: { category: 1, topic: 1, subtopic: 1, description: 1, listed: 1, listAt: 1, flashcards: sizeOf("flashcards"), questions: sizeOf("questions") } },
  ]);
  if (!set) return null;
  const { flashcards, questions } = set;
  return { topic: set.topic ?? "", subtopic: set.subtopic ?? "", category: set.category, description: set.description ?? "", listed: isListed(set), flashcards, questions };
}

// Study sets with their counts, as the timetable and the campus's subjects take them: the listed ones in some
// categories (as the category pages show them), plus any given by id (the sets you've studied, listed or not). In a
// stable order, category then id, since the timetable's ties go to the first.
export type CountedSet = { _id: string; category: string; topic: string; subtopic: string; flashcards: number; questions: number };

export async function countedSets(categories: readonly string[], setIds: readonly string[]): Promise<CountedSet[]> {
  if (!categories.length && !setIds.length) return [];
  const rows = await StudySet.aggregate<Omit<CountedSet, "_id"> & { _id: Types.ObjectId }>([
    { $match: { $or: [{ category: { $in: categories }, ...listedFilter() }, { _id: { $in: setIds.map((id) => new Types.ObjectId(id)) } }] } },
    { $project: { category: 1, topic: 1, subtopic: 1, flashcards: sizeOf("flashcards"), questions: sizeOf("questions") } },
    { $sort: { category: 1, _id: 1 } },
  ]);
  return rows.map((row) => ({ ...row, _id: String(row._id) }));
}

// The topics of some subjects' listed study sets (as their pages list them), each with how many sets it has, in the
// order they were added: a building's size on the 3D campus counts the sets in the topics you study there.
// One aggregation.
// lean-ctx: it reads the subjects' sets on each campus load (8 sets in production); cache it per subject, or index the
// category, once there are thousands.
export async function subjectTopics(categories: readonly string[]): Promise<Map<string, TopicCount[]>> {
  if (!categories.length) return new Map();
  const rows = await StudySet.aggregate<{ _id: string; topics: string[] }>([
    { $match: { category: { $in: categories }, ...listedFilter() } },
    { $sort: { _id: 1 } },
    { $group: { _id: "$category", topics: { $push: "$topic" } } },
  ]);
  return new Map(rows.map((r) => [r._id, topicsOf(r.topics.map((topic) => ({ topic })))]));
}

// A subject's listed study sets with their counts, in the order they were added (its building's floors).
export async function subjectSets(name: string): Promise<SubjectSet[]> {
  return (await countedSets([name], [])).map(({ _id, topic, subtopic, flashcards, questions }) => ({ _id, topic, subtopic, flashcards, questions }));
}

// The subjects with a listed study set, a page at a time, the most recently updated first (then by name, so a page
// holds still), each with its sets', flashcards' and questions' counts and its topics: the page and the total in one
// aggregation. search: the subjects with a word in their name, or in one of their topics, that starts with it, in any
// case; found: the first topic it matched in a subject with two or more, when the name didn't match. With the first
// page of a search, the study sets it finds by name too (setsNamed), read alongside.
// lean-ctx: it reads every listed set (8 in production, 2026-11-25); index the category, or use a search index, when
// there are thousands.
export async function subjectsPage(search: string, page: number, perPage = SUBJECTS_PER_PAGE): Promise<{ subjects: SubjectListing[]; total: number; sets: FoundStudySet[]; setsTotal: number }> {
  const words = search ? new RegExp(`(?:^|\\s)${escapeRegex(search)}`, "i") : null;
  type Row = { _id: string; sets: number; flashcards: number; questions: number; updatedAt?: Date | null; topics: string[] };
  const [[result], named] = await Promise.all([StudySet.aggregate<{ page: Row[]; total: { n: number }[] }>([
    { $match: listedFilter() },
    { $sort: { _id: 1 } },
    {
      $group: {
        _id: "$category",
        sets: { $sum: 1 },
        flashcards: { $sum: sizeOf("flashcards") },
        questions: { $sum: sizeOf("questions") },
        updatedAt: { $max: "$updatedAt" },
        topics: { $push: "$topic" },
      },
    },
    ...(words ? [{ $match: { $or: [{ _id: words }, { topics: words }] } }] : []),
    { $facet: { page: [{ $sort: { updatedAt: -1, _id: 1 } }, { $skip: (page - 1) * perPage }, { $limit: perPage }], total: [{ $count: "n" }] } },
  ]), words && page === 1 ? setsNamed(words) : null]);
  return {
    subjects: (result?.page ?? []).map((row) => {
      const topics = topicsOf(row.topics.map((topic) => ({ topic })));
      const found = words && topics.length >= 2 && !words.test(row._id) ? (topics.find((t) => words.test(t.name))?.name ?? null) : null;
      return {
        name: row._id,
        sets: row.sets,
        flashcards: row.flashcards,
        questions: row.questions,
        updatedAt: row.updatedAt ? new Date(row.updatedAt).toISOString() : null,
        topics,
        found,
      };
    }),
    total: result?.total[0]?.n ?? 0,
    sets: named?.sets ?? [],
    setsTotal: named?.total ?? 0,
  };
}

// The listed study sets with a word in their name (subtopic) that starts with what's searched (words, as subjectsPage
// makes it), each with its subject, the most recently updated first: up to SETS_FOUND_MAX, and how many in all.
// lean-ctx: a regex no index serves, over every listed set (as subjectsPage reads them all); a search index when there
// are thousands.
async function setsNamed(words: RegExp): Promise<{ sets: FoundStudySet[]; total: number }> {
  type Row = { _id: Types.ObjectId; category: string; topic: string; subtopic: string; flashcards: number; questions: number };
  const [result] = await StudySet.aggregate<{ found: Row[]; total: { n: number }[] }>([
    { $match: { ...listedFilter(), subtopic: words } },
    {
      $facet: {
        found: [
          { $sort: { updatedAt: -1, _id: 1 } },
          { $limit: SETS_FOUND_MAX },
          { $project: { category: 1, topic: 1, subtopic: 1, flashcards: sizeOf("flashcards"), questions: sizeOf("questions") } },
        ],
        total: [{ $count: "n" }],
      },
    },
  ]);
  return {
    sets: (result?.found ?? []).map((row) => ({ _id: String(row._id), subject: row.category, topic: row.topic, subtopic: row.subtopic, flashcards: row.flashcards, questions: row.questions })),
    total: result?.total[0]?.n ?? 0,
  };
}

// ---------- Searching a subject ----------

// What in a subject's listed sets has every word searched for, in any case: its sets by name (topic and subtopic), its
// flashcards by question or answer, and its quiz questions by question alone, matched on their text (plainText), not
// the editor's HTML. topic: that topic's sets only. Up to SEARCH_FOUND_MAX of each, in the sets' order.
// lean-ctx: it reads the subject's sets whole on each search (Programming: 5 sets, 248 items, 2026-12-13); keep each
// subject's text in Redis, or use a search index, once subjects hold thousands of cards.
export async function searchSubject(name: string, q: string, topic: string | undefined): Promise<SubjectSearch> {
  type Row = { _id: Types.ObjectId; topic: string; subtopic: string; flashcards?: { _id: Types.ObjectId; question?: string; answer?: string }[]; questions?: { _id: Types.ObjectId; question?: string }[] };
  const rows = await StudySet.find({ category: name, ...listedFilter() }, { topic: 1, subtopic: 1, "flashcards._id": 1, "flashcards.question": 1, "flashcards.answer": 1, "questions._id": 1, "questions.question": 1 })
    .sort({ _id: 1 })
    .lean<Row[]>();
  const words = q.toLowerCase().split(/\s+/).filter(Boolean);
  const hasAll = (text: string) => words.every((w) => text.includes(w));
  const found: SubjectSearch = { sets: [], flashcards: [], questions: [], total: { sets: 0, flashcards: 0, questions: 0 } };
  for (const row of rows) {
    if (topic && !sameTopic(row.topic, topic)) continue;
    const flashcards = row.flashcards ?? [];
    const questions = row.questions ?? [];
    const where = { setId: String(row._id), topic: row.topic, subtopic: row.subtopic };
    if (hasAll(`${row.topic} ${row.subtopic}`.toLowerCase()) && found.total.sets++ < SEARCH_FOUND_MAX) {
      found.sets.push({ _id: where.setId, topic: row.topic, subtopic: row.subtopic, flashcards: flashcards.length, questions: questions.length });
    }
    for (const card of flashcards) {
      const question = plainText(card.question);
      const answer = plainText(card.answer);
      const asked = question.toLowerCase();
      if (!hasAll(`${asked} ${answer.toLowerCase()}`) || found.total.flashcards++ >= SEARCH_FOUND_MAX) continue;
      found.flashcards.push({ ...where, itemId: String(card._id), text: shortened(question, 200), answer: hasAll(asked) ? null : partWith(answer, words.find((w) => !asked.includes(w)) ?? words[0]!) });
    }
    for (const item of questions) {
      const question = plainText(item.question);
      if (!hasAll(question.toLowerCase()) || found.total.questions++ >= SEARCH_FOUND_MAX) continue;
      found.questions.push({ ...where, itemId: String(item._id), text: shortened(question, 200), answer: null });
    }
  }
  return found;
}

// Text cut short past so many characters, at a word where it can be.
function shortened(text: string, max: number): string {
  if (text.length <= max) return text;
  const cut = text.slice(0, max);
  const space = cut.lastIndexOf(" ");
  return `${(space > max * 0.6 ? cut.slice(0, space) : cut).trimEnd()}…`;
}

// The part of a text around a word in it: up to 60 characters before and 120 after, cut at words.
function partWith(text: string, word: string): string {
  const at = Math.max(0, text.toLowerCase().indexOf(word));
  const from = at > 60 ? text.indexOf(" ", at - 60) + 1 || at : 0;
  const part = shortened(text.slice(from), 180);
  return from > 0 ? `…${part}` : part;
}

// ---------- A person's sets (their profile) ----------

// The sets someone made, the last changed first, a page at a time, and how many there are: listed or not, as before.
// The answer keeps the old names (profileApi.ts reads them) until the account's endpoints are renamed together; they're
// made here from the stored ones. The match and the sort come before the facet so they can use the index on author and
// updatedAt (migration 0009).
export type AuthoredRow = { _id: Types.ObjectId; "main-topic": string; "sub-topic": string; category: string; createdAt?: Date; updatedAt?: Date; reviewLength: number; quizzesLength: number };
export async function authoredSetsPage(author: Types.ObjectId, skip: number, limit: number): Promise<{ cards: AuthoredRow[]; total: number }> {
  const project = { "main-topic": "$topic", "sub-topic": "$subtopic", category: 1, createdAt: 1, updatedAt: 1, reviewLength: sizeOf("flashcards"), quizzesLength: sizeOf("questions") };
  const [result] = await StudySet.aggregate<{ page: AuthoredRow[]; total: { n: number }[] }>([
    { $match: { author } },
    { $sort: { updatedAt: -1 } },
    { $facet: { page: [{ $skip: skip }, { $limit: limit }, { $project: project }], total: [{ $count: "n" }] } },
  ]);
  return { cards: result?.page ?? [], total: result?.total[0]?.n ?? 0 };
}

// ---------- The stadium (Phase 4) ----------

// The study sets the stadium draws on, as rows: the listed ones, plus your own and the ones you've studied (listed or
// not). Each with its subject, topic and subtitle, whether it's listed, and how many questions it has; grouped into
// topics by the caller (core's arenaKey, which also evens out spacing). One read.
// lean-ctx: every listed set's row on each stadium visit (8 sets in production, 2026-11-29); group in the database,
// or keep topics' counts, once there are thousands.
export type StadiumSetRow = { _id: string; category: string; topic: string; subtopic: string; listed: boolean; questions: number; questionIds: string[] };
export async function stadiumSets(userId: string | null, studied: readonly string[]): Promise<StadiumSetRow[]> {
  const yours = userId ? [{ author: new Types.ObjectId(userId) }, { _id: { $in: studied.filter((id) => Types.ObjectId.isValid(id)).map((id) => new Types.ObjectId(id)) } }] : [];
  const rows = await StudySet.aggregate<StoredSet & { questionIds: Types.ObjectId[] }>([
    { $match: { $or: [listedFilter(), ...yours] } },
    { $project: { category: 1, topic: 1, subtopic: 1, listed: 1, listAt: 1, questionIds: { $ifNull: ["$questions._id", []] } } },
    { $sort: { category: 1, _id: 1 } },
  ]);
  return rows
    .filter((row) => row.category && row.topic?.trim())
    .map((row) => ({
      _id: String(row._id),
      category: row.category,
      topic: (row.topic ?? "").trim().replace(/\s+/g, " "),
      subtopic: row.subtopic ?? "",
      listed: isListed(row),
      questions: row.questionIds.length,
      questionIds: row.questionIds.map(String),
    }));
}

// Some sets' questions, with their text, and their flashcards' questions (a player card's topic line is its flashcard's
// short topic): for dealing a match, the daily penalties, training and your cards. One read; a set that's gone isn't
// in the map.
export type SetQuestions = {
  _id: string;
  category: string;
  topic: string;
  subtopic: string;
  version: number;
  listed: boolean;
  flashcards: { _id: string; question: string }[];
  questions: StudySetContent["questions"];
};
export async function setsWithQuestions(ids: readonly string[]): Promise<Map<string, SetQuestions>> {
  const wanted = [...new Set(ids)].filter((id) => Types.ObjectId.isValid(id)).map((id) => new Types.ObjectId(id));
  if (!wanted.length) return new Map();
  const sets = await StudySet.find(
    { _id: { $in: wanted } },
    { category: 1, topic: 1, subtopic: 1, listed: 1, listAt: 1, contentAt: 1, "flashcards._id": 1, "flashcards.question": 1, questions: 1 },
  ).lean<StoredSet[]>();
  return new Map(
    sets.map((set) => [
      String(set._id),
      {
        _id: String(set._id),
        category: set.category,
        topic: set.topic ?? "",
        subtopic: set.subtopic ?? "",
        version: versionOf(set),
        listed: isListed(set),
        flashcards: (set.flashcards ?? []).map((card) => ({ _id: String(card._id), question: card.question ?? "" })),
        // With each question's difficulty: an editor's sets its answer time and card cost (core's answerTime.ts).
        questions: (set.questions ?? []).map(questionOf),
      },
    ]),
  );
}

// The study sets a path's steps draw on, as core's rules need them (StepSet): name, subject, and the ids of their
// flashcards and questions (each question with its flashcard), with whether each is listed (a public path takes only
// listed sets: decision 6). Every set in one read; one that's gone isn't in the map.
export type PathStepSet = StepSet & { listed: boolean };
export async function stepSetsOf(ids: readonly string[]): Promise<Map<string, PathStepSet>> {
  const wanted = [...new Set(ids)].filter((id) => Types.ObjectId.isValid(id)).map((id) => new Types.ObjectId(id));
  if (!wanted.length) return new Map();
  const sets = await StudySet.find(
    { _id: { $in: wanted } },
    { category: 1, topic: 1, subtopic: 1, listed: 1, listAt: 1, "flashcards._id": 1, "questions._id": 1, "questions.flashcardId": 1 },
  ).lean<StoredSet[]>();
  return new Map(
    sets.map((set) => [
      String(set._id),
      {
        _id: String(set._id),
        title: set.subtopic ?? "",
        topic: set.topic ?? "",
        category: set.category,
        listed: isListed(set),
        flashcards: (set.flashcards ?? []).map((f) => ({ _id: String(f._id) })),
        questions: (set.questions ?? []).map((q) => ({ _id: String(q._id), flashcardId: q.flashcardId ? String(q.flashcardId) : null })),
      },
    ]),
  );
}
