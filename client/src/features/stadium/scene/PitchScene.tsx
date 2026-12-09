// The pitch in 3D: a match, the daily penalties or training, in the campus's stadium (Venue.tsx), lit by the time of
// day where you are (floodlit after dark), as on your campus. A match: both sides' supporters mixed in the stands, the
// LED boards with the score, each side's goal with its keeper and two defenders, every card played flying out and
// landing as a player who brings the ball up the pitch on the answer clock (CardPlay.tsx), a referee who follows the
// play and whistles each call, sparks and confetti. The penalties: the camera behind the taker, no defenders, the
// keeper and one taker at a time. Training: an empty stadium, your fading cards' players on the touchline and one at a
// time on a drill (Drills.tsx). Questions stay in the page's panel. The board's badges, the player's label and the
// referee's call are the page's own elements, kept over the scene (anchors). The scene says as each ending lands
// (onImpact), so the board can count it then. Loaded when first shown, with three.js.
import { Suspense, useEffect, useLayoutEffect, useMemo, useRef } from "react";
import type { RefObject } from "react";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import * as THREE from "three";
import type { Side } from "@retainlearn/core";
import { campusApi } from "#features/campus/campusApi.ts";
import { skyHour, useLocalHour } from "#features/campus/daytime.ts";
import { skyAt } from "#features/campus/scene/daylight.ts";
import type { SkyState } from "#features/campus/scene/daylight.ts";
import type { Stage } from "#features/stadium/Board.tsx";
import type { Call } from "#features/stadium/PenaltiesSkeleton.tsx";
import { browserTimeZone } from "#utils/format.ts";
import { CardPlay } from "./CardPlay.tsx";
import { Crowd } from "./Crowd.tsx";
import { Drills } from "./Drills.tsx";
import type { Drill, SquadMember } from "./Drills.tsx";
import { Confetti, Particles } from "./Effects.tsx";
import { BASE, newMoments, now, usePin } from "./pitch.ts";
import type { Moments } from "./pitch.ts";
import { Defenders, Keeper, Referee } from "./Players.tsx";
import { Floodlights, GOAL_LINE, LedBoards, Pitch, Stands, useLedTexture } from "./Venue.tsx";
import type { Rim } from "./Venue.tsx";

// What the scene tells the page as it happens: the ball in the net, the attack stopped (how: a tackle or the keeper's
// save; a penalty also wide, over or off the post), or a pass. id: the stage's.
export type Impact = { id: number; kind: "goal" | "stop" | "pass"; how?: "tackle" | "save" | "wide" | "over" | "post" };
// The card on the pitch: the board's stage, with a penalty's ending (call) or training's drill.
export type SceneStage = Stage & { call?: Call; drill?: Drill };
// The LED boards: "YOU 5 : 3 PIP", and what's on.
export type Score = { left: string; right: string; me: number; bot: number; sub: string };
// The page's elements kept over the scene: each side's badge (beside its goal), the player's label, the referee's call.
export type Anchors = { me?: RefObject<HTMLDivElement | null>; bot?: RefObject<HTMLDivElement | null>; unit?: RefObject<HTMLDivElement | null>; ref?: RefObject<HTMLDivElement | null> };
export type Mode = "match" | "penalty" | "training";
export type PitchProps = {
  mode: Mode;
  stage: SceneStage | null;
  active: Side | null; // whose turn it is: a ring round their keeper
  answering: Side | null; // who's answering: their keeper waits, crouched
  winner: Side | "draw" | null; // at the final whistle
  team: Record<Side, string>; // each side's colour
  keeper: string; // the bot's keeper's name: their look comes from it
  rim: Rim;
  score: Score;
  anchors: Anchors;
  bowl: boolean; // the whole bowl in view (before kick-off, after the final whistle)
  squad?: readonly SquadMember[]; // training's
  onImpact: (impact: Impact) => void;
  onLost: () => void; // the graphics card gave the canvas up
};

export default function PitchScene({ mode, stage, active, answering, winner, team, keeper, rim, score, anchors, bowl, squad = [], onImpact, onLost }: PitchProps) {
  const penalty = mode !== "match";
  const training = mode === "training";
  const moments = useRef<Moments>(newMoments());
  const lost = useRef(onLost);
  useLayoutEffect(() => {
    lost.current = onLost;
  });
  // The canvas gives its context up as it goes (switched to 2D, the screen left): that's not the graphics card failing.
  const open = useRef(true);
  useEffect(() => {
    open.current = true;
    return () => void (open.current = false);
  }, []);
  // The campus's sky, if it's loaded (nothing fetched for it): yours, unless you've chosen a part of the day.
  const chosen = campusApi.endpoints.getCampus.useQueryState(browserTimeZone()).data?.player.settings.sky;
  const hour = skyHour(chosen, useLocalHour());
  const sky = useMemo(() => skyAt(hour), [hour]);
  return (
    <Canvas
      flat
      dpr={[1, 1.75]}
      gl={{ alpha: true, antialias: true }}
      camera={{ fov: 30, near: 0.5, far: 220 }}
      aria-hidden="true"
      onCreated={({ gl, scene, camera }) => {
        gl.domElement.addEventListener("webglcontextlost", () => open.current && lost.current(), { once: true });
        // In development only: the browser checks find things on screen and follow the moments.
        if (import.meta.env.DEV) Object.assign(window, { __gl: gl, __scene: scene, __camera: camera, __moments: moments });
      }}
    >
      <Rig moments={moments} view={bowl ? "bowl" : training ? "training" : penalty ? "penalty" : "match"} />
      <Light sky={sky} />
      <Bowl rim={rim} score={score} sky={sky} />
      {!training && (
        <Suspense fallback={null}>
          <Crowd team={team} winner={winner} moments={moments} />
        </Suspense>
      )}
      {!penalty && <Keeper side="me" color={team.me} name="You" active={active === "me"} answering={answering === "me"} winner={winner} moments={moments} />}
      <Keeper side="bot" color={team.bot} name={keeper} active={active === "bot"} answering={answering === "bot"} winner={winner} moments={moments} empty={training} />
      {!penalty && <Defenders side="me" color={team.me} moments={moments} />}
      {!penalty && <Defenders side="bot" color={team.bot} moments={moments} />}
      {!training && <Referee moments={moments} anchor={anchors.ref} />}
      {training ? (
        <Drills stage={stage} squad={squad} color={team.me} moments={moments} onImpact={onImpact} label={anchors.unit} />
      ) : (
        <CardPlay stage={stage} team={team} moments={moments} onImpact={onImpact} label={anchors.unit} penalty={penalty} />
      )}
      <Particles moments={moments} />
      {winner && winner !== "draw" && <Confetti side={winner} />}
      <Anchor point={[2.6, 2.1, BASE.me.z]} el={anchors.me} />
      <Anchor point={[2.6, 2.1, BASE.bot.z]} el={anchors.bot} />
    </Canvas>
  );
}

// The camera. During a match it frames the pitch (further back on a narrow screen), about 50° down: high enough for the
// whole pitch, low enough to see the players, as TV coverage does. For a penalty, high behind the taker with the goal
// across the top half, so neither hides the other; for training, from the far touchline. Before kick-off and after the
// final whistle it pulls back to show the whole bowl, and swoops between the two. A goal shakes it.
type View = "match" | "bowl" | "penalty" | "training";
const AIM: Record<View, THREE.Vector3> = {
  match: new THREE.Vector3(0, 1.3, 0.4),
  bowl: new THREE.Vector3(0, 0.6, 0),
  penalty: new THREE.Vector3(0, 1, -(GOAL_LINE - 2)),
  training: new THREE.Vector3(-1.2, 0.4, -3.4),
};
function Rig({ moments, view }: { moments: RefObject<Moments>; view: View }) {
  const camera = useThree((s) => s.camera);
  const width = useThree((s) => s.size.width);
  const height = useThree((s) => s.size.height);
  const spots = useMemo<Record<View, THREE.Vector3>>(() => {
    const aspect = width / Math.max(1, height);
    const d = Math.max(28, 21 / aspect);
    const w = Math.max(d * 1.9, 46 / Math.min(1.4, aspect));
    const p = 16 / Math.min(1, aspect); // a penalty: further back on a narrow screen, so the whole goal fits
    const s = 21 / Math.min(1, aspect); // training: far enough back for the whole half
    return {
      match: new THREE.Vector3(0, d * 0.78, d * 0.63),
      bowl: new THREE.Vector3(0, w * 0.82, w * 0.57),
      penalty: new THREE.Vector3(0, 3 + p * 0.34, -GOAL_LINE + p),
      training: new THREE.Vector3(s * 0.6, 2 + s * 0.62, -2.8), // high (about 47° down), so the squad is a row above the drill
    };
  }, [width, height]);
  const at = useRef<THREE.Vector3 | null>(null);
  const look = useRef<THREE.Vector3 | null>(null);
  useFrame((_, dt) => {
    const goal = spots[view];
    const aim = AIM[view];
    const from = (at.current ??= goal.clone());
    const to = (look.current ??= aim.clone());
    const k = 1 - Math.exp(-dt * 2.2);
    from.lerp(goal, k);
    to.lerp(aim, k);
    const since = now() - moments.current.cam;
    const shake = since < 0.4 ? (1 - since / 0.4) * 0.25 : 0;
    camera.position.set(from.x + (Math.random() - 0.5) * shake, from.y + (Math.random() - 0.5) * shake, from.z);
    camera.lookAt(to);
  });
  return null;
}

// Keeps one of the page's elements beside a point of the scene (a side's badge by its goal): hidden until it has a place.
function Anchor({ point, el }: { point: readonly [number, number, number]; el: RefObject<HTMLDivElement | null> | undefined }) {
  const v = useMemo(() => new THREE.Vector3(), []);
  const placed = useRef(false);
  const pin = usePin(el, "beside");
  useFrame(({ camera, size }) => {
    const e = el?.current;
    if (!e) return;
    pin(v.set(...point), camera, size);
    if (!placed.current) {
      placed.current = true;
      e.style.visibility = "visible";
    }
  });
  return null;
}

// The light by the time of day (campus/scene/daylight.ts). After dark the floodlights light the pitch: a white light from
// above, as strong as the sun by day, so the pitch reads as well at night.
const FLOODLIGHT = new THREE.Color("#FFFFFF");
function Light({ sky }: { sky: SkyState }) {
  const sun = useMemo(() => sky.sun[0].clone().lerp(FLOODLIGHT, sky.lights), [sky]);
  return (
    <>
      <hemisphereLight color={sky.hemi[0]} groundColor={sky.hemi[1]} intensity={Math.max(0.6, sky.hemi[2] * 0.66)} />
      <directionalLight position={[8, 18, 10]} color={sun} intensity={THREE.MathUtils.lerp(sky.sun[1] * 0.65, 1.35, sky.lights)} />
    </>
  );
}

// The stadium round the pitch, up close: the bowl of stands, the track, the pitch, the floodlights (amber while a final
// exam counts double, pulsing red in a golden goal), and the LED boards with the score and the moment. After dark the
// ground beyond the bowl goes dark.
const GROUND = { day: new THREE.Color("#E3E7F5"), night: new THREE.Color("#2B2D5C") };
function Bowl({ rim, score, sky }: { rim: Rim; score: Score; sky: SkyState }) {
  const ground = useMemo(() => GROUND.day.clone().lerp(GROUND.night, sky.lights * 0.85), [sky]);
  const lamps = useRef<(THREE.Mesh | null)[]>([]);
  const boards = useRef<(THREE.Mesh | null)[]>([]);
  const board = useLedTexture(`${score.left} ${score.me} : ${score.bot} ${score.right}   ★   ${score.sub}   ★   RetainLearn`, rim);
  useFrame(({ clock }) => {
    const beat = Math.abs(Math.sin(clock.elapsedTime * 4));
    for (const lamp of lamps.current) if (lamp) (lamp.material as THREE.MeshStandardMaterial).emissiveIntensity = rim === "overtime" ? 0.5 + beat * 0.9 : 1;
    for (const screen of boards.current) if (screen) (screen.material as THREE.MeshBasicMaterial).color.setScalar(rim === "overtime" ? 0.75 + beat * 0.25 : 1);
  });
  return (
    <group>
      <mesh rotation-x={-Math.PI / 2} position-y={-0.03}>
        <planeGeometry args={[90, 90]} />
        <meshLambertMaterial color={ground} />
      </mesh>
      <Pitch />
      <Stands />
      <LedBoards texture={board} boards={boards} />
      <Floodlights rim={rim} lamps={lamps} />
    </group>
  );
}
