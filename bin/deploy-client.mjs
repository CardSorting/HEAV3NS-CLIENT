#!/usr/bin/env node
/** [LAYER: UI] */
// Non-interactive HEAV3NS Client build, compliance check & Cloudflare Workers Custom Domain deploy
// (builds lean R2-backed web/dist against https://api.heav3ns.com and deploys to https://play.onjoysword.top).
import { spawnSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const DEFAULT_ACCOUNT_ID = "33f8b2564698c222880cbad3e42decad";

function runStep(cmd, args, cwd, extraEnv = {}) {
  const env = {
    ...process.env,
    CI: "1",
    WRANGLER_SEND_METRICS: "false",
    WRANGLER_HIDE_BANNER: "true",
    CLOUDFLARE_ACCOUNT_ID: process.env.CLOUDFLARE_ACCOUNT_ID || DEFAULT_ACCOUNT_ID,
    ...extraEnv,
  };
  delete env.CLOUDFLARE_API_TOKEN;
  const res = spawnSync(cmd, args, {
    cwd,
    env,
    stdio: ["ignore", "inherit", "inherit"],
  });
  if (res.status !== 0) {
    process.exit(res.status ?? 1);
  }
}

runStep("npm", ["--prefix", "web", "run", "build"], ROOT);
runStep("node", ["bin/mobile-package.mjs"], ROOT);
runStep("npx", ["--yes", "wrangler", "deploy"], ROOT);
