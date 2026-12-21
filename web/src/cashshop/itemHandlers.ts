/**
 * Concrete Cash Shop Item Behavior Handlers instantiated by `CashShopItemFactory`.
 *
 * Each handler encapsulates category-specific delivery, bag routing, stat/restoration
 * semantics, and package unpacking rules so the shop UI & state store stay 100% decoupled.
 */
import type {
  CashShopDeliveredBagItem,
  CashShopItemHandler,
  CashShopProductSpec,
} from "./types";

const UNIT_TYPE_HERO_MAP: Record<string, string> = {
  UT_ELSWORD: "elsword",
  UT_ARME: "aisha",
  UT_LIRE: "rena",
  UT_RAVEN: "raven",
  UT_EVE: "eve",
  UT_CHUNG: "chung",
  UT_ARA: "ara",
  UT_ELESIS: "elesis",
  UT_NONE: "all",
};

export function resolveSpecHeroId(heroId?: string, unitType?: string): string {
  if (heroId) return heroId;
  if (unitType && UNIT_TYPE_HERO_MAP[unitType]) return UNIT_TYPE_HERO_MAP[unitType];
  return "all";
}

function iconPath(spec: CashShopProductSpec, baseUrl: string): string {
  return `${baseUrl}/${spec.icon}`;
}

export class CostumeItemHandler implements CashShopItemHandler {
  readonly archetype = "costume" as const;
  readonly badgeLabel = "COSTUME";
  readonly deliveryHint = "Delivers to Equipment Bag (Avatar Costume)";

  buildClaimDeliveries(
    spec: CashShopProductSpec,
    quantity: number,
    baseUrl: string
  ): CashShopDeliveredBagItem[] {
    return [
      {
        id: `cs_costume_${spec.productId}`,
        productId: spec.productId,
        tab: "equip",
        name: spec.name,
        icon: iconPath(spec, baseUrl),
        qty: Math.max(1, quantity * spec.quantity),
        desc: `[Cash Costume · ${spec.categoryLabel}] ${spec.description}`,
        equipSlot: spec.equipPos || spec.categoryLabel,
        isCashAvatar: true,
        categoryLabel: spec.categoryLabel,
        heroId: resolveSpecHeroId(spec.heroId, spec.unitType),
        unitType: spec.unitType,
      },
    ];
  }
}

export class AccessoryItemHandler implements CashShopItemHandler {
  readonly archetype = "accessory" as const;
  readonly badgeLabel = "ACCESSORY";
  readonly deliveryHint = "Delivers to Equipment Bag (Accessory Slot)";

  buildClaimDeliveries(
    spec: CashShopProductSpec,
    quantity: number,
    baseUrl: string
  ): CashShopDeliveredBagItem[] {
    const ep = (spec.equipPos ?? "").toUpperCase();
    const isAvatarGear =
      ep.startsWith("EP_DEFENCE_") || ep === "EP_WEAPON_HAND" || ep === "EP_ONEPIECE_FASHION";
    return [
      {
        id: `cs_acc_${spec.productId}`,
        productId: spec.productId,
        tab: "equip",
        name: spec.name,
        icon: iconPath(spec, baseUrl),
        qty: Math.max(1, quantity * spec.quantity),
        desc: `[Cash Accessory · ${spec.categoryLabel}] ${spec.description}`,
        equipSlot: spec.equipPos || spec.categoryLabel,
        isCashAvatar: isAvatarGear,
        categoryLabel: spec.categoryLabel,
        heroId: resolveSpecHeroId(spec.heroId, spec.unitType),
        unitType: spec.unitType,
      },
    ];
  }
}

export class ConsumableItemHandler implements CashShopItemHandler {
  readonly archetype = "consumable" as const;
  readonly badgeLabel = "USABLE";
  readonly deliveryHint = "Delivers to Consumables Bag (Use from Bag)";

  buildClaimDeliveries(
    spec: CashShopProductSpec,
    quantity: number,
    baseUrl: string
  ): CashShopDeliveredBagItem[] {
    const lower = spec.name.toLowerCase();
    const isComplete = lower.includes("complete") || lower.includes("recovery");
    const isMana = lower.includes("mana") || lower.includes("mp");
    const isHp = lower.includes("potion") && !isMana && !isComplete;

    return [
      {
        id: `cs_use_${spec.productId}`,
        productId: spec.productId,
        tab: "consume",
        name: spec.name,
        icon: iconPath(spec, baseUrl),
        qty: Math.max(1, quantity * spec.quantity),
        desc: `[Cash Usable · ${spec.categoryLabel}] ${spec.description}`,
        hpRestore: isHp ? 4500 : undefined,
        mpRestore: isMana ? 150 : undefined,
        fullRecovery: isComplete ? true : undefined,
        cdSecs: isComplete || isMana || isHp ? 2 : undefined,
      },
    ];
  }
}

export class SetupItemHandler implements CashShopItemHandler {
  readonly archetype = "setup" as const;
  readonly badgeLabel = "UPGRADE";
  readonly deliveryHint = "Delivers to Special Bag (Account / Slot Upgrade)";

  buildClaimDeliveries(
    spec: CashShopProductSpec,
    quantity: number,
    baseUrl: string
  ): CashShopDeliveredBagItem[] {
    return [
      {
        id: `cs_setup_${spec.productId}`,
        productId: spec.productId,
        tab: "special",
        name: spec.name,
        icon: iconPath(spec, baseUrl),
        qty: Math.max(1, quantity * spec.quantity),
        desc: `[Setup Upgrade · ${spec.categoryLabel}] ${spec.description}`,
      },
    ];
  }
}

export class PackageBundleHandler implements CashShopItemHandler {
  readonly archetype = "package" as const;
  readonly badgeLabel = "BUNDLE";
  readonly deliveryHint = "Unpacks full costume / item bundle into Bag";

  buildClaimDeliveries(
    spec: CashShopProductSpec,
    quantity: number,
    baseUrl: string
  ): CashShopDeliveredBagItem[] {
    const qty = Math.max(1, quantity);
    if (spec.packageItems.length > 0) {
      return spec.packageItems.map((comp) => {
        const compHero = resolveSpecHeroId(comp.heroId ?? spec.heroId, comp.unitType ?? spec.unitType);
        const compIcon = comp.icon ? `${baseUrl}/${comp.icon}` : iconPath(spec, baseUrl);
        const compEp = (comp.equipPos ?? "").toUpperCase();
        const isAccComp = compEp.startsWith("EP_AC_");
        return {
          id: `cs_pkg_${spec.productId}_${comp.item_id}`,
          productId: comp.item_id,
          tab: "equip" as const,
          name: comp.name,
          icon: compIcon,
          qty,
          desc: `[Unpacked from ${spec.name}] Authentic Cash Shop package piece.`,
          equipSlot: comp.equipPos || comp.name,
          isCashAvatar: !isAccComp,
          categoryLabel: spec.categoryLabel,
          heroId: compHero,
          unitType: comp.unitType ?? spec.unitType,
        };
      });
    }
    return [
      {
        id: `cs_pkg_${spec.productId}`,
        productId: spec.productId,
        tab: "special",
        name: spec.name,
        icon: iconPath(spec, baseUrl),
        qty: Math.max(1, qty * spec.quantity),
        desc: `[Cash Package] ${spec.description}`,
      },
    ];
  }
}

export class SummonItemHandler implements CashShopItemHandler {
  readonly archetype = "summon" as const;
  readonly badgeLabel = "COMPANION";
  readonly deliveryHint = "Permanently unlocks in Companions Gallery (U)";

  buildClaimDeliveries(
    spec: CashShopProductSpec,
    quantity: number,
    baseUrl: string
  ): CashShopDeliveredBagItem[] {
    const kind =
      spec.companionKind === "mount" || spec.categoryNo === 63
        ? "Mount"
        : spec.companionKind === "pet" || spec.categoryNo === 61
          ? "Pet"
          : "Pet Care";
    return [
      {
        id: `cs_summon_${spec.productId}`,
        productId: spec.productId,
        tab: "special",
        name: spec.name,
        icon: iconPath(spec, baseUrl),
        qty: Math.max(1, quantity * spec.quantity),
        desc: `[${kind} Companion] ${spec.description}`,
        equipSlot: spec.categoryNo === 62 ? undefined : "companion",
        isCashAvatar: spec.categoryNo !== 62,
        categoryLabel: spec.categoryLabel,
        companionKind: spec.companionKind ?? (spec.categoryNo === 63 ? "mount" : spec.categoryNo === 61 ? "pet" : undefined),
        companionId: spec.companionId,
      },
    ];
  }
}
