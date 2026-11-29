// The daily penalties (PLAN 5.7): five questions from a topic, the same for everyone that day, taken as a penalty
// shootout. A right answer in time is a goal, and a quicker one scores more; one try a day, in your own day. Ported
// from the prototype's screens/arena/Daily.jsx, its day now the player's (the prototype counted days in UTC while
// showing the local date).
import { seeded } from "./bots.ts";
import type { AnswerPick } from "./match.ts";
import type { Day } from "./types.ts";

// count: penalties a day. A goal is worth `goal`, plus up to `speed` the quicker it came. xp: for taking all five.
export const PENALTIES = { count: 5, goal: 60, speed: 40, xp: 20 } as const;
export const PENALTIES_MAX = PENALTIES.count * (PENALTIES.goal + PENALTIES.speed);

// Today's five from a topic's questions, the same for everyone: drawn by the day and the topic from the questions in
// one fixed order (by id), each with the order its answers are shown in (the right one, and the wrong ones by their
// number), the same for everyone too. Fewer when the topic has fewer.
export function todaysPenalties<Q extends { id: string; options: number }>(pool: readonly Q[], day: Day, key: string): { question: Q; order: Exclude<AnswerPick, null>[] }[] {
  const random = seeded(`${day}|${key}|penalties`);
  const left = pool.toSorted((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  const drawn: Q[] = [];
  while (drawn.length < PENALTIES.count && left.length) {
    const [question] = left.splice(Math.floor(random() * left.length), 1);
    if (question) drawn.push(question);
  }
  return drawn.map((question) => {
    // Shuffled: every answer drawn, in turn, from the ones not placed yet.
    const unplaced: Exclude<AnswerPick, null>[] = ["answer", ...Array.from({ length: question.options }, (_, i) => i)];
    const order: Exclude<AnswerPick, null>[] = [];
    while (unplaced.length) {
      const [pick] = unplaced.splice(Math.floor(random() * unplaced.length), 1);
      if (pick !== undefined) order.push(pick);
    }
    return { question, order };
  });
}

// A penalty's points: a goal (a right answer in time) is 60, plus up to 40 the quicker it came against the question's
// standard time. Extra time gives longer to answer, never more points.
export function penaltyPoints(right: boolean, ms: number, standardSeconds: number): number {
  if (!right) return 0;
  return PENALTIES.goal + Math.round(PENALTIES.speed * Math.max(0, 1 - ms / 1000 / standardSeconds));
}

// "Copy result": "RetainLearn daily penalties 2026-11-29 (JavaScript): 3/5 ⚽❌⚽⚽❌ 312 points", then the address.
export function penaltiesShareLine({ day, topic, goals, score, address }: { day: Day; topic: string; goals: readonly boolean[]; score: number; address: string }): string {
  const grid = goals.map((goal) => (goal ? "⚽" : "❌")).join("");
  return `RetainLearn daily penalties ${day} (${topic}): ${goals.filter(Boolean).length}/${goals.length} ${grid} ${score} points\n${address}`;
}
