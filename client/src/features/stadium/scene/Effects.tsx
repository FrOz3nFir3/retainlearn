// The 3D pitch's bits of celebration (the prototype's Particles and Confetti): one pool of little pieces for every burst
// (sparks on a goal, a card landing, a pass's glow, the referee's whistle), and confetti over the winner's half.
import { useEffect, useMemo, useRef } from "react";
import type { RefObject } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";
import type { Side } from "@retainlearn/core";
import { PITCH } from "./Venue.tsx";
import { BASE } from "./pitch.ts";
import type { Moments } from "./pitch.ts";

const SPARKS = 140;
type Spark = { p: THREE.Vector3; v: THREE.Vector3; life: number; max: number; size: number };

// Shared through moments.burst: pieces thrown up from a point, falling and bouncing as they fade.
export function Particles({ moments }: { moments: RefObject<Moments> }) {
  const mesh = useRef<THREE.InstancedMesh>(null);
  const parts = useMemo<Spark[]>(() => Array.from({ length: SPARKS }, () => ({ p: new THREE.Vector3(), v: new THREE.Vector3(), life: 0, max: 1, size: 0.12 })), []);
  const dummy = useMemo(() => new THREE.Object3D(), []);
  const next = useRef(0);
  useEffect(() => {
    const m = mesh.current;
    if (!m) return;
    const color = new THREE.Color("#FFFFFF");
    for (let i = 0; i < SPARKS; i++) m.setColorAt(i, color);
    const shared = moments.current;
    shared.burst = (at, hex, count = 16, speed = 4, life = 0.7, size = 0.14) => {
      color.set(hex);
      for (let i = 0; i < count; i++) {
        const k = next.current++ % SPARKS;
        const q = parts[k];
        if (!q) continue;
        q.p.copy(at);
        q.v.set((Math.random() - 0.5) * 2 * speed, speed * (0.3 + Math.random() * 0.9), (Math.random() - 0.5) * 2 * speed);
        q.max = q.life = life * (0.6 + Math.random() * 0.6);
        q.size = size * (0.6 + Math.random() * 0.8);
        m.setColorAt(k, color);
      }
      if (m.instanceColor) m.instanceColor.needsUpdate = true;
    };
    return () => void (shared.burst = null);
  }, [moments, parts]);
  useFrame((_, dt) => {
    const m = mesh.current;
    if (!m) return;
    let alive = 0;
    parts.forEach((q, i) => {
      if (q.life > 0) {
        q.life -= dt;
        q.v.y -= 9 * dt;
        q.p.addScaledVector(q.v, dt);
        if (q.p.y < 0.05) {
          q.p.y = 0.05;
          q.v.set(q.v.x * 0.5, Math.abs(q.v.y) * 0.25, q.v.z * 0.5);
        }
        alive++;
      }
      dummy.position.copy(q.p);
      dummy.rotation.set(q.life * 7, q.life * 5, 0);
      dummy.scale.setScalar(q.life > 0 ? q.size * Math.min(1, (q.life / q.max) * 2) : 0);
      dummy.updateMatrix();
      m.setMatrixAt(i, dummy.matrix);
    });
    m.instanceMatrix.needsUpdate = true;
    m.visible = alive > 0;
  });
  return (
    <instancedMesh ref={mesh} args={[undefined, undefined, SPARKS]} visible={false} frustumCulled={false}>
      <boxGeometry args={[1, 1, 1]} />
      <meshBasicMaterial />
    </instancedMesh>
  );
}

const CONFETTI = 90;
const CONFETTI_COLORS = ["#F59E0B", "#34B27D", "#E8604C", "#0EA5A4", "#9B6BDF", "#6366F1", "#F472B6", "#FFFFFF"];

// Confetti falling over the winner's half of the pitch, round and round.
export function Confetti({ side }: { side: Side }) {
  const mesh = useRef<THREE.InstancedMesh>(null);
  const bits = useMemo(
    () =>
      Array.from({ length: CONFETTI }, () => ({
        x: (Math.random() - 0.5) * PITCH.w,
        z: BASE[side].z * 0.5 + (Math.random() - 0.5) * PITCH.d * 0.6,
        y0: 6 + Math.random() * 5,
        speed: 0.8 + Math.random() * 0.9,
        spin: Math.random() * 6,
        phase: Math.random() * 10,
      })),
    [side],
  );
  const dummy = useMemo(() => new THREE.Object3D(), []);
  useEffect(() => {
    const m = mesh.current;
    if (!m) return;
    const c = new THREE.Color();
    bits.forEach((_, i) => m.setColorAt(i, c.set(CONFETTI_COLORS[i % CONFETTI_COLORS.length] ?? "#FFFFFF")));
    if (m.instanceColor) m.instanceColor.needsUpdate = true;
  }, [bits]);
  useFrame(({ clock }) => {
    const m = mesh.current;
    if (!m) return;
    const t = clock.elapsedTime;
    bits.forEach((b, i) => {
      const y = b.y0 - (((t + b.phase) * b.speed) % (b.y0 + 0.5));
      dummy.position.set(b.x + Math.sin(t * 2 + b.phase) * 0.3, Math.max(0.05, y), b.z);
      dummy.rotation.set(t * b.spin, t * b.spin * 0.7, 0);
      dummy.scale.set(0.14, 0.02, 0.22);
      dummy.updateMatrix();
      m.setMatrixAt(i, dummy.matrix);
    });
    m.instanceMatrix.needsUpdate = true;
  });
  return (
    <instancedMesh ref={mesh} args={[undefined, undefined, CONFETTI]} frustumCulled={false}>
      <boxGeometry args={[1, 1, 1]} />
      <meshBasicMaterial side={THREE.DoubleSide} />
    </instancedMesh>
  );
}
