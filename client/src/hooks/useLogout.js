import { apiSlice, usePostLogoutUserMutation } from "../api/apiSlice";
import { useDispatch } from "react-redux";
import { useNavigate } from "react-router-dom";
import { initialUser } from "../app/authSlice.ts";
import { googleLogout } from "@react-oauth/google";
import { setSessionStatus } from "../utils/session";
import { forgetView } from "#features/campus/view.ts";
import { forgetUnsaved } from "#features/editor/kept.ts";

// Signing out, from wherever you are: the server ends the session, this browser forgets the account, and you land on
// the home page, as a visitor sees it.
const useLogout = () => {
  const [logoutUser] = usePostLogoutUserMutation();
  const dispatch = useDispatch();
  const navigate = useNavigate();

  const handleLogout = async () => {
    try {
      await logoutUser().unwrap();
      googleLogout();
    } catch {
      // Signed out on this device even when the server couldn't be told (offline, an error).
    } finally {
      dispatch(apiSlice.util.resetApiState());
      dispatch(initialUser({ user: null, csrfToken: null }));
      setSessionStatus();
      // This browser's copies of how your campus showed (view.ts), and your editors' unsaved changes (draft.ts),
      // aren't for whoever signs in next.
      forgetView();
      forgetUnsaved();
      // Drawn in one go with the reset above, so the page you leave never shows signed out (or loads again) first.
      // Already home, the address stays one entry, as a link to the page you're on does.
      navigate("/", { replace: window.location.pathname === "/", flushSync: true });
    }
  };

  return handleLogout;
};

export default useLogout;
