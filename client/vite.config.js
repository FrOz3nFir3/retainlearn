import { defineConfig } from "vite";
import react from "@vitejs/plugin-react-swc";
import path from "path";
import { analyzer } from "vite-bundle-analyzer";
import compression from "compression";
// TODO: check this later
// import { cloudflare } from "@cloudflare/vite-plugin";

export default defineConfig(() => {
  const plugins = [
    react({}),
    // Custom compression plugin for dev mode
    {
      name: "dev-compression",
      configureServer(server) {
        console.log("🔧 Configuring compression middleware...");

        server.middlewares.use(
          compression({
            level: 1, // Fast gzip compression (1-9, where 1 is fastest)

            // Enable brotli with optimized settings for dev
            brotli: {
              enabled: true,
              zlib: {
                level: 1, // Fast brotli compression (0-11, where 1 is fast)
                chunkSize: 1024, // Smaller chunks for faster processing
              },
            },

            filter: (req) => {
              // Skip HMR and dev-specific requests
              if (req.url?.includes("/__vite_ping")) {
                return false;
              }

              return true;
            },

            threshold: 512, // Compress files larger than 512 bytes
          })
        );

        console.log(
          "✅ Compression middleware (gzip + brotli) enabled for dev server"
        );
      },
    },
  ];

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

  // Only add analyzer in analyze mode
  if (process.env.ANALYZE === "true") {
    plugins.push(analyzer());
  }

  return {
    plugins,
    root: "src",
    publicDir: "../public",
    build: {
      outDir: path.resolve(__dirname, "..", "server", "public"),
      emptyOutDir: true,
      // Disable source maps in production to avoid size issues
      sourcemap: false,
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
    resolve: {
      alias: {
        "highlight.js": path.resolve(__dirname, "node_modules/highlight.js"),
      },
    },
    server: {
      // increases asset size when perfroming build runs vite file server on same port fix this later
      port: 5173,
    },
  };
});
