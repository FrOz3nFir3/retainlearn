// What a review asks:
// - a round: the one asked for (?round=n) or the next with flashcards you haven't seen; of its flashcards, the ones
//   you haven't seen, else all of them again;
// - your pick (?ids=…): the flashcards you chose in the classroom, in your order;
// - going over what you missed (the reviewMissed class): up to 4 flashcards you didn't recall all of, each asking only
//   the recall points you missed last time (all of them when it has no record of its points);
// - fading flashcards (?due=1): the ones with a recall point due back (core's recallGaps.ts), the most overdue first,
//   up to COMEBACK_CARDS of them and about COMEBACK_POINTS points, each asking its points that are due and any never
//   marked (all of them when neither is left, as its due ones were edited away);
// - a path's step of picked flashcards (?step=): its flashcards you haven't seen, else all of them, in your order, up
//   to STEP_MAX of them and about STEP_POINTS recall points; going over what you missed keeps to the step's flashcards.
// And a class carried on (keptReview): its flashcards as they were asked, and how the ones done before you left went.
// How a flashcard went is worked out here too (pointsResult, wholeResult), and what the end offers next (reviewEnd).
// A flashcard with fewer than MIN_POINTS points is reviewed whole.
// Plain functions with the recall points passed in (they read the answer's HTML in a browser, with its editors'
// overrides), so they're tested without one (reviewPlan.test.ts).
import { COMEBACK_CARDS, COMEBACK_POINTS, MIN_POINTS, dayKey, dueKeys, fadingCount, fadingFlashcardIds, knewFlashcard, nextReview, orderedFlashcards, placeQuestions, quizDone, reviewLoad, roundState, setRounds, upNext } from "@retainlearn/core";
import type { ClassInProgress, ClassMode, FlashcardProgress, ProgressView, StudySetContent, When } from "@retainlearn/core";
import { plural } from "#utils/format.ts";
import { classPath } from "./modes.ts";
import { RETRY_MAX } from "./quizPlan.ts";
import type { RecallPoint } from "./recallPoints.ts";
import { shortTitle } from "./recallPoints.ts";

// focused: why it asks only some of its points, the ones you missed or the ones fading (false: all of them).
export type ReviewFlashcard = StudySetContent["flashcards"][number] & { points: RecallPoint[]; focused: false | "missed" | "due" };
export type ReviewPlan = { title: string | null; flashcards: ReviewFlashcard[]; round: number | null; again: boolean; picked: boolean };
// How a flashcard went: whether you knew it, the points you marked, how many of its points you knew (known) of how
// many (weight: 1 for one reviewed whole), and the ones you missed, by name.
export type FlashcardResult = { id: string; knew: boolean; points: { key: string; knew: boolean }[]; known: number; weight: number; missed: string[] };

type PointsOf = (flashcard: StudySetContent["flashcards"][number]) => RecallPoint[];
// What a review asks of each flashcard: all its points, the ones you missed last time, or the ones fading.
export type Ask = "all" | "missed" | "due";

const MISSED_MAX = 4;
// A step's class: about 5 minutes.
const STEP_MAX = 4;
const STEP_POINTS = 20;

// Reviewed point by point, or whole.
export const byPoints = (flashcard: ReviewFlashcard): boolean => flashcard.points.length >= MIN_POINTS || flashcard.focused !== false;

// A flashcard with the points a class asks: going over what you missed, only the ones you missed last time (all of
// them when it has no record of its points); fading, the ones due back and any never marked (all of them when that
// leaves none).
function withPoints(flashcard: StudySetContent["flashcards"][number], progress: ProgressView | null | undefined, ask: Ask, pointsOf: PointsOf, when: When): ReviewFlashcard {
  const points = pointsOf(flashcard);
  const f = progress?.flashcards[flashcard._id];
  let some: RecallPoint[] = [];
  if (ask === "missed") {
    const last = new Map((f?.points ?? []).map((p) => [p.key, p.knew]));
    some = points.filter((p) => last.get(p.key) === false);
  } else if (ask === "due") {
    const due = new Set(dueKeys(f, when));
    const marked = new Set((f?.points ?? []).map((p) => p.key));
    some = points.filter((p) => due.has(p.key) || !marked.has(p.key));
  }
  const focused = ask === "missed" ? some.length > 0 && "missed" : some.length > 0 && some.length < points.length && "due";
  return { ...flashcard, points: some.length ? some : points, focused: focused || false };
}

export function planReview(
  set: StudySetContent,
  progress: ProgressView | null | undefined,
  ask: Ask,
  when: When,
  choice: { round?: number | null; picked?: ReadonlySet<string> | null; step?: ReadonlySet<string> | null },
  pointsOf: PointsOf,
): ReviewPlan {
  const asked = (flashcard: StudySetContent["flashcards"][number]) => withPoints(flashcard, progress, ask, pointsOf, when);
  const inOrder = orderedFlashcards(set.flashcards, progress?.order);
  if (ask === "due") {
    const byId = new Map(set.flashcards.map((f) => [f._id, f]));
    const taken: ReviewFlashcard[] = [];
    let load = 0;
    for (const id of fadingFlashcardIds(set, progress, when)) {
      const card = byId.get(id);
      if (!card) continue;
      const c = asked(card);
      const cost = byPoints(c) ? c.points.length : reviewLoad(c.points.length);
      if (taken.length >= COMEBACK_CARDS || (taken.length && load + cost > COMEBACK_POINTS)) break;
      taken.push(c);
      load += cost;
    }
    return { title: "Fading flashcards", flashcards: taken, round: null, again: false, picked: false };
  }
  if (ask === "missed") {
    const within = choice.step ?? choice.picked;
    const missed = inOrder.filter((c) => progress?.flashcards[c._id]?.missedOn != null && (!within || within.has(c._id)));
    return { title: "Go over what you missed", flashcards: missed.slice(0, MISSED_MAX).map(asked), round: null, again: false, picked: false };
  }
  if (choice.step) {
    const step = choice.step;
    const mine = inOrder.filter((c) => step.has(c._id));
    const unseen = mine.filter((c) => progress?.flashcards[c._id]?.seenAt == null);
    const taken: typeof mine = [];
    let load = 0;
    for (const c of unseen.length ? unseen : mine) {
      const cost = reviewLoad(pointsOf(c).length);
      if (taken.length >= STEP_MAX || (taken.length && load + cost > STEP_POINTS)) break;
      taken.push(c);
      load += cost;
    }
    return { title: "This step", flashcards: taken.map(asked), round: null, again: !unseen.length, picked: false };
  }
  if (choice.picked) return { title: "Your pick", flashcards: inOrder.filter((c) => choice.picked?.has(c._id)).map(asked), round: null, again: false, picked: true };
  // The same load as the quiz's rounds (QuizClass), so a round number means the same flashcards in both.
  const rounds = setRounds(set, progress?.order, (c) => reviewLoad(pointsOf(c).length));
  const states = rounds.map((r) => roundState(r, progress, when));
  const round = (choice.round ? rounds[choice.round - 1] : null) ?? nextReview(rounds, states) ?? rounds[0];
  if (!round) return { title: null, flashcards: [], round: null, again: false, picked: false };
  const unseen = round.flashcards.filter((c) => progress?.flashcards[c._id]?.seenAt == null);
  // Counted as a review's strip shows them: the rounds of unlinked questions, at the end, have nothing to review.
  return { title: `Round ${round.n} of ${rounds.filter((r) => r.flashcards.length).length}`, flashcards: (unseen.length ? unseen : round.flashcards).map(asked), round: round.n, again: !unseen.length, picked: false };
}

// A flashcard reviewed point by point, from the points you marked: known from 80% of them (core's knewFlashcard), and
// the ones you missed, each named with its part when it has one ("Hoisting › var"; a part's own text is named by the
// part's title, once).
export function pointsResult(flashcard: ReviewFlashcard, marks: Readonly<Record<string, boolean>>): FlashcardResult {
  const points = flashcard.points.map((p) => ({ key: p.key, knew: marks[p.key] === true }));
  return {
    id: flashcard._id,
    knew: knewFlashcard(points, false),
    points,
    known: points.filter((p) => p.knew).length,
    weight: points.length,
    missed: flashcard.points.filter((p) => !marks[p.key]).map((p) => (p.section && p.kind !== "section" ? `${shortTitle(p.section)} › ${p.label}` : p.label)),
  };
}

// A flashcard reviewed whole: known only when rated Perfect.
export const wholeResult = (id: string, knew: boolean): FlashcardResult => ({ id, knew, points: [], known: knew ? 1 : 0, weight: 1, missed: knew ? [] : ["The whole flashcard"] });

// How a flashcard done before you left went, as your progress says. Reviewed today point by point: the points it asked
// are the ones marked as it was (each saved with the same time as its seenAt), so going over what you missed shows the
// ones it asked, not the ones still missed. Reviewed whole: whether it's off what you missed. null when your progress
// doesn't say: not reviewed today, or its points have changed since.
function doneBefore(card: ReviewFlashcard, all: readonly RecallPoint[], f: FlashcardProgress | undefined, ask: Ask, when: When): { flashcard: ReviewFlashcard; result: FlashcardResult } | null {
  const seen = f?.seenAt != null ? new Date(f.seenAt).getTime() : NaN;
  if (Number.isNaN(seen) || dayKey(seen, when.timeZone) !== when.today) return null;
  const marked = new Map((f?.points ?? []).filter((p) => new Date(p.at).getTime() === seen).map((p) => [p.key, p.knew]));
  const asked = all.filter((p) => marked.has(p.key));
  if (asked.length) {
    const flashcard = { ...card, points: asked, focused: asked.length < all.length && (ask === "due" ? ("due" as const) : ("missed" as const)) };
    return { flashcard, result: pointsResult(flashcard, Object.fromEntries(marked)) };
  }
  return byPoints(card) ? null : { flashcard: card, result: wholeResult(card._id, f?.missedOn == null) };
}

// A class carried on (resume.ts): its flashcards as they were asked, in the same order; how each one done before you
// left went (null where your progress doesn't say); and the points marked on the one you were on (none if they're all
// of its points: its last mark would have saved it, so its answer has changed since, and it's asked afresh). null when
// one of its flashcards has gone from the set: it starts afresh.
export function keptReview(
  set: StudySetContent,
  progress: ProgressView | null | undefined,
  ask: Ask,
  when: When,
  left: Pick<ClassInProgress, "marks"> & { ids: readonly string[]; index: number },
  pointsOf: PointsOf,
): { flashcards: ReviewFlashcard[]; done: (FlashcardResult | null)[]; marks: Record<string, boolean> } | null {
  const byId = new Map(set.flashcards.map((f) => [f._id, f]));
  const found = left.ids.flatMap((id) => byId.get(id) ?? []);
  if (found.length !== left.ids.length) return null;
  const flashcards = found.map((f) => withPoints(f, progress, ask, pointsOf, when));
  const done = found.slice(0, left.index).map((f, i) => {
    const before = doneBefore(flashcards[i] as ReviewFlashcard, pointsOf(f), progress?.flashcards[f._id], ask, when);
    if (before) flashcards[i] = before.flashcard;
    return before?.result ?? null;
  });
  const now = flashcards[left.index];
  const keys = new Set(now && byPoints(now) ? now.points.map((p) => p.key) : []);
  const marks = new Map((left.marks ?? []).filter((m) => keys.has(m.key)).map((m) => [m.key, m.knew]));
  return { flashcards, done, marks: marks.size < keys.size ? Object.fromEntries(marks) : {} };
}

// What a review's end offers next (its "Next:"), with the set's rounds as they stand now and this round's (for the
// round's panel):
// - after fading flashcards (due): the mixed quiz, when player cards are fading too;
// - after going over what you missed: the quiz questions you missed, to retry;
// - after a round: its quiz while that isn't done; once it's done, the round's questions you missed, to retry; else
//   what's up next in the order you study (the classroom's Up next), unless the round has misses still to retry;
// - after your pick: the quiz questions on those flashcards (linked to them, or linked to none and closest to them);
// - a path's step: nothing, as the path says what comes after it.
// mine: your flashcards' progress now.
export type ReviewNext = { to: string; title: string; body: string };
export function reviewEnd(input: {
  set: StudySetContent;
  progress: ProgressView | null;
  mine: Record<string, FlashcardProgress>;
  when: When;
  mode: ClassMode;
  plan: Pick<ReviewPlan, "flashcards" | "round" | "picked">;
  pointsOf: PointsOf;
  due?: boolean;
}) {
  const { set, progress, mine, when, mode, plan, pointsOf, due } = input;
  const after: ProgressView = { setId: set._id, order: progress?.order ?? null, flashcards: mine, questions: progress?.questions ?? {}, quiz: progress?.quiz ?? { started: 0, finished: 0 }, classInProgress: null, lastAt: null };
  const rounds = setRounds(set, progress?.order, (f) => reviewLoad(pointsOf(f).length));
  const states = rounds.map((r) => roundState(r, after, when));
  const at = plan.round ? rounds.findIndex((r) => r.n === plan.round) : -1;
  const round = rounds[at];
  const here = states[at];
  const missedQuestions = Object.values(progress?.questions ?? {}).filter((q) => q.missedOn != null).length;
  const missedInRound = round ? round.questions.filter((q) => progress?.questions[q._id]?.missedOn != null).map((q) => q._id) : [];
  const { byFlashcard } = placeQuestions(set);
  const quizIds = plan.flashcards.flatMap((c) => byFlashcard.get(c._id) ?? []).map((q) => q._id);
  const onward = round && here ? (round.questions.length && !quizDone(here) ? { round, mode: "quiz" as const } : missedInRound.length ? null : upNext(rounds, states)) : null;
  let next: ReviewNext | null = null;
  if (due) {
    if (fadingCount(set, progress, when) > 0) next = { to: `${classPath(set._id, "quiz")}?mix=1`, title: "Next: the mixed quiz", body: "Your fading player cards, asked first." };
  } else if (mode === "reviewMissed") {
    if (missedQuestions > 0) {
      next = { to: classPath(set._id, "retryMissed"), title: `Next: retry ${plural(Math.min(RETRY_MAX, missedQuestions), "quiz question")} you missed`, body: "The quiz questions you got wrong, now that you've gone over them." };
    }
  } else if (round) {
    if (missedInRound.length && here && quizDone(here)) {
      next = { to: `${classPath(set._id, "retryMissed")}?ids=${missedInRound.join(",")}`, title: `Next: retry ${plural(missedInRound.length, "quiz question")} you missed`, body: "The ones in this round, now that you've gone over it." };
    } else if (onward) {
      next = {
        to: `${classPath(set._id, onward.mode)}?round=${onward.round.n}`,
        title: `Next: ${onward.mode === "review" ? "review" : "quiz"} round ${onward.round.n}`,
        body:
          onward.mode === "quiz"
            ? `${plural(onward.round.questions.length, "quiz question")}${onward.round.n === plan.round ? " on what you just reviewed, while it's fresh" : ""}. Each one you get right becomes a player card.`
            : `${plural(onward.round.flashcards.length, "flashcard")}, about ${onward.round.load} recall points.`,
      };
    }
  } else if (plan.picked && quizIds.length > 0) {
    next = { to: `${classPath(set._id, "quiz")}?ids=${quizIds.join(",")}`, title: `Next: ${plural(quizIds.length, "quiz question")} on these flashcards`, body: "On what you just reviewed, while it's fresh. Each one you get right becomes a player card." };
  }
  return { rounds, states, round, here, next };
}
