// The legal pages, as a visitor: the Terms' warranty and liability clauses boxed in capitals (legal-callout), and a
// section picked in the contents glides into view (at once with reduced motion), its heading taking the focus and its
// link marked as where you are (the last section too, whose heading can't reach the top); scrolled by hand, the link
// that looks marked is the one that says so (aria-current).
// Needs: the client's dev server.
// Run from client/: node e2e/legal.mjs
import { BASE, SHOTS, check, collectErrors, finish, launch, stopped } from "./lib.mjs";

const browser = await launch({ webgl: false });
try {
  for (const reducedMotion of ["no-preference", "reduce"]) {
    const context = await browser.newContext({ viewport: { width: 1280, height: 860 }, reducedMotion });
    const page = await context.newPage();
    const errors = collectErrors(page, { ignore: /401|Unauthorized/ });
    await page.goto(`${BASE}/terms`);
    const contents = page.getByRole("navigation", { name: "On this page" });
    await contents.waitFor({ timeout: 20000 });
    if (reducedMotion === "no-preference") {
      const callouts = await page.locator(".legal-callout").evaluateAll((all) => all.map((el) => ({ upper: getComputedStyle(el).textTransform === "uppercase", boxed: getComputedStyle(el).backgroundColor !== "rgba(0, 0, 0, 0)" })));
      check(callouts.length >= 2 && callouts.every((c) => c.upper && c.boxed), `the Terms' clauses that must stand out: boxed, in capitals (${JSON.stringify(callouts)})`);
      await page.locator(".legal-callout").first().scrollIntoViewIfNeeded();
      await page.screenshot({ path: `${SHOTS}legal-callout.png` });
      await page.evaluate(() => window.scrollTo(0, 0));
    }
    const link = contents.getByRole("link").last();
    const title = (await link.innerText()).trim();
    await link.click();
    const soon = await page.evaluate(() => window.scrollY);
    await page.waitForTimeout(1500);
    const later = await page.evaluate(() => window.scrollY);
    const smooth = reducedMotion === "no-preference";
    check(smooth ? later > 0 && soon < later : later > 0 && soon === later, `${smooth ? "a section picked glides into view" : "with reduced motion, it's there at once"} (${soon} → ${later})`);
    const focused = await page.evaluate(() => ({ tag: document.activeElement?.tagName, text: document.activeElement?.textContent?.trim() }));
    check(focused.tag === "H2" && focused.text === title, `its heading takes the focus (${JSON.stringify(focused)})`);
    check((await link.getAttribute("aria-current")) === "location", "its link says it's where you are");
    // The links that look marked (the marked one's weight), and the one that says so.
    const marks = () =>
      contents.getByRole("link").evaluateAll((all) => ({
        looks: all.filter((a) => getComputedStyle(a).fontWeight === "500").map((a) => a.textContent.trim()),
        says: all.filter((a) => a.getAttribute("aria-current") === "location").map((a) => a.textContent.trim()),
      }));
    const clicked = await marks();
    check(clicked.looks.length === 1 && clicked.looks[0] === title, `and it alone looks marked (${clicked.looks.join(", ")})`);
    // Scrolled back up by hand: once the scroll ends, the link that looks marked is the one that says so.
    await page.mouse.move(800, 400);
    await page.mouse.wheel(0, -1100);
    await page.waitForTimeout(1500);
    const scrolled = await marks();
    check(scrolled.looks.length === 1 && scrolled.says.length === 1 && scrolled.looks[0] === scrolled.says[0] && scrolled.says[0] !== title, `scrolled up: one section marked, as it looks and as it says (${JSON.stringify(scrolled)})`);
    check(errors.length === 0, `no errors ${errors.join(" | ").slice(0, 300)}`);
    await context.close();
  }
} catch (error) {
  stopped(error);
} finally {
  await browser.close();
}
finish();
