// A match's board drawn flat (the prototype's Arena.jsx FlatBoard): your goal at the bottom, the bot's at the top, and
// a dot (with what it plays as) crossing on the card's clock: your answer clock, or the bot's visible thinking. Beside
// each goal its side's badge: points (counting up: first to 20 wins), how many it still needs, its energy, what just
// happened, an emote and a hot streak. The referee calls each outcome in the middle. The rim turns amber when goals
// count double and rose in a golden goal. It's the board in 2D, with reduced motion, and until the 3D stadium comes.
import { useEffect, useRef } from "react";
import type { ReactNode } from "react";
import { MATCH, STAR_LEVEL, roleOf } from "@retainlearn/core";
import type { Side } from "@retainlearn/core";
import { Icon } from "#components/ui/Icon.tsx";
import { cx } from "#utils/cx.ts";
import { COST_COLOR } from "./stadiumView.ts";

// The card in play, for the board: who sent it, when it left and when it lands (null: no clock, a relaxed match), and
// how it ended. A pass has no card.
export type Stage = { id: number; by: Side; cost: number; level: number; power: number; start: number; end: number | null; pass?: boolean; result?: "goal" | "stop"; resolvedAt?: number };
// What just happened, for the badges and the referee: a goal (side: who conceded it), a stop (side: who stopped it), or
// a pass (side: who passed).
export type Pop = { key: string; kind: "goal" | "stop" | "pass"; side: Side; points: number };
export type Said = { text: string; key: number } | null;

export const YOUR_COLOR = "#4F46E5";
const other = (side: Side): Side => (side === "me" ? "bot" : "me");

type Props = {
  turn: number;
  phase: "choose" | "answer" | "reveal" | "over";
  active: Side | null; // whose turn it is (no one's yet before the deal)
  doubled: boolean;
  goldenGoal: boolean;
  points: Record<Side, number>;
  energy: Record<Side, number>;
  answering: Side | null; // who's answering the card in play
  bot: { name: string; color: string };
  stage: Stage | null;
  pop: Pop | null;
  say: Record<Side, Said>;
  streak: number;
};

export function Board({ phase, active, doubled, goldenGoal, points, energy, answering, bot, stage, pop, say, streak }: Props) {
  const rim = goldenGoal ? "ring-rose-500" : doubled ? "ring-amber-500" : "ring-brand-deep";
  const team: Record<Side, string> = { me: YOUR_COLOR, bot: bot.color };
  const names: Record<Side, string> = { me: "You", bot: bot.name };
  const dot = useRef<HTMLDivElement>(null);
  // The dot crosses on the card's clock (halfway, waiting, without one), and rests in the goal a moment after a goal.
  useEffect(() => {
    let frame = 0;
    const tick = () => {
      const el = dot.current;
      if (el) {
        let p: number | null = null;
        if (stage && !stage.pass) {
          const since = performance.now() - (stage.resolvedAt ?? 0);
          if (!stage.resolvedAt) p = Math.min(stage.end ? 1 : 0.5, (performance.now() - stage.start) / (stage.end ? stage.end - stage.start : 12_000));
          else if (stage.result === "goal" && since < 700) p = 1;
        }
        el.style.opacity = p === null ? "0" : "1";
        if (p !== null && stage) {
          const from = stage.by === "me" ? 86 : 14;
          el.style.top = `${from + ((stage.by === "me" ? 14 : 86) - from) * p}%`;
        }
      }
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [stage]);

  const badge = (side: Side): ReactNode => (
    <Badge
      name={names[side]}
      tag={side === "bot" ? "Bot" : undefined}
      points={points[side]}
      energy={energy[side]}
      color={team[side]}
      side={side}
      pop={pop}
      thinking={answering === side}
      say={say[side]}
      streak={side === "me" ? streak : 0}
    />
  );
  return (
    <div className="absolute inset-0 grid place-items-center px-6 py-3">
      <div className={cx("relative h-full max-h-[480px] w-full max-w-[320px] rounded-[28px] bg-[#8FD3A5] ring-8", rim)}>
        <div className="absolute inset-x-3 top-1/2 h-0.5 -translate-y-1/2 bg-white/80" />
        {(["bot", "me"] as const).map((side) => (
          <div
            key={side}
            className={cx("absolute left-1/2 h-3 w-24 -translate-x-1/2 border-2 border-white/90", side === "bot" ? "top-0 rounded-b-md border-t-0" : "bottom-0 rounded-t-md border-b-0")}
            style={{ background: `${team[side]}40` }}
          />
        ))}
        <div className="absolute top-1/2 left-1/2 z-10 -translate-x-1/2 -translate-y-1/2">{pop && <RefCall pop={pop} names={names} />}</div>
        <div className="absolute top-1/2 left-1/2 size-16 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white/80" />
        {(
          [
            ["bot", "14%"],
            ["me", "86%"],
          ] as const
        ).map(([side, top]) => (
          <div key={side} className="absolute left-1/2 -translate-x-1/2 -translate-y-1/2" style={{ top }}>
            <div className="absolute top-1/2 left-full ml-1">{badge(side)}</div>
            <div
              className={cx("grid size-11 place-items-center rounded-2xl text-white shadow-lg ring-4 ring-white/70 sm:size-14", active === side && phase !== "over" && "outline-4 outline-offset-4 outline-amber-300")}
              style={{ background: team[side] }}
            >
              <Icon name={side === "me" ? "user" : "bot"} className="size-6" />
            </div>
          </div>
        ))}
        <div ref={dot} className="absolute left-1/2 -translate-x-1/2 -translate-y-1/2 opacity-0">
          <span className="block size-5 rounded-full shadow-[0_0_14px_5px_rgba(255,255,255,0.65)] ring-2 ring-white" style={{ background: stage && !stage.pass ? team[stage.by] : undefined }} />
          {stage && !stage.pass && <UnitLabel stage={stage} color={team[stage.by]} />}
        </div>
      </div>
    </div>
  );
}

// The referee's call after each answer: a goal and the points it scores, or the ball won back.
function RefCall({ pop, names }: { pop: Pop; names: Record<Side, string> }) {
  if (pop.kind === "pass") return null;
  const goal = pop.kind === "goal"; // pop.side: who conceded it, or who stopped it
  const text = goal ? `Goal! ${names[other(pop.side)]} +${pop.points}` : `${names[pop.side]} won the ball, +1 energy`;
  const tone = !goal ? "bg-surface text-ink" : pop.side === "me" ? "bg-rose-500 text-white" : "bg-mint text-white";
  return (
    <span key={pop.key} role="status" className={cx("flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-bold whitespace-nowrap shadow-lg ring-2 ring-white motion-safe:animate-[kit-rise_0.3s_ease-out_both]", tone)}>
      <span className="size-3 shrink-0 rounded-full bg-[repeating-linear-gradient(90deg,#1E1B4B_0_2px,#fff_2px_4px)] ring-1 ring-ink/40" aria-hidden="true" />
      {text}
    </span>
  );
}

// Over the dot: what the card plays as and what a goal from it scores (a gold star for a card you know well).
function UnitLabel({ stage, color }: { stage: Stage; color: string }) {
  const star = stage.level >= STAR_LEVEL;
  return (
    <div className="absolute top-1/2 right-full mr-2 -translate-y-1/2">
      <div className="flex items-center gap-1.5 rounded-full bg-night/85 py-0.5 pr-2.5 pl-1 text-[11px] font-semibold whitespace-nowrap text-white shadow-lg ring-2" style={{ "--tw-ring-color": star ? "#F5C542" : color } as React.CSSProperties}>
        <span className="grid size-4 place-items-center rounded-full text-[9px] font-bold" style={{ background: COST_COLOR[stage.cost] }}>
          {stage.cost}
        </span>
        {star && <span aria-hidden="true">⭐</span>}
        {roleOf(stage.cost)}
        <span className="flex items-center gap-0.5 text-amber-200">
          <Icon name="ball" className="size-3" />
          {stage.power}
        </span>
      </div>
    </div>
  );
}

// Beside each goal: the side's points (counting up; first to 20) and how many it still needs, its energy, what just
// happened ("Goal +5" by the scorer, "Stopped +1"), an emote bubble and a hot streak.
function Badge({
  name,
  tag,
  points,
  energy,
  color,
  side,
  pop,
  thinking,
  say,
  streak,
}: {
  name: string;
  tag?: string | undefined;
  points: number;
  energy: number;
  color: string;
  side: Side;
  pop: Pop | null;
  thinking: boolean;
  say: Said;
  streak: number;
}) {
  const need = MATCH.points - points;
  const scored = pop?.kind === "goal" && pop.side !== side;
  const conceded = pop?.kind === "goal" && pop.side === side;
  const mine = scored || (pop && pop.kind !== "goal" && pop.side === side);
  const text = !mine || !pop ? null : scored ? `Goal +${pop.points}` : pop.kind === "stop" ? "Stopped +1" : "Pass +1";
  const tone = !mine || !pop ? "" : scored ? (side === "me" ? "bg-mint" : "bg-rose-500") : pop.kind === "stop" ? "bg-sky-500" : "bg-white/25";
  return (
    <div className="relative translate-x-2 -translate-y-1/2">
      <div
        key={conceded && pop ? `hit-${pop.key}` : "steady"}
        className={cx("w-32 rounded-xl bg-night/80 px-2.5 py-1.5 text-white shadow-lg ring-1 ring-white/15 backdrop-blur sm:w-36", conceded && "motion-safe:animate-[kit-shake_0.5s_ease-out_both]")}
      >
        <div className="flex items-center gap-1.5 text-[11px] font-semibold">
          <span className="size-2 shrink-0 rounded-full" style={{ background: color }} />
          <span className="truncate">{name}</span>
          {tag && <span className="rounded bg-white/15 px-1 text-[9px] text-white/80">{tag}</span>}
          <span className="ml-auto text-sm font-bold tabular-nums">
            {points}
            <span className="sr-only"> points</span>
          </span>
        </div>
        <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-white/15">
          <div className="h-full rounded-full brightness-150 transition-[width] duration-500" style={{ width: `${(points / MATCH.points) * 100}%`, background: color }} />
        </div>
        <div className="mt-1 flex items-center gap-1.5">
          <span className={cx("shrink-0 text-[10px] font-semibold tabular-nums", need > 0 && need <= 6 ? "text-bell" : "text-white/55")}>{need > 0 ? `${need} to win` : "Won"}</span>
          <div className="flex flex-1 gap-0.5" role="img" aria-label={`${energy} energy`}>
            {Array.from({ length: MATCH.maxEnergy }, (_, i) => (
              <span key={i} className={cx("h-1 flex-1 rounded-full", i < energy ? "bg-bell" : "bg-white/10")} />
            ))}
          </div>
        </div>
        {thinking && (
          <div className="mt-1 flex items-center gap-1 text-[10px] text-white/70">
            <span className="size-1.5 rounded-full bg-bell motion-safe:animate-[kit-pulse_1s_ease-in-out_infinite]" /> answering…
          </div>
        )}
      </div>
      {streak >= 3 && (
        <span className="absolute top-full right-0 mt-1 flex items-center gap-0.5 rounded-full bg-orange-500 py-0.5 pr-1.5 pl-1 text-[10px] font-bold whitespace-nowrap text-white shadow ring-2 ring-night">
          <Icon name="flame" className="size-3" /> {streak} stops in a row
        </span>
      )}
      {say && (
        <span
          key={say.key}
          className={cx("absolute left-3 rounded-2xl bg-surface px-2.5 py-1 text-xs font-semibold whitespace-nowrap text-ink shadow-lg motion-safe:animate-[kit-rise_0.25s_ease-out_both]", side === "bot" ? "top-full mt-3" : "bottom-full mb-2")}
        >
          {say.text}
          <span className={cx("absolute left-4 size-2 rotate-45 bg-surface", side === "bot" ? "-top-1" : "-bottom-1")} />
        </span>
      )}
      {text && (
        <span key={`pop-${pop?.key}`} className={cx("absolute top-0 left-1/2 -translate-x-1/2 rounded-full px-2.5 py-0.5 text-sm font-bold whitespace-nowrap text-white shadow-lg motion-safe:animate-[kit-float-up_1.4s_ease-out_both]", tone)}>
          {text}
        </span>
      )}
    </div>
  );
}
