import { Schema, model } from "mongoose";
import { genSalt, hash } from "bcrypt";

const UsersSchema = new Schema({
  name: {
    type: String,
  },
  username: {
    type: String,
    required: true,
    unique: true,
    trim: true,
    minlength: 3,
    maxlength: 30,
  },
  // Unique, like the username: one account per email.
  email: {
    type: String,
    required: true,
    unique: true,
  },
  password: {
    type: String,
  },
  // Unique among the accounts that have one (the index below).
  googleId: {
    type: String,
  },
  // Moves on when every session should end (logging out, or a Google sign-in with the account's email). Sign-in
  // tokens carry the version they were issued with (routes/user/auth.controller.js). Missing on older accounts,
  // which counts as 0.
  tokenVersion: {
    type: Number,
    default: 0,
  },
});

// The indexes declared here are made by a migration (src/migrations/0001-indexes.js), not when the server starts. A
// test checks that the two agree.
UsersSchema.index({ googleId: 1 }, { unique: true, partialFilterExpression: { googleId: { $exists: true } } });

const SALT_WORK_FACTOR = 10;

// A new or changed password is stored hashed. An async hook, no next(): Mongoose 9 passes none, and an error thrown
// here fails the save.
UsersSchema.pre("save", async function save() {
  if (!this.isModified("password") || !this.password) return;
  this.password = await hash(this.password, await genSalt(SALT_WORK_FACTOR));
});

export default model("User", UsersSchema);
