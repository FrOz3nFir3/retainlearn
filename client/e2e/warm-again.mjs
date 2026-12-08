// With Lee's Programming gone cold (setup-warm-again.mjs), a review class there ends with "This subject is warm
// again."; then a second class, now that it's warm, doesn't say it.
// Needs: a fresh seed, then setup-warm-again.mjs; the API and the client's dev server.
// Run from client/: node e2e/warm-again.mjs
import { BASE, SHOTS, check, finish, launch, signIn, stopped } from "./lib.mjs";

const SET = "000000000000000000000b01";
const browser = await launch();
const page = await browser.newPage({ viewport: { width: 1100, height: 900 } });
await page.goto(`${BASE}/privacy`);
await signIn(page, "lee_learner");
const reviewOnce = async () => {
  await page.goto(`${BASE}/study-sets/${SET}`);
  await page.getByRole("heading", { name: "Study" }).waitFor({ timeout: 20000 });
  await page.waitForTimeout(800); // the campus (top bar) is loaded
  await page.goto(`${BASE}/study-sets/${SET}/review?round=1`);
  for (let i = 0; i < 60; i++) {
    if (await page.getByRole("heading", { name: /reviewed|done|Gone over/i }).count()) break;
    const show = page.getByRole("button", { name: /^(Show answer|Reveal)/ });
    if (await show.count()) await show.first().click();
    await page.waitForTimeout(300);
    const rate = page.getByRole("button", { name: /^(Perfect|Knew it|Next flashcard|See results|Finish)/ });
    if (await rate.count()) await rate.first().click();
    await page.waitForTimeout(400);
  }
  const names = await page.getByRole("button").evaluateAll((els) => els.map((e) => e.getAttribute("aria-label") || e.textContent.trim()).filter(Boolean).slice(0, 8));
  if (!(await page.getByRole("heading", { name: /reviewed|done|Gone over/i }).count())) console.log("  buttons now:", names.join(" | "));
  await page.getByRole("heading", { name: /reviewed|done|Gone over/i }).waitFor({ timeout: 15000 });
  await page.waitForTimeout(800);
};
try {
  await reviewOnce();
  check((await page.getByText("This subject is warm again.").count()) === 1, "a class in a cold subject ends with: This subject is warm again.");
  await page.screenshot({ path: `${SHOTS}warm-again.png` });
  await reviewOnce();
  check((await page.getByText("This subject is warm again.").count()) === 0, "the next one, now it's warm, doesn't say it");
} catch (error) {
  stopped(error);
} finally {
  await browser.close();
}
finish();
