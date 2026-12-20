import { rateLimit, MemoryStore, ipKeyGenerator } from "express-rate-limit";
import { isIP } from "node:net";
import { LRUCache } from "lru-cache";
import { answered, redis } from "../services/redis.js";
import env from "../config/env.js";

// The visitor's address, which the limits below count by (P0-10).
// - Behind Cloudflare (ENABLE_PROXY), it's the CF-Connecting-IP header. Cloudflare sets it on every request and
//   replaces any value the visitor sent. X-Forwarded-For can't be used: its first entries are whatever the visitor
//   wrote, so it could look like a new visitor on every request.
// - Otherwise, the address that connected (Express's req.ip).
// The header only counts if the request came through Cloudflare. Requests that reach the server directly could set it
// to anything, so the server should only accept connections from Cloudflare.
export const getClientIp = (req) => {
  if (env.ENABLE_PROXY) {
    const visitor = req.headers["cf-connecting-ip"];
    if (typeof visitor === "string" && isIP(visitor)) return visitor;
  }
  return req.ip ?? req.socket.remoteAddress;
};

// What the limits and strikes count a visitor by: their address, except that an IPv6 address counts as its /56 block.
// One home or phone connection gets a whole block of IPv6 addresses (often a /56 or a /64), so counting each address
// on its own would let a visitor dodge every limit by switching to the next one. IPv4 addresses stay as they are.
export const visitorKey = (req) => ipKeyGenerator(getClientIp(req));

// How long a "strike" (one time over a limit) is remembered. Redis takes seconds and the memory store milliseconds:
// passing the milliseconds to Redis once kept strikes for about 500 days.
const STRIKE_TTL_SECONDS = 12 * 60 * 60; // 12 hours
const GLOBAL_ABUSE_THRESHOLD = 1000; // How many times an IP can get rate-limited before a long-term block.
const AUTH_ABUSE_THRESHOLD = 10;

// Redis failing while it's connected (it's going away, or it's out of memory) is logged at most once a minute.
let lastWarning = 0;
const warn = (error) => {
  if (Date.now() - lastWarning < 60_000) return;
  lastWarning = Date.now();
  console.error("Rate limits: Redis failed, counting in memory instead:", error?.message ?? error);
};

// A limit's counts: in Redis while it's up, so they outlast a restart of this server, and in this server's memory
// while it isn't. No call ever fails, or waits more than a second (`answered`), because Redis is away:
// express-rate-limit catches errors only when it counts a request, and one when it takes a count back after the reply
// (`skipSuccessfulRequests`) would crash the server. Redis being away used to fail every API request until the server
// restarted.
const INCREMENT = `local hits = redis.call("INCR", KEYS[1])
local ttl = redis.call("PTTL", KEYS[1])
if ttl < 0 then
  redis.call("PEXPIRE", KEYS[1], ARGV[1])
  ttl = tonumber(ARGV[1])
end
return { hits, ttl }`;
// Takes one back, but never below 0, and never from a count whose window has ended (it would make one with no end).
const DECREMENT = `if tonumber(redis.call("GET", KEYS[1]) or "0") > 0 then redis.call("DECR", KEYS[1]) end
return 0`;

class LimitStore {
  localKeys = false;
  #memory = new MemoryStore();
  #windowMs = 60_000;

  constructor(prefix) {
    this.prefix = prefix; // each limit's own counts, apart from the others'
  }

  init(options) {
    this.#windowMs = options.windowMs;
    this.#memory.init(options);
  }

  async increment(key) {
    if (redis.isReady) {
      try {
        const counted = redis.eval(INCREMENT, { keys: [this.prefix + key], arguments: [String(this.#windowMs)] });
        const [hits, ttl] = await answered(counted);
        return { totalHits: Number(hits), resetTime: new Date(Date.now() + Number(ttl)) };
      } catch (error) {
        warn(error);
      }
    }
    return this.#memory.increment(key);
  }

  async decrement(key) {
    if (redis.isReady) {
      try {
        await answered(redis.eval(DECREMENT, { keys: [this.prefix + key] }));
        return;
      } catch (error) {
        warn(error);
      }
    }
    return this.#memory.decrement(key);
  }

  async resetKey(key) {
    await this.#memory.resetKey(key);
    if (redis.isReady) await answered(redis.del(this.prefix + key)).catch(warn);
  }
}

// --- Strikes, kept apart for sign-ins and for the API as a whole. Like the counts, in Redis while it's up and in
// memory (the least recently struck dropped first, past 100,000) while it isn't. Never failing.
const abuseTracker = new LRUCache({
  max: 100000,
  ttl: STRIKE_TTL_SECONDS * 1000,
});

async function getStrikes(key) {
  if (redis.isReady) {
    try {
      return Number(await answered(redis.get(key))) || 0;
    } catch (error) {
      warn(error);
    }
  }
  return abuseTracker.get(key) ?? 0;
}

// One more strike, remembered for 12 hours from now. Returns the count.
async function addStrike(key) {
  if (redis.isReady) {
    try {
      const [strikes] = await answered(redis.multi().incr(key).expire(key, STRIKE_TTL_SECONDS).exec());
      return Number(strikes);
    } catch (error) {
      warn(error);
    }
  }
  const strikes = (abuseTracker.get(key) ?? 0) + 1;
  abuseTracker.set(key, strikes);
  return strikes;
}

const BLOCKED_MESSAGE = "Access has been temporarily restricted due to excessive requests. Please try again later.";

// A limit that blocks whoever reaches `blockAt` strikes for the strikes' 12 hours: -1, so every request is refused.
const unlessBlocked = (strikeKeyOf, blockAt, limitOf) => async (req) =>
  (await getStrikes(strikeKeyOf(req))) >= blockAt ? -1 : limitOf(req);

// Refuses a request over its limit (429), with a strike against whoever sent it: one for every refused request
// (`eachRefusal`), or one for each window they went over in. Never a strike while the block is on: every refused try
// used to add one and restart the 12 hours, so a blocked network stayed blocked for as long as anyone on it tried.
// express-rate-limit doesn't wait for this handler, so it never throws.
const refuse = ({ strikeKeyOf, blockAt, eachRefusal }) => async (req, res, next, options) => {
  try {
    const { limit, used } = req.rateLimit;
    let blocked = limit < 0;
    if (!blocked && (eachRefusal || used === limit + 1)) blocked = (await addStrike(strikeKeyOf(req))) >= blockAt;
    res.status(options.statusCode).json({ error: blocked ? BLOCKED_MESSAGE : options.message.error });
  } catch (error) {
    next(error);
  }
};

// --- Signing in and signing up: 10 every 15 minutes per address, each counted on its own. A refusal is a strike once
// per window, and 10 strikes block the address. Strikes used to come with every refused try, and successful sign-ins
// counted too, so a class signing in at once from a school's one address locked the school out for 12 hours.
const authStrikeKey = (req) => `strikes:auth:${visitorKey(req)}`;
const authLimit = ({ prefix, skipSuccessfulRequests }) =>
  rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: unlessBlocked(authStrikeKey, AUTH_ABUSE_THRESHOLD, () => 10),
    skipSuccessfulRequests,
    keyGenerator: visitorKey,
    handler: refuse({ strikeKeyOf: authStrikeKey, blockAt: AUTH_ABUSE_THRESHOLD, eachRefusal: false }),
    message: {
      error: "Too many requests from this IP, please try again after 15 minutes",
    },
    standardHeaders: true, // Return rate limit info in the `RateLimit-*` headers
    legacyHeaders: false, // Disable the `X-RateLimit-*` headers
    store: new LimitStore(prefix),
  });

// Signing in, with a password or Google: only the tries that fail count, so it limits guessing passwords, not people.
export const signInLimiter = authLimit({ prefix: "rl:auth:", skipSuccessfulRequests: true });
// Signing up: every try counts, as each one that works makes an account.
export const signUpLimiter = authLimit({ prefix: "rl:signup:", skipSuccessfulRequests: false });

// --- The API as a whole: a minute's requests per signed-in account (500) or per address (250). Every refused request
// is a strike, and 1,000 block the account or address.
const apiKeyOf = (req) => (req.token ? req.token.id : visitorKey(req));
const apiStrikeKey = (req) => `strikes:api:${apiKeyOf(req)}`;
export const globalApiLimiter = rateLimit({
  windowMs: 1 * 60 * 1000, // 1-minute window
  skip: (req) => env.WHITELIST_IP.includes(getClientIp(req)),
  limit: unlessBlocked(apiStrikeKey, GLOBAL_ABUSE_THRESHOLD, (req) => (req.token ? 500 : 250)),
  keyGenerator: apiKeyOf,
  handler: refuse({ strikeKeyOf: apiStrikeKey, blockAt: GLOBAL_ABUSE_THRESHOLD, eachRefusal: true }),
  message: {
    error: "You are making requests too quickly. Please slow down.",
  },
  standardHeaders: true, // Return rate limit info in the `RateLimit-*` headers
  legacyHeaders: false, // Disable the `X-RateLimit-*` headers
  store: new LimitStore("rl:api:"),
});

// --- Counts in this server's memory, for `windowMs` from each key's first request, for at most `maxKeys` keys (the
// least recent dropped first). The requests after the first don't restart the window (`noUpdateTTL`): they did, so a
// window only ended after a whole window of silence, and a key with steady traffic was refused for good once over.
export function fixedWindowStore(windowMs, maxKeys) {
  const counts = new LRUCache({ max: maxKeys, ttl: windowMs });
  return {
    localKeys: true,
    async increment(key) {
      // `get` first: it drops an entry whose window is over, so the `set` starts a new one.
      const totalHits = (counts.get(key) ?? 0) + 1;
      counts.set(key, totalHits, { noUpdateTTL: true });
      return { totalHits, resetTime: new Date(Date.now() + counts.getRemainingTTL(key)) };
    },
    async decrement(key) {
      const hits = counts.get(key);
      if (hits) counts.set(key, hits - 1, { noUpdateTTL: true });
    },
    async resetKey(key) {
      counts.delete(key);
    },
  };
}

// Every request, first: 1,000 a minute per address (50,000 addresses at most). The minute used to restart with every
// request, so an address with steady traffic (a school, an office, a phone network's shared address) was refused for
// good once it reached 1,000.
export const ddosLimiter = rateLimit({
  windowMs: 1 * 60 * 1000, // 1 minute
  limit: 1000,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: visitorKey,
  message: { error: "Too many requests. Please wait." },
  store: fixedWindowStore(60 * 1000, 50000),
});
