// The pickers for what you tell your coach, in their talk (Coach.tsx) and in Settings (the profile): the days they walk
// over, as checkboxes (any number of them), and a coach to choose, as radio buttons (one of four) (guide: forms). Each
// is a fieldset with its legend; the days look like the app's pills (Segmented's), the coaches are tiles with their
// face (face: how the caller draws it). Their shapes while your campus loads are here too, from the same classes.
import { useId } from "react";
import type { ReactNode } from "react";
import type { CoachPick } from "@retainlearn/core";
import { pillClass } from "#components/ui/Segmented.tsx";
import { cx } from "#utils/cx.ts";

// The week from Monday, as the days are kept (Sunday 0 to Saturday 6).
const WEEK: readonly (readonly [number, string, string])[] = [
  [1, "Mon", "Monday"],
  [2, "Tue", "Tuesday"],
  [3, "Wed", "Wednesday"],
  [4, "Thu", "Thursday"],
  [5, "Fri", "Friday"],
  [6, "Sat", "Saturday"],
  [0, "Sun", "Sunday"],
];
export const EVERY_DAY: readonly number[] = [0, 1, 2, 3, 4, 5, 6];

// A break: how many days (from today; they come again on the day after), as the replies say it.
export const BREAKS = [
  [3, "3 days"],
  [7, "A week"],
  [14, "Two weeks"],
] as const;

// legendClass: how the legend shows ("sr-only" where a row's title already says it).
export function DaysPicker({ legend, value, onChange, className, legendClass = "mb-2 text-xs font-semibold text-ink/65" }: { legend: string; value: readonly number[]; onChange: (days: number[]) => void; className?: string; legendClass?: string }) {
  return (
    <fieldset className={cx("min-w-0", className)}>
      <legend className={legendClass}>{legend}</legend>
      <div className="flex flex-wrap gap-1.5">
        {WEEK.map(([day, short, long]) => {
          const on = value.includes(day);
          return (
            <label key={day} className={pillClass(on)}>
              <input type="checkbox" className="sr-only" checked={on} onChange={() => onChange(on ? value.filter((d) => d !== day) : [...value, day].sort((a, b) => a - b))} />
              <span aria-hidden="true">{short}</span>
              <span className="sr-only">{long}</span>
            </label>
          );
        })}
      </div>
    </fieldset>
  );
}
export function DaysPickerSkeleton() {
  return (
    <div aria-hidden="true" className="flex flex-wrap gap-1.5">
      {WEEK.map(([day, short]) => (
        <span key={day} className="kit-skeleton rounded-full px-3 py-1.5 text-xs font-semibold whitespace-nowrap text-transparent">
          {short}
        </span>
      ))}
    </div>
  );
}

// The picked coach is marked by more than colour: a ring, and in forced colours the system's highlight.
const TILES = "grid grid-cols-2 gap-2 sm:grid-cols-4";
const TILE = "relative flex cursor-pointer flex-col items-center gap-1.5 rounded-2xl p-2.5 text-sm font-semibold has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-brand-ink";
const PICKED = "bg-surface text-ink shadow-sm ring-2 ring-brand-ink forced-color-adjust-none forced-colors:bg-[Highlight] forced-colors:text-[HighlightText]";

export function CoachChoices({ legend, choices, value, onChange, face }: { legend: string; choices: readonly CoachPick[]; value: string | null; onChange: (pick: CoachPick) => void; face: (pick: CoachPick) => ReactNode }) {
  const name = useId();
  return (
    <fieldset className="min-w-0">
      <legend className="sr-only">{legend}</legend>
      <div className={TILES}>
        {choices.map((pick) => {
          const on = pick.name === value;
          return (
            <label key={pick.name} className={cx(TILE, on ? PICKED : "bg-ink/[0.06] text-ink/80 hover:bg-ink/10")}>
              <input type="radio" name={name} className="sr-only" checked={on} onChange={() => onChange(pick)} />
              {face(pick)}
              {pick.name}
            </label>
          );
        })}
      </div>
    </fieldset>
  );
}
// Four tiles' shapes: a face's square and a name's line in each.
export function CoachChoicesSkeleton() {
  return (
    <div aria-hidden="true" className={TILES}>
      {[0, 1, 2, 3].map((i) => (
        <span key={i} className={cx(TILE, "cursor-default bg-ink/[0.06] text-transparent")}>
          <span className="kit-skeleton size-11 rounded-2xl" />
          <span className="kit-skeleton rounded">Riley</span>
        </span>
      ))}
    </div>
  );
}
