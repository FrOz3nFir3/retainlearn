// A set's next class one tap away on the subject page (Up next here, a set's card); "Why?" with just the part of the
// flashcard that answers the question; dialogs that say there's more below; and a class that says when its answers
// didn't save (after the saver's retries: about 15 seconds).
// Needs: a seed; the API and the client's dev server.
// Run from client/: node e2e/next-class-and-why.mjs
import { BASE, SHOTS, addFlashcard, addQuestion, apiAs, check, collectErrors, finish, launch, saveChanges, signIn, stopped } from "./lib.mjs";

const BIO = "000000000000000000000b02";

// Setup, in the biology set: a long flashcard in titled parts, and a question linked to it about one part.
const ada = await apiAs("ada_author");
const part = (title, words) => `<p><strong>${title}</strong></p><p>${words} ${"It matters for every living thing, and it is studied closely. ".repeat(4)}</p>`;
const long = part("Mitochondria", "Mitochondria make ATP through cellular respiration, the powerhouse of the cell.") + part("Ribosomes", "Ribosomes build proteins by translating messenger RNA into chains of amino acids.") + part("Nucleus", "The nucleus holds the DNA and controls gene expression.");
let set = await (await ada(`/study-sets/${BIO}`)).json();
if (!set.flashcards.some((f) => f.question.includes("organelles"))) {
  const card = addFlashcard({ question: "<p>What do the main organelles do?</p>", answer: long });
  const question = addQuestion({ question: "<p>Which organelle translates messenger RNA into proteins?</p>", answer: "<p>The ribosome</p>", wrongAnswers: ["<p>The nucleus</p>", "<p>The mitochondrion</p>"], flashcardId: card.id });
  const saved = await saveChanges(ada, BIO, [card, question]);
  if (saved.status !== 200) throw new Error(`setup: ${saved.status} ${await saved.text()}`);
  set = await (await ada(`/study-sets/${BIO}`)).json();
}
check(set.questions.some((q) => q.question.includes("messenger RNA")), "setup: a long flashcard in parts, with a question on one part");

const browser = await launch();
console.log(`     (Chrome ${browser.version()})`);
const page = await browser.newPage({ viewport: { width: 1100, height: 900 } });
// The saves this check makes fail (on purpose) aren't errors here.
const errors = collectErrors(page, { ignore: /Failed to load resource|ERR_FAILED/ });

try {
  await page.goto(`${BASE}/privacy`);
  await signIn(page, "lee_learner");

  // The subject page: Up next here starts the class, and comes back here.
  await page.goto(`${BASE}/subjects/Biology`);
  const upNext = page.getByRole("region", { name: "Up next here" });
  await upNext.waitFor({ timeout: 20000 });
  await upNext.getByRole("link", { name: /^Up next here · / }).click();
  await page.waitForURL(/\/study-sets\/[0-9a-f]{24}\/(review|quiz|review-missed|retry-missed)/, { timeout: 15000 });
  check(true, `Up next here: one tap into the class (${new URL(page.url()).pathname.split("/").pop()})`);
  await page.getByRole("button", { name: "Leave class" }).click();
  await page.waitForURL(/\/subjects\/Biology$/, { timeout: 15000 });
  check(true, "leaving the class comes back to the subject");
  // A set's card: its next class.
  const cardButton = page.getByRole("button", { name: /^(Start|Next class) in / }).first();
  await cardButton.waitFor({ timeout: 15000 });
  await cardButton.click();
  await page.waitForURL(/\/study-sets\/[0-9a-f]{24}\/(review|quiz|review-missed|retry-missed)/, { timeout: 15000 });
  check(true, "a set's card: one tap into its next class");
  await page.screenshot({ path: `${SHOTS}next-class-from-card.png` });

  // Why? on a miss: just the part that answers it.
  const q = set.questions.find((x) => x.question.includes("messenger RNA"));
  await page.goto(`${BASE}/study-sets/${BIO}/quiz?ids=${q._id}`);
  await page.getByText("Which organelle translates").first().waitFor({ timeout: 20000 });
  await page.locator("button:has(.rich)").filter({ hasText: "The nucleus" }).click();
  const why = page.locator("details", { hasText: "Why?" });
  await why.getByText(/From flashcard \d+, Ribosomes/).waitFor({ timeout: 5000 });
  check(true, "Why?: from its flashcard, the part titled Ribosomes");
  check(!(await why.getByText("Mitochondria make ATP").count()), "and not the parts that don't answer it");
  await why.getByRole("button", { name: "Read the whole flashcard" }).click();
  check((await why.getByText("Mitochondria make ATP").count()) === 1, "Read the whole flashcard shows it all");
  await page.screenshot({ path: `${SHOTS}next-class-why.png`, fullPage: true });

  // A dialog with more below says so, and scrolls on.
  await page.setViewportSize({ width: 1100, height: 600 });
  await page.goto(`${BASE}/study-sets/${BIO}`);
  await page.getByRole("heading", { name: "Study" }).waitFor({ timeout: 20000 });
  const roundButtons = page.getByRole("list", { name: "Rounds" }).getByRole("button", { name: /^Round \d/ });
  const reading = page.getByRole("button", { name: /^Read the flashcard: / }).filter({ hasText: "organelles" });
  for (let i = 0; i < (await roundButtons.count()) && !(await reading.count()); i++) await roundButtons.nth(i).click();
  await reading.click();
  await page.locator("dialog[open]").getByRole("button", { name: "Show the answer" }).click();
  const more = page.locator("dialog[open] .kit-more");
  await page.waitForTimeout(400);
  check(await more.isVisible(), "a long answer: More below shows");
  const box = page.locator("dialog[open] .kit-scroll");
  const before = await box.evaluate((el) => el.scrollTop);
  await more.click();
  await page.waitForTimeout(700);
  check((await box.evaluate((el) => el.scrollTop)) > before, "More below scrolls on");
  await box.evaluate((el) => el.scrollTo({ top: el.scrollHeight }));
  await page.waitForTimeout(400);
  check(!(await more.isVisible()), "and goes at the end");
  await page.screenshot({ path: `${SHOTS}next-class-more-below.png` });
  await page.keyboard.press("Escape");
  await page.setViewportSize({ width: 1100, height: 900 });

  // A class whose answers can't be saved says so (after the saver's retries: about 15 seconds).
  await page.route("**/api/study-sets/*/answers", (route) => route.abort("internetdisconnected"));
  await page.goto(`${BASE}/study-sets/${BIO}/quiz?ids=${q._id}`);
  await page.getByText("Which organelle translates").first().waitFor({ timeout: 20000 });
  await page.locator("button:has(.rich)").filter({ hasText: "The ribosome" }).click();
  await page.getByRole("button", { name: /^(See results|Next question)/ }).first().click();
  await page.getByRole("alert").filter({ hasText: "Some answers didn't save" }).waitFor({ timeout: 30000 });
  check(true, "a save that fails after its retries: the class says so");
  await page.screenshot({ path: `${SHOTS}next-class-save-failed.png`, fullPage: true });
  await page.unroute("**/api/study-sets/*/answers");
  check(errors.length === 0, `no errors ${errors.join(" | ").slice(0, 300)}`);
} catch (error) {
  stopped(error);
  await page.screenshot({ path: `${SHOTS}next-class-failed.png`, fullPage: true });
} finally {
  await browser.close();
}
finish();
