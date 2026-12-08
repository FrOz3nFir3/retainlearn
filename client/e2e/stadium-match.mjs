// A whole match in the browser, as Lee in 2D: the stadium, Up next (the Rookie bot), the intro, kick-off, and the match
// played out (the first card it can send, the first answer, Continue after each reveal), then the result: the server
// must count it (trophies, XP). Screenshots of the intro, a question, a reveal's Why and the result; prints what it
// finds; exit code 1 when the page logged errors.
// Needs: a fresh seed, then setup-stadium.mjs; the API and the client's dev server.
// Run from client/: node e2e/stadium-match.mjs [phone]   (phone: a phone's screen)
import { BASE, SHOTS, collectErrors, launch, reportErrors, signIn } from "./lib.mjs";

const shot = (name) => `${SHOTS}${name}.png`;
const wide = process.argv[2] !== "phone";
const browser = await launch({ webgl: false });
const context = await browser.newContext({ viewport: wide ? { width: 1280, height: 860 } : { width: 390, height: 844 } });
const page = await context.newPage();
const errors = collectErrors(page);
const finishes = [];
page.on("response", async (r) => {
  if (/\/stadium\/matches\/[0-9a-f]+\/finish/.test(r.url())) finishes.push(`${r.status()} ${(await r.text().catch(() => "")).slice(0, 300)}`);
});
await page.goto(`${BASE}/privacy`);
await signIn(page, "lee_learner");
await page.goto(`${BASE}/stadium`);
await page.getByRole("link", { name: /^Up next: Play/ }).click();
await page.getByRole("button", { name: "Kick off" }).waitFor({ timeout: 15000 });
await page.waitForTimeout(500);
await page.screenshot({ path: shot(`match-intro-${wide ? "wide" : "phone"}`) });
await page.getByRole("button", { name: "Kick off" }).click();

const started = Date.now();
let questions = 0;
let shotQuestion = false;
let teaser = null; // the first reveal's Why, as it reads (the explanation when its editors wrote one)
while (Date.now() - started < 6 * 60_000) {
  if (await page.getByRole("link", { name: "Back to the stadium" }).count()) break; // the result's own way out
  const cont = page.getByRole("button", { name: "Continue", exact: true });
  if (await cont.isVisible().catch(() => false)) {
    const why = page.getByRole("button", { name: /Read why/ }).first();
    if (teaser === null && (await why.isVisible().catch(() => false))) {
      teaser = (await why.innerText()).replace(/\s+/g, " ");
      await page.screenshot({ path: shot(`match-why-${wide ? "wide" : "phone"}`) });
    }
    await cont.click().catch(() => {});
    continue;
  }
  const answers = page.getByRole("group", { name: "Answers" }).getByRole("button");
  if ((await answers.count()) && (await answers.first().isEnabled().catch(() => false))) {
    if (!shotQuestion) {
      await page.screenshot({ path: shot(`match-question-${wide ? "wide" : "phone"}`) });
      shotQuestion = true;
    }
    questions++;
    await answers.first().click().catch(() => {});
    continue;
  }
  // isEnabled() waits for a missing element (30 s), so count first.
  const playFor = page.getByRole("button", { name: /^Play for \d energy/ });
  if ((await playFor.count()) && (await playFor.isEnabled().catch(() => false))) {
    await playFor.click().catch(() => {});
    continue;
  }
  const hand = page.getByRole("list", { name: "Your hand" }).getByRole("button", { name: /card:/ });
  const pass = page.getByRole("button", { name: "Pass (+1 energy)" });
  if (await pass.isVisible().catch(() => false)) {
    const n = await hand.count();
    let sent = false;
    for (let i = 0; i < n && !sent; i++) {
      const card = hand.nth(i);
      if ((await card.isEnabled({ timeout: 1000 }).catch(() => false)) && !(await card.evaluate((el) => el.className.includes("opacity-55"), null, { timeout: 1000 }).catch(() => true))) {
        await card.click({ timeout: 2000 }).catch(() => {});
        sent = true;
      }
    }
    if (!sent) await pass.click().catch(() => {});
    continue;
  }
  await page.waitForTimeout(400);
}
await page.getByText(/trophies|Relaxed: no trophies/).first().waitFor({ timeout: 20000 }).catch(() => {});
await page.waitForTimeout(800);
await page.screenshot({ path: shot(`match-result-${wide ? "wide" : "phone"}`) });
console.log("took:", Math.round((Date.now() - started) / 1000), "s; answered:", questions);
console.log("finish:", finishes);
console.log("result:", (await page.getByRole("status").allInnerTexts()).map((t) => t.replace(/\s+/g, " ")).filter(Boolean).slice(0, 3));
console.log("why teaser:", teaser);
reportErrors(errors);
await browser.close();
