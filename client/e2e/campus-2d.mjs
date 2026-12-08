// The 2D campus with no subject yet, as Lee without WebGL: a line saying how the campus fills up, and the same tiles as
// ever (the stadium, paths, the report card, adding a subject, which opens the New subject form).
// Needs: a fresh seed (Lee has no subject on his campus); the API and the client's dev server.
// Run from client/: node e2e/campus-2d.mjs
import { BASE, SHOTS, check, collectErrors, finish, launch, sessionOf, stopped } from "./lib.mjs";

const browser = await launch({ webgl: false });
try {
  const context = await browser.newContext({ viewport: { width: 1280, height: 860 }, storageState: await sessionOf(browser, "lee_learner") });
  const page = await context.newPage();
  const errors = collectErrors(page);
  await page.goto(`${BASE}/`);
  await page.getByText("Your campus is empty: every subject you study becomes a building here, warming up as you learn.").waitFor({ timeout: 20000 });
  check(true, "an empty 2D campus says how it fills up");
  const main = page.locator("main");
  const tiles = { stadium: main.getByRole("link", { name: /^Stadium/ }), paths: main.getByRole("link", { name: "Paths", exact: true }), report: main.getByRole("link", { name: /^Report card/ }) };
  const shown = Object.fromEntries(await Promise.all(Object.entries(tiles).map(async ([k, l]) => [k, await l.count()])));
  check(Object.values(shown).every((n) => n >= 1), `and keeps its tiles: the stadium, paths, the report card (${JSON.stringify(shown)})`);
  await page.screenshot({ path: `${SHOTS}campus-2d-empty.png`, fullPage: true });
  const add = main.getByRole("link", { name: /Add a subject/i }).first();
  check((await add.getAttribute("href")) === "/subjects?add=1", `adding a subject: the subjects page with its form open (${await add.getAttribute("href")})`);
  await add.click();
  await page.waitForURL(/\/subjects/, { timeout: 10000 });
  await page.getByRole("textbox").first().waitFor({ timeout: 10000 });
  check((await page.locator("form").count()) >= 1, "the New subject form is open");
  check(errors.length === 0, `no errors ${errors.join(" | ").slice(0, 300)}`);
  await context.close();
} catch (error) {
  stopped(error);
} finally {
  await browser.close();
}
finish();
