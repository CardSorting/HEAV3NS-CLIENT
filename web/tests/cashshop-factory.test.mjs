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
import { CashShopState } from "../src/cashshop/cashShopState.ts";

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
  const usableItem = st.items.find((i) => i.handler.archetype === "consumable");
  assert.ok(fashionItem && pkgItem && usableItem);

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

  // 4. Add Package + Usable to Cart & atomic checkout -> Claim All unpacks bundle cleanly
  st.addToCart(pkgItem.spec.productNo, 1);
  st.addToCart(usableItem.spec.productNo, 1);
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
  assert.equal(st.giftProduct(usableItem.spec.productNo, "   ").ok, false);
  const giftOk = st.giftProduct(usableItem.spec.productNo, "Aisha");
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
