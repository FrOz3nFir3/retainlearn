// The reload loop #80 shipped (2026-11-30), against a production build: a guest's penalties and Lee's 3D campus, the
// stadium and a match, with WebGL: page loads counted over 15 s each (1 is right), console errors, and whether a 3D
// canvas drew; then, with the three.js chunk refused, one reload at most and the flat pitch.
// Needs: a seed, then setup-stadium.mjs (questions enough for the penalties and a match); the API; a build in
// `vite preview` (built with VITE_API_URL for the local API: see README.md). WebGL.
// Run from client/: node e2e/loop-check.mjs
import { API, BASE, check, collectErrors, finish, launch, signIn } from "./lib.mjs";

const browser = await launch({ webgl: true });
async function visit(context, path, who) {
  const page = await context.newPage();
  let loads = 0;
  const errors = collectErrors(page);
  page.on("load", () => loads++);
  await page.goto(`${BASE}${path}`);
  await page.waitForTimeout(15000);
  const canvases = await page.locator("canvas").count().catch(() => 0);
  check(loads === 1 && errors.length === 0, `${who} ${path}: loads ${loads}, canvases ${canvases}, errors ${JSON.stringify([...new Set(errors.map((e) => e.slice(0, 200)))].slice(0, 3))}`);
  await page.close();
}

const guest = await browser.newContext({ viewport: { width: 1280, height: 820 } });
await visit(guest, "/stadium/penalties?subject=Programming&topic=JavaScript", "guest");
await guest.close();

// A part that never loads (the three.js chunk refused): one reload at most, then the flat pitch.
{
  const context = await browser.newContext({ viewport: { width: 1280, height: 820 } });
  await context.route(/\/assets\/three-[^/]+\.js$/, (route) => route.abort());
  const page = await context.newPage();
  let loads = 0;
  page.on("load", () => loads++);
  await page.goto(`${BASE}/stadium/penalties?subject=Programming&topic=JavaScript`);
  await page.waitForTimeout(12000);
  const flat = (await page.getByRole("button", { name: "Take the first penalty" }).count()) === 1 && (await page.locator("canvas").count()) === 0;
  check(loads <= 2 && flat, `three.js refused: loads ${loads} (at most 2), the flat pitch: ${flat}`);
  await context.close();
}

const lee = await browser.newContext({ viewport: { width: 1280, height: 820 } });
const first = await lee.newPage();
await first.goto(`${BASE}/privacy`);
const csrf = await signIn(first, "lee_learner");
await first.evaluate(([API, token]) => fetch(`${API}/campus/settings?tz=UTC`, { method: "PATCH", credentials: "include", headers: { "Content-Type": "application/json", "X-CSRF-Token": token }, body: JSON.stringify({ view3d: true }) }), [API, csrf]);
await first.close();
for (const path of ["/", "/stadium", "/stadium/match?subject=Programming&topic=JavaScript&bot=rookie&seed=loop"]) await visit(lee, path, "lee");
await browser.close();
finish();
