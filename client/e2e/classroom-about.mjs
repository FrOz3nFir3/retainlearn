// The classroom's header, teacher's desk and About: by @author, your last visit, who you are at the desk (the
// author's set, or your edits are suggestions), its reviewers, and About (topic, subtopic, description, created and
// updated by whom) with its details edited by the author through the editor (Edit details opens them there); your own
// order, a topic moved to a position typed.
// Needs: a seed; the API and the client's dev server.
// Run from client/: node e2e/classroom-about.mjs
import { BASE, SHOTS, apiAs, check, collectErrors, finish, launch, saveChanges, signIn, stopped } from "./lib.mjs";

const JS = "000000000000000000000b01";
const browser = await launch();
async function open(username) {
  const page = await browser.newPage({ viewport: { width: 1000, height: 1100 } });
  const errors = collectErrors(page);
  if (username) {
    await page.goto(`${BASE}/privacy`);
    await signIn(page, username);
  }
  await page.goto(`${BASE}/study-sets/${JS}`);
  await page.getByRole("heading", { name: "Study" }).waitFor({ timeout: 20000 });
  return { page, errors };
}
const about = (page) => page.getByRole("region", { name: "About" });

try {
  // Setup: a third flashcard, so a topic can be moved to a position typed.
  const adaApi = await apiAs("ada_author");
  const content = await (await adaApi(`/study-sets/${JS}`)).json();
  if (content.flashcards.length < 3) {
    const flashcard = { question: "<p>What is a closure?</p>", answer: "<p>A function with the variables it was made with.</p>", recall: null };
    await saveChanges(adaApi, JS, [{ kind: "addFlashcard", id: "0000000000000000000e2e01", flashcard }]);
  }

  // Lee: a learner here.
  const lee = await open("lee_learner");
  check((await lee.page.getByRole("link", { name: "@ada_author" }).first().getAttribute("href")) === "/profile/ada_author", "header: by @ada_author, to their profile");
  check((await lee.page.getByText("Your edits are suggestions").count()) === 1, "desk: Lee's edits are suggestions");
  check((await lee.page.getByText(/^1 reviewer$/).count()) === 1 && (await lee.page.getByRole("link", { name: /Reviewers/ }).count()) === 0, "desk: 1 reviewer, a count (only reviewers open the list)");
  check((await about(lee.page).getByText("Variables, scope and the event loop.").count()) === 1, "About: the description");
  check((await about(lee.page).getByText(/^Created \d+ \w+ \d{4}\. Updated \d+ \w+ \d{4}/).count()) === 1, "About: created and updated");
  check((await about(lee.page).getByRole("link", { name: "Suggest a change" }).getAttribute("href")) === `/study-sets/${JS}/edit?details=open`, "About: Lee can suggest a change, in the editor");
  await lee.page.screenshot({ path: `${SHOTS}classroom-about-lee.png`, fullPage: true });

  // Your order: the author named, each topic's questions under it, a position typed, and the save confirmed.
  await lee.page.getByRole("button", { name: "Change order" }).click();
  const order = lee.page.locator("dialog[open]");
  check((await order.getByText("The author's order stays as @ada_author set it.").count()) === 1, "order: as @ada_author set it");
  await order.getByRole("button", { name: "1 quiz question" }).first().click();
  check((await order.getByRole("list", { name: /^The quiz questions that move with / }).getByText("Can a const binding be reassigned?").count()) === 1, "order: a topic's quiz questions open under it");
  await order.getByRole("button", { name: /^Move / }).last().click();
  await lee.page.getByRole("button", { name: "Move to a position…" }).click();
  await order.getByLabel("Move to").fill("1");
  await order.getByRole("button", { name: "Go" }).click();
  check((await order.getByText("Order changed").count()) === 1, "order: moved to the position typed");
  await order.getByRole("button", { name: "Save order" }).click();
  await lee.page.getByRole("status").filter({ hasText: "Saved: the rounds follow your order." }).waitFor({ timeout: 10000 });
  check(true, "order: the save is confirmed");
  check(lee.errors.length === 0, `Lee: no errors ${lee.errors.join(" | ").slice(0, 300)}`);
  await lee.page.close();

  // Ada: her set, its details changed in the editor.
  const ada = await open("ada_author");
  check((await ada.page.getByText("Your set", { exact: true }).count()) === 1, "desk: Ada's set");
  check((await ada.page.getByRole("link", { name: /Reviewers/ }).count()) === 1, "desk: a reviewer opens the reviewers");
  // Edit details: the editor, with the details open; changed there, then saved with the editor's bar.
  await about(ada.page).getByRole("link", { name: "Edit details" }).click();
  await ada.page.waitForURL(new RegExp(`/study-sets/${JS}/edit\\?details=open$`), { timeout: 15000 });
  const dialog = ada.page.locator("dialog[open]");
  await dialog.waitFor({ timeout: 10000 });
  const description = dialog.locator("[contenteditable='true']").first();
  await description.click();
  await ada.page.keyboard.press("End");
  await ada.page.keyboard.type(" And closures.");
  await dialog.getByRole("button", { name: "Update details" }).click();
  await ada.page.getByRole("button", { name: "Save changes" }).click();
  await ada.page.getByText(/^Saved \d+ changes?\./).waitFor({ timeout: 10000 });
  check(true, "About: Edit details opens them in the editor, saved there");
  await ada.page.goto(`${BASE}/study-sets/${JS}`);
  await about(ada.page).getByText(/And closures\./).waitFor({ timeout: 15000 });
  check(true, "About: the new description shows");
  check((await about(ada.page).getByRole("link", { name: "@ada_author" }).count()) === 1, "About: updated by @ada_author");
  await ada.page.screenshot({ path: `${SHOTS}classroom-about-ada.png`, fullPage: true });
  check(ada.errors.length === 0, `Ada: no errors ${ada.errors.join(" | ").slice(0, 300)}`);
  await ada.page.close();

  // A guest: told signing in saves a class.
  const guest = await open(null);
  check((await guest.page.getByText("You're studying as a guest.").count()) === 1, "guest: the note says signing in saves a class");
  check((await guest.page.getByText(/^1 reviewer$/).count()) === 1, "guest: the reviewers' count");
  check(guest.errors.length === 0, `guest: no errors ${guest.errors.join(" | ").slice(0, 300)}`);
} catch (error) {
  stopped(error);
} finally {
  await browser.close();
}
finish();
