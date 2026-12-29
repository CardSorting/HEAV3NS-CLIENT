/**
 * Automated Node unit tests for the Factory-Pattern Elsword Cash Shop:
 *   - `CashShopItemFactory` category-to-archetype dispatch across all 23 KOG categories
 *   - Custom per-product factory override extensibility
 *   - `CashShopState` wallet accounting, cart checkout, gifting, wishlist, and Cash Locker -> Bag claim
 *   - Verified directly against the real extracted `staging/assets/cashshop_manifest.json` (185 items)
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { createDefaultCashShopFactory } from "../src/cashshop/cashShopFactory.ts";
import { BOUTIQUE_PILLARS, CashShopState } from "../src/cashshop/cashShopState.ts";

const MANIFEST_PATH = path.resolve(
  import.meta.dirname,
  "../../staging/assets/cashshop_manifest.json"
);

function loadManifest() {
  return JSON.parse(fs.readFileSync(MANIFEST_PATH, "utf8"));
}

test("CashShopItemFactory instantiates all 6 archetypes across 23 KOG categories and supports overrides", () => {
  const manifest = loadManifest();
  const factory = createDefaultCashShopFactory();

  assert.ok(factory.getRegisteredCategories().length >= 23);
  const catalog = factory.createCatalog(manifest, "/staging/assets");
  assert.equal(catalog.items.length, manifest.product_count);
  assert.ok(catalog.countsByArchetype.costume > 0);
  assert.ok(catalog.countsByArchetype.accessory > 0);
  assert.ok(catalog.countsByArchetype.consumable > 0);
  assert.ok(catalog.countsByArchetype.setup > 0);
  assert.ok(catalog.countsByArchetype.package > 0);
  assert.ok(catalog.countsByArchetype.summon > 0);

  // Verify custom product override works cleanly through the Factory
  const sampleSpec = manifest.products[0];
  factory.registerProductOverride(sampleSpec.productId, () => ({
    archetype: "setup",
    badgeLabel: "VIP OVERRIDE",
    deliveryHint: "Custom test override",
    buildClaimDeliveries: () => [
      {
        id: "override_item",
        productId: sampleSpec.productId,
        tab: "special",
        name: "VIP Override",
        icon: "/staging/assets/ui/menu_shop.png",
        qty: 1,
        desc: "Custom handler",
      },
    ],
  }));
  const overridden = factory.createProduct(sampleSpec, "/staging/assets");
  assert.equal(overridden.handler.badgeLabel, "VIP OVERRIDE");
});

test("CashShopState enforces K-Ching balance, cart checkout, gifting, and Factory-backed Cash Locker claim", () => {
  const manifest = loadManifest();
  const factory = createDefaultCashShopFactory();
  const st = new CashShopState(manifest, factory, "/staging/assets");

  const defaultBal = manifest.default_kching_balance || 100_000;
  assert.equal(st.balance, defaultBal);
  const fashionItem = st.items.find((i) => i.handler.archetype === "costume");
  const pkgItem = st.items.find((i) => i.handler.archetype === "package");
  const accItem = st.items.find((i) => i.handler.archetype === "accessory");
  assert.ok(fashionItem && pkgItem && accItem);
  // Consumables ("usable"), setup tickets, and Pet Care (cat 62) are strictly filtered out!
  assert.equal(
    st.items.filter(
      (i) =>
        i.handler.archetype === "consumable" ||
        i.handler.archetype === "setup" ||
        i.spec.mainTab === "usable" ||
        i.spec.mainTab === "setup" ||
        i.spec.categoryNo === 62
    ).length,
    0,
    "CashShopState must filter out all consumable/usable/setup/pet-care items"
  );
  assert.equal(st.countsByArchetype.consumable, 0);
  assert.equal(st.countsByArchetype.setup, 0);

  // 1. Direct Buy -> deducts K-Ching and places order in Cash Locker
  const buyRes = st.buyNow(fashionItem.spec.productNo, 2);
  assert.equal(buyRes.ok, true);
  assert.equal(st.balance, defaultBal - fashionItem.spec.salePrice * 2);
  assert.equal(st.getUnclaimedLockerCount(), 1);

  // 2. Claim from Cash Locker -> invokes CostumeItemHandler -> delivers to "equip" tab
  const claimRes = st.claimLockerEntry(buyRes.entries[0].entryId);
  assert.equal(claimRes.ok, true);
  assert.equal(claimRes.deliveredItems?.length, 1);
  assert.equal(claimRes.deliveredItems?.[0].tab, "equip");
  assert.equal(claimRes.deliveredItems?.[0].qty, 2 * fashionItem.spec.quantity);
  assert.equal(st.getUnclaimedLockerCount(), 0);

  // 3. Double-claim guard
  const dupClaim = st.claimLockerEntry(buyRes.entries[0].entryId);
  assert.equal(dupClaim.ok, false);

  // 4. Add Package + Accessory to Cart & atomic checkout -> Claim All unpacks bundle cleanly
  st.addToCart(pkgItem.spec.productNo, 1);
  st.addToCart(accItem.spec.productNo, 1);
  assert.equal(st.getCartCount(), 2);
  const cartTotal = st.getCartTotal();
  const balBeforeCart = st.balance;
  const coRes = st.checkoutCart();
  assert.equal(coRes.ok, true);
  assert.equal(st.balance, balBeforeCart - cartTotal);
  assert.equal(st.getCartCount(), 0);
  assert.equal(st.getUnclaimedLockerCount(), 2);

  const allClaims = st.claimAllLocker();
  assert.equal(allClaims.length, 2);
  assert.ok(allClaims.every((r) => r.ok && (r.deliveredItems?.length ?? 0) >= 1));

  // 5. Gifting validation & insufficient K-Ching guard
  assert.equal(st.giftProduct(accItem.spec.productNo, "   ").ok, false);
  const giftOk = st.giftProduct(accItem.spec.productNo, "Aisha");
  assert.equal(giftOk.ok, true);

  st.balance = 10;
  const broke = st.buyNow(fashionItem.spec.productNo, 1);
  assert.equal(broke.ok, false);
});

test("CashShopState supports all 8 heroes, hero filtering, pagination, package unpacking, and 3D Try-On", () => {
  const manifest = loadManifest();
  assert.equal(manifest.schema_version, 2);
  const st = new CashShopState(manifest, createDefaultCashShopFactory(), "/staging/assets");

  for (const heroId of ["elsword", "aisha", "rena", "raven", "eve", "chung", "ara", "elesis"]) {
    st.setActiveHero(heroId);
    st.setHeroFilter("active");
    st.setTab("fashion");
    const page1 = st.queryPage();
    assert.ok(page1.total >= 50, `Expected >= 50 Fashion items for ${heroId}, got ${page1.total}`);
    assert.ok(page1.items.length <= st.pageSize);
    assert.ok(page1.items.every((it) => st.getItemHeroId(it) === heroId));

    // Try-On preview works on active hero's fashion item
    const first = page1.items[0];
    const prev = st.buildPreviewOverlay(first.spec.productNo);
    assert.ok(prev && Object.keys(prev).length >= 1, `Try-On preview must resolve for ${heroId}`);

    // Costume Package unpacking preserves per-piece equipPos, heroId, and own icon
    st.setTab("package");
    const pkgs = st.queryVisibleItems();
    assert.ok(pkgs.length >= 1, `Expected >= 1 Costume Package for ${heroId}`);
    const pkgPreview = st.buildPreviewOverlay(pkgs[0].spec.productNo);
    assert.ok(pkgPreview && Object.keys(pkgPreview).length >= 2, `Package Try-On for ${heroId} must populate multiple slots`);
  }

  // Cross-hero Try-On guard: while activeHero is elesis, cannot try on an elsword-only item
  st.setActiveHero("elesis");
  const elsOnly = st.items.find((i) => st.getItemHeroId(i) === "elsword" && i.handler.archetype === "costume");
  assert.ok(elsOnly);
  assert.equal(st.buildPreviewOverlay(elsOnly.spec.productNo), null);

  // Regression pins: zero placeholder "recovered " package names & Alps packages aligned to true heroId
  const ugly = manifest.products.filter((p) => p.name.toLowerCase().startsWith("recovered "));
  assert.equal(ugly.length, 0, "Zero placeholder 'recovered ...' package names allowed in Cash Shop");

  const ravenAlps = manifest.products.find((p) => p.productNo === 239230);
  const eveAlps = manifest.products.find((p) => p.productNo === 239240);
  if (ravenAlps) assert.equal(ravenAlps.heroId, "raven");
  if (eveAlps) assert.equal(eveAlps.heroId, "eve");
});

test("Gacha Dress-Up Boutique shelves, rarity tiers, spotlight banner, and multi-slot Fitting Room work end-to-end", () => {
  const manifest = loadManifest();
  const st = new CashShopState(manifest, createDefaultCashShopFactory(), "/staging/assets");
  st.setActiveHero("aisha");
  st.setHeroFilter("active");

  // 1. Spotlight banner returns an SSR Featured Set or FX item for Aisha
  const banner = st.getFeaturedBannerItem();
  assert.ok(banner, "Active hero must have a Featured Spotlight Banner item");
  assert.equal(st.getItemRarityTier(banner), "ssr");

  // 2. Iconic Dress-Up shelves filter directly to Weapon, Hair, Top, Sets without hunting tabs
  st.setBoutiqueShelf("hair");
  const hairItem = st.queryPage().items[0];
  assert.ok(hairItem && hairItem.spec.categoryNo === 14);

  st.setBoutiqueShelf("top");
  const topItem = st.queryPage().items[0];
  assert.ok(topItem && topItem.spec.categoryNo === 12);

  st.setBoutiqueShelf("weapon");
  const wepItem = st.queryPage().items[0];
  assert.ok(wepItem && wepItem.spec.categoryNo === 11);

  // 3. Multi-slot mix-and-match Fitting Room combines Hair + Top + Weapon simultaneously!
  const r1 = st.toggleFittingRoomProduct(hairItem.spec.productNo);
  assert.equal(r1.ok, true);
  assert.equal(r1.action, "added");
  const r2 = st.toggleFittingRoomProduct(topItem.spec.productNo);
  assert.equal(r2.ok, true);
  const r3 = st.toggleFittingRoomProduct(wepItem.spec.productNo);
  assert.equal(r3.ok, true);

  const summary = st.getFittingRoomSummary();
  assert.equal(summary.slots.length, 3);
  assert.ok(summary.overlay?.costume_hair && summary.overlay?.costume_top && summary.overlay?.costume_weapon);
  assert.equal(
    summary.totalCost,
    hairItem.spec.salePrice + topItem.spec.salePrice + wepItem.spec.salePrice
  );

  // 4. Tapping an already-worn piece toggles it off cleanly
  const rOff = st.toggleFittingRoomProduct(hairItem.spec.productNo);
  assert.equal(rOff.action, "removed");
  assert.equal(st.getFittingRoomSummary().slots.length, 2);

  // 5. Trying on a Full Costume Package charges only the single package price (not N× price!)
  st.setBoutiqueShelf("sets");
  const setItem = st.queryPage().items[0];
  assert.ok(setItem && setItem.handler.archetype === "package");
  st.clearFittingRoom();
  const rSet = st.toggleFittingRoomProduct(setItem.spec.productNo);
  assert.equal(rSet.ok, true);
  assert.ok(rSet.summary.slots.length >= 4);
  assert.equal(rSet.summary.uniqueProductNos.length, 1);
  assert.equal(rSet.summary.totalCost, setItem.spec.salePrice);

  // 6. Atomic 1-tap Buy & Equip Look purchases & clears Fitting Room
  const balBefore = st.balance;
  const buyLook = st.buyAndClaimFittingRoom();
  assert.equal(buyLook.ok, true);
  assert.equal(st.balance, balBefore - setItem.spec.salePrice);
  assert.ok((buyLook.deliveredItems?.length ?? 0) >= 4);
  assert.equal(st.getFittingRoomSummary().slots.length, 0);

  // 7. 3-Pillar Navigation (Showcase / Dress-Up / Pets & Mounts), 2-Column Grid CSS, Banner Carousel, FX Quick Filter & Style Me!
  assert.deepEqual(
    BOUTIQUE_PILLARS.map((p) => p.id),
    ["showcase", "dressup", "companions"],
    "Cash Shop must expose 3 pillars: Showcase, Dress-Up, and Pets & Mounts"
  );
  const hudCss = fs.readFileSync(
    path.resolve(import.meta.dirname, "../src/ui/elswordHud.css"),
    "utf8"
  );
  const gridRules = [...hudCss.matchAll(/\.cs-gacha-grid\s*\{[^}]*\}/g)].map((m) => m[0]);
  assert.ok(gridRules.length >= 2, "Expected .cs-gacha-grid rules in elswordHud.css");
  for (const rule of gridRules) {
    assert.ok(
      !rule.includes("repeat(3"),
      `Cash Shop .cs-gacha-grid must NEVER use 3 columns: ${rule}`
    );
  }
  assert.ok(
    gridRules.some((r) => r.includes("repeat(2, minmax(0, 1fr))")),
    "Cash Shop .cs-gacha-grid must use 2 columns (2 pillars)"
  );

  // 8. Premium Item Mall Pets (82) & Riding Mounts (26) under the Pets & Mounts pillar
  st.setBoutiquePillar("companions");
  assert.equal(st.activeShelf, "pets");
  const mallPets = st.queryVisibleItems();
  assert.equal(mallPets.length, 82, "Item Mall Pets shelf must expose all 82 premium 3D pets");
  assert.ok(mallPets.every((it) => it.spec.companionKind === "pet" && Boolean(it.spec.companionId)));

  st.setCompanionCategoryFilter("Mythic");
  assert.equal(st.queryVisibleItems().length, 19, "Mythic pet filter in Item Mall must match 19 pets");

  st.setBoutiqueShelf("mounts");
  const mallMounts = st.queryVisibleItems();
  assert.equal(mallMounts.length, 26, "Item Mall Mounts shelf must expose all 26 premium 3D mounts");
  assert.ok(mallMounts.every((it) => it.spec.companionKind === "mount" && it.spec.salePrice === 4800));

  // Deep-link focusCompanionProduct jumps straight to exact pet/mount & buyAndClaimNow delivers companion unlock metadata
  const mihoProd = st.focusCompanionProduct("pet", "silverfox_miho");
  assert.ok(mihoProd && st.selectedProductNo === mihoProd.spec.productNo);
  const buyMiho = st.buyAndClaimNow(mihoProd.spec.productNo, 1);
  assert.equal(buyMiho.ok, true);
  assert.equal(buyMiho.deliveredItems?.[0]?.companionKind, "pet");
  assert.equal(buyMiho.deliveredItems?.[0]?.companionId, "silverfox_miho");
  st.setBoutiquePillar("showcase");
  assert.ok(st.getSpotlightBanners(3).length >= 2, "Spotlight Carousel must return multiple distinct SSR sets");

  st.setQuickFilter("fx");
  const fxItems = st.queryVisibleItems();
  assert.ok(fxItems.length >= 10, `FX Glow quick filter must surface >= 10 glowing/hyper items, got ${fxItems.length}`);
  assert.ok(fxItems.every((i) => Boolean(i.spec.hasSpecialFx)));
  st.setQuickFilter("all");

  const styled = st.applyRandomStyleForActiveHero(7);
  assert.equal(styled.ok, true);
  assert.ok(styled.summary.slots.length >= 4);
  assert.equal(st.hasFittingInShelf("sets"), true);

  // 8. Quick Rarity & Wishlist Filter Chips + Accurate Back Accessory Labels
  st.setBoutiquePillar("dressup");
  st.setBoutiqueShelf("acc");
  const backAccs = st.queryVisibleItems().filter((i) => i.spec.equipPos === "EP_AC_BODY");
  assert.ok(backAccs.length > 0, "Aisha should have Back accessories");
  assert.ok(
    backAccs.every((i) => i.spec.categoryLabel === "Back"),
    "All EP_AC_BODY wing/cape accessories must be labeled 'Back', never 'Face'"
  );

  st.setQuickFilter("ssr");
  assert.ok(st.queryVisibleItems().every((i) => st.getItemRarityTier(i) === "ssr"));

  const wishTarget = backAccs[0];
  st.toggleWishlist(wishTarget.spec.productNo);
  assert.equal(st.getWishlistCount(), 1);
  st.setQuickFilter("wishlist");
  assert.deepEqual(
    st.queryVisibleItems().map((i) => i.spec.productNo),
    [wishTarget.spec.productNo]
  );

  // 9. Geometry-Derived coveredParts Invariants in gear_manifest.json (Bear Onepiece vs Captain Rudolph)
  const gearManifest = JSON.parse(
    fs.readFileSync(
      path.resolve(import.meta.dirname, "../../staging/assets/gear_manifest.json"),
      "utf8"
    )
  );
  const bearEntry = Object.values(gearManifest.items).find((e) =>
    String(e.sourceMesh || "").toLowerCase().includes("arme_int_event_bear_onepiece")
  );
  assert.ok(bearEntry, "Aisha Bear Onepiece must exist in gear_manifest");
  assert.deepEqual(
    bearEntry.coveredParts,
    ["Hair", "Hand", "Foot"],
    "Polar Bear Suit only has Hair/Hand/Foot meshes so default torso & legs MUST stay visible"
  );
  const rudolphEntry = Object.values(gearManifest.items).find((e) =>
    String(e.sourceMesh || "").toLowerCase().includes("arme_cash_upbody580")
  );
  assert.ok(rudolphEntry, "Aisha Captain Rudolph (Upbody580) must exist in gear_manifest");
  assert.deepEqual(
    rudolphEntry.coveredParts,
    ["Hair", "UpBody", "LowBody", "Hand", "Foot"],
    "Captain Rudolph full hooded suit must cover all 5 body zones including Hair"
  );

  // 10. 100%-3D Boutique Invariant + Per-Hero Tailored Meshes (`heroPaths`) + KOG Scale/Rotate (`heroScaleRotates`)
  const non3dLeaks = st.items.filter((it) =>
    it.spec.categoryNo === 51
      ? !(it.spec.packageItems?.some((c) => c.has3dMesh))
      : !it.spec.has3dMesh
  );
  assert.equal(
    non3dLeaks.length,
    0,
    `CashShopState must expose ZERO empty non-3D items (found ${non3dLeaks.length})`
  );

  const modernGlasses = gearManifest.items["209050"];
  assert.ok(modernGlasses, "Modern Glasses (209050) must be recovered in gear_manifest.json");
  assert.ok(
    Object.keys(modernGlasses.heroPaths || {}).length >= 6,
    "Modern Glasses must carry per-hero tailored GLBs in heroPaths"
  );

  const legHolster = gearManifest.items["211310"];
  assert.ok(legHolster, "Leg Holster (211310) must be recovered in gear_manifest.json");
  assert.ok(
    Object.keys(legHolster.heroPaths || {}).length >= 6,
    "Leg Holster must carry per-hero tailored GLBs in heroPaths"
  );

  const srItems = Object.values(gearManifest.items).filter(
    (e) => e.heroScaleRotates && Object.keys(e.heroScaleRotates).length > 0
  );
  assert.ok(
    srItems.length >= 100,
    `Expected >= 100 universal accessories with KOG <HERO>_ITEM_SCALE_ROTATE transforms, got ${srItems.length}`
  );
});

test("Google Flow Gacha Boutique studio assets & phased micro-batch Cash Shop icon recreation strictly omit disabled items", () => {
  const manifest = loadManifest();
  const stagingRoot = path.resolve(import.meta.dirname, "../../staging/assets");
  const remasterPath = path.join(stagingRoot, "cashshop_remaster_manifest.json");
  const batchPlanPath = path.join(stagingRoot, "cashshop_batch_plan.json");
  assert.ok(fs.existsSync(remasterPath), "cashshop_remaster_manifest.json must exist");
  assert.ok(fs.existsSync(batchPlanPath), "cashshop_batch_plan.json must exist");

  const remaster = JSON.parse(fs.readFileSync(remasterPath, "utf8"));
  const batchPlan = JSON.parse(fs.readFileSync(batchPlanPath, "utf8"));

  const st = new CashShopState(manifest, createDefaultCashShopFactory(), "/staging/assets");
  assert.equal(remaster.schema_version, 2);
  assert.equal(remaster.pipeline, "heav3ns-client/google-flow-phased-recreation");
  assert.equal(remaster.visible_product_count, st.items.length);
  assert.equal(
    remaster.omitted_disabled_count,
    manifest.products.length - st.items.length,
    "phased recreation pipeline must omit every disabled/non-3D product"
  );
  assert.equal(batchPlan.visible_product_count, st.items.length);
  assert.equal(batchPlan.omitted_disabled_count, manifest.products.length - st.items.length);
  assert.equal(remaster.missing_source_count, 0);
  assert.equal(
    remaster.completed_batches?.length,
    592,
    `Expected all 592 verified Flow micro-batches (100% Phase 1A + 1B + 2), got ${remaster.completed_batches?.length}`
  );
  assert.equal(
    remaster.remastered_icon_count,
    5313,
    `Expected all 5,313 verified Flow-recreated icons (59 Phase 1A + 120 Phase 1B + 5,134 Phase 2), got ${remaster.remastered_icon_count}`
  );

  // Verify ZERO disabled-only icons appear in the batch plan OR remaster manifest
  const visibleIconSet = new Set();
  for (const it of st.items) {
    if (it.spec.icon) visibleIconSet.add(it.spec.icon);
    for (const c of it.spec.packageItems || []) {
      if (c.has3dMesh && c.icon) visibleIconSet.add(c.icon);
    }
  }
  for (const batch of batchPlan.batches) {
    for (const entry of batch.items) {
      assert.ok(
        visibleIconSet.has(entry.icon),
        `Disabled-only icon leaked into cashshop_batch_plan.json (${batch.batch_id}): ${entry.icon}`
      );
    }
  }
  for (const [origRel, recreatedRel] of Object.entries(remaster.icons)) {
    assert.ok(
      visibleIconSet.has(origRel),
      `Disabled-only icon leaked into cashshop_remaster_manifest.json: ${origRel}`
    );
    assert.ok(
      recreatedRel.startsWith("cashshop_recreated/") && recreatedRel.endsWith(".webp"),
      `Unexpected recreated icon path: ${recreatedRel}`
    );
    const abs = path.join(stagingRoot, recreatedRel);
    assert.ok(fs.existsSync(abs), `Missing recreated WebP icon on disk: ${abs}`);
    const buf = fs.readFileSync(abs);
    assert.equal(buf.subarray(0, 4).toString("ascii"), "RIFF");
    assert.equal(buf.subarray(8, 12).toString("ascii"), "WEBP");
  }

  // Apply verified Flow-recreated manifest to CashShopState: all 5,313 verified Phase 1A/1B/2 icons
  // upgrade to cashshop_recreated/*.webp while newly recovered Phase 3 2015 items resolve to valid on-disk KOM PNGs.
  st.applyRemasterManifest(remaster);
  assert.equal(st.getRemasteredIconCount(), 5313);

  const companionItems = st.items.filter((it) => Boolean(it.spec.companionKind));
  assert.equal(companionItems.length, 108, "Expected all 108 Item Mall Pets (82) & Mounts (26)");
  for (const comp of companionItems) {
    const isRecreated = comp.iconUrl.includes("/cashshop_recreated/") && comp.iconUrl.endsWith(".webp");
    const isKomPng = comp.iconUrl.includes("/companions/icons/") && comp.iconUrl.endsWith(".png");
    assert.ok(
      isRecreated || isKomPng,
      `Expected recreated WebP or authentic KOM PNG iconUrl for ${comp.spec.name}, got ${comp.iconUrl}`
    );
  }
  const missingDiskIcon = st.items.filter((it) => {
    if (it.iconUrl.startsWith("/cashshop/pkg_")) return false;
    const rel = it.iconUrl.replace(/^\/staging\/assets\//, "");
    return !fs.existsSync(path.join(stagingRoot, rel));
  });
  assert.equal(
    missingDiskIcon.length,
    0,
    `Expected 100% of visible Cash Shop products to resolve to verified on-disk WebP or KOM PNG icons, found ${missingDiskIcon.length} missing`
  );

  // Verify all 10 Google Flow studio assets exist on disk as valid RIFF/WEBP files
  const studioDir = path.resolve(import.meta.dirname, "../public/cashshop");
  for (const name of [
    "gacha_bg_ssr.webp",
    "gacha_bg_sr.webp",
    "gacha_bg_r.webp",
    "gacha_bg_n.webp",
    "spotlight_couture.webp",
    "spotlight_companions.webp",
    "pkg_ssr_couture_box.webp",
    "pkg_sr_wardrobe_case.webp",
    "pkg_r_gift_coffer.webp",
    "boutique_emblem.webp",
  ]) {
    const abs = path.join(studioDir, name);
    assert.ok(fs.existsSync(abs), `Missing Google Flow studio asset: ${abs}`);
    const buf = fs.readFileSync(abs);
    assert.equal(buf.subarray(0, 4).toString("ascii"), "RIFF");
    assert.equal(buf.subarray(8, 12).toString("ascii"), "WEBP");
  }
});

test("CashShopState atomic purchase plans, server-settled delivery guarantee, and cloud profile hydration", () => {
  const manifest = loadManifest();
  const st = new CashShopState(manifest, createDefaultCashShopFactory(), "/staging/assets");
  st.setActiveHero("chung");
  st.setBalance(100_000);

  const chungPkg = st.items.find(
    (it) => it.handler.archetype === "package" && st.getItemHeroId(it) === "chung"
  );
  const univAcc = st.items.find(
    (it) => it.handler.archetype === "accessory" && st.getItemHeroId(it) === "all"
  );
  assert.ok(chungPkg && univAcc);

  // 1. Pre-validated fitting room purchase plan does NOT mutate balance before server commit
  st.toggleFittingRoomProduct(chungPkg.spec.productNo);
  st.toggleFittingRoomProduct(univAcc.spec.productNo);
  const plan = st.buildFittingRoomPurchasePlan();
  assert.equal(plan.ok, true);
  assert.equal(plan.lines.length, 2);
  assert.equal(plan.totalCost, chungPkg.spec.salePrice + univAcc.spec.salePrice);
  assert.equal(st.balance, 100_000, "Plan builder must not mutate balance prematurely");

  // 2. Server-settled paid-delivery guarantee: even if local balance was already updated to post-charge
  //    balance by a concurrent sync, serverSettled=true NEVER drops paid items!
  const postServerBal = 100_000 - plan.totalCost;
  st.setBalance(postServerBal);
  const settledLook = st.buyAndClaimFittingRoom(
    [
      { entry_id: "csl_srv_1", product_no: chungPkg.spec.productNo, claimed: true },
      { entry_id: "csl_srv_2", product_no: univAcc.spec.productNo, claimed: true },
    ],
    { serverSettled: true, authoritativeBalance: postServerBal }
  );
  assert.equal(settledLook.ok, true);
  assert.ok((settledLook.deliveredItems?.length ?? 0) >= 6);
  assert.equal(st.balance, postServerBal);
  assert.equal(st.isProductOwned(chungPkg.spec.productNo), true);
  assert.equal(st.isProductOwned(univAcc.spec.productNo), true);

  // 3. Cloud profile hydration restores authoritative balance, wishlist, owned items, and unclaimed locker entries
  const fresh = new CashShopState(manifest, createDefaultCashShopFactory(), "/staging/assets");
  fresh.hydrateFromCloudProfile(84_200, {
    walletKc: 84_200,
    wishlist: [chungPkg.spec.productNo],
    owned_product_nos: [chungPkg.spec.productNo, univAcc.spec.productNo],
    locker: [
      {
        entry_id: "csl_unclaimed_1",
        product_no: chungPkg.spec.productNo,
        quantity: 1,
        spent_kc: chungPkg.spec.salePrice,
        claimed: false,
        purchased_at: "2026-12-25T10:00:00Z",
      },
    ],
  });
  assert.equal(fresh.balance, 84_200);
  assert.equal(fresh.isWishlisted(chungPkg.spec.productNo), true);
  assert.equal(fresh.isProductOwned(univAcc.spec.productNo), true);
  assert.equal(fresh.getUnclaimedLockerCount(), 1);
  assert.equal(fresh.getLockerEntries()[0].serverEntryId, "csl_unclaimed_1");
});

test("Item Mall footer CSS & renderer enforce zero Companion Showcase collision, floating non-overlapping toast, and centered outfit capsule", () => {
  const hudCss = fs.readFileSync(
    path.resolve(import.meta.dirname, "../src/ui/elswordHud.css"),
    "utf8"
  );
  const rendererSrc = fs.readFileSync(
    path.resolve(import.meta.dirname, "../src/cashshop/cashShopRenderer.ts"),
    "utf8"
  );
  const uiCtrlSrc = fs.readFileSync(
    path.resolve(import.meta.dirname, "../src/ui/cashShopUi.ts"),
    "utf8"
  );

  // 1. Companion Showcase `.cs-*` block must NEVER bleed unscoped `.cs-toast` / `.cs-close-btn` / `.cs-brand-title` into Cash Shop
  const compStart = hudCss.indexOf(".comp-window.open {");
  const compEnd = hudCss.indexOf("/* ── 3D Mount Click-to-Pose", compStart);
  assert.ok(compStart !== -1 && compEnd > compStart, "Companion Showcase CSS section bounds must exist");
  const compSection = hudCss.slice(compStart, compEnd);
  const compLines = compSection.split(/\r?\n/);
  const leakedSelectors = compLines.filter((line) => /\.cs-/.test(line) && !/\.comp-window/.test(line));
  assert.deepEqual(
    leakedSelectors,
    [],
    `Companion Showcase CSS must scope every .cs-* selector under .comp-window (found leaks: ${leakedSelectors.join(" | ")})`
  );

  // 2. Cash Shop floating toast layer MUST anchor strictly above `.cs-drawer-footer` (zero overlap over `.cs-action-dock`)
  const toastLayerMatch = hudCss.match(/\.cs-toast-layer\s*\{[^}]*\}/);
  assert.ok(toastLayerMatch, ".cs-toast-layer CSS rule must exist");
  assert.ok(
    /bottom:\s*calc\(100%\s*\+\s*\d+px\)/.test(toastLayerMatch[0]),
    ".cs-toast-layer must float strictly above .cs-drawer-footer using bottom: calc(100% + ...)"
  );
  assert.ok(
    /pointer-events:\s*none/.test(toastLayerMatch[0]),
    ".cs-toast-layer must not block clicks outside the toast pill"
  );

  // 3. Left runway fitting tray must be centered (`fit-content` + `align-self: center`) instead of a stretched full-width bar
  const trayMatch = hudCss.match(/\.cs-fitting-tray\s*\{[^}]*\}/);
  assert.ok(trayMatch, ".cs-fitting-tray CSS rule must exist");
  assert.ok(
    trayMatch[0].includes("align-self: center") && trayMatch[0].includes("width: fit-content"),
    ".cs-fitting-tray must be a centered fit-content floating capsule"
  );

  // 4. Renderer wraps sticky dock + floating toast inside `.cs-drawer-footer` with dismiss action & unified cart/locker docks
  assert.ok(rendererSrc.includes('class="cs-drawer-footer"'), "Renderer must wrap footer + toast in .cs-drawer-footer");
  assert.ok(rendererSrc.includes('data-action="dismiss-toast"'), "Toast must include explicit dismiss button");
  assert.ok(rendererSrc.includes('is-cart-dock') && rendererSrc.includes('is-locker-dock'), "Cart & Locker views must render sticky footer docks");
  assert.ok(rendererSrc.includes('cs-fitting-thumbs'), "Runway fitting capsule must preview worn piece thumbnails");

  // 5. Controller auto-dismisses toasts with bounded timers and clears on close/reset
  assert.ok(uiCtrlSrc.includes("private toastTimer"), "CashShopController must manage toast auto-dismiss timer");
  assert.ok(uiCtrlSrc.includes("onDismissToast"), "CashShopController must wire manual toast dismissal");
});

test("CashShopState.resolveIconUrl is idempotent on already-prefixed CDN URLs (prevents double /v1/assets/ 404s)", async () => {
  const { CashShopState } = await import("../src/cashshop/cashShopState.ts");
  const { createDefaultCashShopFactory } = await import("../src/cashshop/cashShopFactory.ts");
  const baseUrl = "https://play.onjoysword.top/v1/assets";
  const st = new CashShopState(
    {
      version: 1,
      default_kching_balance: 10000,
      categories: [],
      products: [],
    },
    createDefaultCashShopFactory(),
    baseUrl
  );
  st.applyRemasterManifest({
    version: 1,
    icons: {
      "cashshop/hq_shop_el_event_upbody23.png": "cashshop_recreated/cashshop/hq_shop_el_event_upbody23.webp",
    },
  });

  // Relative icon path resolves to remastered WebP
  assert.equal(
    st.resolveIconUrl("cashshop/hq_shop_el_event_upbody23.png"),
    "https://play.onjoysword.top/v1/assets/cashshop_recreated/cashshop/hq_shop_el_event_upbody23.webp"
  );
  // Already-prefixed CDN URL MUST NOT double-prefix!
  assert.equal(
    st.resolveIconUrl("https://play.onjoysword.top/v1/assets/cashshop/hq_shop_el_event_upbody23.png"),
    "https://play.onjoysword.top/v1/assets/cashshop_recreated/cashshop/hq_shop_el_event_upbody23.webp"
  );
  assert.equal(
    st.resolveIconUrl("https://play.onjoysword.top/v1/assets/cashshop/hq_shop_common_cash_ac_face2_259130.png"),
    "https://play.onjoysword.top/v1/assets/cashshop/hq_shop_common_cash_ac_face2_259130.png"
  );
  assert.equal(
    st.resolveIconUrl("/staging/assets/cashshop/hq_shop_ara_event_foot09a.png"),
    "https://play.onjoysword.top/v1/assets/cashshop/hq_shop_ara_event_foot09a.png"
  );
});
