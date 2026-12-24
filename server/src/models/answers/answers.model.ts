// Every answer, logged as it's saved: a time series, never edited and never read while answering a
// request. A flashcard reviewed is one "flashcard" answer (known or not) plus one "point" answer per recall point.
// An answer asked another way than usual keeps its format (a question's, or each recall point's).
import { Types } from "mongoose";
import Answer from "#models/answers/answers.mongo.ts";
import { knewFlashcard } from "@retainlearn/core";
import type { SaveAnswers } from "@retainlearn/core";

const formatOf = (format: string | undefined) => (format ? { format } : {});

export async function logAnswers(userId: string, setId: string, answers: SaveAnswers["answers"], at: Date): Promise<void> {
  const meta = { userId: new Types.ObjectId(userId), setId: new Types.ObjectId(setId) };
  const docs = answers.flatMap((answer) => {
    const item = new Types.ObjectId(answer.itemId);
    if (answer.kind === "question") return [{ at, meta, item, kind: "question", correct: answer.correct, ms: answer.ms, source: "class", ...formatOf(answer.format) }];
    return [
      { at, meta, item, kind: "flashcard", correct: knewFlashcard(answer.points, answer.knew), ms: answer.ms, source: "class" },
      ...answer.points.map((point) => ({ at, meta, item, kind: "point", point: point.key, correct: point.knew, source: "class", ...formatOf(point.format) })),
    ];
  });
  await Answer.insertMany(docs, { ordered: false });
}

// Questions answered in the stadium (a match, the daily penalties or training), each with its set: one insert.
export type StadiumAnswer = { setId: string; questionId: string; correct: boolean; ms: number };
export async function logStadiumAnswers(userId: string, source: "match" | "penalties" | "training", answers: readonly StadiumAnswer[], at: Date): Promise<void> {
  if (!answers.length) return;
  const user = new Types.ObjectId(userId);
  const docs = answers.map((a) => ({
    at,
    meta: { userId: user, setId: new Types.ObjectId(a.setId) },
    item: new Types.ObjectId(a.questionId),
    kind: "question",
    correct: a.correct,
    ms: a.ms,
    source,
  }));
  await Answer.insertMany(docs, { ordered: false });
}
