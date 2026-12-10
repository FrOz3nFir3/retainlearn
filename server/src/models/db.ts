// What the models share: an id from the text the API gives them, and whether a write was refused by a unique index.
import { Types } from "mongoose";

// An ObjectId from its hex text (or from an ObjectId).
export const oid = (id: string | Types.ObjectId): Types.ObjectId => new Types.ObjectId(String(id));

// Whether a write was refused by a unique index: MongoDB's duplicate key error. Two writes racing for one slot (a
// day's try, a name) end with one refused this way.
export const isDuplicateKey = (error: unknown): boolean => (error as { code?: number } | null)?.code === 11000;
