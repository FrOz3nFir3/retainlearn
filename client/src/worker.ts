// The site's edge worker (Cloudflare, wrangler.toml's main). The site is its built files; this only runs for a study
// set's, a subject's and a path's own page (wrangler.toml's run_worker_first, and previewPath here), so a link preview
// or a crawler that doesn't run the app reads that page's own title, description and canonical link, not the home
// page's. It sends index.html at once without the home page's title and description, so the browser starts on the app's
// scripts and styles (they come after them in the head), and writes the page's own tags just before </head> once the
// API's preview (/api/previews) answers, or the home page's again if it doesn't within WAIT_MS. The app only starts
// once the whole page is in, so that wait is kept short; a slower answer is still read to the end after the page has
// gone (up to KEEP_MS), so Cloudflare keeps it for the next visitor: each preview for an hour, a 404 for ten minutes.
// Everyone gets the same page. The app's head manager (Helmet) replaces
// these tags with its own as the page shows (data-rh). Imports nothing from the app: it's bundled on its own.

type Preview = { title: string; description: string };
type Env = { ASSETS: { fetch(request: Request | URL): Promise<Response> }; API: string };
type Context = { waitUntil(promise: Promise<unknown>): void };

const SITE = "https://retainlearn.com"; // as the app's canonical links (app/App.tsx)
// Cloudflare's runtime takes every export of this file as a way in, and won't start if one isn't a function: the
// constants stay inside (the tests check).
const WAIT_MS = 1000; // the most the page waits for the API's preview
const KEEP_MS = 10_000; // the most the preview is waited for at all

const PAGES = [/^\/study-sets\/[0-9a-f]{24}\/?$/, /^\/subjects\/[^/]+\/?$/, /^\/paths\/[0-9a-f]{24}\/?$/];

// The page to ask the API about (without a trailing slash), or null for any other address.
export const previewPath = (pathname: string): string | null => (PAGES.some((p) => p.test(pathname)) ? pathname.replace(/\/$/, "") : null);

const ESCAPES: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
const escape = (text: string) => text.replace(/[&<>"']/g, (c) => ESCAPES[c] ?? c);

// The page's own head tags, for its address.
export function headTags(preview: Preview, url: string): string {
  const title = escape(preview.title);
  const description = escape(preview.description);
  const tags = [
    `<title>${title}</title>`,
    `<meta name="description" content="${description}" data-rh="true" />`,
    `<meta property="og:title" content="${title}" data-rh="true" />`,
    `<meta property="og:description" content="${description}" data-rh="true" />`,
    `<meta property="og:url" content="${escape(url)}" data-rh="true" />`,
    `<link rel="canonical" href="${escape(url)}" data-rh="true" />`,
  ];
  return tags.map((tag) => `    ${tag}\n`).join("");
}

// The home page's title, description, og:title and og:description taken out of the head (with the space before each),
// and given back, to go back in if there's no preview.
const GENERIC = /\s*(?:<title>[^<]*<\/title>|<meta\s[^>]*?(?:name="description"|property="og:title"|property="og:description")[^>]*>)/g;
export function cutGeneric(head: string): { head: string; generic: string } {
  const cut = head.match(GENERIC) ?? [];
  return { head: head.replace(GENERIC, ""), generic: cut.map((tag) => `    ${tag.trim()}\n`).join("") };
}

const isPreview = (body: unknown): body is Preview =>
  !!body && typeof body === "object" && typeof (body as Preview).title === "string" && typeof (body as Preview).description === "string";

// The API's preview of a page, or null: not found, any failure, or no answer within KEEP_MS.
async function previewOf(api: string, path: string): Promise<Preview | null> {
  try {
    const init = { signal: AbortSignal.timeout(KEEP_MS), cf: { cacheEverything: true, cacheTtlByStatus: { "200-299": 3600, "404": 600, "500-599": 0 } } };
    const res = await fetch(`${api}/api/previews?path=${encodeURIComponent(path)}`, init as RequestInit);
    if (!res.ok) return null;
    const body: unknown = await res.json();
    return isPreview(body) ? body : null;
  } catch {
    return null;
  }
}

// The preview, or null once ms have gone by first (the asking goes on).
function within(asking: Promise<Preview | null>, ms: number): Promise<Preview | null> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<null>((resolve) => (timer = setTimeout(() => resolve(null), ms)));
  return Promise.race([asking, late]).finally(() => clearTimeout(timer));
}

export default {
  async fetch(request: Request, env: Env, ctx: Context): Promise<Response> {
    const url = new URL(request.url);
    const path = request.method === "GET" ? previewPath(url.pathname) : null;
    if (!path) return env.ASSETS.fetch(request);
    const shell = await env.ASSETS.fetch(new URL("/", url));
    const html = await shell.text();
    const end = html.indexOf("</head>");
    // The page's headers (the site's _headers: its security policy and the rest), less the ones about the file as it was.
    const headers = new Headers(shell.headers);
    for (const name of ["content-length", "etag", "last-modified"]) headers.delete(name);
    if (!shell.ok || end < 0) return new Response(html, { status: shell.status, headers });
    const { head, generic } = cutGeneric(html.slice(0, end));
    const asking = previewOf(env.API, path); // asked at once, while the head is on its way
    ctx.waitUntil(asking); // and read to the end, even after the page has gone, for the edge to keep
    const { readable, writable } = new TransformStream<Uint8Array, Uint8Array>();
    const writer = writable.getWriter();
    const encode = (text: string) => new TextEncoder().encode(text);
    const writing = (async () => {
      await writer.write(encode(head + "\n"));
      const preview = await within(asking, WAIT_MS);
      await writer.write(encode((preview ? headTags(preview, SITE + path) : generic) + "  " + html.slice(end)));
      await writer.close();
    })();
    ctx.waitUntil(writing);
    return new Response(readable, { status: 200, headers });
  },
};
