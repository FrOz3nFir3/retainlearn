// The card in play, and the match ball (the prototype's CardPlay). A card flies off its side's goal and lands as a
// player (a new one each card), and the ball comes to them: passed by whoever has it (the defender who won it, the
// keeper after a save or a goal, or from the centre spot at kick-off). They bring it up the pitch on the answer clock,
// arriving as time runs out (in a relaxed match, to halfway, where they wait). Then the defence stops it, with a tackle
// or a shot the keeper saves, and the attacker heads back to their half; or they beat it and score. A penalty: the
// taker waits by the ball while you answer, then the run-up and the strike, ending as the page called it (a goal, saved,
// wide, over or off the post); a taker still walking off when the next one comes carries on out of the picture. Each
// ending is told as it happens (onImpact), and the player's label is kept over their head.
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { RefObject } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { STAR_LEVEL, roleOf } from "@retainlearn/core";
import type { Side } from "@retainlearn/core";
import { COLORS } from "#features/campus/scene/util.ts";
import type { Call } from "../PenaltiesSkeleton.tsx";
import { COST_COLOR } from "../stadiumView.ts";
import { GOAL_LINE } from "./Venue.tsx";
import { BASE, CATCH_AT, EXIT_FACE, FLIGHT, GAP, INTRO, LEAVE, OFF_X, PENALTY, SHOT, ahead, clamp, clamp01, ease, now, other, turnTo, usePin } from "./pitch.ts";
import type { Moments } from "./pitch.ts";
import { GOLD, KIT_SCALE, Player, sizeOf, squadNumber, standing, tackleRun } from "./Players.tsx";
import type { Moves } from "./Players.tsx";
import type { Impact, SceneStage } from "./PitchScene.tsx";

// How a penalty ends, as it looks: which side of the goal (-1, 0 or 1) and how high. The page decides the ending; the
// rest is looks: a goal low in a corner (the keeper sent the wrong way), high in one (out of reach even when they guess
// right) or down the middle; a save, the keeper guessing right.
type Shot = { kind: Call; side: number; high: boolean };
const pick = (list: readonly number[]) => list[Math.floor(Math.random() * list.length)] ?? 0;
const shotFor = (kind: Call): Shot => ({ kind, side: kind === "goal" || kind === "save" ? pick([-1, 1, -1, 1, 0]) : pick([-1, 1]), high: Math.random() < 0.4 });

// Who has the ball: the centre spot (or the penalty spot), the attacker, a defender, a keeper, the net, or a shot in
// flight. A pass is a ball on its way to someone.
type Possession =
  | { kind: "spot"; at?: THREE.Vector3 }
  | { kind: "attacker" }
  | { kind: "defender"; side: Side; i: number }
  | { kind: "keeper"; side: Side }
  | { kind: "net"; aim: THREE.Vector3; side: Side; at: number }
  | { kind: "shot" };
type Pass = { from: THREE.Vector3; at: number; dur: number; lift: number; to: (out: THREE.Vector3) => THREE.Vector3; then: Possession };

// How the card in play is going: times in seconds (now()), places on the pitch. outcome: once it's answered.
type Outcome = {
  kind: "goal" | "stop";
  t0: number;
  from?: THREE.Vector3;
  dash?: number;
  side?: number;
  aim?: THREE.Vector3 | null;
  guess?: number;
  start?: THREE.Vector3;
  hit?: boolean;
  slam?: number;
  save?: boolean;
  run?: number;
  taker?: number;
};
type Card = {
  pass: false;
  id: number;
  by: Side;
  cost: number;
  elite: boolean;
  start: number;
  end: number | null;
  from: THREE.Vector3;
  to: THREE.Vector3;
  launch: THREE.Vector3;
  pos: THREE.Vector3;
  outcome: Outcome | null;
  shot?: Shot;
  face?: number | null;
  faceNow?: number;
  gone?: boolean;
  received?: boolean;
  trail?: number;
  landed?: boolean;
};
type Timeline = Card | { pass: true; id: number; by: Side; fired: boolean };

// The player on the pitch for a card, and a penalty taker walking off after theirs.
type Who = { id: number; cost: number; color: string; number: number; elite: boolean };
type Leaving = Who & { at: THREE.Vector3; face: number; pace: number };

export function CardPlay({ stage, team, moments, onImpact, label, penalty = false }: { stage: SceneStage | null; team: Record<Side, string>; moments: RefObject<Moments>; onImpact: (impact: Impact) => void; label: RefObject<HTMLDivElement | null> | undefined; penalty?: boolean }) {
  const unit = useRef<THREE.Group | null>(null);
  const card = useRef<THREE.Mesh>(null);
  const ring = useRef<THREE.Mesh>(null);
  const ringMat = useRef<THREE.MeshBasicMaterial>(null);
  const marker = useRef<THREE.Mesh>(null);
  const ball = useRef<THREE.Group>(null);
  const moves = useRef<Moves>(standing());
  const tl = useRef<Timeline | null>(null);
  const possession = useRef<Possession>(penalty ? { kind: "spot", at: PENALTY.spot } : { kind: "spot" });
  const pass = useRef<Pass | null>(null);
  const rolled = useRef(new THREE.Vector3(0, 0.2, 0)); // where the ball was last frame
  const tmp = useMemo(() => ({ a: new THREE.Vector3(), b: new THREE.Vector3(), c: new THREE.Vector3() }), []);
  const impact = useRef(onImpact);
  useLayoutEffect(() => {
    impact.current = onImpact;
  });
  const { faces, back } = useCardFaces();
  const pin = usePin(label, "over");
  const playing = stage && !stage.pass ? stage : null;
  const cost = playing?.cost ?? 1;
  const by = stage?.by ?? "me";
  const elite = Boolean(playing && playing.level >= STAR_LEVEL);
  const [salt] = useState(() => Math.floor(Math.random() * 1e6)); // new numbers every match
  const who: Who | null = playing ? { id: playing.id, cost, color: team[by], number: squadNumber(cost, salt + playing.id), elite } : null;
  const shownWho = useRef<Who | null>(null);
  const [leavers, setLeavers] = useState<Leaving[]>([]);

  // A layout effect, so the new card's timeline (and a leaver) are in place before the next frame draws: with a plain
  // effect, a frame could show the new player where the old one stood.
  useLayoutEffect(() => {
    const old = tl.current;
    const u = unit.current;
    const leaving = shownWho.current;
    if (penalty && old && !old.pass && old.outcome && !old.gone && u?.visible && leaving?.id === old.id) {
      const pace = old.outcome.kind === "goal" ? LEAVE.run : LEAVE.walk;
      setLeavers((ls) => [...ls, { ...leaving, at: u.position.clone(), face: u.rotation.y, pace }]);
    }
    shownWho.current = who;
    if (!stage) {
      tl.current = null;
      possession.current = penalty ? { kind: "spot", at: PENALTY.spot } : { kind: "spot" }; // a new match kicks off from the centre spot
      pass.current = null;
      return;
    }
    if (stage.pass) {
      tl.current = { pass: true, id: stage.id, by: stage.by, fired: false };
      return;
    }
    moves.current = standing();
    const from = penalty ? PENALTY.from.clone() : BASE[stage.by].clone().add(new THREE.Vector3(0, 0, ahead(stage.by) * GAP));
    const to = penalty ? PENALTY.stand.clone() : BASE[other(stage.by)].clone().add(new THREE.Vector3(0, 0, -ahead(stage.by) * GAP));
    // The card flies in from its side's goal; for a penalty (that goal's behind the camera) it drops in from above.
    const launch = penalty ? from.clone().add(new THREE.Vector3(0, 4.5, 1.5)) : BASE[stage.by].clone().setY(3.2);
    tl.current = { pass: false, id: stage.id, by: stage.by, cost: stage.cost, elite: stage.level >= STAR_LEVEL, start: stage.start / 1000, end: stage.end ? stage.end / 1000 : null, from, to, launch, pos: from.clone(), outcome: null };
    if (penalty && ball.current) {
      // The ball goes back on the spot for the next one: the keeper rolls it out.
      pass.current = { from: ball.current.position.clone(), at: now(), dur: 0.9, lift: 0.6, to: (out) => out.copy(PENALTY.spot).setY(0.2), then: { kind: "spot", at: PENALTY.spot } };
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- a new timeline per card played
  }, [stage?.id]);
  useEffect(() => {
    const T = tl.current;
    if (T && !T.pass && stage && T.id === stage.id) T.end = stage.end ? stage.end / 1000 : null; // a time-out slows the march
  }, [stage]);
  useEffect(() => {
    const T = tl.current;
    if (!stage?.resolvedAt || !T || T.pass || T.id !== stage.id || T.outcome) return;
    T.outcome = { kind: stage.result ?? "stop", t0: Math.max(now(), T.start + INTRO) };
    if (penalty) T.shot = shotFor(stage.call ?? (stage.result === "goal" ? "goal" : "save"));
  }, [stage, penalty]);

  useFrame((state, dt) => {
    const T = tl.current;
    const n = now();
    const u = unit.current;
    const c = card.current;
    const r = ring.current;
    const rm = ringMat.current;
    const mk = marker.current;
    const b = ball.current;
    if (!u || !c || !r || !rm || !mk || !b) return;
    const m = moments.current;
    const el = label?.current;

    // Where the ball goes with each player: just ahead of a player's foot, off to one side (straight ahead, a player
    // running away from the camera would hide it), or in a keeper's hands.
    const atFeet = (obj: THREE.Object3D, out: THREE.Vector3, reach = 0.3, aside = 0.34) => {
      const a = obj.rotation.y;
      return out.set(obj.position.x + Math.sin(a) * reach + Math.cos(a) * aside, 0.2, obj.position.z + Math.cos(a) * reach - Math.sin(a) * aside);
    };
    const attackerFeet = (out: THREE.Vector3) => atFeet(u, out, 0.4, 0.36);
    const defenderFeet = (side: Side, i: number) => (out: THREE.Vector3) => {
      const d = m.defenders[side]?.[i];
      return d ? atFeet(d, out) : out.set(0, 0.2, 0);
    };
    const keeperHands = (side: Side) => (out: THREE.Vector3) => {
      const keeper = m.keepers[side];
      return keeper ? keeper.localToWorld(out.set(0, CATCH_AT, 0.34)) : out.set(0, 1.3, BASE[side].z); // chest-high, out in front, wherever the dive takes them
    };
    const startPass = (to: Pass["to"], then: Possession, dur = 0.55, lift = 0.35) => {
      pass.current = { from: b.position.clone(), at: n, dur, lift, to, then };
    };
    const moveBall = (attackerOn: boolean) => {
      const P = possession.current;
      const p = pass.current;
      if (p) {
        const f = clamp01((n - p.at) / p.dur);
        b.position.lerpVectors(p.from, p.to(tmp.b), f);
        b.position.y += Math.sin(f * Math.PI) * p.lift;
        if (f >= 1) {
          possession.current = p.then;
          pass.current = null;
        }
      } else if (P.kind === "attacker") {
        if (attackerOn) attackerFeet(b.position);
      } else if (P.kind === "net") {
        b.position.copy(P.aim).setY(Math.max(0.2, P.aim.y - (n - P.at) * 3)); // it drops in the back of the net
        if (n - P.at > 1.3) startPass(keeperHands(P.side), { kind: "keeper", side: P.side }, 0.45, 0.3); // the keeper fetches it
      } else if (P.kind === "keeper") {
        keeperHands(P.side)(b.position);
      } else if (P.kind === "defender") {
        defenderFeet(P.side, P.i)(b.position);
      } else if (P.kind === "spot") {
        b.position.set(P.at?.x ?? 0, 0.2, P.at?.z ?? 0); // the centre spot, or the penalty spot
      }
      // The ball rolls as it moves.
      const moved = b.position.distanceTo(rolled.current);
      if (moved > 0.002) b.rotation.x += moved * 4;
      rolled.current.copy(b.position);
      m.focus = b.position; // the referee watches the ball
    };

    if (!T || T.pass) {
      u.visible = c.visible = r.visible = mk.visible = false;
      if (T?.pass && !T.fired) {
        T.fired = true;
        m.burst?.(BASE[T.by].clone().setY(2.6), COLORS.lit, 18, 2.5, 0.9, 0.12);
        impact.current({ id: T.id, kind: "pass" });
      }
      if (el) el.style.opacity = "0";
      moveBall(false);
      return;
    }
    const age = n - T.start;
    const target = other(T.by);
    const colour = COST_COLOR[T.cost] ?? COLORS.cold;
    let labelOn = false;

    // 1. The card flies from its side's goal in a high arc, spinning, trailing sparkles, and lands where the player
    //    will stand.
    if (age < FLIGHT) {
      c.visible = true;
      const k = ease(clamp01(age / FLIGHT));
      c.position.lerpVectors(T.launch, tmp.a.copy(T.from).setY(1.2), k);
      c.position.y += Math.sin(k * Math.PI) * 2.6;
      c.rotation.set(-0.5, k * Math.PI * 4 + (T.by === "me" ? Math.PI : 0), Math.sin(k * Math.PI) * 0.3);
      c.scale.setScalar(1);
      if (n - (T.trail ?? 0) > 0.05) {
        T.trail = n;
        m.burst?.(c.position.clone(), colour, 2, 0.6, 0.45, 0.1);
      }
    } else if (age < INTRO) {
      const k = (age - FLIGHT) / (INTRO - FLIGHT);
      c.visible = true;
      c.scale.setScalar(Math.max(0.001, 1 - k));
      r.visible = true;
      r.position.copy(T.from).setY(0.06);
      r.scale.setScalar(0.4 + k * 2.4);
      rm.opacity = 0.85 * (1 - k);
      if (!T.landed) {
        T.landed = true;
        m.burst?.(T.from.clone().setY(0.7), colour, 16, 3, 0.6, 0.12);
      }
    } else {
      c.visible = false;
      if (!T.outcome?.slam) r.visible = false;
    }

    // 2. The player brings the ball up on the answer clock (in a relaxed match, to halfway, where they wait).
    let fade = 1;
    let stumble = 0;
    let homeward = false;
    const a = moves.current;
    if (penalty && (!T.outcome || n < T.outcome.t0)) {
      // A penalty taker doesn't jog up while you think: a few steps back from the ball, they wait for your answer.
      T.pos.lerpVectors(T.from, T.to, ease(clamp01((age - INTRO) / 0.9)));
      a.walk = age > INTRO && age < INTRO + 0.9 ? 1 : 0;
      a.attack = -1;
      labelOn = age > INTRO;
    } else if (!T.outcome || n < T.outcome.t0) {
      const span = T.end ? Math.max(0.5, T.end - T.start - INTRO) : 6;
      const cap = T.end ? 1 : 0.5;
      const march = clamp01((age - INTRO) / span) * cap;
      T.pos.lerpVectors(T.from, T.to, march);
      a.walk = age > INTRO && march < cap ? 1 : 0;
      a.attack = -1;
      labelOn = age > INTRO;
    } else {
      // 3. How it ends.
      const O = T.outcome;
      const k = n - O.t0;
      const from = (O.from ??= T.pos.clone());
      // Back toward their own half, then off the pitch (after losing the ball, or a save).
      const headHome = () => {
        homeward = true;
        a.walk = 1;
        tmp.a.copy(T.from).sub(T.pos);
        const dist = tmp.a.length();
        if (dist > 0.05) T.pos.addScaledVector(tmp.a.normalize(), Math.min(dist, 2.2 * dt));
      };
      // At goal, for a goal or a save: the attacker runs at the defence and beats both tackles, then shoots from just
      // inside the box, low or high into a corner, now and then chipped down the middle. The keeper dives the right way
      // (or jumps for the chip). A goal: the ball beats them into the net, the points come off and the scorer
      // celebrates. A save: the keeper catches it and holds on, and the attacker heads back.
      const shoot = (saved: boolean) => {
        const toward = ahead(T.by); // the way the attacker runs, along z
        if (O.dash === undefined) {
          O.dash = clamp(from.distanceTo(SHOT[target]) / 10, 0.45, 0.85);
          O.side = pick([-1, 1, -1, 1, 0]); // mostly the corners, now and then the middle
          O.aim = new THREE.Vector3(O.side * 1.95, O.side ? 0.35 + Math.random() * 1.3 : 2.45, toward * (GOAL_LINE + 0.55));
          m.chase[target] = { at: n, from: from.clone(), to: SHOT[target].clone(), dash: O.dash };
        }
        const dash = O.dash;
        const strike = dash + 0.12; // the foot meets the ball
        const flight = 0.4;
        if (k < dash) {
          T.pos.lerpVectors(from, SHOT[target], (k / dash) ** 1.6);
          a.walk = 2;
        } else if (k < dash + 0.45) {
          a.walk = 0;
          a.attack = (k - dash) / 0.45;
        } else {
          a.attack = -1;
          if (saved) {
            if (k > strike + flight + 0.4) headHome();
          } else a.cheer = true;
          fade = 1 - clamp01((k - strike - flight - 1.0) / 0.4);
          if (fade <= 0) T.gone = true;
        }
        if (k >= strike && !O.start) {
          O.start = b.position.clone();
          possession.current = { kind: "shot" };
          pass.current = null;
          m.dive[target] = { at: n, dir: O.side ?? 0 };
          if (T.cost === 4) O.slam = n; // the star striker's thunder shot shakes the ground
        }
        if (O.start && !O.hit) {
          const f = clamp01((k - strike) / flight);
          const end = saved || !O.aim ? keeperHands(target)(tmp.b) : O.aim; // a save ends in the keeper's hands
          b.position.lerpVectors(O.start, end, f);
          b.position.y += Math.sin(f * Math.PI) * (O.side ? 0.45 : 1.3) * (saved ? 0.5 : 1); // a chip loops over
          if (f >= 1) {
            O.hit = true;
            m.whistle = n;
            if (saved || !O.aim) {
              possession.current = { kind: "keeper", side: target };
              m.cheer[target] = n;
              m.burst?.(b.position, "#FFFFFF", 16, 3, 0.6, 0.12);
              m.burst?.(b.position, team[target], 12, 2.5, 0.7, 0.12);
              impact.current({ id: T.id, kind: "stop", how: "save" });
            } else {
              possession.current = { kind: "net", aim: O.aim.clone(), side: target, at: n };
              m.shake[target] = n;
              m.cam = n;
              m.cheer[T.by] = n;
              m.burst?.(O.aim, team[T.by], 30, 4.5, 0.9, 0.13);
              m.burst?.(O.aim, "#FFFFFF", 14, 3.5, 0.8, 0.1);
              impact.current({ id: T.id, kind: "goal" });
            }
          }
        }
        if (O.slam) {
          const s = n - O.slam;
          r.visible = s < 0.6;
          r.position.copy(SHOT[target]).setY(0.06);
          r.scale.setScalar(1 + s * 9);
          rm.opacity = 0.7 * (1 - s / 0.6);
        }
      };
      // A penalty, once you've answered: the run-up and the strike, then how it ends (the stage's call). Whatever the
      // ball does, the keeper fetches it for the next one.
      const penaltyKick = () => {
        const shot = (T.shot ??= shotFor(O.kind === "goal" ? "goal" : "save"));
        const toward = ahead(T.by);
        const s = shot.side || (shot.kind === "goal" || shot.kind === "save" ? 0 : 1);
        if (O.dash === undefined) {
          O.dash = 0.7;
          O.aim =
            shot.kind === "goal"
              ? new THREE.Vector3(s * 1.5, shot.high ? 1.8 : 0.35, toward * (GOAL_LINE + 0.55))
              : shot.kind === "wide"
                ? new THREE.Vector3(s * 3.1, 0.5, toward * (GOAL_LINE + 1.6))
                : shot.kind === "over"
                  ? new THREE.Vector3(s * 0.9, 3.7, toward * (GOAL_LINE + 1.4))
                  : shot.kind === "post"
                    ? new THREE.Vector3(s * 1.95, 1.0, toward * GOAL_LINE)
                    : null; // a save ends in the keeper's hands
          const coin = Math.random() < 0.5 ? -1 : 1;
          O.guess = shot.kind === "save" ? s : shot.kind === "goal" ? (shot.high && s ? s : -(s || coin)) : -(s || coin);
        }
        const dash = O.dash;
        const strike = dash + 0.14;
        const flight = shot.kind === "over" ? 0.6 : 0.5;
        if (k < dash) {
          T.pos.lerpVectors(from, PENALTY.kick, (k / dash) ** 1.3);
          a.walk = 2;
          T.face = Math.atan2(PENALTY.kick.x - from.x, PENALTY.kick.z - from.z); // the angled run-up, facing the way they run
        } else if (k < dash + 0.45) {
          a.walk = 0;
          a.attack = (k - dash) / 0.45;
          T.face = null; // square to the goal for the strike
        } else {
          a.attack = -1;
          // Then out of the picture, never shrinking away where they stood: after a goal they wheel away at a run, after a
          // miss a moment's pause and a walk. Gone once they're off the screen.
          const goal = shot.kind === "goal";
          if (k > strike + flight + (goal ? 0.1 : 0.8)) {
            const going = T.pos.x > OFF_X;
            if (going) T.pos.addScaledVector(PENALTY.exit, (goal ? LEAVE.run : LEAVE.walk) * Math.min(dt, 0.1));
            a.walk = going ? (goal ? 2 : 1) : 0;
            T.face = EXIT_FACE;
            if (Math.abs(tmp.a.copy(T.pos).setY(1).project(state.camera).x) > 1.25) T.gone = true;
          }
        }
        if (k >= strike && !O.start) {
          O.start = b.position.clone();
          possession.current = { kind: "shot" };
          pass.current = null;
          m.dive[target] = { at: n, dir: O.guess ?? 0 };
        }
        if (O.start && !O.hit) {
          const f = clamp01((k - strike) / flight);
          const end = O.aim ?? keeperHands(target)(tmp.b);
          b.position.lerpVectors(O.start, end, f);
          b.position.y += Math.sin(f * Math.PI) * (shot.kind === "over" ? 0.8 : shot.high ? 0.5 : 0.3);
          if (f >= 1) {
            O.hit = true;
            m.whistle = n;
            if (shot.kind === "goal" && O.aim) {
              possession.current = { kind: "net", aim: O.aim.clone(), side: target, at: n };
              m.shake[target] = n;
              m.cam = n;
              m.cheer[T.by] = n;
              m.burst?.(O.aim, team[T.by], 30, 4.5, 0.9, 0.13);
              m.burst?.(O.aim, "#FFFFFF", 14, 3.5, 0.8, 0.1);
              impact.current({ id: T.id, kind: "goal" });
            } else {
              m.cheer[target] = n;
              if (shot.kind === "post") {
                // Off the post with a clang, and back out in front of the goal.
                const out = new THREE.Vector3(s * 0.9, 0.2, toward * (GOAL_LINE - 2.2));
                m.burst?.(b.position, "#FFFFFF", 20, 3.5, 0.5, 0.1);
                startPass((o) => o.copy(out), { kind: "net", aim: out, side: target, at: n + 0.6 }, 0.6, 0.5);
              } else if (O.aim) {
                // Wide or over: it lands behind the goal, where the keeper goes to fetch it.
                possession.current = { kind: "net", aim: O.aim.clone(), side: target, at: n };
              } else {
                possession.current = { kind: "keeper", side: target };
                m.burst?.(b.position, "#FFFFFF", 16, 3, 0.6, 0.12);
                m.burst?.(b.position, team[target], 12, 2.5, 0.7, 0.12);
              }
              impact.current({ id: T.id, kind: "stop", how: shot.kind === "goal" ? "save" : shot.kind });
            }
          }
        }
      };
      // A right answer stops it one of two ways: the closer the attacker got before the answer, the likelier it's a
      // shot the keeper saves rather than a tackle out on the pitch.
      if (O.kind !== "goal" && O.save === undefined) {
        const got = T.from.distanceTo(from) / Math.max(0.01, T.from.distanceTo(T.to));
        O.save = Math.random() < 0.25 + 0.4 * clamp01(got);
      }
      if (penalty) penaltyKick();
      else if (O.kind === "goal") shoot(false);
      else if (O.save) shoot(true);
      else {
        // Tackled: the defenders sprint to the attacker and one of them wins the ball, and the referee whistles. The
        // attacker is knocked off the ball, then heads back toward their own half and leaves the pitch.
        a.walk = 0;
        if (O.run === undefined) {
          O.run = tackleRun(target, from);
          O.taker = Math.random() < 0.5 ? 0 : 1;
          m.tackle[target] = { at: n, spot: from.clone(), run: O.run };
        }
        if (k >= O.run) {
          if (!O.hit) {
            O.hit = true;
            startPass(defenderFeet(target, O.taker ?? 0), { kind: "defender", side: target, i: O.taker ?? 0 }, 0.2, 0.05);
            const at = from.clone().setY(0.9);
            m.burst?.(at, "#FFFFFF", 16, 3.5, 0.6, 0.12);
            m.burst?.(at, team[target], 14, 3, 0.7, 0.12);
            m.cheer[target] = n;
            m.whistle = n;
            impact.current({ id: T.id, kind: "stop", how: "tackle" });
          }
          const after = k - O.run;
          if (after < 0.35) stumble = Math.sin((after / 0.35) * Math.PI) * 0.35;
          else headHome();
          fade = 1 - clamp01((after - 1.4) / 0.5);
          if (fade <= 0) T.gone = true;
        }
      }
    }

    a.fall = stumble > 0;
    const shown = age > FLIGHT && !T.gone;
    u.visible = shown;
    mk.visible = shown;
    if (shown) {
      const grow = clamp01((age - FLIGHT) / 0.3);
      u.position.copy(T.pos).setY(0);
      // Facing up the pitch (or home), or on a penalty the way they're going; turning, not snapping round.
      const face = T.face ?? (T.by === "me" ? Math.PI : 0) + (homeward ? Math.PI : 0);
      T.faceNow = T.faceNow === undefined ? face : turnTo(T.faceNow, face, 1 - Math.exp(-dt * 12));
      u.rotation.y = T.faceNow;
      u.rotation.x = stumble;
      u.scale.setScalar(Math.max(0.001, grow * fade));
      mk.position.copy(T.pos).setY(0.05);
    }
    // The ball comes to the new attacker as they land (a penalty taker's waits on the spot).
    if (!penalty && shown && !T.received && age > FLIGHT + 0.15) {
      T.received = true;
      const P = possession.current;
      if (P.kind === "defender") m.kick = { side: P.side, i: P.i, at: n }; // the defender plays it in
      startPass(attackerFeet, { kind: "attacker" }, 0.6, P.kind === "keeper" ? 0.8 : 0.35);
    }
    moveBall(shown);
    if (el) {
      if (labelOn && shown) {
        // Just over the player's head, or their gold star.
        const size = 1.55 * sizeOf(T.cost);
        pin(tmp.c.copy(T.pos).setY(size * (T.elite ? 2.05 : KIT_SCALE * 0.67) + 0.3), state.camera, state.size);
        el.style.opacity = "1";
      } else el.style.opacity = "0";
    }
  });

  return (
    <group>
      {penalty && <PenaltyArea />}
      <mesh ref={card} visible={false}>
        <boxGeometry args={[1.5, 2.1, 0.05]} />
        {[0, 1, 2, 3].map((i) => (
          <meshBasicMaterial key={i} attach={`material-${i}`} color="#E5E7F6" />
        ))}
        <meshBasicMaterial attach="material-4" map={faces[cost - 1] ?? null} toneMapped={false} />
        <meshBasicMaterial attach="material-5" map={back} toneMapped={false} />
      </mesh>
      <mesh ref={ring} rotation-x={-Math.PI / 2} visible={false}>
        <ringGeometry args={[0.55, 0.7, 40]} />
        <meshBasicMaterial ref={ringMat} color={COST_COLOR[cost] ?? COLORS.cold} transparent opacity={0.8} depthWrite={false} />
      </mesh>
      <mesh ref={marker} rotation-x={-Math.PI / 2} visible={false}>
        <ringGeometry args={[0.5, 0.66, 32]} />
        <meshBasicMaterial color={elite ? GOLD : team[by]} transparent opacity={0.85} depthWrite={false} />
      </mesh>
      <Ball ref={ball} />
      <group
        ref={(g) => {
          unit.current = g;
          if (g) g.rotation.order = "YXZ"; // face the way they run, then stumble when tackled
        }}
        name="unit"
        visible={false}
      >
        <group scale={1.55}>{who && <Player key={who.id} cost={who.cost} color={who.color} number={who.number} moves={moves} star={who.elite} />}</group>
      </group>
      {leavers.map((l) => (
        <Leaver key={l.id} who={l} onGone={() => setLeavers((ls) => ls.filter((x) => x.id !== l.id))} />
      ))}
    </group>
  );
}

// The match ball: white, with dark panels.
export function Ball({ ref, visible = true }: { ref: RefObject<THREE.Group | null>; visible?: boolean }) {
  return (
    <group ref={ref} position={[0, 0.2, 0]} visible={visible}>
      <mesh>
        <sphereGeometry args={[0.2, 14, 10]} />
        <meshLambertMaterial color="#FFFFFF" />
      </mesh>
      <mesh>
        <icosahedronGeometry args={[0.206, 0]} />
        <meshBasicMaterial color={COLORS.ink} wireframe />
      </mesh>
    </group>
  );
}

// A penalty taker still walking off when the next penalty comes (or the shootout ends): they carry on out of the picture
// at their pace instead of vanishing where they stood. If the camera sees that far (the wide view at the end), they stop
// past the touchline and wait there.
function Leaver({ who, onGone }: { who: Leaving; onGone: () => void }) {
  const g = useRef<THREE.Group>(null);
  const moves = useRef<Moves>({ ...standing(), walk: who.pace === LEAVE.run ? 2 : 1 });
  const ndc = useMemo(() => new THREE.Vector3(), []);
  const gone = useRef(false);
  useFrame((state, dt) => {
    const o = g.current;
    if (!o || gone.current) return;
    const going = o.position.x > OFF_X;
    if (going) o.position.addScaledVector(PENALTY.exit, who.pace * Math.min(dt, 0.1));
    moves.current.walk = going ? (who.pace === LEAVE.run ? 2 : 1) : 0;
    o.rotation.y = turnTo(o.rotation.y, EXIT_FACE, 1 - Math.exp(-dt * 12));
    if (Math.abs(ndc.copy(o.position).setY(1).project(state.camera).x) > 1.25) {
      gone.current = true;
      onGone();
    }
  });
  return (
    <group ref={g} position={who.at} rotation-y={who.face} name="unit-leaving">
      <group scale={1.55}>
        <Player cost={who.cost} color={who.color} number={who.number} moves={moves} star={who.elite} />
      </group>
    </group>
  );
}

// For a penalty, the markings it needs: the penalty area round the small box, the spot, and the arc outside the area.
// A match's pitch only draws the small box, which would leave the spot out on its own.
function PenaltyArea() {
  const geometry = useMemo(() => {
    const y = 0.036;
    const front = -GOAL_LINE + 5.6;
    const line = (w: number, d: number, x: number, z: number) => new THREE.PlaneGeometry(w, d).rotateX(-Math.PI / 2).translate(x, y, z);
    const parts = [
      line(6, 0.07, 0, front),
      ...[-1, 1].map((s) => line(0.07, 5.6, s * 3, -GOAL_LINE + 2.8)),
      new THREE.CircleGeometry(0.12, 20).rotateX(-Math.PI / 2).translate(PENALTY.spot.x, y, PENALTY.spot.z),
      // The arc: the part of a circle round the spot that lies outside the area, toward the halfway line.
      new THREE.RingGeometry(1.3, 1.37, 32, 1, (229 * Math.PI) / 180, (82 * Math.PI) / 180).rotateX(-Math.PI / 2).translate(PENALTY.spot.x, y, PENALTY.spot.z),
    ];
    const merged = mergeGeometries(parts) ?? new THREE.BufferGeometry();
    parts.forEach((g) => g.dispose());
    return merged;
  }, []);
  useEffect(() => () => geometry.dispose(), [geometry]);
  return (
    <mesh geometry={geometry}>
      <meshBasicMaterial color="#FFFFFF" transparent opacity={0.85} />
    </mesh>
  );
}

// The cards' faces drawn to canvases, one per cost (its colour, its cost and what it plays as), and one back: gold-edged,
// so a flying card stands out against the stands.
function useCardFaces(): { faces: THREE.CanvasTexture[]; back: THREE.CanvasTexture } {
  const made = useMemo(
    () =>
      [1, 2, 3, 4, 0].map(() => {
        const canvas = Object.assign(document.createElement("canvas"), { width: 256, height: 360 });
        const t = new THREE.CanvasTexture(canvas);
        t.colorSpace = THREE.SRGBColorSpace;
        return { canvas, t };
      }),
    [],
  );
  useEffect(() => {
    let live = true;
    const font = (size: number, weight = 800) => `${weight} ${size}px "Plus Jakarta Sans Variable", system-ui, sans-serif`;
    const draw = () => {
      if (!live) return;
      made.forEach(({ canvas, t }, i) => {
        const ctx = canvas.getContext("2d");
        if (!ctx) return;
        const cost = i + 1;
        const colour = COST_COLOR[cost] ?? COLORS.amber;
        ctx.clearRect(0, 0, 256, 360);
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        if (i === 4) {
          ctx.fillStyle = COLORS.amber;
          ctx.beginPath();
          ctx.roundRect(0, 0, 256, 360, 26);
          ctx.fill();
          ctx.fillStyle = COLORS.indigoDeep;
          ctx.beginPath();
          ctx.roundRect(12, 12, 232, 336, 18);
          ctx.fill();
          ctx.strokeStyle = "rgba(255,255,255,0.35)";
          ctx.lineWidth = 6;
          ctx.beginPath();
          ctx.roundRect(28, 28, 200, 304, 14);
          ctx.stroke();
          ctx.fillStyle = COLORS.amber;
          ctx.beginPath();
          ctx.arc(128, 180, 62, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = "#FFFFFF";
          ctx.font = font(92);
          ctx.fillText("?", 128, 186);
        } else {
          ctx.fillStyle = colour;
          ctx.beginPath();
          ctx.roundRect(0, 0, 256, 360, 26);
          ctx.fill();
          ctx.fillStyle = "#FFFFFF";
          ctx.beginPath();
          ctx.roundRect(12, 12, 232, 336, 18);
          ctx.fill();
          ctx.fillStyle = colour;
          ctx.beginPath();
          ctx.arc(54, 54, 30, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = "#FFFFFF";
          ctx.font = font(36);
          ctx.fillText(String(cost), 54, 56);
          ctx.fillStyle = COLORS.ink;
          ctx.font = font(150);
          ctx.fillText("?", 128, 190);
          ctx.font = font(30, 700);
          ctx.fillStyle = colour;
          ctx.fillText(roleOf(cost).toUpperCase(), 128, 312, 216);
        }
        t.needsUpdate = true;
      });
    };
    draw();
    document.fonts?.load(font(36)).then(draw, () => {});
    return () => void (live = false);
  }, [made]);
  useEffect(() => () => made.forEach(({ t }) => t.dispose()), [made]);
  return { faces: made.slice(0, 4).map((f) => f.t), back: made[4]!.t };
}
