// The coach on the 2D campus, and the theme as a setting: a first visit's coach comes over with the tour, then today's
// news; Later keeps them away for the day (kept on the player); what you tell them in "Change plans" (the days they
// come, a break and "I'm back", another coach, and Back keeping yours) is kept and followed, and one that doesn't go
// through is said; the same in Settings; the
// theme picked in the account menu is saved to the account and follows you to another browser.
// Needs: a fresh seed; the API and the client's dev server. 2D (no WebGL; campus-3d.mjs checks the 3D campus).
// Run from client/: node e2e/coach.mjs
import { BASE, SHOTS, check, collectErrors, finish, launch, sessionOf, stopped } from "./lib.mjs";

// The 2D campus: Chrome without WebGL, so the campus is the 2D page (the 3D one is campus-3d.mjs).
const browser = await launch({ webgl: false });
// Lee signed in once; each browser context starts from that session.
const session = await sessionOf(browser, "lee_learner");
async function open() {
  const context = await browser.newContext({ viewport: { width: 1100, height: 900 }, storageState: session });
  const page = await context.newPage();
  return { context, page, errors: collectErrors(page) };
}
// The campus as the app gets it (the endpoint needs the app's CSRF token): from its next load.
const campusOnLoad = async (page) => {
  const response = page.waitForResponse((r) => r.url().includes("/api/campus?") && r.request().method() === "GET", { timeout: 20000 });
  await page.reload();
  return (await response).json();
};
// The next load as if there were news not yet heard and no Later today: whether the coach comes by themselves then is
// down to your plan (the days, a break), as the server keeps it.
const withNews = (page) =>
  page.route(
    (url) => url.pathname === "/api/campus",
    async (route) => {
      const response = await route.fetch();
      const json = await response.json();
      Object.assign(json.player.coach, { heard: null, quiet: null });
      await route.fulfill({ response, json });
    },
    { times: 1 },
  );
const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const weekday = (day) => WEEKDAYS[new Date(`${day}T12:00:00Z`).getUTCDay()];

try {
  const { context, page, errors } = await open();
  await page.goto(`${BASE}/`);
  const talk = page.locator("dialog[open]");
  await talk.getByRole("heading", { name: /^Coach \w+$/ }).waitFor({ timeout: 20000 });
  check(true, "a first visit: the coach comes over by themselves");
  await talk.getByText(/^Hi, I'm Coach \w+! This is your campus/).first().waitFor({ timeout: 5000 });
  check(true, "the tour's first line, typed out");
  await talk.getByRole("button", { name: "Next" }).click();
  await talk.getByRole("button", { name: "Next" }).click();
  await talk.getByRole("button", { name: "What's on today?" }).click();
  await talk.getByText(/All quiet today|First up today|Next on your timetable/).first().waitFor({ timeout: 5000 });
  check(true, "after the tour, today's news");
  check((await talk.getByRole("group", { name: "Also" }).getByRole("button", { name: "Report card" }).count()) === 1, "the report card is always an option");
  await page.screenshot({ path: `${SHOTS}coach-talk.png` });
  await talk.getByRole("button", { name: "Later" }).click();
  await talk.waitFor({ state: "detached", timeout: 5000 });
  const kept = await campusOnLoad(page);
  check(kept.player.coach.toured === true && kept.player.coach.quiet === kept.day && kept.player.coach.heard?.startsWith(`${kept.day}|`), "the tour, the line heard and Later are kept on the player");
  // (campusOnLoad reloaded the page)
  await page.getByRole("button", { name: /^Talk to Coach \w+$/ }).waitFor({ timeout: 20000 });
  await page.waitForTimeout(1500);
  check((await page.locator("dialog[open]").count()) === 0, "after Later, the coach doesn't come over again today");
  await page.getByRole("button", { name: /^Talk to Coach \w+$/ }).click();
  await talk.getByRole("heading", { name: /^Coach \w+$/ }).waitFor({ timeout: 5000 });
  check(true, "the card brings them any time");
  await page.keyboard.press("Escape");
  await talk.waitFor({ state: "detached", timeout: 5000 });
  check(true, "Esc ends the talk");

  // Change plans: the days they come, without today. A choice is tapped as a person does: its pill or tile, the label
  // (the box itself is visually hidden).
  const tap = (scope, role, name) => scope.locator("label").filter({ has: page.getByRole(role, name ? { name } : {}) });
  const card = page.getByRole("button", { name: /Coach \w+/ }).first();
  const plans = async () => {
    await card.click();
    await talk.getByRole("group", { name: "Also" }).getByRole("button", { name: "Change plans" }).click();
    await talk.getByText("Sure. What would you like to change?").first().waitFor({ timeout: 5000 });
  };
  const thanks = async (said) => {
    await talk.getByText(said).first().waitFor({ timeout: 5000 });
    await talk.getByRole("button", { name: "Thanks" }).click();
    await talk.waitFor({ state: "detached", timeout: 5000 });
  };
  const today = weekday(kept.day);
  await plans();
  await talk.getByRole("button", { name: "Come on different days" }).click();
  await talk.getByRole("group", { name: "Days I come over" }).waitFor({ timeout: 5000 });
  check((await page.evaluate(() => document.activeElement?.getAttribute("type"))) === "checkbox", "each step starts on its first choice");
  check((await talk.getByRole("checkbox", { checked: true }).count()) === 7, "with no plan yet, they come every day");
  await tap(talk, "checkbox", today).click();
  await talk.getByRole("button", { name: "That's it" }).click();
  await thanks(/ it is\. The other days I'm at my office/);
  let campus = await campusOnLoad(page);
  check(campus.player.coach.days?.length === 6 && !campus.player.coach.days.includes(WEEKDAYS.indexOf(today)), `the days are kept: not ${today}`);
  await withNews(page);
  await page.reload();
  await page.getByRole("button", { name: /^Coach \w+ has news: talk$/ }).waitFor({ timeout: 20000 });
  await page.waitForTimeout(1500);
  check((await page.locator("dialog[open]").count()) === 0, "on a day they don't come, they don't come over with news; their card says it");

  // Back to every day, then a break of 3 days: no coming over with news until "I'm back".
  await plans();
  await talk.getByRole("button", { name: "Come on different days" }).click();
  await tap(talk, "checkbox", today).click();
  await talk.getByRole("button", { name: "That's it" }).click();
  await thanks("Every day it is. See you tomorrow!");
  await plans();
  await talk.getByRole("button", { name: "I'm taking a break" }).click();
  await talk.getByRole("button", { name: "3 days" }).click();
  await thanks(/^Enjoy the break! I'll come over again on \w+day, \w+ \d+\./);
  campus = await campusOnLoad(page);
  check(campus.player.coach.days?.length === 7 && campus.player.coach.awayUntil > campus.day, "the break is kept, to a day ahead");
  await withNews(page);
  await page.reload();
  await page.getByRole("button", { name: /^Coach \w+ has news: talk$/ }).waitFor({ timeout: 20000 });
  await page.waitForTimeout(1500);
  check((await page.locator("dialog[open]").count()) === 0, "on a break, they don't come over");
  await plans();
  check((await talk.getByRole("button", { name: "I'm taking a break" }).count()) === 0, "on a break, the reply is \"I'm back\"");
  await talk.getByRole("button", { name: "I'm back" }).click();
  await thanks("Welcome back! I'll come over as before.");
  await withNews(page);
  await page.reload();
  await talk.getByRole("heading", { name: /^Coach \w+$/ }).waitFor({ timeout: 20000 });
  check(true, "back from the break, they come over with news again");
  await page.keyboard.press("Escape");
  await talk.waitFor({ state: "detached", timeout: 5000 });

  // A change that doesn't go through (offline): the coach says so, and nothing is kept.
  await plans();
  await talk.getByRole("button", { name: "Come on different days" }).click();
  const logged = errors.length;
  await page.route((url) => url.pathname === "/api/campus/coach", (route) => route.abort(), { times: 1 });
  await tap(talk, "checkbox", today).click();
  await talk.getByRole("button", { name: "That's it" }).click();
  await thanks("Hmm, that didn't go through. Check your connection, then try again.");
  campus = await campusOnLoad(page);
  check(campus.player.coach.days?.length === 7, "a change that didn't go through: the coach says so, and the days are as they were");
  // The request stopped on purpose logs its own line.
  errors.push(...errors.splice(logged).filter((e) => !/^Failed to load resource/.test(e)));
  await page.getByRole("button", { name: /Coach \w+/ }).first().waitFor({ timeout: 20000 });

  // Another coach: each shown as you tap them, Back keeps yours, Choose makes them yours.
  const mine = (await page.getByRole("button", { name: /Coach \w+/ }).first().getAttribute("aria-label")).match(/Coach (\w+)/)[1];
  await plans();
  await talk.getByRole("button", { name: "I'd like a new coach" }).click();
  const tiles = talk.getByRole("radio");
  await tiles.first().waitFor({ timeout: 5000 });
  check((await tiles.count()) === 4, "four coaches to choose from");
  const names = await tiles.evaluateAll((radios) => radios.map((r) => r.closest("label")?.lastChild?.textContent?.trim()));
  check(!names.includes(mine) && new Set(names).size === 4, `each new, none of them ${mine}: ${names.join(", ")}`);
  await tap(talk, "radio").nth(1).click();
  await talk.getByRole("heading", { name: `Coach ${names[1]}` }).waitFor({ timeout: 5000 });
  check(true, "a coach tapped is shown in their place");
  await talk.getByRole("button", { name: "Back" }).click();
  await talk.getByRole("heading", { name: `Coach ${mine}` }).waitFor({ timeout: 5000 });
  check(true, "Back keeps your coach");
  await talk.getByRole("button", { name: "I'd like a new coach" }).click();
  const chosen = (await tiles.evaluateAll((radios) => radios.map((r) => r.closest("label")?.lastChild?.textContent?.trim())))[2];
  check((await talk.getByRole("button", { name: "Choose" }).isDisabled()), "Choose waits for a coach tapped");
  await tap(talk, "radio").nth(2).click();
  await talk.getByRole("button", { name: `Choose ${chosen}` }).click();
  await thanks(`Hi, I'm Coach ${chosen}! Good to meet you.`);
  campus = await campusOnLoad(page);
  check(campus.player.coach.pick?.name === chosen, `the coach chosen is kept: ${chosen}`);
  await page.getByRole("button", { name: `Talk to Coach ${chosen}` }).waitFor({ timeout: 20000 });
  check(true, "and is your coach after a reload");
  await page.screenshot({ path: `${SHOTS}coach-chosen.png` });

  // The same in Settings, each kept as it's picked.
  await page.goto(`${BASE}/profile`);
  const section = page.getByRole("region", { name: "Your coach" });
  await section.getByRole("radio", { name: chosen }).waitFor({ timeout: 20000 });
  check(await section.getByRole("radio", { name: chosen }).isChecked(), "Settings: your coach is the one picked");
  const patched = () => page.waitForResponse((r) => r.url().includes("/api/campus/coach") && r.request().method() === "PATCH", { timeout: 10000 });
  let sent = patched();
  await tap(section, "checkbox", "Sunday").click();
  check(JSON.parse((await sent).request().postData() ?? "{}").days?.includes(0) === false, "Settings: a day off is kept");
  sent = patched();
  await section.getByRole("button", { name: "A week" }).click();
  check((await sent).status() === 200, "Settings: a break is kept");
  await section.getByText(/^Back on \w+day, \w+ \d+$/).waitFor({ timeout: 5000 });
  // The button pressed is replaced: focus goes to the one in its place, which says when the break ends.
  const focused = () => page.evaluate(() => ({ text: document.activeElement?.textContent ?? "", about: document.getElementById(document.activeElement?.getAttribute("aria-describedby") ?? "")?.textContent ?? "" }));
  let now = await focused();
  check(now.text === "I'm back" && /^Back on /.test(now.about), `Settings: focus on "I'm back", which says when the break ends (${JSON.stringify(now)})`);
  sent = patched();
  await section.getByRole("button", { name: "I'm back" }).click();
  check(JSON.parse((await sent).request().postData() ?? "{}").awayUntil === null, "Settings: and \"I'm back\"");
  now = await focused();
  check(now.text === "3 days", `Settings: then focus on the break's first button (${JSON.stringify(now)})`);
  const another = (await section.getByRole("radio").evaluateAll((radios) => radios.map((r) => r.closest("label")?.lastChild?.textContent?.trim()))).find((n) => n !== chosen);
  sent = patched();
  await tap(section, "radio", another).click();
  check(JSON.parse((await sent).request().postData() ?? "{}").pick?.name === another, `Settings: another coach is kept: ${another}`);
  // A change that doesn't go through says so, and the day is back as it was; the next one that's kept clears it.
  const failedNote = section.getByRole("status").getByText("Your change wasn't saved. Check your connection, then try again.");
  const before = errors.length;
  await page.route((url) => url.pathname === "/api/campus/coach", (route) => route.abort(), { times: 1 });
  await tap(section, "checkbox", "Monday").click();
  await failedNote.waitFor({ timeout: 5000 });
  await section.getByRole("checkbox", { name: "Monday", checked: true }).waitFor({ timeout: 5000 });
  check(true, "Settings: a change that didn't go through says so, and the day is back on");
  errors.push(...errors.splice(before).filter((e) => !/^Failed to load resource/.test(e)));
  sent = patched();
  await tap(section, "checkbox", "Sunday").click();
  await sent;
  await failedNote.waitFor({ state: "detached", timeout: 5000 });
  check(true, "Settings: the next change that's kept clears the note");
  await page.screenshot({ path: `${SHOTS}coach-settings.png`, fullPage: true });
  await page.goto(`${BASE}/`);
  await page.getByRole("button", { name: /Coach \w+/ }).first().waitFor({ timeout: 20000 });

  // The theme: picked in the account menu, saved to the account.
  await page.getByRole("button", { name: /your account$/ }).click();
  const saved = page.waitForResponse((r) => r.url().includes("/api/campus/settings") && r.request().method() === "PATCH", { timeout: 10000 });
  await page.getByRole("menuitemradio", { name: "Dark" }).click();
  await page.waitForTimeout(800);
  const response = await saved;
  check(response.status() === 200 && JSON.parse(response.request().postData() ?? "{}").theme === "dark", "the theme picked is saved to the account");
  await page.screenshot({ path: `${SHOTS}coach-dark.png` });
  check(errors.length === 0, `no errors ${errors.join(" | ").slice(0, 300)}`);
  await context.close();

  // Another browser (no pick of its own): the account's theme applies.
  const other = await open();
  await other.page.goto(`${BASE}/`);
  await other.page.getByRole("button", { name: /Coach \w+/ }).first().waitFor({ timeout: 20000 });
  await other.page.waitForFunction(() => document.querySelector('meta[name="color-scheme"]')?.getAttribute("content") === "dark", null, { timeout: 10000 });
  check(true, "another browser: the account's theme applies");
  check(other.errors.length === 0, `other browser: no errors ${other.errors.join(" | ").slice(0, 300)}`);
  await other.context.close();
} catch (error) {
  stopped(error);
} finally {
  await browser.close();
}
finish();
