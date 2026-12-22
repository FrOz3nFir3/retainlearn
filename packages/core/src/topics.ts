// A subject's topics: the level between a subject and its study sets, "JavaScript" and "Python" in Programming. A
// subject's topics are its listed sets' topics, told apart by topicKey as the stadium's arenas are, so case and spacing
// don't split one. Which of them you study is kept with the subject on your campus: a list of topic names, or null for
// all of them (every building put up before topics were kept, and any added from a subject's All). No DOM: the server
// runs it too.
import { topicKey } from "./match.ts";

// A name's spaces tidied: none at either end, one between words, so "Java  Script" and "Java Script" are one name. How
// study sets keep their topic and subtopic (and, capitalised, their category: subjectName). Here, not with the schemas
// that use them, so the app's first screens can use these two without loading Zod.
export const tidySpaces = (text: string): string => text.trim().replace(/\s+/g, " ");

// A subject's name as study sets keep it in their category: spaces tidied and each word capitalised, so "web  dev"
// and "Web Dev" are one subject. The rule every set's category was saved with, now shared.
export const subjectName = (text: string): string =>
  tidySpaces(text)
    .toLowerCase()
    .split(" ")
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(" ");

export type TopicCount = { name: string; sets: number };

// The topics of these sets in the order they first appear (a subject's sets come in the order they were added), each
// named as its first set spells it, with how many sets it has.
export function topicsOf(sets: readonly { topic: string }[]): TopicCount[] {
  const found = new Map<string, TopicCount>();
  for (const { topic } of sets) {
    const counted = found.get(topicKey(topic));
    if (counted) counted.sets++;
    else found.set(topicKey(topic), { name: tidySpaces(topic), sets: 1 });
  }
  return [...found.values()];
}

// Topics with the most sets first (in the order they first appear between equals): where only some of them show at
// first (a subject's card, a topic bar that scrolls), those are the biggest.
export const largestFirst = (topics: readonly TopicCount[]): TopicCount[] => topics.toSorted((a, b) => b.sets - a.sets);

// Whether sets of this many topics are shown grouped by topic, each under its name (and in 3D each topic from a floor
// of its own): a few, two to GROUPED_TOPICS_MAX. With more, a floor each would leave most places empty, so they keep the
// building's order, each set's card naming its topic. Here, not with the rooms, so the page's skeleton can tell too.
export const GROUPED_TOPICS_MAX = 6;
export const groupsTopics = (topicCount: number): boolean => topicCount >= 2 && topicCount <= GROUPED_TOPICS_MAX;

// Whether you study a topic, by the topics kept for its subject (null: all of them).
export const studiesTopic = (studied: readonly string[] | null | undefined, topic: string): boolean =>
  studied == null || studied.some((t) => topicKey(t) === topicKey(topic));

// Whether two names are the same topic.
export const sameTopic = (a: string, b: string): boolean => topicKey(a) === topicKey(b);

// A set's name where its topic isn't said already (Up next, the timetable, a class's header, search results): "Python ·
// Fundamentals" in a subject with two or more topics, and just "Fundamentals" in one with a single topic, as before
// topics were shown.
export const setTitle = (set: { topic: string; subtopic: string }, topicCount: number): string => (topicCount >= 2 ? `${tidySpaces(set.topic)} · ${set.subtopic}` : set.subtopic);

// The topics to keep after you choose which you study: the chosen ones the subject has, each once and named as the
// subject names it, or null (all) when they cover every topic it has, so a topic added later shows too. An empty list
// when none of the chosen ones is the subject's: the caller refuses that.
export function studiedTopics(chosen: readonly string[], all: readonly TopicCount[]): string[] | null {
  const kept = all.filter((t) => chosen.some((c) => sameTopic(c, t.name))).map((t) => t.name);
  return all.length > 0 && kept.length === all.length ? null : kept;
}

// The topics you study once a class in one of them is finished: a topic you didn't study is added (you chose to take
// its class), and all stays all. A subject a class puts on your campus starts with that topic in a subject with two or
// more topics, and with all of them in a subject with one, as before topics were kept.
export function topicsAfterClass(studied: readonly string[] | null | undefined, onCampus: boolean, topic: string, topicCount: number): string[] | null {
  if (!onCampus) return topicCount >= 2 ? [tidySpaces(topic)] : null;
  if (studied == null) return null;
  return studiesTopic(studied, topic) ? [...studied] : [...studied, tidySpaces(topic)];
}
