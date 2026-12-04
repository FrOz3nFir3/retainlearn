import { Schema, model } from "mongoose";

const optionSchema = new Schema({
  value: { type: String, required: true },
});

// difficulty: its editors' (null: Auto, estimated from its content); explanation: why the answer is right, in HTML,
// shown first under "Why?" ("" for none). Both from the editing API (PLAN 14.14, point 7).
const quizSchema = new Schema({
  quizQuestion: { type: String, required: true },
  quizAnswer: { type: String, required: true },
  options: { type: [optionSchema], default: [] },
  minimumOptions: { type: Number, default: 2 },
  flashcardId: { type: Schema.Types.ObjectId, required: false },
  difficulty: { type: String, enum: ["easy", "medium", "hard", null], default: null },
  explanation: { type: String, default: "" },
});

// recall: how the answer is reviewed, when an editor changed what the app works out (core's RecallOverrides; null: as
// worked out). From the editing API (PLAN 14.14, point 7).
const reviewSchema = new Schema({
  question: { type: String, required: true },
  answer: { type: String, required: true },
  recall: { type: Schema.Types.Mixed, default: null },
});

const cardsSchema = new Schema(
  {
    "main-topic": {
      type: String,
      required: true,
    },
    "sub-topic": {
      type: String,
      required: true,
    },
    category: {
      type: String,
      required: true,
    },
    review: {
      type: [reviewSchema],
      default: [],
    },
    quizzes: {
      type: [quizSchema],
      default: [],
    },
    description: {
      type: String,
      default: "",
    },
    author: {
      type: Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
    lastUpdatedBy: {
      type: Schema.Types.ObjectId,
      ref: "User",
    },
    reviewers: {
      type: [{ type: Schema.Types.ObjectId, ref: "User" }],
      default: function () { return [this.author]; }
    },
    // Whether the set appears in the categories, the category pages and the sitemap, and can be indexed by search
    // engines (P0-14). Missing means listed: every set from before this field is. A new account's sets start with
    // `listed: false` and `listAt`, the day they're listed by themselves. Sets unlisted after reports have no
    // `listAt`: they stay unlisted until listed by hand. Reads use `listedFilter` (studySets.model.ts).
    listed: {
      type: Boolean,
    },
    listAt: {
      type: Date,
    },
    // The content's version (PLAN 14.14, point 7): moved by a save, an accepted suggestion or an undo, never by the
    // rest (reviewers, reports, suggestions), unlike updatedAt. Filled from updatedAt by migration 0008.
    contentAt: {
      type: Date,
    },
  },
  { timestamps: true }
);

// A person's sets, the last changed first: their profile's list, and how many they made in the last day (the cap on
// making them). Made by migration 0009.
cardsSchema.index({ author: 1, updatedAt: -1 });

// Study sets. Their model is still called "Card" (the code reads them in studySets.model.ts); the collection was renamed
// from `cards` to `study_sets` (migrations/0002-study-set-names.js), so the database says what they are. Raw queries
// name it through `Card.collection.name`, never as a string.
export default model("Card", cardsSchema, "study_sets");
