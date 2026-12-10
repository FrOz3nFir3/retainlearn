import { createApi, fetchBaseQuery } from "@reduxjs/toolkit/query/react";
import type { BaseQueryApi, BaseQueryFn, FetchArgs, FetchBaseQueryError, FetchBaseQueryMeta, QueryReturnValue } from "@reduxjs/toolkit/query/react";
import type { SessionAnswer, SignInBody, SignUpBody } from "@retainlearn/core";
import { initialUser, setCsrfToken } from "#app/authSlice.ts";
import type { AuthState } from "#app/authSlice.ts";
import { isSessionPotentiallyActive, setSessionStatus } from "#utils/session.ts";
import { problemOf } from "./problem.ts";
import { shareInFlight } from "./shareInFlight.ts";

// What this file reads of the store: who's signed in, and the CSRF token (authSlice.ts).
const authOf = (api: Pick<BaseQueryApi, "getState">): AuthState => (api.getState() as { auth: AuthState }).auth;

const baseQuery = fetchBaseQuery({
  baseUrl: import.meta.env.DEV ? "http://localhost:3000/api" : `${import.meta.env.VITE_API_URL ?? ""}/api`,
  credentials: "include",
  prepareHeaders: (headers, api) => {
    const { csrfToken } = authOf(api);
    if (csrfToken) {
      headers.set("X-CSRF-Token", csrfToken);
    }
    return headers;
  },
});
type Result = QueryReturnValue<unknown, FetchBaseQueryError, FetchBaseQueryMeta>;

// Session and CSRF refreshes are shared (P0-15). When a session expires, every query that fails at that moment waits
// for one refresh, instead of each starting its own. Each refresh also replaces the CSRF cookie, so separate ones could
// leave a retry holding a token that no longer matched. A shared refresh has its own abort signal, so one query being
// cancelled doesn't cancel it for the others.
const shared = shareInFlight();
const postShared = (url: string, api: BaseQueryApi, extraOptions: object): Promise<Result> =>
  shared(url, () => baseQuery({ url, method: "POST" }, { ...api, signal: new AbortController().signal }, extraOptions));

// A request that never got an answer (offline, a timeout) says nothing about the session, so it logs no one out.
const gotNoAnswer = (result: Result): boolean => result.error?.status === "FETCH_ERROR" || result.error?.status === "TIMEOUT_ERROR";
// The fresh CSRF token a refresh answers with, if any.
const tokenOf = (result: Result): string | null => {
  const token = (result.data as { csrfToken?: unknown } | undefined)?.csrfToken;
  return typeof token === "string" && token ? token : null;
};

// The session has ended: this tab signs out (configureStore.ts clears what it kept of the account), and so do the
// others, which follow the note (session.ts).
const logOutHere = (api: BaseQueryApi) => {
  api.dispatch(initialUser({ user: null, csrfToken: null }));
  setSessionStatus();
};

const baseQueryWithReauth: BaseQueryFn<string | FetchArgs, unknown, FetchBaseQueryError, object, FetchBaseQueryMeta> = async (args, api, extraOptions) => {
  let result = await baseQuery(args, api, extraOptions);

  // The session's access token has expired (the server's "User not Logged In."): one shared refresh, then the call
  // again. There's a session to refresh if the note says so, or if this tab shows an account: the note may have gone
  // with another tab's sign-out, and this tab must then sign out too, not go on showing the account.
  if (result.error?.status === 401 && problemOf(result.error, "") === "User not Logged In.") {
    if (!isSessionPotentiallyActive() && !authOf(api).user) return result;
    const refreshResult = await postShared("/user/refresh", api, extraOptions);

    if (refreshResult.meta?.response?.ok) {
      // Update CSRF token if provided in refresh response
      const token = tokenOf(refreshResult);
      if (token) api.dispatch(setCsrfToken(token));
      result = await baseQuery(args, api, extraOptions);
    } else if (!gotNoAnswer(refreshResult)) {
      // The session has ended
      logOutHere(api);
    }
  }

  // Handle CSRF token issues (with retry limit): a refused token gets a fresh one from the light /csrf-refresh endpoint,
  // then the call again, once.
  if (result.error?.status === 403 && problemOf(result.error, "").includes("CSRF token")) {
    const authResult = await postShared("/user/csrf-refresh", api, extraOptions);
    const token = tokenOf(authResult);

    if (authResult.meta?.response?.ok && token) {
      api.dispatch(setCsrfToken(token));
      result = await baseQuery(args, api, extraOptions);
    } else if (!gotNoAnswer(authResult)) {
      // Force logout if refresh fails
      logOutHere(api);
    }
  }

  return result;
};

// The one API slice. Each feature adds its own endpoints and tags (injectEndpoints, in its own *Api.ts); these are
// the account's: signing in or up, the session check, signing out.
export const apiSlice = createApi({
  reducerPath: "api",
  baseQuery: baseQueryWithReauth,
  tagTypes: [],
  endpoints: (builder) => ({
    postRegisterUser: builder.mutation<SessionAnswer, SignUpBody>({
      query: (user) => ({
        url: "/user/register",
        method: "POST",
        body: user,
      }),
    }),

    postLoginUser: builder.mutation<SessionAnswer, SignInBody>({
      query: (user) => ({
        url: "/user/login",
        method: "POST",
        body: user,
      }),
    }),

    postAuthDetails: builder.mutation<SessionAnswer, void>({
      query: () => ({
        url: `/user/authed`,
        method: "POST",
      }),
    }),

    postLogoutUser: builder.mutation<unknown, void>({
      query: () => ({
        url: "/user/logout",
        method: "POST",
      }),
    }),

    postGoogleLogin: builder.mutation<SessionAnswer, { credential: string }>({
      query: (user) => ({
        url: "/user/google-login",
        method: "POST",
        body: user,
      }),
    }),
  }),
});

export const {
  usePostRegisterUserMutation,
  usePostLoginUserMutation,
  usePostAuthDetailsMutation,
  usePostLogoutUserMutation,
  usePostGoogleLoginMutation,
} = apiSlice;
