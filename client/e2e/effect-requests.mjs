// Every React effect in client/src that makes an API request, directly or through the file's own helpers (followed
// transitively, useEffectEvent wrappers included), with its dependency list: the candidates for a request loop. A
// request: an RTK mutation's trigger (`const [x] = useSomethingMutation()`), `.refetch(`, `.initiate(`,
// `invalidateTags(`. Rough parsing (brace matching), so it lists candidates for reading, not verdicts.
// Needs: nothing running (it reads client/src).
// Run from client/: node e2e/effect-requests.mjs
import { readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../src", import.meta.url));
const walk = (dir) => readdirSync(dir).flatMap((f) => (statSync(path.join(dir, f)).isDirectory() ? walk(path.join(dir, f)) : [path.join(dir, f)]));
// The text from an opening bracket at `start` to its match.
function block(code, start) {
  const open = code[start];
  const close = { "(": ")", "{": "}" }[open];
  let depth = 0;
  for (let i = start; i < code.length; i++) {
    if (code[i] === open) depth++;
    else if (code[i] === close && --depth === 0) return code.slice(start, i + 1);
  }
  return code.slice(start);
}
let found = 0;
for (const file of walk(root).filter((f) => /\.(t|j)sx?$/.test(f) && !/\.test\./.test(f))) {
  const code = readFileSync(file, "utf8");
  const triggers = [...code.matchAll(/const \[(\w+)(?:,\s*\w+)?\] = use\w+Mutation\(/g)].map((m) => m[1]);
  const direct = (body) => triggers.some((t) => new RegExp(`\\b${t}\\(`).test(body)) || /\.refetch\(|\.initiate\(|invalidateTags\(/.test(body);
  // The file's own functions: `const name = (…) => …`, `const name = async (…) => …`, `function name(…) {…}`,
  // `const name = useEffectEvent(…)` / `useCallback(…)`.
  const fns = new Map();
  for (const m of code.matchAll(/(?:const|let) (\w+) = (?:async )?(?:useEffectEvent|useCallback)?\(/g)) fns.set(m[1], block(code, m.index + m[0].length - 1) + code.slice(m.index + m[0].length - 1 + block(code, m.index + m[0].length - 1).length, m.index + m[0].length + 4000).split(/\n(?=\s{0,4}(?:const|let|function|\/\/|return|if|useEffect)\b)/)[0]);
  for (const m of code.matchAll(/function (\w+)\s*\([^)]*\)[^{]*\{/g)) fns.set(m[1], block(code, m.index + m[0].length - 1));
  // Which of them reach a request, directly or by calling another that does.
  const reaches = new Map();
  const reach = (name, seen = new Set()) => {
    if (reaches.has(name)) return reaches.get(name);
    if (seen.has(name)) return false;
    seen.add(name);
    const body = fns.get(name) ?? "";
    const yes = direct(body) || [...fns.keys()].some((other) => other !== name && new RegExp(`\\b${other}\\(`).test(body) && reach(other, seen));
    reaches.set(name, yes);
    return yes;
  };
  for (const m of code.matchAll(/use(?:Layout)?Effect\(/g)) {
    const body = block(code, m.index + m[0].length - 1);
    const via = [...fns.keys()].filter((name) => new RegExp(`\\b${name}\\b`).test(body) && reach(name));
    if (!direct(body) && !via.length) continue;
    const deps = body.match(/\[([^\]]*)\]\s*\)$/)?.[1];
    const line = code.slice(0, m.index).split("\n").length;
    found++;
    console.log(`${path.relative(root, file)}:${line} ${direct(body) ? "directly" : ""}${via.length ? ` via ${via.join(", ")}` : ""}; deps ${deps === undefined ? "NONE (every render)" : `[${deps.trim()}]`}`);
  }
}
console.log(`${found} effects that make requests`);
