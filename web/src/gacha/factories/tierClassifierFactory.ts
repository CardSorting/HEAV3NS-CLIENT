/**
 * Open/Closed Gacha Rarity Tier Classifier Factory (`gacha/factories/tierClassifierFactory.ts`).
 *
 * Cleanly separates every item archetype into its exact canonical rarity tier via
 * 7 registered `IGachaTierHandler` strategies (zero sprawling if/else monoliths):
 *   1. `MountSuperRareHandler`              -> `super_rare` (5★) — Animated 3D Riding Mounts
 *   2. `PetSuperRareHandler`                -> `super_rare` (5★) — Animated 3D Pets
 *   3. `IceBurnerWeaponSuperRareHandler`    -> `super_rare` (5★) — Ice Burner Weapons (`EP_WEAPON_HAND`)
 *   4. `IceBurnerAccessorySuperRareHandler` -> `super_rare` (5★) — IB Hair, Wings, Crowns, Halos & All IB Accessories
 *   5. `IceBurnerBodyRareHandler`           -> `ib_rare`    (4★) — IB Body Pieces (`Top`, `Bottom`, `Gloves`, `Shoes`)
 *   6. `RegularCostumeRareHandler`          -> `rare`       (3★) — Non-Ice-Burner Regular Costumes
 *   7. `DungeonEquipmentCommonHandler`      -> `common`     (2★) — JoySwordCloud Dungeon & NPC Equipment
 *                                                                 (`Weapon`, `Top`, `Bottom`, `Gloves`, `Shoes`)
 */
import { sanitizeBrandText } from "../../branding/brandIdentity.ts";
import type { CashShopProductSpec, CashShopRemasterManifest } from "../../cashshop/types.ts";
import type { MountSpec, PetSpec } from "../../companions/types.ts";
import type { EquipSlotId } from "../../inventory/types.ts";
import type { GearManifest, GearManifestEntry } from "../../scene/equipmentVisuals.ts";
import type {
  CrystalFillerEntry,
  DungeonEquipEntry,
  GachaPrizeSpec,
  GachaRarity,
  GachaTierId,
} from "../types.ts";

export const ICE_BURNER_SERIES_RE =
  /Salvatore|Archangel|Archdevil|Royal Blood|Royal Maid|Royal Servant|Royal Battle|El Search Party Officer|Velder Imperial|Evil Tracer|Nasod Battle|Nasod Lightsaber|Nasod Shining|Nasod Rail|Dragon Knight|Yaksha|Glacial|Henir|Hameling|Shadow Incubus|Holy Unicorn|Imperial Guard|Gold Falcon|Velder Academy|Thanatos|Grace Fairy|Dark Shadows?|Hamel Navy|Hamel Arctic|Monster Hunter|El Officer|Seraphim|Celestial Master|Miracle Alchemist|Millennium Fox|Archpriest|Elpheus|Solace|Denif|Ventus|Gaia|Ebalon|Rosso|Ignition|Caligo|Perkisas|Time Master|Ice Burner/i;

const IB_BODY_POSITIONS = new Set([
  "EP_DEFENCE_BODY",
  "EP_DEFENCE_LEG",
  "EP_DEFENCE_HAND",
  "EP_DEFENCE_FOOT",
]);

const IB_ACCESSORY_POSITIONS = new Set([
  "EP_DEFENCE_HAIR",
  "EP_AC_BODY",
  "EP_AC_FACE1",
  "EP_AC_FACE2",
  "EP_AC_FACE3",
  "EP_AC_LEG",
  "EP_AC_ARM",
  "EP_AC_WEAPON",
]);

const REGULAR_COSTUME_POSITIONS = new Set([
  "EP_DEFENCE_HAIR",
  "EP_DEFENCE_BODY",
  "EP_DEFENCE_LEG",
  "EP_DEFENCE_HAND",
  "EP_DEFENCE_FOOT",
  "EP_ONEPIECE_FASHION",
  "EP_WEAPON_HAND",
  "EP_AC_BODY",
  "EP_AC_FACE1",
  "EP_AC_FACE2",
  "EP_AC_FACE3",
  "EP_AC_LEG",
  "EP_AC_ARM",
  "EP_AC_WEAPON",
]);

const EQUIP_POS_TO_COSTUME_SLOT: Readonly<Record<string, EquipSlotId>> = {
  EP_DEFENCE_HAIR: "costume_hair",
  EP_DEFENCE_BODY: "costume_top",
  EP_DEFENCE_LEG: "costume_bottom",
  EP_DEFENCE_HAND: "costume_gloves",
  EP_DEFENCE_FOOT: "costume_shoes",
  EP_ONEPIECE_FASHION: "costume_suit",
  EP_WEAPON_HAND: "costume_weapon",
  EP_AC_FACE1: "head_acc",
  EP_AC_FACE2: "face_mid",
  EP_AC_FACE3: "face_bot",
  EP_AC_BODY: "back_acc",
  EP_AC_LEG: "bottom_acc",
  EP_AC_ARM: "arm_acc",
  EP_AC_WEAPON: "weapon_acc",
};

export type GachaClassifiableCandidate =
  | { kind: "crystal_filler"; entry: CrystalFillerEntry }
  | { kind: "dungeon_equip"; entry: DungeonEquipEntry }
  | { kind: "cashshop_product"; product: CashShopProductSpec; gear: GearManifestEntry | null }
  | { kind: "mount"; mount: MountSpec }
  | { kind: "pet"; pet: PetSpec };

export interface GachaClassifierContext {
  readonly baseUrl: string;
  readonly remaster: CashShopRemasterManifest | null;
  readonly gear: GearManifest;
}

export interface IGachaTierHandler {
  readonly id: string;
  readonly tierId: GachaTierId;
  readonly rarity: GachaRarity;
  readonly priority: number;
  matches(candidate: GachaClassifiableCandidate): boolean;
  buildPrize(candidate: GachaClassifiableCandidate, ctx: GachaClassifierContext): GachaPrizeSpec | null;
}

export function isIceBurnerProduct(p: Pick<CashShopProductSpec, "name" | "sourceImage">): boolean {
  return ICE_BURNER_SERIES_RE.test(p.name || "");
}

function resolveRemasteredIcon(
  rawIcon: string | undefined,
  remaster: CashShopRemasterManifest | null,
  baseUrl: string
): string | null {
  if (!rawIcon || !remaster?.icons) return null;
  const clean = rawIcon.replace(/^\/+/, "").replace(/^staging\/assets\//, "");
  const mapped = remaster.icons[clean];
  return mapped ? `${baseUrl}/${mapped.replace(/^\/+/, "")}` : null;
}

function resolveProductIcon(
  rawIcon: string | undefined,
  remaster: CashShopRemasterManifest | null,
  baseUrl: string
): string | null {
  if (!rawIcon) return null;
  const remastered = resolveRemasteredIcon(rawIcon, remaster, baseUrl);
  if (remastered) return remastered;
  const clean = rawIcon.replace(/^\/+/, "").replace(/^staging\/assets\//, "");
  return `${baseUrl}/${clean}`;
}

function isPermanentSingleProduct(product: CashShopProductSpec, gear: GearManifestEntry | null): boolean {
  if (!gear) return false;
  if (product.packageItems && product.packageItems.length > 0) return false;
  if (product.period > 0 || /\(14 Days\)/i.test(product.name)) return false;
  return true;
}

/** 1. Super Rare (5★) — Animated 3D Riding Mounts (Dedicated Mounts Banner). */
export class MountSuperRareHandler implements IGachaTierHandler {
  public readonly id = "mount_super_rare";
  public readonly tierId: GachaTierId = "super_rare";
  public readonly rarity: GachaRarity = 5;
  public readonly priority = 10;

  matches(c: GachaClassifiableCandidate): boolean {
    return c.kind === "mount";
  }

  buildPrize(c: GachaClassifiableCandidate, ctx: GachaClassifierContext): GachaPrizeSpec | null {
    if (c.kind !== "mount") return null;
    const icon =
      resolveRemasteredIcon(c.mount.iconPath, ctx.remaster, ctx.baseUrl) ??
      `${ctx.baseUrl}/${c.mount.iconPath.replace(/^\/+/, "")}`;
    return {
      id: `mount_${c.mount.id}`,
      tierId: this.tierId,
      rarity: this.rarity,
      kind: "riding_mount",
      name: sanitizeBrandText(c.mount.name),
      subtitle: `Super Rare Riding Mount · All Heroes`,
      slotTag: "3D Mount",
      icon,
      heroId: "all",
      companionId: c.mount.id,
      companionKind: "mount",
      hasResonanceFx: true,
      storyVignetteTitle: `Skybound Ride: ${sanitizeBrandText(c.mount.name)}`,
      loreEpigraph: sanitizeBrandText(c.mount.description || "A swift 3D mount for gliding across Astralyn."),
    };
  }
}

/** 2. Super Rare (5★) — Animated 3D Pets (Dedicated Pets Banner). */
export class PetSuperRareHandler implements IGachaTierHandler {
  public readonly id = "pet_super_rare";
  public readonly tierId: GachaTierId = "super_rare";
  public readonly rarity: GachaRarity = 5;
  public readonly priority = 20;

  matches(c: GachaClassifiableCandidate): boolean {
    return c.kind === "pet";
  }

  buildPrize(c: GachaClassifiableCandidate, ctx: GachaClassifierContext): GachaPrizeSpec | null {
    if (c.kind !== "pet") return null;
    const icon =
      resolveRemasteredIcon(c.pet.iconPath, ctx.remaster, ctx.baseUrl) ??
      `${ctx.baseUrl}/${c.pet.iconPath.replace(/^\/+/, "")}`;
    const fam = sanitizeBrandText(c.pet.family || "Spirit");
    return {
      id: `pet_${c.pet.id}`,
      tierId: this.tierId,
      rarity: this.rarity,
      kind: "spirit_pet",
      name: sanitizeBrandText(c.pet.name),
      subtitle: `Super Rare ${fam} Pet · All Heroes`,
      slotTag: "3D Pet",
      icon,
      heroId: "all",
      companionId: c.pet.id,
      companionKind: "pet",
      hasResonanceFx: true,
      storyVignetteTitle: `Bonded Companion: ${sanitizeBrandText(c.pet.name)}`,
      loreEpigraph: `Loyal 3D companion with ${c.pet.clips?.length ?? 12} animated social emotes.`,
    };
  }
}

/**
 * 3. Super Rare (5★) — Ice Burner Weapons (`EP_WEAPON_HAND`).
 *    Covers every iconic Ice Burner weapon series (Salvatore, Archangel, Archdevil,
 *    Royal Blood, Royal Maid/Servant, Nasod Battle/Lightsaber/Rail Gun, Evil Tracer,
 *    Velder Imperial Guard, Diamond Yaksha, Glacial, Dragon Knight, Henir, etc.).
 */
export class IceBurnerWeaponSuperRareHandler implements IGachaTierHandler {
  public readonly id = "ib_weapon_super_rare";
  public readonly tierId: GachaTierId = "super_rare";
  public readonly rarity: GachaRarity = 5;
  public readonly priority = 25;

  matches(c: GachaClassifiableCandidate): boolean {
    if (c.kind !== "cashshop_product") return false;
    if (!isPermanentSingleProduct(c.product, c.gear)) return false;
    const pos = c.product.equipPos || c.gear?.equipPos || "";
    return pos === "EP_WEAPON_HAND" && isIceBurnerProduct(c.product);
  }

  buildPrize(c: GachaClassifiableCandidate, ctx: GachaClassifierContext): GachaPrizeSpec | null {
    if (c.kind !== "cashshop_product" || !c.gear) return null;
    const p = c.product;
    const icon = resolveProductIcon(p.icon, ctx.remaster, ctx.baseUrl);
    if (!icon) return null;
    return {
      id: `prod_${p.productNo}`,
      tierId: this.tierId,
      rarity: this.rarity,
      kind: "ib_weapon",
      name: sanitizeBrandText(p.name),
      subtitle: `Super Rare · Ice Burner Weapon`,
      slotTag: "IB Weapon",
      icon,
      heroId: p.heroId || "all",
      equipSlot: "costume_weapon",
      productNo: p.productNo,
      gearKey: String(p.productId ?? p.productNo),
      hasResonanceFx: true,
      storyVignetteTitle: `Sovereign Armament: ${sanitizeBrandText(p.name)}`,
      loreEpigraph: sanitizeBrandText(
        p.description || "A radiant Ice Burner signature weapon forged in the Astralyn vaults."
      ),
    };
  }
}

/**
 * 4. Super Rare (5★) — Ice Burner Accessories & Hair (`EP_DEFENCE_HAIR`, `EP_AC_BODY`,
 *    `EP_AC_FACE1/2/3`, `EP_AC_LEG`, `EP_AC_ARM`, `EP_AC_WEAPON`), plus universal
 *    prestige animated wings/halos/crowns so all 8 heroes share full parity.
 */
export class IceBurnerAccessorySuperRareHandler implements IGachaTierHandler {
  public readonly id = "ib_accessory_super_rare";
  public readonly tierId: GachaTierId = "super_rare";
  public readonly rarity: GachaRarity = 5;
  public readonly priority = 30;

  matches(c: GachaClassifiableCandidate): boolean {
    if (c.kind !== "cashshop_product") return false;
    if (!isPermanentSingleProduct(c.product, c.gear)) return false;
    const { product, gear } = c;
    const pos = product.equipPos || gear?.equipPos || "";
    if (!IB_ACCESSORY_POSITIONS.has(pos)) return false;
    if (isIceBurnerProduct(product)) return true;
    const isUniversalPrestigeWingCrown =
      product.heroId === "all" &&
      Boolean(gear?.selfSkinned || gear?.hasAnimation) &&
      /Wing|Halo|Crown|Gloria|Cloak|Spectral/i.test(product.name);
    return isUniversalPrestigeWingCrown;
  }

  buildPrize(c: GachaClassifiableCandidate, ctx: GachaClassifierContext): GachaPrizeSpec | null {
    if (c.kind !== "cashshop_product" || !c.gear) return null;
    const p = c.product;
    const icon = resolveProductIcon(p.icon, ctx.remaster, ctx.baseUrl);
    if (!icon) return null;
    const pos = p.equipPos || c.gear.equipPos || "";
    const slotTag =
      pos === "EP_DEFENCE_HAIR"
        ? "IB Hair"
        : pos === "EP_AC_BODY"
          ? "IB Wings"
          : pos === "EP_AC_FACE1" || pos === "EP_AC_FACE2"
            ? "IB Crown"
            : pos === "EP_AC_WEAPON"
              ? "IB Weapon Acc"
              : "IB Accessory";
    const fullLabel =
      pos === "EP_DEFENCE_HAIR"
        ? "Ice Burner Hair"
        : pos === "EP_AC_BODY"
          ? "Ice Burner Wings / Back"
          : pos === "EP_AC_FACE1" || pos === "EP_AC_FACE2"
            ? "Ice Burner Crown / Headpiece"
            : pos === "EP_AC_WEAPON"
              ? "Ice Burner Weapon Guard"
              : "Ice Burner Accessory";
    return {
      id: `prod_${p.productNo}`,
      tierId: this.tierId,
      rarity: this.rarity,
      kind: "ib_accessory_hair",
      name: sanitizeBrandText(p.name),
      subtitle: `Super Rare · ${fullLabel}`,
      slotTag,
      icon,
      heroId: p.heroId || "all",
      equipSlot: EQUIP_POS_TO_COSTUME_SLOT[pos],
      productNo: p.productNo,
      gearKey: String(p.productId ?? p.productNo),
      hasResonanceFx: Boolean(c.gear.hasAnimation || c.gear.selfSkinned || c.gear.attachedMeshes?.length),
      storyVignetteTitle: `Sovereign Relic: ${sanitizeBrandText(p.name)}`,
      loreEpigraph: sanitizeBrandText(p.description || "A coveted celestial relic forged from the Ice Burner vaults."),
    };
  }
}

/** 5. IB Rare (4★) — Ice Burner Body Pieces (`Top`, `Bottom`, `Gloves`, `Shoes`). */
export class IceBurnerBodyRareHandler implements IGachaTierHandler {
  public readonly id = "ib_body_rare";
  public readonly tierId: GachaTierId = "ib_rare";
  public readonly rarity: GachaRarity = 4;
  public readonly priority = 40;

  matches(c: GachaClassifiableCandidate): boolean {
    if (c.kind !== "cashshop_product") return false;
    if (!isPermanentSingleProduct(c.product, c.gear)) return false;
    const pos = c.product.equipPos || c.gear?.equipPos || "";
    return IB_BODY_POSITIONS.has(pos) && isIceBurnerProduct(c.product);
  }

  buildPrize(c: GachaClassifiableCandidate, ctx: GachaClassifierContext): GachaPrizeSpec | null {
    if (c.kind !== "cashshop_product" || !c.gear) return null;
    const p = c.product;
    const icon = resolveProductIcon(p.icon, ctx.remaster, ctx.baseUrl);
    if (!icon) return null;
    const pos = p.equipPos || c.gear.equipPos || "";
    const pieceLabel =
      pos === "EP_DEFENCE_BODY"
        ? "Top"
        : pos === "EP_DEFENCE_LEG"
          ? "Bottom"
          : pos === "EP_DEFENCE_HAND"
            ? "Gloves"
            : "Shoes";
    return {
      id: `prod_${p.productNo}`,
      tierId: this.tierId,
      rarity: this.rarity,
      kind: "ib_body_piece",
      name: sanitizeBrandText(p.name),
      subtitle: `Ice Burner ${pieceLabel}`,
      slotTag: `IB ${pieceLabel}`,
      icon,
      heroId: p.heroId || "all",
      equipSlot: EQUIP_POS_TO_COSTUME_SLOT[pos],
      productNo: p.productNo,
      gearKey: String(p.productId ?? p.productNo),
      hasResonanceFx: false,
      loreEpigraph: sanitizeBrandText(p.description || "Woven Ice Burner raiment tailored for Astralyn."),
    };
  }
}

/** 6. Rare (3★) — Non-Ice-Burner Regular Costumes (Boutique Fashion & Roleplay Suits). */
export class RegularCostumeRareHandler implements IGachaTierHandler {
  public readonly id = "regular_costume_rare";
  public readonly tierId: GachaTierId = "rare";
  public readonly rarity: GachaRarity = 3;
  public readonly priority = 50;

  matches(c: GachaClassifiableCandidate): boolean {
    if (c.kind !== "cashshop_product") return false;
    if (!isPermanentSingleProduct(c.product, c.gear)) return false;
    if (isIceBurnerProduct(c.product)) return false;
    const pos = c.product.equipPos || c.gear?.equipPos || "";
    return REGULAR_COSTUME_POSITIONS.has(pos);
  }

  buildPrize(c: GachaClassifiableCandidate, ctx: GachaClassifierContext): GachaPrizeSpec | null {
    if (c.kind !== "cashshop_product" || !c.gear) return null;
    const p = c.product;
    const icon = resolveProductIcon(p.icon, ctx.remaster, ctx.baseUrl);
    if (!icon) return null;
    const pos = p.equipPos || c.gear.equipPos || "";
    return {
      id: `prod_${p.productNo}`,
      tierId: this.tierId,
      rarity: this.rarity,
      kind: "regular_costume",
      name: sanitizeBrandText(p.name),
      subtitle: `Boutique Costume · ${p.categoryLabel || "Fashion"}`,
      slotTag: "Costume",
      icon,
      heroId: p.heroId || "all",
      equipSlot: EQUIP_POS_TO_COSTUME_SLOT[pos],
      productNo: p.productNo,
      gearKey: String(p.productId ?? p.productNo),
      loreEpigraph: sanitizeBrandText(p.description || "Signature fashion from the Celestial Atelier."),
    };
  }
}

/** 7. Common (2★) — Original JoySwordCloud Dungeon & NPC Equipment (Weapon, Top, Bottom, Gloves, Shoes). */
export class DungeonEquipmentCommonHandler implements IGachaTierHandler {
  public readonly id = "dungeon_equipment_common";
  public readonly tierId: GachaTierId = "common";
  public readonly rarity: GachaRarity = 2;
  public readonly priority = 60;

  matches(c: GachaClassifiableCandidate): boolean {
    return c.kind === "dungeon_equip";
  }

  buildPrize(c: GachaClassifiableCandidate, ctx: GachaClassifierContext): GachaPrizeSpec | null {
    if (c.kind !== "dungeon_equip") return null;
    const e = c.entry;
    const slotLabel =
      e.equipSlot === "weapon"
        ? "Weapon"
        : e.equipSlot === "top"
          ? "Top Armor"
          : e.equipSlot === "bottom"
            ? "Bottom Armor"
            : e.equipSlot === "gloves"
              ? "Gloves"
              : "Shoes";
    return {
      id: `deq_${e.itemId}`,
      tierId: this.tierId,
      rarity: this.rarity,
      kind: "dungeon_equipment",
      name: sanitizeBrandText(e.name),
      subtitle: `Dungeon / NPC Equipment · ${slotLabel}`,
      slotTag: slotLabel,
      icon: `${ctx.baseUrl}/${e.icon.replace(/^\/+/, "")}`,
      heroId: e.heroId,
      equipSlot: e.equipSlot,
      dungeonEquipItemId: e.itemId,
      gearKey: e.glbPath ? String(e.itemId) : undefined,
      loreEpigraph: sanitizeBrandText(e.description || "Classic armorer & dungeon drop equipment."),
    };
  }
}

/** 8. Crystal Filler Relic (1★) — Authentic JoySwordCloud Quest & Dungeon Stars, Crystals, Stones & Shards (Break Apart for New Rolls!). */
export class CrystalFillerHandler implements IGachaTierHandler {
  public readonly id = "crystal_filler_relic";
  public readonly tierId: GachaTierId = "crystal_filler";
  public readonly rarity: GachaRarity = 1;
  public readonly priority = 70;

  matches(c: GachaClassifiableCandidate): boolean {
    return c.kind === "crystal_filler";
  }

  buildPrize(c: GachaClassifiableCandidate, ctx: GachaClassifierContext): GachaPrizeSpec | null {
    if (c.kind !== "crystal_filler") return null;
    const e = c.entry;
    return {
      id: `cf_${e.itemId}`,
      tierId: this.tierId,
      rarity: this.rarity,
      kind: "crystal_filler",
      name: sanitizeBrandText(e.name),
      subtitle: `${e.gradeLabel} · Break → +${e.shatterAstrals} ✦ · +${e.shatterShards} ✧`,
      slotTag: e.gradeLabel,
      icon: `${ctx.baseUrl}/${e.icon.replace(/^\/+/, "")}`,
      heroId: "all",
      crystalItemId: e.itemId,
      crystalGrade: e.grade,
      shatterAstrals: e.shatterAstrals,
      shatterShards: e.shatterShards,
      loreEpigraph: sanitizeBrandText(e.description),
    };
  }
}

/** Open/Closed Registry classifying any item candidate into its canonical HEAV3NS Gacha Tier. */
export class GachaTierClassifierFactory {
  private handlers: IGachaTierHandler[] = [];

  public register(handler: IGachaTierHandler): this {
    this.handlers = this.handlers.filter((h) => h.id !== handler.id);
    this.handlers.push(handler);
    this.handlers.sort((a, b) => a.priority - b.priority);
    return this;
  }

  public getHandlers(): readonly IGachaTierHandler[] {
    return this.handlers;
  }

  public classify(
    candidate: GachaClassifiableCandidate,
    ctx: GachaClassifierContext
  ): GachaPrizeSpec | null {
    for (const h of this.handlers) {
      if (h.matches(candidate)) {
        return h.buildPrize(candidate, ctx);
      }
    }
    return null;
  }
}

export function createDefaultGachaTierFactory(): GachaTierClassifierFactory {
  return new GachaTierClassifierFactory()
    .register(new MountSuperRareHandler())
    .register(new PetSuperRareHandler())
    .register(new IceBurnerWeaponSuperRareHandler())
    .register(new IceBurnerAccessorySuperRareHandler())
    .register(new IceBurnerBodyRareHandler())
    .register(new RegularCostumeRareHandler())
    .register(new DungeonEquipmentCommonHandler())
    .register(new CrystalFillerHandler());
}
