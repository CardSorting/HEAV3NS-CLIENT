/**
 * Pure, DOM-free view-model builders for the Mobile-First Skill Tree.
 *
 * Operates strictly on `SkillTreeState` + `SkillTreeManifest` (single source of truth)
 * so every mobile filter, exclusive choice explanation, SP stepper rule, and Slot A/B
 * loadout grouping is deterministic and directly unit-testable in Node.
 */
import type { SkillTreeState } from "./skillTreeState";
import type { SkillTreeNode, SkillTreePath, SkillTreeSkill, SkillTreeTier } from "./types";

const SLOT_KEYS = ["A", "S", "D", "C", "Q", "W", "E", "R"] as const;

export type MobileTreeFilter = "all" | "live" | "equipped";

export interface MobileRowModel {
  row: number;
  reqLevel: number;
  pair: [SkillTreeNode, SkillTreeNode] | null;
  soloLeft: SkillTreeNode | null;
  soloRight: SkillTreeNode | null;
}

export interface MobileTierModel {
  tier: SkillTreeTier;
  rows: MobileRowModel[];
}

export interface MobileSlotCard {
  hudSlotIdx: number;
  bar: "A" | "B";
  key: string;
  skillId: number;
  name: string;
  iconUrl: string;
  mpCost: number;
  playableSlot: number;
  isSelected: boolean;
}

export interface MobileSkillActionModel {
  skill: SkillTreeSkill;
  node: SkillTreeNode | null;
  level: number;
  masterLevel: number;
  isMaster: boolean;
  sealed: boolean;
  lockedByChoice: boolean;
  choicePartnerName: string | null;
  canLearn: boolean;
  canRefund: boolean;
  nextSpCost: number;
  equippedIdx: number;
  equippedKey: string | null;
  canEquip: boolean;
  playableSlot: number;
}

function nodeMatchesFilter(
  node: SkillTreeNode | undefined,
  state: SkillTreeState,
  filter: MobileTreeFilter
): boolean {
  if (!node) return false;
  if (filter === "all") return true;
  const sk = state.getSkill(node.skill_id);
  if (!sk) return false;
  if (filter === "live") return sk.playable_slot > 0;
  return state.equippedIds.includes(sk.id);
}

/**
 * Builds structured Tier -> Row models for the mobile Skill Tree.
 * Keeps exclusive choice pairs together when `filter === "all"` or either member matches.
 */
export function buildMobileTierModels(
  path: SkillTreePath,
  state: SkillTreeState,
  filter: MobileTreeFilter = "all"
): MobileTierModel[] {
  const tiers: MobileTierModel[] = [];

  for (const tier of path.tiers) {
    const [rStart, rEnd] = tier.rows;
    const rows: MobileRowModel[] = [];

    for (let r = rStart; r <= rEnd; r++) {
      const c0 = path.nodes.find((n) => n.row === r && n.col === 0);
      const c1 = path.nodes.find((n) => n.row === r && n.col === 1);
      const c2 = path.nodes.find((n) => n.row === r && n.col === 2);
      if (!c0 && !c1 && !c2) continue;

      const isPair = Boolean(c0 && c1);
      const pairMatches = isPair && (nodeMatchesFilter(c0, state, filter) || nodeMatchesFilter(c1, state, filter));
      const leftSolo = !isPair && nodeMatchesFilter(c0, state, filter) ? c0! : null;
      const rightSolo = nodeMatchesFilter(c2, state, filter) ? c2! : null;

      if (!pairMatches && !leftSolo && !rightSolo) continue;

      const reqLevel = Math.max(
        c0 ? (state.getSkill(c0.skill_id)?.req_level ?? 0) : 0,
        c1 ? (state.getSkill(c1.skill_id)?.req_level ?? 0) : 0,
        c2 ? (state.getSkill(c2.skill_id)?.req_level ?? 0) : 0
      );

      rows.push({
        row: r,
        reqLevel,
        pair: pairMatches ? [c0!, c1!] : null,
        soloLeft: leftSolo,
        soloRight: rightSolo,
      });
    }

    if (rows.length > 0) {
      tiers.push({ tier, rows });
    }
  }

  return tiers;
}

/**
 * Computes exact, zero-guesswork inspector action descriptors for any selected skill.
 */
export function computeSkillActionModel(
  state: SkillTreeState,
  path: SkillTreePath,
  skillId: number
): MobileSkillActionModel | null {
  const skill = state.getSkill(skillId);
  if (!skill) return null;
  const node = path.nodes.find((n) => n.skill_id === skill.id) ?? null;
  const level = state.getLevel(skill.id);
  const masterLevel = node?.master_level ?? 20;
  const isMaster = level >= masterLevel;
  const sealed = state.isSealed(skill);
  const lockedByChoice = node ? state.isLockedByChoicePair(path, node) : false;

  let choicePartnerName: string | null = null;
  if (node?.choice_pair) {
    const otherCol = node.col === 0 ? 1 : 0;
    const partnerNode = path.nodes.find((n) => n.row === node.row && n.col === otherCol);
    if (partnerNode) {
      choicePartnerName = state.getSkill(partnerNode.skill_id)?.name ?? null;
    }
  }

  const canLearn = node ? state.canLearnOrUpgrade(path, node, skill) : false;
  const canRefund = node ? state.canRefund(path, node) : false;
  const nextSpCost = level === 0 ? skill.learn_sp : skill.upgrade_sp;
  const equippedIdx = state.equippedIds.indexOf(skill.id);
  const equippedKey = equippedIdx !== -1 ? SLOT_KEYS[equippedIdx] : null;
  const canEquip = !skill.is_passive && !sealed && !lockedByChoice;

  return {
    skill,
    node,
    level,
    masterLevel,
    isMaster,
    sealed,
    lockedByChoice,
    choicePartnerName,
    canLearn,
    canRefund,
    nextSpCost,
    equippedIdx,
    equippedKey,
    canEquip,
    playableSlot: skill.playable_slot,
  };
}

/**
 * Groups the 8 equipped skill slots cleanly into Slot A (`A S D C`) and Slot B (`Q W E R`)
 * for tap-to-equip pickers and compact mobile loadout strips.
 */
export function computeMobileSlotGroups(state: SkillTreeState): {
  barA: MobileSlotCard[];
  barB: MobileSlotCard[];
} {
  const all: MobileSlotCard[] = state.equippedIds.map((sid, idx) => {
    const sk = state.getSkill(sid);
    return {
      hudSlotIdx: idx,
      bar: idx < 4 ? "A" : "B",
      key: SLOT_KEYS[idx],
      skillId: sid,
      name: sk?.name ?? `Slot ${SLOT_KEYS[idx]}`,
      iconUrl: sk?.icon ? `${state.baseUrl}/${sk.icon}` : "/staging/assets/ui/icon_mega_slash.png",
      mpCost: sk?.mp_cost ?? 0,
      playableSlot: sk?.playable_slot ?? 0,
      isSelected: sid === state.selectedSkillId,
    };
  });

  return {
    barA: all.slice(0, 4),
    barB: all.slice(4, 8),
  };
}
