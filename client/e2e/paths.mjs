// Skill paths, as a visitor, then as Lee (and Ada):
// - the list and a path's page signed out (2D), with the way to sign in;
// - Lee: the list and a path's page as panels over the same 3D world; following it; Up next; the campus's timetable
//   leading with the path's step; testing out of a step (passed, its step marked); a picked step's own class;
// - the subject's page (path order, the path's card, badges) and the classroom's banner;
// - the editor: a new path through the picker, saved; suggesting a change to Ada's path, and Ada accepting it;
// - a copy; with every step done, the final exam open (no claim); Ada taking the exam off, then the skill claimed, on
//   the report card and profile; no errors.
// Needs: a fresh seed, then setup-paths.mjs and setup-campus.mjs Programming; the API and the client's dev server.
// WebGL.
// Run from client/: node e2e/paths.mjs
import { API, BASE, SHOTS, check, collectErrors, finish, launch, signIn, stopped } from "./lib.mjs";

const browser = await launch({ webgl: true });
const errors = [];
// The API's 401 and 409 answers the pages expect aren't errors here.
const watch = (page) => collectErrors(page, { into: errors, ignore: /status of 40[19]/i });
async function openAs(username) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 820 } });
  const page = await context.newPage();
  await page.goto(`${BASE}/privacy`);
  await signIn(page, username);
  watch(page);
  return { context, page };
}
const kept = (page) => page.evaluate(() => document.querySelector("canvas")?.dataset.kept === "yes");
const keep = async (page) => {
  await page.locator("canvas").waitFor({ timeout: 30000 });
  await page.waitForTimeout(1500);
  await page.evaluate(() => (document.querySelector("canvas").dataset.kept = "yes"));
};
const later = async (page) => {
  const talk = page.locator("dialog[open]");
  await talk.waitFor({ timeout: 6000 }).catch(() => {});
  await talk.getByRole("button", { name: "Later" }).click({ timeout: 1500 }).catch(() => {});
};
const panelOf = (page) =>
  page.evaluate(() => {
    const el = document.querySelector("main .panel.fixed");
    return el ? Math.round(el.getBoundingClientRect().width) : null;
  });

try {
  // ---- Signed out ----
  {
    const context = await browser.newContext({ viewport: { width: 1280, height: 820 } });
    const page = await context.newPage();
    watch(page);
    await page.goto(`${BASE}/paths`);
    await page.getByRole("heading", { level: 1, name: "Skill paths" }).waitFor({ timeout: 20000 });
    await page.getByRole("link", { name: "JavaScript fundamentals" }).waitFor({ timeout: 10000 });
    check((await page.locator("canvas").count()) === 0 && (await page.getByRole("link", { name: "My JavaScript notes" }).count()) === 0, "signed out: the list, 2D, public paths only");
    await page.getByRole("link", { name: "JavaScript fundamentals" }).click();
    await page.getByRole("heading", { level: 1, name: "JavaScript fundamentals" }).waitFor({ timeout: 10000 });
    check((await page.getByRole("link", { name: "Sign in" }).count()) >= 1 && (await page.getByText("to follow it, suggest changes or make your own copy.").count()) === 1, "a path's page signed out: its steps, and signing in to follow it");
    check((await page.locator("ol li").count()) === 2, "its two steps");
    await context.close();
  }

  // ---- Lee, in 3D ----
  const { context, page } = await openAs("lee_learner");
  await page.goto(`${BASE}/`);
  await keep(page);
  await later(page);
  await page.getByRole("navigation", { name: "Main" }).first().getByRole("link", { name: "Paths" }).click();
  await page.getByRole("heading", { level: 1, name: "Skill paths" }).waitFor({ timeout: 10000 });
  check((await kept(page)) && (await panelOf(page)) === 440, "the list: a panel over the same world");
  await page.getByRole("link", { name: "JavaScript fundamentals" }).click();
  await page.getByRole("heading", { level: 1, name: "JavaScript fundamentals" }).waitFor({ timeout: 10000 });
  check((await kept(page)) && (await panelOf(page)) === 440, "a path's page: a panel over the same world");
  await page.getByRole("button", { name: "Follow this path" }).click();
  await page.getByText("Following", { exact: true }).waitFor({ timeout: 8000 });
  check((await page.getByRole("button", { name: "Stop following" }).count()) === 1, "following it: Following, and Stop following");
  check((await page.getByRole("region", { name: "Up next" }).count()) === 1 || (await page.locator('[aria-label="Up next"]').count()) === 1, "Up next for its current step");
  await page.screenshot({ path: `${SHOTS}paths-followed.png` });

  // The campus: today planned again, the path's step first.
  await page.goto(`${BASE}/`);
  await page.locator("canvas").waitFor({ timeout: 30000 });
  await later(page);
  await page.getByText("Your path, step 1").first().waitFor({ timeout: 15000 }).catch(() => {});
  check((await page.getByText("Your path, step 1").count()) >= 1, "today's timetable leads with the path's step (Why: Your path, step 1)");

  // Testing out of step 1 (Fundamentals: one question).
  const path = await page.evaluate(async (API) => (await fetch(`${API}/paths?search=javascript`, { credentials: "include" }).then((r) => r.json())).paths[0]._id, API);
  await page.goto(`${BASE}/paths/${path}`);
  await page.getByRole("link", { name: "Skip with a test" }).first().click();
  await page.waitForURL(/\/quiz\?testout=1&step=/, { timeout: 10000 });
  await page.getByText(/Skip test, 1 right to pass/).waitFor({ timeout: 15000 });
  check(true, "the test out: its pass mark in the header");
  await page.getByRole("button", { name: /^[A-D] No$/ }).first().click();
  await page.keyboard.press("Enter");
  await page.getByRole("heading", { name: /Step passed|Not passed yet|Test finished/ }).waitFor({ timeout: 15000 });
  check((await page.getByRole("heading", { name: "Step passed" }).count()) === 1, "answered right: Step passed");
  await page.goto(`${BASE}/paths/${path}`);
  await page.getByRole("heading", { level: 1, name: "JavaScript fundamentals" }).waitFor({ timeout: 10000 });
  await page.getByText("Test passed").first().waitFor({ timeout: 10000 });
  check(true, "back on the path: step 1 Test passed");

  // A picked step's own class (step 2: one flashcard picked).
  const upNext = page.getByRole("region", { name: "Up next" });
  check(/Review this step|Go over what you missed|Quiz this step/.test(await upNext.innerText()), "Up next: the picked step's own class");
  await upNext.getByRole("link", { name: /^Up next · Step / }).click();
  await page.waitForURL(/\?step=/, { timeout: 10000 });
  await page.locator("main").first().waitFor({ timeout: 10000 });
  await page.waitForTimeout(2500);
  check(/This step|Review|What does/.test(await page.locator("body").innerText()), "its class opens on the step");
  await page.goto(`${BASE}/subjects/Programming`);
  await page.getByRole("heading", { level: 1, name: "Programming" }).waitFor({ timeout: 15000 });
  await page.waitForTimeout(2000);
  check((await page.getByRole("link", { name: /JavaScript fundamentals.*your path/ }).count()) === 1, "the subject's page: the path's card");
  await page.goto(`${BASE}/study-sets/000000000000000000000b01`);
  await page.getByRole("region", { name: "Your path" }).waitFor({ timeout: 15000 }).catch(() => {});
  check((await page.getByRole("region", { name: "Your path" }).count()) === 1, "the classroom's banner: its step in your path");

  // The editor: a new path through the picker.
  await page.goto(`${BASE}/paths/new`);
  await page.getByRole("heading", { level: 1, name: "New path" }).waitFor({ timeout: 15000 });
  await page.getByLabel("Title").fill("Lee's own path");
  await page.getByRole("combobox", { name: "Subject" }).fill("Programming");
  await page.getByRole("combobox", { name: "Subject" }).press("Tab");
  await page.getByRole("button", { name: "Add the first step" }).click();
  await page.getByRole("button", { name: /Fundamentals/ }).first().click();
  await page.getByRole("button", { name: "Add step" }).last().click();
  await page.getByRole("button", { name: "Create path" }).click();
  await page.waitForURL(/\/paths\/[0-9a-f]{24}$/, { timeout: 10000 });
  await page.getByRole("heading", { level: 1, name: "Lee's own path" }).waitFor({ timeout: 10000 });
  check(true, "a new path, made through the picker, opens its page");
  await page.getByRole("link", { name: "Edit" }).click();
  await page.getByLabel("Title").fill("Lee's own path, renamed");
  await page.getByRole("button", { name: "Save path" }).click();
  await page.getByRole("heading", { level: 1, name: "Lee's own path, renamed" }).waitFor({ timeout: 10000 });
  check(true, "edited and saved");

  // Suggesting a change to Ada's path.
  await page.goto(`${BASE}/paths/${path}/edit`);
  await page.getByRole("heading", { level: 1, name: /Suggest changes/ }).waitFor({ timeout: 15000 });
  await page.getByLabel("What it's for").fill("From var, let and const to the event loop, in order.");
  check((await page.getByText("What you're suggesting").count()) === 1, "suggest mode: what you're suggesting");
  await page.getByRole("button", { name: "Suggest changes" }).click();
  await page.waitForURL(new RegExp(`/paths/${path}$`), { timeout: 10000 });
  await page.getByText("Pending review").waitFor({ timeout: 10000 });
  check(true, "the suggestion sent, pending review");
  // A copy.
  await page.getByRole("button", { name: "Copy to my paths" }).click();
  await page.waitForURL(/\/paths\/[0-9a-f]{24}\/edit$/, { timeout: 10000 });
  await page.getByRole("heading", { level: 1, name: /Edit: JavaScript fundamentals \(copy\)/ }).waitFor({ timeout: 10000 });
  check(true, "a copy, opened in its editor");

  // Ada accepts the suggestion.
  {
    const ada = await openAs("ada_author");
    await ada.page.goto(`${BASE}/paths/${path}`);
    await ada.page.getByText(/Suggested changes \(1\)/).waitFor({ timeout: 15000 });
    await ada.page.getByRole("button", { name: "Accept" }).click();
    await ada.page.getByText("From var, let and const to the event loop, in order.").first().waitFor({ timeout: 10000 });
    check(true, "Ada accepts it: the path changes");
    await ada.context.close();
  }
  await page.goto(`${BASE}/paths/${path}`);
  await page.getByText("Accepted").first().waitFor({ timeout: 10000 }).catch(() => {});
  check((await page.getByText("Accepted").count()) >= 1, "Lee sees it accepted");

  // Skills: test out of step 2 too. The path ends with a final exam, so its skill is the exam's (a match in the stadium,
  // not checked here); without one, finishing every step earns it: Ada takes the exam off, and Lee claims it.
  await page.getByRole("link", { name: "Skip with a test" }).first().click();
  await page.getByText(/Skip test, 1 right to pass/).waitFor({ timeout: 15000 });
  await page.getByRole("button", { name: /^[A-D] No$/ }).first().click();
  await page.keyboard.press("Enter");
  await page.getByRole("heading", { name: "Step passed" }).waitFor({ timeout: 15000 });
  await page.goto(`${BASE}/paths/${path}`);
  const claim = page.getByRole("button", { name: "Claim the skill" });
  // Not open: say why (each step's row, and the steps and tests passed as the API has them).
  const why = async () => {
    const rows = await page.locator("ol li").evaluateAll((all) => all.map((li) => li.innerText.split("\n").slice(0, 3).join(" / ")));
    const view = await page.evaluate(async ([API, id]) => (await fetch(`${API}/paths/${id}`, { credentials: "include" })).json(), [API, path]);
    return `${rows.join(" | ")}; steps ${JSON.stringify(view.steps?.map((s) => s.id))}, tested out ${JSON.stringify(view.you?.testedOut)}`;
  };
  const exam = page.getByRole("link", { name: "Take the final exam" });
  await exam.waitFor({ timeout: 15000 }).catch(() => {});
  check((await exam.getAttribute("href").catch(() => null)) === `/stadium/match?exam=${path}` && (await claim.count()) === 0, `every step done: the final exam is open, and no claim (winning the exam earns it)${(await exam.count()) ? "" : `: ${await why()}`}`);
  {
    const ada = await openAs("ada_author");
    await ada.page.goto(`${BASE}/paths/${path}/edit`);
    await ada.page.getByRole("checkbox", { name: /^End with a final exam/ }).uncheck({ timeout: 15000 });
    await ada.page.getByRole("button", { name: "Save path" }).click();
    await ada.page.waitForURL(new RegExp(`/paths/${path}$`), { timeout: 10000 });
    await ada.context.close();
  }
  await page.goto(`${BASE}/paths/${path}`);
  await claim.or(page.getByRole("button", { name: /^Finish \d+ more steps? first$/ })).first().waitFor({ timeout: 15000 });
  if (!(await claim.count())) throw new Error(`the exam taken off and every step done, but no claim: ${await why()}`);
  await claim.click();
  await page.getByText(/^Earned on /).waitFor({ timeout: 10000 });
  check(true, "the exam taken off: every step done, the skill claimed");
  await page.goto(`${BASE}/report-card`);
  await page.getByRole("heading", { name: "Skills", exact: true }).waitFor({ timeout: 15000 });
  check((await page.getByRole("link", { name: "JavaScript fundamentals" }).count()) >= 1, "the report card's Skills");
  await page.goto(`${BASE}/profile`);
  await page.getByRole("heading", { name: "Skills earned" }).waitFor({ timeout: 15000 });
  await page.waitForTimeout(1500);
  check((await page.getByRole("link", { name: "JavaScript fundamentals" }).count()) === 1, "the profile's Skills earned");
  check(errors.length === 0, `no errors (${errors.join(" | ")})`);
  await context.close();
} catch (error) {
  stopped(error);
} finally {
  await browser.close();
}
finish();
