// The pitch's 2D/3D switch, and a match opened signed out. Lee opens a match in 3D, switches to 2D (the flat board;
// his campus setting follows), then back to 3D. A visitor opens a match link: asked to sign in, nothing dealt. A
// guest's penalties switch to 2D and stay so on the next visit (this browser keeps it).
// Needs: a fresh seed, then setup-stadium.mjs; the API and the client's dev server. WebGL.
// Run from client/: node e2e/stadium-switch-3d.mjs
import { API, BASE, SHOTS, check, collectErrors, finish, launch, signIn } from "./lib.mjs";

const MATCH = `${BASE}/stadium/match?subject=Programming&topic=JavaScript&bot=rookie&seed=switch`;
const shot = (name) => `${SHOTS}switch-${name}.png`;
const browser = await launch({ webgl: true });
const errors = [];
const watch = (page, who) => collectErrors(page, { into: errors, tag: who });
const canvas = (page) => page.locator("section[aria-label='The pitch'] canvas");

// Lee.
{
  const context = await browser.newContext({ viewport: { width: 1280, height: 820 } });
  const page = await context.newPage();
  watch(page, "lee");
  await page.goto(`${BASE}/privacy`);
  const csrf = await signIn(page, "lee_learner");
  await page.evaluate(([API, token]) => fetch(`${API}/campus/settings?tz=UTC`, { method: "PATCH", credentials: "include", headers: { "Content-Type": "application/json", "X-CSRF-Token": token }, body: JSON.stringify({ view3d: true }) }), [API, csrf]);
  await page.goto(MATCH);
  await page.getByRole("button", { name: "Kick off" }).waitFor({ timeout: 20000 });
  await canvas(page).waitFor({ timeout: 20000 }).catch(() => {});
  check((await canvas(page).count()) === 1, "Lee's match opens in 3D");
  // The app's own save, as it goes (this script's token is out of date once the app has checked the session).
  const saved = () => page.waitForResponse((r) => /\/api\/campus\/settings/.test(r.url()) && r.request().method() === "PATCH", { timeout: 10000 }).then(async (r) => `${r.status()} ${await r.text()}`);
  let save = saved();
  await page.getByRole("button", { name: "Show in 2D" }).click();
  await page.waitForTimeout(800);
  check((await canvas(page).count()) === 0 && (await page.getByRole("button", { name: "Show in 3D" }).count()) === 1, "Show in 2D: the flat board, and the switch back");
  const off = await save;
  check(off === '200 {"view3d":false}', `his campus setting followed: ${off}`);
  await page.screenshot({ path: shot("lee-2d") });
  save = saved();
  await page.getByRole("button", { name: "Show in 3D" }).click();
  await canvas(page).waitFor({ timeout: 20000 }).catch(() => {});
  check((await canvas(page).count()) === 1, "Show in 3D: the 3D pitch again");
  const on = await save;
  check(on === '200 {"view3d":true}', `his campus setting followed: ${on}`);
  await context.close();
}

// A visitor's match link.
{
  const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const page = await context.newPage();
  watch(page, "visitor");
  const deals = [];
  page.on("request", (r) => /\/api\/stadium\/matches(\?|$)/.test(r.url()) && r.method() === "POST" && deals.push(r.url()));
  await page.goto(MATCH);
  const signIn = page.getByRole("link", { name: "Sign in" });
  await signIn.waitFor({ timeout: 15000 });
  const said = (await page.locator("main, body").first().innerText()).replace(/\s+/g, " ");
  check(/sign in to play/.test(said) && deals.length === 0, `a visitor's match link asks to sign in, nothing dealt: "${said.slice(0, 120)}"`);
  await page.screenshot({ path: shot("visitor-match") });
  await signIn.click();
  await page.waitForURL(/\/sign-in/, { timeout: 10000 });
  check(true, `Sign in opens ${new URL(page.url()).pathname}`);
  await context.close();
}

// A guest's penalties: 2D chosen, kept for the next visit in this browser.
{
  const context = await browser.newContext({ viewport: { width: 1280, height: 820 } });
  const page = await context.newPage();
  watch(page, "guest");
  await page.goto(`${BASE}/stadium/penalties?subject=Programming&topic=JavaScript`);
  await page.getByRole("button", { name: "Take the first penalty" }).waitFor({ timeout: 20000 });
  await canvas(page).waitFor({ timeout: 20000 }).catch(() => {});
  check((await canvas(page).count()) === 1, "a guest's penalties open in 3D (the device suits it)");
  await page.getByRole("button", { name: "Show in 2D" }).click();
  await page.waitForTimeout(500);
  check((await canvas(page).count()) === 0, "Show in 2D: the flat pitch");
  await page.reload();
  await page.getByRole("button", { name: "Take the first penalty" }).waitFor({ timeout: 20000 });
  await page.waitForTimeout(1500);
  check((await canvas(page).count()) === 0 && (await page.getByRole("button", { name: "Show in 3D" }).count()) === 1, "after a reload: still 2D, with the switch back");
  await context.close();
}
check(errors.length === 0, `no errors ${errors.join(" | ").slice(0, 300)}`);
await browser.close();
finish();
