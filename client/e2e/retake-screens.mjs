// The home page's two screenshots (the band under the hero), taken again when the screens they show change: the 3D
// campus at night a few weeks in (public/images/campus-night-*) and a match on the 3D pitch about the sky
// (public/images/match-sky-*), each a WebP 640, 960 and 1280 wide, shot at 1280×720 at 2x so the smaller ones stay
// sharp. Everything in them is made up here on the local test database, through the app's own API (Ada writes the
// sets, Lee studies and plays): nothing from live data.
//
// The campus first: four more subjects, so six buildings, each studied a different amount so their windows differ,
// History left five days so it's gone cold, the sky set to night, zoomed in once, and the page's bars and panels hidden
// for the shot. Then the match, on Lee's eight player cards from "The sky": Lee plays the card "Which scatters more in
// the air, blue light or red?" as soon as it's in their hand, the bot answers it, and the frame is that answer shown
// with why it's Blue light (whether the bot knew it, and so the goal, differs from run to run; the alt text doesn't
// say).
//
// Every frame it took is in e2e/shots/ (retake-*.png). Look at both pictures before committing them: run it again on a
// fresh seed if the match's frame isn't a good one.
// Needs: a fresh seed (it adds sets: once per seed); the API and the client's dev server; WebGL.
// Run from client/: node e2e/retake-screens.mjs
import { fileURLToPath } from "node:url";
import { readFileSync, writeFileSync } from "node:fs";
import { BASE, SHOTS, ObjectId, addFlashcard, addQuestion, apiAs, collectErrors, launch, saveChanges, signIn, withE2eDatabase } from "./lib.mjs";

const IMAGES = fileURLToPath(new URL("../public/images/", import.meta.url));
const WIDTHS = [640, 960, 1280];
const TZ = "UTC";
const DAY = 24 * 60 * 60 * 1000;
const p = (text) => `<p>${text}</p>`;

// [flashcard's question, its answer (HTML), the quiz question, the right answer, two wrong ones]
const SKY = [
  ["Why is the sky blue?", "<ul><li><p><strong>Sunlight scatters:</strong> it bounces off the tiny molecules in the air.</p></li><li><p><strong>Blue scatters more than red:</strong> its waves are shorter, so it scatters about five times as much.</p></li><li><p><strong>From all over the sky:</strong> so blue light reaches your eyes from every direction.</p></li></ul>", "Which scatters more in the air, blue light or red?", "Blue light", ["Red light", "Both the same"]],
  ["What makes a rainbow?", "<p>Raindrops bend sunlight and split it into its colours.</p>", "What splits sunlight into a rainbow?", "Raindrops", ["Clouds", "Dust"]],
  ["Why are sunsets red?", "<p>Low sunlight crosses more air, so most of the blue scatters away before it reaches you.</p>", "Why is the sky red at sunset?", "Blue scatters away on the long path", ["The Sun cools down", "Clouds turn red"]],
  ["What is a cloud made of?", "<p>Tiny droplets of water, or ice crystals, too light to fall.</p>", "What is a cloud made of?", "Tiny water droplets or ice", ["Invisible water vapour", "Dust"]],
  ["Which planet is closest to the Sun?", "<p>Mercury.</p>", "Which planet is closest to the Sun?", "Mercury", ["Venus", "Mars"]],
  ["How long does sunlight take to reach us?", "<p>About 8 minutes.</p>", "How long does sunlight take to reach Earth?", "About 8 minutes", ["About 8 seconds", "About a day"]],
  ["What causes the seasons?", "<p>Earth's tilted axis: each half leans toward the Sun for part of the year.</p>", "What causes the seasons?", "Earth's tilted axis", ["Earth's distance from the Sun", "The Moon's pull"]],
  ["Which is the hottest planet?", "<p>Venus: its thick air traps the heat.</p>", "Which planet is the hottest?", "Venus", ["Mercury", "Mars"]],
  ["Why does the Moon change shape?", "<p>We see different amounts of its sunlit half as it goes round us.</p>", "Why does the Moon seem to change shape?", "We see different parts of its lit half", ["Earth's shadow covers it", "It spins"]],
  ["What is thunder?", "<p>The sound of air expanding fast as lightning heats it.</p>", "What is thunder?", "Air expanding from lightning's heat", ["Clouds bumping together", "Rain hitting the ground"]],
  ["Why do we see lightning before we hear thunder?", "<p>Light travels far faster than sound.</p>", "Why does lightning come before thunder?", "Light travels faster than sound", ["Lightning happens first", "Thunder is quieter"]],
  ["Which gas is most of the air?", "<p>Nitrogen, about 78%.</p>", "Which gas makes up most of the air?", "Nitrogen", ["Oxygen", "Carbon dioxide"]],
  ["What is the Sun?", "<p>A star: a huge ball of hot gas.</p>", "What is the Sun?", "A star", ["A planet", "A moon"]],
  ["What makes the wind blow?", "<p>Air moving from high pressure to low pressure.</p>", "What makes the wind blow?", "Air moving from high to low pressure", ["Trees waving", "Clouds pushing"]],
  ["Why is the sea salty?", "<p>Rivers carry salts washed out of rocks into the sea.</p>", "Why is the sea salty?", "Rivers carry salts from rocks", ["Fish make it", "Rain is salty"]],
  ["What do plants take from the air to make food?", "<p>Carbon dioxide.</p>", "What do plants take from the air to make food?", "Carbon dioxide", ["Oxygen", "Nitrogen"]],
  ["Why does ice float?", "<p>Water expands as it freezes, so ice is less dense than water.</p>", "Why does ice float on water?", "It's less dense than water", ["It's full of air", "It's colder"]],
  ["What are stars made of?", "<p>Mostly hydrogen and helium.</p>", "What are stars mostly made of?", "Hydrogen and helium", ["Rock", "Iron"]],
  ["How long does the Moon take to go round Earth?", "<p>About a month.</p>", "How long does the Moon take to go round Earth?", "About a month", ["About a week", "About a year"]],
  ["What is fog?", "<p>A cloud at ground level.</p>", "What is fog?", "A cloud at ground level", ["Smoke", "Steam from the ground"]],
  ["Why do we have day and night?", "<p>Earth spins once a day.</p>", "Why do we have day and night?", "Earth spins", ["The Sun goes round Earth", "The Moon blocks the Sun"]],
  ["Which is the largest planet?", "<p>Jupiter.</p>", "Which planet is the largest?", "Jupiter", ["Saturn", "Earth"]],
  ["What is snow?", "<p>Ice crystals that grow in clouds.</p>", "What is snow made of?", "Ice crystals", ["Frozen raindrops", "Frozen clouds"]],
  ["Why do stars twinkle?", "<p>Moving air bends their light this way and that.</p>", "Why do stars twinkle?", "Moving air bends their light", ["They flicker on and off", "They spin"]],
];
// The campus's four other written subjects (the seed has Programming and Biology): [question, answer, two wrong ones].
const SUBJECTS = [
  ["Physics", "Mechanics", "Newton's laws", [
    ["What does Newton's first law say?", "An object keeps its velocity unless a net force acts on it.", ["It speeds up over time", "It always comes to rest"]],
    ["What is Newton's second law?", "Net force equals mass times acceleration (F = ma).", ["Force equals mass times velocity", "Force equals mass divided by acceleration"]],
    ["What is Newton's third law?", "Every force has an equal and opposite force on the other body.", ["Forces always cancel on one body", "Heavier objects push harder"]],
    ["What is inertia?", "An object's resistance to a change in its motion.", ["The force of gravity on it", "Its speed at rest"]],
    ["What is the unit of force?", "The newton: one kilogram metre per second squared.", ["The joule", "The watt"]],
    ["What is friction?", "A force that opposes sliding between surfaces in contact.", ["A force that pulls objects together", "Energy stored in a spring"]],
  ]],
  ["Chemistry", "Atoms", "The periodic table", [
    ["What orders the periodic table?", "Atomic number: the number of protons.", ["Atomic mass alone", "The number of neutrons"]],
    ["What do elements in a group share?", "The same number of outer electrons, so similar reactions.", ["The same atomic mass", "The same number of shells"]],
    ["What are the noble gases?", "Group 18: full outer shells, so they barely react.", ["Group 1 metals", "Elements that form acids"]],
    ["Where are the metals?", "On the left and in the middle of the table.", ["Only in the top row", "On the far right"]],
    ["What is a period?", "A row: its elements have the same number of electron shells.", ["A column of similar elements", "A block of radioactive elements"]],
    ["What makes the alkali metals react so readily?", "One outer electron, easily lost.", ["A full outer shell", "Seven outer electrons"]],
  ]],
  ["History", "Modern history", "The Industrial Revolution", [
    ["Where did the Industrial Revolution begin?", "Britain, in the late 1700s.", ["France, in the 1600s", "The United States, in the 1900s"]],
    ["Which invention powered the early factories?", "The steam engine.", ["The electric motor", "The petrol engine"]],
    ["What was the first big factory industry?", "Cotton textiles.", ["Car making", "Oil refining"]],
    ["How did cities change?", "They grew fast as people moved in for factory work.", ["They emptied as people moved to farms", "They stayed the same size"]],
    ["What carried goods across the country by the 1830s?", "Railways.", ["Airships", "Motorways"]],
  ]],
  ["Mathematics", "Algebra", "Linear equations", [
    ["What makes an equation linear?", "Its variables appear only to the first power.", ["It has a squared term", "It has no constant"]],
    ["How do you solve 2x + 3 = 11?", "Subtract 3, then divide by 2: x = 4.", ["x = 7", "x = 5.5"]],
    ["What is the slope in y = mx + c?", "m: how much y changes for each step in x.", ["c: where it crosses the y-axis", "x: the input"]],
    ["What is c in y = mx + c?", "Where the line crosses the y-axis.", ["The slope", "Where it crosses the x-axis"]],
    ["What does doing the same to both sides keep?", "The equation balanced: both sides stay equal.", ["Only the left side", "The slope"]],
    ["What is the solution of two linear equations?", "The point where their lines cross.", ["The steeper line", "Their slopes added"]],
  ]],
];
// How much of each subject Lee has studied, so their windows differ.
const SHARE = { Programming: 0.9, Physics: 0.75, History: 0.7, Mathematics: 0.6, Biology: 0.5, Chemistry: 0.35 };

const ok = async (res, what) => {
  if (!res.ok) throw new Error(`${what}: ${res.status} ${(await res.text()).slice(0, 200)}`);
  return res.json().catch(() => ({}));
};
const ada = await apiAs("ada_author");
const lee = await apiAs("lee_learner");

// A set by Ada: its flashcards, each with its quiz question.
async function makeSet(category, topic, subtopic, items) {
  const { _id } = await ok(await ada("/study-sets", { method: "POST", body: JSON.stringify({ category, topic, subtopic }) }), `make ${topic}`);
  const changes = items.flatMap(([question, answer, quiz, right, wrong]) => {
    const card = addFlashcard({ question: p(question), answer });
    return [card, addQuestion({ question: p(quiz), answer: p(right), wrongAnswers: wrong.map(p), flashcardId: card.id })];
  });
  await ok(await saveChanges(ada, _id, changes), `fill ${topic}`);
  return _id;
}
// Lee's classes on a set: the first share of its flashcards known, and of its questions right (player cards).
let sitting = 0;
async function study(setId, share) {
  const set = await ok(await lee(`/study-sets/${setId}`), "read a set");
  const take = (list) => list.slice(0, Math.max(1, Math.round(list.length * share)));
  const classes = [
    ["review", take(set.flashcards).map((f) => ({ kind: "flashcard", itemId: f._id, knew: true, ms: 4000 }))],
    ["quiz", take(set.questions).map((q) => ({ kind: "question", itemId: q._id, correct: true, ms: 5000 }))],
  ];
  for (const [mode, answers] of classes) {
    for (let i = 0; i < answers.length; i += 25) {
      const body = { timeZone: TZ, classKey: `retake:${mode}:${setId}:${sitting++}`, mode, seq: 1, answers: answers.slice(i, i + 25), finished: true };
      await ok(await lee(`/study-sets/${setId}/answers`, { method: "POST", body: JSON.stringify(body) }), `${mode} ${set.topic}`);
    }
  }
}
// A canvas in the browser makes the WebPs (no image tools needed): each width from the 2x PNG.
async function toWebp(browser, png, name) {
  const page = await browser.newPage();
  await page.setContent("<html><body></body></html>");
  const src = `data:image/png;base64,${readFileSync(png).toString("base64")}`;
  for (const width of WIDTHS) {
    const data = await page.evaluate(
      async ([src, width]) => {
        const img = new Image();
        img.src = src;
        await img.decode();
        const canvas = Object.assign(document.createElement("canvas"), { width, height: Math.round((width * img.naturalHeight) / img.naturalWidth) });
        const ctx = canvas.getContext("2d");
        ctx.imageSmoothingQuality = "high";
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        return canvas.toDataURL("image/webp", 0.8);
      },
      [src, width],
    );
    if (!data.startsWith("data:image/webp")) throw new Error("this browser made no WebP");
    writeFileSync(`${IMAGES}${name}-${width}.webp`, Buffer.from(data.split(",")[1], "base64"));
  }
  await page.close();
  console.log(`wrote ${name}-{${WIDTHS.join(",")}}.webp`);
}

if (await withE2eDatabase((db) => db.collection("study_sets").findOne({ topic: { $in: ["Mechanics", "The sky"] } }))) throw new Error("Once per seed: seed again first (README.md, Running them).");
const browser = await launch({ webgl: true });
const errors = [];
try {
  // 1. The campus: Ada's four subjects and the seed's two, all on Lee's campus, studied different amounts, History
  // left five days.
  const sets = {};
  for (const [category, topic, subtopic, cards] of SUBJECTS) {
    sets[category] = await makeSet(category, topic, subtopic, cards.map(([q, a, wrong]) => [q, p(a), q, a, wrong]));
    // The API must be running on the test database: the sets go in through it, the rest straight to retainlearn_e2e.
    if (!(await withE2eDatabase((db) => db.collection("study_sets").findOne({ _id: new ObjectId(sets[category]) })))) throw new Error("The API isn't on retainlearn_e2e (README.md, Running them): stopped after one set.");
  }
  await withE2eDatabase(async (db) => {
    for (const set of await db.collection("study_sets").find({ category: { $in: ["Programming", "Biology"] } }, { projection: { category: 1 } }).toArray()) sets[set.category] ??= String(set._id);
  });
  for (const name of Object.keys(sets)) await ok(await lee(`/campus/subjects?tz=${TZ}`, { method: "POST", body: JSON.stringify({ name }) }), `add ${name}`);
  for (const [category, id] of Object.entries(sets)) await study(id, SHARE[category]);
  await withE2eDatabase(async (db) => {
    const { _id } = await db.collection("users").findOne({ username: "lee_learner" }, { projection: { _id: 1 } });
    const away = new Date(Date.now() - 5 * DAY);
    await db.collection("players").updateOne({ _id, "subjects.category": "History" }, { $set: { "subjects.$.lastAt": away } });
    await db.collection("progress").updateMany({ userId: _id, setId: new ObjectId(sets.History) }, { $set: { lastAt: away } });
  });
  // Night, in 3D; the coach's tour given and today a quiet day, so nobody walks over mid-shot.
  await ok(await lee(`/campus/settings?tz=${TZ}`, { method: "PATCH", body: JSON.stringify({ sky: "night", view3d: true }) }), "night");
  const { day, subjects } = await ok(await lee(`/campus?tz=${TZ}`), "the campus");
  await ok(await lee(`/campus/coach?tz=${TZ}`, { method: "PATCH", body: JSON.stringify({ toured: true, quiet: day }) }), "a quiet day");
  console.log("campus:", subjects.map((s) => `${s.category} ${Math.round((s.mastery ?? 0) * 100)}%`).join(", "));
  {
    const context = await browser.newContext({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 2 });
    const page = await context.newPage();
    collectErrors(page, { into: errors, tag: "campus" });
    await page.goto(`${BASE}/privacy`);
    await signIn(page, "lee_learner");
    await page.goto(`${BASE}/`);
    await page.locator("canvas").waitFor({ timeout: 30000 });
    await page.waitForTimeout(8000); // models and textures in, the windows lit
    await page.getByRole("button", { name: "Zoom in" }).click(); // the buildings fill the picture
    await page.waitForTimeout(1500);
    await page.addStyleTag({ content: `header, nav, footer, dialog, [role="dialog"], .kit-toast, [aria-label="Map"], [aria-labelledby="timetable-title"], .panel { visibility: hidden !important; }` });
    await page.waitForTimeout(1500);
    const png = `${SHOTS}retake-campus.png`;
    await page.screenshot({ path: png });
    await context.close();
    await toWebp(browser, png, "campus-night");
  }

  // 2. The match, after the campus (studying "The sky" puts Science on the campus for good), in that set's stadium.
  const skyId = await makeSet("Science", "The sky", "Light, weather and space", SKY);
  // Eight of its questions as Lee's player cards: a match needs 20 questions in its topic and deals 8 cards, so with
  // exactly 8 the sky card is always in the deck, and comes to Lee's hand within their first few turns.
  await study(skyId, 8 / 24);
  const context = await browser.newContext({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 2 });
  const page = await context.newPage();
  collectErrors(page, { into: errors, tag: "match" });
  await page.goto(`${BASE}/privacy`);
  await signIn(page, "lee_learner");
  await page.goto(`${BASE}/stadium?${new URLSearchParams({ subject: "Science", topic: "The sky", set: skyId })}`);
  await page.getByRole("link", { name: /^Up next: Play/ }).click();
  await page.getByRole("button", { name: "Kick off" }).waitFor({ timeout: 30000 });
  await page.waitForTimeout(6000); // the pitch and its players in
  await page.getByRole("button", { name: "Kick off" }).click();
  let frame = null;
  let n = 0;
  const started = Date.now();
  while (!frame && Date.now() - started < 240_000) {
    const next = page.getByRole("button", { name: "Continue", exact: true });
    if (await next.isVisible().catch(() => false)) {
      await page.waitForTimeout(1800); // the goal or the save played out
      const png = `${SHOTS}retake-match-${n++}.png`;
      await page.screenshot({ path: png });
      // The sky question's answer is up when its "why" is: only its flashcard says this.
      if (await page.getByText("it bounces off the tiny molecules in the air").isVisible().catch(() => false)) frame = png;
      await next.click().catch(() => {});
      continue;
    }
    // The bot's cards, sent at Lee: any answer will do.
    const answers = page.getByRole("group", { name: "Answers" }).getByRole("button");
    if ((await answers.count()) && (await answers.first().isEnabled().catch(() => false))) {
      await page.waitForTimeout(1200);
      await answers.first().click().catch(() => {});
      await page.waitForTimeout(1300);
      continue;
    }
    const play = page.getByRole("button", { name: /^Play for \d energy/ });
    if ((await play.count()) && (await play.isEnabled().catch(() => false))) {
      await play.click().catch(() => {});
      await page.waitForTimeout(2600);
      continue;
    }
    const pass = page.getByRole("button", { name: "Pass (+1 energy)" });
    if (await pass.isVisible().catch(() => false)) {
      // The sky card when it's in the hand and can be played, else the first that can.
      const hand = page.getByRole("list", { name: "Your hand" }).getByRole("button", { name: /card:/ });
      const playable = [];
      for (let i = 0; i < (await hand.count()); i++) {
        const card = hand.nth(i);
        if ((await card.isEnabled({ timeout: 1000 }).catch(() => false)) && !(await card.evaluate((el) => el.className.includes("opacity-55")).catch(() => true))) playable.push(card);
      }
      let pick = null;
      for (const card of playable) if (!pick && /Which scatters more/.test((await card.getAttribute("aria-label")) ?? "")) pick = card;
      pick ??= playable[0];
      if (pick) await pick.click({ timeout: 2000 }).catch(() => {});
      else await pass.click().catch(() => {});
      await page.waitForTimeout(500);
      continue;
    }
    await page.waitForTimeout(300);
  }
  await context.close();
  if (!frame) throw new Error("The match never came to the sky question answered: run it again on a fresh seed.");
  console.log("the match's frame:", frame.split("/").pop());
  await toWebp(browser, frame, "match-sky");

} finally {
  await browser.close();
}
console.log(errors.length ? `errors: ${errors.join(" | ").slice(0, 400)}` : "no errors");
process.exit(errors.length ? 1 : 0);
