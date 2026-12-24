// The other ways a class asks what you've seen before, as Lee, with every one that can come another way doing so
// ("e2e:formats" set to "all", which only the dev server reads):
// - a quiz: questions you don't hold come the usual way; once you hold them, think first (Space shows the choices) and
//   true or false (T or F, then the right one when it's false), scored as usual;
// - a review: points never marked come the usual way, with Don't know (2) before the reveal; once marked, fill the gap
//   (Space shows the choices, 1 to 4) and match the pairs (a wrong pair counts its prompt as missed);
// - the answers saved with the way they were asked.
// Needs: a fresh seed; the API and the client's dev server.
// Run from client/: node e2e/class-formats.mjs
import { BASE, SHOTS, addFlashcard, addQuestion, apiAs, check, collectErrors, finish, launch, saveChanges, signIn, stopped, withE2eDatabase, ObjectId } from "./lib.mjs";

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
    "<li><strong>Target phase:</strong> the event reaches the element that was clicked, its <strong>target</strong>, and runs the listeners there.</li>" +
    "<li><strong>Bubbling phase:</strong> the event climbs back up to the window again, running <strong>bubbling</strong> listeners on the way.</li>" +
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
        await page.keyboard.press("Space");
        await page.getByRole("button", { name: /^A/ }).first().waitFor();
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
  await page.getByText(/of 4 recall points/).waitFor({ timeout: 20000 });

  // Marked before now: fill the gap (Space shows the choices, 1 to 4) and match the pairs (a wrong pair counts its
  // prompt as missed). Run until two gaps and a match have been seen: the first point is a gap or starts a match, half and half.
  const GAP_WORD = { Capturing: "window", Target: "target", Bubbling: "bubbling", Stopping: "stopPropagation" };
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
        await page.keyboard.press(String((wrong ? (right + 1) % 4 : right) + 1));
        await page.waitForTimeout(150);
        if (!wrong) check((await markOf(at)) === "mint", "fill the gap: the word is known at once");
        else {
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
    await page.getByRole("button", { name: /Finish class/ }).click();
    await page.getByText(/of 4 recall points/).waitFor({ timeout: 20000 });
  }
  check(met.gap >= 2 && met.match > 0, `points marked before come another way: fill the gap ${met.gap}, match the pairs ${met.match}`);

  const pointLog = await withE2eDatabase((db) => db.collection("answers").aggregate([{ $match: { "meta.userId": LEE, kind: "point" } }, { $group: { _id: "$format", n: { $sum: 1 } } }]).toArray());
  const points = (format) => pointLog.find((l) => l._id === format)?.n ?? 0;
  check(points("gap") === met.gap && points("match") === met.matchPoints && points("dontknow") === 1, `the answer log has each point's format (gap ${points("gap")}, match ${points("match")}, don't know ${points("dontknow")})`);
} catch (error) {
  stopped(error);
} finally {
  errors.length && console.log(errors.join("\n"));
  check(errors.length === 0, "no errors in the console");
  await browser.close();
}
finish();
