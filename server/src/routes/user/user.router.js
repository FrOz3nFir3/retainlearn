import {
  httpPostAuthDetails,
  httpCreateNewUser,
  httpLoginUser,
  httpLoginGoogleUser,
  httpLogoutUser,
  httpUpdateUser,
  httpRefreshToken,
  httpGetCSRFToken,
} from "./user.controller.js";
import {
  requireAuthentication,
  requireAuthenticationWithCSRF,
} from "../../middleware/auth.middleware.js";
import { signInLimiter, signUpLimiter } from "../../middleware/rateLimiter.middleware.js";

import { Router } from "express";
const userRouter = Router();

// Apply the API limiter to the authenticated user details endpoint
// /authed provides CSRF token, so only requires authentication (not CSRF)
userRouter.post("/authed", requireAuthentication, httpPostAuthDetails);

// Their own, stricter limits (app.js keeps the API's general one off these three): sign-ups count every try, sign-ins
// only the ones that fail.
userRouter.post("/register", signUpLimiter, httpCreateNewUser);
userRouter.post("/login", signInLimiter, httpLoginUser);
userRouter.post("/google-login", signInLimiter, httpLoginGoogleUser);

// Under the API's general limit only. It was under the sign-in limit, and a refused logout leaves the session's
// cookies, which the page can't clear itself (HTTP-only): on a shared computer, the next person would be signed in.
userRouter.post("/logout", requireAuthenticationWithCSRF, httpLogoutUser);
userRouter.post("/refresh", httpRefreshToken);

// Dedicated CSRF token endpoint for lightweight token refresh
userRouter.post("/csrf-refresh", requireAuthentication, httpGetCSRFToken);

// A profile change (it clears the cached public profiles itself, before replying).
userRouter.patch("/", requireAuthenticationWithCSRF, httpUpdateUser);

// Your progress in study sets is under /api/study-sets and /api/report-card now: the old progress endpoints went with
// the old study screens.

export default userRouter;
