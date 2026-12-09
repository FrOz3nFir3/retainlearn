import express from "express";
import { httpGetHealthStatus, httpGetCacheStats } from "../controllers/health.controller.js";
import env from "../config/env.js";

const router = express.Router();

router.get("/", httpGetHealthStatus);
// The cache's counts are for development: in production they'd tell anyone how busy the server is.
if (env.NODE_ENV !== "production") router.get("/cache-stats", httpGetCacheStats);

export default router;
