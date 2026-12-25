// The days you studied, on the report card, as Lee: three days put in the e2e database (today, yesterday and 40 days
// ago), then:
// - the summary counts them, and each day's square is as dark as its answers;
// - pointing at a square says that day's answers under the calendar, and "Days by month" lists the months as a table;
// - on a phone the calendar scrolls, starting at this week, and a tap says the day;
// - in the dark theme too; nothing logged as an error. Screenshots: study-days-*.png.
// Needs: a fresh seed; the API and the client's dev server.
// Run from client/: node e2e/study-days.mjs
import { BASE, SHOTS, ObjectId, check, collectErrors, finish, launch, signIn, stopped, withE2eDatabase } from "./lib.mjs";

const LEE = new ObjectId("000000000000000000000a02");
const TIME_ZONE = "Asia/Kolkata";
const dayOf = (date) => new Intl.DateTimeFormat("en-CA", { timeZone: TIME_ZONE }).format(date);
const daysAgo = (n) => dayOf(new Date(Date.now() - n * 86_400_000));
const DAYS = [
  { day: daysAgo(40), answers: 3, level: 1 },
  { day: daysAgo(1), answers: 65, level: 4 },
  { day: daysAgo(0), answers: 12, level: 2 },
];
const longDay = (day) => new Date(`${day}T00:00:00Z`).toLocaleDateString("en", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" });
const monthLabel = (day) => new Date(`${day}T00:00:00Z`).toLocaleDateString("en", { month: "long", year: "numeric", timeZone: "UTC" });

await withE2eDatabase(async (db) => {
  await db.collection("activity").deleteMany({ userId: LEE });
  await db.collection("activity").insertMany(DAYS.map(({ day, answers }) => ({ userId: LEE, day, answers, xp: answers * 10, timetable: [], fading: [] })));
});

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

  await page.emulateMedia({ colorScheme: "dark" });
  await page.waitForTimeout(300);
  await page.screenshot({ path: `${SHOTS}study-days-dark.png`, clip: (await section.boundingBox()) ?? undefined });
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
  await withE2eDatabase((db) => db.collection("activity").deleteMany({ userId: LEE, day: { $in: DAYS.map((d) => d.day) } }));
  await browser.close();
}
check(errors.length === 0, `nothing logged as an error${errors.length ? `: ${errors.join(" | ")}` : ""}`);
finish();
