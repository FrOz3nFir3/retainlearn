// What the stadium's screens share: what a page is on within its topic, a topic's mark, and how cards and answers look.
// Light (no components), so the skeletons loaded with the app can use it too.
import { READY, arenaKey, matchReadiness, shuffled } from "@retainlearn/core";
import type { AnswerPick, OpponentReason, StadiumArena, StadiumHub, StadiumScopeView } from "@retainlearn/core";
import type { ChipTone } from "#components/ui/Chip.tsx";
import type { StadiumPlace } from "./addresses.ts";

// An answer's letter on screen, and the key that picks it.
export const LETTERS = "ABCDEFGH";
// An answer as shown: the right one or a wrong one by its number, and its HTML.
export type Shown = { pick: Exclude<AnswerPick, null>; html: string };
// A question's answers, shuffled for the screen (looks only: what's picked is named by its pick, never its place).
export const shuffledAnswers = (card: { answer: string; wrongAnswers: readonly string[] }): Shown[] =>
  shuffled<Shown>([{ pick: "answer", html: card.answer }, ...card.wrongAnswers.map((html, i) => ({ pick: i, html }))]);
// Each cost's colour (1 to 4: slate, teal, indigo, purple), on its card, the board and the hand.
export const COST_COLOR = ["", "#94A3B8", "#0EA5A4", "#4F46E5", "#9B6BDF"] as const;
// The button that takes the focus as it shows (Kick off, Continue, Next…), without scrolling anything (autoFocus can):
// a ref callback, the same function every time, so React calls it once, as the button mounts.
export const focusOnMount = (el: HTMLElement | null): void => el?.focus({ preventScroll: true });
// Why a bot's card is in its deck, as you'd say it.
export const REASONS: Record<OpponentReason, { label: string; tone: ChipTone }> = {
  missed: { label: "Missed before", tone: "rose" },
  fading: { label: "Fading", tone: "bell" },
  new: { label: "New to you", tone: "brand" },
  rotation: { label: "Rotation", tone: "neutral" },
};

// A match ready in a study set's topic (its questions, and your cards there), and on the set alone when that's enough
// for one: "Play in the stadium" in its classroom and at a quiz's end.
export function stadiumReady(hub: StadiumHub | undefined, set: { _id: string; category: string; topic: string }): { set: boolean; topic: string } | null {
  const arena = hub?.arenas.find((a) => a.key === arenaKey(set.category, set.topic));
  if (!arena) return null;
  const ready = (scope: number | null) => matchReadiness({ arena: arena.questions, scope, cards: arena.cards }).kind === "ready";
  const alone = arena.sets.find((s) => s._id === set._id);
  return ready(null) ? { set: Boolean(alone && ready(alone.questions)), topic: arena.topic } : null;
}

// A topic's two-letter mark ("JavaScript" → "JA", "Data Structures" → "DS").
export const initials = (topic: string): string =>
  topic
    .split(/\s+/)
    .map((w) => w[0] ?? "")
    .join("")
    .slice(0, 2)
    .toUpperCase();

// What a page is on within its topic: all of it, or one of its study sets or paths (with enough questions to play on
// its own), with that one's numbers, its name and its place (for the addresses).
export type Scope = {
  arena: StadiumArena;
  set: StadiumArena["sets"][number] | null;
  path: StadiumArena["paths"][number] | null;
  view: Omit<StadiumScopeView, "_id" | "title">;
  name: string;
  place: StadiumPlace;
};
export function scopeIn(arena: StadiumArena, pick: { set: string | null; path: string | null }): Scope {
  const set = arena.sets.find((s) => s._id === pick.set && s.questions >= READY.scope) ?? null;
  const path = set ? null : (arena.paths.find((p) => p._id === pick.path && p.questions >= READY.scope) ?? null);
  return {
    arena,
    set,
    path,
    view: set ?? path ?? arena,
    name: set ? set.title : path ? path.title : `all of ${arena.topic}`,
    place: { subject: arena.subject, topic: arena.topic, set: set?._id ?? null, path: path?._id ?? null },
  };
}
