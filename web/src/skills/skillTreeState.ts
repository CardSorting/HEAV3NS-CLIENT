/**
 * Pure, SP-Free Slot-First PvP Skill Loadout State Store (`SkillTreeState`).
 *
 * Strictly scoped to the player's currently active character & 2nd-job class:
 *   - Zero Skill Points (SP), zero seal locks, zero unrelated characters or classes.
 *   - Slot-First mental model: `targetSlotIndex` (0..7 -> A/S/D/C/Q/W/E/R) marks which
 *     hotbar key the player is customizing, with 1-tap equip or swap.
 *   - Persists independent 8-slot PvP loadouts per 2nd class.
 */
import { SKILL_SIGIL_FALLBACK_ICON } from "../icons/celestialStarterIcons.ts";
import type {
  EquippedSlotInfo,
  SkillCombatGroup,
  SkillTreeManifest,
  SkillTreePath,
  SkillTreeSkill,
} from "./types.ts";

export const PVP_START_LEVEL = 65;
export const HUD_SLOT_KEYS = ["A", "S", "D", "C", "Q", "W", "E", "R"] as const;

export type SkillDeckFilter = "all" | SkillCombatGroup;

export interface SkillTreeStateSummary {
  characterId: string;
  pathId: string;
  classTitle: string;
  pvpLevel: number;
  spRemoved: true;
  allSkillsUnlocked: true;
  strictRecovery: true;
  classSkillCount: number;
  recoveredSkillCount: number;
  unrecoveredSkillCount: number;
  targetSlotIndex: number;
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
  public targetSlotIndex = 0;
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
    this.targetSlotIndex = 0;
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
    return all.filter((s) => s.combat_group === filter);
  }

  public getEquippedSlotIndex(skillId: number): number {
    return this.getEquippedIds().indexOf(skillId);
  }

  public selectTargetSlot(slotIdx: number): boolean {
    if (slotIdx < 0 || slotIdx >= 8) return false;
    this.targetSlotIndex = slotIdx;
    const sid = this.getEquippedIds()[slotIdx];
    if (sid) this.selectedSkillId = sid;
    return true;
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

  public isSkillRecovered(skillId: number): boolean {
    const sk = this.getSkill(skillId);
    return Boolean(sk && sk.recovery_status === "recovered" && sk.recovered_clip);
  }

  /** Equips ONLY a verified recovered skill belonging strictly to the active class into Bar A/B slot `0..7` (zero silent fallback). */
  public equipSkillToSlot(
    skillId: number,
    hudSlotIdx: number = this.targetSlotIndex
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
    if (!this.isSkillRecovered(skillId)) {
      return {
        ok: false,
        reason: `${sk.name} has not been recovered from original KOM assets yet — cannot equip (zero fallback).`,
        skill: sk,
      };
    }

    const eq = this.getEquippedIds();
    const prevInSlot = eq[hudSlotIdx];
    const replacedSkill = prevInSlot && prevInSlot !== skillId ? this.getSkill(prevInSlot) : null;

    const existingIdx = eq.indexOf(skillId);
    if (existingIdx !== -1 && existingIdx !== hudSlotIdx) {
      eq[existingIdx] = prevInSlot;
    }
    eq[hudSlotIdx] = skillId;
    this.targetSlotIndex = hudSlotIdx;
    this.selectedSkillId = skillId;
    return { ok: true, skill: sk, replacedSkill };
  }

  public resetLoadoutToDefault(): boolean {
    const path = this.getActivePath();
    if (!path) return false;
    this.equippedByClassId.set(path.id, [...path.default_equipped]);
    this.targetSlotIndex = 0;
    this.selectedSkillId = path.default_equipped[0] ?? path.skill_ids[0] ?? 0;
    return true;
  }

  public buildEquipSnapshot(): EquippedSlotInfo[] {
    const eq = this.getEquippedIds();
    return eq.map((sid, idx) => {
      const sk = this.getSkill(sid);
      const isRec = Boolean(sk && sk.recovery_status === "recovered" && sk.recovered_clip);
      return {
        hudSlotIndex: idx,
        skillId: sid,
        // Direct 1:1 HUD slot -> WASM slot when recovered (WASM plays sk.recovered_clip directly, zero aliasing!);
        // strictly 0 if unrecovered so activation is blocked.
        playableSlot: isRec ? idx + 1 : 0,
        name: sk?.name ?? `Slot ${HUD_SLOT_KEYS[idx]}`,
        iconUrl: sk?.icon ? `${this.baseUrl}/${sk.icon}` : SKILL_SIGIL_FALLBACK_ICON,
        mpCost: sk?.mp_cost ?? 0,
        cooldown: sk?.cooldown ?? 6,
        recovered: isRec,
        recoveredClip: isRec ? sk!.recovered_clip : null,
        duration: isRec ? sk!.anim_duration : 0,
      };
    });
  }

  public getSummary(): SkillTreeStateSummary {
    const path = this.getActivePath();
    const sk = this.getSkill(this.selectedSkillId);
    const allClassSkills = this.getActiveClassSkills();
    const recoveredSkillCount = allClassSkills.filter((s) => this.isSkillRecovered(s.id)).length;
    return {
      characterId: this.activeCharacterId,
      pathId: this.activePathId,
      classTitle: path?.title ?? "",
      pvpLevel: this.pvpLevel,
      spRemoved: true,
      allSkillsUnlocked: true,
      strictRecovery: true,
      classSkillCount: allClassSkills.length,
      recoveredSkillCount,
      unrecoveredSkillCount: allClassSkills.length - recoveredSkillCount,
      targetSlotIndex: this.targetSlotIndex,
      selectedSkillId: this.selectedSkillId,
      selectedSkillName: sk?.name ?? "",
      equippedIds: [...this.getEquippedIds()],
    };
  }
}
