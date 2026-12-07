// A guest's classes, kept on this device until they sign in or sign up: what makes "Sign in to keep this" true. The
// class saver (useClassSaver.ts) hands a guest's batches here instead of to the server, exactly as it would have sent
// them. Once there's an account they're sent to it, in order, as if the guest had been signed in all along: a finished
// class counts as finished (timetable, streak), one left halfway can be carried on. The server saves each numbered
// batch once, so sending one again (after a failure, or from two tabs) changes nothing. Plain TypeScript with the
// sending passed in, so its rules are tested without a browser (guestClasses.test.ts). Until then they're also the
// guest's progress (guestProgress), so the try-out carries on from one class to the next.
// A try-out, not storage: a day at most, and the last few sittings.
import { applyAnswers, dayKey } from "@retainlearn/core";
import type { ProgressView, QuestionItem, SaveAnswersBody } from "@retainlearn/core";
import { Refused } from "./classSaver.ts";

const KEY = "retainlearn:guest-classes";
export const KEEP_MS = 24 * 60 * 60 * 1000;
export const MAX_SITTINGS = 10;

// One sitting of a class: its set, when it last changed, and its batches (each names the sitting: classKey).
export type KeptSitting = { setId: string; at: number; batches: SaveAnswersBody[] };

const isSitting = (s: unknown): s is KeptSitting => {
  const k = s as Partial<KeptSitting> | null;
  return typeof k?.setId === "string" && typeof k.at === "number" && Array.isArray(k.batches) && k.batches.length > 0;
};
const sameSitting = (a: KeptSitting, b: KeptSitting) => a.setId === b.setId && a.batches[0]?.classKey === b.batches[0]?.classKey;

const listeners = new Set<() => void>(); // see onKeptChange

// Storage can be blocked or full (private browsing, a setting): then a guest's class just isn't kept.
function stored(): string | null {
  try {
    return localStorage.getItem(KEY);
  } catch {
    return null;
  }
}
function parse(raw: string | null): KeptSitting[] {
  try {
    const value: unknown = JSON.parse(raw ?? "[]");
    return Array.isArray(value) ? value.filter(isSitting) : [];
  } catch {
    return [];
  }
}
const read = () => parse(stored());
function write(sittings: readonly KeptSitting[]): void {
  try {
    if (sittings.length) localStorage.setItem(KEY, JSON.stringify(sittings));
    else localStorage.removeItem(KEY);
  } catch {
    // Not kept: see stored().
  }
  for (const listener of listeners) listener();
}

// A page showing a guest's progress (the classroom, with useSyncExternalStore) is told when what's kept changes, and
// is given the same list until what's stored changes.
export function onKeptChange(listener: () => void): () => void {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}
let snapshot: { raw: string | null; sittings: KeptSitting[] } = { raw: null, sittings: [] };
export function keptSnapshot(): KeptSitting[] {
  const raw = stored();
  if (raw !== snapshot.raw) snapshot = { raw, sittings: parse(raw) };
  return snapshot.sittings;
}
const current = (sittings: readonly KeptSitting[], now: number) => sittings.filter((s) => now - s.at < KEEP_MS).slice(-MAX_SITTINGS);

// A guest's batch, kept with the rest of its sitting. A batch number already kept isn't kept twice.
export function keepGuestBatch(setId: string, batch: SaveAnswersBody, now = Date.now()): void {
  const sittings = read();
  const sitting = sittings.find((s) => s.setId === setId && s.batches[0]?.classKey === batch.classKey);
  if (!sitting) sittings.push({ setId, at: now, batches: [batch] });
  else {
    if (!sitting.batches.some((b) => b.seq === batch.seq)) sitting.batches.push(batch);
    sitting.at = now;
  }
  write(current(sittings, now));
}

// The guest's classes still kept on this device, oldest first.
export const keptClasses = (now = Date.now()): KeptSitting[] => current(read(), now);

const forget = (sitting: KeptSitting) => write(read().filter((s) => !sameSitting(s, sitting)));

const QUIZ_MODES: readonly string[] = ["quiz", "retryMissed"];

// A guest's progress in a set, from its sittings kept on this device, as the server will save them once there's an
// account: the same rules (core's applyAnswers), the class left halfway, the quizzes counted. So the quiz after a
// review, and the round after that, follow on from it, as they would signed in. A batch isn't timed: each counts as
// given when its sitting last changed. null: nothing kept for the set.
export function guestProgress(set: { _id: string; questions: readonly QuestionItem[] }, sittings: readonly KeptSitting[], now = Date.now()): ProgressView | null {
  const mine = current(sittings, now).filter((s) => s.setId === set._id);
  if (!mine.length) return null;
  const view: ProgressView = { setId: set._id, flashcards: {}, questions: {}, order: null, quiz: { started: 0, finished: 0 }, classInProgress: null, lastAt: null };
  for (const sitting of mine) {
    const at = new Date(sitting.at);
    for (const batch of [...sitting.batches].sort((a, b) => a.seq - b.seq)) {
      const change = applyAnswers(view, set, batch.answers, { at, timeZone: batch.timeZone });
      Object.assign(view.flashcards, change.flashcards);
      Object.assign(view.questions, change.questions);
      const quiz = QUIZ_MODES.includes(batch.mode);
      if (quiz && batch.seq === 1) view.quiz.started++;
      if (quiz && batch.finished) view.quiz.finished++;
      // Where a class stands: its newest batch says, until its last one (another sitting's stays).
      if (!batch.finished) view.classInProgress = { key: batch.classKey, mode: batch.mode, day: dayKey(at, batch.timeZone), seq: batch.seq, ...(batch.resume ?? {}) };
      else if (view.classInProgress?.key === batch.classKey) view.classInProgress = null;
    }
    view.lastAt = at.toISOString();
  }
  return view;
}

// Sends each kept sitting to the account, its batches in order, and forgets it once they're saved, or once the server
// turns one away for good (Refused: the set is gone or private now, or has changed so an answer no longer fits). A
// failure worth trying again (no connection, the server down) stops the run and keeps the rest. One run at a time: a
// second call while one runs gets the same one. Resolves with the sittings sent.
type Send = (setId: string, batch: SaveAnswersBody) => Promise<unknown>;
let running: Promise<KeptSitting[]> | null = null;
export function sendKept(send: Send, now = Date.now()): Promise<KeptSitting[]> {
  running ??= sendAll(send, now).finally(() => {
    running = null;
  });
  return running;
}
async function sendAll(send: Send, now: number): Promise<KeptSitting[]> {
  const sent: KeptSitting[] = [];
  for (const sitting of keptClasses(now)) {
    try {
      for (const batch of [...sitting.batches].sort((a, b) => a.seq - b.seq)) await send(sitting.setId, batch);
      sent.push(sitting);
    } catch (error) {
      if (!(error instanceof Refused)) break;
    }
    forget(sitting);
  }
  return sent;
}
