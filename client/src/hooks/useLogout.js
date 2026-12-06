import { apiSlice, usePostLogoutUserMutation } from "../api/apiSlice";
import { useDispatch } from "react-redux";
import { initialUser } from "../features/authentication/state/authSlice";
import { googleLogout } from "@react-oauth/google";
import { setSessionStatus } from "../utils/session";
import { forgetView } from "#features/campus/view.ts";
import { forgetUnsaved } from "#features/editor/kept.ts";

const useLogout = () => {
  const [logoutUser] = usePostLogoutUserMutation();
  const dispatch = useDispatch();

  const handleLogout = async (callback) => {
    try {
      await logoutUser().unwrap();
      googleLogout();
    } catch (err) {
      // console.error("Logout failed:", err);
    } finally {
      dispatch(apiSlice.util.resetApiState());
      dispatch(initialUser({ user: null, csrfToken: null }));
      setSessionStatus();
      // This browser's copies of how your campus showed (view.ts), and your editors' unsaved changes (draft.ts),
      // aren't for whoever signs in next.
      forgetView();
      forgetUnsaved();
      if (callback && typeof callback === "function") {
        callback(false);
      }
    }
  };

  return handleLogout;
};

export default useLogout;
