import "./cache-on.js"; // first: the cache is on for this file
// With the server's Redis cache on: a response only ever goes to someone allowed to see it (P0-08), a set's suggestions
// need a login (P0-09), and the cached lists of sets change as soon as a set does. Each check asks as one user, then
// again as another.
import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { startApi } from "./helpers.js";
import { ids } from "./fixtures.js";
import { cacheService } from "../src/services/cache.js";
import { redis } from "../src/services/redis.js";

let t;
let ada; // the study set's author and reviewer
let lee; // signed in, but not a reviewer
before(async () => {
  t = await startApi();
  // On as soon as the server has started. It used to start off, until a visit to /api/health pinged Redis again.
  assert.ok(cacheService.getConnectionStatus().isAvailable, "the cache is on once the server has started");
  ada = await t.signIn("ada_author");
  lee = await t.signIn("lee_learner");
});
after(async () => {
  await t?.stop();
});

const get = (path, headers) => t.api(path, headers ? { headers } : undefined);

// Asks until the answer comes from the cache (it's stored just after replying), and returns the first answer.
async function getAndCache(path, headers) {
  const first = await get(path, headers);
  for (let i = 0; i < 40; i++) {
    const again = await get(path, headers);
    if (again.headers.get("x-cache") === "HIT") return first;
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
  throw new Error(`${path} was never cached`);
}

test("a set's reviewers and the people search, asked for by a reviewer, aren't served to someone who isn't one", async () => {
  for (const path of [`/api/study-sets/${ids.js}/reviewers`, `/api/study-sets/${ids.js}/reviewers/search?search=lee`]) {
    assert.equal((await get(path, ada)).status, 200, path);
    assert.equal((await get(path, ada)).status, 200, path);
    const other = await get(path, lee);
    assert.equal(other.status, 403, path);
    assert.equal(other.headers.get("x-cache"), null, `${path} isn't cached`);
  }
});

test("a set's suggestions need a login; the set itself stays public", async () => {
  const path = `/api/study-sets/${ids.js}/suggestions`;
  assert.equal((await get(path, ada)).status, 200);
  assert.equal((await get(path)).status, 401);
  assert.equal((await get(`/api/study-sets/${ids.js}`)).status, 200);
});

test("a profile's list of sets, cached, changes as soon as a set is made or edited", async () => {
  const path = "/api/users/ada_author/cards?page=1";
  const before = await (await getAndCache(path)).json();
  const made = await t.api("/api/study-sets", { method: "POST", headers: ada, body: JSON.stringify({ topic: "Caching", subtopic: "Lists", category: "Programming" }) });
  assert.equal(made.status, 201);
  const afterMaking = await get(path);
  assert.notEqual(afterMaking.headers.get("x-cache"), "HIT");
  assert.equal((await afterMaking.json()).total, before.total + 1);

  const { _id } = await made.json();
  await getAndCache(path);
  const { version } = await (await get(`/api/study-sets/${_id}`)).json();
  const card = { question: "<p>Cached?</p>", answer: "<p>Not for long.</p>", recall: null };
  const saved = await t.api(`/api/study-sets/${_id}/changes`, { method: "POST", headers: ada, body: JSON.stringify({ version, changes: [{ kind: "addFlashcard", id: "0000000000000000000f0001", flashcard: card }] }) });
  assert.equal(saved.status, 200);
  const afterSaving = await (await get(path)).json();
  assert.equal(afterSaving.cards.find((set) => set._id === _id)?.reviewLength, 1);
});

test("someone's profile, cached once for every viewer, changes as soon as they change their name", async () => {
  // Cached by a visitor first: the copy everyone is served. It used to be tagged with the viewer, so it stayed stale.
  const path = "/api/users/ada_author";
  const before = await (await getAndCache(path)).json();
  const renamed = await t.api("/api/user", { method: "PATCH", headers: ada, body: JSON.stringify({ name: "Ada Cached" }) });
  assert.equal(renamed.status, 200);
  const after = await get(path);
  assert.notEqual(after.headers.get("x-cache"), "HIT");
  assert.equal((await after.json()).name, "Ada Cached");
  const back = await t.api("/api/user", { method: "PATCH", headers: ada, body: JSON.stringify({ name: before.name }) });
  assert.equal(back.status, 200);
});

test("a profile's subjects, cached, change as soon as a set is made in a new one", async () => {
  const path = "/api/users/ada_author";
  const before = await (await getAndCache(path)).json();
  assert.ok(!before.subjects.includes("Geology"));
  const made = await t.api("/api/study-sets", { method: "POST", headers: ada, body: JSON.stringify({ topic: "Rocks", subtopic: "Minerals", category: "Geology" }) });
  assert.equal(made.status, 201);
  const after = await get(path);
  assert.notEqual(after.headers.get("x-cache"), "HIT");
  assert.ok((await after.json()).subjects.includes("Geology"));
});

test("a cached response lives a minute at most (PLAN 14.11), not hours", async () => {
  await getAndCache("/api/users/lee_learner");
  const keys = await redis.keys("app:*");
  assert.ok(keys.length > 0, "something is cached");
  for (const key of keys) {
    const seconds = await redis.ttl(key);
    assert.ok(seconds > 0 && seconds <= 60, `${key} lasts ${seconds} s`);
  }
});

test("query parameters the server doesn't read don't make new cache entries", async () => {
  await getAndCache("/api/users/ada_author/cards?page=1&utm_source=a");
  const other = await get("/api/users/ada_author/cards?page=1&utm_source=b");
  assert.equal(other.headers.get("x-cache"), "HIT");
});

test("responses for signed-in users are marked private, so shared caches never keep them", async () => {
  const res = await get(`/api/study-sets/${ids.js}/reviewers`, ada);
  assert.match(res.headers.get("cache-control"), /\bprivate\b/);
});
