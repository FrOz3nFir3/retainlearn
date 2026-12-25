// The home page for a visitor (/ signed out; with what the old home page did well): the promise beside a class
// happening (ClassDemo), a class to try with no account (the most-written subject's first set, as a guest: kept on the
// device till they sign in), free and open source said up front, what it looks like (Screens: the campus, a class and
// a match), today's numbers from the subjects, how it works (HowItWorks: the loop, step by step), what else you get,
// and one closing call. A round is built to about 16 recall points, about four minutes, and its quiz a minute more: so
// a 5-minute class. Loaded with the app (most visitors land here), so it needs no skeleton of its own: its two live
// parts have a placeholder (today's numbers) and a way on meanwhile (Browse subjects).
import { useEffect, useState } from "react";
import type { MouseEvent } from "react";
import { Link, useNavigate } from "react-router-dom";
import { Helmet } from "@dr.pogodin/react-helmet";
import { buttonClass } from "#components/ui/Button.tsx";
import { Icon } from "#components/ui/Icon.tsx";
import type { IconName } from "#components/ui/Icon.tsx";
import { SkeletonText } from "#components/ui/Skeleton.tsx";
import { setPath } from "#features/classes/modes.ts";
import { useGetSubjectQuery, useGetSubjectsQuery } from "#features/subjects/subjectsApi.ts";
import { useGetPathsQuery } from "#features/paths/pathsApi.ts";
import { pathPath } from "#features/paths/pathView.ts";
import { cx } from "#utils/cx.ts";
import { plural } from "#utils/format.ts";
import { ClassDemo } from "./ClassDemo.tsx";
import { HowItWorks } from "./HowItWorks.tsx";

const TITLE = "RetainLearn: spaced repetition flashcards, free and open source";
const DESCRIPTION =
  "Short classes that make you recall each answer, then bring it back just before you'd forget: active recall and spaced repetition. Free and open source.";

// The subject with the most flashcards on the first page of subjects, and its first set with some: the class to try.
// pending: not known yet (the subjects, then that subject, still loading).
function useTrial() {
  const subjects = useGetSubjectsQuery({ search: "", page: 1 });
  const top = subjects.data?.subjects.reduce<(typeof subjects.data.subjects)[number] | undefined>((best, s) => (!best || s.flashcards > best.flashcards ? s : best), undefined);
  const subject = useGetSubjectQuery(top?.name ?? "", { skip: !top || top.flashcards === 0 });
  const set = subject.data?.sets.find((s) => s.flashcards > 0);
  const pending = subjects.isLoading || (!!top && top.flashcards > 0 && !subject.data && !subject.isError);
  return { top, total: subjects.data?.total ?? null, set, loading: subjects.isLoading, pending };
}

export default function Landing() {
  const { top, total, set, loading, pending } = useTrial();
  const trial = set ? `${setPath(set._id)}/review` : "/subjects";
  // A click on Try before the class is known (the first second or two on a slow connection) waits for it, rather than
  // opening the list of subjects (dimmed meanwhile, as the app's lists are while they fetch); it goes there only if
  // there's no class to try after all. A new tab goes as the link says.
  const navigate = useNavigate();
  const [waiting, setWaiting] = useState(false);
  useEffect(() => {
    if (waiting && !pending) navigate(trial, { state: { returnTo: "/" } });
  }, [waiting, pending, trial, navigate]);
  const tryClass = (e: MouseEvent<HTMLAnchorElement>) => {
    if (!pending || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    e.preventDefault();
    setWaiting(true);
  };
  const tryState = { onClick: tryClass, "data-waiting": waiting || undefined };
  return (
    <div className="flex-1 bg-mist text-ink">
      <Helmet>
        <title>{TITLE}</title>
        <meta name="description" content={DESCRIPTION} />
        <meta property="og:title" content={TITLE} />
        <meta property="og:description" content={DESCRIPTION} />
        <meta property="og:type" content="website" />
      </Helmet>

      <section className="mx-auto grid max-w-6xl items-center gap-12 px-4 pt-10 pb-14 sm:px-6 md:grid-cols-[minmax(0,1.15fr)_minmax(0,0.85fr)] md:pt-16 md:pb-20 lg:gap-20">
        <div>
          <h1 className="font-display text-[2.6rem] leading-[1.04] font-semibold tracking-tight text-balance sm:text-[3.4rem] lg:text-[4rem]">Five minutes a day, and you actually remember it.</h1>
          <p className="mt-5 max-w-xl text-[17px] leading-relaxed text-pretty text-ink/70">
            Each short class has you recall an answer before you see it. Then it comes back just before you'd forget, further apart each time you remember. That's active recall
            and spaced repetition. Your subjects become buildings on a small campus that stay lit while you keep up.
          </p>
          <div className="mt-8 flex flex-wrap gap-3">
            <Link to={trial} state={{ returnTo: "/" }} {...tryState} className={cx(buttonClass("primary"), "px-5 py-3 text-base data-waiting:cursor-progress data-waiting:opacity-60")}>
              Try a 5-minute class
            </Link>
            <Link to="/subjects" className={cx(buttonClass("quiet"), "px-5 py-3 text-base")}>
              Browse subjects
            </Link>
          </div>
          <p className="mt-4 max-w-xl text-sm text-pretty text-ink/65">
            No account needed to try one. Free for good and open source: no premium tier, no ads, and no selling what you study.
          </p>
        </div>
        <ClassDemo className="mx-auto w-full max-w-md md:mx-0 md:justify-self-end" />
      </section>

      <Screens />

      <div className="border-y border-ink/6 bg-surface">
        <div className="mx-auto max-w-6xl px-4 py-5 text-center text-[15px] text-ink/70 sm:px-6">
          {top && total != null ? (
            <p className="text-pretty">
              Today on RetainLearn: <strong className="font-semibold text-ink">{plural(total, "subject")}</strong>, written by the people who use them. {top.name} alone has{" "}
              <strong className="font-semibold text-ink">{plural(top.flashcards, "flashcard")}</strong> and <strong className="font-semibold text-ink">{plural(top.questions, "quiz question")}</strong>.
            </p>
          ) : loading ? (
            <p>
              <SkeletonText className="mx-auto w-full max-w-xl" />
            </p>
          ) : (
            <p>Flashcards and quizzes written by the people who use them, in every subject.</p>
          )}
        </div>
      </div>

      <HowItWorks />

      <WhatElse />

      <StartWithAPath />

      <section className="bg-night text-white">
        <div className="mx-auto max-w-6xl px-4 py-14 sm:px-6">
          <h2 className="font-display text-3xl font-semibold tracking-tight">Start with one class.</h2>
          <p className="mt-2 max-w-xl text-pretty text-white/70">
            Five minutes on {set ? `${set.topic}: ${set.subtopic}` : "a study set"}. If you like it, sign in and your first building stays lit.
          </p>
          <Link
            to={trial}
            state={{ returnTo: "/" }}
            {...tryState}
            className="mt-6 inline-flex cursor-pointer items-center justify-center rounded-xl bg-bell px-5 py-3 text-base font-semibold text-night transition-colors hover:bg-amber-400 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white data-waiting:cursor-progress data-waiting:opacity-60"
          >
            Try a 5-minute class
          </Link>
        </div>
      </section>
    </div>
  );
}

// What it looks like, right under the hero: three screenshots of the real thing, taken on a local test account
// (public/images/*-{640,960,1280}.webp; nothing from live data), each with its heading and a line. Narrow: stacked;
// wider: each picture beside its words; widest: side by side (a container query, guide: css-layout). sizes says how
// wide each shows at those three layouts, so the smallest picture that covers it is fetched. Below the first screen,
// so lazy and with no fetchpriority, and their size known so nothing moves when they arrive (guide:
// optimize-image-priority).
const SCREENS: { title: string; body: string; image: string; alt: string }[] = [
  {
    title: "Your campus",
    body: "Each subject is a building. Its windows light up as you learn, and go cold when you stop.",
    image: "campus-night",
    alt: "A campus at night: six subject buildings with lit windows around a clock tower, and History under a rain cloud.",
  },
  {
    title: "A class",
    body: "Recall first, then reveal and tick what you knew. Things you've seen before come back other ways too: fill the gap, match the pairs, true or false.",
    image: "class-sky",
    alt: "A class on why the sky is blue: two of its three points revealed, the first ticked as known, and the buttons Didn't know and Knew it.",
  },
  {
    title: "A match",
    body: "Right answers become player cards you play in the stadium, against bots. Each day there are penalties too: the same five questions for everyone, and a table of scores.",
    image: "match-sky",
    alt: "A match in a 3D stadium: you answered Blue light, the bot picked a wrong answer, and your player scored.",
  },
];
const SCREEN_SIZES = "(min-width: 72rem) 22rem, (min-width: 67rem) calc((100vw - 7rem) / 3), (min-width: 45rem) calc((100vw - 5rem) * 0.6), calc(100vw - 2rem)";

function Screens() {
  return (
    <section aria-labelledby="screens-heading" className="mx-auto max-w-6xl px-4 pb-14 sm:px-6 md:pb-20">
      <h2 id="screens-heading" className="sr-only">
        What it looks like
      </h2>
      <div className="@container">
        <div className="grid gap-10 @5xl:grid-cols-3 @5xl:gap-8">
          {SCREENS.map((screen) => (
            <figure key={screen.image} className="grid content-start items-center gap-4 @2xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)] @2xl:gap-8 @5xl:grid-cols-1 @5xl:gap-4">
              <img
                src={`/images/${screen.image}-1280.webp`}
                srcSet={[640, 960, 1280].map((w) => `/images/${screen.image}-${w}.webp ${w}w`).join(", ")}
                sizes={SCREEN_SIZES}
                width={1280}
                height={720}
                loading="lazy"
                decoding="async"
                alt={screen.alt}
                className="h-auto w-full rounded-2xl ring-1 ring-ink/10"
              />
              <figcaption>
                <h3 className="text-lg font-semibold text-balance">{screen.title}</h3>
                <p className="mt-1.5 max-w-[60ch] text-[0.9375rem] leading-relaxed text-pretty text-ink/65">{screen.body}</p>
              </figcaption>
            </figure>
          ))}
        </div>
      </div>
    </section>
  );
}

// What else you get: the live features the rest of the page doesn't show, an icon and a line each. Each line is what
// the app does today (the top bar's search, for one, is there on wide screens only).
const EXTRAS: { icon: IconName; title: string; body: string }[] = [
  { icon: "edit", title: "Make your own sets", body: "Write flashcards and quiz questions, or paste them in from a spreadsheet, Quizlet or Anki." },
  { icon: "user", title: "A coach", body: "They come over on the days you pick with what's worth doing next, and you can take a break." },
  { icon: "calendar", title: "A daily timetable", body: "Two short classes and a match each day, picked from what you missed and what you're starting to forget." },
  { icon: "search", title: "Search", body: "Find a subject or study set by name from the top bar on a wide screen, or search inside any subject." },
  { icon: "path", title: "Paths", body: "Study sets in order, so you know what to learn next, ending with a skill you can show." },
  { icon: "grid", title: "The days you studied", body: "A year at a glance on your report card, and on your public profile if you choose." },
];

function WhatElse() {
  return (
    <section aria-labelledby="extras-heading" className="mx-auto max-w-6xl px-4 pb-16 sm:px-6">
      <h2 id="extras-heading" className="font-display text-3xl font-semibold tracking-tight text-balance sm:text-4xl">
        What else you get
      </h2>
      {/* A list styled as a grid loses its list semantics in Safari: role="list" gives them back (guide: accessibility). */}
      <ul role="list" className="mt-8 grid gap-x-8 gap-y-7 sm:grid-cols-2 lg:grid-cols-3">
        {EXTRAS.map((extra) => (
          <li key={extra.title} className="flex gap-3.5">
            <span aria-hidden="true" className="grid size-10 shrink-0 place-items-center rounded-xl bg-brand/10 text-brand-ink">
              <Icon name={extra.icon} className="size-5" />
            </span>
            <span>
              <span className="block font-semibold text-balance">{extra.title}</span>
              <span className="mt-1 block text-[0.9375rem] leading-relaxed text-pretty text-ink/65">{extra.body}</span>
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}

// "Not sure where to start?": a few public paths, each opening its page, and all of them.
// Nothing when there are none yet.
function StartWithAPath() {
  const paths = useGetPathsQuery({ search: "", subject: null, mine: false, page: 1 }).data?.paths.slice(0, 3) ?? [];
  if (!paths.length) return null;
  const count = (n: number, word: string) => `${n.toLocaleString("en")} ${word}${n === 1 ? "" : "s"}`;
  return (
    <section aria-labelledby="paths-heading" className="mx-auto max-w-6xl px-4 pb-16 sm:px-6">
      <h2 id="paths-heading" className="font-display text-3xl font-semibold tracking-tight sm:text-4xl">
        Not sure where to start?
      </h2>
      <p className="mt-3 max-w-xl text-[15px] leading-relaxed text-pretty text-ink/65">Follow a path. It puts study sets in order, tells you what to learn next, and ends with a skill you can show.</p>
      <ul className="mt-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {paths.map((path) => (
          <li key={path._id}>
            <Link to={pathPath(path._id)} className="block h-full rounded-2xl border border-ink/8 bg-surface p-4 transition-colors hover:border-brand/30 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-ink">
              <span className="flex items-center gap-2 font-semibold text-balance">
                <Icon name="path" className="size-4 shrink-0 text-brand-ink" />
                {path.title}
              </span>
              {path.description && <span className="mt-1 line-clamp-2 block text-sm text-pretty text-ink/65">{path.description}</span>}
              <span className="mt-2 block text-xs text-ink/65">{`${count(path.steps, "step")}, ${count(path.flashcards, "flashcard")}, in ${path.category}`}</span>
            </Link>
          </li>
        ))}
      </ul>
      <Link to="/paths" className="mt-4 inline-block text-sm font-semibold text-brand-ink underline-offset-2 hover:underline">
        All paths
      </Link>
    </section>
  );
}
