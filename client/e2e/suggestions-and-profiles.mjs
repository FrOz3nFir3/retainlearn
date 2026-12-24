// The review queue (your own suggestions first, only the paragraphs that changed), the reviewers (the author marked,
// with no Remove), your profile's "joined", a public profile's subjects, and searching subjects from the top bar.
// Needs: a fresh seed; the API and the client's dev server.
// Run from client/: node e2e/suggestions-and-profiles.mjs
import { API, BASE, SHOTS, apiAs, check, collectErrors, finish, launch, signIn, stopped, suggestChanges } from "./lib.mjs";

const JS = "000000000000000000000b01";
const CONST_CARD = "000000000000000000000c01";
const browser = await launch();
async function open(username, width = 1100) {
  const page = await browser.newPage({ viewport: { width, height: 1000 } });
  const errors = collectErrors(page);
  await page.goto(`${BASE}/privacy`);
  await signIn(page, username);
  return { page, errors };
}

try {
  // Lee suggests one more paragraph for a flashcard's answer.
  const lee = await apiAs("lee_learner");
  const before = await (await fetch(`${API}/study-sets/${JS}`)).json();
  const answer = before.flashcards.find((f) => f._id === CONST_CARD).answer;
  const res = await suggestChanges(lee, JS, [{ kind: "editFlashcard", id: CONST_CARD, before: { answer }, after: { answer: `${answer}<p>A const object's properties can still change.</p>` } }]);
  check(res.status === 200, `setup: Lee's suggestion (${res.status})`);

  const l = await open("lee_learner");
  await l.page.goto(`${BASE}/study-sets/${JS}/edit?view=suggestions`);
  await l.page.getByText("Your suggestion", { exact: true }).waitFor({ timeout: 20000 });
  check(true, "suggestions: yours, waiting for review");
  const mine = l.page.locator("section").filter({ hasText: "Your suggestion" }).filter({ hasText: "answer changed" }).last();
  await mine.getByText("Only the changed part: 1 unchanged paragraph left out").waitFor({ timeout: 5000 });
  check((await mine.getByText("Nothing removed here").count()) === 1 && (await mine.getByText("A const object's properties can still change.").count()) === 1, "suggestions: only the paragraph that changed");
  await mine.getByRole("button", { name: "Show the full text" }).click();
  check((await mine.getByText("A block-scoped binding").count()) >= 1, "suggestions: Show the full text");
  await l.page.screenshot({ path: `${SHOTS}suggestions-profiles-suggestions.png`, fullPage: true });

  // Lee's profile: joined.
  await l.page.goto(`${BASE}/profile`);
  await l.page.getByText(/lee@example\.test, joined \w+ \d{4}/).waitFor({ timeout: 20000 });
  check(true, "your profile: joined Month Year");
  // A public profile: the subjects of the sets they made.
  await l.page.goto(`${BASE}/profile/ada_author`);
  const subjects = l.page.getByRole("region", { name: "Subjects" });
  await subjects.waitFor({ timeout: 20000 });
  check((await subjects.getByRole("link").allInnerTexts()).join(",") === "Biology,Programming", "public profile: the subjects of the sets they made");
  check((await subjects.getByRole("link", { name: "Programming" }).getAttribute("href")) === "/subjects/Programming", "and each opens its subject");
  check(l.errors.length === 0, `Lee: no errors ${l.errors.join(" | ").slice(0, 300)}`);
  await l.page.close();

  // Ada: the author marked among the reviewers, with no Remove.
  const a = await open("ada_author", 1400);
  await a.page.goto(`${BASE}/study-sets/${JS}/edit?view=reviewers`);
  await a.page.getByRole("heading", { name: "Reviewers" }).waitFor({ timeout: 20000 });
  check((await a.page.getByText("Author", { exact: true }).count()) === 1, "reviewers: the author marked");
  check((await a.page.getByRole("button", { name: "Remove Ada Author" }).count()) === 0, "reviewers: no Remove on the author");
  // The top bar's search, on a wide screen: subjects, and study sets by their name.
  const search = a.page.getByRole("banner").getByRole("searchbox", { name: "Search subjects and study sets" });
  await search.fill("Bio");
  await search.press("Enter");
  await a.page.waitForURL(/\/subjects\?search=Bio$/, { timeout: 10000 });
  check(true, "top bar: searching subjects opens the subjects page with the search");
  await a.page.screenshot({ path: `${SHOTS}suggestions-profiles-search.png` });
  await search.fill("fund");
  await search.press("Enter");
  await a.page.waitForURL(/\/subjects\?search=fund$/, { timeout: 10000 });
  const sets = a.page.getByRole("region", { name: "Study sets matching “fund”" });
  const fundamentals = sets.getByRole("link", { name: "Fundamentals" });
  await fundamentals.waitFor({ timeout: 10000 });
  check((await sets.innerText()).includes("Programming · JavaScript"), `top bar: a study set found by its name, with its subject and topic (${(await sets.innerText()).replace(/\s+/g, " ")})`);
  check((await a.page.getByText("Nothing matches").count()) === 0, "a search that finds only study sets doesn't say nothing matches");
  await a.page.screenshot({ path: `${SHOTS}suggestions-profiles-search-sets.png` });
  await fundamentals.click();
  await a.page.waitForURL(new RegExp(`/study-sets/${JS}$`), { timeout: 10000 });
  check(true, "a study set found opens its classroom");
  check(a.errors.length === 0, `Ada: no errors ${a.errors.join(" | ").slice(0, 300)}`);
} catch (error) {
  stopped(error);
} finally {
  await browser.close();
}
finish();
