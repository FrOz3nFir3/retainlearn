/**
 * Redis Cache Configuration
 * 
 * This configuration defines TTL values, cache key prefixes, and other
 * cache-related settings based on environment variables and defaults.
 */

import env from "./env.js";

export const CACHE_CONFIG = {
    // Cache behavior settings
    ENABLED: env.REDIS_CACHE_ENABLED !== false, // Enabled by default

    // How long a cached response lives, in seconds: a minute (PLAN 14.11, rule 3). Writes clear what they change
    // before replying, and the short life covers anything that changes them some other way (a script, a moderator).
    // They were 2 and 6 hours.
    TTL: {
        USER: 60,
        CARD: 60,
        DEFAULT: 60,
    },

    // Cache key prefixes for namespacing - hardcoded
    PREFIXES: {
        CACHE: "app",
        TAG: "tag",
    },

    // Operation timeouts in milliseconds - hardcoded
    TIMEOUTS: {
        READ: 4000, // 4 seconds
        WRITE: 3000, // 3 seconds
        DELETE: 5000, // 5 seconds
    },

    // Cache key compression settings - hardcoded (enabled by default)
    COMPRESSION: {
        ENABLED: true,
        MIN_SIZE: 1024, // 1KB
    },

    // Cache statistics and monitoring - always enabled
    STATS: {
        ENABLED: true,
        LOG_INTERVAL: 900000, // 15 minutes
    },

    // Debug logging - controlled by single env var
    DEBUG: {
        ENABLED: env.REDIS_CACHE_DEBUG_ENABLED === true, // Disabled by default
        // When debug is enabled, log everything
        LOG_CACHE_HITS: env.REDIS_CACHE_DEBUG_ENABLED === true,
        LOG_CACHE_MISSES: env.REDIS_CACHE_DEBUG_ENABLED === true,
        LOG_INVALIDATIONS: env.REDIS_CACHE_DEBUG_ENABLED === true,
        LOG_TAG_OPERATIONS: env.REDIS_CACHE_DEBUG_ENABLED === true,
    },
};

// Cache data types for TTL assignment
export const CACHE_TYPES = {
    USER: "user",
    CARD: "card",
};
