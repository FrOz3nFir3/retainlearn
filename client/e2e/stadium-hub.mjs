// The stadium's hub for a topic without enough questions for matches, as Lee: Up next is adding quizzes to the set he
// learns in, and it opens that set's editor on its quiz questions.
// Needs: a fresh seed (JavaScript has one question); the API and the client's dev server.
// Run from client/: node e2e/stadium-hub.mjs
import { BASE, SHOTS, check, collectErrors, finish, launch, sessionOf, stopped } from "./lib.mjs";

const JS = "000000000000000000000b01";
const browser = await launch({ webgl: false });
try {
  const context = await browser.newContext({ viewport: { width: 1280, height: 820 }, storageState: await sessionOf(browser, "lee_learner") });
  const page = await context.newPage();
  const errors = collectErrors(page);
  await page.goto(`${BASE}/stadium?subject=Programming&topic=JavaScript`);
  const add = page.getByRole("link", { name: "Up next: Add quizzes to Fundamentals" });
  await add.waitFor({ timeout: 20000 });
  check((await add.getAttribute("href")) === `/study-sets/${JS}/edit?view=questions`, `Up next: add quizzes, to the set's quiz questions (${await add.getAttribute("href")})`);
  check((await page.getByText("Matches need 20 questions here, so they stay varied. There's 1.").count()) === 1, "and why: the questions a match needs, and the one there is");
  await page.screenshot({ path: `${SHOTS}stadium-hub-add-quizzes.png` });
  await add.click();
  await page.waitForURL(/\/edit\?view=questions$/, { timeout: 15000 });
  // A tab, or with native focusgroup (newer Chrome) a plain button the browser makes one.
  const tab = page.getByRole("tab", { name: /^Quiz questions/ }).or(page.getByRole("button", { name: /^Quiz questions/ })).first();
  await tab.waitFor({ timeout: 20000 });
  check((await tab.getAttribute("aria-selected")) === "true", "the editor opens on its quiz questions");
  check(errors.length === 0, `no errors ${errors.join(" | ").slice(0, 300)}`);
  await context.close();
} catch (error) {
  stopped(error);
} finally {
  await browser.close();
}
finish();
