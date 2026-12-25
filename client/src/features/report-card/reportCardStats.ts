// The report card's numbers, worked out with the shared rules, so they agree with the campus and the
// classroom: each set you've started, as its row shows it, and the overview across them. A set here is counted (its
// titles and counts are copied onto your progress), so no set's content is read.
import { dayAfter, fadingCount, isPlayerCard, studySetStats, studySetStatus } from "@retainlearn/core";
import type { Day, QuestionProgress, ReportCard, ReportCardSet, StudyDay, StudySet, StudySetStats, StudySetStatus, When } from "@retainlearn/core";

export type StudiedSet = {
  set: ReportCardSet;
  stats: StudySetStats;
  status: StudySetStatus;
  playerCards: number;
  fading: number;
};

export type Overview = {
  subjects: number;
  setsStarted: number;
  flashcardsReviewed: number;
  answers: number; // every answer, counting each try
  accuracy: number | null; // the share of answers that were right
  playerCards: number;
  fading: number;
};

const counted = (s: ReportCardSet): StudySet => ({ _id: s.setId, category: s.category, flashcards: s.flashcardCount, questions: s.questionCount });

// Your sets, the most recently studied first (ISO dates sort as text), then by name.
export function studiedSets(card: ReportCard, when: When): StudiedSet[] {
  return card.sets
    .map((set) => {
      const stats = studySetStats(counted(set), set, when);
      const fading = fadingCount(counted(set), set, when);
      return { set, stats, status: studySetStatus(stats, fading, set.fadingFlashcards), playerCards: Object.values(set.questions).filter((q) => isPlayerCard(q)).length, fading };
    })
    .toSorted((a, b) => (b.set.lastAt ?? "").localeCompare(a.set.lastAt ?? "") || a.set.subtopic.localeCompare(b.set.subtopic));
}

export function overview(card: ReportCard, sets: readonly StudiedSet[]): Overview {
  const sum = (count: (s: StudiedSet) => number) => sets.reduce((n, s) => n + count(s), 0);
  const right = sum((s) => s.stats.right);
  const answers = right + sum((s) => s.stats.wrong);
  return {
    subjects: card.subjects,
    setsStarted: sets.length,
    flashcardsReviewed: sum((s) => s.stats.reviewed),
    answers,
    accuracy: answers ? right / answers : null,
    playerCards: sum((s) => s.playerCards),
    fading: sum((s) => s.fading),
  };
}

// Whether a set matches the search: every word typed, in its titles, in any case.
export function matchesSearch(s: StudiedSet, query: string): boolean {
  const text = `${s.set.subtopic} ${s.set.topic} ${s.set.category}`.toLocaleLowerCase();
  return query.toLocaleLowerCase().split(/\s+/).filter(Boolean).every((word) => text.includes(word));
}

// Where you stand on one of a set's questions, in its quiz report: a player card, one to retry (missed last time), both
// (a player card you miss stays one, a level down), or neither yet.
export type QuizStanding = { card: boolean; retry: boolean };
export const quizStanding = (q: QuestionProgress | undefined): QuizStanding => ({ card: isPlayerCard(q), retry: q?.missedOn != null });
// The report's totals: a question that's both counts in both, as its row shows both.
export function quizTotals(standings: readonly QuizStanding[]): { cards: number; retry: number; open: number } {
  return {
    cards: standings.filter((s) => s.card).length,
    retry: standings.filter((s) => s.retry).length,
    open: standings.filter((s) => !s.card && !s.retry).length,
  };
}

// Whether there's anything to reset in a set's quizzes: an answer recorded, something missed, or a quiz counted.
export const hasQuizRecord = (set: ReportCardSet): boolean =>
  set.quiz.started > 0 || Object.values(set.questions).some((q) => (q.right ?? 0) + (q.wrong ?? 0) > 0 || q.missedOn != null);

// The days you studied, as weeks (the report card's calendar): 53 of them, Monday to Sunday as the coach's days are,
// this week the last; or, for an earlier year, its weeks from the Monday on or before 1 January to the Sunday on or
// after 31 December. A day's square gets a step darker at each of these answers; null is a day after today, or outside
// the year.
export const STUDY_STEPS = [1, 10, 30, 60] as const;
export type StudyLevel = 0 | 1 | 2 | 3 | 4;
export type StudyCell = { day: Day; answers: number; level: StudyLevel } | null;
export type StudyMonth = { month: string; label: string; days: number; answers: number };
export type StudyCalendar = {
  weeks: StudyCell[][];
  months: { week: number; label: string }[]; // each month's short name, over the week its first day falls in
  daysStudied: number;
  answers: number;
  lastSevenDays: number; // days studied of the last 7, today among them (none in an earlier year)
  byMonth: StudyMonth[]; // the newest first, only months with a day studied
};

const WEEKS = 53;
const utc = (day: Day) => new Date(`${day}T00:00:00Z`);
const monthName = (day: Day, month: "short" | "long") => utc(day).toLocaleDateString("en", { month, ...(month === "long" ? { year: "numeric" } : {}), timeZone: "UTC" });

const mondayOf = (day: Day): Day => dayAfter(day, -((utc(day).getUTCDay() + 6) % 7));

export function studyCalendar(days: readonly StudyDay[], today: Day, year?: number): StudyCalendar {
  const answersOn = new Map(days.map((d) => [d.day, d.answers]));
  const [from, to] = year ? [`${year}-01-01`, `${year}-12-31`] : ["", today];
  const first = year ? mondayOf(from) : dayAfter(mondayOf(today), -7 * (WEEKS - 1));
  const count = year ? (utc(mondayOf(to)).getTime() - utc(first).getTime()) / (7 * 86_400_000) + 1 : WEEKS;
  const weeks = Array.from({ length: count }, (_, w) =>
    Array.from({ length: 7 }, (_, d): StudyCell => {
      const day = dayAfter(first, 7 * w + d);
      if (day > today || day < from || day > to) return null;
      const answers = answersOn.get(day) ?? 0;
      return { day, answers, level: STUDY_STEPS.filter((step) => answers >= step).length as StudyLevel };
    }),
  );
  const cells = weeks.flat().filter((cell): cell is NonNullable<StudyCell> => cell != null);
  const studied = cells.filter((cell) => cell.answers > 0);
  const months = weeks.flatMap((week, w) => week.filter((cell) => cell?.day.endsWith("-01")).map((cell) => ({ week: w, label: monthName(cell!.day, "short") })));
  const byMonth = new Map<string, StudyMonth>();
  for (const cell of studied.toReversed()) {
    const month = cell.day.slice(0, 7);
    const entry = byMonth.get(month) ?? { month, label: monthName(cell.day, "long"), days: 0, answers: 0 };
    byMonth.set(month, { ...entry, days: entry.days + 1, answers: entry.answers + cell.answers });
  }
  return {
    weeks,
    months,
    daysStudied: studied.length,
    answers: studied.reduce((sum, cell) => sum + cell.answers, 0),
    lastSevenDays: year ? 0 : studied.filter((cell) => cell.day > dayAfter(today, -7)).length,
    byMonth: [...byMonth.values()],
  };
}
