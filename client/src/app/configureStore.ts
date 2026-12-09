import { configureStore, createListenerMiddleware } from "@reduxjs/toolkit";
import { setupListeners } from "@reduxjs/toolkit/query";
import { apiSlice } from "#api/apiSlice.ts";
import { forgetView } from "#features/campus/view.ts";
import authSlice from "./authSlice.ts";
import type { AuthState } from "./authSlice.ts";

const reducer = {
  [apiSlice.reducerPath]: apiSlice.reducer,
  auth: authSlice.reducer,
};

// A session ending, however it ends (signing out here, the server ending it, another tab signing out: session.ts):
// what this tab kept of the account goes with it, so whoever uses the tab next sees nothing of it. The API's cache goes
// (the campus, the report card, your progress), and this browser's copy of how your campus showed. Signing in empties
// the cache too (session.ts, startSession).
const sessionEnds = createListenerMiddleware<{ auth: AuthState }>();
sessionEnds.startListening({
  predicate: (_action, state, before) => before.auth.user !== null && state.auth.user === null,
  effect: (_action, { dispatch }) => {
    dispatch(apiSlice.util.resetApiState());
    forgetView();
  },
});

const store = configureStore({
  reducer,
  middleware: (getDefaultMiddleware) => getDefaultMiddleware().prepend(sessionEnds.middleware).concat(apiSlice.middleware),
});

// Lets a query ask to be fetched again when the tab comes back into view or the connection returns (the campus does,
// since the day may have turned). Queries that don't ask aren't affected.
setupListeners(store.dispatch);

export default store;
