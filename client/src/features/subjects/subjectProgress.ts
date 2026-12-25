// A subject's study sets as its page shows them, with your progress in each taken from your report card (no request of
// its own), worked out with the shared rules so the page agrees with the report card, the campus and the classroom. A
// set is counted with its live counts, as the campus counts it. fadingFlashcards: counted on the server, from marks the
// report card doesn't send.
import { fadingCount, groupsTopics, largestFirst, sameTopic, studiesTopic, studySetStats, studySetStatus, subjectStats, topicKey, topicsOf } from "@retainlearn/core";
import type { ReportCard, StudySet, StudySetStats, StudySetStatus, Subject, SubjectSet, SubjectStats, TopicCount, When } from "@retainlearn/core";
import { ROOMS_PER_FLOOR } from "#features/campus/scene/layout.ts";

export type Room = { set: SubjectSet; stats: StudySetStats; status: StudySetStatus; fading: number; fadingFlashcards: number };
export type SubjectProgress = { rooms: Room[]; stats: SubjectStats };

const counted = (category: string, set: SubjectSet): StudySet => ({ _id: set._id, category, flashcards: set.flashcards, questions: set.questions });

// Each set with your progress in it (none when signed out: card is null), and the subject's numbers across them.
export function subjectProgress(subject: Subject, card: ReportCard | null, when: When): SubjectProgress {
  const progress = Object.fromEntries((card?.sets ?? []).filter((s) => s.category === subject.name).map((s) => [s.setId, s]));
  const sets = subject.sets.map((set) => counted(subject.name, set));
  const rooms = subject.sets.map((set, i) => {
    const counts = sets[i] ?? counted(subject.name, set);
    const stats = studySetStats(counts, progress[set._id], when);
    const fading = fadingCount(counts, progress[set._id], when);
    const fadingFlashcards = progress[set._id]?.fadingFlashcards ?? 0;
    return { set, stats, status: studySetStatus(stats, fading, fadingFlashcards), fading, fadingFlashcards };
  });
  return { rooms, stats: subjectStats(sets, progress, when) };
}

const missedIn = (r: Room) => r.stats.missedFlashcards + r.stats.missedQuestions;
// The room with the most of something (the first of those level).
const mostOf = (rooms: readonly Room[], count: (r: Room) => number): Room | undefined =>
  rooms.reduce<Room | undefined>((best, r) => (!best || count(r) > count(best) ? r : best), undefined);

// Which set is next in this subject (paths aside): the one with the most missed, then the most fading (player cards and
// flashcards), then the one you're furthest into that still has flashcards to see, then the first not started. null
// when there's nothing to go back to and nothing new. Its Up next says what the class is (classroom/UpNext.tsx).
export function upNextHere(rooms: readonly Room[]): Room | null {
  return (
    mostOf(rooms.filter((r) => r.status.key === "missed"), missedIn) ??
    mostOf(rooms.filter((r) => r.status.key === "fading"), (r) => r.fading + r.fadingFlashcards) ??
    mostOf(rooms.filter((r) => r.stats.started && r.stats.unreviewed > 0), (r) => r.stats.explored) ??
    rooms.find((r) => !r.stats.started && !r.stats.empty) ??
    null
  );
}

// The other sets that need you, after "Up next here": points or questions missed, player cards fading, or started and
// not finished, the most pressing first, up to three.
export function alsoNeedsAttention(rooms: readonly Room[], next: Room | null, max = 3): Room[] {
  return ordered(rooms.filter((r) => r !== next && (r.status.key === "missed" || r.status.key === "fading" || r.status.key === "inProgress")), "attention").slice(0, max);
}

// The two orders of the sets: as they were added (the building's floors), or what needs you first (most missed first
// within each status).
export type Order = "building" | "attention";
const RANK: Record<StudySetStatus["key"], number> = { missed: 0, fading: 1, inProgress: 2, new: 3, mastered: 4, empty: 5 };
export const ordered = (rooms: readonly Room[], order: Order): Room[] =>
  order === "attention" ? rooms.toSorted((a, b) => RANK[a.status.key] - RANK[b.status.key] || missedIn(b) - missedIn(a)) : [...rooms];

// ---------- Topics: a subject with two or more ----------

// The topic picked in the address (?topic=), as the subject names it, or null for all of them. Asked for with none
// named (?topic=), All; not asked for, the one topic you study here when you study just one, else All. A topic the
// subject doesn't have is All. A subject with one topic has nothing to pick.
export function pickedTopic(topics: readonly TopicCount[], asked: string | null, studied: readonly string[] | null): string | null {
  if (topics.length < 2) return null;
  if (asked != null) return topics.find((t) => sameTopic(t.name, asked))?.name ?? null;
  const yours = studied ? topics.filter((t) => studiesTopic(studied, t.name)) : [];
  return yours.length === 1 ? (yours[0]?.name ?? null) : null;
}

// The rooms in one topic (null: every one).
export const inTopic = (rooms: readonly Room[], topic: string | null): Room[] => (topic ? rooms.filter((r) => sameTopic(r.set.topic, topic)) : [...rooms]);

// The rooms in your building: the sets in the topics you study there (null: all of them).
export const inBuilding = (rooms: readonly Room[], studied: readonly string[] | null): Room[] => rooms.filter((r) => studiesTopic(studied, r.set.topic));

// The rooms your building shows, alike in 3D and in its lobby's panel: the topics you study, or the one picked when
// it's one of them (one you don't study isn't in your building: its panel lists it instead).
export const buildingRooms = (rooms: readonly Room[], studied: readonly string[] | null, topic: string | null): Room[] =>
  inTopic(inBuilding(rooms, studied), topic && studiesTopic(studied, topic) ? topic : null);

// Whether rooms are shown grouped by topic, each under its name (and in 3D, each topic from a floor of its own): when
// they hold a few topics (core's groupsTopics). With more they're in the building's order, each set's card naming its
// topic, and the topic bar or the search narrows them.
export const holdsTopics = (rooms: readonly Room[]): boolean => groupsTopics(topicsOf(rooms.map((r) => r.set)).length);

// Rooms grouped by topic, the topics in the order they first appear and each one's rooms in the order they came.
export function byTopic(rooms: readonly Room[]): Room[] {
  const order = topicsOf(rooms.map((r) => r.set)).map((t) => topicKey(t.name));
  return rooms.toSorted((a, b) => order.indexOf(topicKey(a.set.topic)) - order.indexOf(topicKey(b.set.topic)));
}

// The places of rooms grouped by topic on the building's floors: each topic starts on a floor of its own, so the end of
// a topic's last floor can stand empty (null).
function slotsByTopic(rooms: readonly Room[]): (Room | null)[] {
  const slots: (Room | null)[] = [];
  let last: string | null = null;
  for (const room of byTopic(rooms)) {
    const key = topicKey(room.set.topic);
    if (last !== null && key !== last) while (slots.length % ROOMS_PER_FLOOR) slots.push(null);
    slots.push(room);
    last = key;
  }
  return slots;
}

// A page of a subject's sets, 9 places to a page: a page of the 2D list, and in 3D the classroom floors the lift shows,
// 3 rooms a floor (the two match). page: the page asked for (clamped); with none, the one a set is on (roomId),
// else the first. grouped: by topic (byTopic), each topic from a floor of its own. slots: the page's places, in order
// (null: a room left empty, at the end of a topic's last floor); items: its rooms. floors: the topic each of its floors
// holds, when grouped (else null: "Floor N"). topics: how many topics the rooms hold, all pages' (a room is named with
// its topic where there are two or more). newRoom: the "+ New study set" room after the last set, when there's space on
// the last page and no search.
export const SETS_PER_PAGE = 9;
export const FLOORS_PER_PAGE = SETS_PER_PAGE / ROOMS_PER_FLOOR; // the lift: page 2 is floors 4 to 6
export type RoomsPage = { items: Room[]; slots: (Room | null)[]; floors: (string | null)[]; topics: number; page: number; pages: number; newRoom: boolean };
export function roomsPage(found: readonly Room[], { page, roomId = null, search = "", grouped = false }: { page: number | null; roomId?: string | null; search?: string; grouped?: boolean }): RoomsPage {
  const all = grouped ? slotsByTopic(found) : [...found];
  const pages = Math.max(1, Math.ceil(all.length / SETS_PER_PAGE));
  const at = roomId ? all.findIndex((r) => r?.set._id === roomId) : -1;
  const asked = page ?? (at >= 0 ? Math.floor(at / SETS_PER_PAGE) + 1 : 1);
  const current = Math.min(pages, Math.max(1, Math.floor(asked) || 1));
  const slots = all.slice((current - 1) * SETS_PER_PAGE, current * SETS_PER_PAGE);
  const named = new Map(topicsOf(found.map((r) => r.set)).map((t) => [topicKey(t.name), t.name]));
  const floors = Array.from({ length: Math.ceil(slots.length / ROOMS_PER_FLOOR) }, (_, f) => {
    const first = slots.slice(f * ROOMS_PER_FLOOR, (f + 1) * ROOMS_PER_FLOOR).find((r) => r !== null);
    return grouped && first ? (named.get(topicKey(first.set.topic)) ?? first.set.topic) : null;
  });
  return { items: slots.filter((r) => r !== null), slots, floors, topics: named.size, page: current, pages, newRoom: current === pages && slots.length < SETS_PER_PAGE && !search };
}

// The topics whose names have every word searched for, the biggest first: none in a subject with one topic.
export function topicsMatching(topics: readonly TopicCount[], query: string): TopicCount[] {
  const words = query.toLocaleLowerCase().split(/\s+/).filter(Boolean);
  if (topics.length < 2 || !words.length) return [];
  return largestFirst(topics.filter((t) => words.every((word) => t.name.toLocaleLowerCase().includes(word))));
}

// Whether a set matches the search: every word typed, in its titles, in any case.
export function matchesSearch(set: SubjectSet, query: string): boolean {
  const text = `${set.subtopic} ${set.topic}`.toLocaleLowerCase();
  return query.toLocaleLowerCase().split(/\s+/).filter(Boolean).every((word) => text.includes(word));
}
