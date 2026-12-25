// The report card's skeleton: loaded with the app, so the route shows it the moment the report card is
// opened, before its own code arrives, and the report card shows it while its data loads. Built from the report card's
// real frame: the overview's tiles with their labels (each value, and the notes most report cards have, to come), the
// study sets' heading, and rows in a set row's shape. The frame's pieces the report card shares with it are here (the
// tiles, the overview, the sets' heading), so the two can't drift.
import type { ReactNode } from "react";
import { buttonClass } from "#components/ui/Button.tsx";
import { cardClass } from "#components/ui/Card.tsx";
import { Chip } from "#components/ui/Chip.tsx";
import { Icon } from "#components/ui/Icon.tsx";
import type { IconName } from "#components/ui/Icon.tsx";
import { Page } from "#components/ui/Page.tsx";
import { Loading, SkeletonBlock, SkeletonText } from "#components/ui/Skeleton.tsx";
import { cx } from "#utils/cx.ts";

// The overview's tiles, in order. noted: a tile most report cards show a note under (the skeleton keeps its room).
export const OVERVIEW = [
  { key: "subjects", icon: "building", label: "Subjects on your campus" },
  { key: "sets", icon: "layers", label: "Study sets started" },
  { key: "flashcards", icon: "review", label: "Flashcards reviewed" },
  { key: "accuracy", icon: "quiz", label: "Quiz accuracy", noted: true },
  { key: "cards", icon: "cards", label: "Player cards", noted: true },
  { key: "trophies", icon: "trophy", label: "Trophies" },
  { key: "streak", icon: "flame", label: "Streak" },
  { key: "level", icon: "bolt", label: "Level", noted: true },
] as const satisfies readonly { key: string; icon: IconName; label: string; noted?: true }[];
export type TileKey = (typeof OVERVIEW)[number]["key"];
export type TileValue = { value: ReactNode; note?: ReactNode; warn?: boolean };

// The overview: a label and its value, so a description list. Columns as many as fit, with no breakpoints. Each tile
// shares its row's three tracks (label, value, note: a subgrid), so the values line up even where a label wraps.
export function Overview({ values }: { values: Record<TileKey, TileValue> }) {
  return (
    <section aria-label="Overview">
      <dl className="grid grid-cols-[repeat(auto-fill,minmax(10rem,1fr))] gap-3">
        {OVERVIEW.map((tile) => {
          const { value, note, warn } = values[tile.key];
          return (
            <div key={tile.key} className="row-span-3 grid grid-rows-subgrid gap-y-1 rounded-2xl border border-ink/7 bg-surface p-3.5">
              <dt className="flex items-start gap-2 text-xs text-ink/65">
                <Icon name={tile.icon} className="size-4 shrink-0 text-brand-ink" />
                {tile.label}
              </dt>
              <dd className="font-display text-2xl font-semibold tabular-nums">{value}</dd>
              {note && <dd className={warn ? "text-xs font-semibold text-orange-ink" : "text-xs text-ink/65"}>{note}</dd>}
            </div>
          );
        })}
      </dl>
    </section>
  );
}

// The days you studied (StudyDays): the heading and the frame round the calendar (the weekdays down its side, the key
// under it, and the way to the months' table), here so the skeleton has the same; the summary, the weeks, the line
// saying the day pointed at, and the months' table come in. views: the earlier years to pick, if any, on the heading's
// line (under it on a narrow screen). title: "Days you studied" unless it's someone else's. A day's square, by how much you answered that day
// (studyCalendar's levels): the kit's study steps, one hue, stronger for more, from an empty square.
export const STUDY_LEVEL_CLASS = ["bg-study-0", "bg-study-1", "bg-study-2", "bg-study-3", "bg-study-4"] as const;
export const STUDY_DAY_CLASS = "size-3 rounded-[3px]";
// The weeks' height: a month's name (1rem, then 0.25rem), then 7 days of 0.75rem with 3px between them.
export const STUDY_WEEKS_HEIGHT = "h-[calc(1.25rem+7*0.75rem+6*3px)]";
export const STUDY_HINT = "Point at a day, or tap it, to see it.";
const STUDY_ROWS = ["Mon", "", "Wed", "", "Fri", "", ""];

type FrameProps = { title?: string; summary: ReactNode; weeks: ReactNode; readout: ReactNode; months: ReactNode; views?: ReactNode };
export function StudyDaysFrame({ title = "Days you studied", summary, weeks, readout, months, views }: FrameProps) {
  return (
    <section aria-labelledby="days-title" className="mt-8">
      <div className="flex flex-wrap items-end justify-between gap-x-4 gap-y-2">
        <div className="min-w-0">
          <h2 id="days-title" className="font-display text-xl font-semibold">
            {title}
          </h2>
          <p className="text-sm text-pretty text-ink/65">{summary}</p>
        </div>
        {views}
      </div>
      <div className="mt-3 rounded-2xl border border-ink/7 bg-surface p-4">
        <div className="flex gap-2">
          <div aria-hidden="true" className="grid shrink-0 grid-rows-7 gap-0.75 pt-5 text-[0.625rem] leading-3 text-ink/65">
            {STUDY_ROWS.map((label, i) => (
              <span key={i}>{label}</span>
            ))}
          </div>
          {weeks}
        </div>
        <div aria-hidden="true" className="mt-3 flex flex-wrap items-center justify-between gap-x-4 gap-y-2 text-xs text-ink/65">
          <p>{readout}</p>
          <p className="flex items-center gap-1">
            Less
            {STUDY_LEVEL_CLASS.map((level) => (
              <span key={level} className={cx(STUDY_DAY_CLASS, level)} />
            ))}
            More
          </p>
        </div>
        {months}
      </div>
    </section>
  );
}
export const STUDY_MONTHS_LABEL = "Days by month";
export const studyMonthsLabelClass = "cursor-pointer text-sm font-semibold text-brand-ink hover:underline";

// The study sets' heading, with the search beside it (or its placeholder).
export function StudySetsHeading({ search }: { search: ReactNode }) {
  return (
    <div className="mb-3 flex flex-wrap items-end justify-between gap-3">
      <div>
        <h2 id="sets-title" className="font-display text-xl font-semibold">
          Your study sets
        </h2>
        <p className="text-sm text-pretty text-ink/65">Flashcard review and quiz results for every set you've started.</p>
      </div>
      {search}
    </div>
  );
}

const coming = Object.fromEntries(
  OVERVIEW.map((tile) => [tile.key, { value: <SkeletonText className="w-12" />, note: "noted" in tile ? <SkeletonText className="w-16" /> : undefined }]),
) as Record<TileKey, TileValue>;

export function ReportCardSkeleton() {
  return (
    <Page title="Report card" eyebrow="Your progress" back={false}>
      <Loading label="Loading your report card">
        <Overview values={coming} />
        <StudyDaysFrame
          summary={<SkeletonText className="w-64" />}
          weeks={<SkeletonBlock className={cx("w-[calc(53*0.75rem+52*3px)] max-w-full rounded-md", STUDY_WEEKS_HEIGHT)} />}
          readout={STUDY_HINT}
          months={<p className={cx("mt-3", studyMonthsLabelClass)}>{STUDY_MONTHS_LABEL}</p>}
        />
        <div className="mt-8">
          <StudySetsHeading search={<SkeletonBlock className="h-10 w-full rounded-xl sm:w-72" />} />
          <div className="space-y-3">
            {[0, 1].map((i) => (
              <SetRowSkeleton key={i} />
            ))}
          </div>
        </div>
      </Loading>
    </Page>
  );
}

// A set's row: its titles, chips, two measures and the quiz report's button as placeholders, in their places.
function SetRowSkeleton() {
  return (
    <div className={cx("@container", cardClass)}>
      <div className="flex flex-wrap items-start gap-x-3 gap-y-2">
        <div className="min-w-0 flex-1 basis-56">
          <p className="font-semibold">
            <SkeletonText className="w-48" />
          </p>
          <p className="text-xs">
            <SkeletonText className="w-36" />
          </p>
        </div>
        <div className="flex flex-wrap gap-1.5">
          <Chip>
            <SkeletonText className="w-14" />
          </Chip>
          <Chip>
            <SkeletonText className="w-20" />
          </Chip>
        </div>
      </div>
      <div className="mt-3 grid gap-3 @lg:grid-cols-2">
        {[0, 1].map((i) => (
          <div key={i}>
            <p className="mb-1 text-xs">
              <SkeletonText className="w-full" />
            </p>
            <SkeletonBlock className="h-1.5 rounded-full" />
          </div>
        ))}
      </div>
      <div className="mt-3 flex justify-end">
        <span className={buttonClass("quiet", "sm")}>
          <SkeletonText className="w-20" />
        </span>
      </div>
    </div>
  );
}
