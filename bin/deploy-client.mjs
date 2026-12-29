#!/usr/bin/env node
/** [LAYER: UI] */
// Non-interactive HEAV3NS Client build, WASM compilation, compliance check, Cloudflare Workers
// Custom Domain deploy, and post-deploy live smoke verification (https://play.onjoysword.top).
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const DEFAULT_ACCOUNT_ID = "33f8b2564698c222880cbad3e42decad";
const DEFAULT_LIVE_URL = (process.env.HEAV3NS_LIVE_URL || "https://play.onjoysword.top").replace(
  /\/+$/,
  ""
);

function buildRustupPath() {
  const cargoBin = path.join(os.homedir(), ".cargo", "bin");
  const cur = process.env.PATH || "";
  if (!fs.existsSync(cargoBin)) return cur;
  const sep = process.platform === "win32" ? ";" : ":";
  return cur.startsWith(cargoBin) ? cur : `${cargoBin}${sep}${cur}`;
}

function runStep(cmd, args, cwd, extraEnv = {}) {
  const env = {
    ...process.env,
    PATH: buildRustupPath(),
    CI: "1",
    WRANGLER_SEND_METRICS: "false",
    WRANGLER_HIDE_BANNER: "true",
    CLOUDFLARE_ACCOUNT_ID: process.env.CLOUDFLARE_ACCOUNT_ID || DEFAULT_ACCOUNT_ID,
    ...extraEnv,
  };
  delete env.CLOUDFLARE_API_TOKEN;
  const resolvedCmd =
    process.platform === "win32" && (cmd === "npm" || cmd === "npx") ? `${cmd}.cmd` : cmd;
  const res = spawnSync(resolvedCmd, args, {
    cwd,
    env,
    shell: process.platform === "win32" && resolvedCmd.endsWith(".cmd"),
    stdio: ["ignore", "inherit", "inherit"],
  });
  if (res.status !== 0) {
    process.exit(res.status ?? 1);
  }
}

async function verifyLiveDeployment(baseUrl) {
  const checks = [
    {
      label: "version.json",
      url: `${baseUrl}/version.json?t=${Date.now()}`,
      validate: async (resp) => {
        if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
        const json = await resp.json();
        if (!json?.buildId || !json?.wasmSha256) {
          throw new Error(`Missing buildId or wasmSha256 in version.json`);
        }
        return `buildId=${json.buildId} wasmSha256=${String(json.wasmSha256).slice(0, 12)}`;
      },
    },
    {
      label: "elsword_client_core.wasm",
      url: `${baseUrl}/wasm/elsword_client_core.wasm?t=${Date.now()}`,
      validate: async (resp) => {
        if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
        const bytes = new Uint8Array(await resp.arrayBuffer());
        if (
          bytes.byteLength < 16 * 1024 ||
          bytes[0] !== 0x00 ||
          bytes[1] !== 0x61 ||
          bytes[2] !== 0x73 ||
          bytes[3] !== 0x6d
        ) {
          throw new Error(`Invalid WASM payload (${bytes.byteLength} bytes)`);
        }
        return `${(bytes.byteLength / 1024).toFixed(1)} KiB (${resp.headers.get("content-type")})`;
      },
    },
    {
      label: "/v1/bootstrap",
      url: `${baseUrl}/v1/bootstrap`,
      validate: async (resp) => {
        if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
        const json = await resp.json();
        if (!json?.ok || !json?.online_mode) throw new Error("Unexpected bootstrap payload");
        return `online_mode=true`;
      },
    },
  ];

  for (const check of checks) {
    let lastErr = null;
    for (let attempt = 1; attempt <= 3; attempt += 1) {
      try {
        const resp = await fetch(check.url, { cache: "no-store" });
        const detail = await check.validate(resp);
        console.log(`[deploy-client] LIVE SMOKE PASS: ${check.label} -> ${detail}`);
        lastErr = null;
        break;
      } catch (err) {
        lastErr = err;
        await new Promise((r) => setTimeout(r, 800 * attempt));
      }
    }
    if (lastErr) {
      console.error(`[deploy-client] LIVE SMOKE FAIL (${check.label}): ${lastErr}`);
      process.exit(1);
    }
  }
}

runStep(
  "cargo",
  ["build", "--manifest-path", "core/Cargo.toml", "--target", "wasm32-unknown-unknown", "--release"],
  ROOT
);
runStep("npm", ["--prefix", "web", "run", "build"], ROOT);
runStep("node", ["bin/mobile-package.mjs"], ROOT);
runStep("npx", ["--yes", "wrangler", "deploy"], ROOT);
if (process.env.HEAV3NS_SKIP_LIVE_SMOKE !== "1") {
  await verifyLiveDeployment(DEFAULT_LIVE_URL);
}
