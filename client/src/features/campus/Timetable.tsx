// Today's timetable: the day's classes, picked across your subjects (packages/core
// timetable.ts), then a match in the stadium. Its periods and the last bell are buttons in a row (a toolbar: one tab
// stop, arrow keys between them; guide: toolbar), each saying what it is; the box under them shows the one pressed, up
// next to start with. A class's Start opens it, and it comes back here after; the match's opens the stadium (or today's
// penalties, once a day). The last bell: your streak, and the bonus for finishing them all. A section of the 2D campus,
// or on the 3D campus a slim bar over the world (look "slim"), its buttons by its heading.
import { useId, useState } from "react";
import type { KeyboardEvent } from "react";
import { Link } from "react-router-dom";
import { XP } from "@retainlearn/core";
import type { Campus, ClassMode, Why } from "@retainlearn/core";
import { buttonClass } from "#components/ui/Button.tsx";
import { Icon } from "#components/ui/Icon.tsx";
import type { IconName } from "#components/ui/Icon.tsx";
import { CLASS_KINDS, periodPath } from "#features/classes/modes.ts";
import { matchPeriodHref } from "#features/stadium/addresses.ts";
import { cx } from "#utils/cx.ts";
import { plural } from "#utils/format.ts";
import { TIMETABLE_LOOK, TimetableSection } from "./CampusSkeleton.tsx";
import type { TimetableLook } from "./CampusSkeleton.tsx";
import { setTitleOn } from "./subjects.ts";

const nativeFocusgroup = typeof HTMLElement !== "undefined" && "focusGroup" in HTMLElement.prototype;
const ORDINAL = ["1st period", "2nd period", "3rd period"];
const ICON: Record<ClassMode, IconName> = { review: "review", quiz: "quiz", reviewMissed: "focus", retryMissed: "focus" };
const MINUTES: Record<ClassMode, number> = { review: 5, quiz: 3, reviewMissed: 5, retryMissed: 3 };
const ordinal = (i: number) => ORDINAL[i] ?? `Period ${i + 1}`;

// Why a period is on today, in a few words.
function whyText(why: Why): string {
  switch (why.kind) {
    case "missed":
      return `${why.n} missed, due back`;
    case "fading":
      return `${plural(why.n, "player card")} fading`;
    case "fadingFlashcards":
      return `Keep ${plural(why.n, "flashcard")} fresh`;
    case "cold":
      return `${plural(why.n, "day")} since you studied it`;
    case "continue":
      return `${why.n} of ${why.of} flashcards so far`;
    case "new":
      return "Not started yet";
    case "path":
      return `Your path, step ${why.n}`;
    case "stadium":
      return "The day ends in the stadium";
  }
}

type Period = Campus["timetable"][number];
const titleOf = (p: Period, campus: Campus) => (p.kind === "class" ? (p.set ? setTitleOn(p.set, campus) : "Study set") : p.mode === "match" ? "Match" : "Daily penalties");
const iconOf = (p: Period): IconName => (p.kind === "class" ? ICON[p.mode] : p.mode === "match" ? "swords" : "calendar");
const hrefOf = (p: Period) => (p.kind === "class" ? periodPath(p) : matchPeriodHref(p));
// What it is and how long it takes: a class's kind, or the match's topic.
const kindOf = (p: Period) => (p.kind === "class" ? `${CLASS_KINDS[p.mode].label}, about ${MINUTES[p.mode]} min` : `${p.topic}, about ${p.mode === "match" ? 5 : 2} min`);
const whyOf = (p: Period) =>
  p.kind === "class" ? whyText(p.why) : p.mode === "match" ? "Your player cards against a bot" : "Five penalties, the same for everyone today";

// onStart: what a period's Start does instead of opening its page at once (the 3D campus walks you to its building, or
// the stadium, first); busy: a Start is under way, so no other. ringing: the last bell rings on the 2D campus
// (Campus.tsx), so the heading's bell swings.
type Props = { campus: Campus; look?: TimetableLook; onStart?: (period: Period, to: string) => void; busy?: boolean; ringing?: boolean };
export function Timetable({ campus, look = "page", onStart, busy = false, ringing = false }: Props) {
  const periods = campus.timetable;
  const { count: streak, keptToday } = campus.player.streak;
  const boxId = useId();
  const shape = TIMETABLE_LOOK[look];
  const next = periods.findIndex((p) => !p.done);
  const done = periods.filter((p) => p.done).length;
  const allDone = periods.length > 0 && next < 0;
  const bell = periods.length; // the last bell, after the periods
  // The one tapped, for the timetable as it stood: once a period is done (or a new day's is drawn up), the box goes back
  // to what's up next.
  const day = `${campus.day}|${periods.map((p) => `${p.kind === "class" ? p.setId : p.arena}:${p.mode}:${p.done ? 1 : 0}`).join("|")}`;
  const [picked, setPicked] = useState<{ day: string; i: number } | null>(null);
  const shown = picked?.day === day ? picked.i : next >= 0 ? next : bell;
  const [tabStop, setTabStop] = useState<number | null>(null); // the fallback's roving tab stop

  // No periods: no subject yet, or nothing due in them today (everything reviewed, nothing missed or fading yet).
  if (!periods.length) {
    return (
      <TimetableSection look={look}>
        <p className="rounded-2xl bg-brand/6 p-3 text-sm text-pretty text-ink/65">
          {campus.subjects.length
            ? `Nothing's due today: you're up to date in your subjects. Any class you take ${keptToday ? "today is extra" : "today keeps your streak"}.`
            : "Your timetable starts with your first subject: each day it picks two classes for you, across your subjects."}
        </p>
      </TimetableSection>
    );
  }

  const dots = [
    ...periods.map((p, i) => ({
      label: `${ordinal(i)}: ${titleOf(p, campus)}, ${p.kind === "class" ? CLASS_KINDS[p.mode].label : `in ${p.topic}`}${p.done ? ", done" : i === next ? ", up next" : ""}`,
      icon: (p.done ? "check" : iconOf(p)) as IconName,
      tone: p.done ? "bg-brand text-white" : i === next ? "bg-surface text-brand-ink ring-2 ring-brand ring-inset" : "bg-ink/6 text-ink/65",
    })),
    {
      label: allDone ? "Last bell: rung" : "Last bell: your streak, and the bonus for finishing",
      icon: (allDone ? "gift" : "bell") as IconName,
      tone: allDone ? "bg-bell text-night" : "bg-ink/6 text-ink/65",
    },
  ];
  const stop = Math.min(tabStop ?? shown, dots.length - 1); // the timetable may have changed since (a new day)
  // Without the browser's focusgroup: arrow keys, Home and End move between the buttons, wrapping at the ends.
  const onKey = (e: KeyboardEvent<HTMLDivElement>) => {
    const buttons = [...e.currentTarget.querySelectorAll<HTMLButtonElement>("button")];
    const at = buttons.indexOf(document.activeElement as HTMLButtonElement);
    const step = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0;
    const to = e.key === "Home" ? 0 : e.key === "End" ? buttons.length - 1 : step ? (at + step + buttons.length) % buttons.length : -1;
    if (at < 0 || to < 0) return;
    e.preventDefault();
    buttons[to]?.focus();
  };

  // The period buttons: their own row on the page, beside the heading in the slim bar (where a tooltip names each).
  const toolbar = (
    <div
      role="toolbar"
      aria-label="Today's periods, and the last bell"
      aria-controls={boxId}
      {...({ focusgroup: "toolbar wrap" } as Record<string, string>)}
      onKeyDown={nativeFocusgroup ? undefined : onKey}
      className={shape.dots}
    >
      {dots.map((dot, i) => (
        <button
          key={i}
          type="button"
          aria-pressed={shown === i}
          aria-label={dot.label}
          title={look === "slim" ? dot.label : undefined}
          tabIndex={nativeFocusgroup ? undefined : i === stop ? 0 : -1}
          onFocus={() => setTabStop(i)}
          onClick={() => setPicked({ day, i })}
          className={cx(
            "relative grid shrink-0 place-items-center rounded-full transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-ink",
            "aria-pressed:after:absolute aria-pressed:after:-bottom-1.75 aria-pressed:after:left-1/2 aria-pressed:after:h-0.75 aria-pressed:after:w-3.5 aria-pressed:after:-translate-x-1/2 aria-pressed:after:rounded-full aria-pressed:after:bg-brand",
            shape.dot,
            dot.tone,
          )}
        >
          <Icon name={dot.icon} className="size-3.5" />
        </button>
      ))}
    </div>
  );

  const p = periods[shown];
  const state = p ? (p.done ? "Done" : shown === next ? "Up next" : "Later today") : null;
  return (
    <TimetableSection look={look} count={`${done} of ${periods.length} done`} dots={look === "slim" ? toolbar : undefined} ringing={ringing}>
      {look === "page" && toolbar}
      <div id={boxId} className={shape.box}>
        {p ? (
          <>
            <div className={shape.text}>
              <p className="text-[11px] font-semibold">
                <span className={p.done ? "text-mint-ink" : shown === next ? "text-brand-ink" : "text-ink/65"}>{state}</span>
                <span className="text-ink/65"> · {ordinal(shown)}</span>
              </p>
              <p className={cx("text-sm leading-snug font-semibold", shape.line)}>{titleOf(p, campus)}</p>
              <p className="flex items-center gap-1 text-xs text-ink/65">
                <Icon name="clock" className="size-3.5 shrink-0" />
                <span className={shape.line}>{kindOf(p)}</span>
              </p>
              <p className={cx("mt-0.5 text-[11px] font-semibold text-bell-ink", shape.line)}>Why: {whyOf(p)}</p>
            </div>
            {p.kind === "match" && p.mode === "penalties" && p.done ? (
              // The daily penalties are once a day.
              <span className="flex shrink-0 items-center gap-1 text-xs font-semibold text-mint-ink">
                <Icon name="check" className="size-4" /> Done for today
              </span>
            ) : (
              <Link
                to={hrefOf(p)}
                state={{ returnTo: "/" }}
                aria-disabled={busy || undefined}
                onClick={(e) => {
                  // The 3D campus walks you to a class's building first, or to the stadium for the match's.
                  if (!onStart || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return; // a new tab: as it is
                  e.preventDefault();
                  if (!busy) onStart(p, hrefOf(p));
                }}
                className={cx(buttonClass(p.done ? "quiet" : "primary"), "shrink-0 aria-disabled:cursor-wait aria-disabled:opacity-60")}
              >
                <Icon name={iconOf(p)} className="size-4" />
                {p.done ? "Go again" : "Start"}
              </Link>
            )}
          </>
        ) : (
          <div className="min-w-0 flex-1">
            <p className="text-[11px] font-semibold text-bell-ink">Last bell</p>
            <p className="text-sm leading-snug font-semibold">{allDone ? "All done, and the bell's rung" : keptToday ? `Streak kept: ${plural(streak, "day")}` : "Any period keeps your streak"}</p>
            <p className="text-xs text-pretty text-ink/65">
              {allDone
                ? `That earned you ${XP.timetableDone} bonus XP. See you tomorrow: anything more today is extra.`
                : `${keptToday ? "" : streak ? `That makes ${plural(streak + 1, "day")} in a row. ` : "One today starts a streak. "}${periods.length === 1 ? "Finish today's timetable" : `Finish all ${periods.length}`} and the bell rings: ${XP.timetableDone} bonus XP.`}
            </p>
          </div>
        )}
      </div>
    </TimetableSection>
  );
}
