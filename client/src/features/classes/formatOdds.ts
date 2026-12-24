// How likely something you've seen before is asked another way (formats.ts). In development only, the browser checks
// set it: "off" keeps every class the usual way (the checks written for it stay as they were), "all" asks everything
// that can be another way. A production build has neither: import.meta.env.DEV is false there.
import { FORMAT_ODDS } from "./formats.ts";

export function formatOdds(): number {
  if (!import.meta.env?.DEV) return FORMAT_ODDS;
  try {
    const set = localStorage.getItem("e2e:formats");
    return set === "off" ? 0 : set === "all" ? 1 : FORMAT_ODDS;
  } catch {
    return FORMAT_ODDS;
  }
}
