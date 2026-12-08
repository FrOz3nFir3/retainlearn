// In 3D, a penalty's and a training card's call waits for the ball, as Lee: answered, the panel says "Shooting…" (the
// call kept for screen readers until then) and Next does nothing yet; once the ball has landed, the call shows and Next
// goes on. Screenshots in shots/.
// Needs: a fresh seed, then setup-stadium.mjs (Lee's JavaScript cards, 3 fading); the API and the client's dev server.
// WebGL.
// Run from client/: node e2e/stadium-calls-3d.mjs
import { BASE, SHOTS, apiAs, check, collectErrors, finish, launch, sessionOf, stopped } from "./lib.mjs";

// Lee's campus in 3D (left to the device, it depends on how fast it is).
const leeApi = await apiAs("lee_learner");
const view3d = await leeApi("/campus/settings?tz=UTC", { method: "PATCH", body: JSON.stringify({ view3d: true }) });
if (view3d.status !== 200) throw new Error(`setting 3D: ${view3d.status}`);
const PLACE = "subject=Programming&topic=JavaScript";
const browser = await launch({ webgl: true });
const answers = (page) => page.getByRole("group", { name: "Answers" }).getByRole("button");
const disabled = async (locator) => (await locator.getAttribute("aria-disabled")) === "true";

try {
  const context = await browser.newContext({ viewport: { width: 1280, height: 820 }, storageState: await sessionOf(browser, "lee_learner") });
  const page = await context.newPage();
  const errors = collectErrors(page);

  // A penalty.
  await page.goto(`${BASE}/stadium/penalties?${PLACE}`);
  await page.getByRole("button", { name: "Take the first penalty" }).click({ timeout: 30000 });
  await page.locator("canvas").waitFor({ timeout: 30000 });
  await answers(page).first().click({ timeout: 15000 });
  const penaltyNext = page.getByRole("button", { name: /^(Next penalty|See my result)$/ });
  await penaltyNext.waitFor({ timeout: 5000 });
  const shooting = (await page.getByText("Shooting…").count()) === 1;
  const early = await disabled(penaltyNext);
  await page.screenshot({ path: `${SHOTS}calls-3d-penalty-shooting.png` });
  check(shooting && early, `penalty, answered: "Shooting…", and Next waits (${shooting}, ${early})`);
  await penaltyNext.click({ force: true }); // does nothing yet (forced: Playwright waits for an aria-disabled button)
  check((await penaltyNext.count()) === 1, "a click on Next before the ball lands changes nothing");
  await page.getByText("Shooting…").waitFor({ state: "detached", timeout: 8000 });
  check(!(await disabled(penaltyNext)), "the ball landed: the call shows, and Next goes on");
  await page.screenshot({ path: `${SHOTS}calls-3d-penalty-called.png` });

  // A training card.
  await page.goto(`${BASE}/stadium/training?${PLACE}`);
  await page.getByRole("button", { name: "Start training" }).click({ timeout: 30000 });
  await page.locator("canvas").waitFor({ timeout: 30000 });
  await answers(page).first().click({ timeout: 15000 });
  const trainingNext = page.getByRole("button", { name: /^(Next card|Finish)$/ });
  await trainingNext.waitFor({ timeout: 5000 });
  const status = page.getByRole("complementary", { name: "Training panel" }).getByRole("status").first();
  const hidden = (await status.getAttribute("class"))?.includes("sr-only") && !(await status.innerText()).trim();
  const waits = await disabled(trainingNext);
  await page.screenshot({ path: `${SHOTS}calls-3d-training-drill.png` });
  check(Boolean(hidden) && waits, `training, answered: no call yet, and Next waits (${hidden}, ${waits})`);
  const called = async () => !(await disabled(trainingNext)) && (await status.innerText()).trim().length > 0;
  let landed = false;
  for (let i = 0; i < 32 && !landed; i++) {
    await page.waitForTimeout(250);
    landed = await called();
  }
  check(landed, `the drill done: the call shows (${(await status.innerText()).trim()}), and Next goes on`);
  await page.screenshot({ path: `${SHOTS}calls-3d-training-called.png` });
  check(errors.length === 0, `no errors ${errors.join(" | ").slice(0, 300)}`);
  await context.close();
} catch (error) {
  stopped(error);
} finally {
  await browser.close();
}
finish();
