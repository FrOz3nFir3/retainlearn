// The stadium elsewhere, as Lee in 2D: Stadium in the top bar and the phone's tab bar, the campus's Stadium tile, "Play
// in the stadium" in the JavaScript set's classroom, a quiz's new card (the player card itself), the report card's
// Trophies, and your profile's Trophies; and a visitor's top bar. Screenshots in shots/; prints what it finds; exit
// code 1 when a page logged errors.
// Needs: a fresh seed, then setup-stadium.mjs; the API and the client's dev server.
// Run from client/: node e2e/stadium-elsewhere.mjs
import { API, BASE, SHOTS, collectErrors, launch, reportErrors, signIn } from "./lib.mjs";

const shot = (name) => `${SHOTS}${name}.png`;
const browser = await launch({ webgl: false });
const errors = [];
const text = async (locator) => (await locator.innerText().catch(() => "")).replace(/\s+/g, " ").trim();
const watch = (page, tag) => collectErrors(page, { into: errors, tag });

// A visitor's top bar.
{
  const context = await browser.newContext({ viewport: { width: 1280, height: 860 } });
  const page = await context.newPage();
  watch(page, "visitor");
  await page.goto(`${BASE}/subjects`);
  await page.getByRole("navigation", { name: "Main" }).first().waitFor();
  console.log("visitor's places:", await page.getByRole("navigation", { name: "Main" }).first().getByRole("link").allInnerTexts());
  await context.close();
}

const context = await browser.newContext({ viewport: { width: 1280, height: 860 } });
const page = await context.newPage();
watch(page, "lee");
await page.goto(`${BASE}/privacy`);
await signIn(page, "lee_learner");

// The campus in 2D: the places and the Stadium tile.
await page.goto(`${BASE}/`);
await page.getByRole("heading", { name: "Your campus" }).waitFor({ timeout: 15000 });
await page.getByRole("link", { name: "Stadium", exact: true }).first().waitFor();
await page.waitForTimeout(600);
console.log("places:", await page.getByRole("navigation", { name: "Main" }).first().getByRole("link").allInnerTexts());
console.log("tile:", await text(page.locator("article").filter({ has: page.getByRole("link", { name: "Stadium", exact: true }) }).first()));
await page.getByRole("link", { name: "Stadium", exact: true }).last().scrollIntoViewIfNeeded();
await page.screenshot({ path: shot("elsewhere-campus") });

// The JavaScript set's classroom (the stadium checks' set), and where the topic stands for a match.
const hub = await page.evaluate(async (API) => (await fetch(`${API}/stadium?tz=${encodeURIComponent(Intl.DateTimeFormat().resolvedOptions().timeZone)}`, { credentials: "include" })).json(), API);
const js = hub.arenas.find((a) => a.key === "programming/javascript");
const deep = js?.sets.find((s) => s.title === "Deep dive");
console.log("JavaScript:", { questions: js?.questions, cards: js?.cards, trophies: js?.trophies, deepDive: deep?.questions });
await page.goto(`${BASE}/study-sets/${deep._id}`);
await page.getByRole("heading", { name: "Study" }).waitFor({ timeout: 15000 });
await page.waitForTimeout(500);
const stadiumRow = page.getByText("Play in the stadium");
console.log("classroom:", (await stadiumRow.count()) ? await text(stadiumRow.first().locator("xpath=ancestor::*[self::a or self::div][1]")) : "no stadium step");
await page.screenshot({ path: shot("elsewhere-classroom"), fullPage: true });

// A quiz of the set's last round (questions Lee holds the fewest of): answered "Yes" until one is right, so the card it
// won (or kept) shows.
await page.goto(`${BASE}/study-sets/${deep._id}/quiz?round=6`);
const reward = page.getByRole("status").filter({ hasText: /New card!|Correct|Level \d/ });
for (let i = 0; i < 8 && !(await reward.count()); i++) {
  const yes = page.getByRole("button").filter({ hasText: /(Yes|\d+, then done)\s*$/ }).first(); // the right one, in this set
  if (!(await yes.waitFor({ timeout: 10000 }).then(() => true).catch(() => false))) break;
  await yes.click();
  await page.waitForTimeout(900);
  if (await reward.count()) break;
  const next = page.getByRole("button", { name: /^(Next|Finish|See)/ }).first();
  if (await next.count()) await next.click();
  await page.waitForTimeout(400);
}
console.log("quiz reward:", (await reward.count()) ? await text(reward.first().locator("xpath=..")) : "none seen");
await page.screenshot({ path: shot("elsewhere-quiz-reward") });

// The report card's Trophies, and your profile's.
await page.goto(`${BASE}/report-card`);
await page.getByText("Trophies", { exact: true }).waitFor({ timeout: 15000 });
await page.waitForTimeout(400);
console.log("report card trophies:", await text(page.getByText("Trophies", { exact: true }).locator("xpath=ancestor::div[1]")));
await page.screenshot({ path: shot("elsewhere-report-card") });
await page.goto(`${BASE}/profile`);
await page.getByRole("heading", { name: "Trophies" }).waitFor({ timeout: 15000 });
await page.waitForTimeout(800);
console.log("profile trophies:", await text(page.getByRole("heading", { name: "Trophies" }).locator("xpath=..")));
await page.getByRole("heading", { name: "Trophies" }).scrollIntoViewIfNeeded();
await page.screenshot({ path: shot("elsewhere-profile") });

// The phone's tab bar.
await page.setViewportSize({ width: 390, height: 844 });
await page.goto(`${BASE}/`);
await page.getByRole("heading", { name: "Your campus" }).waitFor({ timeout: 15000 });
await page.waitForTimeout(600);
console.log("tab bar:", await page.getByRole("navigation", { name: "Main" }).last().getByRole("link").allInnerTexts());
await page.screenshot({ path: shot("elsewhere-tab-bar-phone") });
await context.close();
reportErrors(errors);
await browser.close();
