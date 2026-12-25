// What your coach tells you on your campus: one thing at a time, the most useful
// first, said once and never nagging, the way a game's morning announcement works (your idea, 2026-11-12). The first
// line is what the coach comes over and says; the rest are named one-tap options under it, all at once, never a line
// at a time behind "What else?" (few would tap it). With the stadium: the day's match, a match once the timetable's
// done, and training for fading cards. Plain TypeScript, tested in coach.test.ts.
import { COACH_LOOKS, COACH_NAMES, COACH_TOPS, TRAINING, coachVisits, dayAfter } from "@retainlearn/core";
import type { Campus, ClassMode, CoachPick, Day, Why } from "@retainlearn/core";
import type { IconName } from "#components/ui/Icon.tsx";
import { CLASS_KINDS, classPath, periodPath } from "#features/classes/modes.ts";
import { testOutHref } from "#features/paths/pathView.ts";
import { matchPeriodHref, trainingHref } from "#features/stadium/addresses.ts";
import { dayName, plural } from "#utils/format.ts";
import { setTitleOn } from "./subjects.ts";

// key: what the line is about, so the coach comes over only with something you haven't heard. act: its button, a
// page or a class (null: "Thanks"); a class's subject (category), or the stadium (place), so the 3D campus can walk
// you there first. more: a tour line's button, which moves on instead.
export type CoachAct = { label: string; to: string; category?: string; place?: "stadium" };
export type CoachLine = { key: string; text: string; act: CoachAct | null; chip: { label: string; icon: IconName }; more?: string };

// Your coach: a name, a look (which of the 3D campus's characters they are: never the one that's you, 2) and the colour
// of their training top, from the roster (core's coaches.ts). The one you picked in their talk, else one from your
// username, so every player has their own and it's the same coach every day (a coach is someone you come to know).
export type Coach = { name: CoachPick["name"]; top: CoachPick["top"]; variant: number };
export function coachFor(username: string | null | undefined, pick?: CoachPick | null): Coach {
  if (pick) return { name: pick.name, top: pick.top, variant: pick.look };
  let h = 7;
  for (const ch of String(username ?? "")) h = (h * 31 + ch.charCodeAt(0)) % 1000003;
  return { name: COACH_NAMES[h % COACH_NAMES.length] ?? "Riley", top: COACH_TOPS[Math.floor(h / 13) % COACH_TOPS.length] ?? "#F59E0B", variant: COACH_LOOKS[Math.floor(h / 7) % COACH_LOOKS.length] ?? 0 };
}

// Four coaches to choose from: each a different look, a new name and a top of their own (on the 2D campus a coach is
// their initial on their top), none of them the coach you have. random: Math.random, or a fixed one in tests.
export function coachChoices(current: Coach, random: () => number): CoachPick[] {
  const draw = <T,>(pool: T[]): T => pool.splice(Math.floor(random() * pool.length), 1)[0] as T;
  const looks = COACH_LOOKS.filter((look) => look !== current.variant);
  const names = COACH_NAMES.filter((name) => name !== current.name);
  const tops = COACH_TOPS.filter((top) => top !== current.top);
  return Array.from({ length: 4 }, () => ({ name: draw(names), look: draw(looks), top: draw(tops) }));
}

// The days your coach comes, in words, the week from Monday: "every day", "never", "weekdays", "weekends", or the days
// named ("Mondays and Wednesdays").
const WEEK = [1, 2, 3, 4, 5, 6, 0];
const WEEKDAYS = ["Sundays", "Mondays", "Tuesdays", "Wednesdays", "Thursdays", "Fridays", "Saturdays"];
export function daysSaid(days: readonly number[] | null): string {
  const on = WEEK.filter((d) => days === null || days.includes(d));
  if (on.length === 7) return "every day";
  if (!on.length) return "never";
  if (on.join() === "1,2,3,4,5") return "weekdays";
  if (on.join() === "6,0") return "weekends";
  return listed(on.map((d) => WEEKDAYS[d] ?? ""));
}

// The day your coach walks over again after a break: the first of your days from the day it ends (null: you have no
// days, so they don't walk over).
export function backOn(awayUntil: Day, days: readonly number[] | null): Day | null {
  return [0, 1, 2, 3, 4, 5, 6].map((n) => dayAfter(awayUntil, n)).find((day) => coachVisits({ days, awayUntil }, day)) ?? null;
}

// What the coach says to a change of plan: the days they come, a break (the day they come again, from your days) or
// back from one, or, as the coach you just picked, hello.
export type PlanChange = { days: number[] } | { awayUntil: Day | null } | { pick: CoachPick };
export function planSaid(change: PlanChange, days: readonly number[] | null = null): string {
  if ("pick" in change) return `Hi, I'm Coach ${change.pick.name}! Good to meet you.`;
  if ("awayUntil" in change) {
    if (!change.awayUntil) return "Welcome back! I'll come over as before.";
    const back = backOn(change.awayUntil, days);
    return `Enjoy the break! ${back ? `I'll come over again on ${dayName(back)}.` : "I'm at my office whenever you want me."} Your cards will fade a little; we'll win them back.`;
  }
  const said = daysSaid(change.days);
  if (said === "every day") return "Every day it is. See you tomorrow!";
  if (said === "never") return "I won't come over, then. Tap me at my office whenever you want me.";
  return `${capital(said)} it is. The other days I'm at my office: tap me any time.`;
}
// What they say instead when the change wasn't kept (offline, say): your plan is as it was.
export const PLAN_NOT_SAVED = "Hmm, that didn't go through. Check your connection, then try again.";

const listed = (parts: string[]) => (parts.length > 1 ? `${parts.slice(0, -1).join(", ")} and ${parts.at(-1)}` : (parts[0] ?? ""));
const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const ICON: Record<ClassMode, IconName> = { review: "review", quiz: "quiz", reviewMissed: "focus", retryMissed: "focus" };
const MINUTES: Record<ClassMode, number> = { review: 5, quiz: 3, reviewMissed: 4, retryMissed: 3 };

// Why a period is on today, in the coach's words.
export function whySaid(why: Why, category: string | undefined): string {
  switch (why.kind) {
    case "missed":
      return `${why.n === 1 ? "Something you missed is" : `${why.n} things you missed are`} due back.`;
    case "fading":
      return `${why.n === 1 ? "One of its player cards is" : `${why.n} of its player cards are`} fading.`;
    case "fadingFlashcards":
      return "A few of its flashcards are fading.";
    case "cold":
      return `You haven't been in for ${plural(why.n, "day")}.`;
    case "continue":
      return `You're ${why.n} of ${why.of} flashcards in.`;
    case "new":
      return `You haven't started ${category ?? "it"} yet.`;
    case "path":
      return `It's step ${why.n} of your ${why.title} path.`;
    case "stadium":
      return "";
  }
}

// The first time on your campus: who the coach is and how it all works, in three lines, before today's news.
const tour = (name: string): CoachLine[] => [
  { key: "tour:1", text: `Hi, I'm Coach ${name}! This is your campus: every subject you study is a building here, and it warms up as you learn.`, act: null, chip: { label: "The tour", icon: "sparkle" }, more: "Next" },
  { key: "tour:2", text: "You learn in short classes, about five minutes each: flashcards to recall, then a quiz. Every question you get right becomes a player card.", act: null, chip: { label: "The tour", icon: "sparkle" }, more: "Next" },
  { key: "tour:3", text: "Your cards play matches in the stadium. Each day I'll come and tell you what's on your timetable, and you can tap me any time.", act: null, chip: { label: "The tour", icon: "sparkle" }, more: "What's on today?" },
];

// The timetable's next period, in the coach's words, with its button: a class, or the day's match.
function periodLine(p: Campus["timetable"][number], i: number, campus: Campus): CoachLine {
  const opener = i === 0 ? "First up today" : "Next on your timetable";
  if (p.kind === "match") {
    return p.mode === "match"
      ? {
          key: `period:${i}:${p.arena}:match`,
          text: `${opener}: a match in the stadium, on ${p.topic}. Your player cards against a bot, about 5 minutes.`,
          act: { label: "To the stadium", to: matchPeriodHref(p) },
          chip: { label: "Next period: a match", icon: "swords" },
        }
      : {
          key: `period:${i}:${p.arena}:penalties`,
          text: `${opener}: Daily penalties on ${p.topic}. Five kicks, about 2 minutes.`,
          act: { label: "Take them", to: matchPeriodHref(p) },
          chip: { label: "Next period: Daily penalties", icon: "calendar" },
        };
  }
  return {
    key: `period:${i}:${p.setId}:${p.mode}`,
    text: `${opener}: ${p.set ? setTitleOn(p.set, campus) : "a study set"}, in ${p.set?.category ?? "your subjects"}. ${whySaid(p.why, p.set?.category)} ${CLASS_KINDS[p.mode].label}, about ${MINUTES[p.mode]} minutes.`,
    act: { label: "Let's go", to: periodPath(p), category: p.set?.category },
    chip: { label: `Next: ${p.set ? setTitleOn(p.set, campus) : "a class"}`, icon: ICON[p.mode] },
  };
}

// A class left halfway today, as its address carries it on: its round, a mixed quiz, the fading flashcards, or a step
// of the path you follow (a step's picked flashcards, or testing out of it), when it's the path's current step, on that
// set: the class's key doesn't say which step. One of picked items (a retry, say) isn't offered: its items are named in
// its own address.
const carryOnPath = (left: NonNullable<Campus["player"]["classLeft"]>, mode: ClassMode, path: Campus["player"]["path"]): string | null => {
  const round = left.key.split(":")[1] ?? "";
  if (round === "mix") return `${classPath(left.setId, mode)}?mix=1`;
  if (round === "due") return `${classPath(left.setId, mode)}?due=1`;
  const current = path?.current?.setId === left.setId ? path.current : null;
  if (round === "step") return current?.step ? periodPath({ setId: left.setId, mode, step: current.step }) : null;
  if (round === "testout") return path && current ? testOutHref(path._id, left.setId, current.stepId) : null;
  return /^\d+$/.test(round) ? `${classPath(left.setId, mode)}?round=${round}` : null;
};

export function coachLines(campus: Campus, username: string | null | undefined): CoachLine[] {
  const { player, timetable, subjects, fading, day } = campus;
  const lines: CoachLine[] = player.coach.toured ? [] : tour(coachFor(username, player.coach.pick).name);
  const tourLength = lines.length;
  const nextIndex = timetable.findIndex((p) => !p.done);
  const nextPeriod = timetable[nextIndex];
  const next: CoachLine | null = nextPeriod ? periodLine(nextPeriod, nextIndex, campus) : null;
  const fadingCount = fading.reduce((n, f) => n + f.count, 0);

  // Back after days away: what changed, without shaming, and the easiest way back in. The cards that started fading are
  // the ones since your last class (the campus counts them), not every fading one.
  if (player.away) {
    const cold = subjects.filter((s) => s.status === "cold").length;
    const { faded } = player.away;
    const changed = [cold && `${plural(cold, "building")} went cold`, faded && `${plural(faded, "player card")} started fading`].filter((x): x is string => !!x);
    const streak = player.away.endedStreak > 0 ? `Your ${player.away.endedStreak}-day streak ended, but one class today starts a new one.` : player.streak.count > 0 ? "A streak freeze kept your streak safe." : "";
    lines.push({
      key: `welcome:${player.away.days}`,
      text: `Welcome back! You were away ${plural(player.away.days, "day")}. ${changed.length ? `${capital(listed(changed))}. ` : ""}${streak}`.trim(),
      act: next?.act ? { ...next.act, label: "Ease back in" } : null,
      chip: { label: "Ease back in", icon: "sparkle" },
    });
  }

  // A class you left halfway today.
  const left = player.classLeft;
  if (left && left.day === day && left.mode && (left.mode === "review" || left.mode === "quiz") && left.of && (left.index ?? 0) > 0 && (left.index ?? 0) < left.of) {
    const to = carryOnPath(left, left.mode, player.path);
    if (to) {
      const where = left.mode === "quiz" ? `${left.index} of ${left.of} answered` : `flashcard ${(left.index ?? 0) + 1} of ${left.of}`;
      lines.push({
        key: `left:${left.key}`,
        text: `You left ${left.subtopic ?? "a class"} halfway, at ${where}. Pick it up where you were?`,
        act: { label: "Carry on", to, category: left.category ?? undefined },
        chip: { label: `Carry on: ${left.subtopic ?? "your class"}`, icon: ICON[left.mode] },
      });
    }
  }

  // Today's timetable: its next period, or the bell once it's all done.
  if (next) lines.push(next);
  else if (timetable.length)
    lines.push({ key: "timetable-done", text: "That's today's timetable done, and the bell's rung. Anything more today is a bonus.", act: { label: "Play a match", to: "/stadium" }, chip: { label: "Play a match", icon: "swords" } });

  // Fading player cards: training in the stadium wins them back, straight away in the topic with the most (the stadium,
  // where today's count came before topics were kept). A session trains up to 10 of that topic's, so the chip says how
  // many of them it brings back, never more.
  if (fadingCount) {
    const top = fading.toSorted((a, b) => b.count - a.count)[0];
    const session = Math.min(TRAINING.cards, top?.topic ? top.count : fadingCount);
    const capped = session === TRAINING.cards && fadingCount > session;
    lines.push({
      key: `fading:${fadingCount}`,
      text: `${fadingCount === 1 ? "One of your player cards is" : `${fadingCount} of your player cards are`} fading${top?.topic && fading.length > 1 ? `, most in ${top.topic}` : ""}. ${capped ? `A training session in the stadium brings back ${session} at a time, the longest-forgotten first.` : "A training session in the stadium gets them back to full strength."}`,
      act: { label: "Train them", to: top?.topic ? trainingHref({ subject: top.category, topic: top.topic }) : "/stadium", place: "stadium" },
      chip: { label: session < fadingCount ? `Train ${session} of ${fadingCount} fading cards` : `Train ${plural(fadingCount, "fading card")}`, icon: "clock" },
    });
  }

  // Nothing to do: once you've started studying, that's every card fresh and nothing due, which deserves saying.
  if (lines.length === tourLength)
    lines.push(
      subjects.some((s) => s.started > 0)
        ? { key: "fresh", text: "All your cards are fresh and nothing's due. Good work! Pick something new, or play a match in the stadium.", act: { label: "Browse subjects", to: "/subjects" }, chip: { label: "Browse subjects", icon: "layers" } }
        : { key: "quiet", text: "All quiet today. Pick a subject to study, or play a match in the stadium.", act: { label: "Browse subjects", to: "/subjects" }, chip: { label: "Browse subjects", icon: "layers" } },
    );
  // Always one of the options: how you're doing, on your report card.
  lines.push({ key: "report", text: "Your report card: how you're doing overall.", act: { label: "Report card", to: "/report-card" }, chip: { label: "Report card", icon: "report" } });
  return lines;
}

// Whether the coach has news: a first line you haven't been told today.
export const isNews = (heard: string | null, today: Day, headline: string | undefined): boolean => !!headline && heard !== `${today}|${headline}`;
