#!/usr/bin/env node
/**
 * Concurrent Cloudflare R2 Public Asset Offload Uploader (`bin/sync-r2-assets.mjs`).
 *
 * Uploads heavy `web/public/` media assets (`audio/`, `gacha/`, `dungeons/`,
 * `postcards/`, `cashshop/`, `banners/`, `portraits/`, `sky/`, `worlds/`) and any
 * local `staging/assets/` files to Cloudflare R2 bucket `heav3ns-r2-public` using
 * Wrangler OAuth (mirroring GALXAI's `env -u CLOUDFLARE_API_TOKEN` protocol),
 * with SHA-256 skip-unchanged caching and bounded parallel workers.
 *
 * Usage:
 *   node bin/sync-r2-assets.mjs [--bucket heav3ns-r2-public] [--concurrency 6] [--force]
 */
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { spawn } from "node:child_process";
import { pathToFileURL } from "node:url";

const ROOT = process.cwd();
const PUBLIC_DIR = path.join(ROOT, "web/public");
const STAGING_DIR = path.join(ROOT, "staging/assets");
const CACHE_DIR = path.join(ROOT, ".joy-state");
const CACHE_PATH = path.join(CACHE_DIR, "r2-upload-cache.json");
const SERVER_CF_DIR = path.resolve(ROOT, "../HEAV3NS-SERVER/cloudflare");
const ACCOUNT_ID = process.env.CLOUDFLARE_ACCOUNT_ID || "33f8b2564698c222880cbad3e42decad";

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

function argVal(flag, fallback) {
  const idx = process.argv.indexOf(flag);
  return idx >= 0 && process.argv[idx + 1] ? process.argv[idx + 1] : fallback;
}

const BUCKET = argVal("--bucket", "heav3ns-r2-public");
const CONCURRENCY = Math.max(1, Math.min(48, Number.parseInt(argVal("--concurrency", "24"), 10) || 24));
const PREFIX_FILTER = argVal("--prefix", "");
const FORCE = process.argv.includes("--force");
const DRY_RUN = process.argv.includes("--dry-run");
const LOCAL_WRANGLER_BIN = path.join(SERVER_CF_DIR, "node_modules/.bin/wrangler");
const EXCLUDED_STAGING_TOP_DIRS = new Set(["cashshop_batches"]);

function resolveWranglerCliModule() {
  const candidates = [
    path.join(SERVER_CF_DIR, "node_modules/wrangler/wrangler-dist/cli.js"),
    path.join(ROOT, "node_modules/wrangler/wrangler-dist/cli.js"),
    path.join(ROOT, "web/node_modules/wrangler/wrangler-dist/cli.js"),
  ];
  for (const cand of candidates) {
    if (fs.existsSync(cand)) return cand;
  }
  const localAppData = process.env.LOCALAPPDATA;
  if (localAppData) {
    const npxRoot = path.join(localAppData, "npm-cache", "_npx");
    if (fs.existsSync(npxRoot)) {
      for (const ent of fs.readdirSync(npxRoot, { withFileTypes: true })) {
        if (!ent.isDirectory()) continue;
        const cli = path.join(npxRoot, ent.name, "node_modules", "wrangler", "wrangler-dist", "cli.js");
        if (fs.existsSync(cli)) return cli;
      }
    }
  }
  return null;
}

async function openRemoteR2Proxy() {
  const cliPath = resolveWranglerCliModule();
  if (!cliPath) return null;
  process.env.CLOUDFLARE_ACCOUNT_ID = ACCOUNT_ID;
  delete process.env.CLOUDFLARE_API_TOKEN;
  process.env.WRANGLER_SEND_METRICS = "false";
  process.env.WRANGLER_HIDE_BANNER = "true";
  const { getPlatformProxy } = await import(pathToFileURL(cliPath).href);
  fs.mkdirSync(CACHE_DIR, { recursive: true });
  const cfgPath = path.join(CACHE_DIR, `r2-sync-${BUCKET}.wrangler.json`);
  fs.writeFileSync(
    cfgPath,
    JSON.stringify({
      name: "heav3ns-r2-sync",
      compatibility_date: "2026-11-01",
      r2_buckets: [{ binding: "BUCKET", bucket_name: BUCKET, remote: true }],
    })
  );
  return getPlatformProxy({ configPath: cfgPath, remoteBindings: true });
}

function resolveWranglerInvoker() {
  const candidates = [
    path.join(SERVER_CF_DIR, "node_modules/wrangler/bin/wrangler.js"),
    path.join(ROOT, "node_modules/wrangler/bin/wrangler.js"),
    path.join(ROOT, "web/node_modules/wrangler/bin/wrangler.js"),
  ];
  for (const cand of candidates) {
    if (fs.existsSync(cand)) return { cmd: process.execPath, prefixArgs: [cand], shell: false };
  }
  const localAppData = process.env.LOCALAPPDATA;
  if (localAppData) {
    const npxRoot = path.join(localAppData, "npm-cache", "_npx");
    if (fs.existsSync(npxRoot)) {
      for (const ent of fs.readdirSync(npxRoot, { withFileTypes: true })) {
        if (!ent.isDirectory()) continue;
        const wjs = path.join(npxRoot, ent.name, "node_modules", "wrangler", "bin", "wrangler.js");
        if (fs.existsSync(wjs)) return { cmd: process.execPath, prefixArgs: [wjs], shell: false };
      }
    }
  }
  return process.platform === "win32"
    ? { cmd: "npx.cmd", prefixArgs: ["--yes", "wrangler"], shell: true }
    : { cmd: "npx", prefixArgs: ["--yes", "wrangler"], shell: false };
}

const WRANGLER_INVOKER = resolveWranglerInvoker();

function guessContentType(filePath) {
  const ext = path.extname(filePath).toLowerCase();
  switch (ext) {
    case ".mp3": return "audio/mpeg";
    case ".mp4": return "video/mp4";
    case ".ogg": return "audio/ogg";
    case ".wav": return "audio/wav";
    case ".webp": return "image/webp";
    case ".png": return "image/png";
    case ".jpg":
    case ".jpeg": return "image/jpeg";
    case ".svg": return "image/svg+xml";
    case ".glb": return "model/gltf-binary";
    case ".json": return "application/json; charset=utf-8";
    case ".wasm": return "application/wasm";
    default: return "application/octet-stream";
  }
}

function sha256File(filePath) {
  const hash = crypto.createHash("sha256");
  hash.update(fs.readFileSync(filePath));
  return hash.digest("hex");
}

function walkFiles(dir, prefixKey, out) {
  if (!fs.existsSync(dir)) return;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name.startsWith(".")) continue;
    if (!prefixKey && entry.isDirectory() && EXCLUDED_STAGING_TOP_DIRS.has(entry.name)) continue;
    const full = path.join(dir, entry.name);
    const key = `${prefixKey}/${entry.name}`;
    if (entry.isDirectory()) {
      walkFiles(full, key, out);
    } else if (entry.isFile()) {
      const stat = fs.statSync(full);
      out.push({ full, key: key.replace(/^\/+/, ""), size: stat.size });
    }
  }
}

function uploadObject(item) {
  return new Promise((resolve, reject) => {
    const contentType = guessContentType(item.full);
    const cacheControl = item.key.endsWith(".json")
      ? "public, max-age=60, stale-while-revalidate=300"
      : "public, max-age=31536000, immutable";
    const env = {
      ...process.env,
      CLOUDFLARE_ACCOUNT_ID: ACCOUNT_ID,
      CI: "1",
      WRANGLER_SEND_METRICS: "false",
      WRANGLER_HIDE_BANNER: "true",
    };
    delete env.CLOUDFLARE_API_TOKEN;

    const cwd = fs.existsSync(SERVER_CF_DIR) ? SERVER_CF_DIR : ROOT;
    const child = spawn(
      WRANGLER_INVOKER.cmd,
      [
        ...WRANGLER_INVOKER.prefixArgs,
        "r2",
        "object",
        "put",
        `${BUCKET}/${item.key}`,
        `--file=${item.full}`,
        `--content-type=${contentType}`,
        `--cache-control=${cacheControl}`,
        "--remote",
      ],
      { cwd, env, shell: WRANGLER_INVOKER.shell, stdio: ["ignore", "pipe", "pipe"] }
    );
    let stderr = "";
    child.stderr.on("data", (d) => { stderr += d.toString(); });
    child.on("error", reject);
    child.on("close", (code) => {
      if (code === 0) resolve();
      else reject(new Error(`wrangler r2 put failed for ${item.key} (exit ${code}): ${stderr.slice(-400)}`));
    });
  });
}

async function main() {
  const files = [];
  for (const dir of OFFLOADED_PUBLIC_DIRS) {
    walkFiles(path.join(PUBLIC_DIR, dir), `public/${dir}`, files);
  }
  if (fs.existsSync(STAGING_DIR)) {
    walkFiles(STAGING_DIR, "", files);
  }
  const filteredFiles = PREFIX_FILTER
    ? files.filter((f) => f.key === PREFIX_FILTER || f.key.startsWith(PREFIX_FILTER))
    : files;

  let cache = {};
  if (!FORCE && fs.existsSync(CACHE_PATH)) {
    try {
      cache = JSON.parse(fs.readFileSync(CACHE_PATH, "utf8"));
    } catch {
      cache = {};
    }
  }

  const totalBytes = filteredFiles.reduce((s, f) => s + f.size, 0);
  const pending = [];
  for (const f of filteredFiles) {
    const digest = sha256File(f.full);
    f.digest = digest;
    if (FORCE || cache[`${BUCKET}:${f.key}`] !== digest) {
      pending.push(f);
    }
  }

  console.log(
    `[sync-r2-assets] Bucket=${BUCKET} | Total=${filteredFiles.length} files (${(totalBytes / 1048576).toFixed(2)} MB) | Pending=${pending.length} | Concurrency=${CONCURRENCY}${PREFIX_FILTER ? ` | Prefix=${PREFIX_FILTER}` : ""}`
  );

  if (DRY_RUN || pending.length === 0) {
    console.log("[sync-r2-assets] Nothing to upload.");
    return;
  }

  fs.mkdirSync(CACHE_DIR, { recursive: true });
  let proxy = null;
  let r2Bucket = null;
  try {
    proxy = await openRemoteR2Proxy();
    r2Bucket = proxy?.env?.BUCKET ?? null;
    if (r2Bucket) {
      console.log(`[sync-r2-assets] Using persistent Wrangler getPlatformProxy remote R2 binding (concurrency=${CONCURRENCY}).`);
    }
  } catch (err) {
    console.warn(`[sync-r2-assets] Remote proxy unavailable (${err.message}); falling back to wrangler CLI subprocesses.`);
  }

  let nextIdx = 0;
  let uploaded = 0;
  let uploadedBytes = 0;

  async function uploadViaProxyOrCli(item) {
    if (r2Bucket) {
      const contentType = guessContentType(item.full);
      const cacheControl = item.key.endsWith(".json")
        ? "public, max-age=60, stale-while-revalidate=300"
        : "public, max-age=31536000, immutable";
      const body = fs.readFileSync(item.full);
      await r2Bucket.put(item.key, body, {
        httpMetadata: { contentType, cacheControl },
      });
      return;
    }
    await uploadObject(item);
  }

  function persistCache(isFinal = false) {
    const payload = JSON.stringify(cache);
    for (let attempt = 1; attempt <= 6; attempt++) {
      try {
        fs.writeFileSync(CACHE_PATH, payload);
        return;
      } catch (err) {
        if (attempt === 6) {
          if (isFinal) throw err;
          console.warn(`[sync-r2-assets] Transient cache lock (${err.message}); continuing upload.`);
          return;
        }
        const end = Date.now() + 120 * attempt;
        while (Date.now() < end) {
          /* brief backoff for OneDrive sync lock */
        }
      }
    }
  }

  async function worker() {
    while (nextIdx < pending.length) {
      const idx = nextIdx;
      nextIdx += 1;
      const item = pending[idx];
      for (let attempt = 1; attempt <= 4; attempt++) {
        try {
          await uploadViaProxyOrCli(item);
          break;
        } catch (err) {
          if (attempt === 4) throw err;
          await new Promise((r) => setTimeout(r, 400 * attempt));
        }
      }
      cache[`${BUCKET}:${item.key}`] = item.digest;
      uploaded += 1;
      uploadedBytes += item.size;
      if (uploaded % 200 === 0 || uploaded === pending.length) {
        persistCache(false);
        console.log(
          `[sync-r2-assets] Uploaded ${uploaded}/${pending.length} (${(uploadedBytes / 1048576).toFixed(2)} MB)`
        );
      }
    }
  }

  try {
    await Promise.all(Array.from({ length: Math.min(CONCURRENCY, pending.length) }, () => worker()));
  } finally {
    persistCache(true);
    if (proxy) {
      await proxy.dispose();
    }
  }
  console.log(
    `[sync-r2-assets] PASS: Synced ${uploaded} asset(s) (${(uploadedBytes / 1048576).toFixed(2)} MB) to R2 bucket '${BUCKET}'.`
  );
}

main().catch((err) => {
  console.error(`[sync-r2-assets] FAIL: ${err.message}`);
  process.exit(1);
});
