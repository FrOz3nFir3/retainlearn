// The days you studied, on the report card, as Lee: three days put in the e2e database (today, yesterday and 40 days
// ago), and one two years back, then:
// - the summary counts them, and each day's square is as dark as its answers;
// - pointing at a square says that day's answers under the calendar, and "Days by month" lists the months as a table;
// - on a phone the calendar scrolls, starting at this week, and a tap says the day;
// - the earlier years' buttons: two years back shows that year's one day (summary and table), and the last 12 months
//   come back;
// - in the dark theme too;
// - shown on Lee's public profile once Lee turns it on ("Days studied"), and gone once it's off again;
// - nothing logged as an error. Screenshots: study-days-*.png.
// Needs: a fresh seed; the API and the client's dev server.
// Run from client/: node e2e/study-days.mjs
import { BASE, SHOTS, ObjectId, apiAs, check, collectErrors, finish, launch, signIn, stopped, withE2eDatabase } from "./lib.mjs";

const LEE = new ObjectId("000000000000000000000a02");
const TIME_ZONE = "Asia/Kolkata";
const dayOf = (date) => new Intl.DateTimeFormat("en-CA", { timeZone: TIME_ZONE }).format(date);
const daysAgo = (n) => dayOf(new Date(Date.now() - n * 86_400_000));
const DAYS = [
  { day: daysAgo(40), answers: 3, level: 1 },
  { day: daysAgo(1), answers: 65, level: 4 },
  { day: daysAgo(0), answers: 12, level: 2 },
];
const EARLIER = Number(daysAgo(0).slice(0, 4)) - 2; // two years back: never in the last 12 months
const OLD_DAY = { day: `${EARLIER}-06-15`, answers: 5 };
const longDay = (day) => new Date(`${day}T00:00:00Z`).toLocaleDateString("en", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" });
const monthLabel = (day) => new Date(`${day}T00:00:00Z`).toLocaleDateString("en", { month: "long", year: "numeric", timeZone: "UTC" });

await withE2eDatabase(async (db) => {
  await db.collection("activity").deleteMany({ userId: LEE });
  await db.collection("activity").insertMany([...DAYS, OLD_DAY].map(({ day, answers }) => ({ userId: LEE, day, answers, xp: answers * 10, timetable: [], fading: [] })));
});
const lee = await apiAs("lee_learner");
const showDays = async (on) => {
  const saved = await lee(`/campus/settings?tz=${encodeURIComponent(TIME_ZONE)}`, { method: "PATCH", body: JSON.stringify({ showStudyDays: on }) });
  if (saved.status !== 200) throw new Error(`showStudyDays ${on}: ${saved.status}`);
};
await lee(`/campus?tz=${encodeURIComponent(TIME_ZONE)}`); // Lee's player, whose settings these are

const browser = await launch();
const errors = [];
try {
  const context = await browser.newContext({ viewport: { width: 1100, height: 950 }, timezoneId: TIME_ZONE });
  const page = await context.newPage();
  collectErrors(page, { into: errors, tag: "desktop" });
  await page.goto(`${BASE}/privacy`);
  await signIn(page, "lee_learner");
  await page.goto(`${BASE}/report-card`);
  const section = page.locator("section", { has: page.getByRole("heading", { name: "Days you studied" }) });
  await section.waitFor({ timeout: 20000 });
  check((await section.getByText("3 days in the last year, 2 of the last 7.").count()) === 1, "the summary counts the days studied, and the last 7's");

  const squares = section.locator("[data-day]");
  const shown = await squares.count();
  check(shown >= 365 && shown <= 371, `a year of days, a square each (${shown})`);
  for (const { day, level } of DAYS) {
    check((await squares.and(page.locator(`[data-day="${day}"]`)).getAttribute("data-level")) === String(level), `${day}: level ${level} of 4`);
  }
  check((await squares.and(page.locator('[data-level="0"]')).count()) === shown - DAYS.length, "every other day empty");

  await section.locator(`[data-day="${DAYS[1].day}"]`).hover();
  check((await section.getByText(`${longDay(DAYS[1].day)}: 65 answers`).count()) === 1, "pointing at a day says its answers");
  await page.screenshot({ path: `${SHOTS}study-days-desktop.png`, fullPage: false, clip: (await section.boundingBox()) ?? undefined });

  const summary = section.getByText("Days by month");
  check((await section.getByRole("table").isVisible()) === false, "the months' table starts closed");
  await summary.click();
  const table = section.getByRole("table", { name: "Days you studied, by month" });
  await table.waitFor();
  const byMonth = new Map();
  for (const { day, answers } of DAYS.toReversed()) {
    const label = monthLabel(day);
    const entry = byMonth.get(label) ?? { days: 0, answers: 0 };
    byMonth.set(label, { days: entry.days + 1, answers: entry.answers + answers });
  }
  const rows = await table.locator("tbody tr").evaluateAll((trs) => trs.map((tr) => [...tr.children].map((cell) => cell.textContent.trim())));
  check(JSON.stringify(rows) === JSON.stringify([...byMonth].map(([label, m]) => [label, String(m.days), String(m.answers)])), `the months, the newest first: ${JSON.stringify(rows)}`);
  check((await table.getByRole("rowheader").count()) === byMonth.size && (await table.getByRole("columnheader").count()) === 3, "the table has its column and row headers");

  // An earlier year: its one day, and the table follows; then back to the last 12 months.
  const views = section.getByRole("group", { name: "Which days" });
  check((await views.locator("label").allTextContents()).join(",") === ["Last 12 months", EARLIER + 1, EARLIER].join(","), "the years you studied in, after the last 12 months, the newest first");
  await views.locator("label", { hasText: String(EARLIER) }).click();
  await section.getByText(`1 day in ${EARLIER}.`).waitFor({ timeout: 10000 });
  check(true, `${EARLIER}: "1 day in ${EARLIER}."`);
  check((await squares.and(page.locator(`[data-day="${OLD_DAY.day}"]`)).getAttribute("data-level")) === "1", "its day's square");
  const yearRows = await table.locator("tbody tr").evaluateAll((trs) => trs.map((tr) => [...tr.children].map((cell) => cell.textContent.trim())));
  check(JSON.stringify(yearRows) === JSON.stringify([[monthLabel(OLD_DAY.day), "1", "5"]]), `the table has that year's month only: ${JSON.stringify(yearRows)}`);
  await page.screenshot({ path: `${SHOTS}study-days-year.png`, clip: (await section.boundingBox()) ?? undefined });
  await views.locator("label", { hasText: "Last 12 months" }).click();
  await section.getByText("3 days in the last year, 2 of the last 7.").waitFor({ timeout: 5000 });
  check(true, "the last 12 months come back");

  await page.emulateMedia({ colorScheme: "dark" });
  await page.waitForTimeout(300);
  await page.screenshot({ path: `${SHOTS}study-days-dark.png`, clip: (await section.boundingBox()) ?? undefined });

  // Lee's public profile: the days once Lee shows them, gone once Lee doesn't.
  await page.emulateMedia({ colorScheme: "light" });
  const days = page.getByRole("heading", { name: "Days studied" });
  await page.goto(`${BASE}/profile/lee_learner`);
  await page.getByRole("heading", { name: "Lee Learner" }).waitFor({ timeout: 20000 });
  check((await days.count()) === 0, "the public profile hides the days until Lee shows them");
  await showDays(true);
  await page.goto(`${BASE}/profile/lee_learner`);
  await days.waitFor({ timeout: 20000 });
  const shared = page.locator("section", { has: days });
  check((await shared.getByText("3 days in the last year, 2 of the last 7.").count()) === 1, "shown: the last 12 months' days");
  check((await shared.getByRole("group", { name: "Which days" }).count()) === 0, "and no earlier years");
  await page.screenshot({ path: `${SHOTS}study-days-public.png`, fullPage: true });
  await showDays(false);
  await page.goto(`${BASE}/profile/lee_learner`);
  await page.getByRole("heading", { name: "Lee Learner" }).waitFor({ timeout: 20000 });
  check((await days.count()) === 0, "turned off: gone again");
  await context.close();

  // A phone: the calendar scrolls, starting at this week; a tap says the day.
  const phone = await browser.newContext({ viewport: { width: 390, height: 844 }, timezoneId: TIME_ZONE, hasTouch: true, isMobile: true });
  const small = await phone.newPage();
  collectErrors(small, { into: errors, tag: "phone" });
  await small.goto(`${BASE}/privacy`);
  await signIn(small, "lee_learner");
  await small.goto(`${BASE}/report-card`);
  const weeks = small.locator("[data-study-weeks]");
  await weeks.waitFor({ timeout: 20000 });
  await weeks.scrollIntoViewIfNeeded();
  const scroller = await weeks.evaluate((el) => ({ scrolls: el.scrollWidth > el.clientWidth, width: el.clientWidth }));
  check(scroller.scrolls, `the calendar scrolls on a phone (${scroller.width}px wide)`);
  const box = await weeks.boundingBox();
  const today = await small.locator(`[data-day="${DAYS[2].day}"]`).boundingBox();
  check(!!box && !!today && today.x >= box.x && today.x + today.width <= box.x + box.width, "it starts at this week, today in view");
  await small.locator(`[data-day="${DAYS[2].day}"]`).tap();
  check((await small.getByText(`${longDay(DAYS[2].day)}: 12 answers`).count()) === 1, "a tap says the day's answers");
  const daysSection = small.locator("section", { has: small.getByRole("heading", { name: "Days you studied" }) });
  await small.screenshot({ path: `${SHOTS}study-days-phone.png`, clip: (await daysSection.boundingBox()) ?? undefined });
  await phone.close();
} catch (error) {
  stopped(error);
} finally {
  await withE2eDatabase((db) => db.collection("activity").deleteMany({ userId: LEE, day: { $in: [...DAYS, OLD_DAY].map((d) => d.day) } }));
  await showDays(false).catch(() => {});
  await browser.close();
}
check(errors.length === 0, `nothing logged as an error${errors.length ? `: ${errors.join(" | ")}` : ""}`);
finish();
