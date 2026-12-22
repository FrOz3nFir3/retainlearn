// The editor end to end. A guest looks. The author (a reviewer of the set: her changes save) makes changes that wait,
// marked, until the bar saves them, and are kept over a reload; adds a flashcard in rich text and a quiz question with
// its difficulty and explanation; moves, pastes, discards, links questions with no "why", deletes with Undo; edits the
// details and undoes that save from the history; adds and removes a reviewer; settles a clash between two of her
// tabs. A contributor's changes go as one suggestion, updated once; he reads "Why?" with the explanation in the quiz
// and reports the set; the author accepts one of his changes and declines the rest. Checked in the page and through
// the API.
// Needs: a fresh seed; the API and the client's dev server. Signs in 3 times (the API allows 10 in 15 minutes).
// Run from client/: node e2e/editor.mjs
import { API, BASE, END_OF_FIELD, SHOTS, check, collectErrors, finish, launch, signIn, stopped } from "./lib.mjs";

const SET = "000000000000000000000b01";
const EDIT = `${BASE}/study-sets/${SET}/edit`;
const browser = await launch();
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const content = async () => (await fetch(`${API}/study-sets/${SET}`)).json();
const shot = (page, name) => page.screenshot({ path: `${SHOTS}editor-${name}.png`, fullPage: true });

async function open(username) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const page = await context.newPage();
  // Requests the API refuses (403) aren't the page's errors here.
  const errors = collectErrors(page, { ignore: /403|Forbidden|Failed to load resource/ });
  if (username) {
    await page.goto(`${BASE}/privacy`);
    await signIn(page, username); // throws when refused
    check(true, `${username}: signed in`);
  }
  return { context, page, errors };
}
const tabs = (page) => page.locator('[aria-label="Parts of the study set"] > button');
const tabNames = async (page) => (await tabs(page).allInnerTexts()).map((t) => t.replace(/\s+/g, " ").trim());
const rows = (page) => page.locator('[role="tabpanel"] li[data-item]');
const dialog = (page) => page.locator("dialog[open]");
const editor = (page, name) => dialog(page).getByRole("textbox", { name, exact: true });
const toolbarButton = (page, field, name) => dialog(page).getByRole("toolbar", { name: `${field}: formatting` }).getByRole("button", { name, exact: true });
const closed = (page) => page.waitForFunction(() => !document.querySelector("dialog[open]"), null, { timeout: 5000 });
// The bar's count of your changes ("3 changes not saved yet."), or 0 when it's gone.
const pending = async (page) => {
  const text = await page.getByText(/^\d+ changes? not (saved|sent) yet\./).first().textContent({ timeout: 1000 }).catch(() => null);
  return text ? Number(text.match(/^\d+/)[0]) : 0;
};
// Saves with the bar's button, and waits for its toast ("Saved 3 changes.").
async function saveAll(page, what) {
  const n = await pending(page);
  await page.getByRole("button", { name: "Save changes" }).click();
  await page.getByText(`Saved ${n} change${n === 1 ? "" : "s"}.`).waitFor({ timeout: 10000 });
  await page.getByText(/not saved yet\./).waitFor({ state: "detached", timeout: 5000 });
  check(true, `${what}: saved ${n}, and the bar goes`);
}

try {
  const seeded = await content();

  // A guest.
  {
    const { page, errors, context } = await open(null);
    await page.goto(EDIT);
    await page.getByRole("heading", { name: "Edit: Fundamentals" }).waitFor({ timeout: 20000 });
    await page.getByText("Sign in to edit.").waitFor({ timeout: 10000 });
    check(true, "guest: the editor opens with its sign-in note");
    check(same(await tabNames(page), ["Flashcards 2", "Quiz questions 1", "History"]), `guest: tabs ${JSON.stringify(await tabNames(page))}`);
    check((await page.getByRole("button", { name: /New flashcard/ }).count()) === 0 && (await page.getByRole("link", { name: "Sign in to add flashcards" }).count()) === 1, "guest: no New flashcard, a way to sign in instead");
    check((await page.getByRole("checkbox").count()) === 0 && (await page.getByRole("button", { name: /^Move / }).count()) === 0, "guest: nothing to select or move");
    await page.getByRole("button", { name: "View flashcard 1" }).click();
    await dialog(page).getByRole("heading", { name: "Flashcard 1" }).waitFor();
    check((await dialog(page).getByRole("link", { name: "Sign in to edit" }).count()) === 1, "guest: a flashcard opens to read, with Sign in to edit");
    await dialog(page).getByRole("button", { name: "Close" }).first().click();
    await tabs(page).filter({ hasText: "History" }).click();
    await page.getByText("Edited a flashcard").waitFor({ timeout: 10000 });
    check(new URL(page.url()).searchParams.get("view") === "history", "guest: the history tab, in the address");
    check((await page.getByRole("button", { name: "Undo this save" }).count()) === 0, "guest: no undo");
    check(errors.length === 0, `guest: no errors ${errors.join(" | ").slice(0, 300)}`);
    await context.close();
  }

  // The author.
  const A = await open("ada_author");
  {
    const { page } = A;
    await page.goto(EDIT);
    await page.getByRole("heading", { name: "Edit: Fundamentals" }).waitFor({ timeout: 20000 });
    await page.getByRole("button", { name: "New flashcard" }).waitFor({ timeout: 10000 });
    check(same(await tabNames(page), ["Flashcards 2", "Quiz questions 1", "Suggestions 0", "Reviewers 1", "History"]), `author: tabs ${JSON.stringify(await tabNames(page))}`);
    check((await page.getByText("You're a reviewer here:").count()) === 1 && (await page.getByText("Sign in to edit.").count()) === 0, "author: the reviewer's note");

    // Tabs by keyboard: arrows move, Enter picks.
    await tabs(page).first().focus();
    await page.keyboard.press("ArrowRight");
    const focusedTab = await page.evaluate(() => document.activeElement?.textContent?.trim());
    check(/^Quiz questions/.test(focusedTab ?? ""), `tabs: ArrowRight moves focus (${focusedTab})`);
    await page.keyboard.press("Enter");
    await page.waitForURL(/view=questions/);
    check(true, "tabs: Enter picks it");
    await tabs(page).first().click();

    // A new flashcard, in rich text: it waits in your changes.
    await page.getByRole("button", { name: "New flashcard" }).click();
    await dialog(page).getByRole("heading", { name: "New flashcard" }).waitFor();
    check(await page.evaluate(() => document.activeElement?.getAttribute("contenteditable") === "true"), "new flashcard: focus starts in the question");
    await editor(page, "Question").click();
    await page.keyboard.type("What does `let` declare?");
    check((await editor(page, "Question").innerHTML()).includes('<span class="inline-code">let</span>'), "rich text: `backticks` make inline code");
    await editor(page, "Answer").click();
    await toolbarButton(page, "Answer", "Bulleted list").click();
    await page.keyboard.press("ControlOrMeta+B");
    await page.keyboard.type("Scope:");
    await page.keyboard.press("ControlOrMeta+B");
    await page.keyboard.type(" the block it's written in.");
    await page.keyboard.press("Enter");
    await page.keyboard.press("ControlOrMeta+B");
    await page.keyboard.type("Reassigning:");
    await page.keyboard.press("ControlOrMeta+B");
    await page.keyboard.type(" allowed, unlike const.");
    await page.keyboard.press("Enter");
    await page.keyboard.press("Enter"); // out of the list
    await toolbarButton(page, "Answer", "Code block").click();
    await page.keyboard.type("let x = 1;");
    await dialog(page).getByLabel("Language").selectOption("typescript");
    const recall = await dialog(page).getByText(/^(Reviewed in \d+ recall points?|Reviewed as one card|No recall points yet)$/).first().textContent({ timeout: 5000 });
    check(recall === "Reviewed in 2 recall points", `new flashcard: its recall points are shown as you write (${recall})`);
    await shot(page, "new-flashcard");
    await dialog(page).getByRole("button", { name: "Add flashcard" }).click();
    await closed(page);
    await page.getByText("1 change not saved yet. Only you can see it.").waitFor({ timeout: 5000 });
    check((await rows(page).nth(2).getByText("New, not saved yet").count()) === 1, "new flashcard: in the list, marked New; the bar counts it");
    check((await content()).flashcards.length === 2, "API: nothing saved yet");

    // Kept on this device over a reload.
    await page.reload();
    await page.getByText("You have 1 change from earlier today that isn't saved.").waitFor({ timeout: 20000 });
    check((await rows(page).count()) === 3, "reload: the change was kept on this device, and a note says so");
    await page.getByRole("button", { name: "Review", exact: true }).first().click();
    await dialog(page).getByRole("heading", { name: "Your changes" }).waitFor();
    check((await dialog(page).getByText("New flashcard 3", { exact: true }).count()) === 1, "Review: your changes listed");
    await dialog(page).getByRole("button", { name: "Done" }).click();
    await closed(page);
    check((await page.getByText(/from earlier today/).count()) === 0, "Review: the note goes once seen");

    // Editing flashcard 1: marked Edited.
    await page.getByRole("button", { name: "Edit flashcard 1" }).click();
    await dialog(page).getByText("No changes yet").waitFor();
    check(await dialog(page).getByRole("button", { name: "Update flashcard" }).isDisabled(), "edit: Update waits for a change");
    await editor(page, "Question").click();
    await page.keyboard.press(END_OF_FIELD);
    await page.keyboard.type(" (since ES2015)");
    await dialog(page).getByRole("button", { name: "Update flashcard" }).click();
    await closed(page);
    check((await rows(page).nth(0).getByText("Edited, not saved yet").count()) === 1, "edit: flashcard 1 marked Edited");

    // Moving: a saved flashcard changes the order (which can be undone); a new one just goes elsewhere. Said, and focus
    // stays on the button.
    await page.getByRole("button", { name: "Move flashcard 2 up" }).click();
    await page.getByRole("button", { name: "Undo the new order" }).waitFor({ timeout: 5000 });
    await page.getByRole("button", { name: "Undo the new order" }).click();
    await page.waitForFunction(() => document.querySelectorAll('[role="tabpanel"] li[data-item]')[0]?.textContent?.includes("What does const declare?"), null, { timeout: 5000 });
    check((await page.getByRole("button", { name: "Undo the new order" }).count()) === 0, "move: a saved flashcard's move, undone with Undo the new order");
    await page.getByRole("button", { name: "Move flashcard 3 up" }).click();
    await page.waitForFunction(() => document.querySelectorAll('[role="tabpanel"] li[data-item]')[1]?.textContent?.includes("What does let declare?"), null, { timeout: 5000 });
    check((await page.getByText("Moved flashcard 3 to 2nd.").count()) === 1, "move: the new flashcard is second, and that's said");
    check((await page.evaluate(() => document.activeElement?.getAttribute("data-move"))) === "up", "move: focus stays on the button");

    // A quiz question from flashcard 2, linked to it, with its difficulty and explanation.
    await page.getByRole("button", { name: "Add a Question linked to flashcard 2" }).click();
    await dialog(page).getByRole("heading", { name: "New quiz question" }).waitFor();
    check((await dialog(page).getByLabel("The flashcard that teaches it").inputValue()).startsWith("Flashcard 2: "), "new question: linked to the flashcard it came from");
    await editor(page, "Question").click();
    await page.keyboard.type("Which keyword declares a block-scoped variable you can reassign?");
    await dialog(page).getByRole("button", { name: "Add question", exact: true }).click();
    check((await dialog(page).getByText("Add the correct answer.").count()) === 1 && (await dialog(page).getByText("Write this option, or remove it.").count()) >= 1, "new question: what's missing is said");
    await editor(page, "Correct answer").click();
    await page.keyboard.type("let");
    await editor(page, "Wrong option 1").click();
    await page.keyboard.type("var");
    await editor(page, "Wrong option 2").click();
    await page.keyboard.type("LET");
    while (await dialog(page).getByRole("button", { name: "Remove wrong option 3" }).count()) await dialog(page).getByRole("button", { name: "Remove wrong option 3" }).click();
    await dialog(page).getByRole("button", { name: "Add question", exact: true }).click();
    check((await dialog(page).getByText("It's the same as the correct answer.").count()) === 1, "new question: an option the same as the answer is caught");
    await editor(page, "Wrong option 2").click();
    await page.keyboard.press("ControlOrMeta+A");
    await page.keyboard.type("function");
    await dialog(page).locator("label", { hasText: /^Hard$/ }).click();
    check(await dialog(page).getByRole("radio", { name: "Hard" }).isChecked(), "new question: its difficulty picked");
    await editor(page, "Explanation").click();
    await page.keyboard.type("let makes a block-scoped variable you can reassign; const can't be reassigned, and var is function-scoped.");
    await dialog(page).getByRole("button", { name: "Add question", exact: true }).click();
    await closed(page);

    await saveAll(page, "the new flashcard, the edit, the move and the question");
    let set = await content();
    const added = set.flashcards[1];
    check(set.flashcards.length === 3 && added?.question.includes('<span class="inline-code">let</span>'), "API: the new flashcard is second, with inline code as the editor saves it");
    check(
      added?.answer.includes('<div class="code-block-wrapper relative" data-language="typescript"><div class="code-block-header') &&
        added.answer.includes('<span class="language-label font-medium">TypeScript</span></div><pre data-language="typescript" class="!mt-0 !rounded-t-none"><code>let x = 1;</code></pre></div>') &&
        added.answer.includes("<ul><li><p><strong>Scope:</strong>"),
      "API: the list with bold labels, and the code block in the editor's format with its language",
    );
    check(set.flashcards[0].question.includes("(since ES2015)") && set.flashcards[0].answer === seeded.flashcards[0].answer, "API: flashcard 1's question changed, its answer untouched");
    const q = set.questions[1];
    check(
      set.questions.length === 2 && q.answer === "<p>let</p>" && same(q.wrongAnswers, ["<p>var</p>", "<p>function</p>"]) && q.flashcardId === added._id && q.difficulty === "hard" && q.explanation.includes("function-scoped"),
      `API: the question, its options, its link, difficulty and explanation (${JSON.stringify({ ...q, question: undefined })})`,
    );
    check((await rows(page).filter({ hasText: "not saved yet" }).count()) === 0, "saved: no row is marked any more");

    // Pasting several flashcards, then discarding them.
    await page.getByRole("button", { name: "Paste several" }).click();
    await dialog(page).getByLabel("Your flashcards").fill("What is hoisting?\nDeclarations move to the top of their scope.\n\nWhat is a closure?\nA function with the variables around it when it was made.");
    await dialog(page).getByRole("list", { name: "The flashcards found" }).getByRole("listitem").nth(1).waitFor({ timeout: 5000 });
    await dialog(page).getByRole("button", { name: "Add 2 flashcards" }).click();
    await closed(page);
    check((await rows(page).count()) === 5 && (await pending(page)) === 2, "paste: two flashcards from one paste, at the end");
    await page.getByRole("button", { name: "Discard all" }).click();
    await dialog(page).getByRole("button", { name: "Discard" }).click();
    await page.getByText("Discarded 2 changes.").waitFor({ timeout: 5000 });
    check((await rows(page).count()) === 3 && (await pending(page)) === 0, "discard: back to the saved set");

    // Quiz questions with no "why": pasted, then linked to their best match.
    await tabs(page).filter({ hasText: "Quiz questions" }).click();
    await page.getByRole("button", { name: "Paste several" }).click();
    await dialog(page)
      .getByLabel("Your quiz questions")
      .fill("When does the event loop run queued callbacks?\tWhen the call stack is empty\tRight away\tNever\nWhat does const declare?\tA binding that can't be reassigned\tA function\tA loop");
    await dialog(page).getByRole("list", { name: "The quiz questions found" }).getByRole("listitem").nth(1).waitFor({ timeout: 5000 });
    await dialog(page).getByRole("button", { name: "Add 2 quiz questions" }).click();
    await closed(page);
    await page.getByText('2 quiz questions have no "why".').waitFor({ timeout: 5000 });
    check(true, "paste: two questions, and the banner says they have no \"why\"");
    await page.getByRole("button", { name: "Link them" }).click();
    await dialog(page).getByRole("button", { name: "Link each to its best match (2)" }).click();
    await dialog(page).getByText("Linked 2 quiz questions to their best match. Check each one.").waitFor({ timeout: 5000 });
    await dialog(page).getByRole("button", { name: "Done" }).click();
    await closed(page);
    check((await page.getByText(/no "why"\./).count()) === 0, "link: each linked to its best match, and the banner goes");
    await saveAll(page, "the pasted questions");
    set = await content();
    check(
      set.questions.length === 4 && set.questions[2].flashcardId === seeded.flashcards[1]._id && set.questions[3].flashcardId === seeded.flashcards[0]._id,
      "API: the pasted questions, linked to the event loop's and const's flashcards",
    );

    // Deleting: at once, with Undo; saved when you save.
    await page.getByRole("button", { name: "Delete quiz question 4" }).click();
    await rows(page).nth(3).getByText("Deleted, not saved yet").waitFor({ timeout: 5000 });
    // Focus moves on the next frame (focusSoon).
    const onUndo = await page.waitForFunction(() => document.activeElement?.hasAttribute("data-undo"), null, { timeout: 2000 }).then(() => true, () => false);
    check(onUndo, `delete: marked Deleted, focus on its Undo (${await page.evaluate(() => document.activeElement?.outerHTML.slice(0, 120))})`);
    await page.getByRole("button", { name: "Undo the change to the deleted quiz question" }).click();
    check((await rows(page).filter({ hasText: "not saved yet" }).count()) === 0 && (await pending(page)) === 0, "delete: Undo brings it back");
    await page.getByRole("button", { name: "Delete quiz question 4" }).click();
    await saveAll(page, "the deletion");
    check((await content()).questions.length === 3, "API: the question is gone");

    // Details: changed, saved, then the save undone from the history.
    await page.getByRole("button", { name: "Details", exact: true }).click();
    await dialog(page).getByLabel("Subtopic").fill("Fundamentals and scope");
    await editor(page, "Description").click();
    await page.keyboard.press("ControlOrMeta+A");
    await page.keyboard.type("Variables, scope and the event loop, with code.");
    await dialog(page).getByRole("button", { name: "Update details" }).click();
    await closed(page);
    check((await page.getByRole("button", { name: /^Details.*changed$/ }).count()) === 1, "details: the button says they changed");
    await saveAll(page, "the details");
    await page.getByRole("heading", { name: "Edit: Fundamentals and scope" }).waitFor({ timeout: 10000 });
    set = await content();
    check(set.subtopic === "Fundamentals and scope" && set.topic === "JavaScript" && set.description === "<p>Variables, scope and the event loop, with code.</p>", `API: the subtopic and description changed, the topic didn't (${set.description})`);

    await tabs(page).filter({ hasText: "History" }).click();
    const latest = page.locator('[role="tabpanel"] ol > li').first();
    await latest.getByRole("button", { name: "Undo this save" }).waitFor({ timeout: 10000 });
    await latest.getByText("Show the 1 change").click();
    check((await latest.getByText("Fundamentals and scope").count()) >= 1, "history: the newest save, its change before and after");
    await latest.getByRole("button", { name: "Undo this save" }).click();
    await dialog(page).getByRole("button", { name: "Undo the save" }).click();
    await page.getByText("Undid the save: 1 change reversed.").waitFor({ timeout: 10000 });
    await page.getByRole("heading", { name: "Edit: Fundamentals", exact: true }).waitFor({ timeout: 10000 });
    set = await content();
    check(set.subtopic === "Fundamentals" && set.description === seeded.description, "undo: the details are as they were");
    await page.getByText(/^Undone by Ada Author/).waitFor({ timeout: 10000 });
    check((await page.getByText("Undid a save").count()) >= 1, "history: the undo is a save of its own, and the undone one says so");
    await shot(page, "history");

    // Reviewers.
    await tabs(page).filter({ hasText: "Reviewers" }).click();
    await page.getByRole("tabpanel").getByText("Ada Author").first().waitFor();
    await page.getByLabel("Find someone to add").fill("lee");
    await page.getByRole("button", { name: "Add Lee Learner" }).click();
    await page.getByText("Lee Learner is a reviewer now: their changes save at once, and they decide on suggestions.").waitFor({ timeout: 10000 });
    await page.waitForFunction(() => [...document.querySelectorAll('[aria-label="Parts of the study set"] > button')].some((b) => b.textContent.replace(/\s+/g, "") === "Reviewers2"), null, { timeout: 5000 });
    check(true, "reviewers: Lee added");
    await page.getByRole("button", { name: "Remove Lee Learner" }).click();
    await dialog(page).getByRole("button", { name: "Remove" }).click();
    await page.getByText("Lee Learner is no longer a reviewer.").waitFor({ timeout: 10000 });
    await page.waitForFunction(() => [...document.querySelectorAll('[aria-label="Parts of the study set"] > button')].some((b) => b.textContent.replace(/\s+/g, "") === "Reviewers1"), null, { timeout: 5000 });
    check(true, "reviewers: Lee removed");

    // Suggestions: none waiting (the seed's one from the old editor had left its queue, so migration 0009 removed it).
    await tabs(page).filter({ hasText: "Suggestions" }).click();
    await page.getByText("No suggestions waiting").waitFor({ timeout: 10000 });
    check(true, "suggestions: none waiting, said");
  }

  // A clash: the author's second tab changed flashcard 1 too, and saves after the first.
  {
    const B = await open("ada_author");
    const first = A.page;
    const second = B.page;
    await second.goto(EDIT);
    await second.getByRole("button", { name: "Edit flashcard 1" }).click();
    await editor(second, "Question").click();
    await second.keyboard.press(END_OF_FIELD);
    await second.keyboard.type(" [second]");
    await dialog(second).getByRole("button", { name: "Update flashcard" }).click();
    await closed(second);

    await first.bringToFront();
    await tabs(first).filter({ hasText: "Flashcards" }).click();
    await first.getByRole("button", { name: "Edit flashcard 1" }).click();
    await editor(first, "Question").click();
    await first.keyboard.press(END_OF_FIELD);
    await first.keyboard.type(" [first]");
    await dialog(first).getByRole("button", { name: "Update flashcard" }).click();
    await closed(first);
    await saveAll(first, "clash: the first tab");

    await second.bringToFront();
    const clashes = second.getByRole("heading", { name: "1 change of yours clashes with someone else's" });
    // Coming back to the tab reads the set again, which finds it; or saving does.
    await second.getByRole("button", { name: "Save changes" }).click({ timeout: 3000 }).catch(() => {});
    await clashes.waitFor({ timeout: 10000 });
    check((await second.getByText("Theirs, live now").count()) >= 1 && (await second.getByText("[first]").count()) >= 1, "clash: theirs and yours, side by side");
    await shot(second, "clash");
    await second.getByRole("button", { name: "Use mine" }).click();
    await clashes.waitFor({ state: "detached", timeout: 5000 });
    await saveAll(second, "clash: Use mine");
    const question = (await content()).flashcards[0].question;
    check(question.includes("[second]") && !question.includes("[first]"), `API: yours over theirs (${question})`);
    check(B.errors.length === 0, `second tab: no errors ${B.errors.join(" | ").slice(0, 300)}`);
    await B.context.close();
  }
  check(A.errors.length === 0, `author: no errors ${A.errors.join(" | ").slice(0, 300)}`);

  // A contributor: one suggestion, updated once; "Why?" in the quiz; a report.
  {
    const { page, errors, context } = await open("lee_learner");
    let set = await content();
    await page.goto(EDIT);
    await page.getByText("Your changes are suggestions:").waitFor({ timeout: 20000 });
    check(same(await tabNames(page), ["Flashcards 3", `Quiz questions ${set.questions.length}`, "Suggestions 0", "History"]), `contributor: tabs ${JSON.stringify(await tabNames(page))}`);
    await page.getByRole("button", { name: "Edit flashcard 1" }).click();
    await editor(page, "Answer").click();
    await page.keyboard.press(END_OF_FIELD);
    await page.keyboard.type(" It can't be declared twice in one block.");
    await dialog(page).getByRole("button", { name: "Update flashcard" }).click();
    await closed(page);
    await page.getByText("1 change not sent yet. Only you can see it.").waitFor({ timeout: 5000 });
    await page.getByRole("button", { name: "Suggest changes" }).click();
    await dialog(page).getByLabel("A note for the reviewers (optional)").fill("From MDN's page on let.");
    await dialog(page).getByRole("button", { name: "Send suggestion" }).click();
    await page.getByText("Suggestion sent: 1 change. An editor reviews it before it goes live.").waitFor({ timeout: 10000 });
    await page.getByText("Your suggestion is waiting for review: 1 change.").waitFor({ timeout: 10000 });
    check((await content()).flashcards[0].answer === set.flashcards[0].answer, "suggest: sent, waiting, and not live");
    check((await rows(page).nth(0).getByText("Edited, not saved yet").count()) === 1, "suggest: the change stays marked in the list");

    await page.getByRole("button", { name: "Delete flashcard 3" }).click();
    await page.getByText(/^\d+ changes? not sent yet\./).waitFor({ timeout: 5000 });
    await page.getByRole("button", { name: "Update suggestion" }).click();
    await dialog(page).getByRole("heading", { name: "Update your suggestion" }).waitFor();
    await dialog(page).getByRole("button", { name: "Update suggestion" }).click();
    await page.getByText(/^Suggestion updated: \d+ changes\. It's back at the start of review\./).waitFor({ timeout: 10000 });
    check((await content()).flashcards.length === 3, "suggest: updated, and still not live");
    await tabs(page).filter({ hasText: "Suggestions" }).click();
    await page.getByText("Your suggestion", { exact: true }).waitFor({ timeout: 10000 });
    check((await page.getByRole("checkbox", { name: /^Accept: / }).count()) === 0 && (await page.getByRole("button", { name: "Withdraw" }).count()) >= 1, "suggestions: yours, to withdraw, nothing to accept");
    await shot(page, "contributor");

    // "Why?" in the quiz: the editors' explanation first, the flashcard behind "Read flashcard 2".
    set = await content();
    const explained = set.questions.find((x) => x.explanation);
    await page.goto(`${BASE}/study-sets/${SET}/quiz?ids=${explained._id}`);
    await page.getByText("Which keyword declares a block-scoped variable").first().waitFor({ timeout: 20000 });
    await page.locator("button:has(.rich)").filter({ hasText: "function" }).click();
    const why = page.locator("details", { hasText: "Why?" }).first();
    await why.getByText("Explanation", { exact: true }).waitFor({ timeout: 5000 });
    check((await why.getByText("var is function-scoped").count()) === 1, "Why?: the explanation, first");
    check(!(await why.getByText("From flashcard 2").isVisible()), "Why?: the flashcard is a tap away");
    await why.getByText("Read flashcard 2").click();
    await why.getByText("From flashcard 2").waitFor({ timeout: 5000 });
    check(true, "Why?: Read flashcard 2 opens it");
    await shot(page, "why");

    // Reporting from the classroom.
    await page.goto(`${BASE}/study-sets/${SET}`);
    await page.getByRole("button", { name: "Report this set" }).click();
    await dialog(page).getByRole("button", { name: "Send report" }).click();
    check((await dialog(page).getByText("Choose a reason.").count()) === 1, "report: a reason is needed");
    await dialog(page).getByLabel("Wrong or misleading").check();
    await dialog(page).getByRole("button", { name: "Send report" }).click();
    await dialog(page).getByRole("heading", { name: "Thanks for telling us" }).waitFor({ timeout: 10000 });
    check(true, "report: sent");
    check(errors.length === 0, `contributor: no errors ${errors.join(" | ").slice(0, 300)}`);
    await context.close();
  }

  // The author accepts the edit and declines the deletions; and can't report their own set.
  {
    const { page } = A;
    await page.bringToFront();
    await page.goto(`${EDIT}?view=suggestions`);
    const accepts = page.getByRole("checkbox", { name: /^Accept: / });
    await accepts.first().waitFor({ timeout: 20000 });
    const n = await accepts.count();
    check(n >= 2 && (await page.getByText('"From MDN\'s page on let."').count()) === 1, `review: Lee's ${n} changes, each ticked to accept, and his note`);
    for (const box of await page.getByRole("checkbox", { name: /^Accept: Deleted / }).all()) await box.uncheck();
    await page.getByRole("button", { name: `Accept 1, decline ${n - 1}` }).click();
    await page.getByText("Accepted 1 change from Lee Learner, and declined the rest.").waitFor({ timeout: 10000 });
    const set = await content();
    check(set.flashcards.length === 3 && set.flashcards[0].answer.includes("It can't be declared twice"), "API: the edit is live, the deletions didn't happen");
    await page.getByText("No suggestions waiting").waitFor({ timeout: 10000 });
    await page.goto(`${BASE}/study-sets/${SET}`);
    await page.getByRole("button", { name: "Report this set" }).click();
    await dialog(page).getByLabel("Spam or advertising").check();
    await dialog(page).getByRole("button", { name: "Send report" }).click();
    await dialog(page).getByText("You can't report your own set").waitFor({ timeout: 10000 });
    check(true, "report: the author is told they can't report their own set");
    check(A.errors.length === 0, `author, again: no errors ${A.errors.join(" | ").slice(0, 300)}`);
    await A.context.close();
  }
} catch (error) {
  stopped(error);
} finally {
  await browser.close();
}
finish();
