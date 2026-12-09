import { getConnectionStatus } from "../services/mongo.js";
import { redis } from "../services/redis.js";
import { cacheService } from "../services/cache.js";
import { CACHE_CONFIG } from "../config/cache.config.js";
import { migrationStatus } from "../migrations/runner.js";
import env from "../config/env.js";

// The server's health, for the checks after a deploy and for monitors: 503 while MongoDB is down (nothing works
// without it), 200 otherwise. Redis being down isn't an outage: the cache is off and the rate limits count in memory
// until it's back, so it's reported but doesn't change the status.
export function httpGetHealthStatus(req, res) {
    const mongoStatus = getConnectionStatus();

    res.status(mongoStatus.isConnected ? 200 : 503).json({
        status: mongoStatus.isConnected ? "ok" : "unavailable",
        mongodb: {
            status: mongoStatus.status,
            isConnected: mongoStatus.isConnected,
        },
        redis: {
            status: redis.isReady ? "connected" : "disconnected",
            cachingEnabled: CACHE_CONFIG.ENABLED,
        },
        // Whether this server's database migrations ran, and the latest one (details are in the server's log).
        migrations: migrationStatus(),
        uptime: process.uptime(),
        timestamp: new Date().toLocaleString(),
        environment: env.NODE_ENV,
    });
}

// The cache's counts since the server started (outside production only: health.router.js).
export function httpGetCacheStats(req, res) {
    const connectionStatus = cacheService.getConnectionStatus();

    res.json({
        cachingEnabled: connectionStatus.enabled,
        available: connectionStatus.isAvailable,
        statistics: cacheService.getStatistics(),
    });
}
