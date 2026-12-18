/**
 * Deterministic KOG `EQIP_POSITION` + Cash Shop category/name -> `EquipSlotId` & stat resolver.
 *
 * Strictly separates:
 *   - Combat Equipment (`weapon`, `top`, `bottom`, `gloves`, `shoes`)
 *   - Avatar Costumes (`costume_weapon`, `costume_hair`, `costume_top`, `costume_bottom`,
 *     `costume_gloves`, `costume_shoes`, `costume_suit`)
 *   - Authentic 8-Slot Zero-Collision Accessories (`head_acc`, `face_mid`, `face_bot`,
 *     `back_acc`, `bottom_acc`, `arm_acc`, `weapon_acc`, `ring`) & Companion (`companion`)
 */
import type { EquipSlotId, ItemStats } from "./types.ts";

const SLOT_DEFAULT_STATS: Record<EquipSlotId, ItemStats> = {
  // Combat Equipment
  weapon: { physAtk: 960, magAtk: 600, critPct: 2 },
  top: { physDef: 220, magDef: 180, maxHp: 850 },
  bottom: { physDef: 195, magDef: 165, maxHp: 700 },
  gloves: { physAtk: 120, speedPct: 2, critPct: 2 },
  shoes: { physDef: 140, speedPct: 3, maxHp: 320 },
  // Authentic 8-Slot Zero-Collision Accessories & Companion
  head_acc: { physAtk: 160, magAtk: 140, critPct: 2 },
  face_mid: { physAtk: 150, magAtk: 150, critPct: 2 },
  face_bot: { physDef: 110, magDef: 110, maxHp: 380, speedPct: 1 },
  back_acc: { physAtk: 240, magAtk: 200, maxHp: 500 },
  bottom_acc: { physAtk: 170, magAtk: 170, speedPct: 3 },
  arm_acc: { physAtk: 180, physDef: 120, speedPct: 2 },
  weapon_acc: { physAtk: 260, magAtk: 240, critPct: 2 },
  ring: { physAtk: 220, magAtk: 220, critPct: 3 },
  companion: { physAtk: 300, magAtk: 260, maxHp: 650, speedPct: 3 },
  // Avatar Costume Layer (stacks cleanly on top of Combat Equipment!)
  costume_weapon: { physAtk: 280, magAtk: 220, critPct: 3 },
  costume_hair: { physDef: 110, magDef: 110, critPct: 2 },
  costume_top: { physDef: 140, magDef: 120, maxHp: 550 },
  costume_bottom: { physDef: 120, magDef: 110, maxHp: 450 },
  costume_gloves: { physAtk: 90, speedPct: 2, critPct: 1 },
  costume_shoes: { physDef: 90, speedPct: 3, maxHp: 250 },
  costume_suit: { physAtk: 260, physDef: 320, maxHp: 1200, critPct: 4 },
};

const VALID_SLOTS = new Set<string>(Object.keys(SLOT_DEFAULT_STATS));

/**
 * Resolves a KOG `EP_*` enum string, Cash Shop category label, or item name to a canonical `EquipSlotId`.
 * When `isCostume === true`, gear parts strictly resolve to `costume_*` Avatar slots so they NEVER
 * displace combat Equipment!
 */
export function resolveEquipSlot(
  rawSlotHint?: string,
  itemName = "",
  categoryLabel = "",
  isCostume = false
): EquipSlotId | undefined {
  const hint = (rawSlotHint ?? "").trim().toLowerCase();
  const cat = categoryLabel.trim().toLowerCase();
  const name = itemName.trim().toLowerCase();
  const combined = `${hint} ${cat} ${name}`;

  const toGearOrCostume = (
    part: "weapon" | "hair" | "top" | "bottom" | "gloves" | "shoes" | "suit"
  ): EquipSlotId => {
    if (part === "hair") return "costume_hair";
    if (part === "suit") return "costume_suit";
    return isCostume ? (`costume_${part}` as EquipSlotId) : part;
  };

  // Direct canonical IDs first (still respect isCostume upgrade for gear parts!)
  if (VALID_SLOTS.has(hint)) {
    const id = hint as EquipSlotId;
    if (isCostume && (id === "weapon" || id === "top" || id === "bottom" || id === "gloves" || id === "shoes")) {
      return `costume_${id}` as EquipSlotId;
    }
    return id;
  }

  // Exact KOG EQIP_POSITION["EP_*"] mappings (1:1 zero-collision 8-slot accessory routing!)
  if (hint.includes("ep_ac_face1") || hint.includes("ep_ac_hair")) return "head_acc";
  if (hint.includes("ep_ac_face2")) return "face_mid";
  if (hint.includes("ep_ac_face3")) return "face_bot";
  if (hint.includes("ep_ac_face")) return "face_mid";
  if (hint.includes("ep_ac_body")) return "back_acc";
  if (hint.includes("ep_ac_leg")) return "bottom_acc";
  if (hint.includes("ep_ac_arm")) return "arm_acc";
  if (hint.includes("ep_ac_weapon")) return "weapon_acc";
  if (hint.includes("ep_ac_ring") || hint.includes("ep_ac_neck")) return "ring";

  if (hint.includes("ep_weapon")) return toGearOrCostume("weapon");
  if (hint.includes("ep_onepiece")) return "costume_suit";
  if (hint.includes("ep_defence_hair")) return "costume_hair";
  if (hint.includes("ep_defence_body")) return toGearOrCostume("top");
  if (hint.includes("ep_defence_leg")) return toGearOrCostume("bottom");
  if (hint.includes("ep_defence_hand")) return toGearOrCostume("gloves");
  if (hint.includes("ep_defence_foot")) return toGearOrCostume("shoes");

  // Companions (Pets & Mounts)
  if (
    cat.includes("pet") ||
    cat.includes("mount") ||
    name.includes("life crystal") ||
    name.includes("summon stone") ||
    name.includes("phoru") ||
    name.includes("hameling") ||
    name.includes("cockatigle") ||
    name.includes("chariot")
  ) {
    if (name.includes("nickname") || name.includes("toy") || name.includes("fetch aura") || name.includes("food")) {
      return undefined;
    }
    return "companion";
  }

  // Accessories (checked BEFORE generic weapon/body heuristics so "Battle Guard" / "Ring" stay Accessories)
  if (cat.includes("ring") || cat.includes("necklace") || name.includes("ring") || name.includes("necklace")) {
    return "ring";
  }
  if (
    name.includes("blush") ||
    name.includes("bubble gum") ||
    name.includes("scarf") ||
    name.includes("muffler") ||
    name.includes("veil") ||
    name.includes("mouth") ||
    name.includes("bandana")
  ) {
    return "face_bot";
  }
  if (
    cat === "face" ||
    name.includes("glasses") ||
    name.includes("goggles") ||
    name.includes("eyepatch") ||
    name.includes("monocle") ||
    name.includes("visor") ||
    name.includes("mask")
  ) {
    return "face_mid";
  }
  if (
    cat.includes("head") ||
    cat.includes("face") ||
    name.includes("crown") ||
    name.includes("halo") ||
    name.includes("ears") ||
    name.includes("horn") ||
    name.includes("pin")
  ) {
    return "head_acc";
  }
  if (
    cat.includes("bottom acc") ||
    name.includes("dream step") ||
    name.includes("tail") ||
    name.includes("footstep")
  ) {
    return "bottom_acc";
  }
  if (cat.includes("arm") || name.includes("gripper") || name.includes("bracer")) {
    return "arm_acc";
  }
  if (cat.includes("support") || name.includes("claw") || name.includes("add-on")) {
    return "weapon_acc";
  }
  if (
    cat.includes("back") ||
    name.includes("wing") ||
    name.includes("cape") ||
    name.includes("cloak") ||
    name.includes("guard")
  ) {
    return "back_acc";
  }

  // Fashion / Equipment sub-categories & names
  if (cat.includes("one-piece") || name.includes("one-piece") || name.includes("costume suit")) return "costume_suit";
  if (
    cat.includes("weapon") ||
    combined.includes("sword") ||
    combined.includes("blade") ||
    combined.includes("lightsaber") ||
    combined.includes("claymore") ||
    combined.includes("staff") ||
    combined.includes("wand") ||
    combined.includes("longbow") ||
    combined.includes("drone") ||
    combined.includes("cannon") ||
    combined.includes("spear")
  ) {
    return toGearOrCostume("weapon");
  }
  if (cat.includes("hair") || name.includes("hair")) return "costume_hair";
  if (cat.includes("top") || name.includes("top piece") || name.includes("jacket") || name.includes("coat") || name.includes("shirt")) {
    return toGearOrCostume("top");
  }
  if (cat.includes("bottom") || name.includes("bottom piece") || name.includes("pants") || name.includes("trousers")) {
    return toGearOrCostume("bottom");
  }
  if (cat.includes("glove") || name.includes("gloves") || name.includes("gauntlet") || name.includes("mitten")) {
    return toGearOrCostume("gloves");
  }
  if (cat.includes("shoe") || name.includes("shoes") || name.includes("boots") || name.includes("greaves")) {
    return toGearOrCostume("shoes");
  }

  return undefined;
}

export function defaultStatsForSlot(slot: EquipSlotId): ItemStats {
  return { ...SLOT_DEFAULT_STATS[slot] };
}

export function formatStatsChips(stats?: ItemStats): string[] {
  if (!stats) return [];
  const chips: string[] = [];
  if (stats.physAtk) chips.push(`+${stats.physAtk.toLocaleString()} Phys Atk`);
  if (stats.magAtk) chips.push(`+${stats.magAtk.toLocaleString()} Mag Atk`);
  if (stats.physDef) chips.push(`+${stats.physDef.toLocaleString()} Phys Def`);
  if (stats.magDef) chips.push(`+${stats.magDef.toLocaleString()} Mag Def`);
  if (stats.maxHp) chips.push(`+${stats.maxHp.toLocaleString()} HP`);
  if (stats.critPct) chips.push(`+${stats.critPct}% Crit`);
  if (stats.speedPct) chips.push(`+${stats.speedPct}% Speed`);
  return chips;
}
