// The home page for a visitor: no errors, the class demo moves on by itself and stops on Pause, its step buttons work,
// the footer is there, and nothing is wider than the screen at phone width. The campus picture in the band under the
// hero: lazy (on this short page the browser asks for it straight away: a note, not a check), its box the picture's shape
// before it arrives so nothing moves, the right size picked for the screen (light and dark shots of the band at three
// widths). Try, clicked before the class is known (the subjects held back): it waits, then opens that class; with no
// class to try or the subjects failing, the list of subjects; a Cmd-click still opens the link's own place in a new
// tab and leaves this page alone.
// Needs: a seed; the API and the client's dev server.
// Run from client/: node e2e/landing.mjs
import { API, BASE, SHOTS, check, collectErrors, finish, launch, stopped } from "./lib.mjs";

const api = API.replace(/[.*+?^$(){}|[\]\\]/g, "\\$&"); // the API's address, as a pattern
const SUBJECTS = new RegExp(`^${api}/subjects(\\?|/|$)`); // its subjects: the list, or one subject's
const hold = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const browser = await launch();
try {
  for (const [w, h] of [[1280, 900], [390, 844]]) {
    const page = await browser.newPage({ viewport: { width: w, height: h } });
    const errors = collectErrors(page);
    await page.goto(`${BASE}/`);
    const demo = page.getByRole("region", { name: "A class, step by step" });
    await demo.waitFor({ timeout: 20000 });
    const current = () => demo.locator('button[aria-current="true"]').innerText();
    check((await current()) === "Question", `${w}px: starts on the question`);
    await page.mouse.move(0, 0);
    await page.waitForTimeout(4300);
    check((await current()) === "Answer", `${w}px: moves on by itself`);
    await demo.getByRole("button", { name: "Pause" }).click();
    await page.mouse.move(0, 0);
    await page.waitForTimeout(4300);
    check((await current()) === "Answer", `${w}px: holds still once paused`);
    await demo.getByRole("button", { name: "Quiz" }).click();
    check((await current()) === "Quiz", `${w}px: a step button shows that step`);
    check(await page.getByRole("contentinfo").isVisible(), `${w}px: the footer is there`);
    const wide = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    check(wide <= 0, `${w}px: nothing wider than the screen (${wide}px over)`);
    check(errors.length === 0, `${w}px: no errors ${errors.join(" / ").slice(0, 200)}`);
    await page.screenshot({ path: `${SHOTS}landing-check-${w}.png` });
    await page.close();
  }
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 }, reducedMotion: "reduce" });
  await page.goto(`${BASE}/`);
  const demo = page.getByRole("region", { name: "A class, step by step" });
  await demo.waitFor({ timeout: 20000 });
  await page.waitForTimeout(4300);
  check((await demo.locator('button[aria-current="true"]').innerText()) === "Question", "less motion: never moves by itself");
  check((await demo.getByRole("button", { name: "Pause" }).count()) === 0, "less motion: no Pause button (nothing moves)");
  await page.close();

  // The head: a title and description that say what it is (the science by name), and the picture link previews show.
  {
    const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
    await page.goto(`${BASE}/`);
    await page.getByRole("region", { name: "A class, step by step" }).waitFor({ timeout: 20000 });
    const head = await page.evaluate(() => {
      const meta = (selector) => document.head.querySelector(selector)?.getAttribute("content") ?? null;
      return {
        title: document.title,
        description: meta('meta[name="description"]'),
        image: meta('meta[property="og:image"]'),
        imageWidth: meta('meta[property="og:image:width"]'),
        imageHeight: meta('meta[property="og:image:height"]'),
        imageAlt: meta('meta[property="og:image:alt"]'),
        card: meta('meta[name="twitter:card"]'),
      };
    });
    check(head.title === "RetainLearn: spaced repetition flashcards, free and open source", `the title says what it is (${head.title})`);
    check(/spaced repetition/.test(head.description ?? "") && /active recall/i.test(head.description ?? "") && (head.description ?? "").length <= 160, `the description names the science, in 160 characters or fewer (${head.description?.length})`);
    check(head.image === "https://retainlearn.com/images/og-campus.jpg" && head.imageWidth === "1200" && head.imageHeight === "630" && (head.imageAlt ?? "").length > 20, "link previews get the campus picture, its size and what it shows");
    check(head.card === "summary_large_image", "and show it large");
    // The example is one anyone knows (why the sky is blue), in the demo's three steps and the pictures under How it
    // works: nothing about code.
    const demo = page.getByRole("region", { name: "A class, step by step" });
    await demo.getByRole("button", { name: "Pause" }).click().catch(() => {});
    // The demo and How it works only: the class to try is real content (whatever the most-written subject is).
    let text = (await demo.innerText()) + "\n" + (await page.locator('section[aria-labelledby="how-heading"]').innerText());
    for (const step of ["Answer", "Quiz"]) {
      await demo.getByRole("button", { name: step }).click();
      await page.waitForTimeout(400);
      text += "\n" + (await demo.innerText());
    }
    check(text.includes("Why is the sky blue?") && text.includes("blue scatters more than red") && text.includes("Which scatters more in the air, blue light or red?"), "the example: why the sky is blue, its answer's points and its quiz");
    const technical = ["event loop", "microtask", "call stack", "JavaScript", "promise", "callback", "timer"].filter((word) => text.toLowerCase().includes(word.toLowerCase()));
    check(technical.length === 0, `nothing about code in the example (${technical.join(", ") || "none"})`);
    const picture = await page.request.get(`${BASE}/images/og-campus.jpg`);
    check(picture.ok() && picture.headers()["content-type"] === "image/jpeg", `the preview picture is there, a JPEG (${picture.status()} ${picture.headers()["content-type"]})`);
    // The science by name, and how far apart what you knew comes back.
    check((await page.locator("main").innerText()).includes("That's active recall and spaced repetition."), "the hero names active recall and spaced repetition");
    check((await page.locator('section[aria-labelledby="how-heading"]').innerText()).includes("the next day; what you knew, three days later, then a week"), "How it works says how far apart things come back");
    // The card a right answer wins is the stadium's own (PlayerCard), not a drawing of it: it follows the real one, and
    // plays as the app makes that question play: a Winger (an easy question, short to read: 1 energy), as in the match
    // screenshot above it. It loads just after the page.
    const card = page.locator('section[aria-labelledby="how-heading"] article[aria-label^="Winger card: Which scatters more in the air"]');
    await card.waitFor({ timeout: 10000 }).catch(() => {});
    check((await card.count()) === 1, "How it works shows the stadium's own player card, for the sky question");
    // No live numbers on the page: small ones say little, and they go stale in a screenshot.
    check(!(await page.locator("main").innerText()).includes("Today on RetainLearn"), "no line of today's numbers");
    // The app's own screens stay out of search results, a class (Try's) and signing in; the home page doesn't.
    const robots = () => page.evaluate(() => [...document.head.querySelectorAll('meta[name="robots"]')].map((m) => m.content).join(","));
    check((await robots()) === "", "the home page can be found");
    const tryLink = page.getByRole("link", { name: "Try a 5-minute class" }).first();
    await page.waitForFunction(() => document.querySelector('a[href$="/review"]'), null, { timeout: 10000 }).catch(() => {});
    for (const path of [await tryLink.getAttribute("href"), "/sign-in"]) {
      await page.goto(`${BASE}${path}`);
      await page.waitForFunction(() => document.head.querySelector('meta[name="robots"]'), null, { timeout: 10000 }).catch(() => {});
      check((await robots()) === "noindex", `${path}: kept out of search results (${await robots()})`);
    }
    await page.close();
  }

  // Under the hero, what it looks like: the campus and a match, each a real screenshot with its heading and what it
  // shows (a class is the hero's demo, so it has no picture); further down, six more things you get; the closing is just
  // its words and its button now.
  for (const w of [1280, 360]) {
    const page = await browser.newPage({ viewport: { width: w, height: 900 } });
    const errors = collectErrors(page);
    await page.goto(`${BASE}/`);
    await page.getByRole("region", { name: "A class, step by step" }).waitFor({ timeout: 20000 });
    check((await page.locator("figure").count()) === 2, `${w}px: two pictures in the band`);
    for (const name of ["Your campus", "A match"]) {
      const figure = page.locator("figure", { has: page.getByRole("heading", { name, exact: true }) });
      if ((await figure.count()) !== 1) {
        check(false, `${w}px: "${name}" is there, with its picture`);
        continue;
      }
      const img = figure.locator("img");
      await img.scrollIntoViewIfNeeded();
      const shot = await img.evaluate(async (el) => {
        if (!el.complete) await new Promise((resolve) => ["load", "error"].forEach((type) => el.addEventListener(type, resolve, { once: true })));
        return { loaded: el.naturalWidth > 0, alt: el.alt, loading: el.loading, decoding: el.decoding, fp: el.getAttribute("fetchpriority"), width: el.getAttribute("width"), height: el.getAttribute("height"), srcset: el.srcset, sizes: el.sizes };
      });
      check(shot.loaded && shot.alt.length > 20, `${w}px: "${name}": its picture loads and says what it shows`);
      const sized = shot.width === "1280" && shot.height === "720" && !!shot.sizes && ["640w", "960w", "1280w"].every((size) => shot.srcset.includes(size));
      check(shot.loading === "lazy" && shot.decoding === "async" && shot.fp === null && sized, `${w}px: "${name}": lazy, sized, in three widths, no fetchpriority`);
    }
    const extras = page.locator("section", { has: page.getByRole("heading", { name: "What else you get", exact: true }) });
    check((await extras.count()) === 1 && (await extras.getByRole("listitem").count()) === 6, `${w}px: "What else you get": six things`);
    const closing = page.locator("section.bg-night");
    const closed = (await closing.getByRole("heading", { name: "Start with one class." }).count()) === 1 && (await closing.locator("img").count()) === 0;
    check(closed, `${w}px: the closing: its words and its button, no picture`);
    const wide = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    check(wide <= 0, `${w}px: nothing wider than the screen (${wide}px over)`);
    check(errors.length === 0, `${w}px: no errors ${errors.join(" / ").slice(0, 200)}`);
    await page.close();
  }

  // The campus picture: the smallest that covers its box's pixels. A desktop at 1x the 640 one (two side by side, it
  // shows at about 540px) and at 2x the 1280 one; a tablet at 1.5x (beside its words, about 490px) and a phone at 2x the
  // 960 one; a phone at 3x the 1280 one.
  for (const [w, h, dpr, want] of [[1280, 900, 1, 640], [1280, 900, 2, 1280], [900, 1200, 1.5, 960], [390, 844, 2, 960], [390, 844, 3, 1280]]) {
    const page = await browser.newPage({ viewport: { width: w, height: h }, deviceScaleFactor: dpr });
    const errors = collectErrors(page);
    const asked = [];
    page.on("request", (r) => r.url().includes("campus-night") && asked.push(r.url()));
    let release;
    const held = new Promise((resolve) => (release = resolve));
    await page.route(/\/images\/campus-night-/, async (route) => {
      await held;
      await route.continue();
    });
    await page.goto(`${BASE}/`);
    await page.getByRole("region", { name: "A class, step by step" }).waitFor({ timeout: 20000 });
    await page.waitForTimeout(1500);
    const img = page.locator('img[src*="campus-night"]');
    const attrs = await img.evaluate((el) => ({ loading: el.loading, width: el.getAttribute("width"), height: el.getAttribute("height"), alt: el.alt, fp: el.getAttribute("fetchpriority"), sizes: el.sizes, srcset: el.srcset }));
    check(attrs.loading === "lazy" && attrs.width === "1280" && attrs.height === "720" && attrs.alt.length > 20 && attrs.fp === null && attrs.sizes && ["640w", "960w", "1280w"].every((size) => attrs.srcset.includes(size)), `${w}px: the picture is lazy, sized, described, no fetchpriority`);
    // Not a check: lazy means the browser asks once the picture is within its distance (1250px on 4G, 2500px slower),
    // and the home page is short, so on a desktop it's asked for straight after the page. (Resource timing can't tell:
    // the request is held above, so it has no entry yet; the 2026-12-08 run read that as "not fetched".)
    const below = await img.evaluate((el) => Math.round(el.getBoundingClientRect().top - window.innerHeight));
    console.log(`note ${w}px: the picture is ${below}px below the first screen; ${asked.length ? "already asked for (within the lazy distance)" : "not asked for yet"}`);
    const shifts = page.evaluate(
      () =>
        new Promise((resolve) => {
          let sum = 0;
          new PerformanceObserver((list) => list.getEntries().forEach((e) => (sum += e.hadRecentInput ? 0 : e.value))).observe({ type: "layout-shift" });
          setTimeout(() => resolve(sum), 4000);
        }),
    );
    await img.scrollIntoViewIfNeeded();
    await page.waitForTimeout(300);
    const before = await img.evaluate((el) => ({ w: el.getBoundingClientRect().width, h: el.getBoundingClientRect().height, done: el.complete && el.naturalWidth > 0 }));
    check(!before.done && Math.abs(before.h - (before.w * 720) / 1280) < 1.5, `${w}px: before it arrives, its box is already the picture's shape (${Math.round(before.w)}×${Math.round(before.h)})`);
    release();
    await img.evaluate((el) => (el.complete && el.naturalWidth ? true : new Promise((resolve) => el.addEventListener("load", resolve, { once: true }))));
    const after = await img.evaluate((el) => ({ w: el.getBoundingClientRect().width, h: el.getBoundingClientRect().height, src: el.currentSrc, top: el.getBoundingClientRect().top }));
    check(Math.abs(after.h - before.h) < 0.5 && Math.abs(after.w - before.w) < 0.5, `${w}px: nothing moves when it arrives`);
    check(after.src.endsWith(`campus-night-${want}.webp`), `${w}px @${dpr}x: picks the ${want} one (${after.src.split("/").pop()})`);
    check((await shifts) < 0.01, `${w}px: no layout shift while scrolling down to it`);
    const wide = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    check(wide <= 0, `${w}px: still nothing wider than the screen (${wide}px over)`);
    const band = page.locator('section[aria-labelledby="screens-heading"]');
    await band.screenshot({ path: `${SHOTS}landing-band-${w}.png` });
    await page.emulateMedia({ colorScheme: "dark" });
    await page.waitForTimeout(300);
    await band.screenshot({ path: `${SHOTS}landing-band-${w}-dark.png` });
    check(errors.length === 0, `${w}px: no errors ${errors.join(" / ").slice(0, 200)}`);
    await page.close();
  }

  // Try, clicked before the class is known: the subjects held back 2.5 s.
  const tryEarly = async (what, respond) => {
    const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
    await page.route(SUBJECTS, async (route) => {
      await hold(2500);
      await respond(route);
    });
    await page.goto(`${BASE}/`);
    const cta = page.getByRole("link", { name: "Try a 5-minute class" }).first();
    await cta.waitFor({ timeout: 20000 });
    const hrefAtClick = await cta.getAttribute("href");
    await cta.click();
    await page.waitForTimeout(400);
    const waiting = { url: new URL(page.url()).pathname, flag: await cta.getAttribute("data-waiting").catch(() => null), dim: await cta.evaluate((el) => getComputedStyle(el).opacity).catch(() => null) };
    await page.waitForURL((url) => url.pathname !== "/", { timeout: 15000 }).catch(() => {});
    const landed = new URL(page.url()).pathname;
    await page.close();
    return { hrefAtClick, waiting, landed, what };
  };
  const real = await tryEarly("real", (route) => route.continue());
  check(real.hrefAtClick === "/subjects", `early click: the link still says ${real.hrefAtClick} when clicked (the class not known yet)`);
  check(real.waiting.url === "/" && real.waiting.flag === "true" && real.waiting.dim === "0.6", `early click: it waits on the home page, marked waiting and dimmed (${real.waiting.url}, ${real.waiting.flag}, opacity ${real.waiting.dim})`);
  check(/^\/study-sets\/[0-9a-f]{24}\/review$/.test(real.landed), `early click: then opens the class (${real.landed})`);
  const none = await tryEarly("no class", async (route) => {
    const response = await route.fetch();
    const json = await response.json();
    if (Array.isArray(json.subjects)) json.subjects = json.subjects.map((s) => ({ ...s, flashcards: 0 }));
    await route.fulfill({ response, json });
  });
  check(none.landed === "/subjects", `early click, no class to try: the list of subjects (${none.landed})`);
  const failing = await tryEarly("failing", (route) => route.fulfill({ status: 500, contentType: "application/json", body: '{"message":"down"}', headers: { "Access-Control-Allow-Origin": new URL(BASE).origin, "Access-Control-Allow-Credentials": "true" } }));
  check(failing.landed === "/subjects", `early click, subjects failing: the list of subjects (${failing.landed})`);

  // A Cmd-click while it's not known: the browser's own new tab, at the link's place; this page stays put.
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const home = await context.newPage();
  await home.route(SUBJECTS, async (route) => {
    await hold(3000);
    await route.continue();
  });
  await home.goto(`${BASE}/`);
  const cta = home.getByRole("link", { name: "Try a 5-minute class" }).first();
  await cta.waitFor({ timeout: 20000 });
  // 15 s, not 5: the wait starts before the click (which first waits for the link to hold still), and a busy CI runner
  // took longer than 5 s now and then; here the tab comes in under a second.
  const popup = context.waitForEvent("page", { timeout: 15000 }).catch(() => null);
  await cta.click({ modifiers: ["ControlOrMeta"] });
  const tab = await popup;
  await home.waitForTimeout(3500);
  check(!!tab && new URL(tab.url() === "about:blank" ? (await tab.waitForURL((url) => url.href.startsWith(BASE)).then(() => tab.url())) : tab.url()).pathname === "/subjects", `Cmd-click: a new tab at /subjects (${tab ? new URL(tab.url()).pathname : "none"})`);
  check(new URL(home.url()).pathname === "/" && (await cta.getAttribute("data-waiting")) === null, `Cmd-click: this page stays home, not waiting (${new URL(home.url()).pathname})`);
  await context.close();
} catch (error) {
  stopped(error);
} finally {
  await browser.close();
}
finish();
