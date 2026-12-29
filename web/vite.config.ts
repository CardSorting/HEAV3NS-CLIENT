import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { defineConfig, loadEnv } from "vite";

function resolveBuildId(): string {
  const explicit = (process.env.VITE_HEAV3NS_BUILD_ID || "").trim();
  if (explicit) return explicit;
  const now = new Date();
  const stamp = now
    .toISOString()
    .replace(/[-:T.Z]/g, "")
    .slice(0, 14);
  const rand = crypto.randomBytes(4).toString("hex");
  return `${stamp}-${rand}`;
}

const BUILD_ID = resolveBuildId();

const STAGING_DIR = path.resolve(__dirname, "../staging");
const WASM_PATH = path.resolve(
  __dirname,
  "../core/target/wasm32-unknown-unknown/release/elsword_client_core.wasm"
);

const OFFLOADED_PUBLIC_DIRS = [
  "audio",
  "gacha",
  "dungeons",
  "postcards",
  "cashshop",
  "banners",
  "portraits",
  "sky",
  "worlds",
];

function resolveLeanAssetCdnBase(env: Record<string, string>): string {
  const explicit = (process.env.VITE_HEAV3NS_ASSET_CDN_BASE || env.VITE_HEAV3NS_ASSET_CDN_BASE || "")
    .trim()
    .replace(/\/+$/, "");
  if (/^https?:\/\//i.test(explicit)) return explicit;
  const apiBase = (process.env.VITE_HEAV3NS_API_BASE || env.VITE_HEAV3NS_API_BASE || "")
    .trim()
    .replace(/\/+$/, "");
  const leanFlag = process.env.VITE_HEAV3NS_LEAN_BUNDLE ?? env.VITE_HEAV3NS_LEAN_BUNDLE;
  if (/^https?:\/\//i.test(apiBase) && leanFlag !== "0") {
    return `${apiBase}/v1/assets`;
  }
  return "";
}

function walkDirStats(dir: string): { files: number; bytes: number; relPaths: string[] } {
  let files = 0;
  let bytes = 0;
  const relPaths: string[] = [];
  if (!fs.existsSync(dir)) return { files, bytes, relPaths };
  const visit = (cur: string, prefix: string) => {
    for (const entry of fs.readdirSync(cur, { withFileTypes: true })) {
      const full = path.join(cur, entry.name);
      const rel = prefix ? `${prefix}/${entry.name}` : entry.name;
      if (entry.isDirectory()) {
        visit(full, rel);
      } else if (entry.isFile()) {
        files += 1;
        bytes += fs.statSync(full).size;
        relPaths.push(rel);
      }
    }
  };
  visit(dir, "");
  return { files, bytes, relPaths };
}

function leanR2AssetOffloadPlugin(env: Record<string, string>) {
  const cdnBase = resolveLeanAssetCdnBase(env);
  const leanEnabled = Boolean(cdnBase) && process.env.HEAV3NS_LEAN_BUNDLE !== "0";
  const cssUrlRe = new RegExp(
    `url\\((['"]?)(\\/(?:${OFFLOADED_PUBLIC_DIRS.join("|")})\\/[^)'"]+)\\1\\)`,
    "g"
  );

  return {
    name: "heav3ns-lean-r2-asset-offload",
    apply: "build" as const,
    transform(code: string, id: string) {
      if (!leanEnabled || !id.endsWith(".css")) return null;
      const rewritten = code.replace(cssUrlRe, (_m, q, assetPath) => {
        const quote = q || '"';
        return `url(${quote}${cdnBase}/public${assetPath}${quote})`;
      });
      if (rewritten === code) return null;
      return { code: rewritten, map: null };
    },
    generateBundle(_options: unknown, bundle: Record<string, { type: string; source?: string | Uint8Array }>) {
      if (!leanEnabled) return;
      for (const [fileName, asset] of Object.entries(bundle)) {
        if (asset.type !== "asset" || !fileName.endsWith(".css") || typeof asset.source !== "string") {
          continue;
        }
        asset.source = asset.source.replace(cssUrlRe, (_m, q, assetPath) => {
          const quote = q || "";
          return `url(${quote}${cdnBase}/public${assetPath}${quote})`;
        });
      }
    },
    closeBundle() {
      if (!leanEnabled) return;
      const distDir = path.resolve(__dirname, "dist");
      const offloadedEntries: Array<{ localPath: string; cdnUrl: string }> = [];
      let prunedBytes = 0;

      for (const dir of OFFLOADED_PUBLIC_DIRS) {
        const target = path.join(distDir, dir);
        if (!fs.existsSync(target)) continue;
        const stats = walkDirStats(target);
        prunedBytes += stats.bytes;
        for (const rel of stats.relPaths) {
          offloadedEntries.push({
            localPath: `/${dir}/${rel}`,
            cdnUrl: `${cdnBase}/public/${dir}/${rel}`,
          });
        }
        fs.rmSync(target, { recursive: true, force: true });
      }

      const manifest = {
        mode: "lean-r2-cdn",
        cdnBase,
        offloadedDirs: OFFLOADED_PUBLIC_DIRS,
        offloadedFiles: offloadedEntries.length,
        prunedBytes,
        prunedMegabytes: Number((prunedBytes / (1024 * 1024)).toFixed(2)),
        generatedAt: new Date().toISOString(),
        assets: offloadedEntries,
      };
      fs.writeFileSync(
        path.join(distDir, "asset-cdn-manifest.json"),
        JSON.stringify(manifest, null, 2)
      );
      console.log(
        `[lean-r2-offload] Pruned ${offloadedEntries.length} files (${manifest.prunedMegabytes} MB) from web/dist -> streamed from ${cdnBase}/public/*`
      );
    },
  };
}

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

const WASM_MAGIC = Buffer.from([0x00, 0x61, 0x73, 0x6d]);
const MIN_WASM_BYTES = 16 * 1024;

function readValidatedWasmBinary(): { bytes: Buffer; sha256: string } {
  if (!fs.existsSync(WASM_PATH)) {
    throw new Error(
      `[embed-wasm-core] Missing compiled WASM binary at ${WASM_PATH}. ` +
        `Build it first with: PATH="$HOME/.cargo/bin:$PATH" cargo build --manifest-path core/Cargo.toml --target wasm32-unknown-unknown --release`
    );
  }
  const bytes = fs.readFileSync(WASM_PATH);
  if (bytes.byteLength < MIN_WASM_BYTES || !bytes.subarray(0, 4).equals(WASM_MAGIC)) {
    throw new Error(
      `[embed-wasm-core] Invalid WASM binary at ${WASM_PATH} (size=${bytes.byteLength}, magic=${bytes.subarray(0, 4).toString("hex")}).`
    );
  }
  const sha256 = crypto.createHash("sha256").update(bytes).digest("hex");
  return { bytes, sha256 };
}

function embedWasmCorePlugin() {
  return {
    name: "heav3ns-embed-wasm-core",
    apply: "build" as const,
    closeBundle() {
      const { bytes, sha256 } = readValidatedWasmBinary();
      const distWasmDir = path.resolve(__dirname, "dist/wasm");
      fs.mkdirSync(distWasmDir, { recursive: true });
      const outPath = path.join(distWasmDir, "elsword_client_core.wasm");
      fs.writeFileSync(outPath, bytes);
      console.log(
        `[embed-wasm-core] Embedded elsword_client_core.wasm (${(bytes.byteLength / 1024).toFixed(1)} KiB, sha256=${sha256.slice(0, 12)}) -> web/dist/wasm/`
      );
    },
  };
}

function cacheBusterVersionPlugin(buildId: string, env: Record<string, string>) {
  const cdnBase = resolveLeanAssetCdnBase(env);
  return {
    name: "heav3ns-cache-buster-version",
    transformIndexHtml(html: string) {
      const metaTag = `    <meta name="heav3ns-build-id" content="${buildId}" />\n`;
      if (html.includes('name="heav3ns-build-id"')) {
        return html.replace(
          /<meta\s+name="heav3ns-build-id"\s+content="[^"]*"\s*\/?>/i,
          metaTag.trim()
        );
      }
      return html.replace("<head>\n", `<head>\n${metaTag}`);
    },
    configureServer(server: { middlewares: { use: Function } }) {
      server.middlewares.use((req: any, res: any, next: any) => {
        const urlPath = (req.url || "").split("?")[0];
        if (urlPath === "/version.json") {
          res.setHeader("Content-Type", "application/json; charset=utf-8");
          res.setHeader("Cache-Control", "no-store");
          res.end(
            JSON.stringify({
              buildId: "dev",
              builtAt: new Date().toISOString(),
              assetCdnBase: cdnBase,
            })
          );
          return;
        }
        next();
      });
    },
    closeBundle() {
      const distDir = path.resolve(__dirname, "dist");
      if (!fs.existsSync(distDir)) return;
      let wasmSha256: string | null = null;
      let wasmBytes: number | null = null;
      const distWasmPath = path.join(distDir, "wasm/elsword_client_core.wasm");
      if (fs.existsSync(distWasmPath)) {
        const buf = fs.readFileSync(distWasmPath);
        wasmBytes = buf.byteLength;
        wasmSha256 = crypto.createHash("sha256").update(buf).digest("hex");
      }
      const versionPayload = {
        buildId,
        builtAt: new Date().toISOString(),
        assetCdnBase: cdnBase,
        wasmBytes,
        wasmSha256,
      };
      fs.writeFileSync(
        path.join(distDir, "version.json"),
        JSON.stringify(versionPayload, null, 2) + "\n"
      );
      console.log(`[cache-buster] Stamped buildId=${buildId} -> web/dist/version.json`);
    },
  };
}

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, __dirname, "");
  return {
    define: {
      __HEAV3NS_BUILD_ID__: JSON.stringify(BUILD_ID),
    },
    plugins: [
      serveLocalArtifactsPlugin(),
      embedWasmCorePlugin(),
      leanR2AssetOffloadPlugin(env),
      cacheBusterVersionPlugin(BUILD_ID, env),
    ],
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
  };
});
