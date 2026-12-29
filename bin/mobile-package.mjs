#!/usr/bin/env node
/**
 * HEAV3NS Mobile Packaging & Store Compliance Preflight Validator (`bin/mobile-package.mjs`).
 *
 * Verifies Apple App Store (iOS StoreKit 2, PrivacyInfo.xcprivacy, 200 MB OTA cap,
 * Guideline 3.1.1 / 3.1.1(a) / 5.1.1(v)) and Google Play Store (Play Billing Library v7,
 * targetSdk 35, minSdk 26, arm64-v8a, 200 MB AAB cap, cross-repo 7-SKU parity) readiness.
 *
 * Usage:
 *   node bin/mobile-package.mjs            # verify packaging, size budget, SKU parity & manifests
 *   node bin/mobile-package.mjs --sync     # verify and run `npx cap sync` if native shells exist
 */
import fs from "node:fs";
import path from "node:path";
import { execSync } from "node:child_process";

const ROOT = process.cwd();
const MAX_EMBEDDED_DIST_BYTES = 180 * 1024 * 1024; // Safety headroom under 200 MB Apple/Google limits
const EXPECTED_SKUS = [
  "com.heav3ns.pass.astral_blessing_30d",
  "com.heav3ns.kc.pack_60",
  "com.heav3ns.kc.pack_300",
  "com.heav3ns.kc.pack_980",
  "com.heav3ns.kc.pack_1980",
  "com.heav3ns.kc.pack_3280",
  "com.heav3ns.kc.pack_6480",
];

function fail(msg) {
  console.error(`[mobile-package] FAIL: ${msg}`);
  process.exit(1);
}

function walkBytes(dir) {
  let total = 0;
  let files = 0;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      const sub = walkBytes(full);
      total += sub.total;
      files += sub.files;
    } else if (entry.isFile()) {
      total += fs.statSync(full).size;
      files += 1;
    }
  }
  return { total, files };
}

function assertFileContains(relPath, patterns, label) {
  const full = path.join(ROOT, relPath);
  if (!fs.existsSync(full)) {
    fail(`Missing required mobile packaging file: ${relPath}`);
  }
  const content = fs.readFileSync(full, "utf8");
  for (const pat of patterns) {
    const ok = typeof pat === "string" ? content.includes(pat) : pat.test(content);
    if (!ok) {
      fail(`${label} (${relPath}) failed compliance check: expected ${pat}`);
    }
  }
  return content;
}

// 1. Validate Capacitor configuration
assertFileContains(
  "capacitor.config.ts",
  ['appId: "com.heav3ns.app"', 'webDir: "web/dist"', 'iosScheme: "capacitor"', 'androidScheme: "https"'],
  "Capacitor config"
);

// 2. Validate iOS StoreKit 2 plugin, PrivacyInfo.xcprivacy, Info overrides, and .storekit SKU catalog
const swiftCode = assertFileContains(
  "mobile/ios/HeavensBillingPlugin.swift",
  [
    "import StoreKit",
    "Product.products(for:",
    "Transaction.updates",
    "jwsRepresentation",
    "finishTransaction",
    "queryRestorablePurchases",
  ],
  "iOS StoreKit 2 plugin"
);
const purchaseFnBody = swiftCode.split("@objc func purchase")[1]?.split("@objc func finishTransaction")[0] ?? "";
if (purchaseFnBody.includes(".finish()")) {
  fail("iOS HeavensBillingPlugin.swift must NEVER call transaction.finish() inside purchase() before server verification!");
}

assertFileContains(
  "mobile/ios/PrivacyInfo.xcprivacy",
  [
    "<key>NSPrivacyTracking</key>",
    "<false/>",
    "NSPrivacyAccessedAPICategoryUserDefaults",
    "CA92.1",
    "NSPrivacyCollectedDataTypeUserID",
    "NSPrivacyCollectedDataTypePurchaseHistory",
  ],
  "iOS Privacy Manifest"
);

assertFileContains(
  "mobile/ios/Info.mobile-overrides.plist",
  ["UIInterfaceOrientationLandscapeLeft", "UIInterfaceOrientationLandscapeRight", "ITSAppUsesNonExemptEncryption"],
  "iOS Info.plist overrides"
);

const storekitRaw = assertFileContains("mobile/ios/HeavensProducts.storekit", ["nonRenewingSubscriptions", "products"], "Xcode StoreKit catalog");
const storekitJson = JSON.parse(storekitRaw);
const storekitSkus = [
  ...(storekitJson.nonRenewingSubscriptions ?? []).map((p) => p.productID),
  ...(storekitJson.products ?? []).map((p) => p.productID),
];
for (const sku of EXPECTED_SKUS) {
  if (!storekitSkus.includes(sku)) {
    fail(`HeavensProducts.storekit missing canonical SKU: ${sku}`);
  }
}
if (storekitSkus.length !== EXPECTED_SKUS.length) {
  fail(`HeavensProducts.storekit SKU count mismatch (${storekitSkus.length} vs ${EXPECTED_SKUS.length})`);
}

// 3. Validate Android Play Billing Library v7 plugin, Manifest & Gradle overrides
const ktCode = assertFileContains(
  "mobile/android/HeavensBillingPlugin.kt",
  [
    "BillingClient.newBuilder",
    "enablePendingPurchases",
    "setObfuscatedAccountId",
    "queryPurchasesAsync",
    "PurchasesUpdatedListener",
  ],
  "Android Play Billing v7 plugin"
);
if (ktCode.includes("consumeAsync(") || ktCode.includes("acknowledgePurchase(")) {
  fail("Android HeavensBillingPlugin.kt must NEVER call client-side consumeAsync/acknowledgePurchase (server consumes atomically after WAL commit)!");
}

assertFileContains(
  "mobile/android/AndroidManifest.mobile-overrides.xml",
  ['com.android.vending.BILLING', 'android:usesCleartextTraffic="false"', 'android:screenOrientation="sensorLandscape"'],
  "Android Manifest overrides"
);

assertFileContains(
  "mobile/android/build.gradle.snippet",
  ["compileSdk 35", "targetSdk 35", "minSdk 26", "arm64-v8a", "com.android.billingclient:billing-ktx:7."],
  "Android Gradle config"
);

// 4. Verify client UI compliance hooks (Drop Rates disclosure, Restore Purchases, In-App Account Deletion)
assertFileContains("web/src/ui/topUpModal.ts", ["buildLootBoxOddsSummary", "Restore Purchases", "convertKChingToAstrals"], "TopUpModal");
assertFileContains("web/src/ui/titleAuthModal.ts", ["submitDeleteAccount", "data-auth-restore", "data-auth-delete-submit"], "TitleAuthModal");
assertFileContains("web/index.html", ['id="el-topup-modal"', "data-auth-delete-panel", "data-auth-restore"], "index.html");

// 5. Verify sibling HEAV3NS-SERVER SKU parity when present
const serverIapPath = path.resolve(ROOT, "../HEAV3NS-SERVER/src/domain/iap.rs");
let serverParityNote = "skipped (sibling repo absent)";
if (fs.existsSync(serverIapPath)) {
  const serverIap = fs.readFileSync(serverIapPath, "utf8");
  for (const sku of EXPECTED_SKUS) {
    if (!serverIap.includes(`"${sku}"`)) {
      fail(`Cross-repo SKU parity mismatch: ${sku} missing from HEAV3NS-SERVER/src/domain/iap.rs`);
    }
  }
  serverParityNote = `7/7 SKUs matched`;
}

// 6. Verify web/dist embedded payload size budget (< 180 MB full / < 15 MB lean R2 CDN mode)
const distDir = path.join(ROOT, "web/dist");
let distReport = "web/dist not built yet";
if (fs.existsSync(distDir)) {
  const { total, files } = walkBytes(distDir);
  const mb = (total / (1024 * 1024)).toFixed(2);
  const leanManifestPath = path.join(distDir, "asset-cdn-manifest.json");
  const isLean = fs.existsSync(leanManifestPath);
  const maxBytes = isLean ? 15 * 1024 * 1024 : MAX_EMBEDDED_DIST_BYTES;
  if (total > maxBytes) {
    fail(
      `web/dist size ${mb} MB exceeds ${isLean ? "lean R2 mobile cap (15 MB)" : `mobile embedded cap (${(MAX_EMBEDDED_DIST_BYTES / (1024 * 1024)).toFixed(0)} MB)`}`
    );
  }
  if (isLean) {
    const lm = JSON.parse(fs.readFileSync(leanManifestPath, "utf8"));
    distReport = `${mb} MB across ${files} files [LEAN R2 MODE: ${lm.offloadedFiles} files / ${lm.prunedMegabytes} MB offloaded to ${lm.cdnBase}]`;
  } else {
    distReport = `${mb} MB across ${files} files (< 180 MB budget / 200 MB store cap)`;
  }

  // 7. Fail-closed critical boot artifact verification (prevents WASM-less or broken web/dist deploys)
  for (const requiredRel of ["index.html", "version.json", "wasm/elsword_client_core.wasm"]) {
    const full = path.join(distDir, requiredRel);
    if (!fs.existsSync(full)) {
      fail(`web/dist missing critical boot artifact: ${requiredRel}`);
    }
  }
  const wasmPath = path.join(distDir, "wasm/elsword_client_core.wasm");
  const wasmBytes = fs.readFileSync(wasmPath);
  const hasWasmMagic =
    wasmBytes.byteLength >= 16 * 1024 &&
    wasmBytes[0] === 0x00 &&
    wasmBytes[1] === 0x61 &&
    wasmBytes[2] === 0x73 &&
    wasmBytes[3] === 0x6d;
  if (!hasWasmMagic) {
    fail(
      `web/dist/wasm/elsword_client_core.wasm is invalid (size=${wasmBytes.byteLength}, magic=${wasmBytes.subarray(0, 4).toString("hex")})`
    );
  }
}

if (process.argv.includes("--sync")) {
  const hasNative = fs.existsSync(path.join(ROOT, "ios")) || fs.existsSync(path.join(ROOT, "android"));
  if (!hasNative) {
    console.log("[mobile-package] Native ios/android shells not initialized yet. Run `npx cap add ios && npx cap add android` first.");
  } else {
    execSync("npx cap sync", { cwd: ROOT, stdio: "inherit" });
  }
}

console.log(
  `mobile-package PASS: iOS StoreKit 2 + PrivacyInfo + Android Billing v7 (targetSdk 35) verified | SKUs: ${EXPECTED_SKUS.length} (${serverParityNote}) | dist: ${distReport}`
);
