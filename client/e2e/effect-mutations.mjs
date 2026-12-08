// Every React effect in client/src that calls one of its file's RTK mutations (the trigger from `const [x] =
// useSomethingMutation()`), with its dependency list: the candidates for a request loop (an effect that saves, whose
// answer changes what it depends on, so it saves again). Rough parsing: brace matching from `useEffect(`. A list to
// read, not a pass or fail.
// Needs: nothing running (it reads client/src).
// Run from client/: node e2e/effect-mutations.mjs
import { readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../src", import.meta.url));
const walk = (dir) => readdirSync(dir).flatMap((f) => (statSync(path.join(dir, f)).isDirectory() ? walk(path.join(dir, f)) : [path.join(dir, f)]));
for (const file of walk(root).filter((f) => /\.(t|j)sx?$/.test(f) && !/\.test\./.test(f))) {
  const code = readFileSync(file, "utf8");
  const triggers = [...code.matchAll(/const \[(\w+)(?:,\s*\w+)?\] = use\w+Mutation\(/g)].map((m) => m[1]);
  if (!triggers.length) continue;
  for (const m of code.matchAll(/use(?:Layout)?Effect\(/g)) {
    let depth = 0;
    let i = m.index + m[0].length - 1;
    for (; i < code.length; i++) {
      if (code[i] === "(") depth++;
      else if (code[i] === ")" && --depth === 0) break;
    }
    const body = code.slice(m.index, i + 1);
    const called = triggers.filter((t) => new RegExp(`\\b${t}\\(`).test(body));
    if (!called.length) continue;
    const deps = body.match(/\[([^\]]*)\]\s*\)$/)?.[1] ?? "(none: every render)";
    const line = code.slice(0, m.index).split("\n").length;
    console.log(`${path.relative(root, file)}:${line} calls ${called.join(", ")}; deps [${deps.trim()}]`);
  }
}
