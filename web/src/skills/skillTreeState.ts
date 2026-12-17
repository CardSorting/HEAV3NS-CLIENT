/**
 * Pure, DOM-free KOG Season-2 Skill Tree State Store (`SkillTreeState`).
 *
 * Encapsulates SP pool accounting, exclusive choice-pair mutual exclusion (C0 vs C1),
 * Camilla's Secret Manual unsealing, staged Apply/Cancel/Reset, class path switching,
 * and 8-slot (A/S/D/C + Q/W/E/R) hotbar equipping. Directly unit-testable in Node.
 */
import type {
  EquippedSlotInfo,
  SkillTreeManifest,
  SkillTreeNode,
  SkillTreePath,
  SkillTreeSkill,
} from "./types";

export const PVP_START_LEVEL = 65;
export const PVP_UNLOCKED_SKILL_LEVEL = 5;
export const TOTAL_SP_POOL = 1200;
export const HUD_SLOT_KEYS = ["A", "S", "D", "C", "Q", "W", "E", "R"] as const;

export const DEFAULT_EQUIPPED_SKILL_IDS: readonly number[] = [
  1200, // A: Mega Slash (slot 1)
  1201, // S: Assault Slash (slot 2)
  1001, // D: Flame Geyser (slot 3)
  1002, // C: Unlimited Blade (slot 4)
  1204, // Q: Kick (slot 5)
  1000, // W: Fatal Fury (slot 6)
  1005, // E: Armageddon Blade (slot 7)
  1009, // R: Rising Slash (slot 8)
];

const INITIAL_LEARNED_SKILLS: readonly [number, number][] = [
  [1001, 5], // Flame Geyser
  [1205, 1], // Roll (default)
  [1200, 5], // Mega Slash
  [1201, 5], // Assault Slash
  [1002, 5], // Unlimited Blade
  [1204, 5], // Kick
  [1005, 5], // Armageddon Blade (pre-unsealed & learned)
  [1009, 5], // Rising Slash
  [100, 5], // Basic Physical Offense Training
  [101, 5], // Basic Magical Offense Training
];

export interface SkillTreeStateSummary {
  pathId: string;
  pvpLevel: number;
  allSkillsUnlocked: boolean;
  unlockedCount: number;
  sealedCount: number;
  remainingSp: number;
  spentSp: number;
  hasPending: boolean;
  selectedSkillId: number;
  selectedSkillName: string;
  selectedLevel: number;
  equippedIds: number[];
}

export class SkillTreeState {
  public readonly manifest: SkillTreeManifest;
  public readonly baseUrl: string;
  public readonly pvpLevel = PVP_START_LEVEL;

  public activePathId = "lord_knight";
  public viewMode: "tree" | "commands" = "tree";
  public selectedSkillId = 1005;

  private committedLevels = new Map<number, number>();
  private stagedLevels = new Map<number, number>();
  private unsealedIds = new Set<number>();
  public equippedIds: number[] = [...DEFAULT_EQUIPPED_SKILL_IDS];

  constructor(manifest: SkillTreeManifest, baseUrl = "/staging/assets") {
    this.manifest = manifest;
    this.baseUrl = baseUrl;
    // PvP Client Invariant: Every player starts at Level 65 with ALL skills unsealed & unlocked!
    for (const sk of Object.values(manifest.skills)) {
      this.unsealedIds.add(sk.id);
      this.committedLevels.set(sk.id, PVP_UNLOCKED_SKILL_LEVEL);
    }
    for (const [sid, lv] of INITIAL_LEARNED_SKILLS) {
      const cur = this.committedLevels.get(sid) ?? 0;
      this.committedLevels.set(sid, Math.max(cur, lv));
    }
    this.stagedLevels = new Map(this.committedLevels);
  }

  getActivePath(): SkillTreePath | null {
    return this.manifest.paths.find((p) => p.id === this.activePathId) ?? this.manifest.paths[0] ?? null;
  }

  getSkill(skillId: number): SkillTreeSkill | null {
    return this.manifest.skills[String(skillId)] ?? null;
  }

  getLevel(skillId: number): number {
    return this.stagedLevels.get(skillId) ?? 0;
  }

  isSealed(_sk: SkillTreeSkill): boolean {
    // PvP Level 65: All Camilla-sealed skills are pre-unlocked.
    return false;
  }

  getSpentSp(levels: Map<number, number> = this.stagedLevels): number {
    const path = this.getActivePath();
    if (!path) return 0;
    const defaults = new Set(path.default_skills);
    let spent = 0;
    for (const node of path.nodes) {
      const lv = levels.get(node.skill_id) ?? 0;
      if (lv <= 0) continue;
      const sk = this.getSkill(node.skill_id);
      if (!sk) continue;
      const freeFirst = defaults.has(node.skill_id) ? 1 : 0;
      if (lv > freeFirst) {
        if (freeFirst === 0) {
          spent += sk.learn_sp + Math.max(0, lv - 1) * sk.upgrade_sp;
        } else {
          spent += (lv - 1) * sk.upgrade_sp;
        }
      }
    }
    return spent;
  }

  getRemainingSp(): number {
    return Math.max(0, TOTAL_SP_POOL - this.getSpentSp(this.stagedLevels));
  }

  hasPendingChanges(): boolean {
    const path = this.getActivePath();
    if (!path) return false;
    for (const n of path.nodes) {
      if ((this.stagedLevels.get(n.skill_id) ?? 0) !== (this.committedLevels.get(n.skill_id) ?? 0)) {
        return true;
      }
    }
    return false;
  }

  isLockedByChoicePair(_path: SkillTreePath, _node: SkillTreeNode): boolean {
    // PvP Level 65: Every skill across both columns is unlocked simultaneously.
    return false;
  }

  canLearnOrUpgrade(path: SkillTreePath, node: SkillTreeNode, sk: SkillTreeSkill): boolean {
    if (this.isSealed(sk)) return false;
    if (this.isLockedByChoicePair(path, node)) return false;
    const lv = this.getLevel(sk.id);
    if (lv >= node.master_level) return false;
    const cost = lv === 0 ? sk.learn_sp : sk.upgrade_sp;
    return this.getRemainingSp() >= cost;
  }

  canRefund(path: SkillTreePath, node: SkillTreeNode): boolean {
    const lv = this.getLevel(node.skill_id);
    const minLv = path.default_skills.includes(node.skill_id) ? 1 : 0;
    return lv > minLv;
  }

  learnSkill(skillId: number): boolean {
    const path = this.getActivePath();
    const sk = this.getSkill(skillId);
    if (!path || !sk) return false;
    const node = path.nodes.find((n) => n.skill_id === skillId);
    if (!node || !this.canLearnOrUpgrade(path, node, sk)) return false;
    this.stagedLevels.set(skillId, this.getLevel(skillId) + 1);
    this.selectedSkillId = skillId;
    return true;
  }

  refundSkill(skillId: number): boolean {
    const path = this.getActivePath();
    if (!path) return false;
    const node = path.nodes.find((n) => n.skill_id === skillId);
    if (!node || !this.canRefund(path, node)) return false;
    const nextLv = Math.max(0, this.getLevel(skillId) - 1);
    if (nextLv === 0) this.stagedLevels.delete(skillId);
    else this.stagedLevels.set(skillId, nextLv);
    this.selectedSkillId = skillId;
    return true;
  }

  unsealSkill(skillId: number): SkillTreeSkill | null {
    const sk = this.getSkill(skillId);
    if (!sk) return null;
    this.unsealedIds.add(skillId);
    return sk;
  }

  applyPending(): boolean {
    if (!this.hasPendingChanges()) return false;
    this.committedLevels = new Map(this.stagedLevels);
    return true;
  }

  cancelPending(): void {
    this.stagedLevels = new Map(this.committedLevels);
  }

  resetAllSp(): SkillTreePath | null {
    const path = this.getActivePath();
    if (!path) return null;
    for (const node of path.nodes) {
      if (path.default_skills.includes(node.skill_id)) {
        this.stagedLevels.set(node.skill_id, 1);
      } else {
        this.stagedLevels.delete(node.skill_id);
      }
    }
    return path;
  }

  selectPath(pathId: string): boolean {
    if (pathId === this.activePathId) return false;
    const found = this.manifest.paths.find((p) => p.id === pathId);
    if (!found) return false;
    this.activePathId = pathId;
    for (const sid of found.default_skills) {
      if (!this.stagedLevels.has(sid)) {
        this.stagedLevels.set(sid, 1);
        this.committedLevels.set(sid, 1);
      }
    }
    const sig = pathId === "rune_slayer" ? 1009 : pathId === "infinity_sword" ? 1016 : 1005;
    if (found.nodes.some((n) => n.skill_id === sig)) {
      this.selectedSkillId = sig;
    }
    return true;
  }

  equipSkillToSlot(skillId: number, hudSlotIdx: number): { ok: boolean; reason?: string; skill?: SkillTreeSkill } {
    if (hudSlotIdx < 0 || hudSlotIdx >= 8) return { ok: false, reason: "Invalid slot index" };
    const sk = this.getSkill(skillId);
    if (!sk || sk.is_passive) return { ok: false, reason: "Passive skills cannot be equipped" };
    if (this.getLevel(skillId) <= 0) {
      if (!this.learnSkill(skillId)) {
        return {
          ok: false,
          reason: `Learn ${sk.name} (Lv.1+) before equipping to [${HUD_SLOT_KEYS[hudSlotIdx]}].`,
          skill: sk,
        };
      }
    }
    const existing = this.equippedIds.indexOf(skillId);
    if (existing !== -1 && existing !== hudSlotIdx) {
      this.equippedIds[existing] = this.equippedIds[hudSlotIdx];
    }
    this.equippedIds[hudSlotIdx] = skillId;
    this.committedLevels = new Map(this.stagedLevels);
    return { ok: true, skill: sk };
  }

  buildEquipSnapshot(): EquippedSlotInfo[] {
    return this.equippedIds.map((sid, idx) => {
      const sk = this.getSkill(sid);
      return {
        hudSlotIndex: idx,
        skillId: sid,
        playableSlot: sk?.playable_slot ?? 0,
        name: sk?.name ?? `Slot ${HUD_SLOT_KEYS[idx]}`,
        iconUrl: sk?.icon ? `${this.baseUrl}/${sk.icon}` : "/staging/assets/ui/icon_mega_slash.png",
        mpCost: sk?.mp_cost ?? 0,
      };
    });
  }

  getSummary(): SkillTreeStateSummary {
    const sk = this.getSkill(this.selectedSkillId);
    const allSkills = Object.values(this.manifest.skills);
    const unlockedCount = allSkills.filter((s) => this.getLevel(s.id) > 0).length;
    const sealedCount = allSkills.filter((s) => this.isSealed(s)).length;
    return {
      pathId: this.activePathId,
      pvpLevel: this.pvpLevel,
      allSkillsUnlocked: unlockedCount === allSkills.length && sealedCount === 0,
      unlockedCount,
      sealedCount,
      remainingSp: this.getRemainingSp(),
      spentSp: this.getSpentSp(this.stagedLevels),
      hasPending: this.hasPendingChanges(),
      selectedSkillId: this.selectedSkillId,
      selectedSkillName: sk?.name ?? "",
      selectedLevel: this.getLevel(this.selectedSkillId),
      equippedIds: [...this.equippedIds],
    };
  }
}
