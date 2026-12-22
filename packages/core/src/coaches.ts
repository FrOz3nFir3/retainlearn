// Your coach: the roster a coach is made from, and the days they walk over to you on your campus. Without a pick, your
// coach comes from your username (the client's coachFor), so it's the same every day; a pick is one you chose in the
// coach's talk. The server checks a pick against the roster, and the plan against these rules (CoachPatch).
import { weekdayOf } from "./days.ts";
import type { Day } from "./types.ts";

export const COACH_NAMES = ["Riley", "Sam", "Alex", "Jordan", "Casey", "Morgan", "Robin", "Kai", "Noor", "Priya", "Mateo", "Amara", "Kenji", "Zara", "Leo", "Ines", "Aisha", "Yuki", "Nia", "Omar", "Freya", "Ravi", "Lena", "Tomas"] as const;
// Which of the campus's characters a coach can be: never 2, which is you.
export const COACH_LOOKS = [0, 1, 3, 4, 5, 6, 7, 8, 9, 10, 11] as const;
export const COACH_TOPS = ["#F59E0B", "#14B8A6", "#F97066", "#8B5CF6", "#84CC16", "#0EA5E9", "#EC4899"] as const;
// A break: up to a month, from tomorrow.
export const BREAK_MAX_DAYS = 31;

// A coach you chose: a name and a top from the roster (the server refuses others), and a look.
export type CoachPick = { name: (typeof COACH_NAMES)[number]; look: number; top: (typeof COACH_TOPS)[number] };
// When the coach walks over: on these weekdays (Sunday 0 to Saturday 6; null: every day, []: never), and not before
// awayUntil, the day a break ends.
export type CoachPlan = { days: readonly number[] | null; awayUntil: Day | null };

// Whether your coach walks over to you today (on other days they wait at their office, and a tap still talks). No days
// kept, or none sent (a server from before plans, while a deploy is under way): every day.
export function coachVisits(plan: CoachPlan, today: Day): boolean {
  if (plan.awayUntil && today < plan.awayUntil) return false;
  return plan.days == null || plan.days.includes(weekdayOf(today));
}
