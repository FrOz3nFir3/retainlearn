// The stadium on the campus (the prototype's scene/Stadium.jsx): the venue a match is played in (stadium/scene/
// Venue.tsx), drawn to fit its plot, so walking in shows the same place up close, with supporters in the stands. Its
// long side faces the quad. The LED boards and its label say what today's match period is (the timetable's third:
// a match, or the daily penalties, in its own topic); the label tags it while it's still to play. A tap walks you over
// on your campus and opens the stadium; its label is the link straight to it, for the keyboard and screen readers. A
// ring round it, and its label in full, while it's pointed at, you're walking to it, or the stadium is open over the
// world.
import { Suspense, useState } from "react";
import type { ThreeEvent } from "@react-three/fiber";
import type { MatchPeriod } from "@retainlearn/core";
import { BOWL_EDGE, Floodlights, GOAL_LINE, Goal, LedBoards, Pitch, Stands, Supporters, useLedTexture } from "#features/stadium/scene/Venue.tsx";
import { pointer } from "./Building.tsx";
import { Label, PlaceLink } from "./Label.tsx";
import { STADIUM } from "./places.ts";
import { COLORS, facingCenter } from "./util.ts";
import { useHeadedTo } from "./you.ts";

// The venue at this size fills the plot: the bowl's length (its z) along the quad.
const SCALE = STADIUM.size[0] / (2 * BOWL_EDGE.rz);

// Today's match period in words: what it is and where, or that it's done.
const todayOf = (match: MatchPeriod | null): string =>
  !match ? "Matches and the daily penalties" : match.mode === "match" ? `Today's match in ${match.topic}${match.done ? ": done" : ""}` : `Today's penalties in ${match.topic}${match.done ? ": done" : ""}`;

type Props = {
  match: MatchPeriod | null; // the day's third period, when the timetable has one
  open: boolean; // the stadium's page is open over the world
  labels: boolean; // off inside a building, as every place's
  onOpen: () => void;
  onTap?: () => void;
  onFocus?: (at: readonly [number, number]) => void;
};
export function Stadium({ match, open, labels, onOpen, onTap = onOpen, onFocus }: Props) {
  const [lit, setLit] = useState(false);
  const headed = useHeadedTo("stadium");
  const picked = lit || open || headed;
  const today = todayOf(match);
  const board = useLedTexture(`Stadium   ★   ${today}   ★   RetainLearn`);
  const due = match && !match.done ? (match.mode === "match" ? "A match today" : "Daily penalties ready") : null;
  return (
    <group position={[STADIUM.pos[0], 0, STADIUM.pos[1]]} rotation-y={facingCenter(STADIUM.pos)}>
      <group
        onClick={(e: ThreeEvent<MouseEvent>) => {
          e.stopPropagation();
          if (labels && e.delta < 6) onTap();
        }}
        onPointerOver={(e: ThreeEvent<PointerEvent>) => {
          if (!labels) return;
          pointer.onPointerOver(e);
          setLit(true);
        }}
        onPointerOut={() => {
          pointer.onPointerOut();
          setLit(false);
        }}
      >
        {/* Raised a little so the track clears the lot (the venue's ground is at 0 in a match). */}
        <group position-y={0.05} rotation-y={Math.PI / 2} scale={SCALE}>
          <Pitch />
          <Stands />
          <Suspense fallback={null}>
            <Supporters />
          </Suspense>
          <LedBoards texture={board} />
          <Floodlights />
          {[1, -1].map((end) => (
            <group key={end} position-z={end * GOAL_LINE} rotation-y={end > 0 ? Math.PI : 0}>
              <Goal color={end > 0 ? COLORS.indigo : COLORS.amber} />
            </group>
          ))}
        </group>
      </group>
      {picked && (
        <mesh rotation-x={-Math.PI / 2} position-y={0.06}>
          <ringGeometry args={[9.2, 9.6, 64]} />
          <meshBasicMaterial color={COLORS.indigo} />
        </mesh>
      )}
      {labels && (
        <Label position={[0, 6.4, 0]}>
          {/* Named as it reads, with a comma (the chip's parts are flex items, which would be read with odd spaces). */}
          <PlaceLink href="/stadium" label={due ? `Stadium, ${due}` : `Stadium: ${today}`} go={onOpen} onFocus={() => onFocus?.(STADIUM.pos)} className={picked ? undefined : "opacity-90"}>
            <span className="font-semibold">Stadium</span>
            {due && <span className="scene-chip-tag bg-bell-wash text-bell-ink">{due}</span>}
          </PlaceLink>
        </Label>
      )}
    </group>
  );
}
