// A subject's page, as Lee, in 2D and as the 3D lobby: fading player cards go to Training (Up next here, when they're
// the most pressing, and in 2D the set's card: the lobby has none, its floors are the list); a subject you've started
// can't be taken off your campus, and one not started yet (Biology, added first) goes, home, with a toast that says so.
// Needs: a fresh seed, then setup-stadium.mjs (3 of Lee's JavaScript cards fading) and setup-campus.mjs Programming;
// the API and the client's dev server. WebGL for the lobby.
// Run from client/: node e2e/subject-page.mjs
import { BASE, SHOTS, apiAs, check, collectErrors, finish, launch, sessionOf, stopped } from "./lib.mjs";

// Lee's campus in 3D (left to the device, it depends on how fast it is).
const leeApi = await apiAs("lee_learner");
const view3d = await leeApi("/campus/settings?tz=UTC", { method: "PATCH", body: JSON.stringify({ view3d: true }) });
if (view3d.status !== 200) throw new Error(`setting 3D: ${view3d.status}`);
const TRAINING = /^\/stadium\/training\?/;
const pathOf = (href) => (href ? new URL(href, BASE).pathname + new URL(href, BASE).search : null);

for (const webgl of [false, true]) {
  const name = webgl ? "3D lobby" : "2D";
  const browser = await launch({ webgl });
  try {
    const context = await browser.newContext({ viewport: { width: 1280, height: 820 }, storageState: await sessionOf(browser, "lee_learner") });
    const page = await context.newPage();
    const errors = collectErrors(page);
    await page.goto(`${BASE}/subjects/Programming`);
    await page.getByRole("heading", { level: 1, name: "Programming" }).waitFor({ timeout: 30000 });
    if (webgl) {
      // The coach may walk over with news first.
      await page.locator("dialog[open]").getByRole("button", { name: "Later" }).click({ timeout: 9000 }).catch(() => {});
      check((await page.locator("canvas").count()) === 1, `${name}: the lobby, over the world`);
    }
    const upNext = page.getByRole("region", { name: "Up next here" }).getByRole("link", { name: /^Up next here · Deep dive: / });
    await upNext.waitFor({ timeout: 15000 });
    check(TRAINING.test(pathOf(await upNext.getAttribute("href")) ?? ""), `${name}: Up next here is Training, for the fading cards (${pathOf(await upNext.getAttribute("href"))})`);
    if (!webgl) {
      const cardTraining = page.getByRole("link", { name: /^Training for Deep dive: / }).first();
      check(TRAINING.test(pathOf(await cardTraining.getAttribute("href").catch(() => null)) ?? ""), `${name}: the set's card has Training, for its fading cards`);
      check((await page.getByRole("button", { name: "Take it off my campus" }).count()) === 0, `${name}: a subject you've started stays on your campus`);
    }
    await page.screenshot({ path: `${SHOTS}subject-page-${webgl ? "3d" : "2d"}.png` });
    await upNext.click();
    await page.waitForURL(/\/stadium\/training\?/, { timeout: 15000 });
    check(true, `${name}: Up next here opens Training`);
    check(errors.length === 0, `${name}: no errors ${errors.join(" | ").slice(0, 300)}`);

    // A subject not started yet, added and taken off again (once, in 2D): home, and a toast says so.
    if (!webgl) {
      await page.goto(`${BASE}/subjects/Biology`);
      await page.getByRole("button", { name: "Add to my campus" }).first().click({ timeout: 20000 });
      await page.getByRole("button", { name: "Take it off my campus" }).click({ timeout: 15000 });
      await page.waitForURL(`${BASE}/`, { timeout: 15000 });
      await page.getByText("Biology is off your campus. Add it again any time.").waitFor({ timeout: 5000 });
      check(true, "a subject not started, taken off the campus: home, and the toast says so");
      await page.screenshot({ path: `${SHOTS}subject-page-taken-off.png` });
    }
    await context.close();
  } catch (error) {
    stopped(error);
  } finally {
    await browser.close();
  }
}
finish();
