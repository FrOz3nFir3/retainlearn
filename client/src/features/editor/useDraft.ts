// The editor's unsaved changes on screen (draft.ts's rules; PLAN 14.14): the set as it was read and what you changed,
// kept on this device as you go, and the three ways they leave it: saved (the set's editors), sent as your one
// suggestion (anyone else signed in), or discarded. The set moving on (someone else saved) applies them again to it;
// a change whose item someone else changed meanwhile waits as a clash. For anyone else, your open suggestion is part of
// it: opening the editor shows its changes, and what you change after is what "Update suggestion" adds.
// A guest has no changes: the set as it is.
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useBlocker } from "react-router-dom";
import { applyChanges, diffSets } from "@retainlearn/core";
import type { Change, Clash, EditableSet, StudySetContent, StudySetSaved, SuggestionView } from "@retainlearn/core";
import { toast } from "#components/ui/Toast.tsx";
import { plural } from "#utils/format.ts";
import { applyMine, clashKey, editableOf, marksOf, problemsOf, rebase } from "./draft.ts";
import { forgetOldUnsaved, keptKey, readKept, writeKept } from "./kept.ts";
import type { Marks } from "./draft.ts";
import { useSaveChangesMutation, useSendSuggestionMutation, useWithdrawSuggestionMutation } from "./editorApi.ts";
import type { Access } from "./shared.ts";

// base: the set the changes are against (version: its version); sent: what your open suggestion holds, against it
// (sentAt: when it was sent, as last read); at: when the changes last changed; since: when the changes this device kept
// from an earlier visit were made (until you act on them).
type State = { setId: string; base: EditableSet; version: number; changes: Change[]; sent: Change[]; sentAt: string | null; clashes: Clash[]; at: number; since: number | null };
const NONE: Change[] = [];
const NO_CLASHES: Clash[] = [];

const suggested = (base: EditableSet, mine: SuggestionView | null): Change[] => (mine ? rebase(base, mine.changes.map((c) => c.change)).changes : NONE);

// What the editor opens with: what this device kept for the set (from an earlier visit), else your open suggestion,
// else nothing. Kept changes that no longer apply (an older shape) are let go rather than breaking the editor.
function start(set: StudySetContent, username: string, mine: SuggestionView | null): State {
  const base = editableOf(set);
  const sent = suggested(base, mine);
  const kept = readKept(username, set._id);
  let from: { changes: Change[]; clashes: Clash[] } = { changes: sent, clashes: NO_CLASHES };
  if (kept) {
    try {
      from = rebase(base, kept.changes, kept.clashes);
    } catch {
      writeKept(username, set._id, null);
    }
  }
  return { setId: set._id, base, version: set.version, ...from, sent, sentAt: mine?.sentAt ?? null, at: kept?.at ?? Date.now(), since: kept ? kept.at : null };
}

const mergeClashes = (a: readonly Clash[], b: readonly Clash[]): Clash[] => {
  const keys = new Set(b.map(clashKey));
  return [...a.filter((c) => !keys.has(clashKey(c))), ...b];
};

// clashes: how many of the changes clashed; reloaded: false when the set couldn't be read again after a save.
export type Outcome = { ok: true; saved?: StudySetSaved; clashes: number; reloaded: boolean } | { ok: false; error: unknown };

type Args = {
  set: StudySetContent;
  access: Access;
  username: string | null;
  // Your open suggestion (anyone else's editor): undefined until it's known.
  mine: SuggestionView | null | undefined;
  // The set read again, after a save: its content as the server keeps it.
  refetch: () => Promise<StudySetContent>;
};

export type Draft = {
  base: EditableSet;
  draft: EditableSet;
  changes: Change[];
  // What a save or a suggestion would add: every change (the set's editors), or what differs from your suggestion.
  unsent: Change[];
  sent: Change[];
  clashes: Clash[];
  marks: Marks;
  problems: string[];
  busy: boolean;
  // Whether this device keeps them (storage can be blocked).
  kept: boolean;
  since: number | null;
  // A way out of the editor in the app while changes would be lost (storage blocked): the editor asks.
  blocker: ReturnType<typeof useBlocker>;
  edit: (next: (draft: EditableSet, base: EditableSet) => EditableSet) => void;
  settle: (clash: Clash, mine: boolean) => void;
  discard: () => void;
  acknowledge: () => void;
  save: () => Promise<Outcome>;
  suggest: (note: string) => Promise<Outcome>;
  withdraw: () => Promise<Outcome>;
};

export function useDraft({ set, access, username, mine, refetch }: Args): Draft {
  const editing = access !== "guest" && !!username && mine !== undefined;
  const [state, setState] = useState<State | null>(null);
  const [busy, setBusy] = useState(false);
  const [kept, setKept] = useState(true);
  const [saveChanges] = useSaveChangesMutation();
  const [sendSuggestion] = useSendSuggestionMutation();
  const [withdrawSuggestion] = useWithdrawSuggestionMutation();

  // Kept up to date as the screen draws (React's way of following a prop: set while rendering, drawn again at once).
  let current = state;
  if (editing && username && current?.setId !== set._id) {
    current = start(set, username, mine ?? null);
    setState(current);
  } else if (current && !busy) {
    // The set moved on (someone saved, a suggestion was accepted, a save was undone): the changes applied to it again.
    if (set.version !== current.version) {
      const base = editableOf(set);
      current = { ...current, base, version: set.version, ...rebase(base, current.changes, current.clashes), sent: rebase(base, current.sent).changes };
      setState(current);
    }
    // Your suggestion changed elsewhere (sent from another tab, decided, withdrawn): it's what's sent now, and when nothing
    // here was unsent, it's what you see.
    if (access === "contributor" && mine !== undefined && (mine?.sentAt ?? null) !== current.sentAt) {
      const was = applyChanges(current.base, current.sent).set;
      const untouched = !diffSets(was, applyChanges(current.base, current.changes).set).length;
      const sent = suggested(current.base, mine);
      current = { ...current, sent, sentAt: mine?.sentAt ?? null, ...(untouched ? { changes: sent } : {}) };
      setState(current);
    }
  }

  const base = useMemo(() => current?.base ?? editableOf(set), [current?.base, set]);
  const changes = current?.changes ?? NONE;
  const sent = current?.sent ?? NONE;
  const draft = useMemo(() => (changes.length ? applyChanges(base, changes).set : base), [base, changes]);
  const sentSet = useMemo(() => (sent.length ? applyChanges(base, sent).set : base), [base, sent]);
  const unsent = useMemo(() => (sent.length ? diffSets(sentSet, draft) : changes), [sent, sentSet, draft, changes]);
  const marks = useMemo(() => marksOf(changes), [changes]);
  const problems = useMemo(() => problemsOf(base, changes), [base, changes]);
  const clashes = current?.clashes ?? NO_CLASHES;

  // Kept on this device while there's something unsent or a clash to settle; otherwise the copy goes (your sent
  // suggestion is read from the server).
  useEffect(() => {
    if (!state || !username) return;
    const keep = unsent.length > 0 || state.clashes.length > 0;
    setKept(writeKept(username, state.setId, keep ? { version: state.version, changes: state.changes, clashes: state.clashes, at: state.at } : null));
  }, [state, username, unsent.length]);
  useEffect(() => forgetOldUnsaved(), []);

  // Another tab of this set's editor changed them: its changes here too, and the set read again when they were saved
  // or are newer than the set here.
  const latest = useRef({ version: set.version, refetch });
  useLayoutEffect(() => {
    latest.current = { version: set.version, refetch };
  });
  useEffect(() => {
    if (!editing || !username) return;
    const key = keptKey(username, set._id);
    const onStorage = (e: StorageEvent) => {
      if (e.key !== key) return;
      const other = readKept(username, set._id, Date.now(), e.newValue);
      setState((s) => {
        if (!s) return s;
        const from = other ? rebase(s.base, other.changes, other.clashes) : { changes: s.sent, clashes: NO_CLASHES };
        return { ...s, ...from, at: other?.at ?? Date.now(), since: null };
      });
      if (!other || other.version > latest.current.version) void latest.current.refetch().catch(() => undefined);
    };
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, [editing, username, set._id]);

  // Leaving: the changes stay on this device, and it says so. Where storage is blocked they can't, so leaving asks first
  // (a reload or a closed tab: the browser asks; a way out in the app: asked on screen, by the editor).
  const leaving = useRef<{ unsent: number; kept: boolean; username: string | null; setId: string | null }>({ unsent: 0, kept: true, username: null, setId: null });
  useLayoutEffect(() => {
    leaving.current = { unsent: unsent.length, kept, username, setId: state?.setId ?? null };
  });
  useEffect(() => {
    // Not on the check React's development mode makes by unmounting at once.
    let shown = false;
    const timer = setTimeout(() => (shown = true));
    return () => {
      clearTimeout(timer);
      const { unsent: n, kept: stays, username: who, setId } = leaving.current;
      // Nor when signing out just forgot them (it leaves for the home page).
      const there = !!who && !!setId && readKept(who, setId) !== null;
      if (shown && n > 0 && stays && there) toast(`Your ${plural(n, "change")} ${n === 1 ? "is" : "are"} kept on this device.`);
    };
  }, []);
  const unprotected = unsent.length > 0 && !kept;
  useEffect(() => {
    if (!unprotected) return;
    const onUnload = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", onUnload);
    return () => window.removeEventListener("beforeunload", onUnload);
  }, [unprotected]);
  const blocker = useBlocker(({ currentLocation, nextLocation }) => unprotected && currentLocation.pathname !== nextLocation.pathname);

  const change = (update: (s: State) => Partial<State>) => setState((s) => (s ? { ...s, ...update(s), at: Date.now(), since: null } : s));
  const edit: Draft["edit"] = (next) => change((s) => ({ changes: diffSets(s.base, next(applyChanges(s.base, s.changes).set, s.base)) }));
  const settle: Draft["settle"] = (clash, useYours) =>
    change((s) => ({
      clashes: s.clashes.filter((c) => clashKey(c) !== clashKey(clash)),
      ...(useYours ? { changes: diffSets(s.base, applyMine(applyChanges(s.base, s.changes).set, clash)) } : {}),
    }));
  const discard = () => change((s) => ({ changes: s.sent, clashes: NO_CLASHES }));
  const acknowledge = () => setState((s) => (s ? { ...s, since: null } : s));

  // A save: applied on the server, then the set read again, so what's shown is what it kept (it tidies what you wrote:
  // the same HTML rules everywhere). Changes that clashed on the server wait here to be settled.
  const save = async (): Promise<Outcome> => {
    if (!state || busy) return { ok: false, error: null };
    setBusy(true);
    try {
      const saved = await saveChanges({ setId: state.setId, version: state.version, changes: state.changes }).unwrap();
      const fresh = await refetch().catch(() => null);
      setState((s) =>
        s ? { ...s, ...(fresh ? { base: editableOf(fresh), version: fresh.version } : {}), changes: NONE, sent: NONE, clashes: mergeClashes(s.clashes, saved.clashes), at: Date.now(), since: null } : s,
      );
      return { ok: true, saved, clashes: saved.clashes.length, reloaded: !!fresh };
    } catch (error) {
      return { ok: false, error };
    } finally {
      setBusy(false);
    }
  };

  // Your suggestion, made or replaced: what it holds is what the server kept of it (tidied, as a save is).
  const suggest = async (note: string): Promise<Outcome> => {
    if (!state || busy) return { ok: false, error: null };
    setBusy(true);
    try {
      const out = await sendSuggestion({ setId: state.setId, version: state.version, changes: state.changes, note }).unwrap();
      setState((s) => {
        if (!s) return s;
        const kept = rebase(s.base, out.suggestion.changes.map((c) => c.change)).changes;
        return { ...s, changes: kept, sent: kept, sentAt: out.suggestion.sentAt, at: Date.now(), since: null };
      });
      // Clashes there mean the set moved on since it was read here: read it again, and they show here too.
      if (out.clashes.length) void refetch().catch(() => undefined);
      return { ok: true, clashes: out.clashes.length, reloaded: true };
    } catch (error) {
      return { ok: false, error };
    } finally {
      setBusy(false);
    }
  };

  // Withdrawing it discards its changes (the screen asks first).
  const withdraw = async (): Promise<Outcome> => {
    if (!state || busy) return { ok: false, error: null };
    setBusy(true);
    try {
      await withdrawSuggestion(state.setId).unwrap();
      setState((s) => (s ? { ...s, changes: NONE, sent: NONE, sentAt: null, clashes: NO_CLASHES, at: Date.now(), since: null } : s));
      return { ok: true, clashes: 0, reloaded: true };
    } catch (error) {
      return { ok: false, error };
    } finally {
      setBusy(false);
    }
  };

  return { base, draft, changes, unsent, sent, clashes, marks, problems, busy, kept, since: current?.since ?? null, blocker, edit, settle, discard, acknowledge, save, suggest, withdraw };
}
