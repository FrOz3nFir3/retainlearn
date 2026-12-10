// Whether someone is signed in, and the check that finds out as the app opens. The browser keeps a note that a session
// may be active (utils/session.ts); until the server confirms it, the session is "checking", and a screen that differs
// for a signed-in player shows its skeleton, rather than flashing what someone signed out sees (or, in a class,
// starting as a guest whose answers aren't saved).
import { useEffect } from "react";
import type { SessionAnswer } from "@retainlearn/core";
import { apiSlice, usePostAuthDetailsMutation } from "#api/apiSlice.ts";
import { initialUser } from "#app/authSlice.ts";
import { isSessionPotentiallyActive, onOtherTabSession, setSessionStatus } from "#utils/session.ts";
import { useAppDispatch, useAppSelector } from "./hooks.ts";
import type { AppDispatch } from "./hooks.ts";

export type Session = "checking" | "in" | "out";

// One check for the whole app: useSession reads how it's going.
const CHECK = { fixedCacheKey: "session" };
// There's a check to wait for only if the note said so as the app opened, and only until that check has answered. Kept
// here rather than read from the check's own state, which signing out resets (with the rest of the API's cache): that
// mustn't make a signed-out tab "checking" again, nor must a note written later by signing in in another tab.
let checkPending = isSessionPotentiallyActive();

// Someone signs in on this tab, here or in another tab: the API's cache goes first, as some of what a visitor was
// shown differs for an account (a path's "you", your progress). A session ending empties it too (configureStore.ts).
export function startSession(dispatch: AppDispatch, answer: SessionAnswer): void {
  dispatch(apiSlice.util.resetApiState());
  dispatch(initialUser(answer));
}

// Asks the server who's signed in, once, when the app opens (in the root layout), if the browser's note says someone
// may be. A 401 is handled by the session refresh in apiSlice.ts; a 404 means the account is gone, so the note goes
// too; no answer at all (offline) leaves the note for the next visit.
// Then follows the other tabs: they share the session's cookies, so another tab signing out or in (its note changing)
// ends this tab's session too, and, when that tab signed in, this one asks again who's signed in. Otherwise this tab
// would go on showing the account while its calls failed, or, once someone else signed in, under the old name.
export function useSessionCheck(): void {
  const dispatch = useAppDispatch();
  const [check] = usePostAuthDetailsMutation(CHECK);
  useEffect(() => {
    if (!checkPending) return;
    check(undefined)
      .then((result) => {
        if (result.data) {
          dispatch(initialUser(result.data));
        } else if (result.error && "status" in result.error && result.error.status === 404) {
          dispatch(initialUser({ user: null, csrfToken: null }));
          setSessionStatus(false);
        }
      })
      .finally(() => {
        checkPending = false;
      });
  }, [check, dispatch]);

  useEffect(
    () =>
      onOtherTabSession(() => {
        dispatch(initialUser({ user: null, csrfToken: null }));
        if (!isSessionPotentiallyActive()) return;
        void check(undefined).then((result) => {
          if (result.data) startSession(dispatch, result.data);
        });
      }),
    [check, dispatch],
  );
}

export function useSession(): Session {
  const signedIn = useAppSelector((state) => Boolean(state.auth.user));
  const [, check] = usePostAuthDetailsMutation(CHECK);
  if (signedIn) return "in";
  // Checking until the check has answered and, when it found someone, until they're set (useSessionCheck, a moment
  // later): the render in between would otherwise be a visitor's, and start a visitor's requests (the home page's).
  const answering = check.isUninitialized || check.isLoading || (check.isSuccess && Boolean(check.data?.user));
  return checkPending && answering ? "checking" : "out";
}
