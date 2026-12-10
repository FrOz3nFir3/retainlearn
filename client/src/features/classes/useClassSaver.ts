// A class's saver (classSaver.ts), connected to the API and to the page being hidden. One per sitting: a new class (or
// a new round) gets a new classKey, and a class left halfway and carried on (resume) keeps its key and numbers its
// batches on from the last one saved. Batches go through RTK Query's saveAnswers, so a session that has expired is
// refreshed first and the CSRF header is sent, like any other call. When the page is hidden, what's waiting is sent at
// once with keepalive, which the browser finishes even if the page goes; leaving the class for another page sends all
// of it, then your progress in the set is read again. Someone not signed in can try a class: their batches are kept on
// the device instead (guestClasses.ts) and sent once they sign in or sign up (sendKeptClasses). So are a signed-in
// player's from the moment their session ends (signed out in another tab, say): in the same sitting, so signing in
// again sends the class on as it was.
import { useEffect, useMemo, useRef, useState } from "react";
import type { ClassMode, SaveAnswersBody, SavedAnswers } from "@retainlearn/core";
import { useAppDispatch, useSignedIn } from "#app/hooks.ts";
import type { AppDispatch } from "#app/hooks.ts";
import { browserTimeZone } from "#utils/format.ts";
import { classesApi } from "./classesApi.ts";
import { ClassSaver, Refused, newClassKey } from "./classSaver.ts";
import { keepGuestBatch, sendKept } from "./guestClasses.ts";

// What a class says over it when its answers aren't all saved: some failed after the saver's retries, or the session
// ended (they're kept on this device from then).
export const SAVE_FAILED = "Some answers didn't save: check your connection. The ones after save as usual once you're back online.";
export const SIGNED_OUT = "You've been signed out. Your answers are kept on this device until you sign in again.";

// The session ended (a 401 after the session refresh failed, apiSlice.ts): the batch isn't refused, it waits.
class SignedOut extends Error {}

// RTK Query's error for a call: a status number for an answer from the server, or a string (FETCH_ERROR…) when there
// was none. The server turning a batch away (4xx) is final, but for a session that ended; the rest is worth another try.
const statusOf = (error: unknown): unknown => (error as { status?: unknown } | null)?.status;

// A batch sent to the account.
async function sendBatch(dispatch: AppDispatch, setId: string, batch: SaveAnswersBody, keepalive = false): Promise<SavedAnswers> {
  try {
    return await dispatch(classesApi.endpoints.saveAnswers.initiate({ setId, batch, keepalive })).unwrap();
  } catch (error) {
    const status = statusOf(error);
    if (status === 401) throw new SignedOut("The session has ended");
    throw typeof status === "number" && status >= 400 && status < 500 ? new Refused(`The server turned the batch away (${status})`) : error;
  }
}

// What a guest's batch answers with: kept on the device, nothing earned yet.
const notSaved: SavedAnswers = { saved: false, flashcards: {}, questions: {}, earned: 0, xp: 0 };

export function useClassSaver(setId: string, mode: ClassMode, round: number | string, resume?: { key: string; seq: number } | null): ClassSaver {
  const dispatch = useAppDispatch();
  const signedIn = useSignedIn();
  // Whether you're signed in as each batch goes, not as the class started: one saver for the whole class, so its
  // batches stay one sitting, numbered in order, wherever they go.
  const account = useRef(signedIn);
  useEffect(() => {
    account.current = signedIn;
  }, [signedIn]);
  const resumeKey = resume?.key;
  const resumeSeq = resume?.seq;
  const saver = useMemo(
    () =>
      new ClassSaver(
        async (batch, keepalive) => {
          if (account.current) {
            try {
              return await sendBatch(dispatch, setId, batch, keepalive);
            } catch (error) {
              if (!(error instanceof SignedOut)) throw error;
            }
          }
          keepGuestBatch(setId, batch);
          return notSaved;
        },
        { classKey: resumeKey ?? newClassKey(mode, round), mode, timeZone: browserTimeZone() },
        { afterSeq: resumeSeq ?? 0 },
      ),
    [dispatch, setId, mode, round, resumeKey, resumeSeq],
  );

  useEffect(() => {
    const onHide = () => document.visibilityState === "hidden" && saver.flushNow();
    document.addEventListener("visibilitychange", onHide);
    return () => document.removeEventListener("visibilitychange", onHide);
  }, [saver]);

  // Leaving the class: what's waiting is saved, then your progress in the set is read again wherever it's shown next.
  // The saves' replies carry the items they changed, but not the class left halfway or the quizzes counted, and the
  // next class reads those: one carried on from a stale marker would number its batches as ones already saved, and the
  // server would drop them (PLAN 14.11: when unsure, invalidate and fetch again). Your paths too: a path's steps, its Up
  // next and the list's progress follow the set's.
  useEffect(
    () => () => {
      void saver.leave().finally(() => dispatch(classesApi.util.invalidateTags([{ type: "Progress", id: setId }, "Path", "Paths"])));
    },
    [saver, dispatch, setId],
  );

  return saver;
}

// What the class says over it about saving (SAVE_FAILED, SIGNED_OUT), or null while every answer is saved.
export function useSaveProblem(saver: ClassSaver): string | null {
  const [failed, setFailed] = useState(false);
  const signedIn = useSignedIn();
  const [startedIn] = useState(signedIn);
  useEffect(() => {
    saver.onFailed = () => setFailed(true);
  }, [saver]);
  if (startedIn && !signedIn) return SIGNED_OUT;
  return failed ? SAVE_FAILED : null;
}

// How long signing in waits for a guest's classes to be sent before going on regardless (what's left goes next time).
const KEEP_WAIT_MS = 8000;

// A guest's classes kept on this device, sent to the account just signed in to (the session's cookies and CSRF token
// already set), then your progress in each of their sets read again wherever it's shown next. Resolves with how many
// went once they're sent, or with 0 after KEEP_WAIT_MS (they go on being sent meanwhile).
export async function sendKeptClasses(dispatch: AppDispatch): Promise<number> {
  const sending = sendKept((setId, batch) => sendBatch(dispatch, setId, batch)).then((sent) => {
    if (sent.length) dispatch(classesApi.util.invalidateTags(sent.map((s) => ({ type: "Progress" as const, id: s.setId }))));
    return sent.length;
  });
  return Promise.race([sending.catch(() => 0), new Promise<number>((resolve) => setTimeout(() => resolve(0), KEEP_WAIT_MS))]);
}
