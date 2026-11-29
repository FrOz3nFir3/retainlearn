import { Schema, model } from "mongoose";
import type { InferSchemaType, Types } from "mongoose";
import type { Lean } from "#models/lean.ts";

// One player's daily penalties in a topic on a day (Phase 4, PLAN 5.7): one try, begun when the first penalty shows
// (status "started") and done when the shots come in (sent when the last is taken, or when the player leaves: the
// ones not taken are misses). A try begun and never finished stays at 0. Today's table reads these, best first. Its
// indexes are made by migration 0007.
const shotSchema = new Schema(
  {
    questionId: { type: Schema.Types.ObjectId, required: true },
    picked: { type: Schema.Types.Mixed, default: null }, // "answer", a wrong answer's number, or null (out of time)
    ms: { type: Number, required: true },
    goal: { type: Boolean, required: true },
    points: { type: Number, required: true },
  },
  { _id: false }
);

const dailyPenaltiesSchema = new Schema(
  {
    userId: { type: Schema.Types.ObjectId, ref: "User", required: true },
    arena: { type: String, required: true }, // the topic's key: "programming/javascript"
    subject: { type: String, required: true },
    topic: { type: String, required: true },
    day: { type: String, required: true, match: /^\d{4}-\d{2}-\d{2}$/ }, // the player's day
    // Today's five, as drawn when the try began: each question's set, standard seconds and number of wrong answers.
    questions: {
      type: [new Schema({ questionId: Schema.Types.ObjectId, setId: Schema.Types.ObjectId, seconds: Number, options: Number }, { _id: false })],
      default: [],
    },
    extraTime: { type: Boolean, default: false }, // your setting when it began: x1.5 on each clock, never more points
    status: { type: String, enum: ["started", "done"], default: "started" },
    shots: { type: [shotSchema], default: [] },
    score: { type: Number, default: 0 },
    goals: { type: Number, default: 0 },
    startedAt: { type: Date, required: true },
    doneAt: { type: Date },
  },
  { versionKey: false }
);

dailyPenaltiesSchema.index({ userId: 1, arena: 1, day: 1 }, { unique: true });
dailyPenaltiesSchema.index({ arena: 1, day: 1, score: -1 });

export type DailyPenaltiesDoc = Lean<InferSchemaType<typeof dailyPenaltiesSchema>> & { _id: Types.ObjectId };

export default model("DailyPenalties", dailyPenaltiesSchema, "daily_penalties");
