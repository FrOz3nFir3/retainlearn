import { Schema, model } from "mongoose";
import type { InferSchemaType, Types } from "mongoose";
import type { Lean } from "#models/lean.ts";

// One per account and day (the player's local day). Today's is read on every campus load (PLAN 14.3b). The work that
// depends on the date rather than on a write happens once, at the day's first load, and is kept here: the timetable
// (so it doesn't reshuffle), how many player cards are fading in each topic, and, back after days away, how many
// started fading meanwhile. Then what was done. (The daily penalties keep their own collection, daily_penalties, so a
// topic's table can be read from it.)

const periodSchema = new Schema(
  {
    kind: { type: String, enum: ["class", "match"], required: true },
    setId: { type: Schema.Types.ObjectId },
    mode: { type: String }, // a class's kind, or a match's: "match" or "penalties"
    arena: { type: String }, // a match's topic: its key, subject and name
    subject: { type: String },
    topic: { type: String },
    why: { type: Schema.Types.Mixed }, // why it's on today's timetable: { kind, n, of?, title? } (packages/core, planDay)
    step: { type: String }, // a path's step of picked flashcards ("pathId.stepId"), which its class keeps to
    set: { type: Schema.Types.Mixed }, // the set's { topic, subtopic, category }, copied, so the campus needs no lookup
    done: { type: Boolean, default: false },
  },
  { _id: false }
);

const activitySchema = new Schema(
  {
    userId: { type: Schema.Types.ObjectId, ref: "User", required: true },
    day: { type: String, required: true, match: /^\d{4}-\d{2}-\d{2}$/ },
    timetable: { type: [periodSchema], default: [] },
    doneAt: { type: Date }, // when the last period was done: the timetable's bonus XP is given once, then
    fading: { type: [new Schema({ category: String, topic: String, count: Number }, { _id: false })], default: [] },
    faded: { type: Number, default: 0 }, // player cards that started fading while you were away (the coach's welcome back)
    xp: { type: Number, default: 0 },
    answers: { type: Number, default: 0 },
    minutes: { type: Number, default: 0 },
  },
  { timestamps: true, versionKey: false }
);

activitySchema.index({ userId: 1, day: -1 }, { unique: true });

export type ActivityDoc = Lean<InferSchemaType<typeof activitySchema>> & { _id: Types.ObjectId };

export default model("Activity", activitySchema, "activity");
