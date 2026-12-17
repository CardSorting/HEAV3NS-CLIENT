/**
 * Shared Deterministic KOG Lua Combat Frame-Data Registry (`combatFrameData.ts`).
 *
 * Loads provenance-stamped `staging/assets/combat_framedata_manifest.json` extracted directly
 * from authentic KOG `ClientScript/Major/*.lua` and `ClientScript/Npc/PVP_HERO_*.lua`.
 * Single source of truth for:
 *   - Exact `ATTACK_TIME0..N` multi-hit windows
 *   - Exact `REACT_TYPE` (`RT_SMALL_DAMAGE`, `RT_BIG_DAMAGE`, `RT_UP`, `RT_FLY`, `RT_DOWN`)
 *   - Exact `BACK_SPEED_X`, `BACK_SPEED_Y`, `FORCE_DOWN`, `STOP_TIME_ATT/DEF`, `DAMAGE`
 *   - Exact `HIT_TYPE`, `SLASH_TRACE`, `SPEED_Y` (aerial combo stall), and reach dimensions
 *
 * Zero DOM / Three.js dependencies (100% unit-testable in Node and browser).
 */
import type { HeroSkillProfileInput, HitReactionKind } from "../wasm/coreBridge.ts";

export interface KogHitboxDims {
  offset_forward: number;
  offset_y: number;
  half_length: number;
  half_height: number;
}

export interface KogClipFrameData {
  state: string;
  anim_clip: string;
  kog_react_type: string;
  reaction_type: HitReactionKind;
  hit_type: string;
  attack_windows: [number, number][];
  back_speed_x: number;
  back_speed_y: number;
  force_down: number;
  stop_time_att: number;
  stop_time_def: number;
  hitstop_secs: number;
  damage_mult: number;
  camera_crash_gap: number;
  slash_trace: [number, number] | null;
  attack_boxes: string[];
  air_speed_y: number | null;
  anim_speed: number;
  hitbox: KogHitboxDims;
}

export interface KogInitPhysic {
  RELOAD_ACCEL: number;
  G_ACCEL: number;
  MAX_G_SPEED: number;
  WALK_SPEED: number;
  RUN_SPEED: number;
  JUMP_SPEED: number;
  DASH_JUMP_SPEED: number;
}

export interface KogFighterFrameData {
  source_lua: string;
  source_sha256: string;
  init_physic: KogInitPhysic;
  unit_width: number;
  unit_height: number;
  state_count: number;
  clip_count: number;
  clips: Record<string, KogClipFrameData>;
}

export interface CombatFrameDataManifest {
  schema_version: number;
  pipeline: string;
  hero_count: number;
  epic_npc_count: number;
  total_clips: number;
  heroes: Record<string, KogFighterFrameData>;
  epic_npcs: Record<string, KogFighterFrameData>;
}

const EPIC_TO_ARCHETYPE: Record<string, string> = {
  low: "elsword",
  edan: "raven",
  lime: "rena",
  penensio: "elsword",
};

export class CombatFrameDataRegistry {
  private manifest: CombatFrameDataManifest | null = null;
  private heroLowerIndex = new Map<string, Map<string, KogClipFrameData>>();
  private npcLowerIndex = new Map<string, Map<string, KogClipFrameData>>();

  public isLoaded(): boolean {
    return this.manifest !== null;
  }

  public getManifest(): CombatFrameDataManifest | null {
    return this.manifest;
  }

  public loadFromObject(manifest: CombatFrameDataManifest): void {
    this.manifest = manifest;
    this.heroLowerIndex.clear();
    this.npcLowerIndex.clear();
    for (const [hid, fighter] of Object.entries(manifest.heroes ?? {})) {
      const map = new Map<string, KogClipFrameData>();
      for (const [clip, data] of Object.entries(fighter.clips ?? {})) {
        map.set(clip.toLowerCase(), data);
      }
      this.heroLowerIndex.set(hid.toLowerCase(), map);
    }
    for (const [nid, fighter] of Object.entries(manifest.epic_npcs ?? {})) {
      const map = new Map<string, KogClipFrameData>();
      for (const [clip, data] of Object.entries(fighter.clips ?? {})) {
        map.set(clip.toLowerCase(), data);
      }
      this.npcLowerIndex.set(nid.toLowerCase(), map);
    }
  }

  public async loadFromUrl(
    url = "/staging/assets/combat_framedata_manifest.json"
  ): Promise<CombatFrameDataManifest | null> {
    try {
      const resp = await fetch(url);
      if (!resp.ok) return null;
      const data = (await resp.json()) as CombatFrameDataManifest;
      this.loadFromObject(data);
      return data;
    } catch {
      return null;
    }
  }

  public getHeroClip(heroId: string, animClip: string): KogClipFrameData | null {
    if (!this.manifest || !animClip) return null;
    const hid = heroId.toLowerCase();
    const direct = this.manifest.heroes[hid]?.clips[animClip];
    if (direct) return direct;
    const lowerMap = this.heroLowerIndex.get(hid);
    if (!lowerMap) return null;
    const exactLower = lowerMap.get(animClip.toLowerCase());
    if (exactLower) return exactLower;
    // Handle `SK_<id>_<RealClip>` or `SI_...` aliases cleanly
    const stripped = animClip.replace(/^SK_\d+_/i, "").toLowerCase();
    return lowerMap.get(stripped) ?? null;
  }

  public getEpicNpcClip(npcId: string, animClip: string): KogClipFrameData | null {
    if (!this.manifest || !animClip) return null;
    const nid = npcId.toLowerCase();
    const direct = this.manifest.epic_npcs[nid]?.clips[animClip];
    if (direct) return direct;
    const lowerMap = this.npcLowerIndex.get(nid);
    const hit = lowerMap?.get(animClip.toLowerCase());
    if (hit) return hit;
    const archetype = EPIC_TO_ARCHETYPE[nid];
    if (archetype) {
      return this.getHeroClip(archetype, animClip);
    }
    return null;
  }

  public getHeroFighter(heroId: string): KogFighterFrameData | null {
    return this.manifest?.heroes[heroId.toLowerCase()] ?? null;
  }

  public getEpicNpcFighter(npcId: string): KogFighterFrameData | null {
    return this.manifest?.epic_npcs[npcId.toLowerCase()] ?? null;
  }
}

export const combatFrameData = new CombatFrameDataRegistry();

const CORE_BASE_COMBO_SLOTS = [
  "ComboZ1",
  "ComboZ2",
  "ComboZ3",
  "ComboZ4",
  "ComboZ4a",
  "ComboX1",
  "ComboX2",
  "ComboX3",
  "ComboX3a",
  "DashComboZ1",
  "DashComboZ2",
  "DashAttackX",
  "JumpAttackZ",
  "JumpAttackX",
];

/**
 * Enriches a Rust WASM `HeroSkillProfileInput` with authentic KOG Lua `ATTACK_TIME0..N`
 * multi-hit windows and `SPEED_Y` aerial combo stall impulses from `combat_framedata_manifest.json`.
 */
export function enrichWasmSkillProfileWithFrameData(
  heroId: string,
  profile: HeroSkillProfileInput
): HeroSkillProfileInput {
  if (!combatFrameData.isLoaded()) return profile;

  const slots = profile.slots.map((s) => {
    const fd = s.clip_name ? combatFrameData.getHeroClip(heroId, s.clip_name) : null;
    if (!fd) return s;
    const hitWindows =
      fd.attack_windows.length > 0
        ? fd.attack_windows.map(([t0, t1]): [number, number] => [
            Math.max(0.02, Math.min(s.duration * 0.9, t0)),
            Math.max(t0 + 0.06, Math.min(s.duration, t1)),
          ])
        : s.hit_windows;
    return {
      ...s,
      hit_windows: hitWindows,
      air_speed_y: fd.air_speed_y ?? s.air_speed_y,
    };
  });

  const combos = (profile.combos ?? []).map((c) => {
    const fd = combatFrameData.getHeroClip(heroId, c.clip_name);
    if (!fd) return c;
    const hitWindows =
      fd.attack_windows.length > 0
        ? fd.attack_windows.map(([t0, t1]): [number, number] => [
            Math.max(0.02, Math.min(c.duration * 0.9, t0)),
            Math.max(t0 + 0.06, Math.min(c.duration, t1)),
          ])
        : c.hit_windows;
    return {
      ...c,
      hit_windows: hitWindows,
      air_speed_y: fd.air_speed_y ?? c.air_speed_y,
    };
  });

  const baseBySlot = new Map((profile.base_combo_physics ?? []).map((b) => [b.slot, { ...b }]));
  for (const slot of CORE_BASE_COMBO_SLOTS) {
    const fd = combatFrameData.getHeroClip(heroId, slot);
    if (!fd) continue;
    if (fd.attack_windows.length === 0 && fd.air_speed_y === null) continue;
    const existing = baseBySlot.get(slot);
    if (existing) {
      if (fd.attack_windows.length > 0) existing.hit_windows = fd.attack_windows;
      if (fd.air_speed_y !== null) existing.air_speed_y = fd.air_speed_y;
    } else {
      baseBySlot.set(slot, {
        slot,
        anim_speed: fd.anim_speed || 1.0,
        apply_anim_move: true,
        speed_events: [],
        hit_windows: fd.attack_windows.length > 0 ? fd.attack_windows : undefined,
        air_speed_y: fd.air_speed_y ?? undefined,
      });
    }
  }

  return {
    ...profile,
    slots,
    combos,
    base_combo_physics: Array.from(baseBySlot.values()),
  };
}
