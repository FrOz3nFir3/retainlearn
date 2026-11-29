// The people on the 3D pitch (the prototype's ArenaScene.jsx, in its kit look): the campus's characters (campus/scene/
// kit.tsx) in team kits, moving with the kit's own clips. Each card played is a player in its side's kit, by what it
// plays as (bigger for harder questions; a captain's armband, a star striker's gold boots) with a squad number on the
// back, and a gold star over a card you know well. Each side has its goal with a keeper in front (you, as on your
// campus; a bot, its look from its name, so Pip always looks like Pip) and two defenders; the referee follows the play.
import { Suspense, useEffect, useMemo, useRef, useState } from "react";
import type { RefObject } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";
import type { Side } from "@retainlearn/core";
import { KitPerson, PEOPLE_COUNT, YOU_VARIANT } from "#features/campus/scene/kit.tsx";
import type { Dress, PersonApi } from "#features/campus/scene/kit.tsx";
import { COLORS } from "#features/campus/scene/util.ts";
import { GOAL_LINE, Goal, PITCH } from "./Venue.tsx";
import { BASE, KEEP, ahead, clamp, clamp01, ease, now, turnTo, usePin } from "./pitch.ts";
import type { Moments } from "./pitch.ts";

// A character is 0.67 tall, half of it head: at this size a keeper fills about two thirds of the goal, and the ball
// shows at a player's feet.
export const KIT_SCALE = 1.85;
export const GOLD = "#F5C542";
const TRIM = "#F8FAFC";
// Players' characters: never the one you are, who keeps your goal.
const outfield = (k: number): number => {
  const v = Math.abs(k) % (PEOPLE_COUNT - 1);
  return v >= YOU_VARIANT ? v + 1 : v;
};
// A footballer's kit: their side's shirt, dark shorts, white socks and dark boots, and the number on their back.
const kitFor = (shirt: string, number: number | null, extra?: Dress): Dress => ({ shirt, shorts: COLORS.ink, socks: TRIM, boots: COLORS.ink, number: number === null ? null : numberTexture(number), ...extra });

// How each cost plays (core's roleOf names it): bigger for harder questions, with the numbers such a player wears.
const ROLE_KIT: Record<number, { size: number; numbers: readonly number[]; armband?: boolean; star?: boolean }> = {
  1: { size: 0.85, numbers: [7, 11, 17, 19, 77] }, // Winger: small and quick
  2: { size: 1, numbers: [8, 14, 16, 18, 20] }, // Runner
  3: { size: 1.15, numbers: [6, 8, 10], armband: true }, // Captain
  4: { size: 1.35, numbers: [9, 10, 21, 99], star: true }, // Star Striker: gold boots
};
const roleKit = (cost: number) => ROLE_KIT[cost] ?? ROLE_KIT[2]!;
export const sizeOf = (cost: number): number => roleKit(cost).size;
export const squadNumber = (cost: number, k: number): number => {
  const list = roleKit(cost).numbers;
  return list[Math.abs(k) % list.length] ?? 10;
};

// Shirt numbers, each drawn once (white with a dark edge, to read on any kit's colour).
const NUMBERS = new Map<number, THREE.CanvasTexture>();
function numberTexture(n: number): THREE.CanvasTexture {
  const known = NUMBERS.get(n);
  if (known) return known;
  const canvas = Object.assign(document.createElement("canvas"), { width: 128, height: 128 });
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  const draw = () => {
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.clearRect(0, 0, 128, 128);
    ctx.font = '800 88px "Plus Jakarta Sans Variable", system-ui, sans-serif';
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.lineWidth = 10;
    ctx.strokeStyle = "rgba(15, 23, 42, 0.5)";
    ctx.strokeText(String(n), 64, 70);
    ctx.fillStyle = "#FFFFFF";
    ctx.fillText(String(n), 64, 70);
    texture.needsUpdate = true;
  };
  draw();
  document.fonts?.load('800 88px "Plus Jakarta Sans Variable"').then(draw, () => {});
  NUMBERS.set(n, texture);
  return texture;
}

// A five-pointed star, for a card you know well.
const STAR = (() => {
  const s = new THREE.Shape();
  for (let i = 0; i < 10; i++) {
    const r = i % 2 ? 0.085 : 0.2;
    const a = (i / 10) * Math.PI * 2 + Math.PI / 2;
    if (i) s.lineTo(Math.cos(a) * r, Math.sin(a) * r);
    else s.moveTo(Math.cos(a) * r, Math.sin(a) * r);
  }
  return s;
})();
function GoldStar({ y }: { y: number }) {
  const ref = useRef<THREE.Mesh>(null);
  useFrame(({ clock }) => {
    if (ref.current) ref.current.rotation.y = clock.elapsedTime * 2.5;
  });
  return (
    <mesh ref={ref} position-y={y}>
      <extrudeGeometry args={[STAR, { depth: 0.05, bevelEnabled: false }]} />
      <meshBasicMaterial color={GOLD} />
    </mesh>
  );
}

// What a player is doing, set each frame by whoever moves them: walking (1) or sprinting (2), the strike (0 to 1 through
// the kick, -1 for none), celebrating, knocked off the ball.
export type Moves = { walk: 0 | 1 | 2; attack: number; cheer: boolean; fall: boolean };
export const standing = (): Moves => ({ walk: 0, attack: -1, cheer: false, fall: false });

// A player: the kit's clips for a walk up the pitch, a sprint at goal, a quick strike, arms out when knocked off the
// ball, and jumping for joy after a goal. star: a card you know well. Facing +z.
export function Player({ cost, color, number, moves, star = false }: { cost: number; color: string; number: number; moves: RefObject<Moves>; star?: boolean }) {
  const role = roleKit(cost);
  const root = useRef<THREE.Group>(null);
  const person = useRef<PersonApi>(null);
  const dress = useMemo(() => kitFor(color, number, { boots: role.star ? GOLD : COLORS.ink, ...(role.armband ? { armband: TRIM } : {}) }), [color, number, role]);
  useFrame(({ clock }) => {
    const { walk, attack, cheer, fall } = moves.current;
    if (root.current) root.current.position.y = cheer ? Math.abs(Math.sin(clock.elapsedTime * 10)) * 0.25 : 0;
    const p = person.current;
    if (!p) return;
    if (attack >= 0) p.play("attack-kick-right", 2.2, true);
    else if (fall) p.play("fall");
    else if (cheer) p.play("jump");
    else if (walk) p.play(walk === 2 ? "sprint" : "walk", walk === 2 ? 1.3 : 0.9);
    else p.play("idle");
  });
  return (
    <group ref={root} scale={role.size}>
      <Suspense fallback={null}>
        <KitPerson ref={person} variant={outfield(number * 5 + cost * 3)} dress={dress} scale={KIT_SCALE} />
      </Suspense>
      {star && <GoldStar y={2.05} />}
    </group>
  );
}

// A side's goal and its keeper: white posts and a net in the side's colour, the keeper in front in gloves with the 1 on
// their back. A goal against bulges the net and flashes it red. The keeper waits crouched while an attack comes in
// (shuffling across the goal), dives the way the shot goes, jumps when their side scores or stops one, and sits on the
// grass when beaten. The ring round them: whose turn it is. name: the bot's (its look comes from it); empty: no keeper.
const seedOf = (name: string) => [...name].reduce((n, ch) => (n * 31 + ch.charCodeAt(0)) % 100003, 7);
const RED = new THREE.Color("#F43F5E");
export function Keeper({ side, color, name, active, answering, winner, moments, empty = false }: { side: Side; color: string; name: string; active: boolean; answering: boolean; winner: Side | "draw" | null; moments: RefObject<Moments>; empty?: boolean }) {
  const ring = useRef<THREE.Mesh>(null);
  const ringMat = useRef<THREE.MeshBasicMaterial>(null);
  const net = useRef<THREE.Group>(null);
  const netMat = useRef<THREE.LineBasicMaterial>(null);
  const keeper = useRef<THREE.Group>(null);
  const person = useRef<PersonApi>(null);
  const beaten = winner !== null && winner !== side && winner !== "draw";
  const tint = useMemo(() => new THREE.Color(beaten ? COLORS.cold : color), [color, beaten]);
  const dress = useMemo(() => kitFor(color, 1, { gloves: COLORS.amber }), [color]);
  useEffect(() => {
    const m = moments.current;
    if (keeper.current) m.keepers[side] = keeper.current; // where a ball they hold is
    return () => void delete m.keepers[side];
  }, [moments, side]);

  useFrame(({ clock }) => {
    const t = clock.elapsedTime;
    const n = now();
    const m = moments.current;
    const since = n - m.shake[side];
    const hit = since > 0 && since < 0.8 ? 1 - since / 0.8 : 0;
    if (net.current) net.current.scale.z = 1 + hit * 0.55;
    netMat.current?.color.copy(tint).lerp(RED, hit);
    if (ring.current && ringMat.current) {
      ring.current.visible = active && !winner;
      ringMat.current.opacity = 0.35 + Math.sin(t * 4) * 0.2;
    }
    const k = keeper.current;
    if (!k) return;
    const dive = m.dive[side];
    const d = dive ? n - dive.at : 9;
    const cheer = winner === side || n - m.cheer[side] < 1.2;
    if (dive && d >= 0 && d < 1.6) {
      // The save: at full stretch just as the ball arrives, the way it's going (but not always far enough); down a
      // moment, then back up.
      const s = d < 0.3 ? ease(d / 0.3) : d < 1.1 ? 1 : 1 - (d - 1.1) / 0.5;
      const dir = dive.dir * (side === "me" ? -1 : 1); // the ball's side, in this goal's own left and right
      k.position.set(dir * 0.3 * s, dir ? 0.3 * s : 0.4 * Math.sin(Math.min(1, d / 0.6) * Math.PI), 0);
      k.rotation.z = -dir * 0.85 * s;
    } else {
      k.position.set(answering ? Math.sin(t * 2.4) * 0.18 : 0, cheer && !beaten ? Math.abs(Math.sin(t * 9)) * 0.35 : 0, 0);
      k.rotation.z -= k.rotation.z * 0.08;
    }
    const p = person.current;
    if (!p) return;
    if (d >= 0 && d < 1.1) p.play("jump", 1, true);
    else if (beaten) p.play("sit", 1, true);
    else if (cheer) p.play("jump");
    else p.play(answering ? "crouch" : "idle");
  });

  return (
    <group position={BASE[side]} rotation-y={side === "me" ? Math.PI : 0}>
      <mesh ref={ring} rotation-x={-Math.PI / 2} position={[0, 0.04, -KEEP]} visible={false}>
        <ringGeometry args={[1.05, 1.3, 40]} />
        <meshBasicMaterial ref={ringMat} color={COLORS.lit} transparent opacity={0.4} />
      </mesh>
      <group position-z={-(GOAL_LINE - BASE.me.z)}>
        <Goal color={color} net={net} netMat={netMat} />
      </group>
      <group position-z={-KEEP}>
        <group ref={keeper} scale={1.5}>
          {!empty && (
            <group scale={0.95}>
              <Suspense fallback={null}>
                <KitPerson ref={person} variant={side === "me" ? YOU_VARIANT : outfield(seedOf(name))} dress={dress} scale={KIT_SCALE} />
              </Suspense>
            </group>
          )}
        </group>
      </group>
    </group>
  );
}

// Where a side's two defenders stand: either side of the lane, a little way out from their keeper.
export const defenderHome = (side: Side, i: number): THREE.Vector3 => new THREE.Vector3((i ? 1 : -1) * 1.7, 0, BASE[side].z + ahead(side) * 1.9);
// How long the defenders take to reach an attacker at `spot` (the one further away sets the time).
export const tackleRun = (side: Side, spot: THREE.Vector3): number => clamp(Math.max(defenderHome(side, 0).distanceTo(spot), defenderHome(side, 1).distanceTo(spot)) / 9, 0.35, 0.85);

// A side's two defenders, in its kit. When their side knows the answer they sprint to the attacker, one either side, and
// one wins the ball (moments.tackle), keeps it, and passes it to their side's next attacker (moments.kick). When it
// doesn't, they still slide in as the attacker goes past, miss, get up and chase back toward goal (moments.chase).
// Then they jog back into position. Where they are is shared (moments.defenders), for the ball.
const NUMBERS_AT_THE_BACK = [2, 3, 4, 5, 6, 12, 15, 22, 23, 24];
export function Defenders({ side, color, moments }: { side: Side; color: string; moments: RefObject<Moments> }) {
  const players = useRef<(THREE.Group | null)[]>([]);
  const people = useRef<(PersonApi | null)[]>([]);
  const homes = useMemo(() => [0, 1].map((i) => defenderHome(side, i)), [side]);
  const [pair] = useState(() => {
    const k = Math.floor(Math.random() * 1e6);
    return [0, 1].map((i) => ({ number: NUMBERS_AT_THE_BACK[(k + i * 3) % NUMBERS_AT_THE_BACK.length] ?? 4, variant: outfield(k + i * 5) }));
  });
  const dresses = useMemo(() => pair.map((p) => kitFor(color, p.number)), [pair, color]);
  const spot = useMemo(() => new THREE.Vector3(), []);
  const chaseTo = useMemo(() => new THREE.Vector3(), []);
  useFrame((_, dt) => {
    const m = moments.current;
    const n = now();
    const T = m.tackle[side];
    const k = T ? n - T.at : Infinity;
    const C = m.chase[side];
    const kc = C ? n - C.at : Infinity;
    players.current.forEach((p, i) => {
      const home = homes[i];
      if (!p || !home) return;
      let pace = 0;
      let lean = 0;
      let face = side === "me" ? Math.PI : 0; // up the pitch
      if (T && k < T.run + 1.7) {
        spot.copy(T.spot).setX(T.spot.x + (i ? 0.55 : -0.55));
        if (k < T.run) {
          p.position.lerpVectors(home, spot, ease(k / T.run));
          face = Math.atan2(spot.x - home.x, spot.z - home.z);
          pace = 2;
        } else if (k < T.run + 0.5) {
          p.position.copy(spot);
          face = Math.atan2(T.spot.x - spot.x, T.spot.z - spot.z) || face;
          lean = Math.sin(clamp01((k - T.run) / 0.5) * Math.PI); // the slide tackle
        } else {
          const back = clamp01((k - T.run - 0.5) / 1.2);
          p.position.lerpVectors(spot, home, back);
          if (back < 1) face = Math.atan2(home.x - spot.x, home.z - spot.z);
          pace = back < 1 ? 1 : 0;
        }
      } else if (C && kc < C.dash + 2.6) {
        // Beaten: a sliding tackle just as the attacker reaches their line, a miss, then up and chasing back toward goal,
        // a step too late; then home.
        const along = C.to.z - C.from.z;
        const cross = along ? clamp01((home.z - C.from.z) / along) : 0;
        const lunge = Math.max(0, C.dash * cross ** (1 / 1.6) - 0.2);
        spot.set(i ? 0.45 : -0.45, 0, home.z);
        chaseTo.set(i ? 0.9 : -0.9, 0, C.to.z);
        if (kc < lunge) {
          p.position.copy(home);
          face = Math.atan2(C.from.x - home.x, C.from.z - home.z);
        } else if (kc < lunge + 0.4) {
          const f = (kc - lunge) / 0.4;
          p.position.lerpVectors(home, spot, ease(f));
          face = Math.atan2(spot.x - home.x, spot.z - home.z);
          lean = Math.sin(f * Math.PI);
        } else if (kc < C.dash + 0.9) {
          const f = clamp01((kc - lunge - 0.4) / Math.max(0.3, C.dash + 0.5 - lunge));
          p.position.lerpVectors(spot, chaseTo, f);
          face = Math.atan2(chaseTo.x - spot.x, chaseTo.z - spot.z);
          pace = 2;
        } else {
          const f = clamp01((kc - C.dash - 0.9) / 1.5);
          p.position.lerpVectors(chaseTo, home, f);
          if (f < 1) face = Math.atan2(home.x - chaseTo.x, home.z - chaseTo.z);
          pace = f < 1 ? 1 : 0;
        }
      } else {
        p.position.copy(home);
      }
      p.rotation.y = turnTo(p.rotation.y, face, dt * 10);
      p.rotation.x = lean * 0.5;
      // A lunge at the ball for a tackle and a strike for a pass, both the kit's kick; sprinting in, jogging back.
      const K = m.kick;
      const kk = K && K.side === side && K.i === i ? (n - K.at) / 0.35 : 9;
      const person = people.current[i];
      if (kk < 1 || lean > 0.05) person?.play("attack-kick-right", 1.6, true);
      else if (pace) person?.play("sprint", pace === 2 ? 1.4 : 0.9);
      else person?.play("idle");
    });
  });
  return (
    <group>
      {pair.map((who, i) => (
        <group
          key={i}
          ref={(g) => {
            players.current[i] = g;
            if (!g) return;
            g.rotation.order = "YXZ"; // turn, then lean into the tackle
            (moments.current.defenders[side] ??= [])[i] = g;
          }}
          position={homes[i]}
          rotation-y={side === "me" ? Math.PI : 0}
        >
          <group scale={1.5}>
            <Suspense fallback={null}>
              <KitPerson ref={(r) => void (people.current[i] = r)} variant={who.variant} dress={dresses[i]} scale={KIT_SCALE} />
            </Suspense>
          </group>
        </group>
      ))}
    </group>
  );
}

// The referee, all in black, stands near the touchline watching the ball and, once the play is a few steps away, jogs to
// catch up, facing the way they run. On every call (a goal, or a stop) they blow the whistle and point; their call shows
// in a bubble over their head (anchor).
const REF_KIT: Dress = { shirt: "#1F2937", shorts: "#111827", socks: "#111827", boots: "#111827" };
export function Referee({ moments, anchor }: { moments: RefObject<Moments>; anchor: RefObject<HTMLDivElement | null> | undefined }) {
  const root = useRef<THREE.Group>(null);
  const person = useRef<PersonApi>(null);
  const head = useMemo(() => new THREE.Vector3(), []);
  const heard = useRef(-9);
  const placed = useRef(false);
  const jogging = useRef(false);
  const pin = usePin(anchor, "over");
  useFrame((state, dt) => {
    const r = root.current;
    if (!r) return;
    const n = now();
    const m = moments.current;
    const f = m.focus;
    const dz = (f ? clamp(f.z * 0.85, -4.2, 4.2) : 0) - r.position.z;
    // Still until the play is a few steps away, then a jog until level with it again.
    if (!jogging.current && Math.abs(dz) > 1.1) jogging.current = true;
    if (jogging.current && Math.abs(dz) < 0.1) jogging.current = false;
    const moving = jogging.current;
    if (moving) r.position.z += Math.sign(dz) * Math.min(Math.abs(dz), 2.8 * dt);
    const face = moving ? (dz > 0 ? 0 : Math.PI) : f ? Math.atan2(f.x - r.position.x, f.z - r.position.z) : Math.PI / 2;
    r.rotation.y = turnTo(r.rotation.y, face, dt * 9);
    const since = n - m.whistle;
    if (since >= 0 && since < 1.2) person.current?.play("interact-right", 1, true);
    else person.current?.play(moving ? "sprint" : "idle", 0.9);
    if (m.whistle !== heard.current) {
      heard.current = m.whistle;
      if (since < 0.5) m.burst?.(r.position.clone().setY(2.5), "#FFFFFF", 10, 1.6, 0.6, 0.1);
    }
    const el = anchor?.current;
    if (el) {
      pin(head.copy(r.position).setY(2.95), state.camera, state.size);
      if (!placed.current) {
        placed.current = true;
        el.style.visibility = "visible";
      }
    }
  });
  return (
    <group ref={root} position={[-(PITCH.w / 2 - 0.8), 0, 0]} rotation-y={Math.PI / 2}>
      <group scale={1.45}>
        <Suspense fallback={null}>
          <KitPerson ref={person} variant={9} dress={REF_KIT} scale={KIT_SCALE} />
        </Suspense>
      </group>
    </group>
  );
}
