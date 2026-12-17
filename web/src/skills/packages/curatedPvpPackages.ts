/**
 * Consolidated Curated Skill Package Registry (8 Iconic Heroes · 8 Iconic 2nd Classes · 80 Unique Skills).
 *
 * Strictly aligned 1:1 with `tools/asset-pipeline/pvp_skill_curation.py`:
 *   - PvP-Eligible Roster (5): Lord Knight, Wind Sneaker, Blade Master, Sakra Devanam, Blazing Heart.
 *   - Town & Free-Roam Showcase Roster (3, PvP Disabled): Elemental Master, Code: Nemesis, Iron Paladin.
 *   - Exact 10 curated skills per hero (80 unique skills: 70 SK_* + 10 base).
 *   - Zero 300MP full-screen PvE wipes, zero A/B clones, zero passive aura/stall/stealth cheese.
 */
import type { SkillEffectHandler } from "../types.ts";
import {
  buildCuratedPackageHandlers,
  type CuratedSkillPackageSpec,
} from "./skillPackageFactory.ts";

const CURATED_PVP_SPECS_BY_HERO: Record<string, readonly CuratedSkillPackageSpec[]> = {
  // ── Elsword (Lord Knight — 9 curated SK_* skills) ──────────────────────────
  elsword: [
    { id: 1004, cues: [{ t: "SA_SSK_SPIRAL_BLAST_M02", fwd: 1.8, y: 1.0, sc: 1.4, spd: 7 }, { t: "SA_SSK_SPIRAL_BLAST_M08", fwd: 1.6, y: 1.0, sc: 1.2, spd: 7 }] },
    { id: 1007, cues: [{ t: "AeroTornado01", fwd: 0, y: 0.2, sc: [1.3, 1.05, 1.3], trace: true }, { t: "Elsword_SI_SA_Sonic_Blade_Mesh01", fwd: 0, y: 0.9, sc: 1.3, spinY: 10, trace: true }] },
    { id: 1008, cues: [{ t: "AeroTornado01", fwd: 1.8, y: 0.2, sc: [1.25, 1.35, 1.25], spd: 4.5 }] },
    { id: 1205, cues: [{ t: "MegaSlashBackDust", fwd: 0.2, y: 0.12, sc: 0.95 }] },
    { id: 1208, cues: [{ t: "Elsword_SI_SA_Sonic_Blade_Mesh01", fwd: 1.2, y: 1.2, sc: 1.1 }] },
    { id: 1209, cues: [{ t: "FatalFury01", fwd: 1.3, y: 0.95, sc: 1.1 }] },
    { id: 1211, cues: [{ t: "Elsword_SI_SA_Sonic_Blade_Mesh01", fwd: 1.8, y: 1.0, sc: 1.3, spd: 9 }, { t: "Elsword_SI_SA_Sonic_Blade_Mesh02", fwd: 1.8, y: 1.0, sc: 1.2, spd: 9 }] },
    { id: 1212, cues: [{ t: "Elsword_SI_SA_Sonic_Blade_Mesh01", fwd: 1.0, y: 0.85, sc: 1.15, trace: true }] },
    { id: 1213, cues: [{ t: "FlameGeyserLand", fwd: 1.4, y: 0.1, sc: 1.2 }, { t: "MegaSlash", fwd: 1.4, y: 0.85, sc: 1.2 }] },
  ],

  // ── Aisha (Elemental Master — 7 curated SK_* skills, Town Showcase) ────────
  aisha: [
    { id: 2004, cues: [{ t: "FireBallBig", fwd: 1.2, y: 1.1, sc: 1.15, spd: 9 }] },
    { id: 2006, cues: [{ t: "Aisha_LIGHTNING_SHOWER_M02", fwd: 1.6, y: 1.0, sc: 1.25, spd: 9 }] },
    { id: 2202, cues: [{ t: "Aisha_LIGHTNING_SHOWER_M02", fwd: 0.0, y: 0.9, sc: 0.95 }] },
    { id: 2206, cues: [{ t: "Aisha_LIGHTNING_SHOWER_M01", fwd: 1.5, y: 0.3, sc: 1.1, spd: 8 }] },
    { id: 2207, cues: [{ t: "GustScrew01", fwd: 1.4, y: 0.4, sc: [1.2, 1.3, 1.2], spd: 4.5 }] },
    { id: 2209, cues: [{ t: "FireBallBig", fwd: 1.6, y: 0.7, sc: 1.3 }] },
    { id: 2211, cues: [{ t: "Aisha_LIGHTNING_SHOWER_M02", fwd: 1.6, y: 0.9, sc: 1.15, spd: 9 }] },
  ],

  // ── Rena (Wind Sneaker — 10 curated SK_* skills) ───────────────────────────
  rena: [
    { id: 3004, cues: [{ t: "PerfectStorm03", fwd: 1.5, y: 0.8, sc: 1.25, spd: 7 }] },
    { id: 3005, cues: [{ t: "AeroTornado01", fwd: 1.2, y: 0.15, sc: 1.2 }] },
    { id: 3007, cues: [{ t: "AeroTornado01", at: 0.45, fwd: 1.2, y: 0.15, sc: [1.5, 1.2, 1.5] }] },
    { id: 3203, cues: [{ t: "PerfectStorm01", fwd: 0.9, y: 0.9, sc: 0.95 }] },
    { id: 3206, cues: [{ t: "PerfectStorm01", fwd: 1.0, y: 0.6, sc: 0.95 }] },
    { id: 3207, cues: [{ t: "PerfectStorm03", fwd: 1.0, y: 0.45, sc: 0.9 }] },
    { id: 3208, cues: [{ t: "PerfectStorm03", fwd: 1.05, y: 0.85, sc: 0.95 }] },
    { id: 3210, cues: [{ t: "PerfectStorm03", fwd: 1.2, y: 0.6, sc: 1.15 }] },
    { id: 3211, cues: [{ t: "AeroTornado01", fwd: 1.3, y: 0.25, sc: 1.05 }] },
    { id: 3212, cues: [{ t: "PerfectStorm03", fwd: 1.0, y: 0.8, sc: 0.95 }] },
  ],

  // ── Raven (Blade Master — 9 curated SK_* skills) ───────────────────────────
  raven: [
    { id: 4005, cues: [{ t: "Raven_DashJumpAttackX01", fwd: 1.7, y: 0.95, sc: [1.5, 1.4, 1.5], spd: 12 }] },
    { id: 4007, cues: [{ t: "Raven_MagnumBlaster01_Mesh", fwd: 1.3, y: 0.8, sc: 1.3 }] },
    { id: 4009, cues: [{ t: "Raven_EarthBreaker01_Mesh", fwd: 1.6, y: 0.25, sc: 1.45 }, { t: "Raven_EarthBreaker01_Stone", fwd: 1.6, y: 0.1, sc: 1.4 }] },
    { id: 4205, cues: [{ t: "Raven_DashJumpAttackX01", fwd: 1.1, y: 0.9, sc: 1.0 }] },
    { id: 4207, cues: [{ t: "Raven_DashJumpAttackX01", fwd: 1.4, y: 0.95, sc: 1.35 }] },
    { id: 4208, cues: [{ t: "Raven_DashJumpAttackX01", fwd: 1.2, y: 0.85, sc: 1.05 }] },
    { id: 4209, cues: [{ t: "Raven_DashJumpAttackX01", fwd: 1.5, y: 0.95, sc: 1.25 }] },
    { id: 4210, cues: [{ t: "Raven_DashJumpAttackX01", fwd: 1.4, y: 0.9, sc: 1.15, spd: 8 }] },
    { id: 4211, cues: [{ t: "Raven_DashJumpAttackX01", fwd: 1.6, y: 0.9, sc: 1.3 }] },
  ],

  // ── Eve (Code: Nemesis — 7 curated SK_* skills, Town Showcase) ─────────────
  eve: [
    { id: 5004, cues: [{ t: "Mesh_Eve_Sp2a_IllusionStinger01", fwd: 1.8, y: 0.95, sc: 1.4 }, { t: "Mesh_Eve_Sp3aA_GBH02", at: 0.55, fwd: 2.2, y: 0.9, sc: 1.45 }] },
    { id: 5007, cues: [{ t: "Mesh_Eve_Sp1aA_IllusionStrike01", fwd: 0.4, y: 1.05, sc: 1.45 }] },
    { id: 5009, cues: [{ t: "Mesh_Eve_Sp2a_IllusionStinger01", fwd: 1.9, y: 1.2, sc: 1.55, spd: 8 }, { t: "Mesh_Eve_Sp2a_IllusionStinger02", fwd: 2.2, y: 0.8, sc: 1.4 }] },
    { id: 5206, cues: [{ t: "Lightning01_Nasod_Watch", fwd: 0.0, y: 0.95, sc: 1.3 }, { t: "Lightning03_Nasod_Watch", fwd: 0.0, y: 0.95, sc: 1.2 }] },
    { id: 5208, cues: [{ t: "Mesh_Eve_Sp1aA_IllusionStrike01", fwd: 1.4, y: 1.0, sc: 1.2, spd: 9 }] },
    { id: 5211, cues: [{ t: "Wally_9th_RampageLaser01_Mesh", fwd: 1.7, y: 1.0, sc: 0.95 }] },
    { id: 5213, cues: [{ t: "Mesh_Eve_Sp1aA_IllusionStrike01", fwd: 1.2, y: 0.6, sc: 1.15 }] },
  ],

  // ── Chung (Iron Paladin — 9 curated SK_* skills, Town Showcase) ────────────
  chung: [
    { id: 6001, cues: [{ t: "CHUNG_ACELDAMA_SHELL_MainEffect", fwd: 1.4, y: 1.05, sc: 1.2, spd: 12 }] },
    { id: 6005, cues: [{ t: "CHUNG_GIGANTIC_IMPACT05", fwd: 0.0, y: 0.2, sc: 1.5 }, { t: "CHUNG_GIGANTIC_IMPACT06", fwd: 0.0, y: 0.3, sc: 1.45 }] },
    { id: 6008, cues: [{ t: "CHUNG_GIGANTIC_IMPACT05", fwd: 0.0, y: 0.35, sc: 1.7 }] },
    { id: 6010, cues: [{ t: "CHUNG_GIGANTIC_IMPACT04", at: 0.55, fwd: 1.6, y: 0.15, sc: [1.7, 1.6, 1.7] }, { t: "CHUNG_GIGANTIC_IMPACT06", at: 0.55, fwd: 1.6, y: 0.25, sc: 1.6 }] },
    { id: 6206, cues: [{ t: "CHUNG_BRUTAL_SWING_02", fwd: 1.5, y: 0.9, sc: 1.3 }] },
    { id: 6208, cues: [{ t: "CHUNG_GIGANTIC_IMPACT04", at: 0.5, fwd: 1.3, y: 0.15, sc: 1.2 }] },
    { id: 6209, cues: [{ t: "CHUNG_Detonation_End04", fwd: 1.4, y: 0.85, sc: 1.15 }] },
    { id: 6210, cues: [{ t: "CHUNG_Detonation_End04", fwd: 1.7, y: 0.85, sc: 1.35, spd: 8 }] },
    { id: 6211, cues: [{ t: "CHUNG_BRUTAL_SWING_02", fwd: 1.5, y: 0.9, sc: 1.35, spd: 8 }] },
  ],

  // ── Ara (Sakra Devanam — 10 curated SK_* skills) ───────────────────────────
  ara: [
    { id: 7000, cues: [{ t: "ARA_SA_PullingPierce_M02", fwd: 1.5, y: 0.95, sc: 1.3 }] },
    { id: 7004, cues: [{ t: "Ara_TempestDance_Blade", at: 0.45, fwd: 1.8, y: 1.0, sc: 1.55 }] },
    { id: 7005, cues: [{ t: "SI_SA_ALH_DESCENT_DRAGON_Stone_A", fwd: 1.8, y: 0.15, sc: 1.3 }, { t: "SI_SA_ALH_DESCENT_DRAGON_Stone_B", fwd: 1.8, y: 0.15, sc: 1.3 }] },
    { id: 7006, cues: [{ t: "Ara_TempestDance_Blade", fwd: 1.5, y: 0.9, sc: 1.45 }, { t: "Ara_TempestDance_GroundImpact", fwd: 1.5, y: 0.15, sc: 1.35 }] },
    { id: 7007, cues: [{ t: "Ara_TempestDance_Blade", fwd: 1.8, y: 1.0, sc: 1.5, spd: 9 }] },
    { id: 7208, cues: [{ t: "SI_SA_ALH_DESCENT_DRAGON_Stone_B", fwd: 1.3, y: 0.15, sc: 1.05 }] },
    { id: 7209, cues: [{ t: "Ara_TempestDance_Blade", fwd: 1.1, y: 0.9, sc: 1.05 }] },
    { id: 7210, cues: [{ t: "Ara_TempestDance_GroundImpact", fwd: 1.5, y: 0.85, sc: 1.25 }] },
    { id: 7212, cues: [{ t: "Ara_TempestDance_Blade", fwd: 1.5, y: 0.9, sc: 1.3, spd: 9 }] },
    { id: 7213, cues: [{ t: "Ara_TempestDance_GroundImpact", fwd: 1.2, y: 0.25, sc: 1.15 }] },
  ],

  // ── Elesis (Blazing Heart — 9 curated SK_* skills) ─────────────────────────
  elesis: [
    { id: 8809, cues: [{ t: "Elsword_SI_SA_Sonic_Blade_Mesh01", at: 0.2, fwd: 1.25, y: 0.95, sc: 1.15, spd: 9.5 }, { t: "Elsword_SI_SA_Sonic_Blade_Mesh02", at: 0.65, fwd: 1.35, y: 0.95, sc: 1.25, spd: 11 }] },
    { id: 8841, cues: [{ t: "FlameGeyser", at: 0.32, fwd: 1.5, y: 0.15, sc: 1.3 }, { t: "SA_EL_MEGA_BURSTER_FIRE_CIRCLE", at: 0.32, fwd: 1.5, y: 0.1, sc: 1.25 }], orbs: [{ at: 0.32, spd: 12.2, sc: 1.1, y: 0.95 }] },
    { id: 8842, cues: [{ t: "Elesis_SBH_FireBall_Circle", at: 0.22, fwd: 0.9, y: 0.95, sc: 1.1 }, { t: "Elsword_Sword_Wave_Slash_M01", at: 0.48, fwd: 1.6, y: 0.95, sc: 1.4, spd: 12 }], orbs: [{ at: 0.48, spd: 14.0, sc: 1.4, y: 1.0 }] },
    { id: 8843, cues: [{ t: "Elesis_SBH_BlazeWing", at: 0.24, fwd: 1.4, y: 1.0, sc: 1.4, spd: 13.5, life: 0.95 }], orbs: [{ at: 0.24, spd: 14.2, sc: 1.45, y: 1.05 }, { at: 0.44, spd: 15.0, sc: 1.55, y: 1.08 }] },
    { id: 8844, cues: [{ t: "SA_EL_MEGA_BURSTER_FIRE_CIRCLE", at: 0.52, fwd: 1.2, y: 0.15, sc: 1.65 }, { t: "SA_EL_MEGA_BURSTER_M02", at: 0.52, fwd: 1.2, y: 0.45, sc: 1.55 }], orbs: [{ at: 0.52, spd: 13.0, sc: 1.35, y: 0.95 }] },
    { id: 8846, cues: [{ t: "SA_EL_MEGA_BURSTER_FIRE_CIRCLE", at: 0.62, fwd: 1.1, y: 0.18, sc: 1.2 }], orbs: [{ at: 0.18, spd: 13.8, sc: 1.25, y: 1.05 }, { at: 0.38, spd: 14.4, sc: 1.35, y: 1.08 }, { at: 0.62, spd: 15.2, sc: 1.5, y: 1.1 }] },
    { id: 8847, cues: [{ t: "Elsword_MagicKnight_RisingSlash04_Mesh_HYPER", at: 0.28, fwd: 1.4, y: 0.2, sc: 1.45 }, { t: "FlameGeyserLand", at: 0.28, fwd: 1.4, y: 0.1, sc: [1.45, 1.0, 1.45] }], orbs: [{ at: 0.5, spd: 12.8, sc: 1.3, y: 0.95 }] },
    { id: 8848, cues: [{ t: "ArmagedonBladeHyper", at: 0.34, fwd: 1.6, y: 1.0, sc: 1.55 }, { t: "SA_EL_MEGA_BURSTER_FIRE_CIRCLE", at: 0.72, fwd: 1.7, y: 0.15, sc: 1.6 }, { t: "Elesis_SBH_BlazeWing", at: 0.72, fwd: 1.5, y: 1.02, sc: 1.5, spd: 14, life: 1.0 }], orbs: [{ at: 0.34, spd: 14.5, sc: 1.45, y: 1.05 }] },
    { id: 8849, cues: [{ t: "SA_EL_MEGA_BURSTER_M02", at: 0.56, fwd: 1.5, y: 0.25, sc: 1.45 }], orbs: [{ at: 0.56, spd: 13.0, sc: 1.3, y: 0.9 }] },
  ],
};

export function createCuratedPvpSkillHandlers(characterId: string): SkillEffectHandler[] {
  const specs = CURATED_PVP_SPECS_BY_HERO[characterId];
  return specs ? buildCuratedPackageHandlers(characterId, specs) : [];
}
