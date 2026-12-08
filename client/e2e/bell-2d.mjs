// The last bell on the 2D campus: with today's timetable done, back on the campus the bell rings once a day, as on the
// 3D campus: the timetable's bell swings (still with reduced motion) and a toast says so, but not while the coach
// talks (it waits for the talk to end). Before that, a one-period timetable's last bell says "Finish today's
// timetable" (it used to say "Finish all 1").
// Needs: a fresh seed, then setup-campus.mjs Programming Biology; the API and the client's dev server. 2D (no WebGL).
// Run from client/: node e2e/bell-2d.mjs
import { BASE, SHOTS, check, collectErrors, finish, launch, sessionOf, stopped } from "./lib.mjs";

// The 2D campus: Chrome without WebGL.
const browser = await launch({ webgl: false });
const session = await sessionOf(browser, "lee_learner");
async function open(options = {}) {
  const context = await browser.newContext({ viewport: { width: 1100, height: 900 }, storageState: session, ...options });
  const page = await context.newPage();
  return { context, page, errors: collectErrors(page) };
}
const campus = async (page) => {
  await page.goto(`${BASE}/`);
  await page.getByRole("heading", { name: "Your campus" }).waitFor({ timeout: 20000 });
};
const timetable = (page) => page.locator("section[aria-labelledby=timetable-title]");
const bellToast = (page) => page.locator(".kit-toast").filter({ hasText: "Timetable done: the bell rings" });
// The heading's bell: its animation (none when still).
const swing = (page) => timetable(page).locator("h2").locator("xpath=preceding-sibling::span[1]//*[name()='svg']").evaluate((el) => getComputedStyle(el).animationName);
// Toasts seen over a while, polled (they go after a few seconds).
async function toastsFor(page, ms) {
  let seen = 0;
  for (let t = 0; t < ms; t += 200) {
    seen = Math.max(seen, await bellToast(page).count());
    await page.waitForTimeout(200);
  }
  return seen;
}

try {
  const a = await open();
  await campus(a.page);
  // A first visit: the coach comes over with the tour, then again with today's news. Esc ends each talk (not Later, so
  // they come over again with the next news).
  await a.page.getByRole("dialog").waitFor({ timeout: 5000 });
  for (let i = 0; i < 4 && (await a.page.getByRole("dialog").waitFor({ timeout: 2000 }).then(() => true, () => false)); i++) {
    await a.page.keyboard.press("Escape");
    await a.page.getByRole("dialog").waitFor({ state: "detached", timeout: 5000 });
  }
  const before = (await timetable(a.page).innerText()).replace(/\s+/g, " ");
  check(/0 of 1 done/.test(before), `a one-period timetable (${before.slice(0, 60)})`);
  await timetable(a.page).getByRole("button", { name: /Last bell/ }).click();
  const lastBell = (await timetable(a.page).innerText()).replace(/\s+/g, " ");
  check(lastBell.includes("Finish today's timetable and the bell rings: 50 bonus XP.") && !lastBell.includes("Finish all 1"), `its last bell: "Finish today's timetable" (${lastBell.slice(lastBell.indexOf("Last bell"), lastBell.indexOf("Last bell") + 140)})`);
  check((await toastsFor(a.page, 1500)) === 0, "no bell before the timetable is done");

  // Through the period's class, then back to the campus.
  await timetable(a.page).getByRole("button").first().click();
  await timetable(a.page).getByRole("link", { name: /Start|Go again/ }).click();
  await a.page.waitForURL(/\/study-sets\/[0-9a-f]{24}\//, { timeout: 20000 });
  for (let i = 0; i < 120; i++) {
    if (await a.page.getByRole("link", { name: "Back to campus" }).count()) break;
    const show = a.page.getByRole("button", { name: /^(Show answer|Reveal|Show the answer)/ });
    if (await show.count()) await show.first().click();
    const rate = a.page.getByRole("button", { name: /^(Perfect|Knew it|Next flashcard|Next question|See results|Finish)/ });
    if (await rate.count()) await rate.first().click();
    else {
      const option = a.page.locator(".grid button").first();
      if (await option.count()) await option.click();
    }
    await a.page.waitForTimeout(200);
  }
  check((await a.page.getByText("Timetable done. The bell rings on your campus.").count()) === 1, "the class's end: the timetable done, the bell rings on your campus");
  await a.page.getByRole("link", { name: "Back to campus" }).click();
  await a.page.getByRole("heading", { name: "Your campus" }).waitFor({ timeout: 20000 });

  // The coach comes over with the news; the bell waits while they talk.
  await a.page.getByRole("dialog").waitFor({ timeout: 5000 });
  const said = (await a.page.getByRole("dialog").innerText()).replace(/\s+/g, " ");
  check(said.includes("timetable done"), `the coach comes over: the timetable's done (${said.slice(0, 90)})`);
  check((await toastsFor(a.page, 1800)) === 0 && (await swing(a.page)) === "none", "while the coach talks, the bell waits (no toast, no swing)");
  await a.page.keyboard.press("Escape");
  await bellToast(a.page).waitFor({ timeout: 4000 }).catch(() => {});
  check((await bellToast(a.page).count()) === 1, "the talk over: the bell rings (a toast)");
  const name = await swing(a.page);
  check(name === "kit-ring", `and the timetable's bell swings (${name})`);
  await a.page.screenshot({ path: `${SHOTS}bell-2d-rings.png` });
  const done = (await timetable(a.page).innerText()).replace(/\s+/g, " ");
  check(done.includes("All done, and the bell's rung"), "the last bell: all done, and the bell's rung");

  // Once a day: back again, no bell.
  await campus(a.page);
  check((await toastsFor(a.page, 2200)) === 0 && (await swing(a.page)) === "none", "back again the same day: no bell");
  check(a.errors.length === 0, `no errors ${a.errors.join(" | ").slice(0, 300)}`);
  await a.context.close();

  // Reduced motion (today's mark cleared, as a new day would): the toast, but the bell stays still.
  const b = await open({ reducedMotion: "reduce" });
  await b.page.goto(`${BASE}/privacy`);
  await b.page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith("retainlearn:bell:")).forEach((k) => localStorage.removeItem(k)));
  await campus(b.page);
  if (await b.page.getByRole("dialog").count()) await b.page.keyboard.press("Escape");
  await bellToast(b.page).waitFor({ timeout: 4000 }).catch(() => {});
  check((await bellToast(b.page).count()) === 1, "reduced motion: the bell rings (a toast)");
  check((await swing(b.page)) === "none", "reduced motion: the bell stays still");
  check(b.errors.length === 0, `reduced motion: no errors ${b.errors.join(" | ").slice(0, 300)}`);
  await b.context.close();
} catch (error) {
  stopped(error);
} finally {
  await browser.close();
}
finish();
