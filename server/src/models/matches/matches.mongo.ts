import { Schema, model } from "mongoose";
import type { InferSchemaType, Types } from "mongoose";
import type { Lean } from "#models/lean.ts";

// A match in the stadium (Phase 4): dealt when it starts (POST /api/stadium/matches) and kept as dealt, so its finish
// can be replayed and checked with the same cards and seed (core's replayMatch). Then what came of it. Kept after it
// ends, for a recap, a rematch, and later ghosts and ratings (PLAN 6). Its indexes are made by migration 0007.

// A card as dealt (core's MatchCard): a set's question, its cost, level and power, its standard seconds, its number of
// wrong answers, and why the bot holds it (theirs only).
const cardSchema = new Schema(
  {
    id: { type: Schema.Types.ObjectId, required: true },
    setId: { type: Schema.Types.ObjectId, required: true },
    cost: { type: Number, required: true },
    level: { type: Number, required: true },
    power: { type: Number, required: true },
    seconds: { type: Number, required: true },
    options: { type: Number, required: true },
    reason: { type: String, enum: ["missed", "fading", "new", "rotation"] },
  },
  { _id: false }
);

const matchSchema = new Schema(
  {
    userId: { type: Schema.Types.ObjectId, ref: "User", required: true },
    day: { type: String, required: true }, // the player's day at kick-off
    arena: { type: String, required: true }, // the topic's key: "programming/javascript"
    subject: { type: String, required: true },
    topic: { type: String, required: true },
    setId: { type: Schema.Types.ObjectId, default: null }, // one study set of the topic, or one of its paths
    pathId: { type: Schema.Types.ObjectId, default: null },
    exam: { type: Schema.Types.ObjectId, default: null }, // a path's final exam: its id
    bot: {
      level: { type: String, enum: ["rookie", "scholar", "master"], required: true },
      name: { type: String, required: true },
      color: { type: String, required: true },
      temperament: { type: String, enum: ["quick", "steady", "careful"], required: true },
      examiner: { type: Boolean, default: false },
    },
    seed: { type: String, required: true },
    relaxed: { type: Boolean, default: false },
    extraTime: { type: Boolean, default: false },
    first: { type: String, enum: ["me", "bot"], required: true },
    mine: { type: [cardSchema], default: [] },
    theirs: { type: [cardSchema], default: [] },
    misses: { type: [Schema.Types.ObjectId], default: [] }, // which of theirs you'd missed before (a Master aims at them)
    // dealt (its intro on screen), playing (kicked off), then finished or left. One dealt and never kicked off is
    // dropped when the next is dealt.
    status: { type: String, enum: ["dealt", "playing", "finished", "left"], default: "dealt" },
    dealtAt: { type: Date, required: true },
    startedAt: { type: Date }, // kick-off

    endedAt: { type: Date },
    outcome: { type: String, enum: ["win", "draw", "loss"] },
    points: { me: Number, bot: Number },
    goldenGoal: { type: Boolean },
    trophies: { type: Number }, // what it moved your trophies by
    xp: { type: Number },
    turns: { type: Schema.Types.Mixed }, // core's MatchTurn list, as replayed
  },
  { versionKey: false }
);

matchSchema.index({ userId: 1, status: 1 });
matchSchema.index({ userId: 1, startedAt: -1 });

export type MatchDoc = Lean<InferSchemaType<typeof matchSchema>> & { _id: Types.ObjectId };

export default model("Match", matchSchema, "matches");
