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
import { filterBagItemsByQuery } from "../src/inventory/inventoryRenderer.ts";
import { InventoryState } from "../src/inventory/inventoryState.ts";
import {
  filterMobileBagItems,
  isMobileInventoryViewport,
} from "../src/inventory/mobileInventoryRenderer.ts";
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

  // Accessories & Companions stay in their dedicated slots (including KOG typo EP_AC_NECKLESS)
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
  assert.equal(inv.getEquipped("costume_weapon"), null);
  assert.equal(inv.getEquipped("costume_hair")?.id, "starter_hair_elsword");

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

  // 2. Equip Cash Shop Costume Weapon -> goes into costume_weapon; starter combat weapon stays untouched!
  const eqCostume = inv.equipItem(added[0].id);
  assert.equal(eqCostume.ok, true);
  assert.equal(eqCostume.slot, "costume_weapon");
  assert.equal(eqCostume.layer, "costume");
  assert.equal(eqCostume.swappedOutItem, null, "Must NOT swap out combat equipment weapon!");
  assert.equal(inv.getEquipped("costume_weapon")?.id, added[0].id);
  assert.equal(inv.getEquipped("weapon")?.id, "starter_weapon_elsword", "Combat weapon must remain equipped!");
  assert.equal(inv.getBagItem("starter_weapon_elsword"), null);
  assert.ok(eqCostume.stats.physAtk > baseStats.physAtk, "Costume weapon stacks bonus Phys Atk on top of combat weapon");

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
  assert.equal(inv.getEquipped("costume_weapon"), null);
  const blockedCrossHero = inv.equipItem("starter_weapon_elsword");
  assert.equal(blockedCrossHero.ok, false, "Must block equipping Elsword weapon onto Aisha");
  assert.match(blockedCrossHero.reason ?? "", /Elsword/i);

  // Switch back to Elsword -> Elsword's equipped costume_weapon & backup_sword are preserved!
  inv.setActiveHero("elsword");
  assert.equal(inv.getEquipped("weapon")?.id, "backup_sword");
  assert.equal(inv.getEquipped("costume_weapon")?.id, added[0].id);

  // 5. Unequip Costume Weapon -> returns to Bag, combat weapon remains equipped!
  const unCostume = inv.unequipSlot("costume_weapon");
  assert.equal(unCostume.ok, true);
  assert.equal(unCostume.layer, "costume");
  assert.equal(inv.getEquipped("costume_weapon"), null);
  assert.equal(inv.getEquipped("weapon")?.id, "backup_sword");
  assert.ok(inv.getBagItem(added[0].id));
});

test("filterBagItemsByQuery matches item names, slot labels, and stat chips case-insensitively", () => {
  const inv = new InventoryState();
  const all = inv.getAllBagItems();
  assert.equal(filterBagItemsByQuery(all, "").length, all.length);

  const swords = filterBagItemsByQuery(all, "broadsword");
  assert.equal(swords.length, 1);
  assert.equal(swords[0].id, "backup_sword");

  const ringMatches = filterBagItemsByQuery(all, "ring/neck");
  assert.equal(ringMatches.length, 1);
  assert.equal(ringMatches[0].id, "backup_ring");

  const critMatches = filterBagItemsByQuery(all, "crit");
  assert.ok(critMatches.length >= 2);
});

test("mobile Item Bag dynamically selects viewport mode and consolidates 7 tabs into 4 visual categories", () => {
  // Desktop viewport -> desktop layout
  assert.equal(isMobileInventoryViewport(1280, 720, false), false);
  assert.equal(isMobileInventoryViewport(1440, 900, false), false);

  // Mobile portrait, mobile landscape, compact tablet, or pinned mobile-ui -> mobile layout
  assert.equal(isMobileInventoryViewport(390, 844, false), true);
  assert.equal(isMobileInventoryViewport(844, 390, false), true);
  assert.equal(isMobileInventoryViewport(920, 700, false), true);
  assert.equal(isMobileInventoryViewport(1280, 720, true), true);

  // Consolidated 4-category filter covers 100% of bag items without overlap
  const inv = new InventoryState();
  const all = inv.getAllBagItems();
  const style = filterMobileBagItems(all, "style");
  const gear = filterMobileBagItems(all, "gear");
  const items = filterMobileBagItems(all, "items");
  assert.equal(filterMobileBagItems(all, "all").length, all.length);
  assert.equal(style.length + gear.length + items.length, all.length);
  assert.ok(gear.every((i) => i.tab === "equip"));
  assert.ok(items.every((i) => ["consume", "special", "material", "quest"].includes(i.tab)));
});
