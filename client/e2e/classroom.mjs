// The classroom: what each round shows (Both, Review, Quiz; saved for a signed-in player),
// Up next with a round's review and quiz, a round opened in place with its flashcards and quiz questions, each opening
// to read, your own order (by menu, by dragging, back to the author's; saved; asks before leaving with changes), the
// teacher's desk and the noticeboard; a guest's view.
// Needs: a fresh seed; the API and the client's dev server.
// Run from client/: node e2e/classroom.mjs
import { API, BASE, SHOTS, apiAs, check, collectErrors, finish, launch, signIn, stopped } from "./lib.mjs";

const SET = "000000000000000000000b01";
const ROOM = `${BASE}/study-sets/${SET}`;
const browser = await launch();

async function open(username) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 1000 } });
  const page = await context.newPage();
  const errors = collectErrors(page);
  if (username) {
    await page.goto(`${BASE}/privacy`);
    await signIn(page, username); // throws when refused
    check(true, `${username}: signed in`);
  }
  return { context, page, errors };
}
const dialog = (page) => page.locator("dialog[open]");
const rounds = (page) => page.getByRole("list", { name: "Rounds" });

try {
  // Signed in.
  {
    const { page, errors, context } = await open("lee_learner");
    await page.goto(ROOM);
    await page.getByRole("heading", { name: "Study" }).waitFor({ timeout: 20000 });
    const study = page.getByRole("group", { name: "What each round shows" });
    check((await study.getByRole("radio").count()) === 3, "study view: Both, Review and Quiz");
    const up = page.getByRole("link", { name: /^Up next: / });
    const said = (await up.getAttribute("aria-label")) ?? "";
    check(/Review · \d+ flashcards? now/.test(said) && /Quiz · \d+ questions? after/.test(said), `Up next in Both: the round's review, then its quiz, with their counts (${said})`);
    check((await rounds(page).getByRole("link", { name: /^Review round 1/ }).count()) === 1 && (await rounds(page).getByRole("link", { name: /^Quiz round 1/ }).count()) === 1, "a round's review and quiz, from its row");
    await shot(page, "classroom-both");

    await study.getByText("Quiz", { exact: true }).click();
    await page.waitForFunction(() => !document.querySelector('[aria-label="Rounds"] a[aria-label^="Review round"]'), null, { timeout: 5000 });
    check((await rounds(page).getByRole("link", { name: /^Quiz round 1/ }).count()) === 1, "Quiz: the rows show only the quiz");
    await page.reload();
    await page.getByRole("heading", { name: "Study" }).waitFor({ timeout: 20000 });
    check((await page.getByRole("group", { name: "What each round shows" }).getByRole("radio", { name: "Quiz" }).isChecked()) === true, "the study view is saved (a setting)");
    await page.getByRole("group", { name: "What each round shows" }).getByText("Both", { exact: true }).click();

    // A round, opened in place.
    await rounds(page).getByRole("button", { name: /^Round 1/ }).click();
    check((await rounds(page).getByRole("button", { name: /^Round 1/ }).getAttribute("aria-expanded")) === "true", "a round opens in place");
    check((await rounds(page).getByText(/^Flashcards \(\d+\)$/).count()) === 1 && (await rounds(page).getByText(/^Quiz questions \(\d+\)$/).count()) === 1, "its flashcards and quiz questions");
    await rounds(page).getByRole("button", { name: /^Read the flashcard: / }).first().click();
    await dialog(page).getByRole("button", { name: "Show the answer" }).waitFor();
    check((await dialog(page).getByText("Try to recall it first").count()) === 1, "a flashcard opens to read, its answer behind Show the answer");
    await dialog(page).getByRole("button", { name: "Show the answer" }).click();
    check((await dialog(page).locator(".rich").count()) === 2 && (await dialog(page).getByRole("link", { name: /^Review round 1/ }).count()) === 1, "the answer, and its round's review");
    await dialog(page).getByRole("button", { name: "Close" }).first().click();
    await rounds(page).getByRole("button", { name: /^Read the question: / }).first().click();
    await dialog(page).getByText(/Its choices and answer come in the quiz/).waitFor();
    check((await dialog(page).getByRole("link", { name: /^Quiz round 1/ }).count()) === 1, "a question not tried yet keeps its answer for the quiz");
    await dialog(page).getByRole("button", { name: "Close" }).first().click();

    // Your own order.
    check((await page.getByText("in the author's order").count()) === 1, "rounds in the author's order");
    const before = (await (await fetch(`${API}/study-sets/${SET}`)).json()).flashcards.map((f) => f._id);
    await page.getByRole("button", { name: "Change order" }).click();
    await dialog(page).getByRole("heading", { name: "Order of topics" }).waitFor();
    await dialog(page).getByRole("button", { name: /^Move / }).first().click();
    await page.locator("[data-menu-item]", { hasText: "Move down" }).click();
    await dialog(page).getByText("Order changed").waitFor();
    check(true, "a topic moved by its menu");
    // Leaving with changes asks first.
    await page.keyboard.press("Escape");
    await dialog(page).getByText("Leave without saving your new order?").waitFor({ timeout: 5000 });
    await dialog(page).getByRole("button", { name: "Keep editing" }).click();
    check((await dialog(page).count()) === 1, "Esc with changes asks first, and Keep editing keeps them");
    await shot(page, "classroom-order");
    await dialog(page).getByRole("button", { name: "Save order" }).click();
    await page.getByText("in your order").waitFor({ timeout: 10000 });
    const saved = await savedOrder("lee_learner");
    check(JSON.stringify(saved) === JSON.stringify([before[1], before[0]]), `the order is saved (${JSON.stringify(saved)})`);

    // Dragging a topic back to the top, then the author's order.
    await page.getByRole("button", { name: "Change order" }).click();
    await dialog(page).getByRole("heading", { name: "Order of topics" }).waitFor();
    const grips = dialog(page).locator("[data-topic] button[aria-hidden='true']");
    const second = await grips.nth(1).boundingBox();
    const first = await grips.nth(0).boundingBox();
    await page.mouse.move(second.x + second.width / 2, second.y + second.height / 2);
    await page.mouse.down();
    await page.mouse.move(second.x + second.width / 2, first.y - 10, { steps: 8 });
    await page.mouse.up();
    await dialog(page).getByText("The author's order", { exact: true }).waitFor({ timeout: 5000 });
    check(true, "a topic dragged by its handle (back to the author's order)");
    await dialog(page).getByRole("button", { name: "Save order" }).click();
    await page.getByText("in the author's order").waitFor({ timeout: 10000 });
    check(true, "the author's order again, saved");

    // The teacher's desk and the noticeboard.
    check((await page.getByRole("link", { name: /^Flashcards\s*2 flashcards/ }).count()) === 1, "teacher's desk: the flashcards, with their count");
    check((await page.getByRole("link", { name: /^Suggestions\s*Nothing waiting/ }).count()) === 1, "teacher's desk: suggestions, a learner's own (none; others' are for the reviewers)");
    check((await page.getByRole("heading", { name: "Noticeboard" }).count()) === 1 && (await page.getByText("Edited a flashcard").count()) === 1, "noticeboard: the latest changes");
    await page.getByRole("link", { name: /^Quiz questions\s*1 question/ }).click();
    await page.waitForURL(/\/edit\?view=questions/);
    check(true, "a desk row opens the editor on its tab");
    check(errors.length === 0, `signed in: no errors ${errors.join(" | ").slice(0, 300)}`);
    await context.close();
  }

  // A guest.
  {
    const { page, errors, context } = await open(null);
    await page.goto(ROOM);
    await page.getByRole("heading", { name: "Study" }).waitFor({ timeout: 20000 });
    check((await page.getByRole("link", { name: "Sign in to change the order" }).count()) === 1, "guest: signing in to change the order");
    await page.getByRole("group", { name: "What each round shows" }).getByText("Review", { exact: true }).click();
    await page.waitForFunction(() => !document.querySelector('[aria-label="Rounds"] a[aria-label^="Quiz round"]'), null, { timeout: 5000 });
    check(true, "guest: the study view works for the visit");
    check((await page.getByRole("link", { name: /^See its flashcards/ }).count()) === 1, "guest: the desk links to see the set's parts");
    await shot(page, "classroom-guest");
    check(errors.length === 0, `guest: no errors ${errors.join(" | ").slice(0, 300)}`);
    await context.close();
  }
} catch (error) {
  stopped(error);
} finally {
  await browser.close();
}
// Your saved order, straight from the API (signed in from here).
async function savedOrder(username) {
  const api = await apiAs(username);
  return (await (await api(`/study-sets/${SET}/progress`)).json()).order;
}
async function shot(page, name) {
  await page.screenshot({ path: `${SHOTS}${name}.png`, fullPage: true });
}
finish();
