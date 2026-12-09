import { silentRedis } from "./silent-redis.js"; // first: the server's Redis goes through a proxy that can go silent
// The server's Redis connection (services/redis.js): a connection that stops answering never holds up a request, and
// it's replaced once Redis is back.
import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { startApi } from "./helpers.js";
import { redis } from "../src/services/redis.js";

let t;
before(async () => {
  t = await startApi();
});
after(async () => {
  await t?.stop();
  silentRedis.close();
});

const timed = async (path) => {
  const started = Date.now();
  const res = await t.api(path);
  return { status: res.status, ms: Date.now() - started };
};

test("a Redis connection that stops answering doesn't hold up requests, and is replaced when Redis is back", async () => {
  assert.equal(redis.isReady, true);
  assert.equal((await t.api("/api/subjects?page=1")).status, 200);

  // Every API request used to wait for Redis's answer to the rate limits, forever.
  silentRedis.goSilent();
  const first = await timed("/api/subjects?page=1");
  assert.equal(first.status, 200);
  assert.ok(first.ms < 3000, `the first request waits a second at most for Redis (${first.ms} ms)`);
  const next = await timed("/api/subjects?page=1");
  assert.equal(next.status, 200);
  assert.ok(next.ms < 500, `the next doesn't wait (${next.ms} ms): the limits count in memory meanwhile`);
  assert.equal(redis.isReady, false, "the silent connection was dropped");

  silentRedis.comeBack();
  for (let i = 0; i < 50 && !redis.isReady; i++) await new Promise((resolve) => setTimeout(resolve, 100));
  assert.equal(redis.isReady, true, "connected again");
  assert.equal((await t.api("/api/subjects?page=1")).status, 200);
});
