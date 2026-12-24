// What the browser checks share: where the app and the API are, the seed's password, Chrome, where screenshots go,
// signing in, the API's helpers, the local e2e database, a check's lines and its exit code, and a page's errors.
// README.md says what each check needs first. Run them from client/: `node e2e/<name>.mjs`.
import { mkdirSync } from "node:fs";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright-core";
import { assertLocalRetainlearn } from "../../server/scripts/local-only.js";
import { PASSWORD } from "../../server/test/fixtures.js";

// The seed's made-up people (ada_author, lee_learner) all have this password.
export { PASSWORD };

// The app (the client's dev server, or a build in `vite preview`) and the API, with no slash at the end.
export const BASE = (process.env.E2E_BASE || "http://localhost:5173").replace(/\/+$/, "");
export const API = (process.env.E2E_API || "http://localhost:3000/api").replace(/\/+$/, "");

// Screenshots go here (git ignores it).
export const SHOTS = fileURLToPath(new URL("./shots/", import.meta.url));
mkdirSync(SHOTS, { recursive: true });

// The installed Chrome, and the two ways the checks run it. webgl: WebGL on the GPU, so the 3D campus and pitch run at
// a real frame rate (the software renderer runs at about 5 fps and hides timing problems). no3d: no WebGL at all, so
// the app shows what a browser without it gets (the 2D campus, the flat pitch).
export const CHROME = {
  path: process.env.CHROME_PATH || "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  webgl: ["--use-angle=metal", "--enable-gpu", "--ignore-gpu-blocklist"],
  no3d: ["--disable-3d-apis"],
};

// The key that moves the cursor to the end of a text field: Cmd+Down on a Mac, Ctrl+End elsewhere (CI runs Linux). For
// Cmd-or-Ctrl shortcuts (select all, bold, a link in a new tab), Playwright's "ControlOrMeta" picks the right one.
export const END_OF_FIELD = process.platform === "darwin" ? "Meta+ArrowDown" : "Control+End";

// Chrome, started: { webgl: true } with WebGL on the GPU, { webgl: false } with no WebGL, and with neither as it comes,
// unless E2E_NO_3D is set (ci.mjs sets it): then with no WebGL too. Where there's no GPU, as on CI's machines, Chrome
// would draw the 3D world behind the pages in software, slowing every step down to seconds.
const asItComes = () => (process.env.E2E_NO_3D ? CHROME.no3d : []);
export const launch = ({ webgl } = {}) => chromium.launch({ executablePath: CHROME.path, args: webgl === undefined ? asItComes() : webgl ? CHROME.webgl : CHROME.no3d });

// Signs a page in as one of the seed's people, the way the app does: the sign-in sent from the page (so the cookies
// are the browser's), then the flag the app reads at start to know someone's signed in. Open a page of the app first
// (or of the API, when it serves the build). Throws when the API refuses: after 10 failed sign-ins in 15 minutes from
// one address, it refuses them all for a while.
// Gives the CSRF token the sign-in sent, for a check's own writes from the page.
// Classes ask everything the usual way for a page signed in here ("e2e:formats", read by the dev server only), so the
// checks written for that stay as they were; class-formats.mjs turns the other ways on.
export async function signIn(page, username) {
  const { status, csrfToken } = await page.evaluate(
    async ([api, loginIdentifier, password]) => {
      const response = await fetch(`${api}/user/login`, { method: "POST", credentials: "include", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ loginIdentifier, password }) });
      if (response.status !== 200) return { status: response.status };
      localStorage.setItem("sessionStatus", "active");
      localStorage.setItem("e2e:formats", "off");
      return { status: 200, csrfToken: (await response.json()).csrfToken };
    },
    [API, username, PASSWORD],
  );
  if (status !== 200) throw new Error(`${username}'s sign-in was refused (${status}): the API's limit on failed sign-ins (10 in 15 minutes)? See e2e/README.md.`);
  return csrfToken;
}

// A browser state signed in as username (cookies and storage), for new contexts to start from
// (browser.newContext({ storageState })): one sign-in for all of them.
export async function sessionOf(browser, username) {
  const context = await browser.newContext();
  const page = await context.newPage();
  await page.goto(`${BASE}/privacy`);
  await signIn(page, username);
  const state = await context.storageState();
  await context.close();
  return state;
}

// The API from Node, signed in as username: a fetch for paths under the API, with the session's cookies and the CSRF
// token its writes need.
export async function apiAs(username) {
  const login = await fetch(`${API}/user/login`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ loginIdentifier: username, password: PASSWORD }) });
  if (login.status !== 200) throw new Error(`sign-in ${username}: ${login.status}`);
  const cookies = login.headers.getSetCookie().map((c) => c.split(";")[0]).join("; ");
  const { csrfToken } = await login.json();
  return (path, init = {}) => fetch(`${API}${path}`, { ...init, headers: { Cookie: cookies, "X-CSRF-Token": csrfToken, "Content-Type": "application/json", ...(init.headers ?? {}) } });
}

// A new item's id, as the editor makes one: an ObjectId (4 bytes of time, then random).
export const newId = () => `${Math.floor(Date.now() / 1000).toString(16).padStart(8, "0")}${crypto.randomUUID().replaceAll("-", "").slice(0, 16)}`;

// Changes to a study set, as core's Change: new items go at the end.
export const addFlashcard = (fields) => ({ kind: "addFlashcard", id: newId(), flashcard: { recall: null, ...fields } });
export const addQuestion = (fields) => ({ kind: "addQuestion", id: newId(), question: { flashcardId: null, difficulty: null, explanation: "", ...fields } });

const versionOf = async (api, setId) => (await (await api(`/study-sets/${setId}`)).json()).version;
// Saved by one of the set's reviewers, on the set as it is now (POST /study-sets/:id/changes).
export async function saveChanges(api, setId, changes) {
  return api(`/study-sets/${setId}/changes`, { method: "POST", body: JSON.stringify({ version: await versionOf(api, setId), changes }) });
}
// Sent as your one suggestion, replacing the one waiting if there is one (PUT /study-sets/:id/suggestions/mine).
export async function suggestChanges(api, setId, changes, note = "") {
  return api(`/study-sets/${setId}/suggestions/mine`, { method: "PUT", body: JSON.stringify({ version: await versionOf(api, setId), changes, note }) });
}

// The local e2e database, for the setups (and the one check) that write to it directly: work(db) runs with it open,
// and it's closed after. Always retainlearn_e2e on this machine: the server's own guard (scripts/local-only.js)
// refuses any other address or database name, so nothing here can touch another database. The driver is the server's.
const E2E_DATABASE = "mongodb://localhost:27017/retainlearn_e2e";
const { MongoClient, ObjectId } = createRequire(new URL("../../server/package.json", import.meta.url))("mongodb");
export { ObjectId };
export async function withE2eDatabase(work) {
  const name = assertLocalRetainlearn(E2E_DATABASE, { exact: "retainlearn_e2e" });
  const client = await MongoClient.connect(E2E_DATABASE);
  try {
    return await work(client.db(name));
  } finally {
    await client.close();
  }
}

// A check's lines: check() prints "ok  " or "FAIL" and what was checked; finish(), at the end, "all passed" or how many
// failed, and sets exit code 1 on any fail.
let fails = 0;
export function check(ok, what) {
  console.log(`${ok ? "ok  " : "FAIL"} ${what}`);
  if (!ok) fails++;
}
// A check stopped by an error (a wait that ran out, a refused sign-in): one more fail, with the error's first lines.
export function stopped(error) {
  fails++;
  console.log("FAIL (stopped)", String(error).split("\n").slice(0, 8).join("\n"));
}
export function finish() {
  console.log(fails ? `${fails} failed` : "all passed");
  if (fails) process.exitCode = 1;
}

// Google's sign-in script, refused from localhost: its errors aren't the app's. Nor are Chrome's own for its FedCM
// request, logged against the page: no accounts (this origin isn't the client's), or the request cut short as the page
// moves on before it's answered (signing in with the form).
const GOOGLE_SIGN_IN = /GSI_LOGGER|FedCM|accounts\.google|^Provider's accounts list is empty\.|^The request has been aborted\./i;
// A page's errors as they come, in a list: uncaught exceptions, and console errors other than Google's sign-in noise.
// ignore: a check's own expected ones, matched against the message and the address it came from. Pages can share a
// list (into), each with a tag before its errors.
export function collectErrors(page, { into = [], tag, ignore } = {}) {
  const add = (text) => into.push(tag ? `${tag}: ${text}` : text);
  page.on("pageerror", (error) => add(String(error)));
  page.on("console", (message) => {
    if (message.type() !== "error") return;
    const from = `${message.text()} ${message.location().url}`;
    if (!GOOGLE_SIGN_IN.test(from) && !ignore?.test(from)) add(message.text());
  });
  return into;
}

// A look's last line: the pages' errors, or none; exit code 1 if there were any.
export function reportErrors(errors) {
  console.log("errors:", errors.length ? errors : "none");
  if (errors.length) process.exitCode = 1;
}
