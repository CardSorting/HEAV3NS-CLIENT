import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

import {
  OFFLOADED_PUBLIC_DIRS,
  resolveCdnAssetUrl,
  setRuntimeAssetCdnBase,
} from "../src/net/cdnAssetUrl.ts";
import { PlatformBillingBridge } from "../src/net/iapBridge.ts";
import { OnlineServiceClient } from "../src/net/onlineServiceClient.ts";
import { TitleAuthModalController } from "../src/ui/titleAuthModal.ts";
import { TopUpModalController, buildLootBoxOddsSummary } from "../src/ui/topUpModal.ts";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const WEB_DIR = path.resolve(__dirname, "..");
const REPO_ROOT = path.resolve(WEB_DIR, "..");

const EXPECTED_SKUS = [
  "com.heav3ns.pass.astral_blessing_30d",
  "com.heav3ns.kc.pack_60",
  "com.heav3ns.kc.pack_300",
  "com.heav3ns.kc.pack_980",
  "com.heav3ns.kc.pack_1980",
  "com.heav3ns.kc.pack_3280",
  "com.heav3ns.kc.pack_6480",
];

function makeJsonResponse(status, body) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

test("PlatformBillingBridge iOS StoreKit 2 calls finishTransaction strictly after 200 OK finish_allowed", async () => {
  const finishedIds = [];
  let serverShouldFail = false;

  const mockFetch = async (input, init) => {
    const url = String(input);
    if (url.endsWith("/v1/iap/apple/verify")) {
      if (serverShouldFail) {
        return makeJsonResponse(503, { error: { code: "unavailable", message: "db busy" } });
      }
      return makeJsonResponse(200, {
        ok: true,
        finish_allowed: true,
        total_kching_granted: 1960,
        kching_balance: 6960,
        blessing_expires_at_ms: null,
      });
    }
    if (url.endsWith("/v1/iap/restore")) {
      const body = JSON.parse(String(init?.body ?? "{}"));
      assert.equal(body.receipts.length, 1);
      assert.equal(body.receipts[0].platform, "apple");
      return makeJsonResponse(200, {
        ok: true,
        restored_count: 1,
        kching_balance: 6960,
        astrals: 3200,
      });
    }
    return makeJsonResponse(404, {});
  };

  const online = new OnlineServiceClient("http://localhost:8080", mockFetch);
  online.setToken("tok_ios_1");
  online.account = { account_id: "acc-ios-1", user_uid: 10, username: "ios_hero" };

  const nativePlugin = {
    fetchProducts: async ({ productIds }) => ({
      products: productIds.map((id) => ({
        productId: id,
        displayPrice: "¥1,500",
        currencyCode: "JPY",
      })),
    }),
    purchase: async ({ productId }) => ({
      platform: "apple",
      status: "purchased",
      productId,
      transactionId: "2000000123456",
      signedTransactionInfo: "hdr.payload.sig",
    }),
    finishTransaction: async ({ transactionId }) => {
      finishedIds.push(transactionId);
    },
    queryRestorablePurchases: async () => ({
      receipts: [{ platform: "apple", signed_transaction_info: "hdr.restored.sig" }],
    }),
  };

  const bridge = new PlatformBillingBridge(online, {
    platform: "ios",
    nativePlugin,
  });

  await bridge.hydrateLocalizedPrices([
    {
      product_id: "com.heav3ns.kc.pack_980",
      kind: "consumable",
      title: "980 K-Ching Coffer",
      subtitle: "",
      display_price_usd: "$14.99",
      base_kching: 980,
      effective_bonus_kching: 980,
      total_kching: 1960,
      first_time_bonus_available: true,
      blessing_days: 0,
    },
  ]);
  assert.equal(bridge.getDisplayPrice("com.heav3ns.kc.pack_980", "$14.99"), "¥1,500");

  // 1. Server transient failure MUST NOT call finishTransaction (prevents lost money!)
  serverShouldFail = true;
  const failedRes = await bridge.purchaseProduct("com.heav3ns.kc.pack_980");
  assert.equal(failedRes.ok, false);
  assert.equal(finishedIds.length, 0);

  // 2. Server 200 OK with finish_allowed: true MUST finish the StoreKit 2 transaction
  serverShouldFail = false;
  const okRes = await bridge.purchaseProduct("com.heav3ns.kc.pack_980");
  assert.equal(okRes.ok, true);
  assert.equal(okRes.total_kching_granted, 1960);
  assert.deepEqual(finishedIds, ["2000000123456"]);

  // 3. Restore Purchases reconciles native StoreKit entitlements cleanly
  const restoreRes = await bridge.restorePurchases();
  assert.equal(restoreRes.ok, true);
  assert.equal(restoreRes.restored_count, 1);
});

test("PlatformBillingBridge Android Play Billing v7 handles PENDING & PURCHASED without client consume", async () => {
  const mockFetch = async (input) => {
    const url = String(input);
    if (url.endsWith("/v1/iap/google/verify")) {
      return makeJsonResponse(200, {
        ok: true,
        finish_allowed: true,
        total_kching_granted: 300,
        kching_balance: 5300,
      });
    }
    return makeJsonResponse(404, {});
  };

  const online = new OnlineServiceClient("http://localhost:8080", mockFetch);
  online.setToken("tok_android_1");
  online.account = { account_id: "acc-and-1", user_uid: 11, username: "droid_hero" };

  let nextStatus = "pending";
  const bridge = new PlatformBillingBridge(online, {
    platform: "android",
    nativePlugin: {
      fetchProducts: async () => ({ products: [] }),
      purchase: async ({ productId }) => ({
        platform: "google",
        status: nextStatus,
        packageName: "com.heav3ns.app",
        productId,
        purchaseToken: "gp_live_token_abcdef123456",
        orderId: "GPA.1111-2222-3333-44444",
      }),
      queryRestorablePurchases: async () => ({ receipts: [] }),
    },
  });

  const pendingRes = await bridge.purchaseProduct("com.heav3ns.kc.pack_300");
  assert.equal(pendingRes.ok, true);
  assert.equal(pendingRes.pending, true);
  assert.equal(pendingRes.finish_allowed, false);

  nextStatus = "purchased";
  const okRes = await bridge.purchaseProduct("com.heav3ns.kc.pack_300");
  assert.equal(okRes.ok, true);
  assert.equal(okRes.total_kching_granted, 300);
});

test("TopUpModalController exposes Apple 3.1.1(a) Drop Rates, IAP top-up & atomic 1:1 K-Ching -> Astrals", async () => {
  const odds = buildLootBoxOddsSummary();
  assert.equal(odds.length, 5);
  for (const row of odds) {
    assert.ok(row.ssrBasePct.endsWith("%"));
    assert.ok(row.ssrConsolidatedPct.endsWith("%"));
    assert.ok(row.hardPity >= 50);
  }

  let balance = 1000;
  let astrals = 3200;
  const mockFetch = async (input, init) => {
    const url = String(input);
    if (url.endsWith("/v1/iap/catalog")) {
      return makeJsonResponse(200, {
        ok: true,
        wallet: { kching_balance: balance, astrals, blessing_expires_at_ms: null },
        products: [
          {
            product_id: "com.heav3ns.kc.pack_980",
            kind: "consumable",
            title: "980 K-Ching Coffer",
            subtitle: "980 K-Ching + Bonus",
            display_price_usd: "$14.99",
            base_kching: 980,
            effective_bonus_kching: 980,
            total_kching: 1960,
            first_time_bonus_available: true,
            blessing_days: 0,
          },
        ],
      });
    }
    if (url.endsWith("/v1/iap/sandbox/verify")) {
      balance += 1960;
      return makeJsonResponse(200, {
        ok: true,
        finish_allowed: true,
        total_kching_granted: 1960,
        kching_balance: balance,
        blessing_expires_at_ms: null,
      });
    }
    if (url.endsWith("/v1/economy/convert-kc")) {
      const body = JSON.parse(String(init?.body ?? "{}"));
      balance -= body.amount_kc;
      astrals += body.amount_kc;
      return makeJsonResponse(200, {
        ok: true,
        converted_kc: body.amount_kc,
        granted_astrals: body.amount_kc,
        kching_balance: balance,
        astrals,
      });
    }
    if (url.endsWith("/v1/iap/promo/redeem")) {
      const body = JSON.parse(String(init?.body ?? "{}"));
      if (body.code === "ASTRALWELCOME") {
        balance += 500;
        astrals += 160;
        return makeJsonResponse(200, {
          ok: true,
          code: "ASTRALWELCOME",
          title: "Astralyn Welcome Gift",
          kching_granted: 500,
          astrals_granted: 160,
          blessing_days_granted: 0,
          kching_balance: balance,
          astrals,
          blessing_expires_at_ms: null,
          redeemed_at: "2026-12-24T00:00:00Z",
        });
      }
      return makeJsonResponse(404, {
        ok: false,
        error: { code: "not_found", message: "Promo code not found." },
      });
    }
    return makeJsonResponse(404, {});
  };

  const online = new OnlineServiceClient("http://localhost:8080", mockFetch);
  online.setToken("tok_test_topup");
  online.account = { account_id: "acc-top-1", user_uid: 12, username: "topup_hero" };

  const updates = [];
  const billing = new PlatformBillingBridge(online, { platform: "web" });
  const modal = new TopUpModalController(null, online, billing, {
    onBalanceUpdated: (u) => updates.push(u),
  });

  await modal.open("store");
  assert.equal(modal.getSnapshot().productsCount, 1);

  // Preview confirmation step opens & cancels cleanly without charging
  modal.openPurchasePreview("com.heav3ns.kc.pack_980");
  assert.equal(modal.getSnapshot().pendingConfirmProductId, "com.heav3ns.kc.pack_980");
  modal.cancelPurchasePreview();
  assert.equal(modal.getSnapshot().pendingConfirmProductId, null);

  const buy = await modal.buyProduct("com.heav3ns.kc.pack_980");
  assert.equal(buy.ok, true);
  assert.equal(modal.getSnapshot().kchingBalance, 2960);

  // Custom convert amount clamps cleanly to available K-Ching balance
  modal.setConvertAmount(999999);
  assert.equal(modal.getSnapshot().convertAmount, 2960);
  modal.setConvertAmount(1600);
  assert.equal(modal.getSnapshot().convertAmount, 1600);

  const conv = await modal.convertKc(1600);
  assert.equal(conv.ok, true);
  assert.equal(modal.getSnapshot().kchingBalance, 1360);
  assert.equal(modal.getSnapshot().astrals, 4800);
  assert.equal(updates.length, 2);

  // Over-budget conversion is cleanly rejected before network call
  const over = await modal.convertKc(5000);
  assert.equal(over.ok, false);

  // Promo Codes tab: client-side validation, valid redemption credit, and server error handling
  modal.setTab("promo");
  assert.equal(modal.getSnapshot().tab, "promo");

  const emptyPromo = await modal.redeemPromoCode("   ");
  assert.equal(emptyPromo.ok, false);

  const invalidCharsPromo = await modal.redeemPromoCode("BAD CODE!!");
  assert.equal(invalidCharsPromo.ok, false);

  modal.setPromoCodeInput("  astralwelcome ");
  const promoOk = await modal.redeemPromoCode();
  assert.equal(promoOk.ok, true);
  assert.equal(promoOk.kching_granted, 500);
  assert.equal(promoOk.astrals_granted, 160);
  assert.equal(modal.getSnapshot().kchingBalance, 1860);
  assert.equal(modal.getSnapshot().astrals, 4960);
  assert.equal(modal.getSnapshot().promoHistoryCount, 1);
  assert.equal(modal.getSnapshot().promoCodeInput, "");
  assert.equal(updates.length, 3);

  const unknownPromo = await modal.redeemPromoCode("UNKNOWN999");
  assert.equal(unknownPromo.ok, false);
  assert.equal(modal.getSnapshot().kchingBalance, 1860);
  modal.dispose();

  // Verify full-width CSS shell (no cramped 520px sheet) & Promo Codes tab styles
  const css = fs.readFileSync(path.join(WEB_DIR, "src/ui/elswordHud.css"), "utf8");
  assert.ok(css.includes("width: min(96vw, 1140px);"), "Treasury modal must use full-width responsive shell");
  assert.ok(css.includes(".tu-packs-grid"), "Treasury modal must render 3x2 crystal pack showcase grid");
  assert.ok(css.includes(".tu-confirm-card"), "Treasury modal must include purchase confirmation overlay");
  assert.ok(css.includes(".tu-promo-layout"), "Treasury modal must include Promo Codes tab layout");
  assert.ok(css.includes(".tu-promo-input"), "Treasury modal must style the promo code input");

  const throwingBridge = new PlatformBillingBridge(online, {
    platform: "ios",
    nativePlugin: {
      fetchProducts: async () => ({ products: [] }),
      purchase: async () => {
        throw new Error("StoreKit user cancelled");
      },
      queryRestorablePurchases: async () => ({ receipts: [] }),
    },
  });
  const cancelledRes = await throwingBridge.purchaseProduct("com.heav3ns.kc.pack_980");
  assert.equal(cancelledRes.ok, false);
  assert.equal(cancelledRes.error, "Purchase cancelled.");
});

test("TitleAuthModalController enforces Apple 5.1.1(v) exact-username confirmation before Account Deletion", async () => {
  const deleted = [];
  const modal = new TitleAuthModalController(null, {
    onSignIn: async () => ({ ok: false }),
    onSignUp: async () => ({ ok: false }),
    onSignOut: async () => undefined,
    onContinueOffline: () => undefined,
    onAuthenticatedProceed: () => undefined,
    onDeleteAccount: async (username) => {
      deleted.push(username);
      return { ok: true };
    },
  });

  modal.setSessionState({ account_id: "acc-del-1", user_uid: 77, username: "vael_delete" }, 3, true);

  const bad = await modal.submitDeleteAccount("wrong_user");
  assert.equal(bad.ok, false);
  assert.equal(deleted.length, 0);

  const ok = await modal.submitDeleteAccount("vael_delete");
  assert.equal(ok.ok, true);
  assert.deepEqual(deleted, ["vael_delete"]);
  assert.equal(modal.getSnapshot().account, null);
  assert.equal(modal.getSnapshot().mode, "signin");
  modal.dispose();
});

test("Mobile Packaging artifacts (Capacitor, StoreKit 2, PrivacyInfo, Play Billing v7) satisfy store compliance", () => {
  const capCfg = fs.readFileSync(path.join(REPO_ROOT, "capacitor.config.ts"), "utf8");
  assert.match(capCfg, /appId:\s*"com\.heav3ns\.app"/);
  assert.match(capCfg, /webDir:\s*"web\/dist"/);
  assert.ok(capCfg.includes("play.onjoysword.top"));
  assert.ok(capCfg.includes("*.onjoysword.top"));

  const wranglerToml = fs.readFileSync(path.join(REPO_ROOT, "wrangler.toml"), "utf8");
  assert.ok(wranglerToml.includes('name = "heav3ns-client"'));
  assert.ok(wranglerToml.includes("workers_dev = false"));
  assert.ok(wranglerToml.includes('pattern = "play.onjoysword.top"'));
  assert.ok(wranglerToml.includes("custom_domain = true"));
  assert.ok(wranglerToml.includes('service = "heav3ns-edge-fabric"'));

  const envProd = fs.readFileSync(path.join(REPO_ROOT, "web/.env.production"), "utf8");
  assert.ok(envProd.includes("VITE_HEAV3NS_API_BASE=https://play.onjoysword.top"));
  assert.ok(envProd.includes("VITE_HEAV3NS_ASSET_CDN_BASE=https://play.onjoysword.top/v1/assets"));

  const storekit = JSON.parse(
    fs.readFileSync(path.join(REPO_ROOT, "mobile/ios/HeavensProducts.storekit"), "utf8")
  );
  const skus = [
    ...(storekit.nonRenewingSubscriptions ?? []).map((p) => p.productID),
    ...(storekit.products ?? []).map((p) => p.productID),
  ];
  assert.deepEqual(skus.sort(), [...EXPECTED_SKUS].sort());

  const swiftPlugin = fs.readFileSync(
    path.join(REPO_ROOT, "mobile/ios/HeavensBillingPlugin.swift"),
    "utf8"
  );
  assert.ok(swiftPlugin.includes("Transaction.updates"));
  assert.ok(swiftPlugin.includes("jwsRepresentation"));
  const purchaseBody = swiftPlugin.split("@objc func purchase")[1].split("@objc func finishTransaction")[0];
  assert.equal(purchaseBody.includes(".finish()"), false, "StoreKit 2 purchase() must never finish before server verify");

  const privacyManifest = fs.readFileSync(
    path.join(REPO_ROOT, "mobile/ios/PrivacyInfo.xcprivacy"),
    "utf8"
  );
  assert.ok(privacyManifest.includes("NSPrivacyAccessedAPICategoryUserDefaults"));
  assert.ok(privacyManifest.includes("CA92.1"));

  const kotlinPlugin = fs.readFileSync(
    path.join(REPO_ROOT, "mobile/android/HeavensBillingPlugin.kt"),
    "utf8"
  );
  assert.ok(kotlinPlugin.includes("BillingClient.newBuilder"));
  assert.ok(kotlinPlugin.includes("setObfuscatedAccountId"));
  assert.equal(kotlinPlugin.includes("consumeAsync("), false, "Android plugin must not consume locally");

  const gradle = fs.readFileSync(
    path.join(REPO_ROOT, "mobile/android/build.gradle.snippet"),
    "utf8"
  );
  assert.ok(gradle.includes("targetSdk 35"));
  assert.ok(gradle.includes("minSdk 26"));
  assert.ok(gradle.includes("com.android.billingclient:billing-ktx:7."));
});

test("cdnAssetUrl offloads heavy media folders to Cloudflare R2 while preserving Frame-0 icons & title art locally", () => {
  setRuntimeAssetCdnBase(null);
  assert.equal(resolveCdnAssetUrl("/audio/bgm/ruben_village.mp3"), "/audio/bgm/ruben_village.mp3");
  assert.equal(resolveCdnAssetUrl("/title/title_daylight_campus.webp"), "/title/title_daylight_campus.webp");

  const cdn = "https://play.onjoysword.top/v1/assets";
  setRuntimeAssetCdnBase(cdn);
  try {
    assert.equal(
      resolveCdnAssetUrl("/audio/bgm/ruben_village.mp3"),
      `${cdn}/public/audio/bgm/ruben_village.mp3`
    );
    assert.equal(
      resolveCdnAssetUrl("/gacha/wish_ch1_starlight.mp4"),
      `${cdn}/public/gacha/wish_ch1_starlight.mp4`
    );
    assert.equal(
      resolveCdnAssetUrl("/dungeons/maps/continent_elrios.webp"),
      `${cdn}/public/dungeons/maps/continent_elrios.webp`
    );
    assert.equal(
      resolveCdnAssetUrl("/staging/assets/worlds_manifest.json"),
      `${cdn}/worlds_manifest.json`
    );
    // Frame-0 boot essentials remain bundled locally!
    assert.equal(resolveCdnAssetUrl("/title/title_daylight_campus.webp"), "/title/title_daylight_campus.webp");
    assert.equal(resolveCdnAssetUrl("/icons/apple-touch-icon.png"), "/icons/apple-touch-icon.png");
    assert.ok(OFFLOADED_PUBLIC_DIRS.includes("audio"));
    assert.ok(OFFLOADED_PUBLIC_DIRS.includes("gacha"));
  } finally {
    setRuntimeAssetCdnBase(null);
  }
});
