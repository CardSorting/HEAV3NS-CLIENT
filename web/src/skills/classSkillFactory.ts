/**
 * Class-Scoped Skill Factory (`ClassSkillFactory`).
 *
 * Coordinates `ClassFactory` + `SkillFactory` + `SkillTreeManifest` to enforce the
 * Zero-Silent-Fallback contract across the entire client:
 *   - Verifies that every skill marked `"recovered"` has BOTH an exported KAC clip
 *     AND a registered `SkillEffectHandler` in that hero's `SkillHandlerRegistry`.
 *   - Builds exact Rust WASM `HeroSkillProfileInput` payloads binding each HUD slot (1..8)
 *     to its equipped skill's OWN `clip_name` and `recovered: boolean` flag (never aliasing!).
 */
import type { CharacterRuntimeProfile } from "../characters/types.ts";
import type { ClassFactory } from "../characters/classes/classFactory.ts";
import type { SecondClassRuntimeProfile } from "../characters/classes/types.ts";
import type {
  BaseComboPhysicsOverride,
  ClassComboOverride,
  HeroSkillProfileInput,
  HeroSkillSlotOverride,
} from "../wasm/coreBridge.ts";
import { SkillFactory, type SkillHandlerRegistry } from "./skillRegistry.ts";
import type { EquippedSlotInfo, SkillTreeManifest, SkillTreeSkill } from "./types.ts";

export interface SkillRecoveryVerification {
  skillId: number;
  name: string;
  recovered: boolean;
  clipName: string | null;
  hasFxHandler: boolean;
  reason?: string;
}

export class ClassSkillFactory {
  private readonly registryCache = new Map<string, SkillHandlerRegistry>();

  public getRegistryForHero(characterId: string): SkillHandlerRegistry {
    const key = characterId.trim().toLowerCase();
    let reg = this.registryCache.get(key);
    if (!reg) {
      reg = SkillFactory.createRegistryForHero(key);
      this.registryCache.set(key, reg);
    }
    return reg;
  }

  /**
   * Verifies end-to-end recovery of a skill: manifest `recovery_status === "recovered"`,
   * non-empty `recovered_clip`, AND an explicit registered FX handler on that hero's registry.
   */
  public verifySkillRecovery(characterId: string, skill: SkillTreeSkill): SkillRecoveryVerification {
    if (skill.recovery_status !== "recovered" || !skill.recovered_clip) {
      return {
        skillId: skill.id,
        name: skill.name,
        recovered: false,
        clipName: null,
        hasFxHandler: false,
        reason: `${skill.name} has not been recovered from original KOM assets yet.`,
      };
    }
    const reg = this.getRegistryForHero(characterId);
    const hasFxHandler = reg.hasClip(skill.recovered_clip);
    if (!hasFxHandler) {
      return {
        skillId: skill.id,
        name: skill.name,
        recovered: false,
        clipName: skill.recovered_clip,
        hasFxHandler: false,
        reason: `${skill.name} (${skill.recovered_clip}) lacks a verified FX handler.`,
      };
    }
    return {
      skillId: skill.id,
      name: skill.name,
      recovered: true,
      clipName: skill.recovered_clip,
      hasFxHandler: true,
    };
  }

  /**
   * Builds the exact Rust WASM `HeroSkillProfileInput` for a hero's current 8-slot PvP loadout.
   * Each slot (1..8) receives its equipped skill's OWN `clip_name` and `recovered` boolean —
   * unrecovered slots are explicitly marked `recovered: false` so WASM refuses to play any fallback!
   */
  public buildWasmSkillProfile(
    profile: CharacterRuntimeProfile,
    equippedSlots: readonly EquippedSlotInfo[],
    classProfile?: SecondClassRuntimeProfile | null
  ): HeroSkillProfileInput {
    const isElsword = profile.id === "elsword";
    const baseByClip = new Map(profile.skills.slots.map((s) => [s.canonClip, s]));

    const slots: HeroSkillSlotOverride[] = equippedSlots.map((eq, idx) => {
      const slotNum = idx + 1;
      const clipName = eq.recoveredClip ?? undefined;
      const recovered = Boolean(eq.recovered && clipName);
      const baseMatch = clipName ? baseByClip.get(clipName) : undefined;
      const duration = eq.duration && eq.duration > 0.15 ? eq.duration : (baseMatch?.duration ?? 1.5);
      const skPhys = clipName ? profile.skills.skillPhysics?.[clipName] : undefined;
      return {
        slot: slotNum,
        name: eq.name,
        mp_cost: eq.mpCost,
        cooldown: eq.cooldown ?? baseMatch?.cooldown ?? 6,
        duration,
        clip_name: clipName,
        recovered,
        anim_start: isElsword && clipName === "SP1a_AssaultSlash" ? 0.2 : 0.0,
        anim_speed:
          skPhys?.animSpeed && Math.abs(skPhys.animSpeed - 1.0) > 0.01
            ? skPhys.animSpeed
            : isElsword && clipName === "SP3a_ArmageddonBlade"
              ? 1.3
              : 1.0,
        apply_anim_move: skPhys ? skPhys.applyAnimMove : true,
        speed_events: skPhys ? skPhys.speedEvents : [],
      };
    });

    const combos: ClassComboOverride[] = (classProfile?.combos ?? []).map((c) => ({
      slot: c.slot,
      clip_name: c.clipName,
      name: c.name,
      duration: c.duration,
      cancel_start: c.cancelStart,
      cancel_end: c.cancelEnd,
      next_z: c.nextZ ?? null,
      next_x: c.nextX ?? null,
      anim_speed: c.animSpeed ?? 1.0,
      apply_anim_move: c.applyAnimMove ?? true,
      speed_events: c.speedEvents ?? [],
    }));

    const base_combo_physics: BaseComboPhysicsOverride[] = Object.entries(
      profile.skills.baseComboPhysics ?? {}
    ).map(([slot, phys]) => ({
      slot,
      anim_speed: phys.animSpeed ?? 1.0,
      apply_anim_move: phys.applyAnimMove,
      speed_events: phys.speedEvents ?? [],
    }));

    return {
      slots,
      awake_duration: profile.skills.awakeDuration,
      supports_armageddon_buff: profile.capabilities.supportsArmageddonBuff,
      combos,
      base_combo_physics,
    };
  }

  /** Audits every recovered skill across all 22 classes in `ClassFactory` against real FX handlers. */
  public auditAllClasses(
    classFactory: ClassFactory,
    manifest: SkillTreeManifest
  ): { totalRecovered: number; invalidRecovered: SkillRecoveryVerification[] } {
    let totalRecovered = 0;
    const invalidRecovered: SkillRecoveryVerification[] = [];
    for (const cls of classFactory.createAll()) {
      for (const sid of cls.recoveredSkillIds) {
        const sk = manifest.skills[String(sid)];
        if (!sk) continue;
        totalRecovered += 1;
        const v = this.verifySkillRecovery(cls.characterId, sk);
        if (!v.recovered) {
          invalidRecovered.push(v);
        }
      }
    }
    return { totalRecovered, invalidRecovered };
  }
}

export function createDefaultClassSkillFactory(): ClassSkillFactory {
  return new ClassSkillFactory();
}
