// Your account, as Lee: signing in through the form says so (a toast); the profile's Display has the campus (3D or
// the 2D map), the theme and the 3D campus's sky, each saved to the account as it's picked (and put back after), and on
// a device that can't show the campus in 3D (no WebGL) only the theme; signing out goes to the home page.
// Needs: a seed; the API and the client's dev server. WebGL.
// Run from client/: node e2e/account.mjs
import { BASE, PASSWORD, SHOTS, apiAs, check, collectErrors, finish, launch, sessionOf, stopped } from "./lib.mjs";

const lee = await apiAs("lee_learner");
const settings = async () => (await (await lee("/campus?tz=UTC")).json()).player.settings;
const until = async (test, ms = 6000) => {
  for (const end = Date.now() + ms; Date.now() < end; await new Promise((r) => setTimeout(r, 250))) if (await test()) return true;
  return false;
};

const browser = await launch({ webgl: true });
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 860 } });
  const errors = collectErrors(page);

  // Signing in through the form.
  await page.goto(`${BASE}/sign-in`);
  await page.getByLabel(/Email or username/i).fill("lee_learner");
  await page.getByLabel("Password", { exact: true }).fill(PASSWORD);
  await page.getByRole("button", { name: /^Sign in$/ }).click();
  await page.getByText("Signed in. Your progress is saved.").waitFor({ timeout: 15000 });
  check(true, "signed in through the form: a toast says so");

  // The profile's Display: three rows, each saved as it's picked.
  await page.goto(`${BASE}/profile`);
  const display = page.getByRole("region", { name: "Display" });
  const group = (name) => display.getByRole("group", { name });
  await group("Sky").waitFor({ timeout: 20000 });
  check((await group("Campus view").count()) === 1 && (await group("Theme").count()) === 1, "the profile's Display: the campus, the theme and the sky");
  await page.screenshot({ path: `${SHOTS}account-display.png` });
  const before = await settings();
  const pick = async (name, label) => group(name).getByText(label, { exact: true }).click();

  await pick("Theme", "Dark");
  check(await until(async () => (await settings()).theme === "dark"), "Theme: Dark, saved to the account");
  check(await page.evaluate(() => document.documentElement.matches(".dark, [data-theme='dark']") || getComputedStyle(document.documentElement).colorScheme.includes("dark")), "and the page is dark");
  await page.screenshot({ path: `${SHOTS}account-display-dark.png` });
  await pick("Theme", before.theme === "light" ? "Light" : before.theme === "dark" ? "Dark" : "System");

  await pick("Sky", "Night");
  check(await until(async () => (await settings()).sky === "night"), "Sky: Night, saved to the account");
  await pick("Sky", "My time");
  check(await until(async () => (await settings()).sky === "auto"), "Sky: back to My time");

  await pick("Campus view", "2D map");
  check(await until(async () => (await settings()).view3d === false), "Campus: the 2D map, saved to the account");
  await pick("Campus view", "3D");
  check(await until(async () => (await settings()).view3d === true), "Campus: 3D again");

  // A device that can't show the campus in 3D: the theme alone (the campus and its sky are the 3D campus's).
  {
    const flat = await launch({ webgl: false });
    try {
      const other = await (await flat.newContext({ viewport: { width: 1280, height: 860 }, storageState: await sessionOf(flat, "lee_learner") })).newPage();
      await other.goto(`${BASE}/profile`);
      const rows = other.getByRole("region", { name: "Display" });
      await rows.getByRole("group", { name: "Theme" }).waitFor({ timeout: 20000 });
      check((await rows.getByRole("group").count()) === 1, "no WebGL: Display has the theme alone");
    } finally {
      await flat.close();
    }
  }

  // Signing out: the home page.
  await page.getByRole("button", { name: "Lee Learner, your account" }).click();
  // A menu item, or with native focusgroup (newer Chrome) a plain button.
  await page.getByRole("menuitem", { name: "Sign out" }).or(page.getByRole("button", { name: "Sign out" })).first().click();
  await page.waitForURL(`${BASE}/`, { timeout: 15000 });
  await page.getByRole("link", { name: /^Sign in/ }).first().waitFor({ timeout: 15000 });
  check(true, "signed out from the profile: the home page, signed out");
  check(errors.filter((e) => !/401|Unauthorized/.test(e)).length === 0, `no errors ${errors.join(" | ").slice(0, 300)}`);
} catch (error) {
  stopped(error);
} finally {
  await browser.close();
}
finish();
