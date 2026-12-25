// Your progress in study sets: read when a classroom opens, and saved a few answers at a time while you
// study.
import { Types } from "mongoose";
import StudySet from "#models/studySets/studySets.mongo.ts";
import Progress from "#models/progress/progress.mongo.ts";
import type { ProgressDoc } from "#models/progress/progress.mongo.ts";
import { applyAnswers, dayKey, isFadingFlashcard } from "@retainlearn/core";
import type { ClassInProgress, ClassMode, FlashcardProgress, GivenAnswer, ProgressView, QuestionProgress, ReportCardSet, SaveAnswers, When } from "@retainlearn/core";
import type { StudySetOutline } from "#models/studySets/studySets.model.ts";
import { isDuplicateKey, oid } from "#models/db.ts";

// The classes that are quizzes: the ones counted in progress.quiz, and cleared by resetQuiz.
const QUIZ_MODES: readonly ClassMode[] = ["quiz", "retryMissed"];

// Your progress in one set, or an empty one for a set you haven't started, and whether you review its changes (asked
// at the same time).
export async function progressView(userId: string, setId: string): Promise<ProgressView> {
  const [p, reviewer] = await Promise.all([Progress.findOne({ userId: oid(userId), setId: oid(setId) }).lean<ProgressDoc>(), reviews(userId, setId)]);
  return { ...viewOf(setId, p), reviewer };
}
const reviews = async (userId: string, setId: string): Promise<boolean> => (await StudySet.exists({ _id: oid(setId), reviewers: oid(userId) })) !== null;

function viewOf(setId: string, p: ProgressDoc | null): ProgressView {
  return {
    setId,
    flashcards: p?.flashcards ?? {},
    questions: p?.questions ?? {},
    order: p?.order ? p.order.map(String) : null,
    quiz: { started: p?.quiz?.started ?? 0, finished: p?.quiz?.finished ?? 0 },
    classInProgress: (p?.classInProgress as ClassInProgress | null | undefined) ?? null,
    lastAt: p?.lastAt ? new Date(p.lastAt).toISOString() : null,
  };
}

// A class left halfway, as the coach tells it: its kind, its set's subject and subtopic (the 3D campus walks you to the
// subject's building), and how far it got. One point read, for the campus, only when a class was left (null when it has
// been finished or dropped since).
export async function classLeftDetail(userId: string, setId: string, key: string): Promise<{ mode: ClassMode; category: string | null; subtopic: string | null; index: number; of: number } | null> {
  const p = await Progress.findOne({ userId: oid(userId), setId: oid(setId) }, { classInProgress: 1, "setInfo.category": 1, "setInfo.subtopic": 1 }).lean<Pick<ProgressDoc, "classInProgress" | "setInfo">>();
  const left = p?.classInProgress as ClassInProgress | null | undefined;
  if (!left || left.key !== key || !left.ids?.length) return null;
  return { mode: left.mode, category: p?.setInfo?.category ?? null, subtopic: p?.setInfo?.subtopic ?? null, index: left.index ?? 0, of: left.ids.length };
}

// Your own order of a set's flashcards, or null for the author's (PUT /api/study-sets/:id/order). Kept with your
// progress in the set, which is made if you haven't started it: it stays not started, with no details of the set, so
// the report card and the campus (which read the sets you've studied) leave it out.
export async function setOrder(userId: string, setId: string, order: string[] | null): Promise<void> {
  const filter = { userId: oid(userId), setId: oid(setId) };
  if (order) await Progress.updateOne(filter, { $set: { order: order.map(oid) } }, { upsert: true });
  else await Progress.updateOne(filter, { $unset: { order: 1 } });
}

// A set's quizzes afresh (the report card's quiz report): what you missed, your record of answers (right and wrong) and
// the quizzes counted are cleared, while your player cards (each one's level and when you last remembered it) and your
// flashcards stay. A quiz left halfway is dropped, since its answers so far are gone. One update the database works
// out, with no read first, so it can't undo a class saving at the same moment: that save sees updatedAt changed, and
// reads again. null when you haven't started the set.
export async function resetQuiz(userId: string, setId: string): Promise<{ view: ProgressView; category: string | null } | null> {
  const playerCards = { $filter: { input: { $objectToArray: { $ifNull: ["$questions", {}] } }, cond: { $gte: ["$$this.v.level", 1] } } };
  const [p, reviewer] = await Promise.all([
    Progress.findOneAndUpdate(
      { userId: oid(userId), setId: oid(setId) },
      [
        {
          $set: {
            questions: { $arrayToObject: { $map: { input: playerCards, in: { k: "$$this.k", v: { level: "$$this.v.level", refreshedAt: "$$this.v.refreshedAt" } } } } },
            quiz: { started: 0, finished: 0 },
            classInProgress: { $cond: [{ $in: ["$classInProgress.mode", QUIZ_MODES] }, null, "$classInProgress"] },
          },
        },
      ],
      // A pipeline (the update reads the document's own values), which Mongoose 9 takes only when asked.
      { returnDocument: "after", updatePipeline: true },
    ).lean<ProgressDoc>(),
    reviews(userId, setId),
  ]);
  return p ? { view: { ...viewOf(setId, p), reviewer }, category: p.setInfo?.category ?? null } : null;
}

// Your progress across sets, as the campus's rules read it (in one subject, or all of it): one indexed query.
export type SetInfo = { category?: string | null; topic?: string | null; subtopic?: string | null; flashcards?: number | null; questions?: number | null; version?: number | null };
export type ProgressForRules = {
  setId: string;
  setInfo: SetInfo;
  flashcards: Record<string, FlashcardProgress>;
  questions: Record<string, QuestionProgress>;
  lastAt: Date | null;
};

// Your progress in every set you've started, as the report card shows it: its copied titles and counts (so no set is
// read), what you've seen and answered, and the quizzes you've taken. Matched on the userId + setId index, then
// reshaped by the database: each flashcard as when you saw it, when you missed it and its recall-point marks. The marks
// (up to 60 each) only count the flashcards fading on your day (when), and are left out of the answer: the report card
// doesn't read them, and they'd be most of its bytes.
type ReportCardRow = Pick<ProgressDoc, "setId" | "setInfo" | "questions" | "quiz" | "lastAt"> & { flashcards: Record<string, Pick<FlashcardProgress, "seenAt" | "missedOn" | "points">> };
export async function reportCardSets(userId: string, when: When): Promise<ReportCardSet[]> {
  const docs = await Progress.aggregate<ReportCardRow>([
    // Sets you've studied: they carry the set's details (a progress made only to keep your order doesn't).
    { $match: { userId: oid(userId), "setInfo.category": { $exists: true } } },
    {
      $project: {
        setId: 1,
        setInfo: 1,
        questions: 1,
        quiz: 1,
        lastAt: 1,
        flashcards: {
          $arrayToObject: {
            $map: { input: { $objectToArray: { $ifNull: ["$flashcards", {}] } }, in: { k: "$$this.k", v: { seenAt: "$$this.v.seenAt", missedOn: "$$this.v.missedOn", points: "$$this.v.points" } } },
          },
        },
      },
    },
  ]);
  return docs.map((p) => ({
    setId: String(p.setId),
    category: p.setInfo?.category ?? "",
    topic: p.setInfo?.topic ?? "",
    subtopic: p.setInfo?.subtopic ?? "",
    flashcardCount: p.setInfo?.flashcards ?? 0,
    questionCount: p.setInfo?.questions ?? 0,
    flashcards: Object.fromEntries(Object.entries(p.flashcards ?? {}).map(([id, f]) => [id, { seenAt: f.seenAt, missedOn: f.missedOn }])),
    fadingFlashcards: Object.values(p.flashcards ?? {}).filter((f) => isFadingFlashcard(f, when)).length,
    questions: p.questions ?? {},
    quiz: { started: p.quiz?.started ?? 0, finished: p.quiz?.finished ?? 0 },
    lastAt: p.lastAt ? new Date(p.lastAt).toISOString() : null,
  }));
}

// Flashcards deleted from a set leave everyone's progress in it, so none stays fading or missed (or counted) after:
// one update. lean-ctx: it reads progress by setId, which no index leads with (deletions are rare, and production has
// dozens of progress documents); index setId once there are many thousands.
export async function forgetFlashcards(setId: string, ids: readonly string[]): Promise<void> {
  if (!ids.length) return;
  await Progress.updateMany({ setId: oid(setId) }, { $unset: Object.fromEntries(ids.map((id) => [`flashcards.${id}`, ""])) });
}

const FOR_RULES = { setId: 1, setInfo: 1, flashcards: 1, questions: 1, lastAt: 1 } as const;
const forRules = (p: ProgressDoc): ProgressForRules => ({
  setId: String(p.setId),
  setInfo: p.setInfo ?? {},
  flashcards: p.flashcards ?? {},
  questions: p.questions ?? {},
  lastAt: p.lastAt ?? null,
});

export async function allProgressOf(userId: string, category?: string): Promise<ProgressForRules[]> {
  const filter = { userId: oid(userId), ...(category ? { "setInfo.category": category } : {}) };
  return (await Progress.find(filter, FOR_RULES).lean<ProgressDoc[]>()).map(forRules);
}

// Your progress in some sets (a path's steps'), by set, on the userId + setId index.
export async function progressInSets(userId: string, setIds: readonly string[]): Promise<Record<string, ProgressForRules>> {
  const ids = [...new Set(setIds)].filter((id) => Types.ObjectId.isValid(id)).map(oid);
  if (!ids.length) return {};
  const docs = await Progress.find({ userId: oid(userId), setId: { $in: ids } }, FOR_RULES).lean<ProgressDoc[]>();
  return Object.fromEntries(docs.map((p) => [String(p.setId), forRules(p)]));
}

export type SavedBatch = {
  saved: boolean;
  flashcards: Record<string, FlashcardProgress>;
  questions: Record<string, QuestionProgress>;
  earned: number;
  xp: number;
  // The first batch saved for its sitting of a class, whatever its number: the class has just started.
  firstOfSitting: boolean;
};
const NOT_SAVED: SavedBatch = { saved: false, flashcards: {}, questions: {}, earned: 0, xp: 0, firstOfSitting: false };

// How many recent sittings, and batch numbers in each, are kept to catch a batch sent twice. A class is a few dozen
// batches at most, and one sitting rarely overlaps more than another (a second tab or device).
const SITTINGS_KEPT = 3;
const SEQS_KEPT = 200;

// One write to your progress in a set, worked out from the progress as it was read (plan: the update and what to
// answer, or what to answer with nothing to write).
// - Never overwritten: the write only goes through if the document is still as it was read (its updatedAt), and the
//   first save for a set only creates the document, so two saves at the same moment can't undo each other: the later
//   one reads again and plans again.
type Planned<R> = { update: { $set: Record<string, unknown>; $inc?: Record<string, number> }; result: R } | { nothing: R };
async function writeProgress<R>(userId: string, setId: string, plan: (p: ProgressDoc | null) => Planned<R>): Promise<R> {
  const filter = { userId: oid(userId), setId: oid(setId) };
  for (let attempt = 0; attempt < 3; attempt++) {
    const p = await Progress.findOne(filter).lean<ProgressDoc>();
    const planned = plan(p);
    if ("nothing" in planned) return planned.nothing;
    try {
      if (p) {
        const unchanged = p.updatedAt ? { updatedAt: p.updatedAt } : { updatedAt: { $exists: false } };
        const result = await Progress.updateOne({ _id: p._id, ...unchanged }, planned.update);
        if (result.matchedCount === 0) continue; // changed since it was read
      } else {
        // Creates the document, and only that: if another save made it meanwhile, this filter can't match it, the
        // insert fails on the unique index, and the loop reads it and starts again.
        await Progress.updateOne({ ...filter, createdAt: { $exists: false } }, planned.update, { upsert: true, setDefaultsOnInsert: false });
      }
      return planned.result;
    } catch (error) {
      if (isDuplicateKey(error)) continue; // made by another save at the same moment
      throw error;
    }
  }
  throw new Error("Progress for this set is being saved from elsewhere at the same moment");
}

// What a batch of answers sets: its sitting (key) with its number (seq) among the ones saved, when you were last here,
// the set's details as they are now, and the items the answers changed. done: the sitting's last batch has come.
function answersSet(p: ProgressDoc | null, set: StudySetOutline, key: string, seq: number, done: boolean, change: ReturnType<typeof applyAnswers>, at: Date) {
  const sittings = p?.sittings ?? [];
  const sitting = sittings.find((s) => s.key === key);
  const thisSitting = { key, seqs: [...(sitting?.seqs ?? []), seq].slice(-SEQS_KEPT), done: Boolean(sitting?.done) || done };
  const $set: Record<string, unknown> = {
    sittings: [...sittings.filter((s) => s !== sitting), thisSitting].slice(-SITTINGS_KEPT),
    lastAt: at,
    setInfo: { category: set.category, topic: set.topic, subtopic: set.subtopic, flashcards: set.flashcards.length, questions: set.questions.length, version: set.version },
  };
  for (const [id, item] of Object.entries(change.flashcards)) $set[`flashcards.${id}`] = item;
  for (const [id, item] of Object.entries(change.questions)) $set[`questions.${id}`] = item;
  return $set;
}
const sittingOf = (p: ProgressDoc | null, key: string) => (p?.sittings ?? []).find((s) => s.key === key);

// Saves a batch of a class's answers: applies them with the shared rules, then writes only the items they changed, in
// one update (writeProgress).
// - Saved once: a batch whose number was already saved for its sitting changes nothing, whatever order the batches
//   arrive in, and even after the class is finished. A batch that arrives late still counts, but only the newest batch
//   says where the class stands (classInProgress), and none once its last batch has come.
export async function saveAnswers(userId: string, set: StudySetOutline, batch: SaveAnswers, at: Date): Promise<SavedBatch> {
  return writeProgress<SavedBatch>(userId, set._id, (p) => {
    const sitting = sittingOf(p, batch.classKey);
    if (sitting?.seqs.includes(batch.seq)) return { nothing: NOT_SAVED };
    const change = applyAnswers(p, set, batch.answers, { at, timeZone: batch.timeZone });
    const newest = !sitting || batch.seq > Math.max(...sitting.seqs);
    const done = Boolean(sitting?.done) || batch.finished;
    const $set = answersSet(p, set, batch.classKey, batch.seq, batch.finished, change, at);
    const resumable = p?.classInProgress as ClassInProgress | null | undefined;
    if (batch.finished) {
      if (!resumable || resumable.key === batch.classKey) $set.classInProgress = null; // another sitting's stays
    } else if (newest && !done) {
      $set.classInProgress = { key: batch.classKey, mode: batch.mode, day: dayKey(at, batch.timeZone), seq: batch.seq, ...(batch.resume ?? {}) };
    }
    // How many quizzes you've started and finished, as today's app counts them.
    const quiz = QUIZ_MODES.includes(batch.mode);
    const $inc: Record<string, number> = {};
    if (quiz && batch.seq === 1) $inc["quiz.started"] = 1;
    if (quiz && batch.finished) $inc["quiz.finished"] = 1;
    return { update: { $set, ...(Object.keys($inc).length ? { $inc } : {}) }, result: { saved: true, ...change, firstOfSitting: !sitting } };
  });
}

// Saves answers given outside a class, in the stadium (a match's, training's), as a class's are saved: once per key
// and number (a batch sent twice counts once), never overwriting. It counts no quiz and leaves no class halfway.
export type SavedOutside = Omit<SavedBatch, "firstOfSitting">;
export async function saveOutsideClass(
  userId: string,
  set: StudySetOutline,
  batch: { key: string; seq: number; timeZone: string; answers: readonly GivenAnswer[] },
  at: Date,
): Promise<SavedOutside> {
  return writeProgress<SavedOutside>(userId, set._id, (p) => {
    if (sittingOf(p, batch.key)?.seqs.includes(batch.seq)) return { nothing: { saved: false, flashcards: {}, questions: {}, earned: 0, xp: 0 } };
    const change = applyAnswers(p, set, batch.answers, { at, timeZone: batch.timeZone });
    return { update: { $set: answersSet(p, set, batch.key, batch.seq, false, change, at) }, result: { saved: true, ...change } };
  });
}
