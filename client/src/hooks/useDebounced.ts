// A value that settles: what it was once it stopped changing for a moment. For a search sent as you type, one request
// when you pause rather than one per letter (useDeferredValue only puts off the drawing: each letter still asks).
import { useEffect, useState } from "react";

// How long a pause in typing is, for every search box that asks as you type.
export const TYPING_PAUSE = 300; // ms

export function useDebounced<T>(value: T, ms = TYPING_PAUSE): T {
  const [settled, setSettled] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setSettled(value), ms);
    return () => clearTimeout(timer);
  }, [value, ms]);
  return settled;
}
