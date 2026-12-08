// The 3D campus's world stays alive behind the pages over it (D-20), as Lee:
// - signed out (crawlers too), a subject's page is the 2D page, and asks for no campus;
// - the same canvas from the campus into a building, a classroom, back out, and the subjects list;
// - the lobby panel, its rooms as links, "+ New study set" opening the form, the classroom over its room, Back;
// - both panels' skeletons where the panels come;
// - the lift, with more sets than a page;
// - a subject off your campus: its list, a wide panel over the same world, its note, its set's classroom over the
//   campus; the list's and a classroom's frames at once when opened straight from their addresses; "Add to my campus"
//   from the list putting up its building, the lobby.
// Needs: a fresh seed, then setup-campus.mjs Programming Biology; the API and the client's dev server. WebGL.
// Run from client/: node e2e/campus-3d-inside.mjs
import { API, BASE, SHOTS, check, collectErrors, finish, launch, signIn, stopped } from "./lib.mjs";

const browser = await launch({ webgl: true });
const lee = await browser.newContext();
const api = await lee.newPage();
await api.goto(`${BASE}/privacy`);
const csrf = await signIn(api, "lee_learner");
const session = await lee.storageState();
const call = (method, path, body) =>
  api.evaluate(
    async ([API, method, path, body, token]) => (await fetch(`${API}${path}`, { method, credentials: "include", headers: { "Content-Type": "application/json", "X-CSRF-Token": token }, body: body ? JSON.stringify(body) : undefined })).status,
    [API, method, path, body, csrf],
  );
async function open({ width = 1280, height = 820, signedIn = true } = {}) {
  const context = await browser.newContext({ viewport: { width, height }, storageState: signedIn ? session : undefined });
  await context.addInitScript(() => {
    window.__shifts = 0;
    new PerformanceObserver((list) => {
      for (const e of list.getEntries()) if (!e.hadRecentInput) window.__shifts += e.value;
    }).observe({ type: "layout-shift", buffered: true });
  });
  const page = await context.newPage();
  return { context, page, errors: collectErrors(page) };
}
// The coach, when they have news, walks over and talks (a modal): Later, once they do (or after a few seconds of nothing).
const later = async (page) => {
  const talk = page.locator("dialog[open]");
  await talk.waitFor({ timeout: 9000 }).catch(() => {});
  await talk.getByRole("button", { name: "Later" }).click({ timeout: 1500 }).catch(() => {});
};
const kept = (page) => page.evaluate(() => document.querySelector("canvas")?.dataset.kept === "yes");
const panelRect = (page) =>
  page.evaluate(() => {
    const el = document.querySelector("main .panel.fixed");
    if (!el) return null;
    const { top, left, width } = el.getBoundingClientRect();
    return { top: Math.round(top), left: Math.round(left), width: Math.round(width) };
  });
const places = (page) => page.getByRole("group", { name: "Places on your campus" });

try {
  // ---- Signed out: the 2D pages, for visitors and crawlers ----
  {
    const { context, page, errors: visitorErrors } = await open({ signedIn: false });
    const asked = [];
    page.on("request", (r) => /\/api\/(campus|report-card)\b/.test(r.url()) && asked.push(new URL(r.url()).pathname));
    await page.goto(`${BASE}/subjects/Programming`);
    await page.getByRole("heading", { level: 1, name: "Programming" }).waitFor({ timeout: 20000 });
    await page.waitForTimeout(1000);
    check((await page.locator("canvas").count()) === 0 && (await page.getByRole("link", { name: "Fundamentals" }).count()) === 1, "signed out: a subject's 2D page, its sets as cards (what crawlers see)");
    check(asked.length === 0, `and it asks the API for no campus or report card, a visitor having none (${asked.join(", ")})`);
    check(visitorErrors.length === 0, `no errors for a visitor (${visitorErrors.join(" | ")})`);
    await context.close();
  }

  const { context, page, errors } = await open();
  await page.goto(`${BASE}/`);
  await page.locator("canvas").waitFor({ timeout: 30000 });
  await page.waitForTimeout(2000);
  await later(page);
  await page.evaluate(() => (document.querySelector("canvas").dataset.kept = "yes"));

  // ---- Into a building ----
  await places(page).getByRole("link", { name: /^Programming/ }).focus();
  await page.keyboard.press("Enter");
  await page.waitForURL(/\/subjects\/Programming$/, { timeout: 10000 });
  await page.getByRole("heading", { level: 1, name: "Programming" }).waitFor({ timeout: 10000 });
  await page.waitForTimeout(2500);
  check(await kept(page), "into a building: the same world (no reload)");
  check(!!(await panelRect(page)), "the subject's page is the lobby, a panel over the world");
  const room = places(page).getByRole("link", { name: /^Fundamentals: / });
  const roomHref = await room.getAttribute("href");
  check(/^\/study-sets\/[0-9a-f]{24}$/.test(roomHref ?? ""), `a classroom's label is its link (${roomHref})`);
  check((await places(page).getByRole("link", { name: "+ New study set" }).getAttribute("href")) === "/subjects/Programming?new=1", "the new set's room links to the form");
  check((await page.getByRole("button", { name: "New study set" }).count()) === 0, "the lobby leaves out its New study set button while the room's on show");
  await page.screenshot({ path: `${SHOTS}inside-lobby.png` });

  // "+ New study set": the form, and the address loses its flag.
  await places(page).getByRole("link", { name: "+ New study set" }).focus();
  await page.keyboard.press("Enter");
  const form = page.locator("dialog[open]");
  await form.waitFor({ timeout: 5000 }).catch(() => {});
  check((await form.count()) === 1 && /\/subjects\/Programming$/.test(page.url()), "the new set's room opens the form (and the address loses ?new=1)");
  await page.keyboard.press("Escape");
  await form.waitFor({ state: "detached", timeout: 5000 }).catch(() => {});

  // ---- A classroom over its room ----
  await room.focus();
  await page.keyboard.press("Enter");
  await page.waitForURL(/\/study-sets\/[0-9a-f]{24}$/, { timeout: 10000 });
  await page.getByRole("heading", { level: 1, name: "Fundamentals" }).waitFor({ timeout: 10000 });
  await page.waitForTimeout(2000);
  check(await kept(page), "into a classroom: the same world");
  const side = await panelRect(page);
  check(!!side && side.left > 600, `the classroom is the side panel over its room (${JSON.stringify(side)})`);
  await page.screenshot({ path: `${SHOTS}inside-room.png` });
  await page.getByRole("button", { name: "Back" }).first().click();
  await page.waitForURL(/\/subjects\/Programming$/, { timeout: 10000 });
  check(await kept(page), "Back: the building again, the same world");
  await page.getByRole("button", { name: "Back" }).first().click();
  await page.waitForURL(`${BASE}/`, { timeout: 10000 });
  await page.locator("section[aria-labelledby=timetable-title]").waitFor({ timeout: 10000 });
  check(await kept(page), "Back again: the campus, its HUD back, the same world");

  // ---- The subjects list over the campus ----
  await page.getByRole("navigation", { name: "Main" }).first().getByRole("link", { name: "Subjects" }).click();
  await page.getByRole("heading", { level: 1, name: "Subjects" }).waitFor({ timeout: 10000 });
  check((await kept(page)) && !!(await panelRect(page)), "the subjects list: a panel over the same world");

  // A reload inside a building: this browser's copies (the last view, the campus's subjects) give the lobby's frame at
  // once, before the campus's data arrives.
  await page.route(/\/api\/campus\?/, async (route) => {
    await new Promise((r) => setTimeout(r, 1500));
    await route.continue().catch(() => {});
  });
  await page.goto(`${BASE}/subjects/Programming`);
  await page.locator("main progress.sr-only:not([value])").first().waitFor({ timeout: 15000 });
  const early = await panelRect(page);
  await page.locator("main progress.sr-only:not([value])").first().waitFor({ state: "detached", timeout: 15000 });
  await page.waitForTimeout(600);
  await page.unroute(/\/api\/campus\?/);
  const late = await panelRect(page);
  check(!!early && JSON.stringify(early) === JSON.stringify(late), `a reload inside a building: the lobby's frame at once, where the lobby comes (${JSON.stringify(early)} → ${JSON.stringify(late)})`);

  // ---- The panels' skeletons, where the panels come (going in from the campus, nothing cached: a fresh browser) ----
  {
    const fresh = await open();
    const p = fresh.page;
    const hold = (pattern) =>
      p.route(pattern, async (route) => {
        await new Promise((r) => setTimeout(r, 1500));
        await route.continue().catch(() => {});
      });
    await p.goto(`${BASE}/`);
    await p.locator("canvas").waitFor({ timeout: 30000 });
    await later(p);
    await hold(/\/api\/subjects\/Programming/);
    await places(p).getByRole("link", { name: /^Programming/ }).focus();
    await p.keyboard.press("Enter");
    await p.locator("main progress.sr-only:not([value])").first().waitFor({ timeout: 15000 });
    const lobbySkeleton = await panelRect(p);
    await p.getByRole("heading", { level: 1, name: "Programming" }).waitFor({ timeout: 15000 });
    await p.waitForTimeout(600);
    const lobbyPanel = await panelRect(p);
    check(!!lobbySkeleton && JSON.stringify(lobbySkeleton) === JSON.stringify(lobbyPanel), `the lobby's skeleton is where the lobby comes (${JSON.stringify(lobbySkeleton)} → ${JSON.stringify(lobbyPanel)})`);
    await hold(/\/api\/study-sets\/[0-9a-f]{24}(\/progress)?$/);
    await p.waitForTimeout(1500);
    await places(p).getByRole("link", { name: /^Fundamentals: / }).focus();
    await p.keyboard.press("Enter");
    await p.locator("main progress.sr-only:not([value])").first().waitFor({ timeout: 15000 });
    const roomSkeleton = await panelRect(p);
    await p.getByRole("heading", { level: 1, name: "Fundamentals" }).waitFor({ timeout: 15000 });
    await p.waitForTimeout(600);
    const roomPanel = await panelRect(p);
    check(!!roomSkeleton && JSON.stringify(roomSkeleton) === JSON.stringify(roomPanel), `the classroom's skeleton is where its panel comes (${JSON.stringify(roomSkeleton)} → ${JSON.stringify(roomPanel)})`);
    const shifted = await p.evaluate(() => window.__shifts);
    check(shifted < 0.01, `nothing shifted on the way (${shifted.toFixed(3)})`);
    check(fresh.errors.length === 0, `no errors (${fresh.errors.join(" | ")})`);
    await fresh.context.close();
  }

  // ---- The lift: more sets than a page ----
  let made = 0;
  for (let i = 1; i <= 10; i++) if ((await call("POST", "/study-sets", { topic: "Lift", subtopic: `Lift test ${i}`, category: "Programming" })) < 300) made++;
  check(made === 10, `ten more sets in Programming (${made})`);
  await page.goto(`${BASE}/subjects/Programming`);
  await page.getByRole("heading", { level: 1, name: "Programming" }).waitFor({ timeout: 15000 });
  const lift = page.getByRole("group", { name: "Lift" });
  await lift.waitFor({ timeout: 10000 });
  check(await lift.getByRole("button", { name: "Down a page of floors" }).isDisabled(), "the lift: on the first page, no way down");
  await page.waitForTimeout(1500);
  check((await places(page).getByRole("link", { name: /: / }).count()) === 9 && (await places(page).getByRole("link", { name: "+ New study set" }).count()) === 0, "nine classrooms on the first page, no room for a new one");
  await lift.getByRole("button", { name: "Up a page of floors" }).click();
  await page.waitForURL(/[?&]page=2/, { timeout: 5000 });
  await page.waitForTimeout(2000);
  check((await places(page).getByRole("link", { name: /: / }).count()) === 2 && (await places(page).getByRole("link", { name: "+ New study set" }).count()) === 1, "up the lift: page 2, the last two sets and the new set's room");
  check((await page.getByText(/^Floors 4–4\. The lift shows the next 9 study sets\.$/).count()) === 1, "the lobby names the floors on show");
  await page.screenshot({ path: `${SHOTS}inside-lift.png` });

  // ---- A subject off your campus: its list over the same world, as the prototype's (no building to go into) ----
  check((await call("DELETE", "/campus/subjects/Biology")) < 300, "Biology off the campus (not started)");
  const hold = async (route) => {
    await new Promise((r) => setTimeout(r, 1500));
    await route.continue().catch(() => {});
  };
  const keep = async () => {
    await page.locator("canvas").waitFor({ timeout: 30000 });
    await page.waitForTimeout(1500);
    await page.evaluate(() => (document.querySelector("canvas").dataset.kept = "yes"));
  };
  await page.goto(`${BASE}/subjects`); // a fresh load: this tab's copy of the campus still has Biology
  await page.getByRole("heading", { level: 1, name: "Subjects" }).waitFor({ timeout: 15000 });
  await keep();
  await page.locator('main a[href="/subjects/Biology"]').first().click();
  await page.waitForURL(/\/subjects\/Biology$/, { timeout: 10000 });
  await page.getByRole("heading", { level: 1, name: "Biology" }).waitFor({ timeout: 15000 });
  await page.waitForTimeout(1500);
  const list = await panelRect(page);
  check((await kept(page)) && !!list && list.left < 100 && list.width > 600, `a subject off your campus: its list, a wide panel over the same world (${JSON.stringify(list)})`);
  check((await places(page).getByRole("link", { name: /^Programming/ }).count()) === 1, "the campus behind it, no building opened (it has none)");
  check((await page.getByText(/isn.t on your campus yet, so it shows as a list/).count()) === 1, "and its note says why, as the prototype's did");
  await page.screenshot({ path: `${SHOTS}inside-offcampus.png` });
  const bioSet = page.getByRole("link", { name: "Basics", exact: true });
  const bioHref = await bioSet.getAttribute("href").catch(() => null);
  check(!!bioHref, `the list links to its study set (${bioHref})`);
  await bioSet.click();
  await page.waitForURL(/\/study-sets\/[0-9a-f]{24}$/, { timeout: 10000 });
  await page.locator("main h1").first().waitFor({ timeout: 15000 });
  await page.waitForTimeout(1500);
  const bioRoom = await panelRect(page);
  check((await kept(page)) && !!bioRoom && bioRoom.left > 600, `its study set's classroom: the side panel over the campus, the same world (${JSON.stringify(bioRoom)})`);
  await page.getByRole("button", { name: "Back" }).first().click();
  await page.waitForURL(/\/subjects\/Biology$/, { timeout: 10000 });
  await page.getByRole("heading", { level: 1, name: "Biology" }).waitFor({ timeout: 10000 });
  check((await kept(page)) && JSON.stringify(await panelRect(page)) === JSON.stringify(list), "Back: its list again, the same world");

  // On a phone, the list fills the screen between the top bar and the tab bar.
  {
    const phone = await open({ width: 390, height: 844 });
    await phone.page.goto(`${BASE}/subjects/Biology`);
    await phone.page.getByRole("heading", { level: 1, name: "Biology" }).waitFor({ timeout: 20000 });
    await phone.page.waitForTimeout(2500);
    const box = await phone.page.evaluate(() => {
      const el = document.querySelector("main .panel.fixed");
      const bar = document.querySelector("nav.kit-tab-bar");
      if (!el || !bar) return null;
      const r = el.getBoundingClientRect();
      return { top: Math.round(r.top), bottom: Math.round(r.bottom), left: Math.round(r.left), right: Math.round(r.right), barTop: Math.round(bar.getBoundingClientRect().top) };
    });
    check(!!box && box.left >= 12 && box.right <= 378 && box.bottom <= box.barTop, `on a phone: the list panel clear of the tab bar (${JSON.stringify(box)})`);
    await phone.page.screenshot({ path: `${SHOTS}inside-offcampus-phone.png` });
    check(phone.errors.length === 0, `no errors on the phone (${phone.errors.join(" | ")})`);
    await phone.context.close();
  }

  // Opened straight from their addresses (this browser's copies kept): the list's frame, and a classroom's, at once.
  await page.route(/\/api\/campus\?/, hold);
  await page.goto(`${BASE}/subjects/Biology`);
  await page.locator("main progress.sr-only:not([value])").first().waitFor({ timeout: 15000 });
  const listEarly = await panelRect(page);
  await page.locator("main progress.sr-only:not([value])").first().waitFor({ state: "detached", timeout: 15000 });
  await page.waitForTimeout(600);
  const listLate = await panelRect(page);
  check(!!listEarly && JSON.stringify(listEarly) === JSON.stringify(listLate), `a reload there: the list's frame at once, where the list comes (${JSON.stringify(listEarly)} → ${JSON.stringify(listLate)})`);
  await page.goto(`${BASE}${roomHref}`);
  await page.locator("main progress.sr-only:not([value])").first().waitFor({ timeout: 15000 });
  const roomEarly = await panelRect(page);
  await page.getByRole("heading", { level: 1, name: "Fundamentals" }).waitFor({ timeout: 15000 });
  await page.waitForTimeout(600);
  const roomLate = await panelRect(page);
  await page.unroute(/\/api\/campus\?/);
  check(!!roomEarly && roomEarly.left > 600 && JSON.stringify(roomEarly) === JSON.stringify(roomLate), `a classroom opened straight from its address: its panel's frame at once (${JSON.stringify(roomEarly)} → ${JSON.stringify(roomLate)})`);

  // "Add to my campus" from the list: its building goes up, and you're inside it, the lobby.
  await page.goto(`${BASE}/subjects/Biology`);
  await page.getByRole("heading", { level: 1, name: "Biology" }).waitFor({ timeout: 15000 });
  await keep();
  await page.locator("main").getByRole("button", { name: "Add to my campus" }).click();
  await page.getByText("Biology is on your campus now.").waitFor({ timeout: 10000 });
  await page.waitForTimeout(3000);
  const lobbyNow = await panelRect(page);
  check((await kept(page)) && !!lobbyNow && lobbyNow.width === 340, `Add to my campus, from its list: its building goes up and you're inside, the lobby (${JSON.stringify(lobbyNow)})`);
  check((await places(page).getByRole("link", { name: /: / }).count()) >= 1 && (await page.getByText(/isn.t on your campus yet/).count()) === 0, "its classrooms on show, and the note gone");
  await page.screenshot({ path: `${SHOTS}inside-offcampus-added.png` });
  check(errors.length === 0, `no errors (${errors.join(" | ")})`);
  await context.close();
} catch (error) {
  stopped(error);
} finally {
  await browser.close();
}
finish();
