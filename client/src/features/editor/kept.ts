// The editor's unsaved changes kept on this device (PLAN 14.14), apart from the rest of the draft's code (draft.ts) so
// signing out can forget them without loading the editor.
import type { Change, Clash } from "@retainlearn/core";

// Per account and set, for a month at most, and gone when you sign out (forgetUnsaved), so whoever uses this browser
// next doesn't find them. Storage can be blocked or full (private browsing, a setting): then nothing is kept, and the
// changes last as long as the page.
const KEEP_DAYS = 30;
const PREFIX = "retainlearn:unsaved:";
export const keptKey = (username: string, setId: string): string => `${PREFIX}${username}:${setId}`;
// version: the set's, that the changes are against; at: when they last changed.
export type Kept = { version: number; changes: Change[]; clashes: Clash[]; at: number };
const isKept = (value: unknown): value is Kept & { v: 1 } => {
  const k = value as Partial<Kept & { v: number }> | null;
  return k?.v === 1 && typeof k.version === "number" && typeof k.at === "number" && Array.isArray(k.changes) && Array.isArray(k.clashes);
};
const fresh = (kept: Kept, now: number) => now - kept.at < KEEP_DAYS * 864e5 && (kept.changes.length > 0 || kept.clashes.length > 0);

// What's kept for a set, when it's from this app (an older shape is let go) and this month. raw: a storage event's value.
export function readKept(username: string, setId: string, now = Date.now(), raw?: string | null): Kept | null {
  try {
    const value: unknown = JSON.parse((raw === undefined ? localStorage.getItem(keptKey(username, setId)) : raw) ?? "null");
    if (isKept(value) && fresh(value, now)) return { version: value.version, changes: value.changes, clashes: value.clashes, at: value.at };
  } catch {
    // Not kept.
  }
  return null;
}
// Keeps them (nothing to keep: the copy goes). false when storage refused them.
export function writeKept(username: string, setId: string, kept: Kept | null): boolean {
  try {
    if (kept && (kept.changes.length || kept.clashes.length)) localStorage.setItem(keptKey(username, setId), JSON.stringify({ v: 1, ...kept }));
    else localStorage.removeItem(keptKey(username, setId));
    return true;
  } catch {
    return false;
  }
}
// Every set's copy that's past its month (or all of them, signing out).
function forget(all: boolean, now = Date.now()): void {
  try {
    for (let i = localStorage.length - 1; i >= 0; i--) {
      const key = localStorage.key(i);
      if (!key?.startsWith(PREFIX)) continue;
      const value: unknown = all ? null : JSON.parse(localStorage.getItem(key) ?? "null");
      if (all || !isKept(value) || !fresh(value, now)) localStorage.removeItem(key);
    }
  } catch {
    // Nothing kept.
  }
}
export const forgetOldUnsaved = (now = Date.now()): void => forget(false, now);
export const forgetUnsaved = (): void => forget(true);
