// The days you studied, on the report card: a year's calendar, a square a day, darker the more you answered that day,
// this week at the right. A narrow screen starts scrolled to it, with the older weeks to its left: the weeks run newest
// first in a reversed row, so the row's start is at the right, and that's where its scrolling starts, with no script.
// Pointing at a day, or tapping it, says what you did that day under it. To a screen reader or a keyboard the
// calendar is a picture: the same days come by month in a table, behind "Days by month" (a native disclosure).
import { useMemo, useState } from "react";
import type { Day, StudyDay } from "@retainlearn/core";
import { cx } from "#utils/cx.ts";
import { plural } from "#utils/format.ts";
import { STUDY_DAY_CLASS, STUDY_HINT, STUDY_LEVEL_CLASS, STUDY_MONTHS_LABEL, STUDY_WEEKS_HEIGHT, StudyDaysFrame, studyMonthsLabelClass } from "./ReportCardSkeleton.tsx";
import { studyCalendar } from "./reportCardStats.ts";
import type { StudyCalendar, StudyCell, StudyMonth } from "./reportCardStats.ts";

type Studied = NonNullable<StudyCell>;
const longDay = (day: Day) => new Date(`${day}T00:00:00Z`).toLocaleDateString("en", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" });

export function StudyDays({ days, today }: { days: StudyDay[]; today: Day }) {
  const calendar = useMemo(() => studyCalendar(days, today), [days, today]);
  const [picked, setPicked] = useState<Studied | null>(null);
  const summary = calendar.daysStudied ? `${plural(calendar.daysStudied, "day")} in the last year, ${calendar.lastSevenDays} of the last 7.` : "A class today fills in today's square.";
  return (
    <StudyDaysFrame
      summary={summary}
      weeks={<Weeks calendar={calendar} picked={picked?.day ?? null} onPick={setPicked} />}
      readout={picked ? `${longDay(picked.day)}: ${picked.answers ? plural(picked.answers, "answer") : "nothing studied"}` : STUDY_HINT}
      months={<ByMonth months={calendar.byMonth} />}
    />
  );
}

function Weeks({ calendar, picked, onPick }: { calendar: StudyCalendar; picked: Day | null; onPick: (cell: Studied) => void }) {
  const cells = useMemo(() => new Map(calendar.weeks.flat().flatMap((cell) => (cell ? [[cell.day, cell] as const] : []))), [calendar]);
  const labels = new Map(calendar.months.map((m) => [m.week, m.label]));
  // One listener for every day (pointing, and a tap or click): the day is on the square.
  const pick = (target: EventTarget) => {
    const day = target instanceof Element ? target.closest("[data-day]")?.getAttribute("data-day") : null;
    const cell = day ? cells.get(day) : undefined;
    if (cell) onPick(cell);
  };
  return (
    <div
      aria-hidden="true"
      data-study-weeks
      className={cx("flex max-w-full min-w-0 flex-row-reverse gap-0.75 overflow-x-auto", STUDY_WEEKS_HEIGHT)}
      onPointerOver={(e) => pick(e.target)}
      onClick={(e) => pick(e.target)}
    >
      {calendar.weeks.toReversed().map((week, i) => {
        const w = calendar.weeks.length - 1 - i;
        return (
          <div key={w} className="flex shrink-0 flex-col">
            <span className="h-4 w-3 text-[0.625rem] leading-4 whitespace-nowrap text-ink/65">{labels.get(w)}</span>
            <div className="mt-1 grid grid-rows-7 gap-0.75">
              {week.map((cell, d) =>
                cell ? (
                  <span
                    key={d}
                    data-day={cell.day}
                    data-level={cell.level}
                    className={cx(STUDY_DAY_CLASS, STUDY_LEVEL_CLASS[cell.level], "hover:ring-2 hover:ring-brand-ink", cell.day === picked && "ring-2 ring-brand-ink")}
                  />
                ) : (
                  <span key={d} className={STUDY_DAY_CLASS} />
                ),
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
}

// The months you studied in, the newest first (guide: responsive-table: a caption, and headers for columns and rows).
function ByMonth({ months }: { months: StudyMonth[] }) {
  return (
    <details className="mt-3">
      <summary className={studyMonthsLabelClass}>{STUDY_MONTHS_LABEL}</summary>
      {months.length ? (
        <table className="mt-2 w-full max-w-md text-sm">
          <caption className="sr-only">Days you studied, by month</caption>
          <thead className="text-xs text-ink/65">
            <tr>
              <th scope="col" className="py-1 text-left font-semibold">
                Month
              </th>
              <th scope="col" className="py-1 text-right font-semibold">
                Days
              </th>
              <th scope="col" className="py-1 text-right font-semibold">
                Answers
              </th>
            </tr>
          </thead>
          <tbody>
            {months.map((m) => (
              <tr key={m.month} className="border-t border-ink/7">
                <th scope="row" className="py-1.5 text-left font-normal">
                  {m.label}
                </th>
                <td className="py-1.5 text-right tabular-nums">{m.days}</td>
                <td className="py-1.5 text-right tabular-nums">{m.answers.toLocaleString("en")}</td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <p className="mt-2 text-sm text-ink/65">No days studied yet.</p>
      )}
    </details>
  );
}
