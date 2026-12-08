// A first visit to each screen with its own code held back 1.5 s, then its data held 1.5 s more: the route's skeleton
// must show at once (with the top bar), the screen's own skeleton takes over, then the content, and nothing moves on
// the way (Chrome's layout-shift entries, the h1's position). Signed in as Lee; desktop and phone. A table of what it
// saw; exit code 1 when a screen fails.
// Needs: a fresh seed; the API and the client's dev server (it holds each screen's module by its source path).
// Run from client/: node e2e/code-gap.mjs
import { BASE, SHOTS, launch, sessionOf } from "./lib.mjs";

const JS = "000000000000000000000b01";
const screens = [
  { name: "campus", path: "/", code: /features\/campus\/Campus\.tsx/, data: /\/api\/campus\?/ },
  { name: "report-card", path: "/report-card", code: /features\/report-card\/ReportCard\.tsx/, data: /\/api\/report-card\?/ },
  { name: "subjects", path: "/subjects", code: /features\/subjects\/Subjects\.tsx/, data: /\/api\/subjects\?/ },
  { name: "subject", path: "/subjects/Programming", code: /features\/subjects\/Subject\.tsx/, data: /\/api\/subjects\// },
  { name: "classroom", path: `/study-sets/${JS}`, code: /features\/classroom\/Classroom\.tsx/, data: /\/api\/study-sets\/[0-9a-f]{24}$/ },
  { name: "review", path: `/study-sets/${JS}/review`, code: /features\/classes\/ReviewClass\.tsx/, data: /\/api\/study-sets\/[0-9a-f]{24}$/ },
  { name: "quiz", path: `/study-sets/${JS}/quiz`, code: /features\/classes\/QuizClass\.tsx/, data: /\/api\/study-sets\/[0-9a-f]{24}$/ },
  { name: "profile", path: "/profile", code: /features\/profile\/Profile\.tsx/, data: /\/api\/users\/[^/]+\/cards/ },
  { name: "public-profile", path: "/profile/lee_learner", code: /features\/profile\/PublicProfile\.tsx/, data: /\/api\/users\/lee_learner$/ },
  { name: "privacy", path: "/privacy", code: /features\/legal\/Legal\.tsx/, data: /\/api\/never-asked$/ },
];
const hold = (ms) => async (route) => {
  await new Promise((r) => setTimeout(r, ms));
  await route.continue();
};

// The 2D campus: Chrome without WebGL, so the campus is the 2D page (the 3D one is campus-3d.mjs).
const browser = await launch({ webgl: false });
const storageState = await sessionOf(browser, "lee_learner");

let fails = 0;
const rows = [];
try {
  for (const s of screens) {
    for (const [tag, viewport] of [["desktop", { width: 1280, height: 860 }], ["phone", { width: 390, height: 844 }]]) {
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
      await page.route(s.code, hold(1500));
      await page.route(s.data, hold(3000));
      await page.goto(`${BASE}${s.path}`);
      await page.waitForTimeout(900); // the screen's code is still held
      const during = await page.evaluate(() => ({
        loading: Boolean(document.querySelector("progress.sr-only:not([value])")),
        bars: Boolean(document.querySelector("header")),
        h1: document.querySelector("h1")?.getBoundingClientRect().top ?? null,
      }));
      if (tag === "desktop") await page.screenshot({ path: `${SHOTS}codegap-${s.name}.png` });
      await page.waitForSelector("progress.sr-only:not([value])", { state: "detached", timeout: 20000 });
      await page.waitForTimeout(800);
      const after = await page.evaluate(() => ({ h1: document.querySelector("h1")?.getBoundingClientRect().top ?? null, cls: window.__cls }));
      const ok = during.loading && during.bars && after.cls < 0.01 && (during.h1 == null || during.h1 === after.h1) && errors.length === 0;
      if (!ok) fails++;
      rows.push({
        screen: s.name,
        size: tag,
        "skeleton while code loads": during.loading ? "yes" : "NO",
        "bars up": during.bars ? "yes" : "NO",
        cls: after.cls.toFixed(3),
        h1: during.h1 == null ? "(class)" : `${Math.round(during.h1)}→${Math.round(after.h1 ?? -1)}`,
        errors: errors.length,
      });
      await context.close();
    }
  }
} finally {
  await browser.close();
}
console.table(rows);
console.log(fails ? `${fails} FAILED` : "all ok");
if (fails) process.exitCode = 1;
