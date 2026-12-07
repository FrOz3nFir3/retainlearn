// The last bell: it rings once a day, the first time you see your campus with today's timetable done, in 3D (the clock
// tower's top swings, scene/Props.tsx) or in 2D (the timetable's bell swings, Campus.tsx). One mark a day on the device
// for both, so switching views doesn't ring it again.
import { useRef } from "react";

// When the bell rings (performance.now()), or 0: no bell this time.
export function useBellAt(rung: boolean): number {
  const at = useRef(0);
  if (rung && !at.current) {
    const key = `retainlearn:bell:${new Date().toDateString()}`;
    try {
      if (!localStorage.getItem(key)) {
        localStorage.setItem(key, "1");
        at.current = performance.now() + 900; // after the campus has drawn
      }
    } catch {
      // Storage blocked: no bell, rather than one on every visit.
    }
  }
  return at.current;
}
