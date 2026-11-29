// The stadium's addresses (TRACKER step 5, decision 13), in one place: the stadium itself (/stadium), a match, the
// daily penalties and training, each on a topic (?subject=…&topic=…), or one of its study sets or paths.
import type { MatchPeriod } from "@retainlearn/core";

export type StadiumPlace = { subject: string; topic: string; set?: string | null; path?: string | null };

const query = ({ subject, topic, set, path }: StadiumPlace, more: Record<string, string> = {}) =>
  new URLSearchParams({ subject, topic, ...(set ? { set } : {}), ...(path ? { path } : {}), ...more }).toString();

export const stadiumHref = (place?: StadiumPlace | null): string => (place ? `/stadium?${query(place)}` : "/stadium");
export const penaltiesHref = (place: Pick<StadiumPlace, "subject" | "topic">): string => `/stadium/penalties?${query(place)}`;
export const trainingHref = (place: StadiumPlace): string => `/stadium/training?${query(place)}`;
// A match against one of the bots the stadium showed (its level and the seed it was met with), or relaxed.
export const matchHref = (place: StadiumPlace, bot: { level: string; seed: string }, relaxed = false): string =>
  `/stadium/match?${query(place, { bot: bot.level, seed: bot.seed, ...(relaxed ? { relaxed: "1" } : {}) })}`;
// A path's final exam (decision 9).
export const examHref = (pathId: string): string => `/stadium/match?${new URLSearchParams({ exam: pathId })}`;

// The day's match period: the stadium, where its opponent is chosen, or today's penalties.
export const matchPeriodHref = (p: Pick<MatchPeriod, "mode" | "subject" | "topic">): string => (p.mode === "match" ? stadiumHref(p) : penaltiesHref(p));
