// What the editor's tabs and dialogs share: who's editing, and small text helpers.
import { answerText, plainText } from "@retainlearn/core";
import type { PickOption } from "#components/ui/PickList.tsx";
import { textOf } from "#utils/safeHtml.ts";

// guest: can look, can't change anything. contributor: signed in, and their changes are sent as a suggestion. editor:
// one of the set's reviewers (its author is one), who saves their changes.
export type Access = "guest" | "contributor" | "editor";

export const clip = (text: string, n: number): string => (text.length > n ? `${text.slice(0, n - 1).trimEnd()}…` : text);
// A set's flashcards as options to pick from (PickList), each "Flashcard N: its question", after the leading ones (Not
// linked, All…).
export const flashcardOptions = (flashcards: readonly { _id: string; question: string }[], leading: readonly PickOption[]): PickOption[] => [
  ...leading,
  ...flashcards.map((f, i) => ({ value: f._id, label: `Flashcard ${i + 1}: ${clip(textOf(f.question), 80)}` })),
];

// TipTap leaves "<p></p>" behind when a field is cleared, so emptiness is about the text, not the markup. Both by the
// rules a save is checked by (core's plainText, answerText), so the dialogs never allow what the save refuses.
export const isBlank = (html: string): boolean => !plainText(html);
export const sameText = (a: string, b: string): boolean => answerText(a) === answerText(b);
