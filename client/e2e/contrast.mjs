// Text contrast across the app: axe's color-contrast rule (WCAG AA: 4.5:1, or 3:1 for large text) on the main screens,
// signed out and signed in, in the light and the dark theme, at a desktop width and a phone's (the tab bar). With
// reduced motion, so no colour is caught half way through a transition. Each failing element is listed once, with
// its colours and where it showed.
// Needs: a seed; the API and the client's dev server.
// Run from client/: node e2e/contrast.mjs
import { createRequire } from "node:module";
import { BASE, addFlashcard, addQuestion, apiAs, check, finish, launch, saveChanges, sessionOf, stopped } from "./lib.mjs";

const AXE = createRequire(import.meta.url).resolve("axe-core/axe.min.js");
const BIO = "000000000000000000000b02";
const DESKTOP = { width: 1280, height: 900 };
const PHONE = { width: 390, height: 844 };

// A flashcard of recall points in the biology set, for the point-by-point review (the seed's are whole flashcards), and a
// question linked to it, for the quiz (the seed's set has none).
const authorApi = await apiAs("ada_author");
const POINTS = "<p>What are the three stages of cellular respiration?</p>";
let set = await (await authorApi(`/study-sets/${BIO}`)).json();
if (!set.flashcards.some((f) => f.question === POINTS)) {
  const card = addFlashcard({ question: POINTS, answer: "<ul><li><p><strong>Glycolysis:</strong> in the cytoplasm.</p></li><li><p><strong>Krebs cycle:</strong> in the matrix.</p></li><li><p><strong>Electron transport:</strong> on the inner membrane.</p></li></ul>" });
  const question = addQuestion({ question: "<p>Where does glycolysis happen?</p>", answer: "<p>In the cytoplasm</p>", wrongAnswers: ["<p>In the nucleus</p>", "<p>On the inner membrane</p>"], flashcardId: card.id });
  const saved = await saveChanges(authorApi, BIO, [card, question]);
  if (saved.status !== 200) throw new Error(`setup: ${saved.status} ${await saved.text()}`);
  set = await (await authorApi(`/study-sets/${BIO}`)).json();
}
const pointsCard = set.flashcards.find((f) => f.question === POINTS)._id;
const wholeCard = set.flashcards.find((f) => f.question !== POINTS)._id;

const failing = new Map();
async function audit(page, where) {
  await page.waitForLoadState("networkidle").catch(() => {});
  await page.waitForTimeout(300);
  if (!(await page.evaluate(() => "axe" in window))) await page.addScriptTag({ path: AXE });
  // A flashcard's face turned away isn't painted (backface-visibility), but axe takes it for the background of the face
  // showing (the answer's wash is see-through), so it's hidden here as it is on screen.
  await page.evaluate(() => document.querySelectorAll('.kit-flip-face[aria-hidden="true"]').forEach((face) => (face.style.visibility = "hidden")));
  const { violations } = await page.evaluate(() => window.axe.run(document, { runOnly: ["color-contrast"], resultTypes: ["violations"] }));
  for (const node of violations.flatMap((v) => v.nodes)) {
    const d = node.any[0]?.data ?? {};
    const html = node.html.replace(/\s+/g, " ").slice(0, 150);
    const key = `${d.fgColor} on ${d.bgColor}: ${html}`;
    const seen = failing.get(key) ?? { ratio: d.contrastRatio, needs: d.expectedContrastRatio, size: d.fontSize, where: new Set() };
    seen.where.add(where);
    failing.set(key, seen);
  }
}

const browser = await launch();
const [lee, ada] = [await sessionOf(browser, "lee_learner"), await sessionOf(browser, "ada_author")];
const open = async ({ theme, viewport = DESKTOP, as }) => {
  const context = await browser.newContext({ viewport, colorScheme: theme, reducedMotion: "reduce", bypassCSP: true, ...(as ? { storageState: as } : {}) });
  return context.newPage();
};
const visit = async (page, path, where) => {
  await page.goto(`${BASE}${path}`);
  await audit(page, where);
};

try {
  for (const theme of ["light", "dark"]) {
    // Signed out: the home page (each of the class demo's steps), the public pages, a classroom, and a class.
    const guest = await open({ theme });
    await visit(guest, "/", `${theme} /`);
    for (const step of ["Question", "Answer", "Quiz"]) {
      await guest.getByRole("group", { name: "Steps" }).getByRole("button", { name: step }).click();
      await audit(guest, `${theme} / (demo: ${step})`);
    }
    for (const path of ["/subjects", "/subjects/Biology", "/paths", "/stadium", "/sign-in", "/sign-up", "/privacy", "/terms", `/study-sets/${BIO}`]) {
      await visit(guest, path, `${theme} ${path}`);
    }
    await guest.goto(`${BASE}/study-sets/${BIO}/review?ids=${pointsCard}`);
    await guest.getByRole("button", { name: "Reveal Space" }).waitFor({ timeout: 20000 });
    await audit(guest, `${theme} review`);
    await guest.getByRole("button", { name: "Reveal Space" }).click();
    await audit(guest, `${theme} review (a point revealed)`);
    await guest.goto(`${BASE}/study-sets/${BIO}/review?ids=${wholeCard}`);
    await guest.locator("button.kit-flip").waitFor({ timeout: 20000 });
    await guest.locator("button.kit-flip").click();
    await audit(guest, `${theme} review (a whole flashcard turned)`);
    await guest.goto(`${BASE}/study-sets/${BIO}/quiz?round=1`);
    await guest.locator("button:has(.rich)").first().waitFor({ timeout: 20000 });
    await audit(guest, `${theme} quiz`);
    await guest.locator("button:has(.rich)").first().click();
    await audit(guest, `${theme} quiz (answered)`);
    await guest.context().close();

    // Signed in: the campus (2D), a subject, a classroom, the report card, your profile, the stadium, paths; the editor.
    const learner = await open({ theme, as: lee });
    for (const path of ["/", "/subjects/Biology", `/study-sets/${BIO}`, "/report-card", "/profile", "/stadium", "/paths"]) {
      await visit(learner, path, `${theme} ${path} (signed in)`);
    }
    await learner.context().close();
    const author = await open({ theme, as: ada });
    await visit(author, `/study-sets/${BIO}/edit`, `${theme} editor`);
    await author.context().close();

    // A phone's width: the tab bar.
    const phone = await open({ theme, viewport: PHONE });
    await visit(phone, "/", `${theme} / (phone)`);
    await phone.context().close();
    const phoneIn = await open({ theme, viewport: PHONE, as: lee });
    await visit(phoneIn, "/", `${theme} / (phone, signed in)`);
    await phoneIn.context().close();
  }

  for (const [key, { ratio, needs, size, where }] of failing) console.log(`  ${ratio}:1 (needs ${needs}, ${size}) ${key}\n      on ${[...where].join(", ")}`);
  check(failing.size === 0, `every text has the contrast it needs (${failing.size} element${failing.size === 1 ? "" : "s"} short)`);
} catch (error) {
  stopped(error);
} finally {
  await browser.close();
}
finish();
