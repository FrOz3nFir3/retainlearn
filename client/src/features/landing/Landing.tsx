// The home page for a visitor (/ signed out; the prototype's Landing, with what today's page did well, P2-13): the
// promise beside a class happening (ClassDemo), a class to try with no account (the most-written subject's first set,
// as a guest: kept on the device till they sign in), free and open source said up front, today's numbers from the
// subjects, how it works (HowItWorks: the loop, step by step), and one closing call beside a campus a few weeks in (a
// screenshot of the 3D campus at night, from a local test account: public/images/campus-night-*). A round is built to
// about 16 recall points, about four minutes, and its quiz a minute more: so a 5-minute class. Loaded with the app
// (most visitors land here), so it needs no skeleton of its own: its two live parts have a placeholder (today's
// numbers) and a way on meanwhile (Browse subjects).
import { useEffect, useState } from "react";
import type { MouseEvent } from "react";
import { Link, useNavigate } from "react-router-dom";
import { Helmet } from "@dr.pogodin/react-helmet";
import { buttonClass } from "#components/ui/Button.tsx";
import { Icon } from "#components/ui/Icon.tsx";
import { SkeletonText } from "#components/ui/Skeleton.tsx";
import { setPath } from "#features/classes/modes.ts";
import { useGetSubjectQuery, useGetSubjectsQuery } from "#features/subjects/subjectsApi.ts";
import { useGetPathsQuery } from "#features/paths/pathsApi.ts";
import { pathPath } from "#features/paths/pathView.ts";
import { cx } from "#utils/cx.ts";
import { plural } from "#utils/format.ts";
import { ClassDemo } from "./ClassDemo.tsx";
import { HowItWorks } from "./HowItWorks.tsx";

const TITLE = "RetainLearn - Master Your Learning with Smart Flashcards";
const DESCRIPTION =
  "Five minutes a day, and you remember it: short classes of flashcards and quizzes, a daily timetable picked for you, and player cards that fade if you forget. Free and open source.";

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
            Your subjects become buildings on a small campus. Short classes keep their lights on, every question you get right becomes a player card, and anything you're starting
            to forget comes back before it's gone.
          </p>
          <div className="mt-8 flex flex-wrap gap-3">
            <Link to={trial} state={{ returnTo: "/" }} {...tryState} className={cx(buttonClass("primary"), "px-5 py-3 text-base data-waiting:cursor-progress data-waiting:opacity-60")}>
              Try a 5-minute class
            </Link>
            <Link to="/subjects" className={cx(buttonClass("quiet"), "px-5 py-3 text-base")}>
              Browse subjects
            </Link>
          </div>
          <p className="mt-4 max-w-xl text-sm text-pretty text-ink/55">
            No account needed to try one. Free for good and open source: no premium tier, no ads, and no selling what you study.
          </p>
        </div>
        <ClassDemo className="mx-auto w-full max-w-md md:mx-0 md:justify-self-end" />
      </section>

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

      <StartWithAPath />

      <section className="bg-night text-white">
        <div className="mx-auto grid max-w-6xl items-center gap-10 px-4 py-14 sm:px-6 md:grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)] lg:gap-16">
          <div>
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
          {/* The last thing on the page, so it loads as you get near it; its size is known, so nothing moves when it does
              (guides: optimize-image-priority, performance). */}
          <figure>
            <img
              src="/images/campus-night-1280.webp"
              srcSet="/images/campus-night-640.webp 640w, /images/campus-night-1280.webp 1280w"
              sizes="(min-width: 72rem) 36rem, (min-width: 48rem) 55vw, 100vw"
              width={1280}
              height={720}
              loading="lazy"
              alt="A campus at night: six subject buildings with lit windows around a clock tower, and History under a rain cloud."
              className="h-auto w-full rounded-2xl ring-1 ring-white/10"
            />
            <figcaption className="mt-3 text-sm text-pretty text-white/60">
              A campus a few weeks in: the more of a subject you know, the more of its windows are lit. History hasn't had a class in days, so it's gone cold.
            </figcaption>
          </figure>
        </div>
      </section>
    </div>
  );
}

// "Not sure where to start?" (the prototype's landing): a few public paths, each opening its page, and all of them.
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
            <Link to={pathPath(path._id)} className="block h-full rounded-2xl border border-ink/8 bg-surface p-4 transition-colors hover:border-brand/30 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand">
              <span className="flex items-center gap-2 font-semibold text-balance">
                <Icon name="path" className="size-4 shrink-0 text-brand" />
                {path.title}
              </span>
              {path.description && <span className="mt-1 line-clamp-2 block text-sm text-pretty text-ink/65">{path.description}</span>}
              <span className="mt-2 block text-xs text-ink/50">{`${count(path.steps, "step")}, ${count(path.flashcards, "flashcard")}, in ${path.category}`}</span>
            </Link>
          </li>
        ))}
      </ul>
      <Link to="/paths" className="mt-4 inline-block text-sm font-semibold text-brand underline-offset-2 hover:underline">
        All paths
      </Link>
    </section>
  );
}
