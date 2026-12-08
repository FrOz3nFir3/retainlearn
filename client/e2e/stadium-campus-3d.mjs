// The stadium on the 3D campus, as Lee with WebGL: the venue on its plot (screenshots from the default view and close
// up), its label's link opening the stadium over the world (the ring round it), and a tap on the bowl walking you to
// its door and opening it. Prints what it finds; exit code 1 when the page logged errors.
// Needs: a fresh seed, then setup-stadium.mjs; the API and the client's dev server (the scene's handles are dev-only).
// WebGL.
// Run from client/: node e2e/stadium-campus-3d.mjs
import { API, BASE, SHOTS, collectErrors, launch, reportErrors, signIn } from "./lib.mjs";

const STADIUM = { pos: [-2.5, -28.9], door: [-1.8, -20.9] }; // places.ts: polar(-95, 29), polar(-95, 21)
const shot = (name) => `${SHOTS}${name}.png`;
const browser = await launch({ webgl: true });
const context = await browser.newContext({ viewport: { width: 1280, height: 820 } });
const page = await context.newPage();
const errors = collectErrors(page);
await page.goto(`${BASE}/privacy`);
const csrf = await signIn(page, "lee_learner");
await page.evaluate(
  async ([API, token]) => fetch(`${API}/campus/settings?tz=UTC`, { method: "PATCH", credentials: "include", headers: { "Content-Type": "application/json", "X-CSRF-Token": token }, body: JSON.stringify({ view3d: true }) }),
  [API, csrf],
);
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
// The coach, when they have news (a first visit's welcome), walks over and talks (a modal, holding the focus): Later.
const later = async () => {
  const talk = page.locator("dialog[open]");
  await talk.waitFor({ timeout: 9000 }).catch(() => {});
  await talk.getByRole("button", { name: "Later" }).click({ timeout: 1500 }).catch(() => {});
};
const youAt = () =>
  page.evaluate(() => {
    let p = null;
    window.__scene.traverse((o) => o.name === "you" && (p = { x: o.position.x, z: o.position.z }));
    return p;
  });

await page.goto(`${BASE}/`);
const label = page.getByRole("group", { name: "Places on your campus" }).getByRole("link", { name: /^Stadium/ }); // the scene's own label
await label.waitFor({ timeout: 30000 });
await later();
await page.waitForTimeout(4000); // the models and the crowd
await page.screenshot({ path: shot("stadium-campus-3d") });
console.log("label:", await label.getAttribute("aria-label"), "| text:", (await label.innerText()).replace(/\s+/g, " "));

// Close up: its label focused (the camera looks at it).
await label.focus();
await page.waitForTimeout(2500);
await page.screenshot({ path: shot("stadium-campus-3d-close") });

// The label's link: the stadium over the world.
await label.focus();
await page.waitForTimeout(800);
await page.keyboard.press("Enter"); // the labels are the keyboard's way in; a pointer taps the model
await page.waitForURL(/\/stadium$/, { timeout: 10000 });
await page.getByRole("heading", { name: "Stadium", level: 1 }).waitFor({ timeout: 15000 });
await page.waitForTimeout(1500);
await page.screenshot({ path: shot("stadium-campus-3d-open") });
console.log("opened:", page.url());

// Back on the campus, a tap on the bowl walks you over and opens it.
await page.goto(`${BASE}/`);
await label.waitFor({ timeout: 30000 });
await page.waitForTimeout(3000);
const at = await onScreen([STADIUM.pos[0], 1, STADIUM.pos[1]]);
await page.mouse.click(at.x, at.y);
await page.waitForURL(/\/stadium$/, { timeout: 20000 }).catch(() => {});
const you = await youAt();
console.log("tap → url:", page.url(), "| you at:", you, "| from the door:", you ? Math.hypot(you.x - STADIUM.door[0], you.z - STADIUM.door[1]).toFixed(1) : "?");
reportErrors(errors);
await browser.close();
