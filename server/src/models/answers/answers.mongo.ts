import { Schema, model } from "mongoose";
import { POINT_FORMATS, QUESTION_FORMATS } from "@retainlearn/core";

// Every answer, from the day the new screens go live: never edited, and never read while answering a request (later
// features read it: measured difficulty, ghosts, ratings). A time-series collection, made as one by
// migrations/0003-new-collections.js. A time series can't have unique indexes, so a batch sent twice is caught by
// progress.sittings instead, before anything is logged. A flashcard reviewed is one "flashcard" answer (known or not), plus one "point"
// answer for each recall point marked.
const answerSchema = new Schema(
  {
    at: { type: Date, required: true },
    meta: {
      userId: { type: Schema.Types.ObjectId, required: true },
      setId: { type: Schema.Types.ObjectId, required: true },
    },
    item: { type: Schema.Types.ObjectId, required: true }, // the question or flashcard
    kind: { type: String, enum: ["question", "flashcard", "point"], required: true },
    point: { type: String }, // the recall point's key, for kind "point"
    correct: { type: Boolean, required: true },
    ms: { type: Number },
    source: { type: String, enum: ["class", "match", "penalties", "training"], required: true }, // where it was given
    // How a class asked it, when not the usual way: a question's or a recall point's (core's answers.ts).
    format: { type: String, enum: [...QUESTION_FORMATS, ...POINT_FORMATS] },
  },
  { timeseries: { timeField: "at", metaField: "meta", granularity: "seconds" }, versionKey: false }
);

export default model("Answer", answerSchema, "answers");
