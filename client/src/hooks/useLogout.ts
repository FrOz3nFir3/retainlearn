import { useNavigate } from "react-router-dom";
import { googleLogout } from "@react-oauth/google";
import { usePostLogoutUserMutation } from "#api/apiSlice.ts";
import { initialUser } from "#app/authSlice.ts";
import { useAppDispatch } from "#app/hooks.ts";
import { forgetUnsaved } from "#features/editor/kept.ts";
import { setSessionStatus } from "#utils/session.ts";

// Signing out, from wherever you are: the server ends the session, this browser forgets the account (the API's cache
// and the campus's copy go with the user: configureStore.ts; the other tabs follow: session.ts), and you land on the
// home page, as a visitor sees it.
export function useLogout(): () => Promise<void> {
  const [logoutUser] = usePostLogoutUserMutation();
  const dispatch = useAppDispatch();
  const navigate = useNavigate();

  return async () => {
    try {
      await logoutUser().unwrap();
      googleLogout();
    } catch {
      // Signed out on this device even when the server couldn't be told (offline, an error).
    } finally {
      dispatch(initialUser({ user: null, csrfToken: null }));
      setSessionStatus();
      // Your editors' unsaved changes (kept.ts) aren't for whoever signs in next. (A session that ends on its own keeps
      // them: they're per account, and you may well sign in again.)
      forgetUnsaved();
      // Drawn in one go with signing out above, so the page you leave never shows signed out (or loads again) first.
      // Already home, the address stays one entry, as a link to the page you're on does.
      void navigate("/", { replace: window.location.pathname === "/", flushSync: true });
    }
  };
}
