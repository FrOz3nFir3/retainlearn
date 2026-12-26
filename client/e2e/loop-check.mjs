// The reload loop #80 shipped (2026-11-30), against a production build: a guest's penalties and Lee's 3D campus, the
// stadium and a match, with WebGL: page loads counted over 15 s each (1 is right), console errors, and whether a 3D
// canvas drew; then, with the three.js chunk refused, one reload at most and the flat pitch; and the home page with
// its player card's file refused stays up.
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

// The home page's player card (How it works) whose file won't load: the page stays, the card's space kept; never the
// crash screen. The app's reload handler is held off (as within a minute of its last reload), and Vite's preload error
// is cancelled the way that handler cancels it, so if a build ever let the error reach it, the import would come back
// empty: the fallback has to survive that too.
{
  const context = await browser.newContext({ viewport: { width: 1280, height: 820 } });
  await context.route(/\/assets\/PlayerCard-[^/]+\.js$/, (route) => route.abort());
  await context.addInitScript(() => {
    sessionStorage.setItem("retainlearn:reloaded-for-update", String(Date.now()));
    window.addEventListener("vite:preloadError", (event) => event.preventDefault());
  });
  const page = await context.newPage();
  const errors = collectErrors(page, { ignore: /PlayerCard|Failed to fetch dynamically imported module|ERR_FAILED/ });
  await page.goto(`${BASE}/`);
  await page.waitForTimeout(6000);
  const crashed = (await page.getByRole("heading", { name: "Something went wrong" }).count()) > 0;
  const how = (await page.getByRole("heading", { name: "How it works" }).count()) === 1;
  check(!crashed && how && errors.length === 0, `the home page with its player card refused: no crash screen (${!crashed}), How it works there (${how}), errors ${JSON.stringify(errors.slice(0, 2))}`);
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
