// The stadium (the prototype's scene/Venue.jsx): one venue, drawn small on the campus (campus/scene/Stadium.tsx) and
// full size around a match, the daily penalties and training (this folder's scenes), so the place you walk into is the
// place you play in. An oval bowl of tiered stands all the way round, a running track with its lanes, a striped pitch
// with its lines, two goals with nets, floodlights on the rim, and LED boards along both touchlines. The pitch runs
// along z, a goal at each end. With reduced motion, the corner flags hold still.
import { useEffect, useLayoutEffect, useMemo, useRef } from "react";
import type { MutableRefObject, Ref } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { FAN_VARIANTS, useFans } from "#features/campus/scene/kit.tsx";
import { COLORS, prefersReducedMotion, roundedRectShape } from "#features/campus/scene/util.ts";

export const PITCH = { w: 8.4, d: 13.6 };
export const GOAL = { w: 4.6, h: 2.9, d: 1.4 }; // a goal's mouth and its net's depth
export const GOAL_LINE = PITCH.d / 2 - 0.3; // the end lines, where the goals stand
export const BOWL = { rx: 7.75, rz: 10.85, step: 0.8, tiers: 4 };
export const tierHeight = (t: number): number => 0.5 + t * 0.55;
export const BOWL_EDGE = { rx: BOWL.rx + BOWL.tiers * BOWL.step, rz: BOWL.rz + BOWL.tiers * BOWL.step }; // the outside of the top tier
// The floodlights' colour: warm white; amber while goals count double (the last turns: "exam time", the prototype
// called it); red in a golden goal.
export type Rim = "normal" | "exam" | "overtime";
export const LAMP: Record<Rim, string> = { normal: "#FFF1C9", exam: "#FFB020", overtime: "#FF4D6D" };
const BOARD: Record<Rim, string> = { normal: "#3B33C4", exam: "#B45309", overtime: "#BE123C" };

const ellipse = (rx: number, rz: number) => {
  const s = new THREE.Shape();
  s.absellipse(0, 0, rx, rz, 0, Math.PI * 2, false, 0);
  return new THREE.ShapeGeometry(s, 64);
};

// One tier of the bowl: an elliptical ring `width` deep and `height` tall.
function tierGeometry(rx: number, rz: number, width: number, height: number): THREE.BufferGeometry {
  const outer = new THREE.Shape();
  outer.absellipse(0, 0, rx + width, rz + width, 0, Math.PI * 2, false, 0);
  const hole = new THREE.Path();
  hole.absellipse(0, 0, rx, rz, 0, Math.PI * 2, true, 0);
  outer.holes.push(hole);
  const g = new THREE.ExtrudeGeometry(outer, { depth: height, bevelEnabled: false, curveSegments: 72 });
  g.rotateX(-Math.PI / 2); // stood up: the ring lies on the ground and rises `height`
  return g;
}

// A lane line on the track: an ellipse drawn as a line.
function laneGeometry(rx: number, rz: number): THREE.BufferGeometry {
  const points = new THREE.EllipseCurve(0, 0, rx, rz, 0, Math.PI * 2).getPoints(96).map((p) => new THREE.Vector3(p.x, 0.02, p.y));
  return new THREE.BufferGeometry().setFromPoints(points);
}

// A flat strip on the ground, as geometry to merge (the pitch's lines and stripes each draw as one mesh).
const strip = (w: number, d: number, x: number, y: number, z: number) => new THREE.PlaneGeometry(w, d).rotateX(-Math.PI / 2).translate(x, y, z);

// Every white line on the pitch in one mesh: the halfway line, the centre circle, the end and touch lines, and a box at
// each end.
function linesGeometry(): THREE.BufferGeometry {
  const y = 0.035;
  const parts = [
    strip(PITCH.w - 0.6, 0.08, 0, y, 0),
    new THREE.RingGeometry(1.15, 1.25, 48).rotateX(-Math.PI / 2).translate(0, y, 0),
    ...[-1, 1].map((s) => strip(PITCH.w - 0.6, 0.07, 0, y, s * GOAL_LINE)),
    ...[-1, 1].map((s) => strip(0.07, PITCH.d - 0.6, s * (PITCH.w / 2 - 0.3), y, 0)),
    ...[-1, 1].flatMap((s) => [strip(4.4, 0.07, 0, y, s * (GOAL_LINE - 2.3)), ...[-1, 1].map((x) => strip(0.07, 2.3, x * 2.2, y, s * (GOAL_LINE - 1.15)))]),
  ];
  const merged = mergeGeometries(parts) ?? new THREE.BufferGeometry();
  parts.forEach((g) => g.dispose());
  return merged;
}

// The running track with its lanes, and the pitch: its stripes and its lines.
export function Pitch() {
  const track = useMemo(() => ellipse(7.3, 10.4), []);
  const lanes = useMemo(() => [6.75, 7.0].map((r) => laneGeometry(r, r + 3.1)), []);
  const pitch = useMemo(() => new THREE.ShapeGeometry(roundedRectShape(PITCH.w, PITCH.d, 0.5)), []);
  const stripes = useMemo(() => {
    const bands = [1, 3, 5].map((i) => strip(PITCH.w - 0.3, PITCH.d / 7, 0, 0.02, -PITCH.d / 2 + (i + 0.5) * (PITCH.d / 7)));
    const merged = mergeGeometries(bands) ?? new THREE.BufferGeometry();
    bands.forEach((g) => g.dispose());
    return merged;
  }, []);
  const lines = useMemo(linesGeometry, []);
  useEffect(() => () => [track, pitch, stripes, lines, ...lanes].forEach((g) => g.dispose()), [track, pitch, stripes, lines, lanes]);
  return (
    <group>
      <mesh geometry={track} rotation-x={-Math.PI / 2} position-y={-0.01} receiveShadow>
        <meshLambertMaterial color="#9C97EE" />
      </mesh>
      {lanes.map((g, i) => (
        <lineLoop key={i} geometry={g}>
          <lineBasicMaterial color="#FFFFFF" transparent opacity={0.7} />
        </lineLoop>
      ))}
      <mesh geometry={pitch} rotation-x={-Math.PI / 2} position-y={0.01} receiveShadow>
        <meshLambertMaterial color="#6FC283" />
      </mesh>
      <mesh geometry={stripes} receiveShadow>
        <meshLambertMaterial color="#63B677" />
      </mesh>
      <mesh geometry={lines}>
        <meshBasicMaterial color="#FFFFFF" transparent opacity={0.85} />
      </mesh>
    </group>
  );
}

// The bowl: seats in white and lavender, and an indigo rim.
export function Stands() {
  const tiers = useMemo(() => Array.from({ length: BOWL.tiers }, (_, t) => tierGeometry(BOWL.rx + t * BOWL.step, BOWL.rz + t * BOWL.step, BOWL.step, tierHeight(t))), []);
  useEffect(() => () => tiers.forEach((g) => g.dispose()), [tiers]);
  return tiers.map((g, t) => (
    <mesh key={t} geometry={g} castShadow receiveShadow>
      <meshLambertMaterial color={t === BOWL.tiers - 1 ? COLORS.indigo : t % 2 ? "#E6E7F7" : "#FAFAFE"} />
    </mesh>
  ));
}

// Every seat in the bowl's lower tiers, about 0.55 apart round each tier, facing the pitch (face: the turn about y). i
// counts the seats.
export type Seat = { x: number; z: number; y: number; face: number; i: number };
export function seats(): Seat[] {
  const list: Seat[] = [];
  for (let t = 0; t < BOWL.tiers - 1; t++) {
    const rx = BOWL.rx + (t + 0.5) * BOWL.step;
    const rz = BOWL.rz + (t + 0.5) * BOWL.step;
    const n = Math.round((Math.PI * 2 * Math.sqrt((rx * rx + rz * rz) / 2)) / 0.55);
    for (let k = 0; k < n; k++) {
      const a = ((k + (t % 2) * 0.5) / n) * Math.PI * 2;
      const x = Math.cos(a) * rx;
      const z = Math.sin(a) * rz;
      list.push({ x, z, y: tierHeight(t), face: Math.atan2(-x, -z), i: list.length });
    }
  }
  return list;
}

// Supporters in the stands between matches (on the campus): one seat in four, standing, in the campus colours. A match's
// crowd is the same characters, every seat filled.
const SUPPORTERS = [COLORS.indigo, COLORS.amber, COLORS.indigo, "#FFFFFF", COLORS.amber, "#E2E8F0"];
export function Supporters() {
  const baked = useFans();
  const refs = useRef<Record<string, THREE.InstancedMesh | null>>({});
  const groups = useMemo(() => {
    const few = seats().filter((s) => s.i % 4 === 0);
    return Array.from({ length: FAN_VARIANTS }, (_, v) => few.filter((_, j) => j % FAN_VARIANTS === v));
  }, []);
  const shirtMat = useMemo(() => new THREE.MeshLambertMaterial({ color: "#FFFFFF" }), []);
  useEffect(() => () => shirtMat.dispose(), [shirtMat]);
  useLayoutEffect(() => {
    const dummy = new THREE.Object3D();
    const shirt = new THREE.Color();
    groups.forEach((list, v) => {
      const body = refs.current[`b${v}`];
      const top = refs.current[`s${v}`];
      if (!body || !top) return;
      list.forEach((f, j) => {
        dummy.position.set(f.x, f.y, f.z);
        dummy.rotation.set(0, f.face, 0);
        dummy.scale.setScalar(1.25);
        dummy.updateMatrix();
        body.setMatrixAt(j, dummy.matrix);
        top.setMatrixAt(j, dummy.matrix);
        top.setColorAt(j, shirt.set(SUPPORTERS[(f.i * 7 + v) % SUPPORTERS.length] ?? "#FFFFFF"));
      });
      for (const mesh of [body, top]) {
        mesh.instanceMatrix.needsUpdate = true;
        mesh.computeBoundingSphere();
      }
      if (top.instanceColor) top.instanceColor.needsUpdate = true;
    });
  }, [groups, baked]);
  return baked.flatMap((poses, v) => {
    const standing = poses[0];
    const count = groups[v]?.length ?? 0;
    if (!standing || !count) return [];
    return [
      <instancedMesh key={`b${v}`} ref={(m) => void (refs.current[`b${v}`] = m)} args={[standing.body, standing.material, count]} />,
      <instancedMesh key={`s${v}`} ref={(m) => void (refs.current[`s${v}`] = m)} args={[standing.shirt, shirtMat, count]} />,
    ];
  });
}

// LED boards along both touchlines, leaning back so a camera up in the stands can read them. boards: collects their
// screens, for a match to pulse.
export function LedBoards({ texture, boards }: { texture: THREE.Texture; boards?: MutableRefObject<(THREE.Mesh | null)[]> }) {
  return [-1, 1].map((sx, i) => (
    <group key={sx} position={[sx * (PITCH.w / 2 + 0.6), 0.22, 0]} rotation={[-0.95, sx < 0 ? Math.PI / 2 : -Math.PI / 2, 0, "YXZ"]}>
      <mesh position-z={-0.05}>
        <boxGeometry args={[11.4, 0.48, 0.08]} />
        <meshLambertMaterial color={COLORS.ink} />
      </mesh>
      <mesh ref={boards ? (m) => void (boards.current[i] = m) : undefined}>
        <planeGeometry args={[11.2, 0.4]} />
        <meshBasicMaterial map={texture} toneMapped={false} />
      </mesh>
    </group>
  ));
}

// Floodlights round the rim, in the rim's colour. lamps: collects the lamps, for a match to pulse.
export function Floodlights({ rim = "normal", lamps }: { rim?: Rim; lamps?: MutableRefObject<(THREE.Mesh | null)[]> }) {
  return [-1, 1].flatMap((sx, xi) =>
    [-1, 1].map((sz, zi) => (
      <group key={`${sx}${sz}`} position={[sx * (BOWL.rx + 2.9), 0, sz * (BOWL.rz - 1.2)]} rotation-y={Math.atan2(-sx, -sz)}>
        <mesh position-y={3.6} castShadow>
          <cylinderGeometry args={[0.1, 0.16, 7.2, 8]} />
          <meshLambertMaterial color="#5B5F8F" />
        </mesh>
        <mesh ref={lamps ? (m) => void (lamps.current[xi * 2 + zi] = m) : undefined} position={[0, 7.3, 0]}>
          <boxGeometry args={[1.5, 0.65, 0.35]} />
          <meshStandardMaterial color="#FFFFFF" emissive={LAMP[rim]} emissiveIntensity={1} />
        </mesh>
      </group>
    )),
  );
}

// The LED boards' message, drawn on a canvas (no font files in the scene, so it keeps to the site's security policy),
// twice along the board, in the rim's colour.
export function useLedTexture(text: string, rim: Rim = "normal"): THREE.CanvasTexture {
  const canvas = useMemo(() => Object.assign(document.createElement("canvas"), { width: 1024, height: 36 }), []);
  const texture = useMemo(() => {
    const t = new THREE.CanvasTexture(canvas);
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 4;
    return t;
  }, [canvas]);
  useEffect(() => {
    let live = true;
    const draw = () => {
      const ctx = canvas.getContext("2d");
      if (!live || !ctx) return;
      ctx.fillStyle = BOARD[rim];
      ctx.fillRect(0, 0, 1024, 36);
      ctx.font = '800 24px "Plus Jakarta Sans Variable", system-ui, sans-serif';
      ctx.textBaseline = "middle";
      ctx.textAlign = "center";
      ctx.fillStyle = "#FFFFFF";
      ctx.fillText(text, 256, 19, 500);
      ctx.fillText(text, 768, 19, 500);
      texture.needsUpdate = true;
    };
    draw();
    document.fonts?.load('800 24px "Plus Jakarta Sans Variable"').then(draw, () => {});
    return () => void (live = false);
  }, [canvas, texture, rim, text]);
  useEffect(() => () => texture.dispose(), [texture]);
  return texture;
}

// A goal's net: back, roof and sides as a square mesh of lines, the mouth open. Built once for every goal.
const NET = (() => {
  const { w, h, d } = GOAL;
  const cell = 0.25;
  const points: number[] = [];
  const line = (a: readonly number[], b: readonly number[]) => points.push(...a, ...b);
  for (let x = -w / 2; x <= w / 2 + 1e-6; x += cell) {
    line([x, 0, -d], [x, h, -d]);
    line([x, h, 0], [x, h, -d]);
  }
  for (let y = 0; y <= h + 1e-6; y += cell) {
    line([-w / 2, y, -d], [w / 2, y, -d]);
    line([-w / 2, y, 0], [-w / 2, y, -d]);
    line([w / 2, y, 0], [w / 2, y, -d]);
  }
  for (let z = 0; z >= -d - 1e-6; z -= cell) {
    line([-w / 2, h, z], [w / 2, h, z]);
    line([-w / 2, 0, z], [-w / 2, h, z]);
    line([w / 2, 0, z], [w / 2, h, z]);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(points, 3));
  return g;
})();

// A goal on its line, the mouth facing +z (the pitch) and the net behind: white posts and crossbar, the net in `color`,
// and the corner flags in it too. net and netMat: the net's group and line material, for a match to bulge and flash on
// a goal.
export function Goal({ color, net, netMat }: { color: string; net?: Ref<THREE.Group>; netMat?: Ref<THREE.LineBasicMaterial> }) {
  return (
    <group>
      {[-1, 1].map((s) => (
        <mesh key={s} position={[(s * GOAL.w) / 2, GOAL.h / 2, 0]} castShadow>
          <cylinderGeometry args={[0.08, 0.08, GOAL.h, 10]} />
          <meshLambertMaterial color="#FFFFFF" />
        </mesh>
      ))}
      <mesh position-y={GOAL.h} rotation-z={Math.PI / 2} castShadow>
        <cylinderGeometry args={[0.08, 0.08, GOAL.w + 0.16, 10]} />
        <meshLambertMaterial color="#FFFFFF" />
      </mesh>
      <group ref={net}>
        <lineSegments geometry={NET}>
          <lineBasicMaterial ref={netMat} color={color} transparent opacity={0.85} />
        </lineSegments>
        <mesh position={[0, GOAL.h / 2, -GOAL.d]}>
          <planeGeometry args={[GOAL.w, GOAL.h]} />
          <meshBasicMaterial color={color} transparent opacity={0.14} depthWrite={false} side={THREE.DoubleSide} />
        </mesh>
      </group>
      {[-1, 1].map((s) => (
        <CornerFlag key={s} x={s * (PITCH.w / 2 - 0.3)} color={color} />
      ))}
    </group>
  );
}

// A corner flag in the goal's colour, waving (still, with reduced motion).
function CornerFlag({ x, color }: { x: number; color: string }) {
  const cloth = useRef<THREE.Group>(null);
  const still = useMemo(prefersReducedMotion, []);
  useFrame(({ clock }) => {
    if (cloth.current && !still) cloth.current.rotation.y = Math.sin(clock.elapsedTime * 3 + x) * 0.4;
  });
  return (
    <group position-x={x}>
      <mesh position-y={0.55}>
        <cylinderGeometry args={[0.03, 0.03, 1.1, 6]} />
        <meshLambertMaterial color="#FFFFFF" />
      </mesh>
      <group ref={cloth} position-y={0.95}>
        <mesh position-x={0.18}>
          <boxGeometry args={[0.36, 0.24, 0.02]} />
          <meshLambertMaterial color={color} />
        </mesh>
      </group>
    </group>
  );
}
