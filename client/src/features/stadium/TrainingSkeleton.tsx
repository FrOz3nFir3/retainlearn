// Training's frame and its skeleton (PLAN 14.15), loaded with the app so /stadium/training shows it the moment it's
// opened, while the session is checked and while your fading cards load. The skeleton is the screen before a session
// starts: the header, the flat pitch, and the intro beside it (under it on a phone); the topic is in the address, so
// only how many are fading waits.
import type { ReactNode } from "react";
import { useSearchParams } from "react-router-dom";
import type { PlayerCardView } from "@retainlearn/core";
import { Icon } from "#components/ui/Icon.tsx";
import { SkeletonBlock, SkeletonText } from "#components/ui/Skeleton.tsx";
import { cx } from "#utils/cx.ts";
import { FrameSkeleton, PitchAndPanel, StadiumHeader } from "./MatchSkeleton.tsx";
import { FlatPitch } from "./PenaltiesSkeleton.tsx";
import { COST_COLOR } from "./stadiumView.ts";

// The screen: back to the stadium and what's being trained (the topic, and its study set or path if it's one); the
// pitch; the panel. onBack: none in the skeleton.
export function TrainingLayout({ topic, on, pitch, body, bodyKey, footer, onBack }: { topic: string; on: string | null; pitch: ReactNode; body: ReactNode; bodyKey?: string; footer?: ReactNode; onBack?: () => void }) {
  return (
    <>
      <StadiumHeader backLabel="Back to the stadium" onBack={onBack} eyebrow={`Training: ${topic}`} title={on ? `Fading cards in ${on}` : "Fading cards"} />
      <PitchAndPanel pitch={pitch} label="Training panel" bodyKey={bodyKey} body={body} footer={footer} />
    </>
  );
}

// The session's cards in a row: fading (a clock), the one up now (ringed), back to full strength (in its colour,
// ticked), or still fading (crossed). It fills in as you go: the point of training at a glance.
export function Squad({ cards, answers, now }: { cards: readonly Pick<PlayerCardView, "_id" | "cost" | "role">[]; answers: readonly { correct: boolean }[]; now: number | null }) {
  return (
    <ol className="flex flex-wrap gap-1.5" aria-label="Your fading cards">
      {cards.map((c, i) => {
        const a = answers[i];
        const state = a ? (a.correct ? "back to full strength" : "still fading") : i === now ? "up now" : "fading";
        return (
          <li key={c._id} className={cx("grid size-8 place-items-center rounded-lg text-white", !a?.correct && "bg-white/12", i === now && !a && "ring-2 ring-bell")} style={a?.correct ? { background: COST_COLOR[c.cost] } : undefined}>
            {a?.correct ? <Icon name="check" className="size-4" /> : a ? <Icon name="x" className="size-4 text-rose-300" /> : <Icon name="clock" className="size-3.5 text-white/50" />}
            <span className="sr-only">{`${c.role}: ${state}`}</span>
          </li>
        );
      })}
    </ol>
  );
}

// Before a session: how many are fading, what training does, and the squad. count: null while it loads.
export function TrainingIntro({ topic, count, squad }: { topic: string; count: number | null; squad: ReactNode }) {
  return (
    <div>
      <div className="flex items-center gap-3">
        <span className="grid size-12 shrink-0 place-items-center rounded-2xl bg-white/10">
          <Icon name="clock" className="size-6" />
        </span>
        <div className="min-w-0">
          <p className="truncate text-xs text-white/55">Training: {topic}</p>
          <h2 className="font-display text-2xl leading-tight font-semibold">{count == null ? <SkeletonText className="w-40" /> : count === 1 ? "1 fading card" : `${count} fading cards`}</h2>
        </div>
      </div>
      <p className="mt-3 text-sm text-white/75">These cards play weaker in matches: you haven't answered them for a while. Answer each one again and its player gets the drill right: the card is back to full strength.</p>
      <ul className="mt-3 space-y-1.5 text-sm text-white/70">
        <li className="flex gap-2">
          <Icon name="clock" className="mt-0.5 size-4 shrink-0 text-bell" /> No clock and no score: take your time.
        </li>
        <li className="flex gap-2">
          <Icon name="review" className="mt-0.5 size-4 shrink-0 text-bell" /> Miss one and you'll see why; it goes on your list to go over.
        </li>
      </ul>
      <div className="mt-4">{squad}</div>
    </div>
  );
}

// "Start training": its look, and its place in the skeleton.
export const START = "ml-auto flex items-center gap-1.5 rounded-xl bg-bell px-4 py-2 text-sm font-semibold text-night hover:bg-amber-400";

export function TrainingSkeleton() {
  const [params] = useSearchParams();
  const topic = params.get("topic") ?? "";
  return (
    <FrameSkeleton label="Loading your fading cards">
      <TrainingLayout
        topic={topic}
        on={null}
        pitch={<FlatPitch call={null} />}
        body={
          <TrainingIntro
            topic={topic}
            count={null}
            squad={
              <div className="flex flex-wrap gap-1.5">
                {["a", "b", "c", "d", "e"].map((k) => (
                  <SkeletonBlock key={k} className="size-8 rounded-lg" />
                ))}
              </div>
            }
          />
        }
        footer={<SkeletonBlock className="ml-auto h-9 w-40 rounded-xl" />}
      />
    </FrameSkeleton>
  );
}
