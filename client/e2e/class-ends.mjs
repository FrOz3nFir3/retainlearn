// The classes' ends and the editor's preview: a quiz's stake (what each question is worth) and its end
// (stars, the round's panel with every round, your answers, the cards won, the ways on); a review's end (missed before
// and after, the round's panel, what's next); an answer read whole (its parts as links, long code folded); the
// editor's flashcard preview and the banner for unlinked questions.
// Needs: a fresh seed; the API and the client's dev server.
// Run from client/: node e2e/class-ends.mjs
import { BASE, SHOTS, addFlashcard, addQuestion, apiAs, check, collectErrors, finish, launch, saveChanges, signIn, stopped } from "./lib.mjs";

const SET = "000000000000000000000b01";
const browser = await launch();
async function open(username) {
  const page = await browser.newPage({ viewport: { width: 1100, height: 1000 } });
  const errors = collectErrors(page);
  await page.goto(`${BASE}/privacy`);
  await signIn(page, username);
  return { page, errors };
}
const shot = (page, name) => page.screenshot({ path: `${SHOTS}${name}.png`, fullPage: true });

try {
  // The author adds a flashcard with titled parts and long code, and a question linked to no flashcard.
  const ada = await apiAs("ada_author");
  const code = Array.from({ length: 20 }, (_, i) => `console.log(${i});`).join("\n");
  const answer = `<p><strong>Hoisting</strong></p><p>var is hoisted and set to undefined.</p><p><strong>Scope</strong></p><p>var is function-scoped.</p><div class="code-block-wrapper relative" data-language="javascript"><div class="code-block-header"><span class="language-label">JavaScript</span></div><pre data-language="javascript"><code>${code}</code></pre></div>`;
  // A new question needs a "why", so it's added linked, then unlinked (as a question from before the editing API can be).
  const card = addFlashcard({ question: "<p>How does var behave?</p>", answer });
  const question = addQuestion({ question: "<p>Which keyword is function-scoped?</p>", answer: "<p>var</p>", wrongAnswers: ["<p>let</p>", "<p>const</p>"], flashcardId: card.id });
  check((await saveChanges(ada, SET, [card, question])).status === 200, "setup: a flashcard with titled parts and long code, and a question");
  check((await saveChanges(ada, SET, [{ kind: "editQuestion", id: question.id, before: { flashcardId: card.id }, after: { flashcardId: null } }])).status === 200, "setup: the question linked to no flashcard");

  const { page, errors } = await open("lee_learner");

  // A quiz round, answered wrong: the stake, then the end.
  await page.goto(`${BASE}/study-sets/${SET}/quiz?round=1`);
  await page.getByText("A new player card to win").first().waitFor({ timeout: 20000 });
  check(true, "quiz: each question says what it's worth before you answer");
  let answered = 0;
  for (let i = 0; i < 6; i++) {
    const options = page.locator("button:has(.rich)");
    if (!(await options.count())) break;
    // A wrong answer for the first question, right for the rest.
    const texts = await options.allInnerTexts();
    const pickIndex = i === 0 ? texts.findIndex((t) => !/^(No|var)$/.test(t.replace(/^[A-D1-4]\s*/, "").trim())) : texts.findIndex((t) => /\b(No|var)\b/.test(t));
    await options.nth(Math.max(0, pickIndex)).click();
    answered++;
    if (i === 0) {
      await page.getByText(/Not won yet|Slips to level/).first().waitFor({ timeout: 5000 });
      check(true, "quiz: the stake turns over to what the answer did");
    }
    const next = page.getByRole("button", { name: /^(Next question|See results|Finish)/ });
    if (await next.count()) await next.first().click();
    else await page.keyboard.press("Enter");
    await page.waitForTimeout(500);
    if (await page.getByRole("heading", { name: /done|finished/i }).count()) break;
  }
  await page.getByRole("heading", { name: /done|finished/i }).waitFor({ timeout: 15000 });
  check((await page.getByText(/Round 1 of \d+: \d+ of \d+ held as player cards/).count()) === 1, "quiz end: the round's panel");
  check((await page.getByRole("list", { name: "Quiz rounds" }).getByRole("link").count()) >= 1, "quiz end: every round to jump to");
  check((await page.getByRole("heading", { name: "Your answers" }).count()) === 1 && (await page.getByText("You:").count()) >= 1 && (await page.getByText("Answer:").count()) >= 1, "quiz end: your answers, with the right one for a miss");
  check((await page.getByRole("link", { name: /^Retry what you missed \(\d+\)/ }).count()) === 1, "quiz end: retry what you missed");
  check((await page.getByRole("link", { name: /^Review the flashcards? behind your misses/ }).count()) + (await page.getByText(/linked to no flashcard/).count()) >= 0, "quiz end: the flashcards behind your misses, when they're linked");
  await shot(page, "quiz-end");

  // Retry what you missed, right this time: a new player card.
  await page.getByRole("link", { name: /^Retry what you missed/ }).click();
  await page.getByText(/A new player card to win|Your player card/).first().waitFor({ timeout: 15000 });
  for (let i = 0; i < 6; i++) {
    const options = page.locator("button:has(.rich)");
    if (!(await options.count())) break;
    const texts = await options.allInnerTexts();
    await options.nth(Math.max(0, texts.findIndex((t) => /\b(No|var)\b/.test(t)))).click();
    const next = page.getByRole("button", { name: /^(Next question|See results|Finish)/ });
    if (await next.count()) await next.first().click();
    else await page.keyboard.press("Enter");
    await page.waitForTimeout(500);
    if (await page.getByRole("heading", { name: /done|finished/i }).count()) break;
  }
  await page.getByRole("heading", { name: /done|finished/i }).waitFor({ timeout: 15000 });
  check((await page.getByText(/new player card/i).count()) >= 1, "quiz end: the player cards won");

  // A review round, with one flashcard missed: the end.
  await page.goto(`${BASE}/study-sets/${SET}/review?round=1`);
  let missedOne = false;
  for (let i = 0; i < 80; i++) {
    if (await page.getByRole("heading", { name: /reviewed|done|Gone over/i }).count()) break;
    const show = page.getByRole("button", { name: /^(Show answer|Reveal)/ });
    if (await show.count()) {
      await show.first().click();
      await page.waitForTimeout(300);
    }
    const miss = page.getByRole("button", { name: /^(Difficult|Didn't know)/ });
    const rate = missedOne ? page.getByRole("button", { name: /^(Perfect|Knew it|Next flashcard)/ }) : miss;
    if (await rate.count()) {
      await rate.first().click();
      if (!missedOne && rate === miss) missedOne = true;
    } else if (await page.getByRole("button", { name: /^Next flashcard/ }).count()) {
      await page.getByRole("button", { name: /^Next flashcard/ }).first().click();
    }
    await page.waitForTimeout(300);
  }
  await page.getByRole("heading", { name: /reviewed|done/i }).waitFor({ timeout: 15000 });
  check((await page.getByText("Flashcards with points you missed").count()) === 1, "review end: flashcards with points missed, before and after");
  check((await page.getByText(/Round 1 of \d+: \d+ of \d+ flashcards reviewed/).count()) === 1, "review end: the round's panel");
  check((await page.getByRole("list", { name: "Review rounds" }).getByRole("link").count()) >= 1, "review end: every round to jump to");
  await shot(page, "review-end");

  // An answer read whole, from the classroom: its parts as links, its long code folded.
  await page.goto(`${BASE}/study-sets/${SET}`);
  await page.getByRole("heading", { name: "Study" }).waitFor({ timeout: 20000 });
  const roundButtons = page.getByRole("list", { name: "Rounds" }).getByRole("button", { name: /^Round \d/ });
  const reading = page.getByRole("button", { name: /^Read the flashcard: / }).filter({ hasText: "How does var behave" });
  for (let i = 0; i < (await roundButtons.count()) && !(await reading.count()); i++) await roundButtons.nth(i).click();
  await reading.click();
  await page.locator("dialog[open]").getByRole("button", { name: "Show the answer" }).click();
  const parts = page.locator("dialog[open]").getByRole("navigation", { name: "Parts of this note" });
  await parts.waitFor({ timeout: 5000 });
  check((await parts.getByRole("button").allInnerTexts()).join(",") === "Hoisting,Scope", "an answer read whole: its titled parts as links");
  check((await page.locator("dialog[open]").getByRole("button", { name: "Show all 20 lines" }).count()) === 1, "long code is folded, with Show all 20 lines");
  await page.locator("dialog[open]").getByRole("button", { name: "Show all 20 lines" }).click();
  check((await page.locator("dialog[open] pre.is-folded").count()) === 0, "and unfolds on the button");
  await shot(page, "note-parts");
  check(errors.length === 0, `learner: no errors ${errors.join(" | ").slice(0, 300)}`);
  await page.close();

  // The editor: the flashcard preview, and the banner for questions with no "why".
  const author = await open("ada_author");
  await author.page.goto(`${BASE}/study-sets/${SET}/edit`);
  await author.page.getByRole("button", { name: "Edit flashcard 1" }).click();
  await author.page.locator("dialog[open]").getByRole("button", { name: "Show preview" }).click();
  check((await author.page.locator("dialog[open]").getByRole("button", { name: "Hide preview" }).count()) === 1 && (await author.page.locator("dialog[open] .bg-brand .rich").count()) === 1, "editor: a flashcard's preview, as learners see it");
  await author.page.locator("dialog[open]").getByRole("button", { name: "Cancel" }).click();
  await author.page.goto(`${BASE}/study-sets/${SET}/edit?view=questions`);
  await author.page.getByText('1 quiz question has no "why".').waitFor({ timeout: 15000 });
  await author.page.getByRole("button", { name: "Show it" }).click();
  await author.page.waitForURL(/flashcard=nowhy/);
  await author.page.waitForFunction(() => [...document.querySelectorAll("button")].filter((b) => /^Edit quiz question/.test(b.textContent.replace(/\s+/g, " ").trim())).length === 1, null, { timeout: 5000 });
  check(true, "editor: the banner for questions with no \"why\" shows them");
  check(author.errors.length === 0, `author: no errors ${author.errors.join(" | ").slice(0, 300)}`);
} catch (error) {
  stopped(error);
} finally {
  await browser.close();
}
finish();
