// Puts subjects on Lee's campus (their pages' "Add to my campus"), for the 3D campus checks.
// Needs: a fresh seed; the API and the client's dev server.
// Run from client/: node e2e/setup-campus.mjs Programming Biology
import { BASE, launch, signIn } from "./lib.mjs";

const names = process.argv.slice(2);
if (!names.length) {
  console.error("Which subjects? node e2e/setup-campus.mjs Programming Biology");
  process.exit(1);
}
const browser = await launch();
const context = await browser.newContext({ viewport: { width: 1280, height: 820 }, reducedMotion: "reduce" });
const page = await context.newPage();
await page.goto(`${BASE}/privacy`);
await signIn(page, "lee_learner");
for (const name of names) {
  await page.goto(`${BASE}/subjects/${encodeURIComponent(name)}`);
  const add = page.getByRole("button", { name: "Add to my campus" }).first();
  try {
    await add.waitFor({ timeout: 8000 });
    await add.click();
    await page.waitForTimeout(800);
    console.log("added", name);
  } catch {
    console.log("no add button (already on the campus?)", name);
  }
}
await browser.close();
