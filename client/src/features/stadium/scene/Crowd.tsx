// A match's crowd: every seat in the bowl filled with the campus's characters, baked standing and mid-jump with their
// arms up (campus/scene/kit.tsx), the two sides' supporters mixed at random as in a real stadium, each in their side's
// shirt, and a few neutrals. A side's supporters jump up wherever they sit when it scores or stops one, and keep going if
// it wins. Each pose is an instanced mesh per character, plus an instanced shirt layer coloured fan by fan, so the whole
// bowl is 24 draw calls; a fan shows in one pose at a time, the other pose's copy shrunk to nothing.
import { useEffect, useLayoutEffect, useMemo, useRef } from "react";
import type { RefObject } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";
import type { Side } from "@retainlearn/core";
import { FAN_VARIANTS, useFans } from "#features/campus/scene/kit.tsx";
import { seats } from "./Venue.tsx";
import type { Seat } from "./Venue.tsx";
import { now } from "./pitch.ts";
import type { Moments } from "./pitch.ts";

const NEUTRALS = ["#FFFFFF", "#E2E8F0", "#FDE68A"]; // supporters of neither side
const WHITE = new THREE.Color("#FFFFFF");
const NOWHERE = new THREE.Matrix4().makeScale(0, 0, 0);
type Supporter = Seat & { side: Side | null; phase: number; shade: number };
// A character's meshes, by pose (0 standing, 1 mid-jump): its body, and its shirt.
type Poses = [body: THREE.InstancedMesh | null, shirt: THREE.InstancedMesh | null][];

export function Crowd({ team, winner, moments }: { team: Record<Side, string>; winner: Side | "draw" | null; moments: RefObject<Moments> }) {
  const baked = useFans();
  const fans = useMemo<Supporter[]>(
    () =>
      seats().map((seat) => {
        const r = Math.random();
        return { ...seat, side: r < 0.47 ? "me" : r < 0.94 ? "bot" : null, phase: Math.random() * Math.PI * 2, shade: Math.random() * 0.12 };
      }),
    [],
  );
  const groups = useMemo(() => Array.from({ length: FAN_VARIANTS }, (_, v) => fans.filter((f) => f.i % FAN_VARIANTS === v)), [fans]);
  // By character, then pose: found by number on every frame, for every fan (nothing made fan by fan as it goes).
  const meshes = useRef<Poses[]>([]);
  const slot = (v: number, p: number) => ((meshes.current[v] ??= [])[p] ??= [null, null]);
  const shirtMat = useMemo(() => new THREE.MeshLambertMaterial({ color: "#FFFFFF" }), []);
  useEffect(() => () => shirtMat.dispose(), [shirtMat]);
  const dummy = useMemo(() => new THREE.Object3D(), []);
  const { me, bot } = team;
  useLayoutEffect(() => {
    const colours: Record<Side, string> = { me, bot };
    const shirt = new THREE.Color();
    groups.forEach((list, v) =>
      meshes.current[v]?.forEach(([, mesh]) => {
        if (!mesh) return;
        list.forEach((f, j) => mesh.setColorAt(j, f.side ? shirt.set(colours[f.side]).lerp(WHITE, f.shade) : shirt.set(NEUTRALS[f.i % NEUTRALS.length] ?? "#FFFFFF")));
        if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
      }),
    );
  }, [groups, me, bot, baked]);
  useFrame(({ clock }) => {
    const t = clock.elapsedTime;
    const n = now();
    const m = moments.current;
    groups.forEach((list, v) => {
      const poses = meshes.current[v];
      if (!poses) return;
      for (let j = 0; j < list.length; j++) {
        const f = list[j];
        if (!f) continue;
        const cheering = f.side !== null && (winner === f.side || n - m.cheer[f.side] < 1.8);
        const hop = cheering ? Math.abs(Math.sin(t * 9 + f.phase)) * 0.3 : Math.abs(Math.sin(t * 1.3 + f.phase)) * 0.02;
        dummy.position.set(f.x, f.y + hop, f.z);
        dummy.rotation.set(0, f.face, 0);
        dummy.scale.setScalar(1.25);
        dummy.updateMatrix();
        const on = cheering ? 1 : 0;
        const shown = poses[on];
        const hidden = poses[1 - on];
        shown?.[0]?.setMatrixAt(j, dummy.matrix);
        shown?.[1]?.setMatrixAt(j, dummy.matrix);
        hidden?.[0]?.setMatrixAt(j, NOWHERE);
        hidden?.[1]?.setMatrixAt(j, NOWHERE);
      }
      poses.forEach((pose) =>
        pose.forEach((mesh) => {
          if (mesh) mesh.instanceMatrix.needsUpdate = true;
        }),
      );
    });
  });
  return baked.flatMap((poses, v) =>
    poses.flatMap(({ body, shirt, material }, p) => [
      <instancedMesh key={`b${v}${p}`} ref={(mesh) => void (slot(v, p)[0] = mesh)} args={[body, material, groups[v]?.length ?? 0]} frustumCulled={false} />,
      <instancedMesh key={`s${v}${p}`} ref={(mesh) => void (slot(v, p)[1] = mesh)} args={[shirt, shirtMat, groups[v]?.length ?? 0]} frustumCulled={false} />,
    ]),
  );
}
