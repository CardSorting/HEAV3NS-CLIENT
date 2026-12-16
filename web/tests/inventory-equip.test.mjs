/**
 * Automated Node unit tests for the Modular Inventory & Equipment System:
 *   - Deterministic KOG `EP_*` + Cash Shop category/name -> `EquipSlotId` mapping
 *   - End-to-end Cash Shop Buy -> Cash Locker Claim -> Inventory Deliver -> Equip (Swap) -> Unequip
 *   - Live character stat recalculation (Phys Atk, Max HP, Crit) on Equip/Unequip
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { createDefaultCashShopFactory } from "../src/cashshop/cashShopFactory.ts";
import { CashShopState } from "../src/cashshop/cashShopState.ts";
import { InventoryState } from "../src/inventory/inventoryState.ts";
import { resolveEquipSlot } from "../src/inventory/slotResolver.ts";

const MANIFEST_PATH = path.resolve(
  import.meta.dirname,
  "../../staging/assets/cashshop_manifest.json"
);

test("resolveEquipSlot deterministically maps all KOG gear, costume, accessory, and companion slots", () => {
  assert.equal(resolveEquipSlot("EP_WEAPON_HAND", "Angelcraft: Chocolate Sword"), "weapon");
  assert.equal(resolveEquipSlot("EP_DEFENCE_HAIR", "Spiky Hair"), "hair");
  assert.equal(resolveEquipSlot("EP_DEFENCE_BODY", "Top Piece"), "top");
  assert.equal(resolveEquipSlot("EP_DEFENCE_LEG", "Bottom Piece"), "bottom");
  assert.equal(resolveEquipSlot("EP_DEFENCE_HAND", "Gloves"), "gloves");
  assert.equal(resolveEquipSlot("EP_DEFENCE_FOOT", "Shoes"), "shoes");
  assert.equal(resolveEquipSlot("EP_ONEPIECE_FASHION", "Costume Suit"), "suit");
  assert.equal(resolveEquipSlot("EP_AC_RING", "Ring of Bravery"), "ring");
  assert.equal(resolveEquipSlot(undefined, "Life Crystal (Pocket Phoru)", "Pets"), "companion");
  assert.equal(resolveEquipSlot(undefined, "Summon Stone: Moby Chariot RT", "Mounts"), "companion");
  assert.equal(resolveEquipSlot(undefined, "Pet Toy (30 days) Cube", "Pet Care"), undefined);
});

test("Cash Shop Buy -> Claim -> Inventory Equip swaps starter weapon to Bag, updates stats, and Unequip restores cleanly", () => {
  const manifest = JSON.parse(fs.readFileSync(MANIFEST_PATH, "utf8"));
  const shop = new CashShopState(manifest, createDefaultCashShopFactory(), "/staging/assets");
  const inv = new InventoryState();

  const baseStats = inv.computeStats();
  const starterWeapon = inv.getEquipped("weapon");
  assert.ok(starterWeapon);
  assert.equal(starterWeapon.id, "starter_weapon");

  // Buy a real Cash Shop Weapon (cat 11) and claim to Bag
  const cashWeapon = shop.items.find((i) => i.spec.categoryNo === 11);
  assert.ok(cashWeapon);
  const buyRes = shop.buyNow(cashWeapon.spec.productNo, 1);
  assert.equal(buyRes.ok, true);
  const claimRes = shop.claimLockerEntry(buyRes.entries[0].entryId);
  assert.equal(claimRes.ok, true);
  assert.ok(claimRes.deliveredItems && claimRes.deliveredItems.length === 1);

  const added = inv.addDeliveredItems(claimRes.deliveredItems);
  assert.equal(added.length, 1);
  assert.equal(added[0].equipSlot, "weapon");
  assert.equal(added[0].tab, "costume");

  // Equip the purchased Cash Shop weapon -> starter weapon swaps into Bag and Phys Atk rises!
  const eqRes = inv.equipItem(added[0].id);
  assert.equal(eqRes.ok, true);
  assert.equal(eqRes.slot, "weapon");
  assert.equal(inv.getEquipped("weapon")?.id, added[0].id);
  assert.equal(eqRes.swappedOutItem?.id, "starter_weapon");
  assert.ok(inv.getBagItem("starter_weapon"), "Starter weapon must return to Bag on swap");
  assert.ok(eqRes.stats.physAtk > baseStats.physAtk, "Cash weapon should increase live Phys Atk");

  // Unequip Cash Shop weapon -> returns to Bag, weapon slot becomes empty, Phys Atk drops!
  const unRes = inv.unequipSlot("weapon");
  assert.equal(unRes.ok, true);
  assert.equal(inv.getEquipped("weapon"), null);
  assert.ok(inv.getBagItem(added[0].id), "Unequipped Cash weapon must return cleanly to Bag");
  assert.ok(unRes.stats.physAtk < eqRes.stats.physAtk);

  // Re-equip starter weapon -> exact baseline stats restored!
  const reEq = inv.equipItem("starter_weapon");
  assert.equal(reEq.ok, true);
  assert.equal(reEq.stats.physAtk, baseStats.physAtk);
  assert.equal(reEq.stats.maxHp, baseStats.maxHp);
});
