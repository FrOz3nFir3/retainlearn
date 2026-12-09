/**
 * Redis Cache Service
 *
 * Provides a comprehensive caching layer with CRUD operations, tag-based management,
 * and robust error handling. Implements graceful degradation when Redis is unavailable.
 */

import { answered, redis } from "./redis.js";
import { CACHE_CONFIG } from "../config/cache.config.js";
import crypto from "crypto";
import zlib from "zlib";
import { promisify } from "util";

// Promisify zlib functions for async/await
const gzip = promisify(zlib.gzip);
const gunzip = promisify(zlib.gunzip);

/**
 * Cache error categories for monitoring and debugging
 */
const CACHE_ERRORS = {
  READ_TIMEOUT: "cache_read_timeout",
  WRITE_TIMEOUT: "cache_write_timeout",
  WRITE_FAILED: "cache_write_failed",
  READ_FAILED: "cache_read_failed",
  INVALIDATION_FAILED: "cache_invalidation_failed",
  SERIALIZATION_ERROR: "cache_serialization_error",
  TAG_OPERATION_FAILED: "cache_tag_operation_failed",
};

/**
 * Cache Service Class
 *
 * Handles all Redis caching operations with proper error handling,
 * fallback mechanisms, and tag-based cache management.
 */
class CacheService {
  constructor() {
    // Cache statistics tracking
    this.stats = {
      hits: 0,
      misses: 0,
      sets: 0,
      deletes: 0,
      errors: 0,
      compressionSaved: 0, // Bytes saved through compression
      lastReset: new Date(),
    };

    // Set up periodic statistics logging (without keeping a script that loads this file running)
    if (CACHE_CONFIG.STATS.ENABLED) {
      setInterval(() => {
        this.logStatistics();
      }, CACHE_CONFIG.STATS.LOG_INTERVAL).unref();
    }
  }

  // Whether the cache is in use: caching is on, and Redis is connected right now. Read from the client on every call,
  // so the cache stops the moment Redis goes away and starts again when it's back. It was a flag set by one ping as
  // this file loaded, which is before Redis connects: the cache was off after every start, until a visit to
  // /api/health pinged again.
  get isRedisAvailable() {
    return CACHE_CONFIG.ENABLED && redis.isReady;
  }

  /**
   * Get detailed connection status for monitoring
   * @returns {Object} Connection status details
   */
  getConnectionStatus() {
    return {
      isAvailable: this.isRedisAvailable,
      enabled: CACHE_CONFIG.ENABLED,
    };
  }

  /**
   * Get cache statistics
   * @returns {Object} Cache statistics
   */
  getStatistics() {
    const uptime = Date.now() - this.stats.lastReset.getTime();
    const totalOperations = this.stats.hits + this.stats.misses;
    const hitRate =
      totalOperations > 0
        ? ((this.stats.hits / totalOperations) * 100).toFixed(2)
        : 0;

    return {
      ...this.stats,
      compressionSaved: `${(
        this.stats.compressionSaved /
        (1024 * 1024)
      ).toFixed(2)} MB`,
      uptime: Math.floor(uptime / 1000), // seconds
      hitRate: `${hitRate}%`,
      totalOperations,
    };
  }
  /**
   * Log cache statistics to console
   */
  logStatistics() {
    if (!CACHE_CONFIG.STATS.ENABLED) {
      return;
    }

    const stats = this.getStatistics();
    console.log("[CACHE STATS]", {
      hitRate: stats.hitRate,
      hits: stats.hits,
      misses: stats.misses,
      sets: stats.sets,
      deletes: stats.deletes,
      errors: stats.errors,
      compressionSaved: stats.compressionSaved,
      uptime: `${stats.uptime}s`,
    });
  }

  /**
   * Compress data if it exceeds minimum size threshold
   * @param {string} data - Data to compress
   * @returns {Promise<{data: Buffer|string, compressed: boolean}>}
   */
  async compressData(data) {
    if (!CACHE_CONFIG.COMPRESSION.ENABLED) {
      return { data, compressed: false };
    }

    const dataSize = Buffer.byteLength(data, "utf8");

    // Only compress if data exceeds minimum size
    if (dataSize < CACHE_CONFIG.COMPRESSION.MIN_SIZE) {
      return { data, compressed: false };
    }

    try {
      const compressed = await gzip(data);
      const compressedSize = compressed.length;

      // Track compression savings
      const saved = dataSize - compressedSize;
      this.stats.compressionSaved += saved;

      return {
        data: compressed.toString("base64"),
        compressed: true,
        originalSize: dataSize,
        compressedSize,
      };
    } catch (error) {
      this.logError(CACHE_ERRORS.SERIALIZATION_ERROR, "compressData", error, {
        dataSize,
      });
      return { data, compressed: false };
    }
  }

  /**
   * Decompress data if it was compressed
   * @param {string} data - Data to decompress
   * @param {boolean} isCompressed - Whether data is compressed
   * @returns {Promise<string>}
   */
  async decompressData(data, isCompressed) {
    if (!isCompressed) {
      return data;
    }

    try {
      const buffer = Buffer.from(data, "base64");
      const decompressed = await gunzip(buffer);
      return decompressed.toString("utf8");
    } catch (error) {
      this.logError(CACHE_ERRORS.SERIALIZATION_ERROR, "decompressData", error);
      throw error; // Re-throw to trigger cache miss
    }
  }

  /**
   * Log cache operation errors with categorization
   * @param {string} errorType - Error category from CACHE_ERRORS
   * @param {string} operation - Operation being performed
   * @param {Error} error - Error object
   * @param {Object} context - Additional context (key, tags, etc.)
   */
  logError(errorType, operation, error, context = {}) {
    const errorMessage = {
      type: errorType,
      operation,
      message: error.message,
      timestamp: new Date().toISOString(),
      ...context,
    };

    console.log(`[CACHE ERROR] ${errorType}:`, JSON.stringify(errorMessage));
  }

  /**
   * Get value from cache
   * @param {string} key - Cache key
   * @param {string[]} tags - Optional tags for tracking
   * @returns {Promise<any|null>} Cached value or null if not found/error
   */
  async get(key, tags = []) {
    if (!this.isRedisAvailable) {
      return null;
    }

    try {
      const value = await answered(redis.get(key), CACHE_CONFIG.TIMEOUTS.READ);

      if (value === null) {
        this.stats.misses++;
        if (CACHE_CONFIG.DEBUG.ENABLED && CACHE_CONFIG.DEBUG.LOG_CACHE_MISSES) {
          console.log(`[CACHE MISS] ${key}`);
        }
        return null;
      }

      // Parse JSON value
      try {
        let parsedValue = JSON.parse(value);

        // Check if data is compressed
        if (parsedValue.__compressed) {
          const decompressed = await this.decompressData(
            parsedValue.data,
            true
          );
          parsedValue = JSON.parse(decompressed);
        }

        // Track cache hit
        this.stats.hits++;
        if (CACHE_CONFIG.DEBUG.ENABLED && CACHE_CONFIG.DEBUG.LOG_CACHE_HITS) {
          console.log(`[CACHE HIT] ${key}`);
        }

        return parsedValue;
      } catch (parseError) {
        this.logError(CACHE_ERRORS.SERIALIZATION_ERROR, "get", parseError, {
          key,
        });
        this.stats.errors++;
        return null;
      }
    } catch (error) {
      const errorType = error.message.includes("timeout")
        ? CACHE_ERRORS.READ_TIMEOUT
        : CACHE_ERRORS.READ_FAILED;
      this.logError(errorType, "get", error, { key });
      this.stats.errors++;
      return null; // Graceful degradation - fallback to database
    }
  }

  /**
   * Set value in cache with TTL
   * @param {string} key - Cache key
   * @param {any} value - Value to cache
   * @param {number} ttl - Time to live in seconds
   * @param {string[]} tags - Tags for invalidation
   * @returns {Promise<boolean>} Success status
   */
  async set(key, value, ttl, tags = []) {
    if (!this.isRedisAvailable) {
      return false;
    }

    try {
      // Serialize value
      let serializedValue;
      try {
        serializedValue = JSON.stringify(value);
      } catch (serializeError) {
        this.logError(CACHE_ERRORS.SERIALIZATION_ERROR, "set", serializeError, {
          key,
        });
        this.stats.errors++;
        return false;
      }

      // Compress if enabled and data is large enough
      const compressionResult = await this.compressData(serializedValue);

      // Wrap compressed data with metadata
      let finalValue;
      if (compressionResult.compressed) {
        finalValue = JSON.stringify({
          __compressed: true,
          data: compressionResult.data,
        });
      } else {
        finalValue = serializedValue;
      }

      // Set cache with TTL, giving up if Redis doesn't answer in time
      await answered(redis.setEx(key, ttl, finalValue), CACHE_CONFIG.TIMEOUTS.WRITE);

      // Add tags if provided
      if (tags.length > 0) {
        await this.addTagsToKey(key, tags);
      }

      // Track cache set
      this.stats.sets++;

      if (CACHE_CONFIG.DEBUG.ENABLED) {
        const sizeKB = (Buffer.byteLength(finalValue, "utf8") / 1024).toFixed(
          2
        );
        console.log(
          `[CACHE SET] ${key} (${sizeKB}KB, TTL: ${ttl}s${
            tags.length > 0 ? `, tags: ${tags.length}` : ""
          })`
        );
      }

      return true;
    } catch (error) {
      const errorType = error.message.includes("timeout")
        ? CACHE_ERRORS.WRITE_TIMEOUT
        : CACHE_ERRORS.WRITE_FAILED;
      this.logError(errorType, "set", error, { key, ttl, tags });
      this.stats.errors++;
      return false; // Graceful degradation - continue without caching
    }
  }

  /**
   * Generate cache key with proper naming convention
   * @param {string} type - Cache type (user, card, etc.)
   * @param {string} identifier - Unique identifier
   * @param {Object} params - Additional parameters for key generation
   * @returns {string} Generated cache key
   */
  generateCacheKey(type, identifier, params = {}) {
    const prefix = CACHE_CONFIG.PREFIXES.CACHE;
    let key = `${prefix}:${type}:${identifier}`;

    // Add parameters hash if provided
    if (Object.keys(params).length > 0) {
      const paramsHash = this.hashParams(params);
      key += `:${paramsHash}`;
    }

    return key;
  }

  /**
   * Hash parameters for consistent key generation
   * @param {Object} params - Parameters to hash
   * @returns {string} Hash string
   */
  hashParams(params) {
    // Sort keys for consistent hashing
    const sortedParams = Object.keys(params)
      .sort()
      .reduce((result, key) => {
        result[key] = params[key];
        return result;
      }, {});

    // 64 bits of SHA-256: too many for anyone to find other parameters that land on the same key on purpose (8 hex
    // characters, 32 bits, could be searched in minutes).
    const paramString = JSON.stringify(sortedParams);
    return crypto
      .createHash("sha256")
      .update(paramString)
      .digest("hex")
      .substring(0, 16);
  }

  /**
   * Get TTL for cache type
   * @param {string} type - Cache type
   * @returns {number} TTL in seconds
   */
  getTTLForType(type) {
    const upperType = type.toUpperCase();
    return CACHE_CONFIG.TTL[upperType] || CACHE_CONFIG.TTL.DEFAULT;
  }

  /**
   * Add tags to a cache key
   * @param {string} key - Cache key
   * @param {string[]} tags - Tags to associate with the key
   * @returns {Promise<boolean>} Success status
   */
  async addTagsToKey(key, tags) {
    if (!this.isRedisAvailable || tags.length === 0) {
      return false;
    }

    try {
      const pipeline = redis.multi();

      // Add key to each tag set
      tags.forEach((tag) => {
        const tagKey = `${CACHE_CONFIG.PREFIXES.TAG}:${tag}`;
        pipeline.sAdd(tagKey, key);
        // Set TTL for tag set to prevent orphaned tags
        pipeline.expire(
          tagKey,
          Math.max(...Object.values(CACHE_CONFIG.TTL)) + 3600
        ); // Max TTL + 1 hour buffer
      });

      await answered(pipeline.exec(), CACHE_CONFIG.TIMEOUTS.WRITE);

      return true;
    } catch (error) {
      this.logError(CACHE_ERRORS.TAG_OPERATION_FAILED, "addTagsToKey", error, {
        key,
        tags,
      });
      return false;
    }
  }

  /**
   * Get all cache keys associated with a tag
   * @param {string} tag - Tag to search for
   * @returns {Promise<string[]>} Array of cache keys
   */
  async getKeysByTag(tag) {
    if (!this.isRedisAvailable) {
      return [];
    }

    try {
      const tagKey = `${CACHE_CONFIG.PREFIXES.TAG}:${tag}`;

      const keys = await answered(redis.sMembers(tagKey), CACHE_CONFIG.TIMEOUTS.READ);

      return keys || [];
    } catch (error) {
      this.logError(CACHE_ERRORS.TAG_OPERATION_FAILED, "getKeysByTag", error, {
        tag,
      });
      return [];
    }
  }

  /**
   * Invalidate cache by tags (atomic operation)
   * @param {string[]} tags - Tags to invalidate
   * @returns {Promise<number>} Number of keys invalidated
   */
  async invalidateByTags(tags) {
    if (!this.isRedisAvailable || tags.length === 0) {
      return 0;
    }

    try {
      // Get all keys for the specified tags
      const allKeys = new Set();

      for (const tag of tags) {
        const keys = await this.getKeysByTag(tag);
        keys.forEach((key) => allKeys.add(key));
      }

      if (allKeys.size === 0) {
        return 0;
      }

      // Use atomic transaction to delete all keys and clean up tag sets
      const keysArray = Array.from(allKeys);
      const pipeline = redis.multi();

      // Delete all cache keys
      keysArray.forEach((key) => {
        pipeline.del(key);
      });

      // Remove keys from tag sets
      tags.forEach((tag) => {
        const tagKey = `${CACHE_CONFIG.PREFIXES.TAG}:${tag}`;
        keysArray.forEach((key) => {
          pipeline.sRem(tagKey, key);
        });
      });

      await answered(pipeline.exec(), CACHE_CONFIG.TIMEOUTS.DELETE);

      // Return the number of keys we found and attempted to delete
      // These keys were in the tag sets, so they should have been deleted
      const deletedCount = keysArray.length;

      // Update stats
      if (deletedCount > 0) {
        this.stats.deletes += deletedCount;
      }

      if (CACHE_CONFIG.DEBUG?.ENABLED) {
        console.log(
          `[CACHE INVALIDATION] ${deletedCount} keys invalidated for tags: [${tags.join(
            ", "
          )}]`
        );
        if (keysArray.length > 0) {
          console.log(
            `[CACHE INVALIDATION] Sample keys:`,
            keysArray.slice(0, 3)
          );
        }
      }

      return deletedCount;
    } catch (error) {
      this.logError(
        CACHE_ERRORS.INVALIDATION_FAILED,
        "invalidateByTags",
        error,
        { tags }
      );
      return 0; // Graceful degradation - continue processing
    }
  }
}

// Create singleton instance
const cacheService = new CacheService();

export { CacheService, cacheService };
