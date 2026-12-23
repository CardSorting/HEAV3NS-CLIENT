import fs from "node:fs";
import path from "node:path";
import { defineConfig } from "vite";

const STAGING_DIR = path.resolve(__dirname, "../staging");
const WASM_PATH = path.resolve(
  __dirname,
  "../core/target/wasm32-unknown-unknown/release/elsword_client_core.wasm"
);

function serveLocalArtifactsPlugin() {
  return {
    name: "serve-heav3ns-local-artifacts",
    configureServer(server: { middlewares: { use: Function } }) {
      server.middlewares.use((req: any, res: any, next: any) => {
        const urlPath = (req.url || "").split("?")[0];
        if (urlPath === "/wasm/elsword_client_core.wasm") {
          if (fs.existsSync(WASM_PATH)) {
            res.setHeader("Content-Type", "application/wasm");
            res.setHeader("Cache-Control", "no-store");
            fs.createReadStream(WASM_PATH).pipe(res);
            return;
          }
        }
        if (urlPath.startsWith("/staging/")) {
          const rel = urlPath.slice("/staging/".length);
          const full = path.resolve(STAGING_DIR, rel);
          if (full.startsWith(STAGING_DIR) && fs.existsSync(full) && fs.statSync(full).isFile()) {
            const ext = path.extname(full).toLowerCase();
            const mime =
              ext === ".glb"
                ? "model/gltf-binary"
                : ext === ".json"
                ? "application/json"
                : ext === ".webp"
                ? "image/webp"
                : ext === ".png"
                ? "image/png"
                : ext === ".jpg" || ext === ".jpeg"
                ? "image/jpeg"
                : ext === ".mp3"
                ? "audio/mpeg"
                : ext === ".ogg"
                ? "audio/ogg"
                : "application/octet-stream";
            res.setHeader("Content-Type", mime);
            res.setHeader("Cache-Control", "no-store");
            fs.createReadStream(full).pipe(res);
            return;
          }
        }
        next();
      });
    },
  };
}

export default defineConfig({
  plugins: [serveLocalArtifactsPlugin()],
  server: {
    host: "127.0.0.1",
    port: 5178,
    proxy: {
      "/v1": {
        target: "http://127.0.0.1:8080",
        ws: true,
        changeOrigin: false,
      },
      "/api": {
        target: "http://127.0.0.1:8080",
        changeOrigin: false,
      },
      "/health": {
        target: "http://127.0.0.1:8080",
      },
    },
  },
});
