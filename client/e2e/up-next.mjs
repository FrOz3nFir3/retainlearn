// The classroom's Up next and carrying on a class: the JavaScript set grows to two rounds (as its author, through the
// API); Lee leaves quiz round 1 halfway, opens round 2 (round 2, not round 1 carried on), comes back to round 1
// (carried on, its earlier answers marked, its end in its round); then a flashcard missed before today comes first in
// Up next (the "before today" is set in the database).
// Needs: a fresh seed; the API and the client's dev server. Writes to retainlearn_e2e (lib.mjs's guard).
// Run from client/: node e2e/up-next.mjs
import { BASE, ObjectId, SHOTS, addFlashcard, addQuestion, apiAs, check, collectErrors, finish, launch, saveChanges, signIn, stopped, withE2eDatabase } from "./lib.mjs";

const JS = "000000000000000000000b01";
const CONST_CARD = "000000000000000000000c01";
const LEE = "000000000000000000000a02";

// Setup: six more flashcards, each with a question, so the set has two rounds.
const ada = await apiAs("ada_author");
const before = await (await ada(`/study-sets/${JS}`)).json();
if (before.flashcards.length < 8) {
  const changes = [];
  for (let i = 1; i <= 6; i++) {
    const card = addFlashcard({ question: `<p>What is item ${i}?</p>`, answer: `<p>Item ${i} is the number ${i}.</p>` });
    changes.push(card, addQuestion({ question: `<p>Which number is item ${i}?</p>`, answer: `<p>${i}</p>`, wrongAnswers: [`<p>${i + 10}</p>`, `<p>${i + 20}</p>`], flashcardId: card.id }));
  }
  const saved = await saveChanges(ada, JS, changes);
  if (saved.status !== 200) throw new Error(`setup: ${saved.status} ${await saved.text()}`);
}
const set = await (await ada(`/study-sets/${JS}`)).json();
check(set.flashcards.length === 8 && set.questions.length >= 7, `setup: 8 flashcards and ${set.questions.length} questions`);

const browser = await launch();
const page = await browser.newPage({ viewport: { width: 1100, height: 1000 } });
const errors = collectErrors(page);
const upNext = async () => (await page.getByRole("link", { name: /^Up next: / }).getAttribute("aria-label")) ?? "";
async function answer(n) {
  for (let i = 0; i < n; i++) {
    const options = page.locator("button:has(.rich)");
    await options.first().waitFor({ timeout: 10000 });
    await options.first().click();
    const next = page.getByRole("button", { name: /^(Next question|See results)/ });
    await next.first().click();
    await page.waitForTimeout(300);
  }
}

try {
  await page.goto(`${BASE}/privacy`);
  await signIn(page, "lee_learner");

  // Quiz round 1, two answered, then left.
  await page.goto(`${BASE}/study-sets/${JS}/quiz?round=1`);
  await page.getByText(/^Round 1 of 2/).first().waitFor({ timeout: 20000 });
  await answer(2);
  await page.getByRole("button", { name: "Leave class" }).click();
  await page.getByRole("heading", { name: "Study" }).waitFor({ timeout: 20000 });
  await page.waitForTimeout(800);
  await page.reload();
  await page.getByRole("heading", { name: "Study" }).waitFor({ timeout: 20000 });
  const continuing = await upNext();
  check(/Continue quiz round 1/.test(continuing) && /2 of \d+ answered/.test(continuing), `Up next: the quiz left halfway, in its round (${continuing})`);
  check((await page.getByRole("link", { name: "Continue round 1's quiz" }).count()) === 1, "round 1's quiz button says Continue");
  await page.screenshot({ path: `${SHOTS}up-next-continue.png`, fullPage: true });

  // Round 2 asked for: round 2, not round 1 carried on.
  await page.goto(`${BASE}/study-sets/${JS}/quiz?round=2`);
  await page.getByText(/^Round 2 of 2/).first().waitFor({ timeout: 20000 });
  check((await page.getByText("Picking up where you left off").count()) === 0, "round 2 asked for: round 2, fresh");
  await page.getByRole("button", { name: "Leave class" }).click();

  // Round 1 again: carried on, its two answers marked, its end in its round.
  await page.goto(`${BASE}/study-sets/${JS}/quiz?round=1`);
  await page.getByText("Picking up where you left off: 2 of").waitFor({ timeout: 20000 });
  check((await page.getByText(/^Round 1 of 2/).count()) >= 1, "round 1 carried on keeps its round");
  const marked = await page.locator("ol[aria-label*='answered'] li.bg-mint, ol[aria-label*='answered'] li.bg-danger").count();
  check(marked === 2, `its two earlier answers are marked right or missed, not blank (${marked})`);
  const total = Number((await page.locator("ol[aria-label*='answered']").getAttribute("aria-label")).match(/(\d+) in all/)[1]);
  await answer(total - 2);
  await page.getByRole("heading", { name: "Round 1 done" }).waitFor({ timeout: 15000 });
  check((await page.getByText(/^Round 1 of 2: \d+ of \d+ held as player cards/).count()) === 1, "its end: the round's panel");
  await page.screenshot({ path: `${SHOTS}up-next-carried-end.png`, fullPage: true });

  // A flashcard missed before today: it comes first.
  await withE2eDatabase(async (db) => {
    const yesterday = new Date(Date.now() - 864e5);
    const day = yesterday.toLocaleDateString("en-CA", { timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone });
    await db.collection("progress").updateOne({ userId: new ObjectId(LEE), setId: new ObjectId(JS) }, { $set: { [`flashcards.${CONST_CARD}`]: { seenAt: yesterday, missedOn: day, points: [] } } });
  });
  await page.goto(`${BASE}/study-sets/${JS}`);
  await page.getByRole("heading", { name: "Study" }).waitFor({ timeout: 20000 });
  const missed = await upNext();
  check(/Go over what you missed/.test(missed) && /1 flashcard from before today/.test(missed), `Up next: what you missed before today comes first (${missed})`);
  check((await page.getByText("Next round", { exact: true }).count()) >= 1, "the round list says Next round, since Up next is your misses");
  await page.screenshot({ path: `${SHOTS}up-next-missed.png`, fullPage: true });
  check(errors.length === 0, `no errors ${errors.join(" | ").slice(0, 300)}`);
} catch (error) {
  stopped(error);
  await page.screenshot({ path: `${SHOTS}up-next-failed.png`, fullPage: true });
} finally {
  await browser.close();
}
finish();
