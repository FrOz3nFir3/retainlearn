// The daily penalties in the browser, before today's are taken: a guest takes them (scored in the browser, not kept;
// Copy result), Lee takes them signed in (one by key, one run out, Why? holding the next; the server counts them;
// today's table; a reload shows them done), and Ada leaves after two on a phone (the rest count as misses).
// Screenshots in shots/; prints what it finds; exit code 1 when a page logged errors.
// Needs: a fresh seed for each run (Lee's and Ada's penalties for the day are kept), then setup-stadium.mjs; the API
// and the client's dev server.
// Run from client/: node e2e/stadium-penalties.mjs
import { BASE, SHOTS, collectErrors, launch, reportErrors, signIn } from "./lib.mjs";

const PENALTIES = `${BASE}/stadium/penalties?subject=Programming&topic=JavaScript`;
const shot = (name) => `${SHOTS}${name}.png`;
const browser = await launch({ webgl: false });
const errors = [];
const text = async (locator) => (await locator.innerText().catch(() => "")).replace(/\s+/g, " ").trim();

function watch(page, tag) {
  collectErrors(page, { into: errors, tag });
  const posts = [];
  page.on("response", async (r) => {
    if (/\/api\/stadium\/penalties/.test(r.url()) && r.request().method() === "POST") posts.push(`${r.status()} ${new URL(r.url()).pathname} ${(await r.text().catch(() => "")).slice(0, 140)}`);
  });
  return posts;
}
async function signedIn(context, loginIdentifier) {
  const page = await context.newPage();
  await page.goto(`${BASE}/privacy`);
  // Sign-ins are rate limited: a refused one would quietly play as a guest, so signIn throws instead.
  await signIn(page, loginIdentifier);
  return page;
}
const panel = (page) => page.getByRole("complementary", { name: "Penalty panel" });
const nextButton = (page) => page.getByRole("button", { name: /^(Next penalty|See my result)$/ });
// One penalty: answered by a click, a key, or not at all (the clock runs out); returns what was called.
async function takeOne(page, how = "click") {
  const answers = page.getByRole("group", { name: "Answers" }).getByRole("button");
  await answers.first().waitFor();
  if (how === "click") await answers.first().click();
  else if (how !== "run out") await page.keyboard.press(how);
  await nextButton(page).waitFor({ timeout: 45000 });
  return text(panel(page).getByRole("status").first());
}
const begin = async (page) => {
  const take = page.getByRole("button", { name: "Take the first penalty" });
  await take.waitFor({ timeout: 15000 });
  return take;
};

// A guest, wide.
{
  const context = await browser.newContext({ viewport: { width: 1280, height: 860 } });
  await context.grantPermissions(["clipboard-read", "clipboard-write"], { origin: BASE });
  const page = await context.newPage();
  const posts = watch(page, "guest");
  await page.goto(PENALTIES);
  const take = await begin(page);
  await page.waitForTimeout(300);
  await page.screenshot({ path: shot("penalties-guest-intro") });
  await take.click();
  const said = [];
  for (let i = 0; i < 5; i++) {
    said.push(await takeOne(page));
    if (i === 0) await page.screenshot({ path: shot("penalties-guest-taken") });
    await nextButton(page).click();
  }
  await page.getByText("Played as a guest").waitFor();
  await page.getByRole("button", { name: "Copy result" }).click();
  await page.getByText("Copied", { exact: true }).waitFor({ timeout: 3000 });
  const copied = await page.evaluate(() => navigator.clipboard.readText());
  await page.screenshot({ path: shot("penalties-guest-result") });
  console.log("guest:", said, "\n  result:", await text(panel(page)), "\n  copied:", JSON.stringify(copied), "\n  posts:", posts.length ? posts : "none");
  await context.close();
}

// Lee, wide: one clicked, one by key, one run out, Why? holding the next, then Continue from it.
{
  const context = await browser.newContext({ viewport: { width: 1280, height: 860 } });
  const page = await signedIn(context, "lee_learner");
  const posts = watch(page, "lee");
  await page.goto(PENALTIES);
  const take = await begin(page);
  await page.waitForTimeout(300);
  await page.screenshot({ path: shot("penalties-lee-intro") });
  console.log("lee intro:", await text(panel(page)));
  await take.click();
  const said = [await takeOne(page)];
  await nextButton(page).click();
  said.push(await takeOne(page, "1"));
  await page.keyboard.press("Enter"); // the focused Next button
  const before = Date.now();
  said.push(await takeOne(page, "run out"));
  const ranOut = Math.round((Date.now() - before) / 1000);
  await nextButton(page).click();
  said.push(await takeOne(page));
  await page.getByRole("button", { name: "Why?" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.waitFor();
  await page.waitForTimeout(9000); // longer than the 8 s after a miss: the next must wait
  const held = await page.getByText("Waiting while you read").count();
  await page.screenshot({ path: shot("penalties-lee-why") });
  await dialog.getByRole("button", { name: "Continue" }).click();
  said.push(await takeOne(page));
  await page.screenshot({ path: shot("penalties-lee-taken") });
  await nextButton(page).click();
  await page.getByRole("heading", { name: "Today's table" }).waitFor({ timeout: 15000 });
  await page.waitForTimeout(500);
  await page.screenshot({ path: shot("penalties-lee-result") });
  console.log("lee:", said, `\n  ran out after ${ranOut} s; held by Why?: ${held > 0}`, "\n  result:", await text(panel(page)), "\n  posts:", posts);
  await page.reload();
  await page.getByRole("heading", { name: "Today's table" }).waitFor({ timeout: 15000 });
  console.log("  after a reload:", (await text(panel(page))).slice(0, 160));
  await context.close();
}

// Ada, on a phone: leaves after two; the rest count as misses.
{
  const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const page = await signedIn(context, "ada_author");
  const posts = watch(page, "ada");
  await page.goto(PENALTIES);
  const take = await begin(page);
  await page.waitForTimeout(300);
  await page.screenshot({ path: shot("penalties-ada-intro-phone") });
  await take.click();
  const said = [await takeOne(page)];
  await nextButton(page).click();
  await page.getByRole("group", { name: "Answers" }).getByRole("button").first().waitFor();
  await page.waitForTimeout(300);
  await page.screenshot({ path: shot("penalties-ada-question-phone") });
  said.push(await takeOne(page));
  await page.screenshot({ path: shot("penalties-ada-taken-phone") });
  await page.getByRole("button", { name: "Back to the stadium" }).click();
  await page.getByRole("button", { name: "Leave", exact: true }).waitFor();
  await page.screenshot({ path: shot("penalties-ada-leave-phone") });
  await page.getByRole("button", { name: "Leave", exact: true }).click();
  await page.waitForURL(/\/stadium\?/, { timeout: 10000 });
  await page.goto(PENALTIES);
  await page.getByText(/of 5 scored/).waitFor({ timeout: 15000 });
  await page.waitForTimeout(300);
  await page.screenshot({ path: shot("penalties-ada-done-phone") });
  console.log("ada:", said, "\n  posts:", posts, "\n  after leaving:", await text(panel(page)));
  await context.close();
}
reportErrors(errors);
await browser.close();
