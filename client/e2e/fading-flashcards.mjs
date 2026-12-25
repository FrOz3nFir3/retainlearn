// Flashcards that come back as they fade, as Lee: a flashcard of four points added to JavaScript and reviewed (all
// known), then its marks put back in time in the e2e database (three known once, 10 days ago, so due; one known three
// times, yesterday, so not yet), then:
// - the subject page marks JavaScript "Fading" and its Up next keeps the flashcard fresh (not Training: no player
//   card is fading), and the campus's timetable has "Keep 1 flashcard fresh";
// - its Start opens the short class (?due=1), which asks only the three fading points, and ends "Kept fresh";
// - each of those points steps up (to 2, dated today), the other stays as it was, and the subject page drops "Fading";
// - on a phone the class fits; nothing logged as an error. Screenshots: fading-flashcards-*.png.
// Needs: a fresh seed; the API and the client's dev server.
// Run from client/: node e2e/fading-flashcards.mjs
import { BASE, SHOTS, ObjectId, addFlashcard, apiAs, check, collectErrors, finish, launch, saveChanges, signIn, stopped, withE2eDatabase } from "./lib.mjs";

const LEE = new ObjectId("000000000000000000000a02");
const JS = "000000000000000000000b01";
const SEEN_WHOLE = ["000000000000000000000c01", "000000000000000000000c02"]; // the set's two one-line flashcards
const TIME_ZONE = "Asia/Kolkata";
const dayOf = (date) => new Intl.DateTimeFormat("en-CA", { timeZone: TIME_ZONE }).format(date);
const ago = (days) => new Date(Date.now() - days * 86_400_000);
const today = dayOf(new Date());

const ada = await apiAs("ada_author");
const lee = await apiAs("lee_learner");
const progressOf = async () => (await lee(`/study-sets/${JS}/progress`)).json();
const until = async (test, ms = 8000) => {
  for (const end = Date.now() + ms; Date.now() < end; await new Promise((r) => setTimeout(r, 250))) if (await test()) return true;
  return false;
};

// The 2D campus, so the timetable and the subject's rooms are plain to read.
if ((await lee(`/campus/settings?tz=${encodeURIComponent(TIME_ZONE)}`, { method: "PATCH", body: JSON.stringify({ view3d: false }) })).status !== 200) throw new Error("setting 2D");
const card = addFlashcard({
  question: "<p>Name four ideas JavaScript code leans on, and what each means.</p>",
  answer:
    "<ul><li><p><strong>Hoisting:</strong> declarations move to the top of their scope.</p></li><li><p><strong>Closures:</strong> a function keeps the variables around it.</p></li><li><p><strong>Promises:</strong> a value that arrives later.</p></li><li><p><strong>Modules:</strong> files that export and import.</p></li></ul>",
});
if ((await saveChanges(ada, JS, [card])).status !== 200) throw new Error("adding the flashcard of four points");

const browser = await launch();
const errors = [];
try {
  const context = await browser.newContext({ viewport: { width: 1100, height: 950 }, timezoneId: TIME_ZONE });
  const page = await context.newPage();
  collectErrors(page, { into: errors, tag: "desktop" });
  await page.goto(`${BASE}/privacy`);
  await signIn(page, "lee_learner");

  // Reviewed once, every point known: the marks a later day brings back.
  await page.goto(`${BASE}/study-sets/${JS}/review?ids=${card.id}`);
  for (let i = 0; i < 4; i++) {
    await page.getByRole("button", { name: "Reveal Space" }).click({ timeout: 20000 });
    await page.getByRole("button", { name: "Knew it 1" }).click();
  }
  check(await until(async () => (await progressOf()).flashcards?.[card.id]?.points?.length === 4), "setup: reviewed, its four points marked");
  const keys = (await progressOf()).flashcards[card.id].points.map((p) => p.key);
  const [fresh, ...fading] = keys;
  await withE2eDatabase(async (db) => {
    const whole = (id) => [`flashcards.${id}`, { seenAt: ago(1), missedOn: null, points: [{ key: "(whole)", knew: true, at: ago(1), level: 6 }] }];
    const marks = keys.map((key) => (key === fresh ? { key, knew: true, at: ago(1), level: 3 } : { key, knew: true, at: ago(10), level: 1 }));
    await db.collection("progress").updateOne(
      { userId: LEE, setId: new ObjectId(JS) },
      { $set: { [`flashcards.${card.id}`]: { seenAt: ago(1), missedOn: null, points: marks }, ...Object.fromEntries(SEEN_WHOLE.map(whole)), classInProgress: null } },
    );
    await db.collection("activity").updateMany({ userId: LEE, day: today }, { $set: { timetable: [] } }); // planned again at the next load
  });

  // The subject page: JavaScript fading, from the server's count.
  await page.goto(`${BASE}/subjects/Programming`);
  await page.getByText("Fundamentals").first().waitFor({ timeout: 20000 });
  check(await until(async () => (await page.getByText("Fading", { exact: true }).count()) > 0), "the subject page marks JavaScript Fading");
  check(await until(async () => (await page.locator(`a[href="/study-sets/${JS}/review?due=1"]`).count()) > 0), "its Up next here is the short class that keeps the flashcard fresh");
  check((await page.locator('a[href^="/stadium/training"]').count()) === 0, "and nothing offers Training: no player card is fading");

  // The timetable: the short class, with its reason.
  const campus = await (await lee(`/campus?tz=${encodeURIComponent(TIME_ZONE)}`)).json();
  const at = campus.timetable.findIndex((p) => p.why?.kind === "fadingFlashcards");
  check(at >= 0 && campus.timetable[at].why.n === 1, `the timetable keeps 1 flashcard fresh (${JSON.stringify(campus.timetable.map((p) => p.why))})`);
  await page.goto(`${BASE}/`);
  const periods = page.getByRole("toolbar", { name: "Today's periods, and the last bell" });
  await periods.waitFor({ timeout: 20000 });
  await periods.getByRole("button").nth(at).click();
  await page.getByText("Why: Keep 1 flashcard fresh").waitFor({ timeout: 10000 });
  check(true, 'the period says "Why: Keep 1 flashcard fresh"');
  await page.getByRole("link", { name: /^(Start|Go again)$/ }).click();
  await page.waitForURL((url) => url.pathname === `/study-sets/${JS}/review` && url.searchParams.get("due") === "1", { timeout: 15000 });
  check(true, "its Start opens the short class (?due=1)");

  // Only the fading points.
  await page.getByText("The 3 points that are fading. Recall, then reveal.").waitFor({ timeout: 20000 });
  check((await page.locator('li[id^="point-"]').count()) === 3, "the class asks the three fading points, not the fresh one");
  await page.screenshot({ path: `${SHOTS}fading-flashcards-class.png` });
  for (let i = 0; i < 3; i++) {
    await page.getByRole("button", { name: "Reveal Space" }).click();
    await page.getByRole("button", { name: "Knew it 1" }).click();
  }
  await page.getByRole("button", { name: /^Finish class/ }).click();
  await page.getByRole("heading", { name: "Kept fresh" }).waitFor({ timeout: 10000 });
  check(true, 'the end says "Kept fresh"');
  await page.waitForTimeout(1200); // its summary fades in
  await page.screenshot({ path: `${SHOTS}fading-flashcards-end.png` });

  // Each point it asked steps up, dated today; the fresh one stays as it was.
  const marks = (await progressOf()).flashcards[card.id].points;
  const byKey = new Map(marks.map((m) => [m.key, m]));
  check(fading.every((key) => byKey.get(key)?.level === 2 && dayOf(new Date(byKey.get(key).at)) === today), `the fading points step up to 2, today (${JSON.stringify(marks.map((m) => [m.level, dayOf(new Date(m.at))]))})`);
  check(byKey.get(fresh)?.level === 3, "the fresh point stays at 3");

  await page.goto(`${BASE}/subjects/Programming`);
  await page.getByText("Fundamentals").first().waitFor({ timeout: 20000 });
  await page.waitForTimeout(800);
  check((await page.getByText("Fading", { exact: true }).count()) === 0, "and the subject page no longer marks it Fading");
  await context.close();

  // A phone: the short class fits (fading again for it: its marks put back).
  await withE2eDatabase((db) =>
    db.collection("progress").updateOne(
      { userId: LEE, setId: new ObjectId(JS) },
      { $set: { [`flashcards.${card.id}.points`]: keys.map((key) => (key === fresh ? { key, knew: true, at: ago(1), level: 3 } : { key, knew: true, at: ago(10), level: 1 })), [`flashcards.${card.id}.seenAt`]: ago(1), classInProgress: null } },
    ),
  );
  const phone = await browser.newContext({ viewport: { width: 390, height: 844 }, timezoneId: TIME_ZONE, hasTouch: true, isMobile: true });
  const small = await phone.newPage();
  collectErrors(small, { into: errors, tag: "phone" });
  await small.goto(`${BASE}/privacy`);
  await signIn(small, "lee_learner");
  await small.goto(`${BASE}/study-sets/${JS}/review?due=1`);
  await small.getByText("The 3 points that are fading. Recall, then reveal.").waitFor({ timeout: 20000 });
  const overflow = await small.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  check(overflow <= 0, `nothing wider than the phone (${overflow}px over)`);
  await small.screenshot({ path: `${SHOTS}fading-flashcards-phone.png` });
  await phone.close();
} catch (error) {
  stopped(error);
} finally {
  await withE2eDatabase((db) => db.collection("progress").updateOne({ userId: LEE, setId: new ObjectId(JS) }, { $unset: { [`flashcards.${card.id}`]: "", ...Object.fromEntries(SEEN_WHOLE.map((id) => [`flashcards.${id}`, ""])) } }));
  await browser.close();
}
check(errors.length === 0, `nothing logged as an error${errors.length ? `: ${errors.join(" | ")}` : ""}`);
finish();
