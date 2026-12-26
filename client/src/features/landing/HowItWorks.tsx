// "How it works" on the home page: the loop that keeps the promise, as the three steps it is, in order, each beside a
// piece of the screen where it happens. They follow the hero's flashcard (ClassDemo): a point of it recalled and
// marked, the player card its quiz question wins, and the next day's timetable bringing back the point that was
// missed. A dashed line then runs back to the first step: what you miss is tomorrow's class. The pieces are pictures,
// hidden from screen readers (the steps' words say it all), in the kit's colours, so they follow the theme; the player
// card is the stadium's own (PlayerCard), so it never drifts from the real one. The steps sit side by side once their
// own box is wide enough (a container query, guide: form-factor-adaptation).
import { Suspense, lazy } from "react";
import type { ReactNode } from "react";
import { costOf, powerOf } from "@retainlearn/core";
import { Icon } from "#components/ui/Icon.tsx";
import type { IconName } from "#components/ui/Icon.tsx";
import type { PlayerCardFace } from "#features/stadium/PlayerCard.tsx";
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

// Step 2: the player card the hero's quiz question wins, as a quiz gives it: new, at level 1, its cost (and so the role
// it plays and what a goal from it is worth) worked out as the app works out any question's (core's costOf), from the
// hero's question and answers: an easy one, quick to read, so a Winger, as in the match screenshot above.
const SKY_QUIZ = { question: "Which scatters more in the air, blue light or red?", answer: "Blue light", wrongAnswers: ["Red light", "Both the same"] };
const SKY_COST = costOf(SKY_QUIZ);
const SKY_CARD: PlayerCardFace = { cost: SKY_COST, level: 1, power: powerOf(SKY_COST, 1), fading: false, topic: "Science", question: SKY_QUIZ.question };
// The card's file brings its "Your card" dialog and rich text too (7 KB the first visit doesn't need), so it loads just
// after the page: below the fold, in a box the card's size meanwhile (PlayerCard's "card" size), so nothing moves.
// If it can't load, the box stays: a picture missing shouldn't take the page down.
const CardSpace = () => <div className="h-36 w-28 rounded-2xl bg-surface ring-1 ring-ink/8 sm:h-40 sm:w-32" />;
const PlayerCard = lazy(() =>
  import("#features/stadium/PlayerCard.tsx").then(
    (m) => ({ default: m.PlayerCard }),
    () => ({ default: CardSpace }),
  ),
);

function CardPicture() {
  return (
    <div className="flex items-center gap-4">
      <div className="-rotate-3">
        <Suspense fallback={<CardSpace />}>
          <PlayerCard card={SKY_CARD} />
        </Suspense>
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
