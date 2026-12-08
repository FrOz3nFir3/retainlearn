// A class's progress as it goes, as Lee:
// - a quiz counts as finished with its last answer, before "See results" (so leaving then loses nothing), and going
//   back from its end, its rewards follow as toasts (the XP, the card won, the streak kept);
// - a review left partway through a flashcard carries on there: the points marked still marked, the flashcard done
//   before counted in the notice, the track and the end, and the quiz on its flashcards offered next;
// - a set with no quiz questions says where to add them.
// Needs: a fresh seed; the API and the client's dev server.
// Run from client/: node e2e/class-progress.mjs
import { BASE, SHOTS, addFlashcard, addQuestion, apiAs, check, collectErrors, finish, launch, saveChanges, signIn, stopped } from "./lib.mjs";

const JS = "000000000000000000000b01";
const BIO = "000000000000000000000b02";
const CELL = "000000000000000000000c03"; // Biology's one flashcard, a whole one

const ada = await apiAs("ada_author");
const lee = await apiAs("lee_learner");
const progressOf = async (setId) => (await lee(`/study-sets/${setId}/progress`)).json();
// Waits (up to ms) for test() to come true.
const until = async (test, ms = 8000) => {
  for (const end = Date.now() + ms; Date.now() < end; await new Promise((r) => setTimeout(r, 250))) if (await test()) return true;
  return false;
};
// The points marked so far, as their cards show them.
const marked = (page) =>
  page.evaluate(() => {
    const points = [...document.querySelectorAll('li[id^="point-"] > div')];
    return { knew: points.filter((p) => p.className.includes("bg-mint-wash")).length, missed: points.filter((p) => p.className.includes("bg-rose-wash")).length };
  });

const browser = await launch();
const page = await browser.newPage({ viewport: { width: 1100, height: 950 } });
const errors = collectErrors(page);
try {
  await page.goto(`${BASE}/privacy`);
  await signIn(page, "lee_learner");

  // A set with no quiz questions (Biology, as seeded): its quiz says where to add them.
  await page.goto(`${BASE}/study-sets/${BIO}/quiz`);
  await page.getByText("No quiz questions yet").waitFor({ timeout: 20000 });
  check((await page.getByText("This set has no questions yet. Add some from the teacher's desk.").count()) === 1, "an empty quiz: says where to add questions");

  // A quiz: finished on the account with its last answer, before See results.
  const before = (await progressOf(JS)).quiz?.finished ?? 0;
  await page.goto(`${BASE}/study-sets/${JS}/quiz?round=1`);
  const options = page.locator("button:has(.rich)");
  await options.first().waitFor({ timeout: 20000 });
  for (let i = 0; i < 10 && !(await page.getByRole("button", { name: /^See results/ }).count()); i++) {
    const right = options.filter({ has: page.locator(".rich", { hasText: /^No$/ }) });
    await ((await right.count()) ? right.first() : options.first()).click();
    await page.waitForTimeout(300);
    const next = page.getByRole("button", { name: /^Next question/ });
    if (await next.count()) await next.click();
    await page.waitForTimeout(300);
  }
  check(await until(async () => ((await progressOf(JS)).quiz?.finished ?? 0) === before + 1), "quiz: finished on the account with its last answer, before See results");
  await page.getByRole("button", { name: /^See results/ }).click();
  const back = page.getByRole("link", { name: /^Back to / });
  await back.waitFor({ timeout: 10000 });
  await page.waitForTimeout(1200);
  await page.screenshot({ path: `${SHOTS}class-progress-quiz-end.png` });
  await back.click();
  check(await until(() => page.getByText(/^\+\d+ XP$/).count(), 4000), "back from the end: the XP follows as a toast");
  check(await until(() => page.getByText(/^1 new card for your collection$/).count(), 4000), "and the card won");
  await page.screenshot({ path: `${SHOTS}class-progress-toasts.png` });
  check(await until(() => page.getByText(/^Streak kept: 1 day$/).count(), 5000), "and the streak kept, the day's first class");

  // A review of two flashcards (Biology's, and a new one of three points), left partway through the second.
  const card = addFlashcard({
    question: "<p>What are the three stages of cellular respiration?</p>",
    answer: "<ul><li><p><strong>Glycolysis:</strong> glucose split in the cytoplasm.</p></li><li><p><strong>Krebs cycle:</strong> in the mitochondrial matrix.</p></li><li><p><strong>Electron transport:</strong> on the inner membrane, making most of the ATP.</p></li></ul>",
  });
  const question = addQuestion({ question: "<p>Where does glycolysis happen?</p>", answer: "<p>In the cytoplasm</p>", wrongAnswers: ["<p>In the nucleus</p>", "<p>On the inner membrane</p>"], flashcardId: card.id });
  check((await saveChanges(ada, BIO, [card, question])).status === 200, "setup: a flashcard of three points in Biology, with a question");
  const REVIEW = `${BASE}/study-sets/${BIO}/review?ids=${CELL},${card.id}`;
  await page.goto(REVIEW);
  await page.getByRole("button", { name: /^Show answer/ }).click({ timeout: 20000 });
  await page.getByRole("button", { name: /^Perfect/ }).click();
  await page.getByRole("button", { name: "Reveal Space" }).click();
  await page.getByRole("button", { name: "Knew it 1" }).click();
  check((await page.getByText(/Flashcard 2 of 2, 2 of 4 points/).count()) >= 1, "review: on the second flashcard, one of its points marked");
  await page.getByRole("button", { name: "Leave class" }).click();
  await page.waitForURL(new RegExp(`/study-sets/${BIO}$`), { timeout: 15000 });
  const left = (await until(async () => (await progressOf(BIO)).classInProgress?.marks?.length === 1)) ? (await progressOf(BIO)).classInProgress : null;
  check(left?.index === 1 && left.marks[0]?.knew === true, `left partway: where it stands is saved, the point marked too (${JSON.stringify(left && { index: left.index, marks: left.marks })})`);

  // Carried on: the same flashcard, its point still marked, the first one counted.
  await page.goto(REVIEW);
  await page.getByText("Picking up where you left off: flashcard 2 of 2, 2 of 4 points done.").waitFor({ timeout: 20000 });
  check(true, "carried on: the same flashcard, the one before and the point marked counted");
  check(JSON.stringify(await marked(page)) === JSON.stringify({ knew: 1, missed: 0 }), "the point marked before leaving is still marked");
  const track = await page.locator('[aria-label^="Recall points:"]').first().getAttribute("aria-label");
  check(/, 2 to go$/.test(track ?? ""), `the track: only the two points left to go (${track})`);
  await page.screenshot({ path: `${SHOTS}class-progress-carried-on.png` });
  for (let i = 0; i < 2; i++) {
    await page.getByRole("button", { name: "Reveal Space" }).click();
    await page.getByRole("button", { name: "Knew it 1" }).click();
  }
  check(await until(async () => (await progressOf(BIO)).classInProgress == null), "its last point finishes the class on the account");
  await page.getByRole("button", { name: /^Finish class/ }).click();
  await page.getByText(/^2 flashcards: /).waitFor({ timeout: 10000 });
  check(true, "the end counts the flashcard done before leaving (2 flashcards)");
  check((await page.getByText("Next: 1 quiz question on these flashcards").count()) === 1, "and offers the quiz on them next: their linked question");
  await page.screenshot({ path: `${SHOTS}class-progress-review-end.png` });
  check(errors.length === 0, `no errors ${errors.join(" | ").slice(0, 300)}`);
} catch (error) {
  stopped(error);
} finally {
  await browser.close();
}
finish();
