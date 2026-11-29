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

  // The build fails if the three chunk (codeSplitting below) and any other chunk import each other, directly or through
  // others: in a loop of imports one chunk can run before the other is ready, and a lazy chunk failing to load reloads
  // the page (#80 shipped such a loop: the 3D pages reloaded endlessly).
  plugins.push({
    name: "three-chunk-stands-alone",
    apply: "build",
    generateBundle(_, bundle) {
      const three = Object.values(bundle).find((c) => c.type === "chunk" && c.name === "three");
      if (!three) return;
      const reaches = (file, seen = new Set()) => {
        if (file === three.fileName) return true;
        if (seen.has(file)) return false;
        seen.add(file);
        return (bundle[file]?.imports ?? []).some((next) => reaches(next, seen));
      };
      const loops = three.imports.filter((file) => reaches(file));
      if (loops.length) this.error(`The three chunk and ${loops.join(", ")} import each other: move the packages they share into the three group.`);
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
          // Their other dependencies (React among them) stay where the app needs them. The plugin
          // "three-chunk-stands-alone" (above) fails the build if a loop comes back.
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
