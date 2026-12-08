// Waits (up to 60 s) until the API answers and its migrations have run, for the checks run right after it starts. The
// server runs them once it's answering requests (a fresh seed needs them: 0009 removes its old-editor suggestion);
// stopping it part-way leaves their lock, and the next server skips them for a while. Exit code 1 if it never gets there.
// Run from client/: node e2e/wait-api.mjs
import { API } from "./lib.mjs";

for (let i = 0; i < 120; i++) {
  try {
    const r = await fetch(`${API}/health`);
    const state = r.ok ? (await r.json())?.migrations?.state : null;
    if (state === "done" || state === "skipped") process.exit(0);
    if (state === "failed") {
      console.error("The API's migrations failed: see its log.");
      process.exit(1);
    }
  } catch {
    // not up yet
  }
  await new Promise((done) => setTimeout(done, 500));
}
console.error(`The API (${API}) didn't answer with its migrations done in 60 s.`);
process.exit(1);
