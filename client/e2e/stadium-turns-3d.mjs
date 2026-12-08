// The daily penalties and training on the 3D pitch, with WebGL. A guest takes today's penalties (the device's own
// pick: 3D; nothing is kept), then Lee trains his fading cards (the campus in 3D). Screenshots of the bowl before the
// first, a taker waiting, the call once the ball's gone, the end; the drill, the squad on the touchline, a card back
// to full strength. Prints the calls as they show and the LED's text; exit code 1 when a page logged errors.
// Needs: a fresh seed, then setup-stadium.mjs (and setup-fading.mjs once Lee's fading cards were trained); the API and
// the client's dev server. WebGL.
// Run from client/: node e2e/stadium-turns-3d.mjs [phone]   (phone: a phone's screen)
import { API, BASE, SHOTS, collectErrors, launch, reportErrors, signIn } from "./lib.mjs";

const PLACE = "subject=Programming&topic=JavaScript";
const phone = process.argv[2] === "phone";
const tag = phone ? "phone" : "wide";
const shot = (name) => `${SHOTS}turns3d-${name}-${tag}.png`;
const browser = await launch({ webgl: true });
const viewport = phone ? { width: 390, height: 844 } : { width: 1280, height: 820 };
const errors = [];
const watch = (page, who) => collectErrors(page, { into: errors, tag: who });
const text = async (locator) => (await locator.innerText().catch(() => "")).replace(/\s+/g, " ").trim();
const canvasIn = (page) => page.locator("section[aria-label='The pitch'] canvas");

// A guest's penalties.
{
  const context = await browser.newContext({ viewport });
  const page = await context.newPage();
  watch(page, "guest");
  await page.goto(`${BASE}/stadium/penalties?${PLACE}`);
  const take = page.getByRole("button", { name: "Take the first penalty" });
  await take.waitFor({ timeout: 20000 });
  await canvasIn(page).waitFor({ timeout: 20000 }).catch(() => {});
  console.log("penalties in 3D:", (await canvasIn(page).count()) > 0);
  await page.waitForTimeout(5000);
  await page.screenshot({ path: shot("penalties-intro") });
  await take.click();
  const answers = page.getByRole("group", { name: "Answers" }).getByRole("button");
  const next = page.getByRole("button", { name: /^(Next penalty|See my result)$/ });
  for (let i = 0; i < 5; i++) {
    await answers.first().waitFor({ timeout: 15000 });
    await page.waitForTimeout(2200); // the taker walks up and waits
    if (i === 0) await page.screenshot({ path: shot("penalties-waiting") });
    // The right answer for the first two (goals), then the first answer.
    const right = page.getByRole("group", { name: "Answers" }).getByRole("button");
    await right.first().click();
    const banner = page.locator("section[aria-label='The pitch'] .font-display");
    const t0 = Date.now();
    await banner.first().waitFor({ timeout: 6000 }).catch(() => {});
    console.log(`  penalty ${i + 1}: banner after ${Date.now() - t0} ms: "${await text(banner.first())}" | panel: "${await text(page.getByRole("complementary", { name: "Penalty panel" }).getByRole("status").first())}"`);
    if (i < 2) await page.screenshot({ path: shot(`penalties-call-${i + 1}`) });
    await next.click();
  }
  await page.getByText("Played as a guest").waitFor({ timeout: 15000 });
  await page.waitForTimeout(3500);
  await page.screenshot({ path: shot("penalties-end") });
  console.log("  result:", await text(page.getByRole("complementary", { name: "Penalty panel" }).getByRole("status").first()));
  await context.close();
}

// Lee's training.
{
  const context = await browser.newContext({ viewport });
  const page = await context.newPage();
  watch(page, "lee");
  await page.goto(`${BASE}/privacy`);
  const csrf = await signIn(page, "lee_learner");
  await page.evaluate(([API, token]) => fetch(`${API}/campus/settings?tz=UTC`, { method: "PATCH", credentials: "include", headers: { "Content-Type": "application/json", "X-CSRF-Token": token }, body: JSON.stringify({ view3d: true }) }), [API, csrf]);
  await page.goto(`${BASE}/stadium/training?${PLACE}`);
  const start = page.getByRole("button", { name: /^Start training/ });
  const nothing = page.getByText(/^Nothing is fading/);
  await Promise.race([start.waitFor({ timeout: 20000 }), nothing.waitFor({ timeout: 20000 })]).catch(() => {});
  if (await nothing.count()) console.log("training: nothing is fading for Lee (run setup-fading.mjs)");
  else {
    await canvasIn(page).waitFor({ timeout: 20000 }).catch(() => {});
    console.log("training in 3D:", (await canvasIn(page).count()) > 0);
    await page.waitForTimeout(5000);
    await page.screenshot({ path: shot("training-intro") });
    await start.click();
    const answers = page.getByRole("group", { name: "Answers" }).getByRole("button");
    const next = page.getByRole("button", { name: /^(Next card|See how it went|Finish)$/ });
    for (let i = 0; i < 3; i++) {
      await answers.first().waitFor({ timeout: 15000 });
      await page.waitForTimeout(2000); // out to the drill
      if (i === 0) await page.screenshot({ path: shot("training-drill") });
      await answers.first().click();
      const banner = page.locator("section[aria-label='The pitch'] .font-display");
      const t0 = Date.now();
      await banner.first().waitFor({ timeout: 6000 }).catch(() => {});
      console.log(`  card ${i + 1}: banner after ${Date.now() - t0} ms: "${await text(banner.first())}"`);
      if (i < 2) await page.screenshot({ path: shot(`training-done-${i + 1}`) });
      if (!(await next.count())) break;
      await next.first().click().catch(() => {});
    }
  }
  await context.close();
}
reportErrors(errors);
await browser.close();
