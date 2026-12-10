// Environment configuration - load first
import env from "./config/env.js";

// Core imports - load upfront for better response times
import express from "express";
import path from "node:path";
import compression from "compression";
import cookieParser from "cookie-parser";
import apiRouter from "./routes/api.router.js";
import helmet from "helmet";
import cors from "cors";
import { ddosLimiter, globalApiLimiter } from "./middleware/rateLimiter.middleware.js";
import { attachTokenIfAuthenticated } from "./middleware/auth.middleware.js";
import { redirectToHttps } from "./middleware/https.middleware.js";
import { jsonErrors } from "./middleware/routeHelpers.ts";

const app = express();
const __dirname = import.meta.dirname;
const cookieSecret = env.COOKIE_SECRET;
// Basic app configuration
const runningInProduction = env.NODE_ENV === "production";

// helmet js for fixing common vulnerabilities
app.use(
  helmet({
    contentSecurityPolicy: {
      directives: {
        ...helmet.contentSecurityPolicy.getDefaultDirectives(),
        "script-src": ["'self'", "https://accounts.google.com"],
        "frame-src": [
          "'self'",
          "https://accounts.google.com",
          "https://www.googleapis.com",
        ],
        "connect-src": [
          "'self'",
          "https://accounts.google.com",
          "https://www.googleapis.com",
        ],
      },
    },
    crossOriginOpenerPolicy: { policy: "same-origin-allow-popups" },
  })
);

// HTTPS redirect first
if (env.ENABLE_PROXY) {
  app.set("trust proxy", 1);
  if (runningInProduction) app.use(redirectToHttps);
}

// to save bandwidth if content not modified
app.use((req, res, next) => {
  // personal server need this caching to save transfer cost
  const url = req.url;
  const method = req.method;

  if (method !== "GET") return next();

  const isAuthenticatedRequest = url.toLowerCase().startsWith('/api/user');
  if (isAuthenticatedRequest) {
    res.set('Cache-Control', "private, no-cache, must-revalidate");
  } else {
    res.set("Cache-Control", "no-cache, must-revalidate");
  }

  next();
});

// Responses over 1 KB compressed, the API's included. One compressor for the app, at the default level: it was made
// again for every request, at the slowest level (9), which costs CPU for a few bytes.
app.use(compression({ threshold: 1024 }));

// Essential middleware
// Request bodies up to 1 MB (P0-12). The biggest study set's flashcards and questions together come to about 200 KB.
app.use(express.json({ limit: "1mb" }));
// Locally the API also serves a build of the site (server/public, where the client's build goes) for the build checks.
// In production the site is Cloudflare Pages', so the API answers only its own routes.
if (!runningInProduction) app.use(express.static(path.join(__dirname, "..", "public")));

// Cookie parser for API routes
app.use("/api", cookieParser(cookieSecret));

// CORS configuration
const allowedOrigins = [
  "https://retainlearn.com",     
  "https://www.retainlearn.com",
  "https://retainlearn.learnapp.workers.dev",
  "https://www.retainlearn.learnapp.workers.dev",
];

const corsOptions = {
  origin: function (origin, callback) {
    if (allowedOrigins.indexOf(origin) !== -1 || !origin) {
      return callback(null, true);
    }

    // Allow localhost dynamically (only if NOT in production)
    if (!runningInProduction && origin?.startsWith("http://localhost")) {
      return callback(null, true);
    }

    // Block everyone else (403, from the error handler at the end)
    return callback(Object.assign(new Error("Not allowed by CORS"), { status: 403 }));
  },
  credentials: true, // Needed for cookies/authorization headers
  optionsSuccessStatus: 200,
};
app.use("/api", cors(corsOptions));

app.use(ddosLimiter);
app.use(attachTokenIfAuthenticated);
app.use((req, res, next) => {
  const url = req.url;
  // we have individual authLimited for this routes
  if (
    url === "/api/user/login" ||
    url === "/api/user/register" ||
    url === "/api/user/google-login"
  ) {
    next();
    return;
  }

  globalApiLimiter(req, res, next);
});
app.use("/api", apiRouter);

// Nothing else matched: locally, the site's page for any address (the build's own routing takes it from there); in
// production, not found.
app.use((req, res) => {
  if (!runningInProduction) res.sendFile(path.join(__dirname, "..", "public", "index.html"));
  else res.status(404).json({ error: "API endpoint not found" });
});

// The last stop for an error, so every answer is JSON like the rest of the API (Express's own is an HTML page, with
// the stack trace outside production). A request refused before any route keeps its status: a body that isn't JSON
// (400) or is over 1 MB (413), an origin that CORS doesn't allow (403). Anything else is a 500, its details in the log.
const REFUSED = {
  400: "The request couldn't be read.",
  403: "Not allowed.",
  413: "The request is too large.",
};
app.use((error, req, res, next) => {
  const status = Number(error?.status ?? error?.statusCode);
  if (status >= 400 && status < 500 && !res.headersSent) {
    return res.status(status).json({ error: REFUSED[status] ?? "The request couldn't be handled." });
  }
  jsonErrors(error, req, res, next);
});

export default app;
