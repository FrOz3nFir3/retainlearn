// A class tried as a guest is kept: its answers stay on the device, and signing in sends them to the account before
// going back, so "Sign in to keep this" is true. A finished quiz counts as finished; a review left halfway (the note's
// "sign in") can be carried on. Signs in as lee_learner through the sign-in page.
// Needs: a seed; the API and the client's dev server.
// Run from client/: node e2e/guest-keep.mjs
import { BASE, PASSWORD, SHOTS, apiAs, check, collectErrors, finish, launch, stopped } from "./lib.mjs";

const JS = "000000000000000000000b01";
const KEY = "retainlearn:guest-classes";
const browser = await launch();
async function guest(width = 1100) {
  const page = await browser.newPage({ viewport: { width, height: 950 } });
  page.on("response", (r) => r.status() >= 400 && console.log("  (response", r.status(), r.request().method(), r.url().replace(/^https?:\/\/[^/]+/, ""), ")"));
  // A guest's 401s (no session) are expected, as are aborted requests.
  return { page, errors: collectErrors(page, { ignore: /401|Unauthorized|request has been aborted/i }) };
}
const kept = (page) => page.evaluate((key) => JSON.parse(localStorage.getItem(key) ?? "[]"), KEY);
async function signInAsLee(page) {
  await page.getByLabel(/Email or username/i).fill("lee_learner");
  await page.getByLabel("Password", { exact: true }).fill(PASSWORD);
  await page.getByRole("button", { name: /^Sign in$/ }).click();
}

try {
  const leeApi = await apiAs("lee_learner");
  const lee = (path) => leeApi(path).then((r) => (r.ok ? r.json() : null));
  const before = await lee(`/study-sets/${JS}/progress`);

  // A quiz, finished as a guest.
  const { page, errors } = await guest();
  await page.goto(`${BASE}/study-sets/${JS}/quiz?round=1`);
  await page.getByText("Trying it out:").waitFor({ timeout: 20000 });
  check((await page.getByText("Trying it out: sign in at any point to save this class to your account.").count()) === 1, "guest: the note says signing in saves the class");
  for (let i = 0; i < 12; i++) {
    if (await page.getByRole("heading", { name: /done|finished/i }).count()) break;
    const options = page.locator("button:has(.rich)");
    if (!(await options.count())) {
      await page.waitForTimeout(300);
      continue;
    }
    await options.first().click();
    const next = page.getByRole("button", { name: /^(Next question|See results|Finish)/ });
    if (await next.count()) await next.first().click();
    else await page.keyboard.press("Enter");
    await page.waitForTimeout(400);
  }
  await page.getByRole("heading", { name: /done|finished/i }).waitFor({ timeout: 15000 });
  check((await page.getByText(/^\+\d+$/).count()) === 0 && !(await page.getByText("XP", { exact: true }).count()), "guest end: no XP shown before it's earned");
  const keptQuiz = await kept(page);
  check(keptQuiz.length === 1 && keptQuiz[0].setId === JS && keptQuiz[0].batches.some((b) => b.finished), "guest end: the class is kept on the device, finished");
  await shot(page, "guest-end");

  await page.getByRole("link", { name: "Sign in to keep this" }).click();
  await page.waitForURL(/\/sign-in$/);
  await page.getByText("Sign in and the class you just took is saved to your account.").waitFor({ timeout: 10000 });
  check(true, "sign-in: says the class is saved as you sign in");
  await signInAsLee(page);
  await page.waitForURL(new RegExp(`/study-sets/${JS}$`), { timeout: 15000 });
  check(true, "signed in: back to the classroom");
  check((await kept(page)).length === 0, "signed in: nothing left on the device");
  const after = await lee(`/study-sets/${JS}/progress`);
  check((after?.quiz?.finished ?? 0) === (before?.quiz?.finished ?? 0) + 1, `signed in: the quiz counts as finished on the account (${before?.quiz?.finished ?? 0} → ${after?.quiz?.finished ?? 0})`);
  check(Object.keys(after?.questions ?? {}).length >= 1, "signed in: its answers are in the account's progress");
  check(errors.length === 0, `quiz: no errors ${errors.join(" | ").slice(0, 300)}`);
  await page.close();

  // A review left halfway as a guest, through the note's "sign in": carried on from the account.
  const second = await guest(400);
  await second.page.goto(`${BASE}/study-sets/${JS}/review?round=1`);
  await second.page.getByText("Trying it out:").waitFor({ timeout: 20000 });
  // Through the first flashcard only (its points, if it has them), so the class is left with one answer given.
  const onSecond = () => second.page.getByText(/Flashcard 2 of \d+/).count();
  for (let i = 0; i < 20 && !(await onSecond()); i++) {
    const show = second.page.getByRole("button", { name: /^(Show answer|Reveal)/ });
    if (await show.count()) await show.first().click();
    await second.page.waitForTimeout(200);
    const rate = second.page.getByRole("button", { name: /^(Perfect|Knew it|Next flashcard)/ });
    if (await rate.count()) await rate.first().click();
    await second.page.waitForTimeout(200);
  }
  check((await onSecond()) > 0, "guest: one flashcard reviewed, the class still going");
  await second.page.getByRole("link", { name: "sign in" }).click();
  await second.page.waitForURL(/\/sign-in$/);
  // Kept as the class closes, which can be just after the address changes.
  await second.page.waitForFunction((key) => !!localStorage.getItem(key), KEY, { timeout: 5000 }).catch(() => {});
  const keptReview = await kept(second.page);
  const said = keptReview.map((s) => s.batches.map((b) => `batch ${b.seq}: ${b.answers.length} answers${b.finished ? ", finished" : ""}`).join("; ")).join(" | ");
  check(keptReview.length === 1 && keptReview[0].batches.every((b) => !b.finished), `guest left halfway: the class so far is kept, unfinished (${keptReview.length} kept${said ? `: ${said}` : ""})`);
  await signInAsLee(second.page);
  await second.page.waitForURL(new RegExp(`/study-sets/${JS}$`), { timeout: 15000 });
  const progress = await lee(`/study-sets/${JS}/progress`);
  check(progress?.classInProgress?.key === keptReview[0]?.batches[0]?.classKey, "signed in: the review is the class in progress, to carry on");
  await shot(second.page, "guest-halfway-classroom");
  check(second.errors.length === 0, `review: no errors ${second.errors.join(" | ").slice(0, 300)}`);
} catch (error) {
  stopped(error);
} finally {
  await browser.close();
}
finish();

function shot(page, name) {
  return page.screenshot({ path: `${SHOTS}${name}.png`, fullPage: true });
}
