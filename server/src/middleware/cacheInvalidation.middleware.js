/**
 * Cache invalidation after a successful write that goes through this middleware: today, a profile change (PATCH
 * /api/user), which clears the cached profiles. Writes to study sets clear their own tags in their model
 * (studySetEdits.model.ts).
 */

import { cacheService } from '../services/cache.js';
import { CACHE_CONFIG } from '../config/cache.config.js';

/**
 * Cache invalidation middleware for mutation operations
 * Processes POST/PATCH/PUT/DELETE requests and invalidates related cache entries
 * 
 * @param {Object} options - Middleware configuration options
 * @param {Function} options.tagExtractor - Custom function to extract tags from request/response
 * @param {boolean} options.skipInvalidation - Skip invalidation for this request
 * @param {string[]} options.staticTags - Static tags to always invalidate
 * @returns {Function} Express middleware function
 */
export function invalidationMiddleware(options = {}) {
    return async (req, res, next) => {
        // Only process non-GET requests (mutations)
        if (req.method === 'GET') {
            return next();
        }

        // Skip invalidation if disabled or explicitly skipped
        if (!CACHE_CONFIG.ENABLED || options.skipInvalidation) {
            return next();
        }

        try {
            // Store original response methods for interception
            const originalSend = res.send;
            const originalJson = res.json;
            let responseData = null;
            let responseSent = false;

            // Override res.json to capture response data
            res.json = function (data) {
                if (!responseSent) {
                    responseData = data;
                    responseSent = true;

                    // Perform cache invalidation after successful response
                    setImmediate(() => {
                        performCacheInvalidation(req, res, data, options);
                    });
                }

                return originalJson.call(this, data);
            };

            // Override res.send to capture non-JSON responses
            res.send = function (data) {
                if (!responseSent) {
                    responseData = data;
                    responseSent = true;

                    // Only invalidate for successful responses
                    if (res.statusCode >= 200 && res.statusCode < 300) {
                        setImmediate(() => {
                            performCacheInvalidation(req, res, data, options);
                        });
                    }
                }

                return originalSend.call(this, data);
            };

            // Continue to next middleware
            next();

        } catch (error) {
            // Log invalidation middleware error but don't interrupt request flow
            console.log('Cache invalidation middleware error for %s %s:', req.method, req.originalUrl, error.message);
            next();
        }
    };
}

/**
 * Perform cache invalidation based on request and response data
 * 
 * @param {Object} req - Express request object
 * @param {Object} res - Express response object
 * @param {any} responseData - Response data
 * @param {Object} options - Middleware options
 */
async function performCacheInvalidation(req, res, responseData, options) {
    try {
        // Only invalidate for successful responses (2xx status codes)
        if (res.statusCode < 200 || res.statusCode >= 300) {
            if (CACHE_CONFIG.DEBUG?.ENABLED) {
                console.log('[INVALIDATION] Skipped - non-2xx status: %s for %s %s', res.statusCode, req.method, req.originalUrl);
            }
            return;
        }

        // Extract tags to invalidate
        const tagsToInvalidate = await extractInvalidationTags(req, responseData, options);

        if (CACHE_CONFIG.DEBUG?.ENABLED) {
            console.log('[INVALIDATION] %s %s - Tags to invalidate:', req.method, req.originalUrl, tagsToInvalidate);
        }

        if (tagsToInvalidate.length === 0) {
            if (CACHE_CONFIG.DEBUG?.ENABLED) {
                console.log('[INVALIDATION] No tags to invalidate for %s %s', req.method, req.originalUrl);
            }
            return;
        }

        // Perform cache invalidation
        const invalidatedCount = await cacheService.invalidateByTags(tagsToInvalidate);

        // log invalidations (not just when DEBUG is enabled)
        if (CACHE_CONFIG.DEBUG.ENABLED) {
            console.log('[CACHE INVALIDATION] %s %s: %s keys invalidated for tags [%s]', req.method, req.originalUrl, invalidatedCount, tagsToInvalidate.join(', '));
        }


    } catch (error) {
        console.log('Error performing cache invalidation for %s:', req.originalUrl, error.message);
    }
}

/**
 * Extract cache tags to invalidate based on request and response
 * 
 * @param {Object} req - Express request object
 * @param {any} responseData - Response data
 * @param {Object} options - Middleware options
 * @returns {Promise<string[]>} Array of cache tags to invalidate
 */
async function extractInvalidationTags(req, responseData, options) {
    const tags = new Set();

    // Add static tags if provided
    if (options.staticTags && Array.isArray(options.staticTags)) {
        options.staticTags.forEach(tag => tags.add(tag));
    }

    // Use custom tag extractor if provided
    if (typeof options.tagExtractor === 'function') {
        try {
            const customTags = options.tagExtractor(req, responseData);
            if (Array.isArray(customTags)) {
                customTags.forEach(tag => tags.add(tag));
            }
        } catch (error) {
            console.log('Error in custom invalidation tag extractor:', error.message);
        }
    }

    // Extract standard invalidation tags based on endpoint patterns
    extractStandardInvalidationTags(req).forEach(tag => tags.add(tag));

    return Array.from(tags);
}

// A profile change clears that person's own entries. Their id is the token's, which this server signed and can't be
// spoofed, never one the request names.
function extractStandardInvalidationTags(req) {
    const fullPath = req.originalUrl || `${req.baseUrl || ''}${req.path}`;
    const userId = req.token?.id;
    return fullPath.includes('/user') && req.method === 'PATCH' && userId ? [`User:${userId}`] : [];
}

/**
 * Create invalidation middleware with specific configuration for different route types
 */
export const createInvalidationMiddleware = {
    /**
     * Invalidation middleware for user mutation routes
     */
    users: (options = {}) => invalidationMiddleware({
        staticTags: ['User'],
        ...options
    }),
};