import { createClient } from "redis";
import env from "../config/env.js";

// The server's one Redis connection, for the cache and the rate limits. Both work without it (the cache goes to
// MongoDB, the limits count in this server's memory), so nothing waits for Redis:
// - A command sent while it's away fails at once (`disableOfflineQueue`), instead of waiting in a queue until it's back
//   and holding up the request that sent it.
// - It reconnects for as long as the server runs, waiting a little longer after each failed try, up to 10 seconds. It
//   used to give up after 5 tries (about 10 seconds), so a longer Redis restart left the server without Redis until
//   the server itself restarted.
// - A connection that has nothing to say for 15 seconds is closed and opened again (`socketTimeout`), so one that
//   stopped answering, even in the middle of connecting, is replaced. A PING every 5 seconds keeps a quiet but healthy
//   one from looking like that.
// - It speaks RESP2, as node-redis 5 did by default. Version 6 defaults to RESP3, which needs Redis 6 or newer and
//   turns on Redis Enterprise's maintenance notices; RESP2 works with any Redis and gives the same answers to the
//   commands used here.
const client = createClient({
  url: env.REDIS_URI,
  RESP: 2,
  disableOfflineQueue: true,
  pingInterval: 5000,
  socket: {
    connectTimeout: 5000,
    socketTimeout: 15_000,
    reconnectStrategy: (retries) => Math.min(250 * 2 ** retries, 10_000),
  },
});

// Logged once when Redis goes away and once when it's back, not on every try in between.
let away = false;
client.on("error", (error) => {
  if (away) return;
  away = true;
  // A refused connection to "localhost" (tried as IPv6 and IPv4) has only a code, no message.
  const reason = error.message || error.code || String(error);
  console.error("Redis is unavailable (the cache is off, rate limits count in memory) until it's back:", reason);
});
client.on("ready", () => {
  if (away) console.log("Redis is back");
  away = false;
});

// A command's answer, or an error after `ms` without one. A connection can look open after Redis has gone (seen with
// its container stopped behind Docker's port proxy; a network that drops packets would do the same), and then nothing
// sent on it is ever answered: every API request hung, waiting on the rate limits. So a command that gets no answer
// in time also drops that connection and opens a new one; meanwhile the client isn't ready, so the callers use their
// fallbacks (the cache MongoDB, the rate limits memory) without waiting.
async function answered(command, ms = 1000) {
  let timer;
  const late = new Promise((_, reject) => {
    timer = setTimeout(() => {
      reject(new Error(`Redis timeout: no answer in ${ms}ms`));
      reconnect();
    }, ms);
  });
  try {
    return await Promise.race([command, late]);
  } finally {
    clearTimeout(timer);
  }
}

let reconnecting = false;
function reconnect() {
  if (reconnecting || !client.isReady) return;
  reconnecting = true;
  away = true;
  console.error("Redis stopped answering: reconnecting (the cache is off, rate limits count in memory) until it's back");
  client.destroy(); // the commands still waiting fail now, and their callers fall back
  client
    .connect()
    .catch(() => {})
    .finally(() => {
      reconnecting = false;
    });
}

// Connects at start-up, waiting at most `waitMs` for Redis: without it by then, the server starts anyway and the
// client keeps trying in the background.
async function redisConnect(waitMs = 3000) {
  if (client.isOpen) return;
  const startTime = Date.now();
  const connected = client.connect().then(
    () => console.log(`Redis connection ready in ${Date.now() - startTime}ms`),
    (error) => console.error("Redis connection failed:", error.message),
  );
  await Promise.race([connected, new Promise((resolve) => setTimeout(resolve, waitMs).unref())]);
}

const redis = client;

export { redis, redisConnect, answered };
