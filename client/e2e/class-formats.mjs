// The other ways a class asks what you've seen before, as Lee, with every one that can come another way doing so
// ("e2e:formats" set to "all", which only the dev server reads):
// - a quiz: questions you don't hold come the usual way; once you hold them, think first (Space shows the choices) and
//   true or false (T or F, then the right one when it's false), scored as usual;
// - the answers saved with the way they were asked.
// Needs: a fresh seed; the API and the client's dev server.
// Run from client/: node e2e/class-formats.mjs
import { BASE, SHOTS, addFlashcard, addQuestion, apiAs, check, collectErrors, finish, launch, saveChanges, signIn, stopped, withE2eDatabase, ObjectId } from "./lib.mjs";

const JS = "000000000000000000000b01";
const LEE = new ObjectId("000000000000000000000a02");

// A flashcard of five recall points (an opening and four labelled bullets) with terms in bold and code, and four
// questions on it, each with three wrong answers.
const ada = await apiAs("ada_author");
const card = addFlashcard({
  question: "<p>How does an event travel through the page?</p>",
  answer:
    "<p>An event goes through three phases on its way through the page.</p><ul>" +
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
  check((await saveChanges(ada, JS, [card, ...QUESTIONS])).status === 200, "setup: a flashcard of five points with four questions on it");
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
} catch (error) {
  stopped(error);
} finally {
  errors.length && console.log(errors.join("\n"));
  check(errors.length === 0, "no errors in the console");
  await browser.close();
}
finish();
