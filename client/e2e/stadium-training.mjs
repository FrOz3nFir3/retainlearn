// Training in the browser, with some of Lee's cards fading: a guest is asked to sign in; Lee trains (the first answer
// each time, one by key, Why? holding the next), each answer saved as it's given (the card line says what changed),
// then the end with the cards as they are now; opened again, the ones brought back aren't fading. A phone look at the
// intro. Screenshots in shots/; prints what it finds; exit code 1 when a page logged errors.
// Needs: a fresh seed, then setup-stadium.mjs (3 of Lee's cards fading; setup-fading.mjs fades more for another run);
// the API and the client's dev server.
// Run from client/: node e2e/stadium-training.mjs
import { BASE, SHOTS, collectErrors, launch, reportErrors, signIn } from "./lib.mjs";

const TRAINING = `${BASE}/stadium/training?subject=Programming&topic=JavaScript`;
const shot = (name) => `${SHOTS}${name}.png`;
const browser = await launch({ webgl: false });
const errors = [];
const text = async (locator) => (await locator.innerText().catch(() => "")).replace(/\s+/g, " ").trim();
function watch(page, tag) {
  collectErrors(page, { into: errors, tag });
  const posts = [];
  page.on("response", async (r) => {
    if (/\/api\/stadium\/training/.test(r.url()) && r.request().method() === "POST") posts.push(`${r.status()} ${(await r.text().catch(() => "")).slice(0, 90)}`);
  });
  return posts;
}
const panel = (page) => page.getByRole("complementary", { name: "Training panel" });

// A guest.
{
  const context = await browser.newContext({ viewport: { width: 1280, height: 860 } });
  const page = await context.newPage();
  watch(page, "guest");
  await page.goto(TRAINING);
  await page.getByRole("link", { name: "Sign in" }).waitFor({ timeout: 15000 });
  console.log("guest:", await text(page.locator("h1 + p")));
  await page.screenshot({ path: shot("training-guest") });
  await context.close();
}

// Lee, wide, then a phone look.
const context = await browser.newContext({ viewport: { width: 1280, height: 860 } });
const page = await context.newPage();
const posts = watch(page, "lee");
await page.goto(`${BASE}/privacy`);
await signIn(page, "lee_learner");
await page.goto(TRAINING);
const start = page.getByRole("button", { name: "Start training" });
await start.waitFor({ timeout: 15000 });
await page.waitForTimeout(300);
await page.screenshot({ path: shot("training-intro") });
console.log("intro:", await text(panel(page)));
await start.click();
const lines = [];
for (let i = 0; ; i++) {
  const answers = page.getByRole("group", { name: "Answers" }).getByRole("button");
  await answers.first().waitFor();
  if (i === 1) await page.keyboard.press("1");
  else await answers.first().click();
  const next = page.getByRole("button", { name: /^(Next card|Finish)$/ });
  await next.waitFor();
  await page.waitForTimeout(400); // the answer's save
  lines.push(await text(panel(page).locator("p").filter({ hasText: /worth|fading|saved/i }).first()));
  if (i === 0) await page.screenshot({ path: shot("training-answered") });
  const last = (await next.innerText()) === "Finish";
  if (i === 2) {
    // Why? on the third card (the last, with setup-stadium's three): Continue goes on from it, to the end if it's last.
    await page.getByRole("button", { name: "Why?" }).click();
    await page.getByRole("dialog").waitFor();
    await page.waitForTimeout(9000); // longer than either wait: the next must hold
    console.log("held by Why?:", (await page.getByText("Waiting while you read").count()) > 0);
    await page.getByRole("dialog").getByRole("button", { name: "Continue" }).click();
    if (last) break;
    continue;
  }
  await next.click();
  if (last) break;
}
await page.getByText(/back to full strength$/).first().waitFor({ timeout: 10000 });
await page.waitForTimeout(600);
await page.screenshot({ path: shot("training-done") });
console.log("answers:", lines);
console.log("done:", await text(panel(page)));
console.log("posts:", posts);
await page.goto(`${BASE}/stadium`);
await page.goto(TRAINING);
await page.getByRole("heading", { level: 2 }).first().waitFor({ timeout: 15000 });
await page.waitForTimeout(500);
console.log("again:", (await text(panel(page))).slice(0, 120));
await page.setViewportSize({ width: 390, height: 844 });
await page.waitForTimeout(500);
await page.screenshot({ path: shot("training-again-phone") });
await context.close();
reportErrors(errors);
await browser.close();
