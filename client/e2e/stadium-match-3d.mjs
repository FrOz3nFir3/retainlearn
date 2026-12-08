// A match on the 3D pitch, as Lee with WebGL and the campus in 3D: the bowl before kick-off, then turns played (the
// first card it can send, the first answer), with screenshots of a card in flight, the march, and each ending as it
// lands, the badges and the referee's calls read as they show; then on to the end (or the time limit), the result and
// the confetti. Prints the draw calls and what it finds; exit code 1 when the page logged errors.
// Needs: a fresh seed, then setup-stadium.mjs; the API and the client's dev server (the scene's handles are dev-only).
// WebGL.
// Run from client/: node e2e/stadium-match-3d.mjs [phone|wide] [minutes]   (phone: a phone's screen; the time limit
// is 6 minutes unless given)
import { API, BASE, SHOTS, collectErrors, launch, reportErrors, signIn } from "./lib.mjs";

const phone = process.argv[2] === "phone";
const tag = phone ? "phone" : "wide";
const shot = (name) => `${SHOTS}match3d-${name}-${tag}.png`;
const browser = await launch({ webgl: true });
const context = await browser.newContext({ viewport: phone ? { width: 390, height: 844 } : { width: 1280, height: 820 } });
const page = await context.newPage();
const errors = collectErrors(page);
await page.goto(`${BASE}/privacy`);
const csrf = await signIn(page, "lee_learner");
await page.evaluate(([API, token]) => fetch(`${API}/campus/settings?tz=UTC`, { method: "PATCH", credentials: "include", headers: { "Content-Type": "application/json", "X-CSRF-Token": token }, body: JSON.stringify({ view3d: true }) }), [API, csrf]);

await page.goto(`${BASE}/stadium`);
await page.getByRole("link", { name: /^Up next: Play/ }).click();
await page.getByRole("button", { name: "Kick off" }).waitFor({ timeout: 20000 });
const canvas = await page.locator("section[aria-label='The pitch'] canvas").count();
console.log("3D pitch:", canvas ? "yes" : "NO (flat board)");
await page.waitForTimeout(6000); // the characters and the crowd
await page.screenshot({ path: shot("intro") });
const calls = () => page.evaluate(() => window.__gl?.info.render.calls ?? null);
console.log("draw calls before kick-off:", await calls());
await page.getByRole("button", { name: "Kick off" }).click();

const pitch = page.locator("section[aria-label='The pitch']");
const seen = new Set();
const readCalls = async () => {
  for (const t of await pitch.getByRole("status").allInnerTexts().catch(() => [])) {
    const text = t.replace(/\s+/g, " ").trim();
    if (text && !seen.has(text)) {
      seen.add(text);
      console.log("  call:", text);
    }
  }
};
const taken = new Set();
const snap = async (name, wait = 0) => {
  if (taken.has(name)) return;
  taken.add(name);
  if (wait) await page.waitForTimeout(wait);
  await page.screenshot({ path: shot(name) });
};
const started = Date.now();
const limit = Number(process.argv[3] ?? 6) * 60_000;
let sent = 0;
let answered = 0;
while (Date.now() - started < limit) {
  await readCalls();
  if (await page.getByRole("link", { name: "Back to the stadium" }).count()) break; // the result's own way out
  const cont = page.getByRole("button", { name: "Continue", exact: true });
  if (await cont.isVisible().catch(() => false)) {
    // The ending plays out on the pitch: a look a moment after the reveal opens, then on.
    await snap(`reveal-${Math.min(sent + answered, 4)}`, 1800);
    await readCalls();
    await cont.click().catch(() => {});
    continue;
  }
  const answers = page.getByRole("group", { name: "Answers" }).getByRole("button");
  if ((await answers.count()) && (await answers.first().isEnabled().catch(() => false))) {
    await snap("their-card", 2500); // the bot's player marching at your goal
    answered++;
    await answers.first().click().catch(() => {});
    await snap("your-answer", 1300);
    continue;
  }
  const playFor = page.getByRole("button", { name: /^Play for \d energy/ });
  if ((await playFor.count()) && (await playFor.isEnabled().catch(() => false))) {
    await playFor.click().catch(() => {});
    sent++;
    await snap("flight", 450); // the card on its way
    await snap("march", 2600);
    continue;
  }
  const hand = page.getByRole("list", { name: "Your hand" }).getByRole("button", { name: /card:/ });
  const pass = page.getByRole("button", { name: "Pass (+1 energy)" });
  if (await pass.isVisible().catch(() => false)) {
    const n = await hand.count();
    let picked = false;
    for (let i = 0; i < n && !picked; i++) {
      const card = hand.nth(i);
      if ((await card.isEnabled({ timeout: 1000 }).catch(() => false)) && !(await card.evaluate((el) => el.className.includes("opacity-55"), null, { timeout: 1000 }).catch(() => true))) {
        await card.click({ timeout: 2000 }).catch(() => {});
        picked = true;
      }
    }
    if (!picked) await pass.click().catch(() => {});
    continue;
  }
  await page.waitForTimeout(300);
}
await readCalls();
const done = (await page.getByRole("link", { name: "Back to the stadium" }).count()) > 0;
if (done) {
  await page.waitForTimeout(3500); // the camera back to the bowl, the confetti
  await page.screenshot({ path: shot("end") });
}
console.log("took:", Math.round((Date.now() - started) / 1000), "s; sent:", sent, "answered:", answered, "| finished:", done);
console.log("draw calls now:", await calls());
console.log("badges:", (await pitch.locator(".will-change-transform").allInnerTexts()).map((t) => t.replace(/\s+/g, " ").trim()).filter(Boolean).slice(0, 3));
reportErrors(errors);
await browser.close();
