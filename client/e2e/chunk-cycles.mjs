// Every static import between the built chunks (a `vite build` output's assets folder), and any loop among them: two or
// more chunks that import each other, directly or round a ring. A loop can let one chunk run before another is ready
// (the reload loop #80 shipped, fixed in #81). Dynamic imports (lazy pages) are left out: they load on demand, after.
// Exit code 1 when there's a loop, or no chunks to read.
// Needs: a build (npm run build: it goes to server/public).
// Run from client/: node e2e/chunk-cycles.mjs [assets folder]   (else the build's: ../server/public/assets)
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const dir = process.argv[2] ?? fileURLToPath(new URL("../../server/public/assets", import.meta.url));
const files = readdirSync(dir).filter((f) => f.endsWith(".js"));
if (!files.length) {
  console.error(`No chunks in ${dir}: build first (npm run build), or give the assets folder.`);
  process.exit(1);
}
const graph = new Map(
  files.map((f) => {
    const code = readFileSync(path.join(dir, f), "utf8");
    // `import{a}from"./x.js"`, `import x from "./x.js"`, `export{a}from"./x.js"`, `import"./x.js"`: static. `import("./x.js")`: not.
    const deps = [...code.matchAll(/(?:\bfrom\s*|\bimport\s*)["']\.\/([^"']+\.js)["']/g)].map((m) => m[1]);
    return [f, [...new Set(deps)].filter((d) => d !== f)];
  }),
);
// Tarjan's strongly connected components: each component of more than one chunk is a loop.
let index = 0;
const stack = [];
const on = new Set();
const idx = new Map();
const low = new Map();
const loops = [];
function visit(v) {
  idx.set(v, index);
  low.set(v, index++);
  stack.push(v);
  on.add(v);
  for (const w of graph.get(v) ?? []) {
    if (!graph.has(w)) continue;
    if (!idx.has(w)) {
      visit(w);
      low.set(v, Math.min(low.get(v), low.get(w)));
    } else if (on.has(w)) low.set(v, Math.min(low.get(v), idx.get(w)));
  }
  if (low.get(v) === idx.get(v)) {
    const comp = [];
    let w;
    do {
      w = stack.pop();
      on.delete(w);
      comp.push(w);
    } while (w !== v);
    if (comp.length > 1) loops.push(comp);
  }
}
for (const v of graph.keys()) if (!idx.has(v)) visit(v);
console.log(`${files.length} chunks, ${[...graph.values()].reduce((n, d) => n + d.length, 0)} static imports`);
if (!loops.length) console.log("no loops");
for (const comp of loops) {
  console.log(`LOOP (${comp.length} chunks): ${comp.join(", ")}`);
  for (const c of comp) console.log(`  ${c} imports ${graph.get(c).filter((d) => comp.includes(d)).join(", ")}`);
}
if (loops.length) process.exitCode = 1;
