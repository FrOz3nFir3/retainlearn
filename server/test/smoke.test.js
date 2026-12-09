// The first API tests (P0-04): the harness itself, against real routes. The security fixes add their tests here.
import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { startApi } from "./helpers.js";
import { ids } from "./fixtures.js";
import { mongoDisconnect } from "../src/services/mongo.js";

let t;
before(async () => {
  t = await startApi();
});
after(async () => {
  await t?.stop();
});

test("the health check answers", async () => {
  const res = await t.api("/api/health");
  assert.equal(res.status, 200);
  assert.equal((await res.json()).status, "ok");
  // The address check is gone: it showed anyone the addresses the server sees for them.
  assert.doesNotMatch(await (await t.api("/api/health/ip")).text(), /rateLimitIp|socketAddress/);
});

test("the subjects list the made-up sets' subjects", async () => {
  const res = await t.api("/api/subjects?page=1");
  assert.equal(res.status, 200);
  const listed = JSON.stringify((await res.json()).subjects);
  assert.match(listed, /Programming/);
  assert.match(listed, /Biology/);
});

test("a study set's page opens", async () => {
  const res = await t.api(`/api/study-sets/${ids.js}`);
  assert.equal(res.status, 200);
  assert.match(JSON.stringify(await res.json()), /Fundamentals/);
});

test("your report card needs a login", async () => {
  const res = await t.api("/api/report-card?tz=UTC");
  assert.equal(res.status, 401);
});

// Last: it takes the database away.
test("the health check says 503 while MongoDB is down, so a monitor sees the outage", async () => {
  await mongoDisconnect();
  const res = await t.api("/api/health");
  assert.equal(res.status, 503);
  assert.equal((await res.json()).status, "unavailable");
});
