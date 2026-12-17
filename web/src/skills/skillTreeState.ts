/**
 * Pure, SP-Free PvP Skill Loadout State Store (`SkillTreeState`).
 *
 * Strictly scoped to the player's currently active character & 2nd-job class:
 *   - Zero Skill Points (SP), zero seal locks, zero unrelated characters or classes.
 *   - Every skill belonging to the active 2nd class is mastered at Lv.65 PvP and ready to equip.
 *   - Persists independent 8-slot (Bar A: A·S·D·C | Bar B: Q·W·E·R) PvP loadouts per 2nd class.
 *   - Directly unit-testable in Node with zero DOM dependencies.
 */
import type {
  EquippedSlotInfo,
  SkillTierBucket,
  SkillTreeManifest,
  SkillTreePath,
  SkillTreeSkill,
} from "./types.ts";

export const PVP_START_LEVEL = 65;
export const HUD_SLOT_KEYS = ["A", "S", "D", "C", "Q", "W", "E", "R"] as const;

export type SkillDeckFilter = "all" | "equipped" | SkillTierBucket;

export interface SkillTreeStateSummary {
  characterId: string;
  pathId: string;
  classTitle: string;
  pvpLevel: number;
  spRemoved: true;
  allSkillsUnlocked: true;
  classSkillCount: number;
  selectedSkillId: number;
  selectedSkillName: string;
  equippedIds: number[];
}

export class SkillTreeState {
  public readonly manifest: SkillTreeManifest;
  public readonly baseUrl: string;
  public readonly pvpLevel = PVP_START_LEVEL;

  public activePathId = "";
  public activeCharacterId = "";
  public filter: SkillDeckFilter = "all";
  public selectedSkillId = 0;

  private readonly equippedByClassId = new Map<string, number[]>();

  constructor(
    manifest: SkillTreeManifest,
    baseUrl = "/staging/assets",
    initialCharacterId?: string,
    initialSecondClassId?: string
  ) {
    this.manifest = manifest;
    this.baseUrl = baseUrl;

    for (const p of manifest.paths) {
      this.equippedByClassId.set(p.id, [...p.default_equipped]);
    }

    const firstPath =
      (initialSecondClassId
        ? manifest.paths.find((p) => p.id === initialSecondClassId)
        : undefined) ??
      (initialCharacterId
        ? manifest.paths.find((p) => p.character_id === initialCharacterId)
        : undefined) ??
      manifest.paths[0];

    if (firstPath) {
      this.applyActivePath(firstPath);
    }
  }

  private applyActivePath(path: SkillTreePath): void {
    this.activePathId = path.id;
    this.activeCharacterId = path.character_id;
    this.filter = "all";
    const eq = this.equippedByClassId.get(path.id) ?? [...path.default_equipped];
    this.equippedByClassId.set(path.id, eq);
    this.selectedSkillId = eq[0] ?? path.skill_ids[0] ?? 0;
  }

  /** Strictly scopes the entire Skill Deck to the active player's character & 2nd class. */
  public setActiveClass(characterId: string, secondClassId?: string): boolean {
    const exact =
      secondClassId
        ? this.manifest.paths.find(
            (p) => p.id === secondClassId && p.character_id === characterId
          )
        : undefined;
    const byClassOnly =
      !exact && secondClassId
        ? this.manifest.paths.find((p) => p.id === secondClassId)
        : undefined;
    const byHero =
      !exact && !byClassOnly
        ? this.manifest.paths.find((p) => p.character_id === characterId)
        : undefined;
    const target = exact ?? byClassOnly ?? byHero;
    if (!target) return false;
    if (target.id === this.activePathId && target.character_id === this.activeCharacterId) {
      return false;
    }
    this.applyActivePath(target);
    return true;
  }

  public getActivePath(): SkillTreePath | null {
    return this.manifest.paths.find((p) => p.id === this.activePathId) ?? this.manifest.paths[0] ?? null;
  }

  public getEquippedIds(): number[] {
    const path = this.getActivePath();
    if (!path) return [];
    let eq = this.equippedByClassId.get(path.id);
    if (!eq) {
      eq = [...path.default_equipped];
      this.equippedByClassId.set(path.id, eq);
    }
    return eq;
  }

  public getSkill(skillId: number): SkillTreeSkill | null {
    return this.manifest.skills[String(skillId)] ?? null;
  }

  /** Returns ONLY active skills belonging to the player's current 2nd class (zero unrelated skills). */
  public getActiveClassSkills(): SkillTreeSkill[] {
    const path = this.getActivePath();
    if (!path) return [];
    const out: SkillTreeSkill[] = [];
    for (const sid of path.skill_ids) {
      const sk = this.getSkill(sid);
      if (sk) out.push(sk);
    }
    return out;
  }

  public getFilteredClassSkills(filter: SkillDeckFilter = this.filter): SkillTreeSkill[] {
    const all = this.getActiveClassSkills();
    if (filter === "all") return all;
    if (filter === "equipped") {
      const eq = new Set(this.getEquippedIds());
      return all.filter((s) => eq.has(s.id));
    }
    return all.filter((s) => s.tier_bucket === filter);
  }

  public getEquippedSlotIndex(skillId: number): number {
    return this.getEquippedIds().indexOf(skillId);
  }

  public selectSkill(skillId: number): boolean {
    const path = this.getActivePath();
    if (!path || !path.skill_ids.includes(skillId)) return false;
    this.selectedSkillId = skillId;
    return true;
  }

  public setFilter(filter: SkillDeckFilter): void {
    this.filter = filter;
  }

  /** Equips a skill belonging strictly to the active class into Bar A/B slot `0..7` (swapping cleanly if already equipped). */
  public equipSkillToSlot(
    skillId: number,
    hudSlotIdx: number
  ): { ok: boolean; reason?: string; skill?: SkillTreeSkill; replacedSkill?: SkillTreeSkill | null } {
    if (hudSlotIdx < 0 || hudSlotIdx >= 8) {
      return { ok: false, reason: "Invalid hotbar slot." };
    }
    const path = this.getActivePath();
    if (!path || !path.skill_ids.includes(skillId)) {
      return { ok: false, reason: "That skill does not belong to your active class." };
    }
    const sk = this.getSkill(skillId);
    if (!sk) return { ok: false, reason: "Unknown skill." };

    const eq = this.getEquippedIds();
    const prevInSlot = eq[hudSlotIdx];
    const replacedSkill = prevInSlot && prevInSlot !== skillId ? this.getSkill(prevInSlot) : null;

    const existingIdx = eq.indexOf(skillId);
    if (existingIdx !== -1 && existingIdx !== hudSlotIdx) {
      eq[existingIdx] = prevInSlot;
    }
    eq[hudSlotIdx] = skillId;
    this.selectedSkillId = skillId;
    return { ok: true, skill: sk, replacedSkill };
  }

  public resetLoadoutToDefault(): boolean {
    const path = this.getActivePath();
    if (!path) return false;
    this.equippedByClassId.set(path.id, [...path.default_equipped]);
    this.selectedSkillId = path.default_equipped[0] ?? path.skill_ids[0] ?? 0;
    return true;
  }

  public buildEquipSnapshot(): EquippedSlotInfo[] {
    const eq = this.getEquippedIds();
    return eq.map((sid, idx) => {
      const sk = this.getSkill(sid);
      return {
        hudSlotIndex: idx,
        skillId: sid,
        playableSlot: sk?.playable_slot ?? idx + 1,
        name: sk?.name ?? `Slot ${HUD_SLOT_KEYS[idx]}`,
        iconUrl: sk?.icon ? `${this.baseUrl}/${sk.icon}` : "/staging/assets/ui/icon_mega_slash.png",
        mpCost: sk?.mp_cost ?? 0,
        cooldown: sk?.cooldown ?? 6,
      };
    });
  }

  public getSummary(): SkillTreeStateSummary {
    const path = this.getActivePath();
    const sk = this.getSkill(this.selectedSkillId);
    return {
      characterId: this.activeCharacterId,
      pathId: this.activePathId,
      classTitle: path?.title ?? "",
      pvpLevel: this.pvpLevel,
      spRemoved: true,
      allSkillsUnlocked: true,
      classSkillCount: path?.skill_ids.length ?? 0,
      selectedSkillId: this.selectedSkillId,
      selectedSkillName: sk?.name ?? "",
      equippedIds: [...this.getEquippedIds()],
    };
  }
}
