// What the stadium's screens share: what a page is on within its topic, and a topic's mark.
import { READY } from "@retainlearn/core";
import type { StadiumArena, StadiumScopeView } from "@retainlearn/core";
import type { StadiumPlace } from "./addresses.ts";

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
