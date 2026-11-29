// Training in 3D (the prototype's TrainingGround): your fading cards' players wait on the touchline in grey training
// bibs, and each card is one drill (Training.tsx picks it, never the same twice in a row): a cone dribble, a pass
// through a gate, keepy-uppies, or a shot at a hoop in the top corner. Right, and the drill comes off (a goal, the hoop
// lit) and the player is back in the full kit: back to full strength. A miss, and the ball clips a cone, drops, or
// misses, and they stay in their bib. Then they walk back to the touchline. No keeper, no crowd, no referee: it's
// training, and it looks unlike the daily penalties.
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { RefObject } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";
import { GOAL_LINE } from "./Venue.tsx";
import { clamp01, ease, now, turnTo, usePin } from "./pitch.ts";
import type { Moments } from "./pitch.ts";
import { Ball } from "./CardPlay.tsx";
import { KIT_SCALE, Player, sizeOf, standing } from "./Players.tsx";
import type { Moves } from "./Players.tsx";
import type { Impact, SceneStage } from "./PitchScene.tsx";

export type Drill = "dribble" | "gates" | "juggle" | "target";
// A card of the session on the touchline: in a bib until it's back to full strength (restored).
export type SquadMember = { id: string; cost: number; number: number; restored: boolean };

const BIB = "#9CA3AF";
const DRILL_AT: Record<Drill, THREE.Vector3> = {
  dribble: new THREE.Vector3(0, 0, -0.2),
  gates: new THREE.Vector3(0, 0, -0.8),
  juggle: new THREE.Vector3(0, 0, -2.4),
  target: new THREE.Vector3(0, 0, -2.8),
};
const LANE_CONES = [-1.2, -2.0, -2.8, -3.6]; // the slalom, along the middle
const weave = (z: number) => 0.55 * Math.cos((Math.PI * (z + 1.2)) / 0.8); // past each cone on alternate sides
const GATE = -3.6; // the gate's two cones, 0.7 apart
const hoopAt = (s: number) => new THREE.Vector3(s * 1.55, 2.15, -(GOAL_LINE - 0.1));
const netAt = (x: number, y: number) => new THREE.Vector3(x, y, -(GOAL_LINE + 0.5));
const sideOf = (id: number) => (id % 2 ? 1 : -1); // which corner (or side) a card's drill aims at
// Two staggered rows along the far touchline, like a team photo, so no one stands in front of the next player.
const squadSpot = (i: number, n: number) => new THREE.Vector3(i % 2 ? -2.7 : -3.55, 0, 2.4 - i * Math.min(1.05, 8 / Math.max(1, n - 1)));

type Leg = { from: THREE.Vector3; to: THREE.Vector3 };
type Run = {
  id: number;
  drill: Drill;
  start: number;
  home: THREE.Vector3;
  at: THREE.Vector3;
  pos: THREE.Vector3;
  side: number;
  outcome: { right: boolean; t0: number; from?: THREE.Vector3; shot?: Leg; roll?: Leg; pass?: { from: THREE.Vector3; via: THREE.Vector3 }; bar?: boolean } | null;
  done?: number;
  face?: number;
};

export function Drills({ stage, squad, color, moments, onImpact, label }: { stage: SceneStage | null; squad: readonly SquadMember[]; color: string; moments: RefObject<Moments>; onImpact: (impact: Impact) => void; label: RefObject<HTMLDivElement | null> | undefined }) {
  const unit = useRef<THREE.Group | null>(null);
  const ball = useRef<THREE.Group>(null);
  const hoop = useRef<THREE.MeshBasicMaterial>(null);
  const cones = useRef<(THREE.Mesh | null)[]>([]);
  const moves = useRef<Moves>(standing());
  const tl = useRef<Run | null>(null);
  const tmp = useMemo(() => ({ a: new THREE.Vector3(), b: new THREE.Vector3() }), []);
  const impact = useRef(onImpact);
  useLayoutEffect(() => {
    impact.current = onImpact;
  });
  const [kitOn, setKitOn] = useState(false); // the player on the drill, back in the full kit
  const pin = usePin(label, "over");
  const active = stage ? stage.id - 1 : -1;
  const member = squad[active];
  const drill: Drill = stage?.drill ?? "dribble";

  useLayoutEffect(() => {
    if (!stage) {
      tl.current = null;
      return;
    }
    moves.current = standing();
    setKitOn(false);
    const kind = stage.drill ?? "dribble";
    const at = DRILL_AT[kind].clone();
    if (kind === "dribble") at.x = weave(at.z);
    tl.current = { id: stage.id, drill: kind, start: now(), home: squadSpot(active, squad.length), at, pos: squadSpot(active, squad.length), side: sideOf(stage.id), outcome: null };
    ball.current?.position.set(at.x + 0.3, 0.2, at.z - 0.38);
    cones.current.forEach((c) => c?.rotation.set(0, 0, 0));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- a new drill per card
  }, [stage?.id]);
  useEffect(() => {
    const T = tl.current;
    if (!stage?.resolvedAt || !T || T.id !== stage.id || T.outcome) return;
    T.outcome = { right: stage.result === "goal", t0: Math.max(now(), T.start + 1.3) };
  }, [stage]);

  useFrame((state, dt) => {
    const T = tl.current;
    const u = unit.current;
    const b = ball.current;
    if (!u || !b) return;
    cones.current.forEach((c) => c && (c.rotation.z *= 1 - Math.min(1, dt * 1.5))); // a knocked cone rocks back
    const el = label?.current;
    if (!T) {
      u.visible = b.visible = false;
      if (el) el.style.opacity = "0";
      return;
    }
    u.visible = b.visible = true;
    const n = now();
    const m = moments.current;
    const a = moves.current;
    const prev = tmp.b.copy(T.pos);
    const feet = (out: THREE.Vector3) => out.set(T.pos.x + 0.3, 0.2, T.pos.z - 0.38);
    const fly = (from: THREE.Vector3, to: THREE.Vector3, f: number, lift: number) => {
      b.position.lerpVectors(from, to, f);
      b.position.y += Math.sin(f * Math.PI) * lift;
    };
    // The moment the drill comes off, or doesn't.
    const result = (right: boolean, at: THREE.Vector3) => {
      if (T.done) return;
      T.done = n;
      if (right) {
        m.shake.bot = n;
        m.burst?.(at, color, 26, 4, 0.9, 0.13);
        m.burst?.(at, "#FFFFFF", 12, 3, 0.8, 0.1);
        setKitOn(true);
        impact.current({ id: T.id, kind: "goal" });
      } else {
        m.burst?.(at, "#FFFFFF", 12, 2.5, 0.6, 0.1);
        impact.current({ id: T.id, kind: "stop" });
      }
    };
    let face = Math.PI; // toward the goal
    a.attack = -1;
    a.walk = 0;
    if (!T.outcome || n < T.outcome.t0) {
      // Out from the touchline to the drill, then waiting for your answer, the ball at their feet.
      const k = clamp01((n - T.start) / 1.2);
      T.pos.lerpVectors(T.home, T.at, ease(k));
      a.walk = k < 1 ? 1 : 0;
      if (k >= 1) feet(b.position);
    } else {
      const O = T.outcome;
      const k = n - O.t0;
      O.from ??= b.position.clone();
      const after = T.done ? n - T.done : -1;
      if (T.drill === "dribble") {
        const end = O.right ? -4.4 : -2.2; // a miss loses it at the second cone
        const run = O.right ? 2 : 1.1;
        if (k < run) {
          T.pos.z = T.at.z + (end - T.at.z) * (k / run);
          T.pos.x = weave(T.pos.z);
          a.walk = 2;
          feet(b.position);
        } else if (O.right) {
          if (k < run + 0.45) a.attack = (k - run) / 0.45;
          if (k >= run + 0.15) {
            const shot = (O.shot ??= { from: b.position.clone(), to: netAt(T.side * 1.3, 0.45) });
            const f = clamp01((k - run - 0.15) / 0.45);
            fly(shot.from, shot.to, f, 0.3);
            if (f >= 1) result(true, shot.to);
          }
        } else {
          // The ball clips the cone and rolls off to the side.
          if (!O.roll) {
            O.roll = { from: b.position.clone(), to: new THREE.Vector3(1.7, 0.2, -2.5) };
            if (cones.current[1]) cones.current[1].rotation.z = 0.7;
            result(false, b.position.clone());
          }
          fly(O.roll.from, O.roll.to, clamp01((k - run) / 0.8), 0.1);
        }
      } else if (T.drill === "gates") {
        if (k < 0.45) a.attack = k / 0.45;
        if (k >= 0.25) {
          const pass = (O.pass ??= { from: b.position.clone(), via: new THREE.Vector3(O.right ? 0 : 0.33, 0.2, GATE) });
          const f = clamp01((k - 0.25) / (O.right ? 1.5 : 0.8));
          if (O.right) {
            fly(pass.from, netAt(0, 0.2), f, 0);
            if (f >= 1) result(true, netAt(0, 0.3));
          } else if (f < 1) fly(pass.from, pass.via, f, 0);
          else {
            if (!O.roll) {
              O.roll = { from: b.position.clone(), to: new THREE.Vector3(1.6, 0.2, -3.0) };
              if (cones.current[1]) cones.current[1].rotation.z = 0.7;
              result(false, b.position.clone());
            }
            fly(O.roll.from, O.roll.to, clamp01((k - 1.05) / 0.6), 0.1);
          }
        }
      } else if (T.drill === "juggle") {
        // Keepy-uppies: six touches and a volley into the net, or two and it drops.
        const touches = O.right ? 2.4 : 0.8;
        if (k < touches) {
          feet(b.position);
          b.position.y = 0.25 + Math.abs(Math.sin(k * Math.PI * 2.5)) * 1.0;
          a.attack = (k * 2.5) % 1 < 0.35 ? ((k * 2.5) % 1) / 0.35 : -1;
        } else if (O.right) {
          if (k < touches + 0.45) a.attack = (k - touches) / 0.45;
          const shot = (O.shot ??= { from: b.position.clone(), to: netAt(T.side * 0.9, 1.1) });
          const f = clamp01((k - touches) / 0.7);
          fly(shot.from, shot.to, f, 0.8);
          if (f >= 1) result(true, shot.to);
        } else {
          if (!O.roll) {
            O.roll = { from: b.position.clone(), to: new THREE.Vector3(1.4, 0.2, -1.8) };
            result(false, b.position.clone());
          }
          fly(O.roll.from, O.roll.to, clamp01((k - touches) / 0.9), 0.2);
        }
      } else {
        // Target practice: through the hoop in the top corner, or off the bar, or wide.
        if (k < 0.45) a.attack = k / 0.45;
        if (k >= 0.15) {
          if (!O.shot) {
            const s = T.side;
            O.bar = Math.random() < 0.5;
            O.shot = { from: b.position.clone(), to: O.right ? hoopAt(s) : O.bar ? new THREE.Vector3(s * 1.2, 2.9, -GOAL_LINE) : new THREE.Vector3(s * 3.1, 1.2, -(GOAL_LINE + 1.2)) };
          }
          const shot = O.shot;
          const f = clamp01((k - 0.15) / 0.55);
          if (f < 1) fly(shot.from, shot.to, f, 0.5);
          else if (O.right) {
            if (!T.done) {
              hoop.current?.color.set("#22C55E"); // lit up: through the hoop
              result(true, shot.to);
            }
            fly(shot.to, netAt(T.side * 1.7, 1.6), clamp01((k - 0.7) / 0.25), 0);
          } else {
            if (!T.done) result(false, shot.to);
            if (O.bar) fly(shot.to, tmp.a.set(T.side * 1.6, 0.2, -4.6), clamp01((k - 0.7) / 0.7), 0.6);
          }
        }
      }
      if (after >= 0) {
        a.cheer = O.right && after < 1.4;
        if (after > (O.right ? 1.4 : 0.8)) {
          // Back to the touchline.
          tmp.a.copy(T.home).sub(T.pos);
          const d = tmp.a.length();
          if (d > 0.05) {
            T.pos.addScaledVector(tmp.a.normalize(), Math.min(d, 2 * dt));
            a.walk = 1;
          }
        }
      }
    }
    // Facing the way they move; once back on the touchline, the pitch.
    const moved = prev.sub(T.pos).negate();
    if (moved.lengthSq() > 1e-6) face = Math.atan2(moved.x, moved.z);
    else if (T.done && T.pos.distanceTo(T.home) < 0.1) face = Math.PI / 2;
    T.face = T.face === undefined ? face : turnTo(T.face, face, dt * 10);
    u.position.copy(T.pos);
    u.rotation.y = T.face;
    if (el && member) {
      pin(tmp.a.copy(T.pos).setY(1.55 * sizeOf(member.cost) * KIT_SCALE * 0.67 + 0.3), state.camera, state.size);
      el.style.opacity = "1";
    }
  });

  return (
    <group>
      {/* The drill's kit: cones for the slalom or the gate, a hoop for target practice. */}
      {drill === "dribble" &&
        LANE_CONES.map((z, i) => (
          <mesh key={`d${i}`} ref={(c) => void (cones.current[i] = c)} position={[0, 0.21, z]}>
            <coneGeometry args={[0.16, 0.42, 12]} />
            <meshLambertMaterial color="#F97316" />
          </mesh>
        ))}
      {drill === "gates" &&
        [-0.35, 0.35].map((x, i) => (
          <mesh key={`g${i}`} ref={(c) => void (cones.current[i] = c)} position={[x, 0.21, GATE]}>
            <coneGeometry args={[0.16, 0.42, 12]} />
            <meshLambertMaterial color="#F97316" />
          </mesh>
        ))}
      {drill === "target" && stage && (
        <mesh key={stage.id} position={hoopAt(sideOf(stage.id))}>
          <torusGeometry args={[0.42, 0.05, 8, 28]} />
          <meshBasicMaterial ref={hoop} color="#FBBF24" />
        </mesh>
      )}
      {squad.map((m, i) =>
        i === active ? null : (
          <group key={`${m.id}-${m.restored ? 1 : 0}`} position={squadSpot(i, squad.length)} rotation-y={Math.PI / 2}>
            {/* smaller than the player on the drill: waiting, in the background */}
            <group scale={1.15}>
              <Waiting m={m} color={color} />
            </group>
          </group>
        ),
      )}
      <Ball ref={ball} visible={false} />
      <group
        ref={(g) => {
          unit.current = g;
          if (g) g.rotation.order = "YXZ";
        }}
        visible={false}
      >
        <group scale={1.55}>{member && stage && <Player key={`${stage.id}-${kitOn}`} cost={member.cost} color={kitOn ? color : BIB} number={member.number} moves={moves} />}</group>
      </group>
    </group>
  );
}

// A player waiting on the touchline, facing the pitch: in a grey bib while their card fades, in the full kit once restored.
function Waiting({ m, color }: { m: SquadMember; color: string }) {
  const moves = useRef<Moves>(standing());
  return <Player cost={m.cost} color={m.restored ? color : BIB} number={m.number} moves={moves} />;
}
