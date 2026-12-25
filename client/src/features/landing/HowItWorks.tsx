// "How it works" on the home page: the loop that keeps the promise, as the three steps it is, in order, each beside a
// piece of the screen where it happens. They follow the hero's flashcard (ClassDemo): a point of it recalled and
// marked, the player card its quiz question wins, and the next day's timetable bringing back the point that was
// missed. A dashed line then runs back to the first step: what you miss is tomorrow's class. The pieces are pictures,
// hidden from screen readers (the steps' words say it all), in the kit's colours, so they follow the theme. The steps
// sit side by side once their own box is wide enough (a container query, guide: form-factor-adaptation).
import type { ReactNode } from "react";
import { Icon } from "#components/ui/Icon.tsx";
import type { IconName } from "#components/ui/Icon.tsx";
import { cx } from "#utils/cx.ts";

const STEPS: { title: string; body: string; picture: ReactNode }[] = [
  {
    title: "Take a short class",
    body: "Recall the key points of a flashcard, then tick the ones you knew. A few flashcards and quiz questions, about five minutes.",
    picture: <MarkPicture />,
  },
  {
    title: "Right answers become cards",
    body: "Every quiz question you get right becomes a player card. It levels up when you remember it again on another day, and you play your cards in the stadium, against bots for now.",
    picture: <CardPicture />,
  },
  {
    title: "What you miss comes back",
    body: "Your timetable picks two short classes and a match each day. What you missed comes back the next day; what you knew, three days later, then a week, and further apart each time you remember.",
    picture: <TimetablePicture />,
  },
];

export function HowItWorks() {
  return (
    <section aria-labelledby="how-heading" className="mx-auto max-w-6xl px-4 py-16 sm:px-6">
      <h2 id="how-heading" className="font-display text-3xl font-semibold tracking-tight text-balance sm:text-4xl">
        How it works
      </h2>
      <div className="@container mt-10">
        {/* A list styled as a grid loses its list semantics in Safari: role="list" gives them back (guide: accessibility). */}
        {/* Narrow: each step stacked. Wider: each a row, its picture beside its words. Widest: the steps side by side,
            their numbers joined by a line. */}
        <ol role="list" className="grid gap-14 @4xl:grid-cols-3 @4xl:gap-8">
          {STEPS.map((step, i) => (
            <li key={step.title} className="grid content-start @2xl:grid-cols-[minmax(0,18rem)_minmax(0,1fr)] @2xl:grid-rows-[auto_1fr] @2xl:gap-x-12 @4xl:grid-cols-1 @4xl:grid-rows-none">
              <div className="flex items-center gap-4 @2xl:col-start-2 @4xl:col-start-auto">
                <span className="font-display text-5xl leading-none font-semibold text-brand-ink">{i + 1}</span>
                {i < STEPS.length - 1 && <span aria-hidden="true" className="hidden h-px flex-1 bg-brand/25 @4xl:-mr-8 @4xl:block" />}
              </div>
              <div aria-hidden="true" className="mt-6 flex items-center @2xl:col-start-1 @2xl:row-span-2 @2xl:row-start-1 @2xl:mt-0 @4xl:col-start-auto @4xl:row-span-1 @4xl:row-start-auto @4xl:mt-6 @4xl:min-h-44">
                {step.picture}
              </div>
              <div className="mt-6 @2xl:col-start-2 @2xl:mt-4 @4xl:col-start-auto @4xl:mt-6">
                <h3 className="text-lg font-semibold text-balance">{step.title}</h3>
                <p className="mt-1.5 max-w-[60ch] text-[0.9375rem] leading-relaxed text-pretty text-ink/65">{step.body}</p>
              </div>
            </li>
          ))}
        </ol>
        <Loop />
      </div>
    </section>
  );
}

// Back to the start: side by side, a dashed line from under the last step round to the first, with what it means on
// it; stacked, just the words.
function Loop() {
  return (
    <div className="mt-12 @4xl:mt-8">
      <div aria-hidden="true" className="relative hidden h-10 rounded-b-[2rem] border-x-2 border-b-2 border-dashed border-brand/30 @4xl:block">
        <Icon name="chevronUp" className="absolute -top-3 -left-[0.8125rem] size-6 text-brand/70" strokeWidth={2.4} />
      </div>
      <p className="flex @4xl:-mt-3.5 @4xl:justify-center">
        <span className="inline-flex items-center gap-2.5 bg-mist font-display text-lg font-semibold text-pretty @4xl:px-4">
          <Icon name="rotateLeft" className="size-5 shrink-0 text-brand-ink @4xl:hidden" />
          Every question you miss becomes tomorrow's class.
        </span>
      </p>
    </div>
  );
}

// Step 1: a recall point revealed, as a review shows it, and the two ways to mark it.
function MarkPicture() {
  const button = "inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl px-2.5 py-1.5 text-xs font-semibold";
  return (
    <div className="w-full max-w-72">
      <div className="rounded-2xl border border-brand bg-surface px-4 py-3 shadow-[0_8px_24px_-14px_rgb(79_70_229/0.6)]">
        <p className="text-sm font-semibold">Blue scatters more than red</p>
        <p className="mt-1 text-[0.8125rem] leading-snug text-ink/70">Of the colours in sunlight, blue scatters off the air the most.</p>
      </div>
      <div className="mt-2.5 flex gap-2">
        <span className={cx(button, "border border-ink/10 bg-surface")}>
          <Icon name="x" className="size-3.5" />
          Didn't know
        </span>
        <span className={cx(button, "bg-mint text-night")}>
          <Icon name="check" className="size-3.5" />
          Knew it
        </span>
      </div>
    </div>
  );
}

// Step 2: the player card a right answer wins, drawn like the stadium's (PlayerCard: its band, topic, question, goal
// worth and level pips), as a quiz shows it.
function CardPicture() {
  return (
    <div className="flex items-center gap-4">
      <div className="flex min-h-40 w-30 shrink-0 -rotate-3 flex-col overflow-hidden rounded-2xl border-2 border-brand bg-surface shadow-[0_10px_24px_-12px_rgb(30_27_75/0.5)]">
        <span className="flex items-center gap-1.5 bg-brand px-1.5 py-1 text-white">
          <span className="grid size-4.5 shrink-0 place-items-center rounded-full bg-white text-[0.625rem] font-extrabold text-brand-ink">3</span>
          <span className="text-[0.6875rem] font-bold">Captain</span>
        </span>
        <span className="flex flex-1 flex-col px-2 pt-1 pb-1.5">
          <span className="text-[0.625rem] font-semibold text-brand-ink">Science</span>
          <span className="mt-0.5 text-[0.6875rem] leading-snug text-ink/85">Which scatters more in the air, blue light or red?</span>
          <span className="mt-auto flex items-center justify-between pt-1">
            <span className="flex items-center gap-0.5 text-[0.6875rem] font-bold text-bell-ink">
              <Icon name="ball" className="size-3.5" />6
            </span>
            <span className="flex gap-0.5">
              {[0, 1, 2, 3, 4].map((i) => (
                <span key={i} className={cx("size-1.5 rounded-full", i < 1 ? "bg-brand" : "bg-ink/15")} />
              ))}
            </span>
          </span>
        </span>
      </div>
      <div>
        <p className="font-display text-lg font-semibold text-mint-ink">New card!</p>
        <p className="text-sm text-ink/65">Level 1 of 5</p>
      </div>
    </div>
  );
}

// Step 3: the next day's timetable, the point missed first.
function TimetablePicture() {
  const periods: [IconName, string, string | null][] = [
    ["review", "Go over what you missed", "Blue scatters more than red"],
    ["quiz", "Quiz, round 2", null],
    ["swords", "A match in the stadium", null],
  ];
  return (
    <div className="w-full max-w-72 rounded-2xl bg-surface p-3 shadow-[0_10px_24px_-18px_rgb(30_27_75/0.45)] ring-1 ring-ink/8">
      <p className="flex items-center gap-1.5 px-1 text-xs font-semibold text-bell-ink">
        <Icon name="bell" className="size-3.5" />
        Tomorrow
      </p>
      <div className="mt-2 space-y-1.5 text-[0.8125rem]">
        {periods.map(([icon, text, note], i) => (
          <div key={text} className={cx("flex items-center gap-2 rounded-xl px-2.5 py-1.5", i === 0 ? "bg-rose-wash text-rose-ink" : "bg-ink/[0.04]")}>
            <Icon name={icon} className="size-4 shrink-0" />
            <span className="min-w-0">
              <span className="block font-semibold">{text}</span>
              {note && <span className="block text-xs">{note}</span>}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}
