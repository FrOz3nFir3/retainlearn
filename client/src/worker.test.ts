// The site's edge worker: a public set's, subject's or path's page gets its own title, description and canonical
// link in its head (from the API's preview), streamed so the app starts loading before the API answers.
import { afterEach, test } from "node:test";
import assert from "node:assert/strict";
import * as module from "./worker.ts";
import worker, { cutGeneric, headTags, previewPath } from "./worker.ts";

const SET = "/study-sets/000000000000000000000b01";
const SHELL = `<!DOCTYPE html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <title>RetainLearn - generic</title>
    <meta
      name="description"
      content="Generic description"
      data-rh="true"
    />
    <meta property="og:site_name" content="RetainLearn" data-rh="true" />
    <meta property="og:title" content="RetainLearn - generic" data-rh="true" />
    <meta
      property="og:description"
      content="Generic description"
      data-rh="true"
    />
    <meta property="og:image" content="https://retainlearn.com/images/og-campus.jpg" data-rh="true" />
    <script type="module" crossorigin src="/assets/index-X.js"></script>
    <link rel="stylesheet" crossorigin href="/assets/index-X.css">
  </head>
  <body><div id="root"></div></body>
</html>
`;
const PREVIEW = { title: "JavaScript: Fundamentals - RetainLearn", description: "Variables, scope and the event loop." };

// The site's files: index.html for "/", with the headers _headers gives it; each request kept.
function assets() {
  const asked: string[] = [];
  return {
    asked,
    fetch: async (r: Request | URL) => {
      asked.push(r instanceof URL ? r.href : r.url);
      return new Response(SHELL, { headers: { "content-type": "text/html", "content-security-policy": "default-src 'self'", "content-length": String(SHELL.length), etag: '"abc"' } });
    },
  };
}
const ctx = () => {
  const pending: Promise<unknown>[] = [];
  return { pending, waitUntil: (p: Promise<unknown>) => void pending.push(p) };
};
const realFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = realFetch;
});
// The API, answering what `answer` gives for each preview asked (and, as a real fetch, giving up once its signal
// aborts, if it has one); the paths asked kept.
function api(answer: (signal?: AbortSignal) => Promise<Response>) {
  const asked: string[] = [];
  globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    asked.push(String(input));
    return answer(init?.signal ?? undefined);
  }) as typeof fetch;
  return asked;
}
const ENV = (files = assets()) => ({ ASSETS: files, API: "https://api.example" });
const page = (path: string, method = "GET") => new Request(`https://retainlearn.com${path}`, { method });

test("only a set's, a subject's or a path's own page gets a preview, not the pages inside them", () => {
  assert.equal(previewPath(SET), SET);
  assert.equal(previewPath(`${SET}/`), SET);
  assert.equal(previewPath("/subjects/Computer%20Science"), "/subjects/Computer%20Science");
  assert.equal(previewPath("/paths/000000000000000000000f03"), "/paths/000000000000000000000f03");
  for (const other of [`${SET}/review`, `${SET}/edit`, "/study-sets/nope", "/subjects", "/subjects/", "/campus", "/"]) assert.equal(previewPath(other), null, other);
});

test("the page's own tags are escaped, link to its address, and are the head manager's to replace", () => {
  const tags = headTags({ title: 'Tom & "Jerry" <b>', description: "a < b & c" }, "https://retainlearn.com/study-sets/x");
  assert.match(tags, /<title>Tom &amp; &quot;Jerry&quot; &lt;b&gt;<\/title>/);
  assert.match(tags, /<meta name="description" content="a &lt; b &amp; c" data-rh="true" \/>/);
  assert.match(tags, /<meta property="og:title" content="Tom &amp; &quot;Jerry&quot; &lt;b&gt;" data-rh="true" \/>/);
  assert.match(tags, /<link rel="canonical" href="https:\/\/retainlearn.com\/study-sets\/x" data-rh="true" \/>/);
  assert.match(tags, /<meta property="og:url" content="https:\/\/retainlearn.com\/study-sets\/x" data-rh="true" \/>/);
});

test("the generic title and description come out of the head, the rest stays", () => {
  const head = SHELL.slice(0, SHELL.indexOf("</head>"));
  const { head: rest, generic } = cutGeneric(head);
  assert.doesNotMatch(rest, /<title>|name="description"|og:title|og:description/);
  assert.match(rest, /og:site_name/);
  assert.match(rest, /og:image/);
  assert.match(rest, /<script type="module"/);
  assert.equal((generic.match(/<title>|name="description"|og:title|og:description/g) ?? []).length, 4);
});

test("a set's page comes with its own head, just before the head ends, with the site's headers", async () => {
  const asked = api(async () => Response.json(PREVIEW));
  const files = assets();
  const res = await worker.fetch(page(`${SET}/`), ENV(files), ctx());
  const html = await res.text();
  assert.equal(res.status, 200);
  assert.equal(res.headers.get("content-security-policy"), "default-src 'self'");
  assert.equal(res.headers.get("content-type"), "text/html");
  assert.equal(res.headers.get("content-length"), null);
  assert.equal(res.headers.get("etag"), null);
  assert.deepEqual(asked, [`https://api.example/api/previews?path=${encodeURIComponent(SET)}`]);
  assert.deepEqual(files.asked, ["https://retainlearn.com/"]);
  assert.equal((html.match(/<title>/g) ?? []).length, 1);
  assert.match(html, /<title>JavaScript: Fundamentals - RetainLearn<\/title>/);
  assert.match(html, /<link rel="canonical" href="https:\/\/retainlearn.com\/study-sets\/000000000000000000000b01" data-rh="true" \/>\s*<\/head>/);
  assert.doesNotMatch(html, /Generic description/);
  assert.ok(html.indexOf("index-X.css") < html.indexOf("<title>"), "the app's files come before the page's own tags");
  assert.match(html, /<div id="root"><\/div>/);
});

for (const [why, answer] of [
  ["a 404", async () => new Response("{}", { status: 404 })],
  ["too many requests", async () => new Response("{}", { status: 429 })],
  ["a server error", async () => new Response("{}", { status: 500 })],
  ["a broken answer", async () => new Response("not json")],
  ["no connection", async () => Promise.reject(new TypeError("fetch failed"))],
] as const) {
  test(`with ${why} from the API, the page comes as it always did, generic head and all`, async () => {
    api(answer);
    const res = await worker.fetch(page(SET), ENV(), ctx());
    const html = await res.text();
    assert.equal(res.status, 200);
    assert.equal(res.headers.get("content-security-policy"), "default-src 'self'");
    assert.equal((html.match(/<title>RetainLearn - generic<\/title>/g) ?? []).length, 1);
    assert.equal((html.match(/Generic description/g) ?? []).length, 2);
    assert.doesNotMatch(html, /canonical/);
  });
}

test("an API that doesn't answer within a second leaves the page as it always was", async () => {
  api(() => new Promise(() => {}));
  const started = Date.now();
  const html = await (await worker.fetch(page(SET), ENV(), ctx())).text();
  assert.ok(Date.now() - started < 1500, `${Date.now() - started} ms`);
  assert.match(html, /<title>RetainLearn - generic<\/title>/);
});

test("an answer slower than a second is still read to the end after the page has gone, so the edge keeps it", async () => {
  const answer = Response.json(PREVIEW);
  api(
    (signal) =>
      new Promise((resolve, reject) => {
        const timer = setTimeout(() => resolve(answer), 1300);
        signal?.addEventListener("abort", () => (clearTimeout(timer), reject(signal.reason)));
      }),
  );
  const later = ctx();
  const html = await (await worker.fetch(page(SET), ENV(), later)).text();
  assert.match(html, /<title>RetainLearn - generic<\/title>/);
  await Promise.all(later.pending);
  assert.equal(answer.bodyUsed, true, "the slow answer was read, not given up on");
});

test("the head up to the app's files is sent before the API answers", async () => {
  let answer!: (r: Response) => void;
  api(() => new Promise((resolve) => (answer = resolve)));
  const res = await worker.fetch(page(SET), ENV(), ctx());
  const reader = res.body!.getReader();
  const first = new TextDecoder().decode((await reader.read()).value);
  assert.match(first, /<script type="module"/);
  assert.doesNotMatch(first, /<\/head>/);
  answer(Response.json(PREVIEW));
  let rest = "";
  for (let r = await reader.read(); !r.done; r = await reader.read()) rest += new TextDecoder().decode(r.value);
  assert.match(rest, /<title>JavaScript: Fundamentals - RetainLearn<\/title>/);
});

test("other pages, and anything but a GET, go straight to the site's files", async () => {
  const asked = api(async () => Response.json(PREVIEW));
  for (const request of [page(`${SET}/review`), page("/campus"), page(SET, "HEAD")]) {
    const files = assets();
    await worker.fetch(request, ENV(files), ctx());
    assert.deepEqual(files.asked, [request.url]);
  }
  assert.deepEqual(asked, []);
});

test("everything the worker exports is a function or its handler, as Cloudflare's runtime requires to start it", () => {
  for (const [name, value] of Object.entries(module)) {
    if (name !== "default") assert.equal(typeof value, "function", `${name} is a ${typeof value}`);
  }
  assert.equal(typeof module.default.fetch, "function");
});
