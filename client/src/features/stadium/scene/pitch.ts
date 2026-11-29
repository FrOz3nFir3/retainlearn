// Where everyone stands on the 3D pitch, and when things happen (the prototype's ArenaScene.jsx), for the scene's parts
// (PitchScene.tsx): each side's goal, the spot a shot is struck from, the penalty spot and the taker's run, how long a
// card flies and lands, the moments the parts tell each other about as they happen (Moments), and how the page's own
// elements are kept over the scene (usePin). Your goal is at +z, the bot's at -z, so you attack toward -z.
import { useCallback, useEffect, useRef } from "react";
import type { RefObject } from "react";
import * as THREE from "three";
import type { Side } from "@retainlearn/core";
import { GOAL_LINE, PITCH } from "./Venue.tsx";

export const BASE: Record<Side, THREE.Vector3> = { me: new THREE.Vector3(0, 0, 5.4), bot: new THREE.Vector3(0, 0, -5.4) }; // each side's goal area
export const SHOT: Record<Side, THREE.Vector3> = { me: new THREE.Vector3(0, 0, GOAL_LINE - 2.4), bot: new THREE.Vector3(0, 0, -(GOAL_LINE - 2.4)) }; // a shot at this side's goal: from just inside the box
// A penalty (the daily penalties): the ball on the spot, well out from the goal. The taker sets up as a right-footer
// does, a few steps back and to the left of the ball while you answer, then an angled run-up to plant beside it: never
// straight behind the ball, on the line from the camera to the keeper, where they'd hide the keeper. Afterwards they
// leave the picture to the left (exit): wheeling away after a goal, walking off after a miss.
const spot = new THREE.Vector3(0, 0, -(GOAL_LINE - 4.6));
export const PENALTY = {
  spot,
  from: spot.clone().add(new THREE.Vector3(-1.8, 0, 2.9)),
  stand: spot.clone().add(new THREE.Vector3(-1.3, 0, 1.75)),
  kick: spot.clone().add(new THREE.Vector3(-0.36, 0, 0.32)),
  exit: new THREE.Vector3(-1, 0, 0.3).normalize(), // off to the left, back toward halfway
};
export const LEAVE = { run: 3.2, walk: 1.5 }; // a taker's pace off the pitch: after a goal, after a miss
export const EXIT_FACE = Math.atan2(PENALTY.exit.x, PENALTY.exit.z);
export const OFF_X = -(PITCH.w / 2 + 1); // past the touchline: a taker still in view there (the wide view at the end) waits
export const KEEP = GOAL_LINE - 0.55 - BASE.me.z; // a keeper stands just off the goal line, this far behind their goal area
export const GAP = 1.9; // players appear, and attack, this far in front of a keeper
export const FLIGHT = 0.85; // seconds for a card to fly from its goal to the pitch
export const INTRO = 1.15; // ...then land and become a player
export const CATCH_AT = 0.42; // a ball a keeper catches is held this high (in their own size): at the chest, half of a character being head

export const now = (): number => performance.now() / 1000;
export const ease = (t: number): number => 1 - (1 - t) ** 3;
export const clamp = (x: number, a: number, b: number): number => Math.min(b, Math.max(a, x));
export const clamp01 = (x: number): number => clamp(x, 0, 1);
export const other = (side: Side): Side => (side === "me" ? "bot" : "me");
export const ahead = (side: Side): number => (side === "me" ? -1 : 1); // the way a side's players attack, along z
// From angle a toward b the short way round, t of the way (0 to 1).
export const turnTo = (a: number, b: number, t: number): number => a + Math.atan2(Math.sin(b - a), Math.cos(b - a)) * clamp01(t);

// A burst of little pieces at a point: sparks on a goal, a card landing, a pass's glow (Effects.tsx).
export type Burst = (at: THREE.Vector3, color: string, count?: number, speed?: number, life?: number, size?: number) => void;
// The moments the scene's parts share, each by when it happened (now()): a goal against a side (its net bulges), a side's
// supporters up, a keeper's dive (the way the ball went: -1, 0 or 1), a tackle, a beaten defence chasing back, a
// defender's pass, the referee's whistle, where the ball is (the referee follows it), the camera's shake; and where the
// keepers and the defenders are, for the ball.
export type Moments = {
  shake: Record<Side, number>;
  cheer: Record<Side, number>;
  dive: Partial<Record<Side, { at: number; dir: number }>>;
  tackle: Partial<Record<Side, { at: number; spot: THREE.Vector3; run: number }>>;
  chase: Partial<Record<Side, { at: number; from: THREE.Vector3; to: THREE.Vector3; dash: number }>>;
  kick: { side: Side; i: number; at: number } | null;
  whistle: number;
  focus: THREE.Vector3 | null;
  cam: number;
  burst: Burst | null;
  keepers: Partial<Record<Side, THREE.Object3D>>;
  defenders: Partial<Record<Side, (THREE.Object3D | null)[]>>;
};
export const newMoments = (): Moments => ({
  shake: { me: -9, bot: -9 },
  cheer: { me: -9, bot: -9 },
  dive: {},
  tackle: {},
  chase: {},
  kick: null,
  whistle: -9,
  focus: null,
  cam: -9,
  burst: null,
  keepers: {},
  defenders: {},
});

// Keeping one of the page's elements over a point of the scene (a badge, a label, the referee's call), held clear of the
// canvas's sides, so a badge beside a goal stays on a phone's screen. Its width is watched (a ResizeObserver), so
// nothing is measured while drawing. sits: "beside" (to the right of its point, as a badge does: it's nudged a little
// further by its own CSS) or "over" (centred on it). The returned pin moves it; the point is projected in place, so pass
// a vector kept for it.
const EDGE = 6; // px kept clear of the canvas's sides
export function usePin(el: RefObject<HTMLElement | null> | undefined, sits: "beside" | "over") {
  const width = useRef(0);
  useEffect(() => {
    const e = el?.current;
    if (!e) return;
    const observer = new ResizeObserver(([entry]) => void (width.current = entry?.contentRect.width ?? 0));
    observer.observe(e);
    return () => observer.disconnect();
  }, [el]);
  return useCallback(
    (point: THREE.Vector3, camera: THREE.Camera, size: { width: number; height: number }) => {
      const e = el?.current;
      if (!e) return;
      const p = point.project(camera);
      const w = width.current;
      const [left, right] = sits === "over" ? [w / 2, w / 2] : [0, w + 8];
      const x = Math.max(left + EDGE, Math.min((p.x * 0.5 + 0.5) * size.width, size.width - right - EDGE));
      e.style.transform = `translate(${x.toFixed(1)}px, ${((-p.y * 0.5 + 0.5) * size.height).toFixed(1)}px)`;
    },
    [el, sits],
  );
}
