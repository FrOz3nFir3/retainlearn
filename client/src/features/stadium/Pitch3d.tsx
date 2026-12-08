// The pitch in 3D (scene/PitchScene.tsx, with three.js, loaded when it's first shown) for a match, the daily penalties
// and training, where useStadium3d says so. If it doesn't start, or stops (the graphics card gives the canvas up),
// onFail: the screen goes back to its flat pitch, for this visit to it.
import { Suspense, lazy, useEffectEvent, useLayoutEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import { Icon } from "#components/ui/Icon.tsx";
import { SceneBoundary, useStadium3d } from "#features/campus/view.ts";
import type { SquadMember } from "./scene/Drills.tsx";
import type { PitchProps, SceneStage, Score } from "./scene/PitchScene.tsx";

const PitchScene = lazy(() => import("./scene/PitchScene.tsx"));

export function Pitch3d({ onFail, ...props }: Omit<PitchProps, "onLost"> & { onFail: () => void }) {
  return (
    <SceneBoundary name="The 3D pitch" onError={onFail}>
      <Suspense fallback={null}>
        <PitchScene {...props} onLost={onFail} />
      </Suspense>
    </SceneBoundary>
  );
}

// How long a screen waits for the 3D pitch to show an ending before showing it anyway (the longest, training's
// keepy-uppies, takes about 3 s; a hidden tab draws nothing).
export const LANDS_BY = 4_000;

// The switch between the 3D pitch and the flat one, in the pitch's corner, wherever this device can play in 3D: the way
// to stop the 3D pitch's motion, for anyone who'd rather it were still (useStadium3d's pick). None to press in a
// skeleton (onPick).
export function PitchSwitch({ in3d, onPick }: { in3d: boolean; onPick?: (in3d: boolean) => void }) {
  return (
    <button
      type="button"
      onClick={() => onPick?.(!in3d)}
      className="absolute top-2 left-2 z-20 flex items-center gap-1.5 rounded-full bg-night/70 py-1 pr-2.5 pl-2 text-xs font-semibold text-white/85 ring-1 ring-white/15 backdrop-blur-sm hover:bg-night/90 hover:text-white"
    >
      <Icon name={in3d ? "grid" : "cube"} className="size-3.5" />
      {in3d ? "Show in 2D" : "Show in 3D"}
    </button>
  );
}

// The pitch of a screen played a turn at a time, the daily penalties and training. In 3D: the player taking the turn
// with a label over them (Penalty 2; in training, what the card plays as), the big call (banner) once the ball has done
// what it does, and the LED boards counting the turns that have ended (score, from each one's result so far: right or
// not). Flat (flat): the call at once. stage: the turn being taken; null before the first and after the last (the whole
// bowl in view). onLand: a turn's ending has shown (its stage id; once each), so the screen calls it only then.
type TurnPitchProps = {
  mode: "penalty" | "training";
  stage: SceneStage | null;
  label: string;
  banner: ReactNode;
  flat: ReactNode;
  results: readonly boolean[];
  score: (counted: readonly boolean[]) => Score;
  team: PitchProps["team"];
  keeper: string;
  winner: PitchProps["winner"];
  squad?: readonly SquadMember[];
  onLand: (id: number) => void;
};
export function TurnPitch({ mode, stage, label, banner, flat, results, score, team, keeper, winner, squad = [], onLand }: TurnPitchProps) {
  const { in3d, can3d, pick } = useStadium3d();
  const [failed, setFailed] = useState(false);
  const unit = useRef<HTMLDivElement>(null);
  const shown3d = in3d && !failed;
  const [landed, setLanded] = useState(0); // the last turn whose ending has shown (stage ids count from 1)
  const resolved = stage?.resolvedAt ? stage.id : 0;
  // An ending shows at once on the flat pitch; in 3D, when the scene shows it (onImpact), or LANDS_BY after the answer
  // whatever happens. Told once a turn (landed only goes up), before the screen paints: the flat call is never late.
  useLayoutEffect(() => {
    if (!resolved) return;
    const land = () => setLanded((l) => Math.max(l, resolved));
    if (!shown3d) return land();
    const t = setTimeout(land, LANDS_BY);
    return () => clearTimeout(t);
  }, [resolved, shown3d]);
  const tell = useEffectEvent(onLand);
  useLayoutEffect(() => {
    if (landed) tell(landed);
  }, [landed]);
  if (!shown3d) {
    return (
      <>
        {flat}
        {resolved > 0 && banner}
        {can3d && !failed && <PitchSwitch in3d={false} onPick={pick} />}
      </>
    );
  }
  return (
    <>
      <PitchSwitch in3d onPick={pick} />
      <Pitch3d
        mode={mode}
        stage={stage}
        active={null}
        answering={stage && !stage.resolvedAt ? "bot" : null}
        winner={winner}
        team={team}
        keeper={keeper}
        rim="normal"
        score={score(stage ? results.slice(0, landed) : results)}
        anchors={{ unit }}
        bowl={!stage}
        squad={squad}
        onImpact={(e) => e.kind !== "pass" && setLanded((l) => Math.max(l, e.id))}
        onFail={() => setFailed(true)}
      />
      <div ref={unit} className="pointer-events-none absolute top-0 left-0 opacity-0 transition-opacity duration-200 will-change-transform">
        <div className="-translate-x-1/2 -translate-y-full pb-1">
          <span className="rounded-full bg-night/80 px-2 py-0.5 text-[11px] font-bold whitespace-nowrap text-white">{label}</span>
        </div>
      </div>
      {resolved > 0 && landed >= resolved && banner}
    </>
  );
}
