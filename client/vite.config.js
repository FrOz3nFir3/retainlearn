import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import path from "node:path";
import { analyzer } from "vite-bundle-analyzer";

// The fonts every first screen shows: the body's and the headings' upright latin faces (app/main.jsx imports them
// all). Preloaded from the page's head: the app is drawn by JavaScript, so the browser would otherwise ask for them
// only once the first screen is drawn, and the text would change font then. Only these two: preloading every face
// would hold up the rest (guide: performance, "preload critical fonts", "don't preload all fonts").
const FIRST_FONTS = [/\/plus-jakarta-sans-latin-wght-normal-[\w-]+\.woff2$/, /\/fraunces-latin-opsz-normal-[\w-]+\.woff2$/];

export default defineConfig(() => {
  const plugins = [react()];

  // The build fails if any chunks import each other, directly or round a ring (static imports; a lazy page's dynamic
  // import isn't one): in a loop one chunk can run before another is ready, and a chunk failing as it loads reloads the
  // page (#80 shipped such a loop between three.js's chunk and the app's 3D ones: the 3D pages reloaded endlessly).
  plugins.push({
    name: "no-chunk-loops",
    apply: "build",
    generateBundle(_, bundle) {
      const reaches = (from, target, seen = new Set()) =>
        (bundle[from]?.imports ?? []).some((next) => next === target || (!seen.has(next) && (seen.add(next), reaches(next, target, seen))));
      const looped = Object.values(bundle).filter((c) => c.type === "chunk" && reaches(c.fileName, c.fileName));
      if (looped.length) this.error(`These chunks import each other: ${looped.map((c) => c.fileName).join(", ")}. Put the modules they share in one chunk (codeSplitting's groups, below).`);
    },
  });

  // The first fonts' preloads, once the build has named their files (with a hash). It fails if a font isn't found
  // (renamed in a new version of its package), rather than ship a page without them.
  let base = "/";
  plugins.push({
    name: "preload-first-fonts",
    apply: "build",
    configResolved(config) {
      base = config.base;
    },
    transformIndexHtml: {
      order: "post",
      handler(_, { bundle }) {
        const files = Object.keys(bundle ?? {}).filter((name) => FIRST_FONTS.some((font) => font.test(`/${name}`)));
        if (files.length !== FIRST_FONTS.length) throw new Error(`preload-first-fonts: found ${files.join(", ") || "none"} for ${FIRST_FONTS.join(", ")}`);
        return files.map((file) => ({ tag: "link", attrs: { rel: "preload", href: `${base}${file}`, as: "font", type: "font/woff2", crossorigin: true }, injectTo: "head" }));
      },
    },
  });

  // Only add analyzer in analyze mode
  if (process.env.ANALYZE === "true") {
    plugins.push(analyzer());
  }

  return {
    plugins,
    root: "src",
    publicDir: "../public",
    build: {
      outDir: path.resolve(import.meta.dirname, "..", "server", "public"),
      emptyOutDir: true,
      // Never inline assets as base64 — small font subsets were getting
      // inlined into CSS as data: URIs, which the CSP correctly blocks
      // since font-src/style-src don't allow the data: scheme.
      assetsInlineLimit: 0,
      rolldownOptions: {
        output: {
          // three.js and its React bindings in a chunk of their own: loaded only with the 3D scenes (the campus, the
          // stadium's pitch), and the same from one release to the next, so the browser keeps it while the app changes.
          // With the small packages only those bindings use (zustand, suspend-react, react-use-measure, its-fine, Babel's
          // helpers): left out, they landed in the app's own 3D chunks, the three chunk imported from those and they
          // from it, and a chunk could run before the other was ready ("C is not a constructor": a reload loop, #80).
          // Their other dependencies (React among them) stay where the app needs them. The plugin "no-chunk-loops"
          // (above) fails the build if a loop comes back.
          codeSplitting: {
            groups: [{ name: "three", test: /node_modules[\\/](three|three-stdlib|@react-three|zustand|suspend-react|react-use-measure|its-fine|@babel[\\/]runtime)[\\/]/, includeDependenciesRecursively: false }],
          },
        },
      },
    },
  };
});
