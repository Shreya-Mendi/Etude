import { defineConfig, type Plugin } from "vite";
import { mkdirSync, writeFileSync } from "node:fs";
import { join, basename } from "node:path";

/**
 * Dev-only drop box: POST an image body to /__save?name=sky-day.png and it
 * lands in public/scenes/. Exists so paintings generated in a browser tab can
 * be saved straight into the project without a download dialogue. Never part
 * of the build; Vite's preview and build ignore configureServer plugins.
 */
function sceneDropBox(): Plugin {
  return {
    name: "etude-scene-dropbox",
    configureServer(server) {
      server.middlewares.use("/__save", (req, res) => {
        res.setHeader("Access-Control-Allow-Origin", "*");
        res.setHeader("Access-Control-Allow-Methods", "POST, OPTIONS");
        res.setHeader("Access-Control-Allow-Headers", "Content-Type");
        // Chrome's private-network-access check: a public page posting to
        // localhost needs this on the preflight or the fetch is refused.
        res.setHeader("Access-Control-Allow-Private-Network", "true");
        if (req.method === "OPTIONS") {
          res.statusCode = 204;
          res.end();
          return;
        }
        if (req.method !== "POST") {
          res.statusCode = 405;
          res.end("POST only");
          return;
        }
        const url = new URL(req.url ?? "", "http://localhost");
        const name = basename(url.searchParams.get("name") ?? "");
        if (!/^[a-z0-9-]+\.(png|jpe?g|webp|wav)$/i.test(name)) {
          res.statusCode = 400;
          res.end("bad name");
          return;
        }
        const chunks: Buffer[] = [];
        req.on("data", (c: Buffer) => chunks.push(c));
        req.on("end", () => {
          const dir = join(process.cwd(), name.endsWith(".wav") ? "scores" : "public/scenes");
          mkdirSync(dir, { recursive: true });
          const body = Buffer.concat(chunks);
          writeFileSync(join(dir, name), body);
          res.setHeader("Content-Type", "application/json");
          res.end(JSON.stringify({ saved: name, bytes: body.length }));
        });
      });
    },
  };
}

export default defineConfig({
  plugins: [sceneDropBox()],
  server: {
    port: 5173,
    strictPort: true,
  },
  build: {
    rollupOptions: {
      output: {
        // three.js is the one heavy dependency; in its own chunk it caches
        // separately from the app code that changes every release.
        manualChunks: { three: ["three"] },
      },
    },
  },
});
