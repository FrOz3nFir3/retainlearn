// A point-by-point review's keys, and a guest's classes following on from each other (found on production): after a
// click on the bar, 1 and 2 still mark the point and Space still reveals the next one (it used to press the button the
// click had left focused, which React had turned into "Didn't know"); a button pressed from the keyboard hands its
// focus to the first of the new ones; and a guest's quiz after their review starts from what the review did (its
// mastery before is the review's after), its new card saying signing in keeps it.
// Needs: a seed; the API and the client's dev server.
// Run from client/: node e2e/class-keys.mjs
import { BASE, SHOTS, addFlashcard, addQuestion, apiAs, check, collectErrors, finish, launch, saveChanges, stopped } from "./lib.mjs";

const BIO = "000000000000000000000b02";

// Setup, in the biology set: a flashcard of three recall points (a list, each item led by its bold words), and a
// question linked to it.
const ada = await apiAs("ada_author");
const QUESTION = "<p>What are the three stages of cellular respiration?</p>";
let set = await (await ada(`/study-sets/${BIO}`)).json();
if (!set.flashcards.some((f) => f.question === QUESTION)) {
  const card = addFlashcard({
    question: QUESTION,
    answer: "<ul><li><p><strong>Glycolysis:</strong> glucose split in the cytoplasm.</p></li><li><p><strong>Krebs cycle:</strong> in the mitochondrial matrix.</p></li><li><p><strong>Electron transport:</strong> on the inner membrane, making most of the ATP.</p></li></ul>",
  });
  const question = addQuestion({ question: "<p>Where does glycolysis happen?</p>", answer: "<p>In the cytoplasm</p>", wrongAnswers: ["<p>In the nucleus</p>", "<p>On the inner membrane</p>"], flashcardId: card.id });
  const saved = await saveChanges(ada, BIO, [card, question]);
  if (saved.status !== 200) throw new Error(`setup: ${saved.status} ${await saved.text()}`);
  set = await (await ada(`/study-sets/${BIO}`)).json();
}
const flashcard = set.flashcards.find((f) => f.question === QUESTION);
const question = set.questions.find((q) => q.flashcardId === flashcard?._id);
check(!!flashcard && !!question, "setup: a flashcard of three points, with its question");

const browser = await launch();
async function guest() {
  const page = await browser.newPage({ viewport: { width: 1000, height: 900 } });
  // A guest's 401s (no session) are expected, as are aborted requests.
  const errors = collectErrors(page, { ignore: /401|Unauthorized|request has been aborted/i });
  await page.goto(`${BASE}/study-sets/${BIO}/review?ids=${flashcard._id}`);
  await page.getByRole("button", { name: "Reveal Space" }).waitFor({ timeout: 20000 });
  return { page, errors };
}
// The points marked so far, as their cards show them.
const marked = (page) =>
  page.evaluate(() => {
    const points = [...document.querySelectorAll('li[id^="point-"] > div')];
    return { knew: points.filter((p) => p.className.includes("bg-mint-wash")).length, missed: points.filter((p) => p.className.includes("bg-rose-wash")).length };
  });
const focused = (page) => page.evaluate(() => ({ text: document.activeElement?.textContent?.trim() ?? "", visible: document.activeElement?.matches(":focus-visible") ?? false, tag: document.activeElement?.tagName }));
const mastery = async (page) => (await page.getByText("Mastery of this set").locator("..").innerText()).replace(/\s+/g, " ");

try {
  // A: keys after a click on the bar.
  const a = await guest();
  await a.page.getByRole("button", { name: "Reveal Space" }).click();
  // The clicked button is gone, so the focus is on the page (the class's scrolling frame), on no button at all.
  check((await focused(a.page)).tag !== "BUTTON", `A: the clicked Reveal leaves no focus on a button ("Didn't know" took it) (${(await focused(a.page)).tag})`);
  await a.page.keyboard.press("1");
  check(JSON.stringify(await marked(a.page)) === JSON.stringify({ knew: 1, missed: 0 }), "A: 1 after the click marks the point known");
  await a.page.keyboard.press(" ");
  await a.page.getByRole("button", { name: "Knew it 1" }).waitFor({ timeout: 3000 });
  check(JSON.stringify(await marked(a.page)) === JSON.stringify({ knew: 1, missed: 0 }), "A: Space reveals the next point, marking nothing");
  await a.page.keyboard.press("2");
  check(JSON.stringify(await marked(a.page)) === JSON.stringify({ knew: 1, missed: 1 }), "A: 2 marks it missed");
  await a.page.getByRole("button", { name: "Reveal Space" }).click();
  await a.page.keyboard.press(" ");
  check(JSON.stringify(await marked(a.page)) === JSON.stringify({ knew: 1, missed: 1 }), "A: Space on a revealed point does nothing");
  await a.page.keyboard.press("1");
  await a.page.getByText("2/3").waitFor({ timeout: 3000 });
  check(true, "A: the last point marked, 2 of 3 recalled");
  await a.page.keyboard.press("Enter");
  await a.page.getByText("One more go", { exact: true }).waitFor({ timeout: 10000 });
  await a.page.keyboard.press("Space");
  await a.page.keyboard.press("1");
  await a.page.getByRole("button", { name: /See results/ }).waitFor({ timeout: 3000 });
  check(true, "A: Enter goes on to one more go at the point missed, where Space and 1 work too");
  await a.page.keyboard.press("Enter");
  await a.page.getByText("Mastery of this set").waitFor({ timeout: 10000 });
  const reviewMastery = await mastery(a.page);
  check(true, `A: Enter finishes the class (${reviewMastery})`);
  check(a.errors.length === 0, `A: no errors ${a.errors.join(" | ").slice(0, 300)}`);

  // C: the guest's quiz after that review starts from it, and the new card says signing in keeps it.
  await a.page.goto(`${BASE}/study-sets/${BIO}/quiz?ids=${question._id}`);
  await a.page.getByText("A new player card to win").waitFor({ timeout: 20000 });
  await a.page.locator("button:has(.rich)", { hasText: "In the cytoplasm" }).click();
  await a.page.getByText("Sign in and it's yours for the stadium", { exact: false }).waitFor({ timeout: 5000 });
  check(true, "C: a guest's new card: sign in and it's yours for the stadium");
  check((await a.page.getByText(/^\+\d+ XP$/).count()) === 0, "C: no XP floats up for a guest (it comes once they sign in)");
  await a.page.screenshot({ path: `${SHOTS}class-keys-guest-card.png` });
  for (let i = 0; i < 5 && !(await a.page.getByText("Mastery of this set").count()); i++) {
    const next = a.page.getByRole("button", { name: /^(Next question|See results|Finish)/ });
    if (await next.count()) await next.first().click();
    else await a.page.keyboard.press("Enter");
    await a.page.waitForTimeout(500);
  }
  const quizMastery = await mastery(a.page);
  const after = reviewMastery.match(/→ (\d+%)/)?.[1];
  const before = quizMastery.match(/(\d+%) →/)?.[1];
  check(!!after && before === after, `C: the quiz's mastery before is the review's after (review: ${reviewMastery}; quiz: ${quizMastery})`);
  check(a.errors.length === 0, `C: no errors ${a.errors.join(" | ").slice(0, 300)}`);
  await a.page.close();

  // B: a button pressed from the keyboard hands its focus on.
  const b = await guest();
  for (let i = 0; i < 40 && (await focused(b.page)).text !== "Reveal Space"; i++) await b.page.keyboard.press("Tab");
  check((await focused(b.page)).text === "Reveal Space", "B: Tab reaches Reveal");
  await b.page.keyboard.press("Enter");
  let at = await focused(b.page);
  check(at.text === "Didn't know 2" && at.visible, `B: Enter on Reveal hands the focus to "Didn't know", showing (${at.text}, ${at.visible})`);
  await b.page.keyboard.press("Tab");
  await b.page.keyboard.press("Enter");
  at = await focused(b.page);
  check(JSON.stringify(await marked(b.page)) === JSON.stringify({ knew: 1, missed: 0 }) && at.text === "Reveal Space" && at.visible, `B: Enter on "Knew it" marks it and hands the focus to the next Reveal (${at.text})`);
  await b.page.keyboard.press(" ");
  at = await focused(b.page);
  check((await b.page.getByRole("button", { name: "Knew it 1" }).count()) === 1 && at.text === "Didn't know 2", "B: Space on the focused Reveal presses it, and the focus moves on again");
  await b.page.screenshot({ path: `${SHOTS}class-keys-focus.png` });
  check(b.errors.length === 0, `B: no errors ${b.errors.join(" | ").slice(0, 300)}`);
} catch (error) {
  stopped(error);
} finally {
  await browser.close();
}
finish();
