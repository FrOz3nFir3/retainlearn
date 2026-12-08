import { Schema, model } from "mongoose";
import type { InferSchemaType, Types } from "mongoose";
import type { Lean } from "#models/lean.ts";

// A study set's history (PLAN 14.14, point 7): one document per save, accepted suggestion or undo, out of the set's own
// `logs[]` so the set stops growing with every edit. Read a page at a time, newest first.
// - v 2, from the editing API: `changes` are core's (studySetChanges.ts) as the save applied them, each with its before,
//   so an editor can undo it. suggestion: whose suggestion it was, when an editor accepted one. undoes: the entry an
//   undo undid; undoneBy: on an undone entry, the undo.
// - v 1: today's `logs`, copied by migration 0008 as they were written (the same _id; their changes in the old shapes,
//   so they can't be undone).
// by and at: who, and when. Its index is made by migration 0003.
const studySetHistorySchema = new Schema(
  {
    setId: { type: Schema.Types.ObjectId, ref: "StudySet", required: true },
    at: { type: Date, required: true },
    by: { type: Schema.Types.ObjectId, ref: "User" },
    kind: { type: String, enum: ["created", "updated", "deleted", "saved", "accepted", "undo"], required: true },
    summary: { type: String, required: true },
    changes: { type: [Schema.Types.Mixed], default: [] },
    suggestion: { type: new Schema({ id: { type: Schema.Types.ObjectId, required: true }, by: { type: Schema.Types.ObjectId, ref: "User" } }, { _id: false }) },
    undoes: { type: Schema.Types.ObjectId },
    undoneBy: { type: new Schema({ by: { type: Schema.Types.ObjectId, ref: "User" }, at: { type: Date, required: true }, entryId: { type: Schema.Types.ObjectId, required: true } }, { _id: false }) },
    v: { type: Number, enum: [1, 2], default: 2 },
  },
  { versionKey: false }
);

// A set's history, newest first, a page at a time (by time).
studySetHistorySchema.index({ setId: 1, at: -1 });

export type StudySetHistoryDoc = Lean<InferSchemaType<typeof studySetHistorySchema>> & { _id: Types.ObjectId };

export default model("StudySetHistory", studySetHistorySchema, "study_set_history");
