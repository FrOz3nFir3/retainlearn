// The coach on the 2D campus, and the theme as a setting: a first visit's coach comes over with the tour, then today's
// news; Later keeps them away for the day (kept on the player); the theme picked in the account menu is saved to the
// account and follows you to another browser.
// Needs: a fresh seed; the API and the client's dev server. 2D (no WebGL; campus-3d.mjs checks the 3D campus).
// Run from client/: node e2e/coach.mjs
import { BASE, SHOTS, check, collectErrors, finish, launch, sessionOf, stopped } from "./lib.mjs";

// The 2D campus: Chrome without WebGL, so the campus is the 2D page (the 3D one is campus-3d.mjs).
const browser = await launch({ webgl: false });
// Lee signed in once; each browser context starts from that session.
const session = await sessionOf(browser, "lee_learner");
async function open() {
  const context = await browser.newContext({ viewport: { width: 1100, height: 900 }, storageState: session });
  const page = await context.newPage();
  return { context, page, errors: collectErrors(page) };
}
// The campus as the app gets it (the endpoint needs the app's CSRF token): from its next load.
const campusOnLoad = async (page) => {
  const response = page.waitForResponse((r) => r.url().includes("/api/campus?") && r.request().method() === "GET", { timeout: 20000 });
  await page.reload();
  return (await response).json();
};

try {
  const { context, page, errors } = await open();
  await page.goto(`${BASE}/`);
  const talk = page.locator("dialog[open]");
  await talk.getByRole("heading", { name: /^Coach \w+$/ }).waitFor({ timeout: 20000 });
  check(true, "a first visit: the coach comes over by themselves");
  await talk.getByText(/^Hi, I'm Coach \w+! This is your campus/).first().waitFor({ timeout: 5000 });
  check(true, "the tour's first line, typed out");
  await talk.getByRole("button", { name: "Next" }).click();
  await talk.getByRole("button", { name: "Next" }).click();
  await talk.getByRole("button", { name: "What's on today?" }).click();
  await talk.getByText(/All quiet today|First up today|Next on your timetable/).first().waitFor({ timeout: 5000 });
  check(true, "after the tour, today's news");
  check((await talk.getByRole("group", { name: "Also" }).getByRole("button", { name: "Report card" }).count()) === 1, "the report card is always an option");
  await page.screenshot({ path: `${SHOTS}coach-talk.png` });
  await talk.getByRole("button", { name: "Later" }).click();
  await talk.waitFor({ state: "detached", timeout: 5000 });
  const kept = await campusOnLoad(page);
  check(kept.player.coach.toured === true && kept.player.coach.quiet === kept.day && kept.player.coach.heard?.startsWith(`${kept.day}|`), "the tour, the line heard and Later are kept on the player");
  // (campusOnLoad reloaded the page)
  await page.getByRole("button", { name: /^Talk to Coach \w+$/ }).waitFor({ timeout: 20000 });
  await page.waitForTimeout(1500);
  check((await page.locator("dialog[open]").count()) === 0, "after Later, the coach doesn't come over again today");
  await page.getByRole("button", { name: /^Talk to Coach \w+$/ }).click();
  await talk.getByRole("heading", { name: /^Coach \w+$/ }).waitFor({ timeout: 5000 });
  check(true, "the card brings them any time");
  await page.keyboard.press("Escape");
  await talk.waitFor({ state: "detached", timeout: 5000 });
  check(true, "Esc ends the talk");

  // The theme: picked in the account menu, saved to the account.
  await page.getByRole("button", { name: /your account$/ }).click();
  const saved = page.waitForResponse((r) => r.url().includes("/api/campus/settings") && r.request().method() === "PATCH", { timeout: 10000 });
  await page.getByRole("menuitemradio", { name: "Dark" }).click();
  await page.waitForTimeout(800);
  const response = await saved;
  check(response.status() === 200 && JSON.parse(response.request().postData() ?? "{}").theme === "dark", "the theme picked is saved to the account");
  await page.screenshot({ path: `${SHOTS}coach-dark.png` });
  check(errors.length === 0, `no errors ${errors.join(" | ").slice(0, 300)}`);
  await context.close();

  // Another browser (no pick of its own): the account's theme applies.
  const other = await open();
  await other.page.goto(`${BASE}/`);
  await other.page.getByRole("button", { name: /Coach \w+/ }).first().waitFor({ timeout: 20000 });
  await other.page.waitForFunction(() => document.querySelector('meta[name="color-scheme"]')?.getAttribute("content") === "dark", null, { timeout: 10000 });
  check(true, "another browser: the account's theme applies");
  check(other.errors.length === 0, `other browser: no errors ${other.errors.join(" | ").slice(0, 300)}`);
  await other.context.close();
} catch (error) {
  stopped(error);
} finally {
  await browser.close();
}
finish();
