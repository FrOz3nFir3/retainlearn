// The top bar's theme sync with its save failing (found in the 2026-11-30 audit): Lee's account on the default theme
// ("system"), this browser on dark, and every PATCH /campus/settings answered 500 by the check. The sync adopts this
// browser's pick into the account; before the fix each failed save put "system" back and it saved again, endlessly.
// Counts the PATCHes in 10 s (1 is right). Lee's account is left on "system", the default.
// Needs: a seed; the API and the client's dev server (or a build in `vite preview`).
// Run from client/: node e2e/theme-loop-check.mjs
import { API, BASE, check, finish, launch, signIn } from "./lib.mjs";

const browser = await launch({ webgl: false });
const context = await browser.newContext({ viewport: { width: 1280, height: 820 } });
const page = await context.newPage();
await page.goto(`${BASE}/privacy`);
const csrf = await signIn(page, "lee_learner");
await page.evaluate(() => localStorage.setItem("color-scheme", "dark")); // this browser on dark
const setTheme = (theme) => page.evaluate(([API, token, theme]) => fetch(`${API}/campus/settings?tz=UTC`, { method: "PATCH", credentials: "include", headers: { "Content-Type": "application/json", "X-CSRF-Token": token }, body: JSON.stringify({ theme }) }).then((r) => r.status), [API, csrf, theme]);
console.log("Lee's theme set to system:", await setTheme("system"));
let patches = 0;
await context.route(/\/api\/campus\/settings/, (route) => {
  if (route.request().method() !== "PATCH") return route.continue();
  patches++;
  return route.fulfill({ status: 500, contentType: "application/json", body: JSON.stringify({ error: "refused by the check" }) });
});
await page.goto(`${BASE}/subjects`);
await page.waitForTimeout(10000);
check(patches <= 1, `theme saves in 10 s with every save failing: ${patches} (1 is right)`);
await context.unroute(/\/api\/campus\/settings/);
await browser.close();
finish();
