import { createSlice } from "@reduxjs/toolkit";
import type { PayloadAction } from "@reduxjs/toolkit";
import type { SessionAnswer, SessionUser } from "@retainlearn/core";

// Who's signed in on this browser (null: nobody), and the CSRF token sent with every change asked of the API. The
// session check fills it as the app opens (session.ts); signing in and out, a session refresh (apiSlice.ts) and the
// profile keep it current.
export type AuthState = { user: SessionUser | null; csrfToken: string | null };
const initialState: AuthState = { user: null, csrfToken: null };

const authSlice = createSlice({
  name: "auth",
  initialState,
  reducers: {
    // The API's answer to a session check, a sign-in or a sign-up. No answer (a failed request) means nobody. A token
    // comes with the answer when there is one; null (signing out, an account that's gone) clears it.
    initialUser(state, action: PayloadAction<SessionAnswer | null | undefined>) {
      state.user = action.payload?.user ?? null;
      if (action.payload?.csrfToken !== undefined) state.csrfToken = action.payload.csrfToken;
    },
    setCsrfToken(state, action: PayloadAction<string | null>) {
      state.csrfToken = action.payload;
    },
    // A change to your profile, once the API has taken it.
    updateUserProfile(state, action: PayloadAction<Partial<SessionUser>>) {
      if (state.user) state.user = { ...state.user, ...action.payload };
    },
  },
});

export const { initialUser, setCsrfToken, updateUserProfile } = authSlice.actions;
export const selectCurrentUser = (state: { auth: AuthState }): SessionUser | null => state.auth.user;
export default authSlice;
