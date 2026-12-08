// The editor's skeleton, for a guest, the author (a reviewer) and a contributor, desktop and phone: with the editor's
// code held back 1.5 s, then the set, the reviewer check (progress, reviewers) and the suggestions held 1.5 s more, the
// route's skeleton shows at once (with the top bar), then the content, and nothing moves on the way (Chrome's
// layout-shift entries, the h1). Both moments saved as screenshots to compare; a table of what it saw; exit code 1 when
// one fails.
// Needs: a fresh seed; the API and the client's dev server (it holds the editor's module by its source path).
// Run from client/: node e2e/editor-skeleton.mjs
import { BASE, SHOTS, launch, sessionOf } from "./lib.mjs";

const SET = "000000000000000000000b01";
const hold = (ms) => async (route) => {
  await new Promise((r) => setTimeout(r, ms));
  await route.continue();
};
const browser = await launch();
const people = [["guest", undefined], ["author", await sessionOf(browser, "ada_author")], ["contributor", await sessionOf(browser, "lee_learner")]];
let fails = 0;
const rows = [];
try {
  for (const [who, storageState] of people) {
    for (const view of ["flashcards", "questions"]) {
      for (const [size, viewport] of [["desktop", { width: 1280, height: 860 }], ["phone", { width: 390, height: 844 }]]) {
        const context = await browser.newContext({ viewport, storageState });
        await context.addInitScript(() => {
          window.__cls = 0;
          new PerformanceObserver((list) => {
            for (const e of list.getEntries()) if (!e.hadRecentInput) window.__cls += e.value;
          }).observe({ type: "layout-shift", buffered: true });
        });
        const page = await context.newPage();
        const errors = [];
        page.on("pageerror", (e) => errors.push(String(e)));
        await page.route(/features\/editor\/Editor\.tsx/, hold(1500));
        await page.route(/\/api\/study-sets\/[0-9a-f]{24}$/, hold(3000));
        await page.route(/\/api\/study-sets\/[0-9a-f]{24}\/(progress|reviewers|suggestions)$/, hold(3000));
        await page.goto(`${BASE}/study-sets/${SET}/edit?view=${view}`);
        await page.waitForTimeout(900);
        const during = await page.evaluate(() => ({
          loading: Boolean(document.querySelector("progress.sr-only:not([value])")),
          bars: Boolean(document.querySelector("header")),
          h1: document.querySelector("h1")?.getBoundingClientRect().top ?? null,
        }));
        const name = `editor-${who}-${view}-${size}`;
        await page.screenshot({ path: `${SHOTS}${name}-skeleton.png` });
        await page.waitForSelector("progress.sr-only:not([value])", { state: "detached", timeout: 20000 });
        await page.waitForTimeout(800);
        await page.screenshot({ path: `${SHOTS}${name}-loaded.png` });
        const after = await page.evaluate(() => ({ h1: document.querySelector("h1")?.getBoundingClientRect().top ?? null, cls: window.__cls }));
        const ok = during.loading && during.bars && after.cls < 0.01 && (during.h1 == null || Math.round(during.h1) === Math.round(after.h1 ?? -1)) && errors.length === 0;
        if (!ok) fails++;
        rows.push({ who, view, size, skeleton: during.loading ? "yes" : "NO", bars: during.bars ? "yes" : "NO", cls: after.cls.toFixed(3), h1: `${Math.round(during.h1 ?? -1)}→${Math.round(after.h1 ?? -1)}`, errors: errors.length });
        await context.close();
      }
    }
  }
} finally {
  await browser.close();
}
console.table(rows);
console.log(fails ? `${fails} FAILED` : "all ok");
if (fails) process.exitCode = 1;
