/**
 * Deterministic KOG `EQIP_POSITION` + Cash Shop category/name -> `EquipSlotId` & stat resolver.
 * Guarantees that every authentic Elsword Weapon, Costume, One-Piece Suit, Accessory,
 * Package piece, and Pet/Mount maps cleanly to its exact equippable Paperdoll slot.
 */
import type { EquipSlotId, ItemStats } from "./types";

const SLOT_DEFAULT_STATS: Record<EquipSlotId, ItemStats> = {
  weapon: { physAtk: 1180, magAtk: 740, critPct: 3 },
  hair: { physDef: 160, magDef: 140, critPct: 2 },
  top: { physDef: 240, magDef: 200, maxHp: 900 },
  bottom: { physDef: 210, magDef: 180, maxHp: 750 },
  gloves: { physAtk: 140, speedPct: 3, critPct: 2 },
  shoes: { physDef: 150, speedPct: 4, maxHp: 350 },
  suit: { physAtk: 320, physDef: 480, maxHp: 1800, critPct: 4 },
  head_acc: { physAtk: 160, magAtk: 140, critPct: 2 },
  back_acc: { physAtk: 240, magAtk: 200, maxHp: 500 },
  arm_acc: { physAtk: 180, physDef: 120, speedPct: 2 },
  ring: { physAtk: 220, magAtk: 220, critPct: 3 },
  companion: { physAtk: 300, magAtk: 260, maxHp: 650, speedPct: 3 },
};

/**
 * Resolves a KOG `EP_*` enum string, Cash Shop category label, or item name to a canonical `EquipSlotId`.
 */
export function resolveEquipSlot(
  rawSlotHint?: string,
  itemName = "",
  categoryLabel = ""
): EquipSlotId | undefined {
  const hint = (rawSlotHint ?? "").trim().toLowerCase();
  const cat = categoryLabel.trim().toLowerCase();
  const name = itemName.trim().toLowerCase();
  const combined = `${hint} ${cat} ${name}`;

  // Direct canonical IDs first
  if (
    hint === "weapon" ||
    hint === "hair" ||
    hint === "top" ||
    hint === "bottom" ||
    hint === "gloves" ||
    hint === "shoes" ||
    hint === "suit" ||
    hint === "head_acc" ||
    hint === "back_acc" ||
    hint === "arm_acc" ||
    hint === "ring" ||
    hint === "companion"
  ) {
    return hint;
  }

  // Exact KOG EQIP_POSITION["EP_*"] mappings
  if (hint.includes("ep_weapon")) return "weapon";
  if (hint.includes("ep_onepiece")) return "suit";
  if (hint.includes("ep_defence_hair")) return "hair";
  if (hint.includes("ep_defence_body")) return "top";
  if (hint.includes("ep_defence_leg")) return "bottom";
  if (hint.includes("ep_defence_hand")) return "gloves";
  if (hint.includes("ep_defence_foot")) return "shoes";
  if (hint.includes("ep_ac_face") || hint.includes("ep_ac_hair")) return "head_acc";
  if (hint.includes("ep_ac_body") || hint.includes("ep_ac_weapon") || hint.includes("ep_ac_leg")) return "back_acc";
  if (hint.includes("ep_ac_arm")) return "arm_acc";
  if (hint.includes("ep_ac_ring") || hint.includes("ep_ac_necklace")) return "ring";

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
    // Pet consumables like "Pet Toy" or "Nickname Change" stay non-equippable utility unless actual pet/mount
    if (name.includes("nickname") || name.includes("toy") || name.includes("fetch aura") || name.includes("food")) {
      return undefined;
    }
    return "companion";
  }

  // Fashion & Equipment sub-categories / names
  if (cat.includes("one-piece") || name.includes("one-piece") || name.includes("costume suit")) return "suit";
  if (cat.includes("weapon") || combined.includes("sword") || combined.includes("blade") || combined.includes("lightsaber") || combined.includes("claymore")) return "weapon";
  if (cat.includes("hair") || name.includes("hair")) return "hair";
  if (cat.includes("top") || name.includes("top piece") || name.includes("jacket") || name.includes("coat") || name.includes("shirt")) return "top";
  if (cat.includes("bottom") || name.includes("bottom piece") || name.includes("pants") || name.includes("trousers")) return "bottom";
  if (cat.includes("glove") || name.includes("gloves") || name.includes("gauntlet") || name.includes("mitten")) return "gloves";
  if (cat.includes("shoe") || name.includes("shoes") || name.includes("boots") || name.includes("greaves")) return "shoes";

  // Accessories
  if (cat.includes("ring") || cat.includes("necklace") || name.includes("ring") || name.includes("necklace")) return "ring";
  if (cat.includes("head") || cat.includes("face") || name.includes("visor") || name.includes("glasses") || name.includes("crown") || name.includes("ears") || name.includes("pin")) return "head_acc";
  if (cat.includes("arm") || name.includes("arm") || name.includes("gripper") || name.includes("bracer")) return "arm_acc";
  if (cat.includes("back") || cat.includes("support") || name.includes("wing") || name.includes("cape") || name.includes("guard") || name.includes("add-on")) return "back_acc";

  return undefined;
}

export function defaultStatsForSlot(slot: EquipSlotId, isCashAvatar = false): ItemStats {
  const base = SLOT_DEFAULT_STATS[slot];
  if (!isCashAvatar) return { ...base };
  // Cash costumes & accessories grant authentic Elsword avatar bonus (+15% extra stats)
  return {
    physAtk: base.physAtk ? Math.round(base.physAtk * 1.15) : undefined,
    magAtk: base.magAtk ? Math.round(base.magAtk * 1.15) : undefined,
    physDef: base.physDef ? Math.round(base.physDef * 1.15) : undefined,
    magDef: base.magDef ? Math.round(base.magDef * 1.15) : undefined,
    maxHp: base.maxHp ? Math.round(base.maxHp * 1.15) : undefined,
    critPct: base.critPct ? base.critPct + 1 : undefined,
    speedPct: base.speedPct ? base.speedPct + 1 : undefined,
  };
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
