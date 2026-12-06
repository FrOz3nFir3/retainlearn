// The new endpoints' view of study sets (PLAN 14.3b), and the one place that reads and writes their stored fields: for
// studying, and for editing (editableOf, storedOf). They have the API's names since migration 0010; a set still under
// the old names is read under those (see "The old names").
import { Types } from "mongoose";
import Card from "#models/cards/cards.mongo.js";
import { escapeRegex } from "#utils/textNormalization.js";
import { SUBJECTS_PER_PAGE } from "@retainlearn/core";
import type { Difficulty, EditableSet, RecallOverrides, StepSet, StudySetContent, SubjectListing, SubjectSet } from "@retainlearn/core";

// The sets shown in the subjects, on a subject's page, in the sitemap and in paths (P0-14): every set except unlisted
// ones whose day to be listed (`listAt`) hasn't come. Sets from before `listed` existed have no such field, so they show.
export const listedFilter = (now = new Date()) => ({ $or: [{ listed: { $ne: false } }, { listAt: { $lte: now } }] });
// The same as a yes/no, for a set already read.
export const isListed = (set: { listed?: boolean | null; listAt?: Date | null }, now = new Date()) => set.listed !== false || (set.listAt instanceof Date && set.listAt <= now);

// ---------- The old names ----------

// Migration 0010 renamed main-topic, sub-topic, review and quizzes (and in each question quizQuestion, quizAnswer and
// options, its wrong answers as { _id, value }) to the names below. Until it has run on a database, and for a set that
// the server before this one saved under the old names while this one was starting, a set is read under either: the
// old ones first, since only the old code writes them. A save writes the new names and removes the old (OLD_FIELDS),
// so such a set is put right by its next save. Remove this section, and the old names in the types and readers below,
// once check:data says no set on production has them (TRACKER, PR 3).
const OLD = { topic: "main-topic", subtopic: "sub-topic", flashcards: "review", questions: "quizzes" } as const;
type Renamed = keyof typeof OLD;
// What a save removes.
export const OLD_FIELDS = { "main-topic": "", "sub-topic": "", review: "", quizzes: "" } as const;
// A projection under both names: { topic: 1, "questions._id": 1 } also takes "main-topic" and "quizzes._id".
const bothNames = (fields: Record<string, 1>): Record<string, 1> =>
  Object.fromEntries(
    Object.keys(fields).flatMap((path) => {
      const [head = "", ...rest] = path.split(".");
      const old = OLD[head as Renamed];
      return old ? [[path, 1], [[old, ...rest].join("."), 1]] : [[path, 1]];
    }),
  );
// A field in an aggregation, under either name, the old one first; then `otherwise`, when given, if it has neither.
const either = (field: Renamed, path = "", ...otherwise: unknown[]) => ({ $ifNull: [`$${OLD[field]}${path}`, `$${field}${path}`, ...otherwise] });
// How many flashcards or questions a set has, in an aggregation.
const sizeOf = (list: "flashcards" | "questions") => ({ $size: either(list, "", []) });

// ---------- A set's name ----------

// A set's name: its subject, topic and subtopic. One set to a name (the schema's unique index on them). Checked when a
// set is made and when it's renamed (except: the set being renamed), to say so before the index refuses it.
export type SetName = { category: string; topic: string; subtopic: string };
export const nameTaken = async (name: SetName, except?: Types.ObjectId): Promise<boolean> =>
  (await Card.exists({
    category: name.category,
    $or: [{ topic: name.topic, subtopic: name.subtopic }, { [OLD.topic]: name.topic, [OLD.subtopic]: name.subtopic }],
    ...(except ? { _id: { $ne: except } } : {}),
  })) !== null;
// Whether a write was refused by the name's index: two sets made or renamed to one name at once. It's a set's only
// unique index besides _id.
export const isNameTakenError = (error: unknown) => (error as { code?: number } | null)?.code === 11000;

// A new set: empty, its author its first reviewer (the schema's default), its content version from now. `listing`: a
// new account's set starts unlisted until the account is trusted (P0-14).
export async function insertStudySet(name: SetName, author: Types.ObjectId, at: Date, listing: { listed: false; listAt: Date } | null): Promise<Types.ObjectId> {
  const set = await Card.create({ category: name.category, topic: name.topic, subtopic: name.subtopic, author, contentAt: at, ...listing });
  return set._id;
}

// ---------- Reading a set ----------

// A study set as the database holds it. Written by hand: its model is today's JavaScript, which is replaced rather
// than converted (PLAN 14.15), so there's no schema type to infer this from. contentAt, recall, difficulty and
// explanation are missing from sets saved before the editing API (lean reads fill in no defaults), and a set saved
// under the old names has those instead (see "The old names").
type StoredFlashcard = { _id: Types.ObjectId; question?: string; answer?: string; recall?: RecallOverrides | null };
type StoredQuestion = {
  _id: Types.ObjectId;
  question?: string;
  answer?: string;
  wrongAnswers?: string[];
  flashcardId?: Types.ObjectId | null;
  difficulty?: Difficulty | null;
  explanation?: string;
  // The old names.
  quizQuestion?: string;
  quizAnswer?: string;
  options?: { _id?: Types.ObjectId; value: string }[];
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
  // The old names.
  "main-topic"?: string;
  "sub-topic"?: string;
  review?: StoredFlashcard[];
  quizzes?: StoredQuestion[];
};
// A set's name and items, under either name.
const topicOf = (set: StoredSet) => set[OLD.topic] ?? set.topic ?? "";
const subtopicOf = (set: StoredSet) => set[OLD.subtopic] ?? set.subtopic ?? "";
const flashcardsOf = (set: StoredSet) => set[OLD.flashcards] ?? set.flashcards ?? [];
const questionsOf = (set: StoredSet) => set[OLD.questions] ?? set.questions ?? [];

// The content's version: contentAt, moved only by edits (PLAN 14.14, point 7); updatedAt for a set from before it.
const versionOf = (set: { contentAt?: Date; updatedAt?: Date }) => {
  const at = set.contentAt ?? set.updatedAt;
  return at ? new Date(at).getTime() : 0;
};
export const contentVersionOf = versionOf;

const flashcardOf = (card: StoredFlashcard) => ({ _id: String(card._id), question: card.question ?? "", answer: card.answer ?? "", recall: card.recall ?? null });
const questionOf = (question: StoredQuestion) => ({
  _id: String(question._id),
  question: question.quizQuestion ?? question.question ?? "",
  answer: question.quizAnswer ?? question.answer ?? "",
  wrongAnswers: question.options ? question.options.map((option) => option.value) : [...(question.wrongAnswers ?? [])],
  flashcardId: question.flashcardId ? String(question.flashcardId) : null,
  difficulty: question.difficulty ?? null,
  explanation: question.explanation ?? "",
});

// What a save reads of a set: its details and items, and updatedAt, the condition its write goes on.
export const EDITABLE_FIELDS = bothNames({ category: 1, topic: 1, subtopic: 1, description: 1, flashcards: 1, questions: 1, updatedAt: 1, contentAt: 1 });

// The set as core's editing rules take it (studySetChanges.ts).
export const editableOf = (set: StoredSet): EditableSet => ({
  topic: topicOf(set),
  subtopic: subtopicOf(set),
  category: set.category,
  description: set.description ?? "",
  flashcards: flashcardsOf(set).map(flashcardOf),
  questions: questionsOf(set).map(questionOf),
});

// What a save writes, with `$unset: OLD_FIELDS`: a set read under the old names has only the new ones after it.
export const storedOf = (set: EditableSet) => ({
  topic: set.topic,
  subtopic: set.subtopic,
  category: set.category,
  description: set.description,
  flashcards: set.flashcards.map((card) => ({ _id: new Types.ObjectId(card._id), question: card.question, answer: card.answer, recall: card.recall })),
  questions: set.questions.map((question) => ({
    _id: new Types.ObjectId(question._id),
    question: question.question,
    answer: question.answer,
    wrongAnswers: [...question.wrongAnswers],
    flashcardId: question.flashcardId ? new Types.ObjectId(question.flashcardId) : null,
    difficulty: question.difficulty,
    explanation: question.explanation,
  })),
});

// A person as a set shows them: their public name and username, nothing else (null when the account is gone).
type Shown = { username?: string; name?: string } | null | undefined;
const shown = (p: Shown) => (p?.username ? { username: p.username, name: p.name || p.username } : null);
const iso = (d: Date | undefined) => (d ? new Date(d).toISOString() : null);
// Who made a set and who changed it last, looked up in the same round trip, as their public name only.
const person = (field: string) => [
  { $lookup: { from: "users", localField: field, foreignField: "_id", as: field } },
  { $set: { [field]: { $let: { vars: { p: { $arrayElemAt: [`$${field}`, 0] } }, in: { username: "$$p.username", name: "$$p.name" } } } } },
];

// A study set's content, for studying it, with who made it and changed it last, when, and how many review its
// changes (a count: who they are is for its reviewers only). Null when there's no such set.
export async function studySetContent(id: string): Promise<StudySetContent | null> {
  const [set] = await Card.aggregate<Omit<StoredSet, "author"> & { createdAt?: Date; author?: Shown; lastUpdatedBy?: Shown; reviewers: number }>([
    { $match: { _id: new Types.ObjectId(id) } },
    {
      $project: {
        ...bothNames({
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
        }),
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
    topic: topicOf(set),
    subtopic: subtopicOf(set),
    description: set.description ?? "",
    listed: isListed(set),
    version: versionOf(set),
    author: shown(set.author),
    updatedBy: shown(set.lastUpdatedBy),
    createdAt: iso(set.createdAt),
    updatedAt: iso(set.updatedAt),
    reviewers: set.reviewers,
    flashcards: flashcardsOf(set).map(flashcardOf),
    questions: questionsOf(set).map(questionOf),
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
  const set = await Card.findById(
    id,
    bothNames({ category: 1, topic: 1, subtopic: 1, updatedAt: 1, contentAt: 1, "flashcards._id": 1, "questions._id": 1, "questions.flashcardId": 1 }),
  ).lean<StoredSet>();
  if (!set) return null;
  return {
    _id: String(set._id),
    category: set.category,
    topic: topicOf(set),
    subtopic: subtopicOf(set),
    version: versionOf(set),
    flashcards: flashcardsOf(set).map((card) => ({ _id: String(card._id) })),
    questions: questionsOf(set).map((question) => ({ _id: String(question._id), flashcardId: question.flashcardId ? String(question.flashcardId) : null })),
  };
}

export const studySetExists = async (id: string): Promise<boolean> => (await Card.exists({ _id: id })) !== null;

// Study sets with their counts, as the timetable and the campus's subjects take them: the listed ones in some
// categories (as the category pages show them), plus any given by id (the sets you've studied, listed or not). In a
// stable order, category then id, since the timetable's ties go to the first.
export type CountedSet = { _id: string; category: string; topic: string; subtopic: string; flashcards: number; questions: number };

export async function countedSets(categories: readonly string[], setIds: readonly string[]): Promise<CountedSet[]> {
  if (!categories.length && !setIds.length) return [];
  const rows = await Card.aggregate<Omit<CountedSet, "_id"> & { _id: Types.ObjectId }>([
    { $match: { $or: [{ category: { $in: categories }, ...listedFilter() }, { _id: { $in: setIds.map((id) => new Types.ObjectId(id)) } }] } },
    { $project: { category: 1, topic: either("topic"), subtopic: either("subtopic"), flashcards: sizeOf("flashcards"), questions: sizeOf("questions") } },
    { $sort: { category: 1, _id: 1 } },
  ]);
  return rows.map((row) => ({ ...row, _id: String(row._id) }));
}

// How many listed study sets each of some subjects has (as their pages list them): the size of each one's building on
// the 3D campus. One aggregation.
// lean-ctx: it reads the subjects' sets on each campus load (8 sets in production); cache it per subject, or index the
// category, once there are thousands (P1-12).
export async function setCounts(categories: readonly string[]): Promise<Map<string, number>> {
  if (!categories.length) return new Map();
  const rows = await Card.aggregate<{ _id: string; n: number }>([{ $match: { category: { $in: categories }, ...listedFilter() } }, { $group: { _id: "$category", n: { $sum: 1 } } }]);
  return new Map(rows.map((r) => [r._id, r.n]));
}

// A subject's listed study sets with their counts, in the order they were added (its building's floors).
export async function subjectSets(name: string): Promise<SubjectSet[]> {
  return (await countedSets([name], [])).map(({ _id, topic, subtopic, flashcards, questions }) => ({ _id, topic, subtopic, flashcards, questions }));
}

// The subjects with a listed study set, a page at a time, the most recently updated first (then by name, so a page
// holds still), each with its sets', flashcards' and questions' counts: the page and the total in one aggregation.
// search: the subjects with a word in their name that starts with it, in any case.
// lean-ctx: it reads every listed set (8 in production, 2026-11-25); index the category, or use a search index, when
// there are thousands (P1-12 checks the hot queries).
export async function subjectsPage(search: string, page: number, perPage = SUBJECTS_PER_PAGE): Promise<{ subjects: SubjectListing[]; total: number }> {
  const named = search ? { category: new RegExp(`(?:^|\\s)${escapeRegex(search)}`, "i") } : {};
  type Row = { _id: string; sets: number; flashcards: number; questions: number; updatedAt?: Date | null };
  const [result] = await Card.aggregate<{ page: Row[]; total: { n: number }[] }>([
    { $match: { ...named, ...listedFilter() } },
    { $group: { _id: "$category", sets: { $sum: 1 }, flashcards: { $sum: sizeOf("flashcards") }, questions: { $sum: sizeOf("questions") }, updatedAt: { $max: "$updatedAt" } } },
    { $facet: { page: [{ $sort: { updatedAt: -1, _id: 1 } }, { $skip: (page - 1) * perPage }, { $limit: perPage }], total: [{ $count: "n" }] } },
  ]);
  return {
    subjects: (result?.page ?? []).map((row) => ({
      name: row._id,
      sets: row.sets,
      flashcards: row.flashcards,
      questions: row.questions,
      updatedAt: row.updatedAt ? new Date(row.updatedAt).toISOString() : null,
    })),
    total: result?.total[0]?.n ?? 0,
  };
}

// ---------- A person's sets (their profile) ----------

// The sets someone made, the last changed first, a page at a time, and how many there are: listed or not, as before.
// The answer keeps the old names (profileApi.ts reads them) until the account's endpoints are renamed together; they're
// made here from the stored ones. The match and the sort come before the facet so they can use the index on author and
// updatedAt (migration 0009).
export type AuthoredRow = { _id: Types.ObjectId; "main-topic": string; "sub-topic": string; category: string; createdAt?: Date; updatedAt?: Date; reviewLength: number; quizzesLength: number };
export async function authoredSetsPage(author: Types.ObjectId, skip: number, limit: number): Promise<{ cards: AuthoredRow[]; total: number }> {
  const project = { "main-topic": either("topic"), "sub-topic": either("subtopic"), category: 1, createdAt: 1, updatedAt: 1, reviewLength: sizeOf("flashcards"), quizzesLength: sizeOf("questions") };
  const [result] = await Card.aggregate<{ page: AuthoredRow[]; total: { n: number }[] }>([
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
// or keep topics' counts, once there are thousands (P1-12).
export type StadiumSetRow = { _id: string; category: string; topic: string; subtopic: string; listed: boolean; questions: number; questionIds: string[] };
export async function stadiumSets(userId: string | null, studied: readonly string[]): Promise<StadiumSetRow[]> {
  const yours = userId ? [{ author: new Types.ObjectId(userId) }, { _id: { $in: studied.filter((id) => Types.ObjectId.isValid(id)).map((id) => new Types.ObjectId(id)) } }] : [];
  const rows = await Card.aggregate<StoredSet & { questionIds: Types.ObjectId[] }>([
    { $match: { $or: [listedFilter(), ...yours] } },
    { $project: { category: 1, topic: either("topic"), subtopic: either("subtopic"), listed: 1, listAt: 1, questionIds: either("questions", "._id", []) } },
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
  const sets = await Card.find(
    { _id: { $in: wanted } },
    bothNames({ category: 1, topic: 1, subtopic: 1, listed: 1, listAt: 1, updatedAt: 1, contentAt: 1, "flashcards._id": 1, "flashcards.question": 1, questions: 1 }),
  ).lean<StoredSet[]>();
  return new Map(
    sets.map((set) => [
      String(set._id),
      {
        _id: String(set._id),
        category: set.category,
        topic: topicOf(set),
        subtopic: subtopicOf(set),
        version: versionOf(set),
        listed: isListed(set),
        flashcards: flashcardsOf(set).map((card) => ({ _id: String(card._id), question: card.question ?? "" })),
        // With each question's difficulty: an editor's sets its answer time and card cost (core's answerTime.ts).
        questions: questionsOf(set).map(questionOf),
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
  const sets = await Card.find(
    { _id: { $in: wanted } },
    bothNames({ category: 1, topic: 1, subtopic: 1, listed: 1, listAt: 1, "flashcards._id": 1, "questions._id": 1, "questions.flashcardId": 1 }),
  ).lean<StoredSet[]>();
  return new Map(
    sets.map((set) => [
      String(set._id),
      {
        _id: String(set._id),
        title: subtopicOf(set),
        topic: topicOf(set),
        category: set.category,
        listed: isListed(set),
        flashcards: flashcardsOf(set).map((f) => ({ _id: String(f._id) })),
        questions: questionsOf(set).map((q) => ({ _id: String(q._id), flashcardId: q.flashcardId ? String(q.flashcardId) : null })),
      },
    ]),
  );
}
