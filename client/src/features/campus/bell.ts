// The last bell: it rings once a day, the first time you see your campus with today's timetable done, in 3D (the clock
// tower's top swings, scene/Props.tsx) or in 2D (the timetable's bell swings, Campus.tsx). One mark on the device for
// both, the day it last rang, so switching views doesn't ring it again.
import { useEffect, useRef } from "react";

const KEY = "retainlearn:bell";
const OLD_KEYS = "retainlearn:bell:"; // a key a day, as marks were once kept: cleared away when the mark is next written
const today = () => new Date().toDateString(); // this device's day

// Whether the bell has rung on this device today; with storage blocked, as if it had (no bell, rather than one on every
// visit).
function rangToday(): boolean {
  try {
    return localStorage.getItem(KEY) === today();
  } catch {
    return true;
  }
}

// The day's mark, in place of the last one; the old marks go with it.
function markRung(): void {
  try {
    localStorage.setItem(KEY, today());
    for (let i = localStorage.length - 1; i >= 0; i--) {
      const key = localStorage.key(i);
      if (key?.startsWith(OLD_KEYS)) localStorage.removeItem(key);
    }
  } catch {
    // Storage full or blocked: not marked (blocked, it never rang: rangToday).
  }
}

// When the bell rings (performance.now()), or 0: no bell this time. Decided as the campus renders; the mark is written
// in an effect, once that render is on screen, so a render that never reaches the screen doesn't use up the day's bell.
export function useBellAt(rung: boolean): number {
  const at = useRef(0);
  if (rung && !at.current && !rangToday()) at.current = performance.now() + 900; // after the campus has drawn
  const ringing = at.current > 0;
  useEffect(() => {
    if (ringing) markRung();
  }, [ringing]);
  return at.current;
}
