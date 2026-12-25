// When a flashcard's recall points come back. Each point you mark in a review keeps a step (its mark's level): known
// on a later day than last time, it steps up and stays away longer; missed, it goes back to the start and comes back
// tomorrow. A card is fading once one of its points is due, and a short class asks just those points (the review's
// ?due=1). Days are the learner's own (days.ts). answers.ts saves the steps; this file only reads them.
import { dayKey, daysSince } from "./days.ts";
import { itemOf } from "./types.ts";
import type { DateLike, FlashcardProgress, Progress, RecallMark, StudySet, When } from "./types.ts";

// The days a point stays away at each step: missed (0), then known once (1) up to known six times on later days (6).
export const POINT_GAPS = [1, 3, 7, 16, 35, 75, 150] as const;
export const MAX_POINT_LEVEL = POINT_GAPS.length - 1;
// The mark a card reviewed whole keeps, under a key no recall point has (theirs always hold a "›").
export const WHOLE_KEY = "(whole)";
// One class of fading flashcards: up to this many cards, and about this many points (always the first card).
export const COMEBACK_CARDS = 4;
export const COMEBACK_POINTS = 20;

// A mark's step. A mark saved before steps were kept counts as the first step if known, the start if missed.
export const stepOf = (mark: RecallMark): number => Math.max(0, Math.min(MAX_POINT_LEVEL, Math.floor(mark.level ?? (mark.knew ? 1 : 0))));

// The step a point takes when marked again (was: its last mark, if any). A same-day repeat proves little, so knowing it
// again the same day keeps its step.
export function nextLevel(was: RecallMark | undefined, knew: boolean, at: DateLike, timeZone = "UTC"): number {
  if (!knew) return 0;
  if (!was) return 1;
  const later = dayKey(at, timeZone) > dayKey(was.at, timeZone);
  return later ? Math.min(MAX_POINT_LEVEL, stepOf(was) + 1) : stepOf(was);
}

// A card's marks. A card seen with none (reviewed whole before marks were kept, or before points were) counts as known
// once, the day you saw it, so it comes back like the rest. A card on the missed list gets none: that list brings it
// back.
export function marksOf(f: FlashcardProgress | null | undefined): RecallMark[] {
  if (f?.points?.length) return f.points;
  if (f?.seenAt == null || f.missedOn != null) return [];
  return [{ key: WHOLE_KEY, knew: true, at: f.seenAt, level: 1 }];
}

const gapOf = (mark: RecallMark): number => POINT_GAPS[stepOf(mark)] ?? POINT_GAPS[0];

export const isDue = (mark: RecallMark, when: When): boolean => daysSince(mark.at, when) >= gapOf(mark);

// The keys of a card's points that are due.
export const dueKeys = (f: FlashcardProgress | null | undefined, when: When): string[] => marksOf(f).filter((m) => isDue(m, when)).map((m) => m.key);

// Fading: seen, not on the missed list, with a point due.
export const isFadingFlashcard = (f: FlashcardProgress | null | undefined, when: When): boolean =>
  f?.seenAt != null && f.missedOn == null && dueKeys(f, when).length > 0;

// How late a card is: its most overdue point, by its gap ((days since − gap) ÷ gap), so a point on a 1-day gap that's
// 2 days late comes before one on a 35-day gap that's 2 days late. -Infinity when nothing's due.
export function lateness(f: FlashcardProgress | null | undefined, when: When): number {
  return marksOf(f)
    .filter((m) => isDue(m, when))
    .reduce((most, m) => Math.max(most, (daysSince(m.at, when) - gapOf(m)) / gapOf(m)), -Infinity);
}

// A set's fading flashcards, the most overdue first (ties in the set's order). With its content, only cards still in
// the set; counted, its progress as it is.
export function fadingFlashcardIds(set: StudySet, p: Progress | null | undefined, when: When): string[] {
  const map = p?.flashcards;
  const ids = typeof set.flashcards === "number" ? (map instanceof Map ? [...map.keys()] : Object.keys(map ?? {})) : set.flashcards.map((f) => String(f._id));
  return ids
    .map((id) => ({ id, f: itemOf(map, id) }))
    .filter(({ f }) => isFadingFlashcard(f, when))
    .map(({ id, f }) => ({ id, late: lateness(f, when) }))
    .sort((a, b) => b.late - a.late)
    .map(({ id }) => id);
}

export const fadingFlashcardCount = (set: StudySet, p: Progress | null | undefined, when: When): number => fadingFlashcardIds(set, p, when).length;
