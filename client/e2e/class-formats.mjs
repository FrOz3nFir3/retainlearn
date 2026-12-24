// The other ways a class asks what you've seen before, as Lee, with every one that can come another way doing so
// ("e2e:formats" set to "all", which only the dev server reads):
// - a quiz: questions you don't hold come the usual way; once you hold them, think first (Space shows the choices) and
//   true or false (T or F, then the right one when it's false), scored as usual;
// - a review: points never marked come the usual way, with Don't know (2) before the reveal; once marked, fill the gap
//   (Space shows the choices, 1 to 4; another word, then whether yours fits too) and match the pairs (a wrong pair
//   counts its prompt as missed); after a review, one more go at the points missed, practice only;
// - the editor: what the rules make of a flashcard and a question, and "Ask the usual way only", which the classes keep;
// - the answers saved with the way they were asked.
// Needs: a fresh seed; the API and the client's dev server.
// Run from client/: node e2e/class-formats.mjs
import { API, BASE, SHOTS, addFlashcard, addQuestion, apiAs, check, collectErrors, finish, launch, saveChanges, signIn, stopped, withE2eDatabase, ObjectId } from "./lib.mjs";

const JS = "000000000000000000000b01";
const LEE = new ObjectId("000000000000000000000a02");

// A flashcard of four recall points (four labelled bullets under an opening line) with terms in bold and code, and four
// questions on it, each with three wrong answers.
const ada = await apiAs("ada_author");
const card = addFlashcard({
  question: "<p>How does an event travel through the page?</p>",
  answer:
    "<p>An event goes through three phases on its way through the page, from the <strong>document</strong> to each <strong>listener</strong> and <strong>handler</strong>.</p><ul>" +
    "<li><strong>Capturing phase:</strong> the event travels from the <strong>window</strong> down through each ancestor towards the element.</li>" +
    "<li><strong>Target phase:</strong> the event reaches the <strong>element</strong> that was clicked and runs its listeners there.</li>" +
    "<li><strong>Bubbling phase:</strong> the event climbs back up through each <strong>ancestor</strong> to the window, running listeners on the way.</li>" +
    "<li><strong>Stopping it:</strong> calling <code>stopPropagation()</code> in a listener ends the journey at that element for good.</li></ul>",
});
const QUESTIONS = [
  ["Which phase runs first when an element is clicked?", "Capturing", ["Bubbling", "Target", "Delegation"]],
  ["Where does the capturing phase start?", "At the window", ["At the target", "At the body", "At the parent"]],
  ["What does stopPropagation() do?", "Ends the event's journey at that element", ["Cancels the default action", "Removes the listener", "Restarts the event"]],
  ["In which phase does the event climb back up?", "Bubbling", ["Capturing", "Target", "Delegation"]],
].map(([question, answer, wrongAnswers]) => addQuestion({ question: `<p>${question}</p>`, answer: `<p>${answer}</p>`, wrongAnswers: wrongAnswers.map((w) => `<p>${w}</p>`), flashcardId: card.id }));
const RIGHT = new Map(QUESTIONS.map((q) => [q.question.question.replace(/<\/?p>/g, ""), q.question.answer.replace(/<\/?p>/g, "")]));
const quizUrl = `${BASE}/study-sets/${JS}/quiz?ids=${QUESTIONS.map((q) => q.id).join(",")}`;

const browser = await launch();
const page = await browser.newPage({ viewport: { width: 1100, height: 950 } });
const errors = collectErrors(page);
try {
  check((await saveChanges(ada, JS, [card, ...QUESTIONS])).status === 200, "setup: a flashcard of four points with four questions on it");
  await page.goto(`${BASE}/privacy`);
  // The HTML the rules read, as the editor writes it: inline code is a span, and a code block's header isn't text.
  const read = await page.evaluate(async () => {
    const { segmentsOf } = await import("/features/classes/formats.ts");
    return segmentsOf('<p>Call <span class="inline-code">stopPropagation()</span> in it.</p><div class="code-block-wrapper"><div class="code-block-header"><span>JavaScript</span></div><pre><code>x()</code></pre></div>');
  });
  check(read.some((r) => r.text === "stopPropagation()" && r.term === "code") && !read.some((r) => r.text.includes("JavaScript")), `the rules read the editor's inline code as code, and skip a code block's header (${JSON.stringify(read)})`);
  // A bullet's bold label ends at its colon, even when the answer after it is bold too: it asks "Scope", not the answer.
  // A label in two bold pieces before its colon is still one label, and a title on its own line keeps all its bold
  // pieces, colon or not.
  const labels = await page.evaluate(async () => {
    const { recallPoints } = await import("/features/classes/recallPoints.ts");
    const answer =
      '<p>Where each kind is seen.</p><ul><li><p><span><strong>Scope:</strong> <strong>Function-scoped</strong>. A <span class="inline-code">var</span> is seen in the whole function.</span></p></li>' +
      "<li><p><span><strong>Event</strong><strong> loop:</strong> runs one task at a time.</span></p></li></ul>" +
      '<p><span><strong>1. Creation Phase: </strong></span><span><strong><span class="inline-code">var</span></strong></span><span><strong> vs. let</strong></span><br><span>Each one is made before the code runs, in its own way.</span></p>';
    return recallPoints({ answer, recall: null }).map((p) => [p.label, p.html]);
  });
  const scope = labels.find(([label]) => label === "Scope");
  check(
    !!scope && scope[1].includes("Function-scoped") && labels.some(([label]) => label === "Event loop") && labels.some(([label]) => label === "Creation Phase: var vs. let"),
    `a bold label stops at its colon, and the bold answer after it stays to recall; a title keeps all of it (${JSON.stringify(labels)})`,
  );
  await signIn(page, "lee_learner");
  await page.evaluate(() => localStorage.setItem("e2e:formats", "all"));

  // The question on screen, and the right answer to it.
  const rightAnswer = async () => RIGHT.get((await page.locator(".panel").first().innerText()).split("\n").find((line) => RIGHT.has(line.trim()))?.trim() ?? "");
  // The options on screen, as their text, in order.
  const options = async (scope = page) => (await scope.locator("button:has(> span.grid)").allInnerTexts()).map((t) => t.replace(/^[A-D✓✗]?\s*/, "").trim());
  const next = async () => {
    await page.keyboard.press("Enter");
    await page.waitForTimeout(150);
  };

  // A first quiz: none held yet, so all the usual way. Answered right, each becomes a player card.
  await page.goto(quizUrl);
  await page.getByText("Question 1", { exact: true }).waitFor({ timeout: 20000 });
  let usual = 0;
  for (let i = 0; i < QUESTIONS.length; i++) {
    await page.getByText(`Question ${i + 1}`, { exact: true }).waitFor();
    const formatted = (await page.getByRole("button", { name: /Show choices/ }).count()) + (await page.getByText("Is this the answer?").count());
    const right = await rightAnswer();
    const at = (await options()).findIndex((o) => o === right);
    if (!formatted && at >= 0) usual++;
    await page.keyboard.press(String(at + 1));
    await page.getByRole("button", { name: /Next question|See results/ }).waitFor();
    await next();
  }
  check(usual === QUESTIONS.length, `questions you don't hold come the usual way (${usual} of ${QUESTIONS.length})`);

  // Held now: each comes another way. Run until both have been seen, and a true or false that was false (its fix-it
  // step): the answer proposed is the right one half the time, so a few quizzes may be needed.
  const seen = { thinkfirst: 0, truefalse: 0, fixed: 0, usual: 0 };
  let rightCount = 0;
  let total = 0;
  for (let run = 0; run < 6 && !(seen.thinkfirst && seen.truefalse && seen.fixed); run++) {
    await page.goto(quizUrl);
    await page.getByText("Question 1", { exact: true }).waitFor({ timeout: 20000 });
    for (let i = 0; i < QUESTIONS.length; i++) {
      await page.getByText(`Question ${i + 1}`, { exact: true }).waitFor();
      const right = await rightAnswer();
      if (await page.getByRole("button", { name: /Show choices/ }).count()) {
        seen.thinkfirst++;
        check((await options()).length === 0, "think first: no choices before you've thought of the answer");
        if (seen.thinkfirst === 1) await page.screenshot({ path: `${SHOTS}class-formats-thinkfirst.png` });
        // From the keyboard, the choices take the focus as they come: a group named for them.
        await page.getByRole("button", { name: /Show choices/ }).focus();
        await page.keyboard.press("Space");
        await page.getByRole("button", { name: /^A/ }).first().waitFor();
        const landed = await page.evaluate(() => [document.activeElement?.getAttribute("role"), document.activeElement?.getAttribute("aria-label")]);
        if (seen.thinkfirst === 1) check(landed[0] === "group" && !!landed[1], `think first: the focus lands on the choices, named (${landed.join(", ")})`);
        const at = (await options()).findIndex((o) => o === right);
        check(at >= 0, "think first: Space shows the four choices, the answer among them");
        await page.keyboard.press(String(at + 1));
      } else if (await page.getByText("Is this the answer?").count()) {
        seen.truefalse++;
        const proposed = (await page.getByText("Is this the answer?").locator("xpath=..").innerText()).split("\n").map((l) => l.trim()).filter(Boolean)[1];
        if (seen.truefalse === 1) await page.screenshot({ path: `${SHOTS}class-formats-truefalse.png` });
        if (proposed === right) await page.keyboard.press("t");
        else {
          await page.keyboard.press("f");
          await page.getByText("Right, it isn't. Which one is?").waitFor();
          const rest = await options(page.getByText("Right, it isn't. Which one is?").locator("xpath=.."));
          check(rest.length === 3 && rest.includes(right) && !rest.includes(proposed), "true or false: a false to a wrong one offers the right one and two others");
          if (!seen.fixed) await page.screenshot({ path: `${SHOTS}class-formats-fixit.png` });
          seen.fixed++;
          await page.keyboard.press(String(rest.indexOf(right) + 1));
        }
      } else {
        seen.usual++;
        await page.keyboard.press(String((await options()).findIndex((o) => o === right) + 1));
      }
      await page.getByRole("button", { name: /Next question|See results/ }).waitFor();
      total++;
      if ((await page.getByText(/Correct|Level \d → \d|New card!/).count()) > 0) rightCount++;
      await next();
    }
  }
  check(seen.thinkfirst > 0 && seen.truefalse > 0, `cards you hold come another way: think first ${seen.thinkfirst}, true or false ${seen.truefalse}`);
  check(seen.fixed > 0, `a true or false that was false asked for the right one (${seen.fixed} times)`);
  check(rightCount === total, `answered right however asked, each counts as right (${rightCount} of ${total})`);

  // Saved with the way they were asked.
  const logged = await withE2eDatabase((db) => db.collection("answers").aggregate([{ $match: { "meta.userId": LEE, kind: "question" } }, { $group: { _id: "$format", n: { $sum: 1 } } }]).toArray());
  const count = (format) => logged.find((l) => l._id === format)?.n ?? 0;
  check(count("thinkfirst") === seen.thinkfirst && count("truefalse") === seen.truefalse, `the answer log has each format (think first ${count("thinkfirst")}, true or false ${count("truefalse")})`);
  check(count(null) === QUESTIONS.length + seen.usual, "the ones asked the usual way have none");

  // A review of the flashcard: never reviewed, so every point the usual way, with Don't know (2) before the reveal.
  const reviewUrl = `${BASE}/study-sets/${JS}/review?ids=${card.id}`;
  const active = () => page.locator("li:has(> div.border-brand)");
  const markOf = async (i) => ((await page.locator(`#point-${i} > div`).getAttribute("class")) ?? "").match(/bg-(mint|rose)-wash/)?.[1] ?? "none";
  await page.goto(reviewUrl);
  await page.getByRole("button", { name: /Reveal/ }).waitFor({ timeout: 20000 });
  check((await page.getByRole("button", { name: /Don't know/ }).count()) === 1, "review: Don't know waits beside Reveal");
  check((await page.getByText("Fill the gap", { exact: true }).count()) + (await page.getByText("Match the pairs", { exact: true }).count()) === 0, "review: points never marked before come the usual way");
  await page.keyboard.press("2");
  await page.waitForTimeout(150);
  check((await markOf(0)) === "rose" && (await page.locator("#point-0").innerText()).includes("travels from"), "review: 2 before the reveal is Don't know: missed, and the point shown");
  for (let i = 1; i < 4; i++) {
    await page.keyboard.press("Space");
    await page.keyboard.press("1");
    await page.waitForTimeout(100);
  }
  await page.getByRole("button", { name: /Finish class/ }).click();

  // One more go at the point missed, before the results: practice, then its own line in them.
  await page.getByText("One more go", { exact: true }).waitFor({ timeout: 20000 });
  const againText = await page.locator("main").innerText();
  check(againText.includes("One more go · Flashcard 1 of 1") && againText.includes("The point you missed in this class") && (await page.locator('li[id^="point-"]').count()) === 1, "one more go: just the point missed in this class");
  check((await page.getByRole("button", { name: "Skip to results" }).count()) === 1, "one more go: it can be skipped");
  await page.screenshot({ path: `${SHOTS}class-formats-again.png` });
  await page.keyboard.press("Space");
  await page.keyboard.press("1");
  await page.getByRole("button", { name: /See results/ }).click();
  await page.getByText(/of 4 recall points/).waitFor({ timeout: 20000 });
  check((await page.locator("main").innerText()).includes("1 of 1 back on track"), "one more go: its line in the results");
  // The rest of the reviews skip it.
  const toResults = async () => {
    await page.getByRole("button", { name: /Finish class/ }).click();
    await page.getByText(/of 4 recall points/).or(page.getByRole("button", { name: "Skip to results" })).first().waitFor({ timeout: 20000 });
    if (await page.getByRole("button", { name: "Skip to results" }).count()) await page.getByRole("button", { name: "Skip to results" }).click();
    await page.getByText(/of 4 recall points/).waitFor({ timeout: 20000 });
  };

  // Marked before now: fill the gap (Space shows the choices, 1 to 4) and match the pairs (a wrong pair counts its
  // prompt as missed). Run until two gaps and a match have been seen: the first point is a gap or starts a match, half and half.
  const GAP_WORD = { Capturing: "window", Target: "element", Bubbling: "ancestor", Stopping: "stopPropagation" };
  const MATCH_TEXT = { Capturing: "travels from", Target: "reaches the element", Bubbling: "climbs back", Stopping: "ends the journey" };
  const nameOf = (label) => Object.keys(GAP_WORD).find((k) => label.includes(k));
  const met = { gap: 0, match: 0, matchPoints: 0 };
  for (let run = 0; run < 14 && !(met.gap >= 2 && met.match); run++) {
    await page.goto(reviewUrl);
    await page.locator("#point-0").waitFor({ timeout: 20000 });
    for (let step = 0; step < 6 && !(await page.getByRole("button", { name: /Finish class/ }).count()); step++) {
      const at = Number((await active().getAttribute("id"))?.replace("point-", ""));
      if (await page.getByText("Match the pairs", { exact: true }).count()) {
        met.match++;
        const prompts = page.getByRole("group", { name: "Prompts" }).getByRole("button");
        const texts = page.getByRole("group", { name: "What they say" }).getByRole("button");
        const names = (await prompts.allInnerTexts()).map((n) => n.trim());
        check(names.length >= 3 && (await texts.count()) === names.length, `match: ${names.length} prompts and as many things they say`);
        if (met.match === 1) await page.screenshot({ path: `${SHOTS}class-formats-match.png` });
        const textOf = (name) => texts.filter({ hasText: MATCH_TEXT[nameOf(name)] });
        await prompts.nth(0).click();
        check((await prompts.nth(0).getAttribute("aria-pressed")) === "true", "match: the prompt tapped shows as picked");
        await textOf(names[1]).click();
        check((await prompts.nth(0).getAttribute("aria-pressed")) === "false" && (await page.getByRole("status").filter({ hasText: "Not a pair" }).count()) === 1, "match: a wrong pair is undone and said");
        for (const name of names) {
          await prompts.filter({ hasText: name }).click();
          await textOf(name).click();
        }
        await page.waitForTimeout(200);
        met.matchPoints += names.length;
        check((await page.getByRole("status").filter({ hasText: /^Every pair matched: \d of \d at the first try\.$/ }).count()) === 1, "match: when every pair is found, it's said");
        const marks = [];
        for (let i = at; i < at + names.length; i++) marks.push(await markOf(i));
        check(marks[0] === "rose" && marks.slice(1).every((m) => m === "mint"), `match: the prompt paired wrong first is missed, the rest known (${marks.join(", ")})`);
      } else if (await page.getByText("Fill the gap", { exact: true }).count()) {
        met.gap++;
        const choices = page.getByRole("group", { name: "Choices" });
        check((await choices.count()) === 0 && (await active().getByRole("img", { name: "a missing word" }).count()) === 1, "fill the gap: a sentence with a blank, no choices until you've thought of it");
        if (met.gap === 1) await page.screenshot({ path: `${SHOTS}class-formats-gap.png` });
        await page.keyboard.press("Space");
        await choices.waitFor();
        const word = GAP_WORD[nameOf((await active().innerText()).split("\n")[0])];
        const offered = (await options(choices)).map((o) => o.replace(/\(\)$/, ""));
        const right = offered.indexOf(word);
        check(offered.length === 4 && right >= 0, `fill the gap: Space shows four words, "${word}" among them`);
        // The first gap filled with another word, and said to fit too; the second with the word; any after, another
        // word that doesn't fit.
        const wrong = met.gap !== 2;
        // Another word by its number; the word by its letter, as its badge shows.
        await page.keyboard.press(wrong ? String(((right + 1) % 4) + 1) : "abcd"[right]);
        // The key that picked another word, pressed again at once, isn't taken as "My word fits too".
        if (met.gap === 1) await page.keyboard.press("1");
        await page.waitForTimeout(150);
        if (!wrong) check((await markOf(at)) === "mint" && (await page.getByRole("status").filter({ hasText: `Right: ${word}.` }).count()) === 1, "fill the gap: the word is known at once, and said");
        else {
          if (met.gap === 1) check((await markOf(at)) === "none" && (await page.getByRole("button", { name: /My word fits too/ }).count()) === 1, "fill the gap: the same key pressed again at once doesn't say your word fits");
          await page.waitForTimeout(500);
          const fits = page.getByRole("button", { name: /My word fits too/ });
          const shown = await active().innerText();
          check((await markOf(at)) === "none" && (await fits.count()) === 1 && (await active().getByRole("img", { name: "a missing word" }).count()) === 0 && shown.includes(MATCH_TEXT[nameOf(shown.split("\n")[0])]), "fill the gap: another word shows the word in its gap and the point, and asks whether yours fits too");
          check((await page.evaluate(() => document.activeElement?.textContent ?? "")).includes("Didn't know"), "fill the gap: picked with a key, the focus goes on to Didn't know");
          if (met.gap === 1) await page.screenshot({ path: `${SHOTS}class-formats-gap-fits.png` });
          await page.keyboard.press(met.gap === 1 ? "1" : "2");
          await page.waitForTimeout(150);
          check((await markOf(at)) === (met.gap === 1 ? "mint" : "rose"), met.gap === 1 ? "fill the gap: my word fits too (1) counts it known" : "fill the gap: didn't know (2) counts it missed");
        }
      } else {
        await page.keyboard.press("Space");
        await page.keyboard.press("1");
        await page.waitForTimeout(100);
      }
    }
    await toResults();
  }
  check(met.gap >= 2 && met.match > 0, `points marked before come another way: fill the gap ${met.gap}, match the pairs ${met.match}`);

  const pointLog = await withE2eDatabase((db) => db.collection("answers").aggregate([{ $match: { "meta.userId": LEE, kind: "point" } }, { $group: { _id: "$format", n: { $sum: 1 } } }]).toArray());
  const points = (format) => pointLog.find((l) => l._id === format)?.n ?? 0;
  check(points("gap") + points("gapfits") === met.gap && points("gapfits") === 1 && points("match") === met.matchPoints && points("dontknow") === 1, `the answer log has each point's format (gap ${points("gap")}, your word fits ${points("gapfits")}, match ${points("match")}, don't know ${points("dontknow")})`);

  // The author sees what the rules make of a flashcard and a question, and asks them the usual way only.
  const author = await browser.newContext({ viewport: { width: 1280, height: 950 } });
  const adaPage = await author.newPage();
  const adaErrors = collectErrors(adaPage);
  await adaPage.goto(`${BASE}/privacy`);
  await signIn(adaPage, "ada_author");
  await adaPage.goto(`${BASE}/study-sets/${JS}/edit`);
  const dialog = adaPage.locator("dialog[open]");
  const rowOf = (text) => adaPage.locator('[role="tabpanel"] li[data-item]').filter({ hasText: text });
  const saveAll = async () => {
    await adaPage.getByRole("button", { name: "Save changes" }).click();
    await adaPage.getByText(/^Saved \d+ changes?\./).waitFor({ timeout: 10000 });
  };
  await rowOf("How does an event travel through the page?").locator("[data-edit]").click();
  const ways = dialog.locator("section").filter({ has: adaPage.getByRole("heading", { name: "How a review can ask it" }) });
  await ways.waitFor();
  check((await dialog.innerText()).includes("bold key terms, not words you want to stress"), "editor: the answer's hint says bold words can come back as a word to fill in");
  const summary = ways.locator("summary");
  check(/See what it can ask: \d+ gaps? and a match/.test(await summary.innerText()), `editor: the flashcard says what it can ask (${await summary.innerText()})`);
  await summary.click();
  const shown = await ways.innerText();
  check(shown.includes("Other choices from:") && shown.includes("Match the pairs (up to 4 of these)") && /Capturing phase\s+the event travels from the\s*window\s*down/.test(shown), "editor: each gap with its choices, and the pairs a match can use");
  await ways.screenshot({ path: `${SHOTS}class-formats-editor.png` });
  await ways.getByRole("checkbox", { name: /Ask the usual way only/ }).check();
  check((await ways.locator("details").count()) === 0, "editor: asked the usual way only, the gaps and the match aren't shown");
  await dialog.getByRole("button", { name: "Update flashcard" }).click();
  await saveAll();
  await adaPage.getByRole("tab", { name: /Quiz questions/ }).or(adaPage.locator('[aria-label="Parts of the study set"] > button').filter({ hasText: "Quiz questions" })).first().click();
  await rowOf("Which phase runs first when an element is clicked?").locator("[data-edit]").click();
  const quizWays = dialog.locator("section").filter({ has: adaPage.getByRole("heading", { name: "How a quiz can ask it" }) });
  check((await quizWays.innerText()).includes("ask true or false"), "editor: a question with three wrong options can be asked true or false, and says so");
  await quizWays.getByRole("checkbox", { name: /Ask the usual way only/ }).check();
  await dialog.getByRole("button", { name: "Update question" }).click();
  await saveAll();
  const live = await (await fetch(`${API}/study-sets/${JS}`)).json();
  check(live.flashcards.find((f) => f._id === card.id)?.usualOnly === true && live.questions.find((q) => q._id === QUESTIONS[0].id)?.usualOnly === true, "editor: both saved as asked the usual way only");
  adaErrors.length && console.log(adaErrors.join("\n"));
  check(adaErrors.length === 0, "editor: no errors in the console");
  await author.close();

  // Lee's next review and quiz: those two the usual way, the others still another way.
  await page.goto(reviewUrl);
  await page.locator("#point-0").waitFor({ timeout: 20000 });
  let other = (await page.getByText("Fill the gap", { exact: true }).count()) + (await page.getByText("Match the pairs", { exact: true }).count());
  // Didn't know (2), pressed twice at once: the second doesn't say Don't know to the next point.
  await page.keyboard.press("Space");
  await page.keyboard.press("2");
  await page.keyboard.press("2");
  await page.waitForTimeout(150);
  check((await markOf(0)) === "rose" && (await markOf(1)) === "none", "a second 2 pressed at once doesn't mark the next point");
  await page.waitForTimeout(400);
  for (let i = 1; i < 4; i++) {
    other += (await page.getByText("Fill the gap", { exact: true }).count()) + (await page.getByText("Match the pairs", { exact: true }).count());
    await page.keyboard.press("Space");
    await page.keyboard.press("1");
    await page.waitForTimeout(100);
  }
  check(other === 0, "a flashcard asked the usual way only: every point recalled and revealed");
  await toResults();
  await page.goto(quizUrl);
  const asked = [];
  for (let i = 0; i < QUESTIONS.length; i++) {
    await page.getByText(`Question ${i + 1}`, { exact: true }).waitFor({ timeout: 20000 });
    const right = await rightAnswer();
    const formatted = (await page.getByRole("button", { name: /Show choices/ }).count()) + (await page.getByText("Is this the answer?").count()) > 0;
    asked.push([RIGHT.get(QUESTIONS[0].question.question.replace(/<\/?p>/g, "")) === right, formatted]);
    if (await page.getByRole("button", { name: /Show choices/ }).count()) {
      await page.keyboard.press("Space");
      await page.getByRole("button", { name: /^A/ }).first().waitFor();
    }
    if (await page.getByText("Is this the answer?").count()) {
      const proposed = (await page.getByText("Is this the answer?").locator("xpath=..").innerText()).split("\n").map((l) => l.trim()).filter(Boolean)[1];
      await page.keyboard.press(proposed === right ? "t" : "f");
      if (proposed !== right) {
        await page.getByText("Right, it isn't. Which one is?").waitFor();
        await page.keyboard.press(String((await options(page.getByText("Right, it isn't. Which one is?").locator("xpath=.."))).indexOf(right) + 1));
      }
    } else await page.keyboard.press(String((await options()).findIndex((o) => o === right) + 1));
    await page.getByRole("button", { name: /Next question|See results/ }).waitFor();
    await next();
  }
  const usualOne = asked.find(([isIt]) => isIt);
  check(usualOne && !usualOne[1] && asked.filter(([isIt]) => !isIt).every(([, f]) => f), "a question asked the usual way only comes with its options; the others still another way");
} catch (error) {
  stopped(error);
} finally {
  errors.length && console.log(errors.join("\n"));
  check(errors.length === 0, "no errors in the console");
  await browser.close();
}
finish();
