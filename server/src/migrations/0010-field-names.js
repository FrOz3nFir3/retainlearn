// The study sets' fields get the names the API has used from its first endpoint (PLAN 14.3b; 14.14, point 7), now that
// the old code that read the old ones is gone (#85):
// - main-topic → topic, sub-topic → subtopic, review → flashcards, quizzes → questions;
// - in each question: quizQuestion → question, quizAnswer → answer, options ([{ _id, value }]) → wrongAnswers (the
//   values, in order); minimumOptions goes (core's rule is 1 to 7 wrong answers). The rest stays as it is.
// Then the unique index on a set's name (subject + topic + subtopic), which only a check before each write kept unique
// until now.
// Each set is renamed in one update (production's MongoDB is standalone, with no transactions, so never half a set). A
// set with both names (saved under the old ones by the server before this one, after it had new ones) keeps the old
// values, as the code reads them first (studySets.model.ts, "The old names"). Running it again changes nothing.
import { ensureIndex } from "./ensureIndex.js";

export const id = "0010-field-names";
export const description = "the study sets' fields renamed to the API's names (topic, subtopic, flashcards, questions; a question's question, answer, wrongAnswers); the unique index on a set's name";

const OLD_NAMES = ["main-topic", "sub-topic", "review", "quizzes"];
const stillOld = { $or: OLD_NAMES.map((name) => ({ [name]: { $exists: true } })) };
const NAME = { category: 1, topic: 1, subtopic: 1 };

// The update: an aggregation pipeline, so a question's new fields come from its old ones.
const renamed = [
  {
    $set: {
      topic: { $ifNull: ["$main-topic", "$topic"] },
      subtopic: { $ifNull: ["$sub-topic", "$subtopic"] },
      flashcards: { $ifNull: ["$review", "$flashcards", []] },
      questions: {
        $map: {
          input: { $ifNull: ["$quizzes", "$questions", []] },
          as: "q",
          in: {
            $mergeObjects: [
              "$$q",
              {
                question: { $ifNull: ["$$q.quizQuestion", "$$q.question"] },
                answer: { $ifNull: ["$$q.quizAnswer", "$$q.answer"] },
                wrongAnswers: { $ifNull: [{ $map: { input: "$$q.options", as: "o", in: "$$o.value" } }, "$$q.wrongAnswers", []] },
              },
            ],
          },
        },
      },
    },
  },
  { $unset: [...OLD_NAMES, "questions.quizQuestion", "questions.quizAnswer", "questions.options", "questions.minimumOptions"] },
];

// How many names more than one set would share once renamed (the unique index's check, before the rename).
async function sharedNames(sets) {
  const name = { category: { $ifNull: ["$category", null] }, topic: { $ifNull: ["$main-topic", "$topic", null] }, subtopic: { $ifNull: ["$sub-topic", "$subtopic", null] } };
  const [{ shared = 0 } = {}] = await sets.aggregate([{ $group: { _id: name, n: { $sum: 1 } } }, { $match: { n: { $gt: 1 } } }, { $count: "shared" }]).toArray();
  return shared;
}

export async function up(db, ctx) {
  const { dryRun, log, fail } = ctx;
  const sets = db.collection("study_sets");
  const old = await sets.countDocuments(stillOld);
  if (old && dryRun) {
    log(`study_sets: ${old} set(s) will get the new field names`);
    // ensureIndex's own check reads the new names, which these sets don't have yet.
    const shared = await sharedNames(sets);
    if (shared) return fail(`study_sets category + topic + subtopic (unique): ${shared} name(s) belong to more than one set. Make them unique first.`);
    return log("study_sets category + topic + subtopic (unique): will be made; no value is shared");
  }
  if (old) {
    const { modifiedCount } = await sets.updateMany(stillOld, renamed);
    log(`study_sets: ${modifiedCount} set(s) got the new field names`);
  }
  await ensureIndex(db, "study_sets", NAME, { unique: true }, ctx);
}
