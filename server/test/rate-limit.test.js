// The rate limits (P0-10): they count each visitor by an address the visitor can't make up, a "strike" (one time over a
// limit) is remembered for 12 hours, sign-ins count only the tries that fail, and Redis failing never fails a request.
// The tests share one address and run in order: the last one takes Redis away.
import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { startApi } from "./helpers.js";
import { redis } from "../src/services/redis.js";
import { fixedWindowStore, getClientIp, visitorKey } from "../src/middleware/rateLimiter.middleware.js";
import env from "../src/config/env.js";

let t;
before(async () => {
  t = await startApi();
});
after(async () => {
  await t?.stop();
});

const json = { "Content-Type": "application/json" };
const failedSignIn = () => t.api("/api/user/login", { method: "POST", headers: json, body: "{}" });
const signUpTry = () => t.api("/api/user/register", { method: "POST", headers: json, body: "{}" });
const authStrikes = async () => {
  const [key] = await redis.keys("strikes:auth:*");
  return key ? Number(await redis.get(key)) : 0;
};

test("browsing while logged out doesn't use up the sign-in limit", async () => {
  // More pages than sign-ins allowed (10 per 15 minutes). The two limits used to share one count per visitor.
  for (let i = 0; i < 15; i++) {
    assert.equal((await t.api("/api/subjects?page=1")).status, 200);
  }
  await t.signIn("ada_author");
});

test("sign-ins that work don't count: a class can sign in from one address", async () => {
  // More than the 10 tries allowed every 15 minutes. They all counted, so the 11th person was refused.
  for (let i = 0; i < 12; i++) await t.signIn(i % 2 ? "ada_author" : "lee_learner");
});

test("sign-ups count every try, apart from sign-ins", async () => {
  for (let i = 0; i < 10; i++) assert.equal((await signUpTry()).status, 400);
  assert.equal((await signUpTry()).status, 429);
  await t.signIn("ada_author"); // signing in has its own count
});

test("failed sign-ins are limited, with one strike for the window, remembered 12 hours, not 500 days", async () => {
  const session = await t.signIn("lee_learner");
  let last;
  for (let i = 0; i < 11; i++) last = await failedSignIn();
  assert.equal(last.status, 429);
  const struck = await authStrikes();
  for (let i = 0; i < 3; i++) assert.equal((await failedSignIn()).status, 429);
  assert.equal(await authStrikes(), struck, "one strike for the window, however many tries it refuses");

  const keys = await redis.keys("*");
  assert.ok(keys.some((key) => key.startsWith("strikes:")), `a strike was recorded (keys: ${keys.join(", ")})`);
  for (const key of keys) {
    const seconds = await redis.ttl(key);
    assert.ok(seconds > 0 && seconds <= 12 * 60 * 60, `${key} lasts ${seconds} s`);
  }

  // Logging out isn't under the sign-in limit: a refused logout would leave the session's cookies in the browser.
  assert.equal((await t.api("/api/user/logout", { method: "POST", headers: session })).status, 200);
});

test("a window ends its length after its first request, however steady the traffic (the 1,000 a minute)", async () => {
  const store = fixedWindowStore(200, 10);
  const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  assert.equal((await store.increment("a")).totalHits, 1);
  await wait(120);
  assert.equal((await store.increment("a")).totalHits, 2, "the same window");
  // 240 ms after the first request: a new window, though the last request was only 120 ms ago. Each request used to
  // restart the window, so it only ended after a whole window of silence.
  await wait(120);
  assert.equal((await store.increment("a")).totalHits, 1);
});

test("Redis failing mid-request doesn't fail it: the limits count in memory instead", async (c) => {
  const down = async () => {
    throw new Error("Redis went away");
  };
  c.mock.method(redis, "eval", down);
  c.mock.method(redis, "get", down);
  assert.equal((await t.api("/api/subjects?page=1")).status, 200);
  // A sign-in that works takes its count back after the reply. That failing used to be an unhandled rejection, which
  // stops the server.
  await t.signIn("ada_author");
  assert.equal((await t.api("/api/subjects?page=1")).status, 200, "the server is still answering");
});

test("with Redis gone, every request is still answered, and sign-ins are still limited (in memory)", async () => {
  // It answered 500 to every API request, until the server restarted.
  redis.destroy();
  assert.equal(redis.isReady, false);
  assert.equal((await t.api("/api/subjects?page=1")).status, 200);
  for (let i = 0; i < 10; i++) assert.equal((await failedSignIn()).status, 400);
  assert.equal((await failedSignIn()).status, 429);
});

// The visitor's address. Unit checks: the setting behind Cloudflare (ENABLE_PROXY) is switched on just for them.
const request = (headers) => ({ headers, ip: "10.0.0.2", socket: { remoteAddress: "10.0.0.2" } });
function behindCloudflare(check) {
  const before = env.ENABLE_PROXY;
  env.ENABLE_PROXY = true;
  try {
    check();
  } finally {
    env.ENABLE_PROXY = before;
  }
}

test("behind Cloudflare, the visitor is the address Cloudflare reports", () =>
  behindCloudflare(() => {
    const req = request({ "cf-connecting-ip": "203.0.113.7", "x-forwarded-for": "198.51.100.1, 203.0.113.7" });
    assert.equal(getClientIp(req), "203.0.113.7");
  }));

test("an X-Forwarded-For the visitor wrote doesn't make them a new visitor", () =>
  behindCloudflare(() => {
    assert.equal(getClientIp(request({ "x-forwarded-for": "198.51.100.99" })), "10.0.0.2");
    assert.equal(getClientIp(request({ "cf-connecting-ip": "not an address" })), "10.0.0.2");
  }));

test("without a proxy in front, the visitor is the address that connected", () => {
  assert.equal(env.ENABLE_PROXY, false);
  assert.equal(getClientIp(request({ "cf-connecting-ip": "203.0.113.7" })), "10.0.0.2");
});

test("an IPv6 visitor counts as their /56 block, so switching addresses inside it doesn't reset a limit", () =>
  behindCloudflare(() => {
    const from = (address) => visitorKey(request({ "cf-connecting-ip": address }));
    // Two addresses in the same /56: one visitor.
    assert.equal(from("2001:db8:abcd:1200::1"), from("2001:db8:abcd:12ff:ffff::9"));
    // The next /56: another visitor.
    assert.notEqual(from("2001:db8:abcd:1200::1"), from("2001:db8:abcd:1300::1"));
    // IPv4 addresses stay as they are.
    assert.equal(from("203.0.113.7"), "203.0.113.7");
  }));
