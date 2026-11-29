// Training (PLAN 5.3b): your fading player cards brought back to full strength by answering them again. Up to 10 a
// session from every study set in what you train on, the longest-forgotten first, fixed when it starts. Practice,
// marked in the browser like a class (D-01): a right answer restores the card and moves it up a level, a miss drops it
// a level and puts it on what you missed (answers.ts), with a quiz's XP. Ported from the prototype's Training.jsx.
import { isFading } from "./playerCards.ts";
import type { QuestionProgress, When } from "./types.ts";

export const TRAINING = { cards: 10 } as const;

const time = (at: QuestionProgress["refreshedAt"]): number => (at == null ? -Infinity : new Date(at).getTime());

// The cards a session trains: the fading ones, the longest since you last remembered them first (one with no date
// first of all), then by id so the order holds still.
export function trainingCards<C extends { id: string; progress: QuestionProgress | null | undefined }>(cards: readonly C[], when: When, n: number = TRAINING.cards): C[] {
  return cards
    .filter((c) => isFading(c.progress, when))
    .toSorted((a, b) => time(a.progress?.refreshedAt) - time(b.progress?.refreshedAt) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
    .slice(0, n);
}
