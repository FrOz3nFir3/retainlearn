// How far each screen moves when its skeleton is replaced by the content. Each page's data is held back 1.5 s so the
// skeleton shows; Chrome's layout-shift entries are summed (CLS: 0 is none, under 0.1 is "good"), the h1's position is
// compared, and both states are screenshotted. A table of what it saw; exit code 1 when a page logged errors.
// Needs: a fresh seed (then setup-paths.mjs for the path pages, else they're left out, and setup-stadium.mjs for the
// stadium's); the API and the client's dev server.
// Run from client/: node e2e/skeletons.mjs [label]   (label prefixes the screenshots, e.g. before / after; else "now")
// ONLY=classroom,quiz: just those pages. GUEST=1: as a guest (the class pages show a guest's note), else as Lee; with
// ONLY naming the pages a guest has (a guest's / is the home page, which has no skeleton).
// WEBGL=1: with WebGL (the stadium in 3D for Lee), else without (the 2D campus).
import { API, BASE, SHOTS, collectErrors, launch, reportErrors, sessionOf } from "./lib.mjs";

const label = process.argv[2] ?? "now";
const JS = "000000000000000000000b01";
const DELAY = 1500;
const ONLY = process.env.ONLY;
// Paths: the JavaScript path's id from the API (setup-paths.mjs makes it, after a fresh seed); none, no path pages.
const PATH = (await fetch(`${API}/paths?search=javascript`).then((r) => r.json()).catch(() => null))?.paths?.[0]?._id ?? null;
const allPages = [
  { name: "campus", path: "/", hold: /\/api\/campus\?/ },
  { name: "report-card", path: "/report-card", hold: /\/api\/report-card\?/ },
  { name: "classroom", path: `/study-sets/${JS}`, hold: /\/api\/study-sets\/[0-9a-f]{24}(\/progress)?$/ },
  { name: "class", path: `/study-sets/${JS}/review`, hold: /\/api\/study-sets\/[0-9a-f]{24}(\/progress)?$/ },
  { name: "quiz", path: `/study-sets/${JS}/quiz`, hold: /\/api\/study-sets\/[0-9a-f]{24}(\/progress)?$/ },
  { name: "subjects", path: "/subjects", hold: /\/api\/subjects\?/ },
  { name: "subject", path: "/subjects/Programming", hold: /\/api\/(subjects\/|campus\?|report-card\?)/ },
  // Your profile: its frame comes with the session; the sets you made and your campus (Display, your coach) are held.
  { name: "profile", path: "/profile", hold: /\/api\/(campus\?|users\/[^/]+\/cards)/ },
  ...(PATH
    ? [
        { name: "paths", path: "/paths", hold: /\/api\/paths(\?|$)/ },
        { name: "path", path: `/paths/${PATH}`, hold: /\/api\/paths\/[0-9a-f]{24}$/ },
        { name: "path-new", path: "/paths/new", hold: /\/api\/subjects\?/ },
        { name: "path-edit", path: `/paths/${PATH}/edit`, hold: /\/api\/paths\/[0-9a-f]{24}$/ },
      ]
    : []),
  // The stadium (after setup-stadium.mjs): the penalties' intro (before today's are taken), and a match dealt.
  { name: "penalties", path: "/stadium/penalties?subject=Programming&topic=JavaScript", hold: /\/api\/stadium\/penalties\?/ },
  { name: "match", path: "/stadium/match?subject=Programming&topic=JavaScript&bot=rookie&seed=skeleton", hold: /\/api\/stadium\/matches\?/ },
  { name: "training", path: "/stadium/training?subject=Programming&topic=JavaScript", hold: /\/api\/stadium\/training\?/ },
];

const pages = ONLY ? allPages.filter((p) => ONLY.split(",").includes(p.name)) : allPages; // ONLY=classroom,quiz
// The 2D campus: Chrome without WebGL, so the campus is the 2D page (the 3D one is campus-3d.mjs).
const browser = await launch({ webgl: Boolean(process.env.WEBGL) }); // WEBGL=1: with WebGL (the stadium in 3D for Lee)
const viewport = { width: 1280, height: 860 };
// GUEST=1: as a guest (the class pages show a guest's note), else signed in as Lee.
const storageState = process.env.GUEST ? undefined : await sessionOf(browser, "lee_learner");
const errors = [];

const rows = [];
try {
  for (const p of pages) {
    for (const size of [{ tag: "desktop", viewport }, { tag: "phone", viewport: { width: 390, height: 844 } }]) {
      const context = await browser.newContext({ viewport: size.viewport, storageState });
      await context.addInitScript(() => {
        window.__shifts = [];
        new PerformanceObserver((list) => {
          for (const e of list.getEntries()) {
            if (e.hadRecentInput) continue;
            window.__shifts.push({
              value: e.value,
              sources: (e.sources ?? []).map((s) => {
                const n = s.node;
                const what = n ? `${n.nodeName.toLowerCase()}${n.id ? "#" + n.id : ""}${typeof n.className === "string" && n.className ? "." + n.className.split(" ").slice(0, 3).join(".") : ""} "${(n.textContent ?? "").trim().slice(0, 30)}"` : "?";
                return `${what} y ${Math.round(s.previousRect.y)}→${Math.round(s.currentRect.y)} h ${Math.round(s.previousRect.height)}→${Math.round(s.currentRect.height)}`;
              }),
            });
          }
        }).observe({ type: "layout-shift", buffered: true });
      });
      const page = await context.newPage();
      collectErrors(page, { into: errors, tag: `${p.name} ${size.tag}` });
      await page.route(p.hold, async (route) => {
        await new Promise((r) => setTimeout(r, DELAY));
        await route.continue();
      });
      await page.goto(`${BASE}${p.path}`);
      await page.waitForSelector("progress.sr-only:not([value])", { timeout: 15000 }); // the skeleton's Loading
      await page.waitForTimeout(300);
      const before = await page.evaluate(() => document.querySelector("h1")?.getBoundingClientRect().top ?? null);
      await page.screenshot({ path: `${SHOTS}skel-${label}-${p.name}-${size.tag}-1.png` });
      await page.waitForSelector("progress.sr-only:not([value])", { state: "detached", timeout: 15000 });
      await page.waitForTimeout(800);
      const after = await page.evaluate(() => document.querySelector("h1")?.getBoundingClientRect().top ?? null);
      await page.screenshot({ path: `${SHOTS}skel-${label}-${p.name}-${size.tag}-2.png` });
      const shifts = await page.evaluate(() => window.__shifts);
      const cls = shifts.reduce((n, s) => n + s.value, 0);
      rows.push({ page: p.name, size: size.tag, cls: cls.toFixed(3), h1: before == null || after == null ? "no h1" : `${Math.round(before)}→${Math.round(after)}` });
      if (cls > 0) console.log(`  ${p.name} ${size.tag}: ${shifts.map((s) => `${s.value.toFixed(3)} [${s.sources.join(" | ")}]`).join("\n      ")}`);
      await context.close();
    }
  }
} finally {
  await browser.close();
}
console.table(rows);
reportErrors(errors);
