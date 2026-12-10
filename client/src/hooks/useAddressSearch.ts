// A search box tied to the address's search: the box leads while you type, and what's typed (trimmed) goes to onPause
// once you pause, to put it in the address (replaced, so the back button skips each letter; back on page 1). The box
// follows the address when that changes from elsewhere (the back button, a link), but a space at the end of what you're
// typing isn't taken away.
import { useEffect, useEffectEvent, useState } from "react";
import { TYPING_PAUSE } from "./useDebounced.ts";

export function useAddressSearch(search: string, onPause: (typed: string) => void): [string, (typed: string) => void] {
  const [typed, setTyped] = useState(search);
  useEffect(() => setTyped((t) => (t.trim() === search ? t : search)), [search]);
  const settle = useEffectEvent(onPause);
  useEffect(() => {
    if (typed.trim() === search) return;
    const timer = setTimeout(() => settle(typed.trim()), TYPING_PAUSE);
    return () => clearTimeout(timer);
  }, [typed, search]);
  return [typed, setTyped];
}
