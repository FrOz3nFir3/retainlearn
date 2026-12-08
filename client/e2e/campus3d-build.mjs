// The 3D campus from the production build, served by the API, with the live site's headers on its pages: no CSP
// violations, the world draws, and the three chunk is only fetched on the campus.
// Needs: a seed; a build (npm run build: it goes to server/public, which the API serves), then the API. WebGL.
// Run from client/: node e2e/campus3d-build.mjs
import { readFileSync } from "node:fs";
import { API, SHOTS, check, collectErrors, finish, launch, signIn } from "./lib.mjs";

// The API serves the build (the client's outDir is server/public), so the site is at the API's own address.
const SITE = new URL(API).origin;
// The live site's pages come from Cloudflare Pages with the headers in client/public/_headers, not the API's own (its
// helmet CSP has no hashes for index.html's two inline scripts, so it blocks them; the live one allows them). The page
// gets those here instead, over http, so without upgrade-insecure-requests or HSTS.
const rules = readFileSync(new URL("../public/_headers", import.meta.url), "utf8");
const pageHeaders = Object.fromEntries(
  rules
    .split("\n/*\n")[1]
    .split("\n\n")[0]
    .split("\n")
    .map((line) => /^([A-Za-z-]+): (.+)$/.exec(line))
    .filter((m) => m && m[1] !== "Strict-Transport-Security")
    .map(([, name, value]) => [name.toLowerCase(), value.replace(/\s*upgrade-insecure-requests;?/, "")]),
);
if (!pageHeaders["content-security-policy"]) throw new Error("no CSP found in client/public/_headers");
const browser = await launch({ webgl: true });
const c = await browser.newContext({ viewport: { width: 1280, height: 820 } });
await c.route("**/*", async (route) => {
  if (route.request().resourceType() !== "document") return route.continue();
  const response = await route.fetch();
  await route.fulfill({ response, headers: { ...response.headers(), ...pageHeaders } });
});
const p = await c.newPage();
const errors = collectErrors(p);
const scripts = [];
p.on("request", (r) => r.resourceType() === "script" && scripts.push(new URL(r.url()).pathname));
await p.addInitScript(() => document.addEventListener("securitypolicyviolation", (e) => (window.__csp ??= []).push(`${e.violatedDirective} ${e.blockedURI} at ${e.sourceFile}:${e.lineNumber}:${e.columnNumber} sample=${e.sample}`)));
await p.goto(`${SITE}/privacy`);
await p.waitForTimeout(800);
check(!scripts.some((s) => s.includes("/three-")), "the three chunk isn't fetched on /privacy");
await signIn(p, "lee_learner");
await p.goto(`${SITE}/`);
await p.locator("canvas").waitFor({ timeout: 30000 });
await p.waitForTimeout(4000);
await p.screenshot({ path: `${SHOTS}campus3d-build.png` });
check(scripts.some((s) => s.includes("/three-")), "the three chunk is fetched on the campus");
const violations = await p.evaluate(() => window.__csp ?? []);
check(violations.length === 0, `no CSP violations ${JSON.stringify(violations)}`);
check(errors.length === 0, `no errors ${errors.join(" | ").slice(0, 300)}`);
await browser.close();
finish();
