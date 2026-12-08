// The daily penalties' frame and its skeleton (PLAN 14.15). The skeleton is loaded with the app, so /stadium/penalties
// shows it the moment it's opened, while the session is checked and while today's five load. It's the screen's own
// frame: the header (the topic, the day, the five spots), the pitch, and the panel with the intro (beside the pitch on
// a wide screen, under it on a phone); the topic is in the address, so only today's clocks wait.
import { useEffect, useRef } from "react";
import type { ReactNode } from "react";
import { useSearchParams } from "react-router-dom";
import { PENALTIES } from "@retainlearn/core";
import { useSession } from "#app/session.ts";
import { Icon } from "#components/ui/Icon.tsx";
import { SkeletonBlock } from "#components/ui/Skeleton.tsx";
import { useToday } from "#features/campus/campusApi.ts";
import { useStadium3d } from "#features/campus/view.ts";
import { PitchSwitch } from "./Pitch3d.tsx";
import { cx } from "#utils/cx.ts";
import { dayName } from "#utils/format.ts";
import { FrameSkeleton, PitchAndPanel, StadiumHeader } from "./MatchSkeleton.tsx";

// How a penalty ends: a goal (a right answer in time), or saved, wide, over the bar or off the post.
export type Call = "goal" | "save" | "wide" | "over" | "post";

type Layout = {
  topic: string;
  day: string; // the player's, "2026-11-29"
  spots: ReactNode;
  pitch: ReactNode;
  body: ReactNode;
  bodyKey?: string; // a new one starts the panel's body afresh, at its top
  footer?: ReactNode;
  onBack?: () => void; // none in the skeleton
};

// The screen: back to the stadium, the topic and the day, and the five spots; the pitch; the panel, its body scrolling
// above the footer's buttons.
export function PenaltiesLayout({ topic, day, spots, pitch, body, bodyKey, footer, onBack }: Layout) {
  return (
    <>
      <StadiumHeader backLabel="Back to the stadium" onBack={onBack} eyebrow={`Daily penalties: ${topic}`} title={dayName(day)}>
        {spots}
      </StadiumHeader>
      <PitchAndPanel pitch={pitch} label="Penalty panel" bodyKey={bodyKey} body={body} footer={footer} />
    </>
  );
}

// The five: scored, missed, the one being taken, the ones to come.
export function Spots({ goals, total, taking }: { goals: readonly boolean[]; total: number; taking: number | null }) {
  return (
    <ol className="flex shrink-0 items-center gap-1.5" aria-label="Penalties">
      {Array.from({ length: total }, (_, i) => {
        const goal = goals[i];
        const now = goal === undefined ? (i === taking ? "being taken" : "to come") : goal ? "scored" : "missed";
        return (
          <li key={i} className={cx("grid size-6 place-items-center rounded-full", goal === undefined ? (i === taking ? "bg-white/15 ring-2 ring-bell" : "bg-white/10") : goal ? "bg-mint" : "bg-rose-500")}>
            {goal !== undefined && <Icon name={goal ? "ball" : "x"} className="size-3.5 text-white" />}
            <span className="sr-only">{`Penalty ${i + 1}: ${now}`}</span>
          </li>
        );
      })}
    </ol>
  );
}

// The pitch without 3D: the goal and the ball, and where the ball went.
export function FlatPitch({ call }: { call: Call | null }) {
  return (
    <div className="grid h-full place-items-center bg-linear-to-b from-emerald-700 to-emerald-900">
      <div className="flex flex-col items-center gap-10">
        <div className={cx("h-20 w-48 rounded-t-md border-4 border-b-0 border-white/90 transition-colors sm:h-24 sm:w-60", call === "goal" && "bg-white/25")} />
        <Icon name="ball" className={cx("size-7 text-white motion-safe:transition-transform motion-safe:duration-500", call && BALL[call])} />
      </div>
    </div>
  );
}
// The pitch in a skeleton: the flat one, or nothing where the stadium is played in 3D (the 3D pitch shows nothing until
// it has drawn); and the switch between the two where this device can play in 3D.
export function SkeletonPitch() {
  const { in3d, can3d } = useStadium3d();
  return (
    <>
      {!in3d && <FlatPitch call={null} />}
      {can3d && <PitchSwitch in3d={in3d} />}
    </>
  );
}

// After a penalty or a training card (Penalties.tsx, Training.tsx): on to the next (or the end), focused so Enter or
// Space takes you there. Until the call (onNext null) it's dimmed and does nothing, but keeps the focus (aria-disabled,
// not disabled), ready for it.
export function NextButton({ onNext, children }: { onNext: (() => void) | null; children: ReactNode }) {
  const ref = useRef<HTMLButtonElement>(null);
  useEffect(() => ref.current?.focus({ preventScroll: true }), []);
  return (
    <button
      ref={ref}
      type="button"
      aria-disabled={!onNext || undefined}
      className="ml-auto shrink-0 rounded-xl bg-surface px-4 py-2 text-sm font-semibold text-ink aria-disabled:cursor-not-allowed aria-disabled:opacity-60"
      onClick={() => onNext?.()}
    >
      {children}
    </button>
  );
}
const BALL: Record<Call, string> = {
  goal: "-translate-y-24 scale-75",
  save: "-translate-y-12",
  wide: "translate-x-36 -translate-y-24 scale-75",
  over: "-translate-y-40 scale-75",
  post: "translate-x-24 -translate-y-24 scale-75 sm:translate-x-30",
};

// Before the first penalty: what's coming. clocks: today's (each penalty's seconds to answer), null while they load.
export function PenaltiesIntro({ topic, count, clocks, signedIn, problem = null }: { topic: string; count: number; clocks: readonly number[] | null; signedIn: boolean; problem?: string | null }) {
  const least = clocks?.length ? Math.min(...clocks) : 0;
  const most = clocks?.length ? Math.max(...clocks) : 0;
  return (
    <div>
      <div className="flex items-center gap-3">
        <span className="grid size-12 shrink-0 place-items-center rounded-2xl bg-white/10">
          <Icon name="ball" className="size-6" />
        </span>
        <div className="min-w-0">
          <p className="truncate text-xs text-white/55">Daily penalties: {topic}</p>
          <h2 className="font-display text-2xl leading-tight font-semibold">Penalty shootout</h2>
        </div>
      </div>
      <ul className="mt-4 space-y-2.5 text-sm text-white/80">
        <li className="flex gap-2.5">
          <Icon name="ball" className="mt-0.5 size-4 shrink-0 text-bell" />
          <span>
            <strong className="text-white">
              {count} questions, {count} penalties.
            </strong>{" "}
            Your striker waits behind the ball while you answer. Pick the right answer and they score; a wrong one is saved, or misses.
          </span>
        </li>
        <li className="flex gap-2.5">
          <Icon name="clock" className="mt-0.5 size-4 shrink-0 text-bell" />
          <span>
            <strong className="text-white">Each has its own clock</strong> (
            {clocks ? (least === most ? `${least} s each today` : `${least} to ${most} s today`) : <span className="kit-skeleton inline-block h-[0.6lh] w-[13ch] rounded-full align-middle" />}
            ), and a quick goal scores more.
          </span>
        </li>
        <li className="flex gap-2.5">
          <Icon name="calendar" className="mt-0.5 size-4 shrink-0 text-bell" />
          <span>
            <strong className="text-white">
              The same {count} for everyone in {topic} today.
            </strong>{" "}
            One try{signedIn ? ": once the first is on screen, leaving counts the rest as misses." : "."}
          </span>
        </li>
      </ul>
      {!signedIn && <p className="mt-3 text-xs text-amber-300">Playing as a guest: sign in to keep your score.</p>}
      {problem && (
        <p role="alert" className="mt-3 rounded-xl bg-rose-500/20 px-3 py-2 text-sm text-rose-100">
          {problem}
        </p>
      )}
    </div>
  );
}

// "Take the first penalty": its look, and its place in the skeleton.
export const TAKE_FIRST = "ml-auto flex items-center gap-1.5 rounded-xl bg-bell px-4 py-2 text-sm font-semibold text-night hover:bg-amber-400 disabled:opacity-60";

export function PenaltiesSkeleton() {
  const [params] = useSearchParams();
  const signedIn = useSession() !== "out"; // while it's checked, most likely in
  const { today } = useToday();
  const topic = params.get("topic") ?? "";
  return (
    <FrameSkeleton label="Loading today's penalties">
      <PenaltiesLayout
        topic={topic}
        day={today}
        spots={<Spots goals={[]} total={PENALTIES.count} taking={null} />}
        pitch={<SkeletonPitch />}
        body={<PenaltiesIntro topic={topic} count={PENALTIES.count} clocks={null} signedIn={signedIn} />}
        footer={<SkeletonBlock className="ml-auto h-9 w-52 rounded-xl" />}
      />
    </FrameSkeleton>
  );
}
