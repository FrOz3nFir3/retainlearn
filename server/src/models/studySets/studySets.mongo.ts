import { Schema, model } from "mongoose";
import type { Types } from "mongoose";

// Study sets: a subject's topic and subtopic, their flashcards and quiz questions, who wrote and reviews them (the code
// reads and writes them in studySets.model.ts and studySetEdits.model.ts). Stored in `study_sets`, renamed from `cards`
// by migration 0002, so the database says what they are; the model was renamed from "Card" on 2026-12-08. Raw
// queries name the collection through `StudySet.collection.name`, never as a string.

// The fields have the API's names since migration 0010 (before it: main-topic, sub-topic, review, quizzes, and a
// question's quizQuestion, quizAnswer, options and minimumOptions).

// wrongAnswers: the other options, as HTML (1 to 7, core's EDITING). difficulty: its editors' (null: Auto, estimated
// from its content); explanation: why the answer is right, in HTML, shown first under "Why?" ("" for none). Both from
// the editing API. usualOnly (on a question and a flashcard): a class asks it the usual way, never in another format;
// written only when on (an item without it, as every item before it existed, is off).
const questionSchema = new Schema({
  question: { type: String, required: true },
  answer: { type: String, required: true },
  wrongAnswers: { type: [String], default: [] },
  flashcardId: { type: Schema.Types.ObjectId, required: false },
  difficulty: { type: String, enum: ["easy", "medium", "hard", null], default: null },
  explanation: { type: String, default: "" },
  usualOnly: { type: Boolean },
});

// recall: how the answer is reviewed, when an editor changed what the app works out (core's RecallOverrides; null: as
// worked out). From the editing API.
const flashcardSchema = new Schema({
  question: { type: String, required: true },
  answer: { type: String, required: true },
  recall: { type: Schema.Types.Mixed, default: null },
  usualOnly: { type: Boolean },
});

const studySetSchema = new Schema(
  {
    topic: {
      type: String,
      required: true,
    },
    subtopic: {
      type: String,
      required: true,
    },
    category: {
      type: String,
      required: true,
    },
    flashcards: {
      type: [flashcardSchema],
      default: [],
    },
    questions: {
      type: [questionSchema],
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
      default: function (this: { author: Types.ObjectId }) {
        return [this.author];
      },
    },
    // Whether the set appears in the categories, the category pages and the sitemap, and can be indexed by search
    // engines. Missing means listed: every set from before this field is. A new account's sets start with
    // `listed: false` and `listAt`, the day they're listed by themselves. Sets unlisted after reports have no
    // `listAt`: they stay unlisted until listed by hand. Reads use `listedFilter` (studySets.model.ts).
    listed: {
      type: Boolean,
    },
    listAt: {
      type: Date,
    },
    // The content's version: moved by a save, an accepted suggestion or an undo, never by the
    // rest (reviewers, reports, suggestions), unlike updatedAt. Filled from updatedAt by migration 0008.
    contentAt: {
      type: Date,
    },
  },
  { timestamps: true }
);

// A person's sets, the last changed first: their profile's list, and how many they made in the last day (the cap on
// making them). Made by migration 0009.
studySetSchema.index({ author: 1, updatedAt: -1 });
// One set to a name: in a subject, no two sets share a topic and subtopic, exactly as typed (after core's tidySpaces).
// nameTaken (studySets.model.ts) checks first, to say so; this makes it certain when two are made or renamed at once.
// Its subject first, so it also finds a subject's sets. Made by migration 0010.
studySetSchema.index({ category: 1, topic: 1, subtopic: 1 }, { unique: true });

export default model("StudySet", studySetSchema, "study_sets");
