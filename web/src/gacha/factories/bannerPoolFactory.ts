/**
 * Open/Closed Gacha Banner Pool Factory (`gacha/factories/bannerPoolFactory.ts`).
 *
 * Uses `GachaTierClassifierFactory` to partition verified on-disk items into strictly
 * separated 4-tier pools per banner:
 *   - `IceBurnerBannerBuilder` (`ib_starlight_choir`):
 *       Super Rare (5★) = Ice Burner Weapons, Hair, Wings, Crowns & All IB Accessories
 *       IB Rare    (4★) = Ice Burner Body Pieces (Top, Bottom, Gloves, Shoes)
 *       Rare       (3★) = Non-Ice-Burner Costumes
 *       Common     (2★) = Dungeon & NPC Equipment (Weapon, Top, Bottom, Gloves, Shoes)
 *   - `PetsBannerBuilder` (`companion_pets` — SEPARATE BANNER!):
 *       Super Rare (5★) = Animated 3D Pets ONLY (zero mounts!)
 *   - `MountsBannerBuilder` (`companion_mounts` — SEPARATE BANNER!):
 *       Super Rare (5★) = Animated 3D Riding Mounts ONLY (zero pets!)
 *   - `DepartureBannerBuilder` & `StandardAtelierBannerBuilder`
 */
import type { CashShopManifest, CashShopRemasterManifest } from "../../cashshop/types.ts";
import type { CompanionsManifest } from "../../companions/types.ts";
import type { GearManifest } from "../../scene/equipmentVisuals.ts";
import type {
  CrystalFillerManifest,
  DungeonEquipManifest,
  GachaBannerId,
  GachaBannerPool,
  GachaPrizeSpec,
} from "../types.ts";
import {
  GachaTierClassifierFactory,
  createDefaultGachaTierFactory,
} from "./tierClassifierFactory.ts";

export interface BannerCatalogSources {
  readonly cashShop: CashShopManifest;
  readonly remaster: CashShopRemasterManifest | null;
  readonly gear: GearManifest;
  readonly companions: CompanionsManifest;
  readonly dungeonEquip: DungeonEquipManifest;
  readonly crystalFillers?: CrystalFillerManifest | null;
  readonly baseUrl?: string;
}

export interface ClassifiedHeroInventory {
  readonly heroId: string;
  readonly ibWeapons: readonly GachaPrizeSpec[];
  readonly ibAccessories: readonly GachaPrizeSpec[];
  readonly ibBodyPieces: readonly GachaPrizeSpec[];
  readonly regularCostumes: readonly GachaPrizeSpec[];
  readonly dungeonEquipment: readonly GachaPrizeSpec[];
  readonly crystalFillers: readonly GachaPrizeSpec[];
  readonly pets: readonly GachaPrizeSpec[];
  readonly mounts: readonly GachaPrizeSpec[];
}

export interface IBannerPoolBuilder {
  readonly bannerId: GachaBannerId;
  buildPool(inv: ClassifiedHeroInventory): GachaBannerPool;
}

function dedupe(list: readonly GachaPrizeSpec[]): GachaPrizeSpec[] {
  const seen = new Set<string>();
  const out: GachaPrizeSpec[] = [];
  for (const item of list) {
    if (!seen.has(item.id)) {
      seen.add(item.id);
      out.push(item);
    }
  }
  return out;
}

function prioritizeByRegex(list: readonly GachaPrizeSpec[], re: RegExp): GachaPrizeSpec[] {
  const hi: GachaPrizeSpec[] = [];
  const lo: GachaPrizeSpec[] = [];
  for (const it of list) {
    if (re.test(it.name)) hi.push(it);
    else lo.push(it);
  }
  return [...hi, ...lo];
}

function interleave(a: readonly GachaPrizeSpec[], b: readonly GachaPrizeSpec[]): GachaPrizeSpec[] {
  const out: GachaPrizeSpec[] = [];
  const max = Math.max(a.length, b.length);
  for (let i = 0; i < max; i++) {
    if (i < a.length) out.push(a[i]);
    if (i < b.length) out.push(b[i]);
  }
  return dedupe(out);
}

/** Ensures Astrid (`elesis`), who has no legacy Season-2 IB weapons, still showcases her signature prestige Claymores. */
function resolveHeroSuperRareWeapons(inv: ClassifiedHeroInventory): GachaPrizeSpec[] {
  if (inv.ibWeapons.length > 0) return [...inv.ibWeapons];
  return inv.regularCostumes
    .filter((c) => c.equipSlot === "costume_weapon")
    .slice(0, 6)
    .map((c) => ({
      ...c,
      tierId: "super_rare" as const,
      rarity: 5 as const,
      kind: "ib_weapon" as const,
      subtitle: "Super Rare · Sovereign Armament",
      slotTag: "IB Weapon",
      hasResonanceFx: true,
    }));
}

/**
 * Curates a balanced 4-slot Featured Super Rare showcase for Ice Burner banners:
 *   1. Featured IB Weapon (`ib_weapon`)
 *   2. Featured IB Wings / Back (`back_acc`)
 *   3. Featured IB Crown / Head / Weapon Guard (`head_acc` / `face_mid` / `weapon_acc`)
 *   4. Featured IB Hair (`costume_hair`) or second iconic IB Weapon
 */
function composeIceBurnerSuperRareSplit(
  inv: ClassifiedHeroInventory,
  weaponPriorityRe: RegExp,
  accPriorityRe: RegExp,
  poolCap: number
): { featured: GachaPrizeSpec[]; standard: GachaPrizeSpec[] } {
  const orderedWeapons = prioritizeByRegex(resolveHeroSuperRareWeapons(inv), weaponPriorityRe);
  const orderedAccs = prioritizeByRegex(inv.ibAccessories, accPriorityRe);

  const featured: GachaPrizeSpec[] = [];
  const used = new Set<string>();
  const takeFirst = (list: readonly GachaPrizeSpec[], pred: (p: GachaPrizeSpec) => boolean) => {
    const hit = list.find((p) => !used.has(p.id) && pred(p));
    if (hit) {
      used.add(hit.id);
      featured.push(hit);
    }
  };

  // Slot 1: Iconic IB Weapon
  takeFirst(orderedWeapons, () => true);
  // Slot 2: Iconic IB Wings / Back Accessory
  takeFirst(orderedAccs, (p) => p.equipSlot === "back_acc");
  // Slot 3: Iconic IB Crown / Mask / Weapon Accessory
  takeFirst(
    orderedAccs,
    (p) => p.equipSlot === "head_acc" || p.equipSlot === "face_mid" || p.equipSlot === "weapon_acc"
  );
  // Slot 4: Iconic IB Hair (or second IB Weapon / Accessory)
  takeFirst(orderedAccs, (p) => p.equipSlot === "costume_hair");
  takeFirst(orderedWeapons, () => true);
  takeFirst(orderedAccs, () => true);

  const topFeatured = featured.slice(0, 4);
  const combinedAll = interleave(orderedWeapons, orderedAccs);
  const remaining = combinedAll.filter((p) => !topFeatured.some((f) => f.id === p.id));
  const standard = dedupe(remaining.slice(0, poolCap).length >= 4 ? remaining.slice(0, poolCap) : combinedAll);

  return { featured: topFeatured, standard };
}

/** Ensures 4★ IB Body pool has depth even on Astrid (`elesis`) whose legacy IB body pieces are sparse. */
function buildIbBodyFallback(inv: ClassifiedHeroInventory): GachaPrizeSpec[] {
  if (inv.ibBodyPieces.length >= 10) return [...inv.ibBodyPieces];
  const highGradeRegular = inv.regularCostumes.filter(
    (c) =>
      c.equipSlot === "costume_top" ||
      c.equipSlot === "costume_bottom" ||
      c.equipSlot === "costume_gloves" ||
      c.equipSlot === "costume_shoes"
  );
  return dedupe([
    ...inv.ibBodyPieces,
    ...highGradeRegular.slice(0, 14).map((c) => ({
      ...c,
      tierId: "ib_rare" as const,
      rarity: 4 as const,
    })),
  ]);
}

/** Banner 1: Ice Burner Chronicle (Super Rare = IB Weapons, Hair, Wings, Crowns & Accessories; IB Rare = IB Body Pieces). */
export class IceBurnerBannerBuilder implements IBannerPoolBuilder {
  public readonly bannerId: GachaBannerId = "ib_starlight_choir";

  buildPool(inv: ClassifiedHeroInventory): GachaBannerPool {
    const sr = composeIceBurnerSuperRareSplit(
      inv,
      /Archangel|Salvatore Solace|Royal Blood|Royal Maid|Royal Servant|Nasod Lightsaber|Velder Imperial/i,
      /Archangel|Royal Blood|Salvatore|Wing|Halo|Crown|Gloria|Hair/i,
      44
    );
    const orderedIb = prioritizeByRegex(
      buildIbBodyFallback(inv),
      /Archangel|Royal Blood|Salvatore|Officer|Archdevil|Imperial|Royal Maid|Royal Servant/i
    );
    return {
      featuredSuperRare: sr.featured,
      standardSuperRare: sr.standard,
      featuredIbRare: dedupe(orderedIb.slice(0, 4)),
      standardIbRare: dedupe(orderedIb.slice(4, 44).length >= 10 ? orderedIb.slice(4, 44) : orderedIb),
      rareCostumes: dedupe(inv.regularCostumes.slice(0, 90)),
      commonEquipment: dedupe(inv.dungeonEquipment),
      crystalFillers: dedupe(inv.crystalFillers),
    };
  }
}

/** Banner 2: Dedicated Pets Banner (Super Rare = Animated 3D Pets ONLY — zero mounts!). */
export class PetsBannerBuilder implements IBannerPoolBuilder {
  public readonly bannerId: GachaBannerId = "companion_pets";

  buildPool(inv: ClassifiedHeroInventory): GachaBannerPool {
    const orderedPets = prioritizeByRegex(
      inv.pets,
      /Nine|Fox|Dragon|Hallow|Mystic|Ancient|Spirit|Unicorn|Reaper|Tree/i
    );
    const orderedIb = buildIbBodyFallback(inv);
    return {
      featuredSuperRare: dedupe(orderedPets.slice(0, 4)),
      standardSuperRare: dedupe(orderedPets.slice(4)),
      featuredIbRare: dedupe(orderedIb.slice(0, 4)),
      standardIbRare: dedupe(orderedIb.slice(4, 36).length >= 10 ? orderedIb.slice(4, 36) : orderedIb),
      rareCostumes: dedupe(inv.regularCostumes.slice(0, 80)),
      commonEquipment: dedupe(inv.dungeonEquipment),
      crystalFillers: dedupe(inv.crystalFillers),
    };
  }
}

/** Banner 3: Dedicated Mounts Banner (Super Rare = Animated 3D Riding Mounts ONLY — zero pets!). */
export class MountsBannerBuilder implements IBannerPoolBuilder {
  public readonly bannerId: GachaBannerId = "companion_mounts";

  buildPool(inv: ClassifiedHeroInventory): GachaBannerPool {
    const orderedMounts = prioritizeByRegex(
      inv.mounts,
      /Moby|Ice Hameling|Cockatigle|Phoru|Scorpion/i
    );
    const orderedIb = buildIbBodyFallback(inv);
    return {
      featuredSuperRare: dedupe(orderedMounts.slice(0, 2)),
      standardSuperRare: dedupe(orderedMounts),
      featuredIbRare: dedupe(orderedIb.slice(0, 4)),
      standardIbRare: dedupe(orderedIb.slice(4, 36).length >= 10 ? orderedIb.slice(4, 36) : orderedIb),
      rareCostumes: dedupe(inv.regularCostumes.slice(0, 80)),
      commonEquipment: dedupe(inv.dungeonEquipment),
      crystalFillers: dedupe(inv.crystalFillers),
    };
  }
}

/** Banner 4: Welcome Departure Banner (20% Off, 50 Pulls Max — Guaranteed Super Rare IB Weapon or Accessory). */
export class DepartureBannerBuilder implements IBannerPoolBuilder {
  public readonly bannerId: GachaBannerId = "departure_skies";

  buildPool(inv: ClassifiedHeroInventory): GachaBannerPool {
    const sr = composeIceBurnerSuperRareSplit(
      inv,
      /Archangel|Royal|Salvatore|Holy Unicorn|Gold Falcon/i,
      /Angel|Halo|Wing|Crown|Hair|Gloria/i,
      36
    );
    const orderedIb = buildIbBodyFallback(inv);
    return {
      featuredSuperRare: sr.featured,
      standardSuperRare: sr.standard,
      featuredIbRare: dedupe(orderedIb.slice(0, 4)),
      standardIbRare: dedupe(orderedIb.slice(4, 32).length >= 10 ? orderedIb.slice(4, 32) : orderedIb),
      rareCostumes: dedupe(inv.regularCostumes.slice(0, 70)),
      commonEquipment: dedupe(inv.dungeonEquipment),
      crystalFillers: dedupe(inv.crystalFillers),
    };
  }
}

/** Banner 5: Permanent Wanderer's Atelier Standard Banner (300-Pull Selector). */
export class StandardAtelierBannerBuilder implements IBannerPoolBuilder {
  public readonly bannerId: GachaBannerId = "wanderers_atelier";

  buildPool(inv: ClassifiedHeroInventory): GachaBannerPool {
    const sr = composeIceBurnerSuperRareSplit(
      inv,
      /Archdevil|Evil Tracer|Nasod|Dragon Knight|Yaksha|Glacial|Salvatore/i,
      /Archangel|Royal|Wing|Halo|Crown|Hair|Mask/i,
      48
    );
    const orderedIb = buildIbBodyFallback(inv);
    return {
      featuredSuperRare: sr.featured,
      standardSuperRare: sr.standard,
      featuredIbRare: dedupe(orderedIb.slice(0, 4)),
      standardIbRare: dedupe(orderedIb.slice(4, 40).length >= 10 ? orderedIb.slice(4, 40) : orderedIb),
      rareCostumes: dedupe(inv.regularCostumes.slice(0, 90)),
      commonEquipment: dedupe(inv.dungeonEquipment),
      crystalFillers: dedupe(inv.crystalFillers),
    };
  }
}

/** Open/Closed Banner Pool Factory orchestrating `GachaTierClassifierFactory` + `IBannerPoolBuilder`s. */
export class GachaBannerPoolFactory {
  public readonly tierFactory: GachaTierClassifierFactory;
  private readonly builders = new Map<GachaBannerId, IBannerPoolBuilder>();

  constructor(tierFactory = createDefaultGachaTierFactory()) {
    this.tierFactory = tierFactory;
  }

  public registerBuilder(builder: IBannerPoolBuilder): this {
    this.builders.set(builder.bannerId, builder);
    return this;
  }

  public classifyForHero(heroId: string, sources: BannerCatalogSources): ClassifiedHeroInventory {
    const normHero = heroId.trim().toLowerCase() || "elsword";
    const ctx = {
      baseUrl: (sources.baseUrl ?? "/staging/assets").replace(/\/$/, ""),
      remaster: sources.remaster,
      gear: sources.gear,
    };

    const ibWeapons: GachaPrizeSpec[] = [];
    const ibAccessories: GachaPrizeSpec[] = [];
    const ibBodyPieces: GachaPrizeSpec[] = [];
    const regularCostumes: GachaPrizeSpec[] = [];
    const dungeonEquipment: GachaPrizeSpec[] = [];
    const crystalFillers: GachaPrizeSpec[] = [];
    const pets: GachaPrizeSpec[] = [];
    const mounts: GachaPrizeSpec[] = [];

    // 0. Classify authentic JoySwordCloud Quest & Dungeon Stars, Crystals, Stones & Shards (`Crystal Relic` 1★)
    for (const entry of sources.crystalFillers?.items ?? []) {
      const prize = this.tierFactory.classify({ kind: "crystal_filler", entry }, ctx);
      if (prize && prize.kind === "crystal_filler") crystalFillers.push(prize);
    }

    // 1. Classify real JoySwordCloud Dungeon & NPC Equipment (`Equipment` 2★)
    for (const entry of sources.dungeonEquip.items) {
      if (entry.heroId !== normHero && entry.heroId !== "all") continue;
      const prize = this.tierFactory.classify({ kind: "dungeon_equip", entry }, ctx);
      if (prize && prize.kind === "dungeon_equipment") dungeonEquipment.push(prize);
    }

    // 2. Classify Cash Shop Costumes & Ice Burner items (`Rare` 3★ / `IB Rare` 4★ / `Super Rare` 5★)
    for (const product of sources.cashShop.products) {
      if (product.heroId !== normHero && product.heroId !== "all") continue;
      const pidStr = String(product.productId ?? product.productNo);
      const gear = sources.gear.items[pidStr] ?? sources.gear.items[String(product.productNo)] ?? null;
      const prize = this.tierFactory.classify({ kind: "cashshop_product", product, gear }, ctx);
      if (!prize) continue;
      if (prize.kind === "ib_weapon") ibWeapons.push(prize);
      else if (prize.kind === "ib_accessory_hair") ibAccessories.push(prize);
      else if (prize.kind === "ib_body_piece") ibBodyPieces.push(prize);
      else if (prize.kind === "regular_costume") regularCostumes.push(prize);
    }

    // 3. Classify Animated 3D Pets (`Super Rare` 5★ on Dedicated Pets Banner)
    for (const pet of sources.companions.pets) {
      const prize = this.tierFactory.classify({ kind: "pet", pet }, ctx);
      if (prize) pets.push(prize);
    }

    // 4. Classify Animated 3D Riding Mounts (`Super Rare` 5★ on Dedicated Mounts Banner)
    for (const mount of sources.companions.mounts) {
      const prize = this.tierFactory.classify({ kind: "mount", mount }, ctx);
      if (prize) mounts.push(prize);
    }

    return {
      heroId: normHero,
      ibWeapons: dedupe(ibWeapons),
      ibAccessories: dedupe(ibAccessories),
      ibBodyPieces: dedupe(ibBodyPieces),
      regularCostumes: dedupe(regularCostumes),
      dungeonEquipment: dedupe(dungeonEquipment),
      crystalFillers: dedupe(crystalFillers),
      pets: dedupe(pets),
      mounts: dedupe(mounts),
    };
  }

  public buildPool(
    bannerId: GachaBannerId,
    heroId: string,
    sources: BannerCatalogSources
  ): GachaBannerPool {
    const builder = this.builders.get(bannerId);
    if (!builder) {
      throw new Error(`No IBannerPoolBuilder registered for banner '${bannerId}'`);
    }
    const classified = this.classifyForHero(heroId, sources);
    return builder.buildPool(classified);
  }
}

export function createDefaultBannerPoolFactory(): GachaBannerPoolFactory {
  return new GachaBannerPoolFactory(createDefaultGachaTierFactory())
    .registerBuilder(new IceBurnerBannerBuilder())
    .registerBuilder(new PetsBannerBuilder())
    .registerBuilder(new MountsBannerBuilder())
    .registerBuilder(new DepartureBannerBuilder())
    .registerBuilder(new StandardAtelierBannerBuilder());
}
