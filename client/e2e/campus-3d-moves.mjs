// The 3D campus's moves, as Lee with WebGL (the scene's handles are dev-only):
// - the timetable's match period: Start walks you to the stadium's door, then opens it;
// - a tap on the ground while a page covers the world walks nobody, and the page stays;
// - a building double-clicked: straight in, no walk;
// - a page that doesn't exist: a card over the campus, the world still there.
// Screenshots in shots/.
// Needs: a fresh seed, then setup-stadium.mjs and setup-campus.mjs Programming; the API and the client's dev server.
// WebGL.
// Run from client/: node e2e/campus-3d-moves.mjs
import { BASE, SHOTS, apiAs, check, collectErrors, finish, launch, sessionOf, stopped } from "./lib.mjs";

// Lee's campus in 3D (left to the device, it depends on how fast it is).
const leeApi = await apiAs("lee_learner");
const view3d = await leeApi("/campus/settings?tz=UTC", { method: "PATCH", body: JSON.stringify({ view3d: true }) });
if (view3d.status !== 200) throw new Error(`setting 3D: ${view3d.status}`);
const DOOR = [-1.8, -20.9]; // the stadium's door (places.ts: polar(-95, 21))
const browser = await launch({ webgl: true });
const context = await browser.newContext({ viewport: { width: 1280, height: 820 }, storageState: await sessionOf(browser, "lee_learner") });
const page = await context.newPage();
const errors = collectErrors(page);
const youAt = () =>
  page.evaluate(() => {
    let p = null;
    window.__scene?.traverse((o) => o.name === "you" && (p = { x: o.position.x, z: o.position.z }));
    return p;
  });
const apart = (a, b) => (a && b ? Math.hypot(a.x - b.x, a.z - b.z) : Infinity);
const onScreen = ([x, y, z]) =>
  page.evaluate(
    ([x, y, z]) => {
      const cam = window.__camera;
      const v = new cam.position.constructor(x, y, z).project(cam);
      const r = document.querySelector("canvas").getBoundingClientRect();
      return { x: r.left + ((v.x + 1) / 2) * r.width, y: r.top + ((1 - v.y) / 2) * r.height };
    },
    [x, y, z],
  );
// The coach, when they have news, walks over and talks (a modal): Later.
const later = async () => {
  const talk = page.locator("dialog[open]");
  await talk.waitFor({ timeout: 9000 }).catch(() => {});
  await talk.getByRole("button", { name: "Later" }).click({ timeout: 1500 }).catch(() => {});
};
const places = page.getByRole("group", { name: "Places on your campus" });

try {
  await page.goto(`${BASE}/`);
  await places.getByRole("link", { name: /^Programming/ }).waitFor({ timeout: 30000 });
  await later();
  await page.waitForTimeout(2000);

  // The timetable's match period: Start walks you to the stadium first.
  const toolbar = page.getByRole("toolbar", { name: "Today's periods, and the last bell" });
  const matchDot = toolbar.getByRole("button", { name: /: (Match|Daily penalties), in / }).first();
  if (await matchDot.count()) {
    await matchDot.click();
    const box = page.locator(`[id="${await toolbar.getAttribute("aria-controls")}"]`);
    await box.getByRole("link", { name: /^(Start|Go again)$/ }).click();
    await page.waitForTimeout(1500);
    const walking = !/\/stadium/.test(page.url());
    await page.waitForURL(/\/stadium/, { timeout: 45000 });
    const you = await youAt();
    check(walking && apart(you, { x: DOOR[0], z: DOOR[1] }) < 4, `the match period's Start: a walk to the stadium's door, then it opens (${new URL(page.url()).pathname}; ${apart(you, { x: DOOR[0], z: DOOR[1] }).toFixed(1)} from the door)`);
    await page.screenshot({ path: `${SHOTS}moves-3d-match-walk.png` });
  } else check(false, `the timetable has a match period (${(await toolbar.getByRole("button").evaluateAll((all) => all.map((b) => b.getAttribute("aria-label")))).join(" | ")})`);

  // A tap on the ground while the subjects list covers the world.
  await page.goto(`${BASE}/subjects`);
  await page.getByRole("heading", { level: 1, name: "Subjects" }).waitFor({ timeout: 20000 });
  await page.locator("canvas").waitFor({ timeout: 30000 });
  await page.waitForTimeout(2500);
  const before = await youAt();
  const camera = () => page.evaluate(() => window.__camera?.position.toArray().map((n) => Math.round(n * 100) / 100).join(","));
  const cameraBefore = await camera();
  const panel = await page.locator("main .panel.fixed").first().boundingBox();
  // A spot of open ground the camera shows beside the panel, on whichever side is free: the quad's (no plots within 21 m
  // of the middle), a few known spots between its trees first, then any 4 to 18 m out.
  const [from, to] = !panel ? [40, 1240] : panel.x > 640 ? [40, panel.x - 40] : [panel.x + panel.width + 40, 1240];
  const spots = [[9, 0, -4], [11, 0, 2], [7, 0, 8], [12, 0, -10]];
  for (let x = -18; x <= 18; x += 3) for (let z = -18; z <= 18; z += 3) if (Math.hypot(x, z) >= 4 && Math.hypot(x, z) <= 18) spots.push([x, 0, z]);
  let tapped = null;
  for (const spot of spots) {
    const at = await onScreen(spot);
    if (at.x > from && at.x < to && at.y > 120 && at.y < 780) {
      tapped = at;
      break;
    }
  }
  if (tapped) {
    await page.mouse.click(tapped.x, tapped.y);
    await page.waitForTimeout(2500);
    const after = await youAt();
    check(apart(before, after) < 0.2 && new URL(page.url()).pathname === "/subjects", `a tap on the world behind a page: nobody walks, the page stays (${apart(before, after).toFixed(2)} moved, ${new URL(page.url()).pathname})`);
    check((await camera()) === cameraBefore, "and the camera doesn't pan");
  } else check(false, "a spot of ground beside the page to tap");

  // A building double-clicked: straight in.
  await page.goto(`${BASE}/`);
  const label = places.getByRole("link", { name: /^Programming/ });
  await label.waitFor({ timeout: 30000 });
  await later();
  await page.waitForTimeout(2500);
  const start = await youAt();
  const tag = await label.boundingBox();
  await page.mouse.dblclick(tag.x + tag.width / 2, tag.y + tag.height + 40);
  await page.waitForURL(/\/subjects\/Programming$/, { timeout: 4000 }).catch(() => {});
  const inside = /\/subjects\/Programming$/.test(page.url());
  check(inside && apart(start, await youAt()) < 1, `a building double-clicked: straight in, no walk (${new URL(page.url()).pathname})`);
  await page.screenshot({ path: `${SHOTS}moves-3d-double-click.png` });

  // A page that doesn't exist: a card over the campus.
  await page.goto(`${BASE}/no-such-page-here`);
  await page.getByRole("heading", { name: "This page doesn't exist" }).waitFor({ timeout: 20000 });
  await page.waitForTimeout(1500);
  check((await page.locator("canvas").count()) === 1, "a missing page: its card over the campus, the world still there");
  await page.screenshot({ path: `${SHOTS}moves-3d-not-found.png` });
  check(errors.length === 0, `no errors ${errors.join(" | ").slice(0, 300)}`);
} catch (error) {
  stopped(error);
} finally {
  await browser.close();
}
finish();
