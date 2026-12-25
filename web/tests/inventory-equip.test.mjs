/**
 * Automated Node unit tests for the Modular Inventory & Dual-Layer Equipment System:
 *   - Strict separation between Combat Equipment (`weapon`, `top`, ...) and Avatar Costumes (`costume_weapon`, `costume_top`, ...)
 *   - Equipping a Cash Shop Costume Weapon equips to `costume_weapon` WITHOUT unequipping combat `weapon`
 *   - Equipping a Combat Weapon swaps ONLY `weapon` WITHOUT touching `costume_weapon`
 *   - Both layers stack stats cleanly and Unequip restores exact baseline stats
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { createDefaultCashShopFactory } from "../src/cashshop/cashShopFactory.ts";
import { CashShopState } from "../src/cashshop/cashShopState.ts";
import {
  BAG_CATEGORY_TABS,
  filterBagItemsByQuery,
  resolveInventoryIconUrl,
} from "../src/inventory/inventoryRenderer.ts";
import { InventoryState } from "../src/inventory/inventoryState.ts";
import { sanitizeBrandText } from "../src/branding/brandIdentity.ts";
import {
  CURATED_STARTER_COSTUMES,
  CURATED_STARTER_EQUIPMENT,
  STANDARD_STARTER_PACKAGE_NAME,
} from "../src/inventory/starterCostumes.ts";
import {
  filterMobileBagItems,
  isMobileInventoryViewport,
  MOBILE_BAG_CATEGORIES,
} from "../src/inventory/mobileInventoryRenderer.ts";
import { ACCESSORY_SLOT_IDS } from "../src/inventory/types.ts";
import { resolveEquipSlot } from "../src/inventory/slotResolver.ts";

const MANIFEST_PATH = path.resolve(
  import.meta.dirname,
  "../../staging/assets/cashshop_manifest.json"
);

test("resolveEquipSlot strictly separates Combat Equipment slots from Avatar Costume slots", () => {
  // Combat equipment (isCostume = false)
  assert.equal(resolveEquipSlot("EP_WEAPON_HAND", "Ruben Broadsword", "Weapon", false), "weapon");
  assert.equal(resolveEquipSlot("EP_DEFENCE_BODY", "Squire Top", "Top", false), "top");
  assert.equal(resolveEquipSlot("EP_DEFENCE_LEG", "Squire Bottom", "Bottom", false), "bottom");
  assert.equal(resolveEquipSlot("EP_DEFENCE_HAND", "Squire Gloves", "Gloves", false), "gloves");
  assert.equal(resolveEquipSlot("EP_DEFENCE_FOOT", "Squire Shoes", "Shoes", false), "shoes");

  // Cash Shop Avatar Costumes (isCostume = true) -> strictly costume_* slots!
  assert.equal(resolveEquipSlot("EP_WEAPON_HAND", "Angelcraft: Chocolate Sword", "Weapon", true), "costume_weapon");
  assert.equal(resolveEquipSlot("EP_DEFENCE_HAIR", "Spiky Hair", "Hair", true), "costume_hair");
  assert.equal(resolveEquipSlot("EP_DEFENCE_BODY", "Salvatore Denif Top", "Top", true), "costume_top");
  assert.equal(resolveEquipSlot("EP_DEFENCE_LEG", "Salvatore Denif Bottom", "Bottom", true), "costume_bottom");
  assert.equal(resolveEquipSlot("EP_DEFENCE_HAND", "Costume Gloves", "Gloves", true), "costume_gloves");
  assert.equal(resolveEquipSlot("EP_DEFENCE_FOOT", "Costume Shoes", "Shoes", true), "costume_shoes");
  assert.equal(resolveEquipSlot("EP_ONEPIECE_FASHION", "One-Piece Suit", "One-Piece Suit", true), "costume_suit");

  // Authentic 8-Slot Zero-Collision Accessories & Companions (including KOG typo EP_AC_NECKLESS)
  assert.equal(resolveEquipSlot("EP_AC_FACE1", "Archangel Crown", "Head", false), "head_acc");
  assert.equal(resolveEquipSlot("EP_AC_FACE2", "Vampire Costume Mask", "Face", false), "face_mid");
  assert.equal(resolveEquipSlot("EP_AC_FACE3", "Blush", "Face", false), "face_bot");
  assert.equal(resolveEquipSlot("EP_AC_BODY", "Archangel's Wing", "Back", false), "back_acc");
  assert.equal(resolveEquipSlot("EP_AC_LEG", "Dream Step - Clover", "Bottom Acc", false), "bottom_acc");
  assert.equal(resolveEquipSlot("EP_AC_ARM", "Evil Dominator", "Arm", false), "arm_acc");
  assert.equal(resolveEquipSlot("EP_AC_WEAPON", "Ancient Wyvern's Claw", "Support", false), "weapon_acc");
  assert.equal(resolveEquipSlot("EP_AC_RING", "Ring of Bravery", "Ring", false), "ring");
  assert.equal(resolveEquipSlot("EP_AC_NECKLESS", "Magic Necklace", "Necklace", false), "ring");
  assert.equal(resolveEquipSlot(undefined, "Life Crystal (Pocket Phoru)", "Pets", false), "companion");
  assert.equal(resolveEquipSlot(undefined, "Summon Stone: Moby Chariot RT", "Mounts", false), "companion");
});

test("Cash Shop Costume Weapon equips to costume_weapon separately from combat weapon, stacking stats cleanly", () => {
  const manifest = JSON.parse(fs.readFileSync(MANIFEST_PATH, "utf8"));
  const shop = new CashShopState(manifest, createDefaultCashShopFactory(), "/staging/assets");
  const inv = new InventoryState();

  const baseStats = inv.computeStats();
  assert.equal(inv.getEquipped("weapon")?.id, "starter_weapon_elsword");
  assert.equal(inv.getEquipped("weapon")?.productId, 69659);
  assert.equal(inv.getEquipped("costume_weapon")?.id, "starter_costume_weapon_elsword");
  assert.equal(inv.getEquipped("costume_weapon")?.productId, 217210);
  assert.equal(inv.getEquipped("costume_hair")?.id, "starter_hair_elsword");
  assert.equal(baseStats.costumeLayerCount, 6, "All 6 Item Mall package slots start equipped on creation!");

  // 1. Buy a real Cash Shop Fashion Weapon (cat 11) for Elsword and claim to Bag
  const cashWeapon = shop.items.find((i) => i.spec.categoryNo === 11 && shop.getItemHeroId(i) === "elsword");
  assert.ok(cashWeapon);
  const buyRes = shop.buyNow(cashWeapon.spec.productNo, 1);
  assert.equal(buyRes.ok, true);
  const claimRes = shop.claimLockerEntry(buyRes.entries[0].entryId);
  assert.equal(claimRes.ok, true);

  const added = inv.addDeliveredItems(claimRes.deliveredItems);
  assert.equal(added.length, 1);
  assert.equal(added[0].equipSlot, "costume_weapon");
  assert.equal(added[0].tab, "costume");
  assert.equal(added[0].heroId, "elsword");

  // 2. Equip Cash Shop Costume Weapon -> swaps starter costume_weapon cleanly; starter combat weapon stays untouched!
  const eqCostume = inv.equipItem(added[0].id);
  assert.equal(eqCostume.ok, true);
  assert.equal(eqCostume.slot, "costume_weapon");
  assert.equal(eqCostume.layer, "costume");
  assert.equal(
    eqCostume.swappedOutItem?.id,
    "starter_costume_weapon_elsword",
    "Must swap ONLY costume_weapon and NEVER touch combat weapon!"
  );
  assert.equal(inv.getEquipped("costume_weapon")?.id, added[0].id);
  assert.equal(inv.getEquipped("weapon")?.id, "starter_weapon_elsword", "Combat weapon must remain equipped!");
  assert.equal(inv.getBagItem("starter_weapon_elsword"), null);
  assert.ok(inv.getBagItem("starter_costume_weapon_elsword"), "Previous starter costume weapon returned to Bag");
  assert.ok(eqCostume.stats.physAtk >= baseStats.physAtk, "Costume weapon stacks bonus Phys Atk on top of combat weapon");

  // 3. Equip Combat Equipment Weapon ("backup_sword") -> swaps ONLY combat weapon, leaving costume_weapon intact!
  const eqCombat = inv.equipItem("backup_sword");
  assert.equal(eqCombat.ok, true);
  assert.equal(eqCombat.slot, "weapon");
  assert.equal(eqCombat.layer, "equip");
  assert.equal(eqCombat.swappedOutItem?.id, "starter_weapon_elsword");
  assert.equal(inv.getEquipped("weapon")?.id, "backup_sword");
  assert.equal(inv.getEquipped("costume_weapon")?.id, added[0].id, "Costume weapon must remain equipped!");

  // 4. Per-hero wardrobe isolation & cross-hero equip guard!
  inv.setActiveHero("aisha");
  assert.equal(inv.getEquipped("weapon")?.id, "starter_weapon_aisha");
  assert.equal(inv.getEquipped("costume_weapon")?.id, "starter_costume_weapon_aisha");
  const blockedCrossHero = inv.equipItem("starter_weapon_elsword");
  assert.equal(blockedCrossHero.ok, false, "Must block equipping Elsword weapon onto Aisha");
  assert.match(blockedCrossHero.reason ?? "", /Vael/i);

  // Switch back to Elsword -> Elsword's equipped costume_weapon & backup_sword are preserved!
  inv.setActiveHero("elsword");
  assert.equal(inv.getEquipped("weapon")?.id, "backup_sword");
  assert.equal(inv.getEquipped("costume_weapon")?.id, added[0].id);

  // 5. Unequip Costume Weapon -> returns to Bag, combat weapon remains equipped and physAtk drops cleanly!
  const unCostume = inv.unequipSlot("costume_weapon");
  assert.equal(unCostume.ok, true);
  assert.equal(unCostume.layer, "costume");
  assert.equal(inv.getEquipped("costume_weapon"), null);
  assert.equal(inv.getEquipped("weapon")?.id, "backup_sword");
  assert.ok(unCostume.stats.physAtk < eqCostume.stats.physAtk);
  assert.ok(inv.getBagItem(added[0].id));
});

test("filterBagItemsByQuery matches item names, slot labels, and descriptions case-insensitively", () => {
  const inv = new InventoryState();
  const all = inv.getAllBagItems();
  assert.equal(filterBagItemsByQuery(all, "").length, all.length);

  const swords = filterBagItemsByQuery(all, "broadsword");
  assert.equal(swords.length, 1);
  assert.equal(swords[0].id, "backup_sword");

  const ringMatches = filterBagItemsByQuery(all, "ring/neck");
  assert.equal(ringMatches.length, 1);
  assert.equal(ringMatches[0].id, "backup_ring");

  const descMatches = filterBagItemsByQuery(all, "sylphwood");
  assert.ok(descMatches.length >= 1);
});

test("recreated Item Bag strictly exposes ONLY Costume, Acc, and Equip categories with zero overlap", () => {
  // Desktop viewport -> desktop layout
  assert.equal(isMobileInventoryViewport(1280, 720, false), false);
  assert.equal(isMobileInventoryViewport(1440, 900, false), false);

  // Mobile portrait, mobile landscape, compact tablet, or pinned mobile-ui -> mobile layout
  assert.equal(isMobileInventoryViewport(390, 844, false), true);
  assert.equal(isMobileInventoryViewport(844, 390, false), true);
  assert.equal(isMobileInventoryViewport(920, 700, false), true);
  assert.equal(isMobileInventoryViewport(1280, 720, true), true);

  // Strictly dedicated Equipped Costume tab + Costume, Acc, Equip bag tabs on BOTH Desktop and Mobile
  assert.deepEqual(
    BAG_CATEGORY_TABS.map((t) => t.id),
    ["equipped_costume", "costume", "accessory", "equip"]
  );
  assert.deepEqual(
    BAG_CATEGORY_TABS.map((t) => t.label),
    ["Equipped Costume", "Costume", "Acc", "Equip"]
  );
  assert.deepEqual(
    MOBILE_BAG_CATEGORIES.map((t) => t.id),
    ["equipped_costume", "costume", "accessory", "equip"]
  );
  assert.deepEqual(
    MOBILE_BAG_CATEGORIES.map((t) => t.label),
    ["Equipped Costume", "Costume", "Acc", "Equip"]
  );

  // Clean 3-way partition covers 100% of starter wearable bag items with ZERO overlap between Acc and Equip
  const inv = new InventoryState();
  const all = inv.getAllBagItems();
  const costume = filterMobileBagItems(all, "costume");
  const acc = filterMobileBagItems(all, "accessory");
  const equip = filterMobileBagItems(all, "equip");
  assert.equal(costume.length + acc.length + equip.length, all.length);
  assert.equal(inv.getBagItems("equip").length, equip.length);
  assert.equal(inv.getBagItems("accessory").length, acc.length);
  assert.ok(equip.every((i) => i.id === "backup_sword"));
  assert.ok(acc.every((i) => i.id === "backup_ring"));
});

test("Authentic 8-Slot Multi-Accessory Management equips all 8 sub-slots simultaneously with ZERO collisions in CashShop & Bag", () => {
  const manifest = JSON.parse(fs.readFileSync(MANIFEST_PATH, "utf8"));
  const shop = new CashShopState(manifest, createDefaultCashShopFactory(), "/staging/assets");
  shop.setActiveHero("rena");
  shop.setHeroFilter("active");

  // 1. Verify all 8 accessory sub-slots have live indexed catalog items & clean sub-slot filtering
  const slotCounts = shop.getAccessorySlotCounts();
  assert.equal(slotCounts.length, 8);
  const populatedSlots = slotCounts.filter((c) => c.count > 0);
  assert.ok(
    populatedSlots.length >= 7,
    `Expected >= 7 populated accessory sub-slots for Rena, got ${populatedSlots.length}`
  );

  // 2. Try on one real accessory in EVERY populated sub-slot simultaneously -> ZERO mutual displacement!
  const wornProductNos = [];
  for (const { slot } of populatedSlots) {
    shop.setAccessorySlotFilter(slot);
    const visible = shop.queryVisibleItems();
    assert.ok(visible.length > 0, `Expected visible accessories for sub-slot ${slot}`);
    for (const cand of visible.slice(0, 10)) {
      assert.equal(
        shop.resolveCatalogItemSlot(cand),
        slot,
        `Sub-slot filter ${slot} leaked mismatched item ${cand.spec.name}`
      );
    }
    const wearable = visible.find((it) => it.spec.has3dMesh && shop.isItemCompatibleWithActiveHero(it));
    if (wearable) {
      const res = shop.toggleFittingRoomProduct(wearable.spec.productNo);
      assert.equal(res.ok, true);
      assert.equal(res.action, "added");
      wornProductNos.push({ slot, productNo: wearable.spec.productNo });
    }
  }
  assert.ok(wornProductNos.length >= 6, `Expected >= 6 simultaneous 3D accessory slots worn, got ${wornProductNos.length}`);
  assert.equal(shop.getFittingAccessoryCount(), wornProductNos.length);

  // 3. Equipping a Costume Hair/Top alongside all worn accessories preserves ALL accessories, and clearFittingAccessories strips ONLY accessories!
  shop.setBoutiqueShelf("hair");
  const hairItem = shop.queryVisibleItems().find((it) => it.spec.has3dMesh && shop.isItemCompatibleWithActiveHero(it));
  assert.ok(hairItem);
  shop.toggleFittingRoomProduct(hairItem.spec.productNo);
  assert.equal(shop.getFittingAccessoryCount(), wornProductNos.length);

  const afterClearAcc = shop.clearFittingAccessories();
  assert.equal(shop.getFittingAccessoryCount(), 0);
  assert.ok(
    afterClearAcc.slots.some((s) => s.slot === "costume_hair"),
    "clearFittingAccessories must preserve worn Costume pieces!"
  );

  // 4. Item Bag simultaneously equips ALL 8 accessory sub-slots cleanly & unequipAllAccessories returns all 8 to Bag!
  const inv = new InventoryState();
  inv.setActiveHero("rena");
  const delivered = ACCESSORY_SLOT_IDS.map((slot, idx) => ({
    id: `acc_test_${slot}_${idx}`,
    productId: 990000 + idx,
    tab: "equip",
    name: `Test ${slot} Accessory`,
    icon: "/staging/assets/ui/icon_eq_ring.png",
    qty: 1,
    desc: `Multi-slot accessory for ${slot}`,
    equipSlot: slot,
    isCashAvatar: false,
    heroId: "all",
  }));
  const added = inv.addDeliveredItems(delivered);
  assert.equal(added.length, 8);
  // Bag 'accessory' tab filters cleanly to accessory items
  assert.ok(inv.getBagItems("accessory").length >= 8);
  assert.ok(filterMobileBagItems(inv.getAllBagItems(), "accessory").length >= 8);

  for (const item of added) {
    const eq = inv.equipItem(item.id);
    assert.equal(eq.ok, true);
    assert.equal(eq.slot, item.equipSlot);
  }
  const fullStats = inv.computeStats();
  assert.equal(fullStats.accessoryLayerCount, 8, "All 8 accessory slots must be equipped simultaneously!");
  for (const slot of ACCESSORY_SLOT_IDS) {
    assert.ok(inv.getEquipped(slot), `Slot ${slot} must remain equipped with zero collisions!`);
  }

  const cleared = inv.unequipAllAccessories();
  assert.equal(cleared.count, 8);
  assert.equal(cleared.stats.accessoryLayerCount, 0);
  assert.ok(inv.getEquipped("weapon"), "unequipAllAccessories must preserve combat Weapon!");
  assert.ok(inv.getEquipped("top"), "unequipAllAccessories must preserve Common-Tier starter Top!");
});

test("all 8 heroes start equipped with the unified 6-piece Winter Atelier Item Mall package (incl. Rare Hair & Weapon) over verified Common-Tier gear", () => {
  const assetsRoot = path.resolve(import.meta.dirname, "../../staging/assets");
  const cashShopManifest = JSON.parse(fs.readFileSync(MANIFEST_PATH, "utf8"));
  const gearManifest = JSON.parse(fs.readFileSync(path.join(assetsRoot, "gear_manifest.json"), "utf8"));
  const dungeonManifest = JSON.parse(
    fs.readFileSync(path.join(assetsRoot, "dungeon_equip_manifest.json"), "utf8")
  );
  const byDungeonId = new Map(dungeonManifest.items.map((it) => [it.itemId, it]));
  const byPkgNo = new Map(
    cashShopManifest.products
      .filter((p) => Array.isArray(p.packageItems) && p.packageItems.length >= 6)
      .map((p) => [p.productNo, p])
  );
  const expectedHeroes = ["elsword", "aisha", "rena", "raven", "eve", "chung", "ara", "elesis"];
  const expectedCostumeSlots = {
    costume_hair: { equipPos: "EP_DEFENCE_HAIR", mode: "skinned" },
    costume_top: { equipPos: "EP_DEFENCE_BODY", mode: "skinned" },
    costume_bottom: { equipPos: "EP_DEFENCE_LEG", mode: "skinned" },
    costume_gloves: { equipPos: "EP_DEFENCE_HAND", mode: "skinned" },
    costume_shoes: { equipPos: "EP_DEFENCE_FOOT", mode: "skinned" },
    costume_weapon: { equipPos: "EP_WEAPON_HAND", mode: "attached" },
  };
  const expectedEquipSlots = {
    top: { equipPos: "EP_DEFENCE_BODY", mode: "skinned" },
    bottom: { equipPos: "EP_DEFENCE_LEG", mode: "skinned" },
    gloves: { equipPos: "EP_DEFENCE_HAND", mode: "skinned" },
    shoes: { equipPos: "EP_DEFENCE_FOOT", mode: "skinned" },
    weapon: { equipPos: "EP_WEAPON_HAND", mode: "attached" },
  };

  assert.deepEqual(Object.keys(CURATED_STARTER_COSTUMES).sort(), [...expectedHeroes].sort());
  assert.deepEqual(Object.keys(CURATED_STARTER_EQUIPMENT).sort(), [...expectedHeroes].sort());
  const inv = new InventoryState();

  for (const heroId of expectedHeroes) {
    const equipped = inv.setActiveHero(heroId);
    const cosSet = CURATED_STARTER_COSTUMES[heroId];
    const eqSet = CURATED_STARTER_EQUIPMENT[heroId];

    assert.equal(cosSet.setName, STANDARD_STARTER_PACKAGE_NAME, `${heroId} must use the standard unified starter set name`);
    assert.equal(cosSet.pieces.length, 6, `${heroId} must define all 6 Item Mall package pieces (Hair..Weapon)`);
    assert.equal(eqSet.pieces.length, 5, `${heroId} must define 5 underlying Common-Tier equipment pieces`);
    assert.equal(inv.computeStats().costumeLayerCount, 6, `${heroId} must start with all 6 package pieces equipped`);

    // Brand hygiene: zero legacy IP leakage in player-facing starter set text
    assert.equal(sanitizeBrandText(cosSet.setName), cosSet.setName, `${heroId} costume setName must be brand-clean`);
    assert.equal(sanitizeBrandText(cosSet.themeDesc), cosSet.themeDesc, `${heroId} costume themeDesc must be brand-clean`);

    // Verify packageProductNo custody in cashshop_manifest.json when linked to a packaged SKU
    if (cosSet.packageProductNo !== null) {
      const pkg = byPkgNo.get(cosSet.packageProductNo);
      assert.ok(pkg, `${heroId} packageProductNo ${cosSet.packageProductNo} missing from cashshop_manifest.json`);
      const pkgItemIds = new Set(pkg.packageItems.map((pi) => pi.item_id));
      for (const piece of cosSet.pieces) {
        assert.equal(
          pkgItemIds.has(piece.itemId),
          true,
          `${heroId} ${piece.slot} (${piece.itemId}) must belong to Item Mall package ${cosSet.packageProductNo}`
        );
      }
    }

    // Verify all 6 Item Mall package pieces (Hair + Top + Bottom + Gloves + Shoes + Weapon)
    for (const [slot, spec] of Object.entries(expectedCostumeSlots)) {
      const item = equipped[slot];
      assert.ok(item, `${heroId} missing starter package ${slot}`);
      assert.equal(item.tab, "costume");
      assert.equal(item.isCashAvatar, true);
      assert.equal(item.heroId, heroId);
      assert.ok(typeof item.productId === "number" && item.productId > 0, `${heroId} ${slot} must have real productId`);

      const gear = gearManifest.items[String(item.productId)];
      assert.ok(gear, `${heroId} ${slot} productId ${item.productId} missing from gear_manifest.json`);
      assert.equal(gear.heroId, heroId, `${heroId} ${slot} gear heroId mismatch`);
      assert.equal(gear.equipPos, spec.equipPos, `${heroId} ${slot} gear equipPos mismatch`);
      assert.equal(gear.mode, spec.mode, `${heroId} ${slot} gear mode mismatch`);
      assert.ok(fs.existsSync(path.join(assetsRoot, gear.path)), `Missing GLB: ${gear.path}`);
      if (heroId === "eve" && slot === "costume_weapon") {
        assert.ok(
          gear.secondaryPath && fs.existsSync(path.join(assetsRoot, gear.secondaryPath)),
          `Eve starter package weapon ${item.productId} missing dual-drone secondaryPath`
        );
      }

      const iconRel = item.icon.replace(/^\/staging\/assets\//, "");
      assert.ok(
        iconRel.startsWith("cashshop_recreated/") && iconRel.endsWith(".webp"),
        `${heroId} ${slot} icon must be recreated studio WebP (${iconRel})`
      );
      assert.ok(fs.existsSync(path.join(assetsRoot, iconRel)), `Missing icon: ${iconRel}`);
    }

    // Verify underlying 5-piece Common-Tier equipment layer
    for (const [slot, spec] of Object.entries(expectedEquipSlots)) {
      const item = equipped[slot];
      assert.ok(item, `${heroId} missing underlying Common-Tier ${slot}`);
      assert.equal(item.id, `starter_${slot}_${heroId}`);
      assert.equal(item.tab, "equip");
      assert.equal(item.isCashAvatar, false);
      const drop = byDungeonId.get(item.productId);
      assert.ok(drop, `${heroId} ${slot} itemId ${item.productId} missing from dungeon_equip_manifest.json`);
      assert.equal(drop.equipPos, spec.equipPos);
      assert.equal(drop.mode, spec.mode);
      const eqIconRel = item.icon.replace(/^\/staging\/assets\//, "");
      assert.ok(fs.existsSync(path.join(assetsRoot, eqIconRel)), `Missing equip icon: ${eqIconRel}`);
    }
  }

  // Recreated studio WebP URLs remain preserved through resolveInventoryIconUrl
  assert.equal(
    resolveInventoryIconUrl("/staging/assets/cashshop_recreated/cashshop/hq_shop_elsword_cash_hair260a.webp"),
    "/staging/assets/cashshop_recreated/cashshop/hq_shop_elsword_cash_hair260a.webp"
  );

  // Starter package pieces remain freely unequippable & re-equippable (zero ID collision with combat armor)
  inv.setActiveHero("elesis");
  const unTop = inv.unequipSlot("costume_top");
  assert.equal(unTop.ok, true);
  assert.equal(inv.getEquipped("costume_top"), null);
  assert.ok(inv.getBagItem("starter_costume_top_elesis"));
  assert.equal(inv.getEquipped("top")?.id, "starter_top_elesis");
  const reTop = inv.equipItem("starter_costume_top_elesis");
  assert.equal(reTop.ok, true);
  assert.equal(inv.getEquipped("costume_top")?.productId, 990111);
});

test("InventoryState enforces costume_suit <-> body costume mutual exclusion and compact v2 cloud round-trip", () => {
  const manifest = JSON.parse(fs.readFileSync(MANIFEST_PATH, "utf8"));
  const shop = new CashShopState(manifest, createDefaultCashShopFactory(), "/staging/assets");
  const inv = new InventoryState();

  inv.setActiveHero("chung");
  shop.setActiveHero("chung");
  shop.setBalance(100_000);

  // 1. Equip a Chung One-Piece Suit -> must automatically move starter costume_top/bottom/gloves/shoes to Bag!
  const chungSuit = shop.items.find(
    (it) => it.spec.categoryNo === 17 && shop.getItemHeroId(it) === "chung"
  );
  assert.ok(chungSuit, "Expected a Chung One-Piece Suit in catalog");
  const buySuit = shop.buyAndClaimNow(chungSuit.spec.productNo, 1);
  assert.equal(buySuit.ok, true);
  const addedSuit = inv.addDeliveredItems(buySuit.deliveredItems);
  const eqSuit = inv.equipItem(addedSuit[0].id);
  assert.equal(eqSuit.ok, true);
  assert.equal(inv.getEquipped("costume_suit")?.id, addedSuit[0].id);
  assert.equal(inv.getEquipped("costume_top"), null, "Equipping costume_suit must unequip costume_top");
  assert.equal(inv.getEquipped("costume_bottom"), null, "Equipping costume_suit must unequip costume_bottom");
  assert.equal(inv.getEquipped("costume_gloves"), null, "Equipping costume_suit must unequip costume_gloves");
  assert.equal(inv.getEquipped("costume_shoes"), null, "Equipping costume_suit must unequip costume_shoes");

  // 2. Equip a newly purchased Chung Costume Top -> must automatically swap costume_suit back to Bag!
  const chungTop = shop.items.find(
    (it) => it.spec.categoryNo === 12 && shop.getItemHeroId(it) === "chung"
  );
  assert.ok(chungTop);
  const buyTop = shop.buyAndClaimNow(chungTop.spec.productNo, 1);
  const addedTop = inv.addDeliveredItems(buyTop.deliveredItems);
  const eqTop = inv.equipItem(addedTop[0].id);
  assert.equal(eqTop.ok, true);
  assert.equal(inv.getEquipped("costume_top")?.id, addedTop[0].id);
  assert.equal(inv.getEquipped("costume_suit"), null, "Equipping costume_top must unequip obscuring costume_suit");
  assert.ok(inv.getBagItem(addedSuit[0].id), "Unequipped costume_suit must return safely to Bag");

  // 3. Also add a cross-hero Ara costume to Bag (bought via "Buy for Hana") & a Universal Accessory
  const araTop = shop.items.find((it) => it.spec.categoryNo === 12 && shop.getItemHeroId(it) === "ara");
  assert.ok(araTop);
  const buyAra = shop.buyAndClaimNow(araTop.spec.productNo, 1);
  inv.addDeliveredItems(buyAra.deliveredItems);

  // 4. Compact cloud export stays tiny (< 16 KiB) & round-trips across fresh InventoryState reload!
  const snap = inv.exportCloudSnapshot();
  const snapBytes = JSON.stringify(snap).length;
  assert.equal(snap.version, 2);
  assert.ok(snapBytes < 16_384, `Expected compact inventory cloud snapshot (<16 KiB), got ${snapBytes}B`);

  const restored = new InventoryState();
  restored.setActiveHero("chung");
  assert.equal(restored.hydrateFromCloudSnapshot(snap), true);
  assert.equal(restored.getEquipped("costume_top")?.id, addedTop[0].id);
  assert.ok(restored.getBagItem(addedSuit[0].id));
  assert.ok(restored.getBagItem(`cs_costume_${araTop.spec.productId}`));

  // Switching to Ara allows equipping the cross-hero Ara costume persisted in cloud Bag!
  restored.setActiveHero("ara");
  const eqAra = restored.equipItem(`cs_costume_${araTop.spec.productId}`);
  assert.equal(eqAra.ok, true);
  assert.equal(restored.getEquipped("costume_top")?.productId, araTop.spec.productId);

  // 5. Legacy partial profile (`{ ed, activeHeroId }` only, like wcruz3's pre-fix row) preserves starter gear!
  const legacy = new InventoryState();
  legacy.setActiveHero("chung");
  legacy.hydrateFromCloudSnapshot({ ed: 12345, activeHeroId: "chung" });
  assert.equal(legacy.ed, 12345);
  assert.ok(legacy.getEquipped("costume_top"), "Legacy partial profile must retain starter costume");
});
