import { Schema, model } from "mongoose";
import type { InferSchemaType, Types } from "mongoose";
import type { Lean } from "#models/lean.ts";

// Changes to a study set suggested by someone who can't edit it (PLAN 14.14, point 7): one open suggestion per person
// per set (sending again replaces its changes and sends it back to the start of review; withdrawing deletes it), each
// change accepted or declined on its own by the set's reviewers ("clashed": accepted, but its item had changed since, so
// not applied). changes: core's (studySetChanges.ts), each with its own
// status. version: the set's content version it was made from. at: when it was first sent; sentAt: when last. Decided
// ones stay, with their status and the reviewer's note, so whoever sent it sees what happened; every suggestion goes 15
// days after it was last sent (expiresAt, deleted by MongoDB), one rule with paths' suggestions (agreed 2026-11-27).
// legacy (with status "legacy", outside the one-per-person rule, as the old queue let a person send several): one sent
// with the old editor, copied from the set's `reviewQueue[]` as it was. It can only be declined.
// Its indexes are made by migrations 0003 and 0008.
const suggestedChangeSchema = new Schema({
  change: { type: Schema.Types.Mixed, required: true },
  status: { type: String, enum: ["open", "accepted", "declined", "clashed"], default: "open" },
});

const studySetSuggestionSchema = new Schema(
  {
    setId: { type: Schema.Types.ObjectId, ref: "StudySet", required: true },
    by: { type: Schema.Types.ObjectId, ref: "User", required: true },
    at: { type: Date, required: true },
    sentAt: { type: Date, required: true },
    expiresAt: { type: Date, required: true },
    version: { type: Number, default: 0 },
    note: { type: String, default: "" },
    status: { type: String, enum: ["open", "legacy", "accepted", "partly", "declined"], default: "open" },
    changes: { type: [suggestedChangeSchema], default: [] },
    legacy: { type: Schema.Types.Mixed },
    reviewedBy: { type: Schema.Types.ObjectId, ref: "User" },
    reviewedAt: { type: Date },
    reviewNote: { type: String },
  },
  { versionKey: false }
);

// A set's open suggestions, the latest sent first; yours on a set while it's open (one at most, even if two are sent at
// once); yours lately, for the daily cap; and each one's end.
studySetSuggestionSchema.index({ setId: 1, status: 1, sentAt: -1 });
studySetSuggestionSchema.index({ setId: 1, by: 1 }, { unique: true, partialFilterExpression: { status: "open" } });
studySetSuggestionSchema.index({ by: 1, sentAt: -1 });
studySetSuggestionSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export type StudySetSuggestionDoc = Lean<InferSchemaType<typeof studySetSuggestionSchema>> & { _id: Types.ObjectId };

export default model("StudySetSuggestion", studySetSuggestionSchema, "study_set_suggestions");
