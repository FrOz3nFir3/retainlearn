// The 3D campus, as Lee:
// - the view: automatic is 2D with reduced motion and 3D without; the switch goes to the 2D map and back, kept;
// - the HUD: the switch, the map buttons, the slim timetable; the skeleton's HUD where the page's is;
// - each place's label is a link (keyboard and screen readers), and Enter on one goes in;
// - the coach walks over with news and talks; a tap on the ground walks you; WASD steers you;
// - the clock tower's toast; Start walks you to the building, then the class opens; the day's timetable done rings
//   the bell; a lost canvas falls back to the 2D map, with Try 3D again; a phone.
// Needs: a fresh seed (the check finishes the day's timetable), then setup-campus.mjs Programming Biology; the API and
// the client's dev server. WebGL.
// Run from client/: node e2e/campus-3d.mjs
import { API, BASE, SHOTS, check, collectErrors, finish, launch, signIn, stopped } from "./lib.mjs";

const browser = await launch({ webgl: true });
// Lee signs in once; the CSRF token from the answer lets this check change the view setting as the app does.
const lee = await browser.newContext();
const api = await lee.newPage();
await api.goto(`${BASE}/privacy`);
const csrf = await signIn(api, "lee_learner");
const session = await lee.storageState();
const setView = (view3d) =>
  api.evaluate(
    async ([API, v, token]) =>
      (await fetch(`${API}/campus/settings?tz=UTC`, { method: "PATCH", credentials: "include", headers: { "Content-Type": "application/json", "X-CSRF-Token": token }, body: JSON.stringify({ view3d: v }) })).status,
    [API, view3d, csrf],
  );
// The coach with news again: today's headline not heard yet, and no "Later" today.
const freshNews = () =>
  api.evaluate(
    async ([API, token]) =>
      (await fetch(`${API}/campus/coach?tz=UTC`, { method: "PATCH", credentials: "include", headers: { "Content-Type": "application/json", "X-CSRF-Token": token }, body: JSON.stringify({ heard: "2000-01-01|old", quiet: "2000-01-01", toured: true }) })).status,
    [API, csrf],
  );
async function open({ width = 1280, height = 820, mobile = false, reducedMotion = "no-preference" } = {}) {
  const context = await browser.newContext({ viewport: { width, height }, isMobile: mobile, hasTouch: mobile, deviceScaleFactor: mobile ? 2 : 1, storageState: session, reducedMotion });
  const page = await context.newPage();
  return { context, page, errors: collectErrors(page) };
}
// Where a point of the world is on screen (the dev build's camera).
const onScreen = (page, [x, y, z]) =>
  page.evaluate(
    ([x, y, z]) => {
      const cam = window.__camera;
      const v = new cam.position.constructor(x, y, z).project(cam);
      const r = document.querySelector("canvas").getBoundingClientRect();
      return { x: r.left + ((v.x + 1) / 2) * r.width, y: r.top + ((1 - v.y) / 2) * r.height };
    },
    [x, y, z],
  );
const youAt = (page) =>
  page.evaluate(() => {
    let p = null;
    window.__scene.traverse((o) => o.name === "you" && (p = { x: o.position.x, z: o.position.z }));
    return p;
  });
const dist = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
const rect = (loc) => loc.evaluate((e) => (({ top, left, width, height }) => ({ top: Math.round(top), left: Math.round(left), width: Math.round(width), height: Math.round(height) }))(e.getBoundingClientRect()));
const quiet = async (page) => {
  // The coach's talk, if it's up: Later (no coming over again today).
  const talk = page.locator("dialog[open]");
  if (await talk.count()) await talk.getByRole("button", { name: "Later" }).click();
};

try {
  // ---- The view: automatic ----
  check((await setView(null)) === 200, "the view set back to automatic");
  {
    const { context, page, errors } = await open({ reducedMotion: "reduce" });
    await page.goto(`${BASE}/`);
    await page.getByRole("heading", { level: 1, name: "Your campus" }).waitFor({ timeout: 20000 });
    check((await page.locator("canvas").count()) === 0, "automatic, with reduced motion: the 2D campus");
    check(await page.getByRole("group", { name: "Campus view" }).getByRole("radio", { name: "2D map" }).isChecked(), "its switch says 2D map");
    check(errors.length === 0, `no errors (${errors.join(" | ")})`);
    await context.close();
  }

  // ---- 3D: the HUD, the labels, the coach, walking ----
  check((await freshNews()) === 200, "the coach has news again (the 2D visit heard it)");
  const { context, page, errors } = await open();
  // The skeleton's HUD, with the campus's data held back, then the page's.
  await page.route(/\/api\/campus\?/, async (route) => {
    await new Promise((r) => setTimeout(r, 1500));
    await route.continue();
  });
  await page.goto(`${BASE}/`);
  await page.locator(".campus-world progress").first().waitFor({ timeout: 15000 });
  const skelSwitch = await rect(page.locator(".campus-world fieldset").first());
  const skelBar = await rect(page.locator(".campus-world section").first());
  await page.screenshot({ path: `${SHOTS}campus3d-skeleton.png` });
  await page.locator("canvas").waitFor({ timeout: 30000 });
  await page.unroute(/\/api\/campus\?/);
  await page.waitForTimeout(1500);
  check(JSON.stringify(await rect(page.getByRole("group", { name: "Campus view" }))) === JSON.stringify(skelSwitch), `the switch where the skeleton had it ${JSON.stringify(skelSwitch)}`);
  const bar = await rect(page.getByRole("region", { name: "Today's timetable" }).or(page.locator("section[aria-labelledby=timetable-title]")).first());
  check(bar.left === skelBar.left && bar.top + bar.height === skelBar.top + skelBar.height, `the slim timetable where the skeleton had it (${JSON.stringify(skelBar)} → ${JSON.stringify(bar)})`);

  check((await page.getByRole("heading", { level: 1, name: "Your campus" }).count()) === 1, "one h1, Your campus");
  check(await page.getByRole("group", { name: "Campus view" }).getByRole("radio", { name: "3D" }).isChecked(), "automatic, with motion: 3D");
  check((await page.getByRole("group", { name: "Map" }).getByRole("button").count()) === 5, "the map's five buttons");
  check((await page.locator("section[aria-labelledby=timetable-title]").count()) === 1, "the slim timetable");
  const places = page.getByRole("group", { name: "Places on your campus" });
  const prog = places.getByRole("link", { name: /^Programming(, .+)?$/ });
  check((await prog.getAttribute("href")) === "/subjects/Programming", "Programming's label is its link");
  check((await places.getByRole("link", { name: "Report card" }).getAttribute("href")) === "/report-card", "the report card's label is its link");
  check((await places.getByRole("link", { name: "Add a subject" }).getAttribute("href")) === "/subjects?add=1", "the free plot's label adds a subject, its form open");

  // The coach comes over with today's news and talks.
  const talk = page.locator("dialog[open]");
  try {
    await talk.getByRole("heading", { name: /^Coach \w+$/ }).waitFor({ timeout: 20000 });
    check(true, "the coach walks over with news, and talks");
    const coach = await page.evaluate(() => {
      let c = null;
      window.__scene.traverse((o) => o.name === "coach" && (c = { x: o.position.x, z: o.position.z }));
      return c;
    });
    const me = await youAt(page);
    check(dist(coach, me) < 4, `beside you as they talk (${dist(coach, me).toFixed(1)} m)`);
    await page.waitForTimeout(2000); // the camera eases in
    await page.screenshot({ path: `${SHOTS}campus3d-coach.png` });
    const closeUp = await page.evaluate(() => window.__camera.position.y);
    await quiet(page);
    await page.waitForTimeout(2500);
    const back = await page.evaluate(() => window.__camera.position.y);
    check(closeUp < 30 && back > 50, `the camera closes in for the talk, and goes back to your view after (${closeUp.toFixed(0)} → ${back.toFixed(0)} m up)`);
  } catch {
    check(false, "the coach walks over with news, and talks");
  }

  // Map buttons: zoom in brings the camera closer.
  const camDist = () => page.evaluate(() => window.__camera.position.length());
  const far = await camDist();
  await page.getByRole("button", { name: "Zoom in" }).click();
  await page.waitForTimeout(1500);
  check((await camDist()) < far - 5, "Zoom in brings the camera closer");
  await page.getByRole("button", { name: "Show the whole campus" }).click();
  await page.waitForTimeout(1500);

  // The clock chip: your time, and the sky, kept on the account.
  const chip = page.getByRole("button", { name: /on your campus: the sky$/ });
  check(await chip.isVisible(), "the clock chip in the top bar, on the 3D campus");
  await chip.click();
  await page.getByRole("menuitemradio", { name: /Always night/ }).click();
  await page.waitForTimeout(2500); // the sky eases over
  await page.screenshot({ path: `${SHOTS}campus3d-night.png` });
  check(/night on your campus/.test((await chip.getAttribute("aria-label")) ?? ""), "Always night: the chip says night");
  await chip.click();
  await page.getByRole("menuitemradio", { name: /Follow my time/ }).click();
  await page.waitForTimeout(500);

  // A tap on the ground walks you there.
  const before = await youAt(page);
  const spot = await onScreen(page, [before.x + 8, 0, before.z + 10]);
  await page.mouse.click(spot.x, spot.y);
  await page.waitForTimeout(2500);
  const after = await youAt(page);
  check(dist(before, after) > 6, `a tap on the ground walks you (${dist(before, after).toFixed(1)} m)`);

  // WASD steers you, while nothing on the page has focus.
  await page.evaluate(() => document.activeElement?.blur());
  const s0 = await youAt(page);
  await page.keyboard.down("w");
  await page.waitForTimeout(700);
  await page.keyboard.up("w");
  const s1 = await youAt(page);
  check(dist(s0, s1) > 2, `W walks you forward (${dist(s0, s1).toFixed(1)} m)`);

  // The clock tower: where the bell stands, in a toast.
  const tower = await onScreen(page, [0, 6, 0]);
  await page.mouse.click(tower.x, tower.y);
  const toast = page.locator(".kit-toast:popover-open");
  await toast.waitFor({ timeout: 5000 }).catch(() => {});
  check((await toast.count()) === 1 && /bell rings/.test(await toast.innerText()), "a tap on the clock tower: a toast says where the bell stands");
  check((await page.getByRole("region", { name: "Notifications" }).count()) === 1, "toasts come in their region");

  // Enter on a place's label goes in.
  await prog.focus();
  await page.waitForTimeout(800);
  await page.keyboard.press("Enter");
  await page.waitForURL(/\/subjects\/Programming$/, { timeout: 10000 });
  check(true, "Enter on Programming's label opens its page");
  await page.goBack();
  await page.locator("canvas").waitFor({ timeout: 20000 });
  await page.waitForTimeout(1500);
  check(true, "back on the 3D campus");

  // The coach's "Let's go": you walk to the class's building first, as Start does, then the class opens.
  check((await freshNews()) === 200, "the coach has news again");
  await page.reload();
  await page.locator("canvas").waitFor({ timeout: 20000 });
  const letsGo = page.locator("dialog[open]").getByRole("button", { name: /^(Let's go|Ease back in|Carry on)$/ });
  await letsGo.waitFor({ timeout: 20000 });
  await letsGo.click();
  await page.waitForTimeout(300);
  check(new URL(page.url()).pathname === "/", "the coach's Let's go: you walk over first (still on the campus)");
  await page.waitForURL(/\/study-sets\/[0-9a-f]{24}\/(review|quiz|review-missed|retry-missed)/, { timeout: 20000 });
  check(true, "then the class opens");
  await page.goto(`${BASE}/`);
  await page.locator("canvas").waitFor({ timeout: 20000 });
  await quiet(page);

  // Start: you walk to the building, then the class opens.
  await page.locator("section[aria-labelledby=timetable-title]").getByRole("link", { name: /Start|Go again/ }).click();
  await page.waitForURL(/\/study-sets\/[0-9a-f]{24}\/(review|quiz|review-missed|retry-missed)/, { timeout: 20000 });
  check(true, "Start walks you over, then opens the class");

  // Through the class, then back to the campus: its building sparkles; the day's timetable done rings the bell and puts
  // up the fountain.
  for (let i = 0; i < 80; i++) {
    if (await page.getByRole("link", { name: "Back to campus" }).count()) break;
    const show = page.getByRole("button", { name: /^(Show answer|Reveal|Show the answer)/ });
    if (await show.count()) await show.first().click();
    const rate = page.getByRole("button", { name: /^(Perfect|Knew it|Next flashcard|Next question|See results|Finish)/ });
    if (await rate.count()) await rate.first().click();
    else {
      const option = page.locator(".grid button").first();
      if (await option.count()) await option.click();
    }
    await page.waitForTimeout(250);
  }
  await page.getByRole("link", { name: "Back to campus" }).click();
  await page.locator("canvas").waitFor({ timeout: 20000 });
  await page.waitForTimeout(900);
  const sparks = await page.evaluate(() => {
    let n = 0;
    window.__scene.traverse((o) => o.geometry?.type === "OctahedronGeometry" && n++);
    return n;
  });
  check(sparks >= 20, `back from a finished class: its building sparkles (${sparks})`);
  await quiet(page);
  const bell = page.locator(".kit-toast:popover-open").filter({ hasText: "the bell rings" });
  await bell.waitFor({ timeout: 8000 }).catch(() => {});
  check((await bell.count()) === 1, "the day's timetable done: the bell rings (a toast)");
  const fountain = await page.evaluate(() => {
    let found = false;
    window.__scene.traverse((o) => o.geometry?.type === "ConeGeometry" && o.material?.transparent && (found = true));
    return found;
  });
  check(fountain, "and the fountain is up on the quad");
  await page.screenshot({ path: `${SHOTS}campus3d-after-class.png` });
  await page.reload();
  await page.locator("canvas").waitFor({ timeout: 20000 });
  await page.waitForTimeout(900);
  const sparksAgain = await page.evaluate(() => {
    let n = 0;
    window.__scene.traverse((o) => o.geometry?.type === "OctahedronGeometry" && n++);
    return n;
  });
  check(sparksAgain === 0, "a reload doesn't sparkle again");

  // The switch: the 2D map, kept on the account, and back.
  await page.getByRole("group", { name: "Campus view" }).getByText("2D map").click();
  await page.getByRole("heading", { level: 2, name: /Your subjects|Today's timetable/ }).first().waitFor({ timeout: 10000 });
  check((await page.locator("canvas").count()) === 0, "the switch: the 2D map");
  // Reloaded with the campus's data held back: the 2D skeleton, with the switch where the page has it.
  await page.route(/\/api\/campus\?/, async (route) => {
    await new Promise((r) => setTimeout(r, 1500));
    await route.continue();
  });
  await page.reload();
  await page.locator("main progress.sr-only:not([value])").first().waitFor({ timeout: 15000 });
  const skel2d = { h1: await rect(page.getByRole("heading", { level: 1 })), view: await rect(page.locator("main fieldset").first()) };
  await page.locator("main progress.sr-only:not([value])").first().waitFor({ state: "detached", timeout: 15000 });
  await page.unroute(/\/api\/campus\?/);
  const page2d = { h1: await rect(page.getByRole("heading", { level: 1 })), view: await rect(page.getByRole("group", { name: "Campus view" })) };
  check(JSON.stringify(skel2d) === JSON.stringify(page2d), `the 2D skeleton: its title and switch where the page has them (${JSON.stringify(skel2d)} → ${JSON.stringify(page2d)})`);
  check((await page.locator("canvas").count()) === 0 && (await page.getByRole("radio", { name: "2D map" }).isChecked()), "kept: still the 2D map after a reload");
  await page.getByRole("group", { name: "Campus view" }).getByText("3D").click();
  await page.locator("canvas").waitFor({ timeout: 20000 });
  check(true, "and back to 3D");
  check((await page.getByRole("button", { name: /on your campus: the sky$/ }).count()) === 1, "the clock chip is back with 3D");

  // The GPU giving the canvas up: the 2D map, offering 3D again.
  await page.waitForTimeout(1500);
  await page.evaluate(() => window.__gl.getContext().getExtension("WEBGL_lose_context")?.loseContext());
  const again = page.getByRole("button", { name: "Try 3D again" });
  await again.waitFor({ timeout: 10000 }).catch(() => {});
  check((await again.count()) === 1 && (await page.locator("canvas").count()) === 0, "a lost canvas: the 2D map, with Try 3D again");
  await again.click();
  await page.locator("canvas").waitFor({ timeout: 20000 });
  check(true, "Try 3D again: 3D");
  check(errors.length === 0, `no errors (${errors.join(" | ")})`);
  await context.close();

  // ---- A phone ----
  const phone = await open({ width: 390, height: 844, mobile: true });
  await phone.page.goto(`${BASE}/`);
  await phone.page.locator("canvas").waitFor({ timeout: 30000 });
  await phone.page.waitForTimeout(2500);
  await quiet(phone.page);
  await phone.page.screenshot({ path: `${SHOTS}campus3d-phone.png` });
  check(!(await phone.page.getByRole("group", { name: "Map" }).isVisible()), "a phone: no map buttons (pinch and turn instead)");
  check(await phone.page.locator("section[aria-labelledby=timetable-title]").isVisible(), "a phone: the slim timetable");
  check(phone.errors.length === 0, `a phone: no errors (${phone.errors.join(" | ")})`);
  await phone.context.close();
} catch (error) {
  stopped(error);
} finally {
  await setView(null).catch(() => {});
  await browser.close();
}
finish();
