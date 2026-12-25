// Runs the browser checks that need no GPU, one after another, the way CI does (.github/workflows/test.yml, "browser"):
// a fresh seed before each check that needs one, the API started again on it (it runs its migrations as it starts),
// the setups a check needs, then the check. It starts the API and the client's dev server itself and stops them at
// the end. Ends with exit code 1 when a check fails.
//
// Run from client/, with MongoDB on localhost and nothing on ports 3000 and 5173: node e2e/ci.mjs [name...]
// With names (e.g. `classroom editor`), only those checks run, each with the seed and setups it needs.
//
// The 3D checks aren't here: they need WebGL on a GPU, which CI's machines don't have (README.md says which they are).
// Neither are the looks, which save screenshots for a person to read.
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";

const CLIENT = fileURLToPath(new URL("..", import.meta.url));
const SERVER = fileURLToPath(new URL("../../server", import.meta.url));

// The local e2e database (lib.mjs refuses any other), the cache off so the setups' writes straight to the database
// show at once, and the API's limits not applied to this machine's own address: the checks sign in many times.
const API_ENV = {
  ...process.env,
  MONGO_URI: "mongodb://localhost:27017/retainlearn_e2e",
  REDIS_CACHE_ENABLED: "false",
  WHITELIST_IP: "127.0.0.1,::1,::ffff:127.0.0.1",
  ACCESS_TOKEN_SECRET: process.env.ACCESS_TOKEN_SECRET || "e2e-only",
  REFRESH_TOKEN_SECRET: process.env.REFRESH_TOKEN_SECRET || "e2e-only",
  COOKIE_SECRET: process.env.COOKIE_SECRET || "e2e-only",
};
// Chrome without WebGL for these checks (lib.mjs's launch): the app as a browser without it gets it, at full speed with
// no GPU, and the same here as on CI.
process.env.E2E_NO_3D = "1";

// Each check with what it needs first: `fresh` a new seed, `setups` the setup scripts (with their arguments).
const CHECKS = [
  { check: "sanitizer" },
  { check: "codeblocks" },
  { check: "legal" },
  { check: "landing", fresh: true },
  { check: "theme-loop-check" },
  { check: "guest-keep" },
  { check: "class-keys" },
  { check: "next-class-and-why", fresh: true },
  { check: "classroom-about" },
  { check: "classroom", fresh: true },
  { check: "class-ends", fresh: true },
  { check: "class-progress", fresh: true },
  { check: "class-formats", fresh: true },
  { check: "study-days", fresh: true },
  { check: "fading-flashcards", fresh: true },
  { check: "up-next", fresh: true },
  { check: "editor", fresh: true },
  { check: "suggestions-and-profiles", fresh: true },
  { check: "coach", fresh: true },
  { check: "campus-2d", fresh: true },
  { check: "stadium-hub", fresh: true },
  { check: "bell-2d", fresh: true, setups: [["setup-campus", "Programming", "Biology"]] },
  { check: "warm-again", fresh: true, setups: [["setup-warm-again"]] },
  { check: "contrast", fresh: true },
];

const run = (command, args, options) =>
  new Promise((done) => {
    const child = spawn(command, args, { stdio: "inherit", ...options });
    child.on("exit", (code) => done(code ?? 1));
  });

let api = null;
async function stopApi() {
  if (!api) return;
  const exited = new Promise((done) => api.once("exit", done));
  api.kill("SIGTERM");
  await exited;
  api = null;
}
async function freshApi() {
  await stopApi();
  if ((await run("npm", ["run", "db:seed", "--", "--reset"], { cwd: SERVER, env: API_ENV })) !== 0) throw new Error("The seed failed.");
  api = spawn("node", ["src/server.js"], { cwd: SERVER, env: API_ENV, stdio: ["ignore", "ignore", "inherit"] });
  if ((await run("node", ["e2e/wait-api.mjs"], { cwd: CLIENT })) !== 0) throw new Error("The API didn't start.");
}

async function waitFor(url) {
  for (let i = 0; i < 120; i++) {
    try {
      if ((await fetch(url)).ok) return;
    } catch {
      // not up yet
    }
    await new Promise((done) => setTimeout(done, 500));
  }
  throw new Error(`${url} didn't answer in 60 s.`);
}

const only = process.argv.slice(2);
const plan = only.length ? CHECKS.filter((step) => only.includes(step.check)) : CHECKS;
const results = [];
const vite = spawn("npx", ["vite", "--port", "5173", "--strictPort"], { cwd: CLIENT, stdio: "ignore" });
try {
  await waitFor("http://localhost:5173/");
  for (const step of plan) {
    // Every check runs on a seed: a fresh one when it asks, else the one before it (the first gets one either way).
    if (step.fresh || !api) await freshApi();
    for (const [setup, ...args] of step.setups ?? []) {
      if ((await run("node", [`e2e/${setup}.mjs`, ...args], { cwd: CLIENT })) !== 0) throw new Error(`${setup} failed.`);
    }
    console.log(`\n=== ${step.check}`);
    const started = Date.now();
    const code = await run("node", [`e2e/${step.check}.mjs`], { cwd: CLIENT });
    results.push({ check: step.check, ok: code === 0, seconds: Math.round((Date.now() - started) / 1000) });
  }
} finally {
  await stopApi();
  vite.kill("SIGTERM");
}

console.log("\n=== Results");
for (const { check, ok, seconds } of results) console.log(`${ok ? "ok  " : "FAIL"} ${check} (${seconds} s)`);
process.exit(results.length === plan.length && results.every((r) => r.ok) ? 0 : 1);
