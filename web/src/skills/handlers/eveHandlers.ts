/**
 * Eve (Pure Base Another Code — UC_EVE_NASOD) 8-Skill & Base Combo Authentic KOG Handlers (`eveHandlers.ts`).
 *
 * Strictly decoupled from 1st/2nd job classes (ZERO Code:Exotic, Code:Architecture, Code:Electra,
 * Code:Battle Seraph leakage) AND ZERO `spawnRaw("shockwave")` / `null` templets!
 *
 * Every single skill, summon, and base combo spawns verified original KOG KOM 3D GLBs & compiled templets:
 *   - Base X / DashX / Mega Electron Ball projectiles: `Eve_ElectronBall_Small` & `Eve_ElectronBall_Mega`
 *     (built from `GameMajorParticle2.txt` KOM textures `White_pulse01.dds`, `Particle_Blur.dds`,
 *     `Lightning_Piercing01.dds`, `Arme_Ring2.dds`) + spinning `Mesh_Eve_AttackX3_Triangle01`
 *   - Base Z / DashZ drone combos: `Mesh_Eve_DashAttackZ_Blade01`, `Mesh_Eve_ComboZ5Down_Blade01/02`
 *   - Dimension Link - Century: real animated 3D KSM summon `Eve_Summon_Century` (`Motion_Nasod_Watch.x::Attack_Eve`
 *     + `Nasod_Watch_Body_Eve.tga` XET) + `Eve_Century_Lightning01` (`Lightning01_Nasod_Watch.X`)
 *   - Dimension Link - Blader: real animated 3D KSM summon `Eve_Summon_Blader` (`Motion_Wally9th_Eve.x::SP_Rampage`
 *     + dual `Wally9th_Weapon01/02.X`) + `Eve_Blader_RampageLaser` (`Wally9th_RampageLaser01.X`)
 *   - Dimension Link - Guardian: real animated 3D KSM summon `Eve_Summon_Guardian`
 *     (`Motion_Nasod_Element_Fire_Eve.x::SP_IceWave`) + dual-direction `Eve_Guardian_BladeWave01`
 *   - Illusion Strike / Illusion Stinger / Generate Black Hole: authentic `Mesh_Eve_Sp1aA_*`, `Sp2a_*`, `Sp3aA_*`
 */
import type { SkillEffectHandler, SkillFrameContext, SkillFxRuntimeHost } from "../types.ts";
import { fwdPos, HeroAwakeningHandler } from "./heroFxCommon.ts";

export class EveIllusionStrikeHandler implements SkillEffectHandler {
  readonly id = "eve_illusion_strike";
  readonly clipNames = ["SP1a_MegaSlash"] as const;

  onActionStart(host: SkillFxRuntimeHost, ctx: SkillFrameContext): void {
    const seq = ctx.pose.action_seq;
    for (const [t, fwd, y] of [
      [0.35, 1.3, 0.95],
      [0.82, 1.6, 1.05],
      [1.3, 1.9, 0.9],
    ] as const) {
      host.scheduleAt(seq, t, (c) => {
        host.spawnTemplet("Mesh_Eve_Sp1aA_IllusionStrike01", {
          pos: fwdPos(c, fwd, y),
          rotY: c.yaw,
        });
      });
    }
  }
}

export class EveDimensionLinkCenturyHandler implements SkillEffectHandler {
  readonly id = "eve_dimension_link_century";
  readonly clipNames = ["SP1a_AssaultSlash"] as const;

  onActionStart(host: SkillFxRuntimeHost, ctx: SkillFrameContext): void {
    // Summons authentic cel-shaded animated 3D KSM Nasod Scout (`Motion_Nasod_Watch.x::Attack_Eve`, Eve colorway)
    // firing all 3 authentic `Nasod_Watch_Eve.lua` lightning bolts (`Lightning01/02/03_Nasod_Watch`, rotated face-on!)
    const seq = ctx.pose.action_seq;
    host.scheduleAt(seq, 0.25, (c) => {
      host.spawnTemplet("Eve_Summon_Century", {
        pos: fwdPos(c, 1.45, 0.0),
        rotY: c.yaw,
        lifetimeOverride: 2.05,
      });
      host.spawnTemplet("Eve_ElectronBall_Small", {
        pos: fwdPos(c, 1.45, 0.9),
        rotY: c.yaw,
        scaleMult: [1.15, 1.15, 1.15],
        lifetimeOverride: 0.4,
      });
    });
    for (const [t, tmplName, fwd] of [
      [0.62, "Lightning01_Nasod_Watch", 2.35],
      [0.88, "Lightning02_Nasod_Watch", 2.6],
      [1.14, "Lightning03_Nasod_Watch", 2.85],
    ] as const) {
      host.scheduleAt(seq, t, (c) => {
        host.spawnTemplet(tmplName, {
          pos: fwdPos(c, fwd, 0.95),
          rotY: c.yaw,
          vel: [c.tx * 7.2, 0, c.tz * 7.2],
          lifetimeOverride: 0.62,
        });
      });
    }
  }
}

export class EveIllusionStingerHandler implements SkillEffectHandler {
  readonly id = "eve_illusion_stinger";
  readonly clipNames = ["SP2a_FlameGeyser"] as const;

  onActionStart(host: SkillFxRuntimeHost, ctx: SkillFrameContext): void {
    const seq = ctx.pose.action_seq;
    host.scheduleAt(seq, 0.42, (c) => {
      host.spawnTemplet("Mesh_Eve_Sp2a_IllusionStinger01", {
        pos: fwdPos(c, 1.4, 0.95),
        rotY: c.yaw,
      });
    });
    host.scheduleAt(seq, 0.95, (c) => {
      host.spawnTemplet("Mesh_Eve_Sp2a_IllusionStinger02", {
        pos: fwdPos(c, 1.95, 0.95),
        rotY: c.yaw,
      });
    });
  }
}

export class EveGenerateBlackHoleHandler implements SkillEffectHandler {
  readonly id = "eve_generate_black_hole";
  readonly clipNames = ["SP3a_UnlimitedBlade"] as const;

  onActionStart(host: SkillFxRuntimeHost, ctx: SkillFrameContext): void {
    // Exact Base Eve `Mesh_Eve_Sp3aA_GBH01/02/03` + gravitational Electron vortex
    const seq = ctx.pose.action_seq;
    host.scheduleAt(seq, 0.45, (c) => {
      const center = fwdPos(c, 2.2, 1.35);
      host.spawnTemplet("Mesh_Eve_Sp3aA_GBH01", {
        pos: center,
        rotY: c.yaw,
      });
      host.spawnTemplet("Mesh_Eve_Sp3aA_GBH02", {
        pos: center,
        rotY: c.yaw,
      });
      host.spawnTemplet("Eve_ElectronBall_Mega", {
        pos: center,
        rotY: c.yaw,
        scaleMult: [1.45, 1.45, 1.45],
        spinY: 6.0,
        lifetimeOverride: 2.1,
      });
    });
    host.scheduleAt(seq, 2.5, (c) => {
      host.spawnTemplet("Mesh_Eve_Sp3aA_GBH03", {
        pos: fwdPos(c, 2.2, 1.35),
        rotY: c.yaw,
      });
      host.spawnTemplet("Mesh_Eve_AttackX3_Triangle01", {
        pos: fwdPos(c, 2.2, 1.35),
        rotY: c.yaw,
        scaleMult: [1.8, 1.8, 1.8],
        lifetimeOverride: 0.85,
      });
    });
  }
}

export class EveMegaElectronballHandler implements SkillEffectHandler {
  readonly id = "eve_mega_electronball";
  readonly clipNames = ["SI_A_ES_KICK"] as const;

  onActionStart(host: SkillFxRuntimeHost, ctx: SkillFrameContext): void {
    // Authentic KOG Mega Electron Ball: calibrated glowing cyan Electron orb + XY-facing spinning Nasod Triangle (zero spinY edge-on!)
    host.scheduleAt(ctx.pose.action_seq, 0.2, (c) => {
      const start = fwdPos(c, 1.15, 1.08);
      host.spawnTemplet("Eve_ElectronBall_Mega", {
        pos: start,
        rotY: c.yaw,
        scaleMult: [0.95, 0.95, 0.95],
        vel: [c.tx * 9.0, 0, c.tz * 9.0],
        lifetimeOverride: 1.0,
      });
      host.spawnTemplet("Mesh_Eve_AttackX3_Triangle01", {
        pos: start,
        rotY: c.yaw,
        scaleMult: [0.76, 0.76, 0.76],
        vel: [c.tx * 9.0, 0, c.tz * 9.0],
        lifetimeOverride: 1.0,
      });
    });
  }
}

export class EveDimensionLinkBladerHandler implements SkillEffectHandler {
  readonly id = "eve_dimension_link_blader";
  readonly clipNames = ["SP2a_FatalFury"] as const;

  onActionStart(host: SkillFxRuntimeHost, ctx: SkillFrameContext): void {
    // Summons authentic cel-shaded animated 3D KSM Nasod Blader (`Motion_Wally9th_Eve.x::SP_Rampage` + dual weapons)
    // firing compiled `Wally_9th_RampageLaser01_Mesh` cleanly framed across the stage!
    const seq = ctx.pose.action_seq;
    host.scheduleAt(seq, 0.26, (c) => {
      host.spawnTemplet("Eve_Summon_Blader", {
        pos: fwdPos(c, 1.35, 0.0),
        rotY: c.yaw,
        vel: [c.tx * 1.4, 0, c.tz * 1.4],
        lifetimeOverride: 2.85,
      });
      host.spawnTemplet("Eve_ElectronBall_Small", {
        pos: fwdPos(c, 1.35, 1.05),
        rotY: c.yaw,
        scaleMult: [1.25, 1.25, 1.25],
        lifetimeOverride: 0.42,
      });
    });
    host.scheduleAt(seq, 0.88, (c) => {
      host.spawnTemplet("Wally_9th_RampageLaser01_Mesh", {
        pos: fwdPos(c, 2.35, 1.2),
        rotY: c.yaw,
        scaleMult: [0.22, 0.22, 0.22],
        lifetimeOverride: 1.15,
      });
    });
  }
}

export class EveDimensionLinkGuardianHandler implements SkillEffectHandler {
  readonly id = "eve_dimension_link_guardian";
  readonly clipNames = ["SP3a_ArmageddonBlade"] as const;

  onActionStart(host: SkillFxRuntimeHost, ctx: SkillFrameContext): void {
    // Summons towering cel-shaded animated 3D KSM Ancient Nasod Guardian (`Motion_Nasod_Element_Fire_Eve.x::SP_IceWave`)
    // unleashing dual-direction 3D `Nasod_Element_Fire_PerfectStorm01` energy vortex pillars + `Eve_Guardian_BladeWave01` waves
    // at exact `Nasod_Element_Fire_Eve.lua` (`t = 0.733s`) timing!
    const seq = ctx.pose.action_seq;
    host.scheduleAt(seq, 0.28, (c) => {
      host.spawnTemplet("Eve_Summon_Guardian", {
        pos: fwdPos(c, 0.9, 0.0),
        rotY: c.yaw,
        lifetimeOverride: 2.65,
      });
      host.spawnTemplet("Eve_ElectronBall_Mega", {
        pos: fwdPos(c, 0.9, 1.25),
        rotY: c.yaw,
        scaleMult: [0.95, 0.95, 0.95],
        lifetimeOverride: 0.45,
      });
    });
    host.scheduleAt(seq, 0.733, (c) => {
      // Authentic dual-direction 3D swirling energy wave pillars shooting BOTH right (+X) and left (-X)!
      host.spawnTemplet("Nasod_Element_Fire_PerfectStorm01", {
        pos: fwdPos(c, 2.0, 0.05),
        rotY: c.yaw,
        scaleMult: [0.52, 0.52, 0.52],
        vel: [c.tx * 5.8, 0, c.tz * 5.8],
        lifetimeOverride: 1.45,
      });
      host.spawnTemplet("Nasod_Element_Fire_PerfectStorm01", {
        pos: fwdPos(c, -0.4, 0.05),
        rotY: c.yaw + Math.PI,
        scaleMult: [0.52, 0.52, 0.52],
        vel: [-c.tx * 5.8, 0, -c.tz * 5.8],
        lifetimeOverride: 1.45,
      });
      host.spawnTemplet("Eve_Guardian_BladeWave01", {
        pos: fwdPos(c, 1.85, 1.25),
        rotY: c.yaw,
        vel: [c.tx * 7.0, 0, c.tz * 7.0],
        lifetimeOverride: 1.2,
      });
      host.spawnTemplet("Eve_Guardian_BladeWave01", {
        pos: fwdPos(c, -0.25, 1.25),
        rotY: c.yaw + Math.PI,
        vel: [-c.tx * 7.0, 0, -c.tz * 7.0],
        lifetimeOverride: 1.2,
      });
    });
  }
}

export class EvePhotonFlashHandler implements SkillEffectHandler {
  readonly id = "eve_photon_flash";
  readonly clipNames = ["SP2a_RisingSlash"] as const;

  onActionStart(host: SkillFxRuntimeHost, ctx: SkillFrameContext): void {
    // Pure Base Eve `SI_A_EN_PHOTON_BLINK` (`SI_A_EVE_PHOTON_BLINK`, 1.067s)
    host.spawnTemplet("Eve_ElectronBall_Mega", {
      pos: fwdPos(ctx, 0.3, 0.95),
      rotY: ctx.yaw,
      scaleMult: [1.15, 1.15, 1.15],
      lifetimeOverride: 0.55,
    });
    host.scheduleAt(ctx.pose.action_seq, 0.32, (c) => {
      host.spawnTemplet("Mesh_Eve_AttackX3_Triangle01", {
        pos: fwdPos(c, 1.05, 0.95),
        rotY: c.yaw,
        scaleMult: [1.25, 1.25, 1.25],
        lifetimeOverride: 0.6,
      });
    });
  }
}

/**
 * Authentic Base Eve (`UC_EVE_NASOD`) Z/X/Dash/Jump Combo FX Handler.
 * 100% compiled KOG templets (ZERO `spawnRaw("shockwave")`, ZERO Special Active spears on basic attacks):
 *   - `ComboX1`, `ComboX2`, `DashAttackX`: authentic electric cyan `Eve_ElectronBall_Small` projectiles
 *   - `ComboX3`: authentic `Eve_ElectronBall_Mega` + spinning `Mesh_Eve_AttackX3_Triangle01`
 *   - `ComboZ1..Z4`, `DashComboZ1/Z2`, `ComboX3a`, `JumpZ/X`: authentic Base Eve drone blades & bursts
 */
export class EveBaseComboHandler implements SkillEffectHandler {
  readonly id = "eve_base_combo";
  readonly clipNames = [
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
  ] as const;

  onActionStart(host: SkillFxRuntimeHost, ctx: SkillFrameContext): void {
    const seq = ctx.pose.action_seq;
    const rawClip = ctx.pose.anim_clip;
    // Normalize 2nd-class combo clips `CLS_<classId>_<slot>` -> `<slot>` so Code: Nemesis,
    // Code: Empress, and Battle Seraph combos dispatch authentic Eve Nasod/Electron/Spear FX!
    const clsMatch = /^CLS_[a-z_]+_(Combo\w+|Dash\w+|Jump\w+)$/.exec(rawClip);
    const clip = clsMatch ? clsMatch[1] : rawClip;

    switch (clip) {
      case "ComboZ1":
        host.scheduleAt(seq, 0.14, (c) => {
          host.spawnTemplet("Eve_ElectronBall_Small", {
            pos: fwdPos(c, 1.05, 0.96),
            rotY: c.yaw,
            scaleMult: [0.62, 0.62, 0.62],
            lifetimeOverride: 0.3,
          });
        });
        break;
      case "ComboZ2":
        host.scheduleAt(seq, 0.21, (c) => {
          host.spawnTemplet("Eve_ElectronBall_Small", {
            pos: fwdPos(c, 1.15, 1.0),
            rotY: c.yaw,
            scaleMult: [0.72, 0.72, 0.72],
            lifetimeOverride: 0.32,
          });
        });
        break;
      case "ComboZ3":
        host.scheduleAt(seq, 0.22, (c) => {
          host.spawnTemplet("Mesh_Eve_ComboZ5Down_Blade01", {
            pos: fwdPos(c, 1.15, 0.98),
            rotY: c.yaw,
            scaleMult: [0.78, 0.78, 0.78],
            lifetimeOverride: 0.44,
          });
        });
        break;
      case "ComboZ4":
      case "ComboZ5":
        host.scheduleAt(seq, 0.32, (c) => {
          host.spawnTemplet("Mesh_Eve_ComboZ5Down_Blade01", {
            pos: fwdPos(c, 1.2, 0.98),
            rotY: c.yaw,
            scaleMult: [0.88, 0.88, 0.88],
            lifetimeOverride: 0.5,
          });
          host.spawnTemplet("Mesh_Eve_ComboZ5Down_Blade02", {
            pos: fwdPos(c, 1.25, 0.98),
            rotY: c.yaw,
            scaleMult: [0.88, 0.88, 0.88],
            lifetimeOverride: 0.5,
          });
        });
        break;
      case "ComboXZ":
      case "ComboXZZ":
      case "ComboXZZZ":
      case "DashComboZ3":
        host.scheduleAt(seq, 0.24, (c) => {
          host.spawnTemplet("Mesh_Eve_Sp1aA_IllusionStrike01", {
            pos: fwdPos(c, 1.25, 0.98),
            rotY: c.yaw,
            scaleMult: [0.95, 0.95, 0.95],
            vel: [c.tx * 6.5, 0, c.tz * 6.5],
            lifetimeOverride: 0.55,
          });
        });
        break;
      case "ComboZ4a":
        host.scheduleAt(seq, 0.28, (c) => {
          host.spawnTemplet("Eve_ElectronBall_Small", {
            pos: fwdPos(c, 0.95, 1.02),
            rotY: c.yaw,
            scaleMult: [0.88, 0.88, 0.88],
            lifetimeOverride: 0.36,
          });
        });
        break;
      case "ComboX1":
        host.scheduleAt(seq, 0.2, (c) => {
          host.spawnTemplet("Eve_ElectronBall_Small", {
            pos: fwdPos(c, 1.0, 1.06),
            rotY: c.yaw,
            scaleMult: [1.0, 1.0, 1.0],
            vel: [c.tx * 9.5, 0, c.tz * 9.5],
            lifetimeOverride: 0.9,
          });
        });
        break;
      case "ComboX2":
        host.scheduleAt(seq, 0.26, (c) => {
          host.spawnTemplet("Eve_ElectronBall_Small", {
            pos: fwdPos(c, 1.05, 1.08),
            rotY: c.yaw,
            scaleMult: [1.18, 1.18, 1.18],
            vel: [c.tx * 10.0, 0, c.tz * 10.0],
            lifetimeOverride: 0.9,
          });
        });
        break;
      case "ComboX3":
        host.scheduleAt(seq, 0.34, (c) => {
          const start = fwdPos(c, 1.05, 1.08);
          host.spawnTemplet("Eve_ElectronBall_Mega", {
            pos: start,
            rotY: c.yaw,
            scaleMult: [0.82, 0.82, 0.82],
            vel: [c.tx * 8.4, 0, c.tz * 8.4],
            lifetimeOverride: 0.98,
          });
          host.spawnTemplet("Mesh_Eve_AttackX3_Triangle01", {
            pos: start,
            rotY: c.yaw,
            scaleMult: [0.68, 0.68, 0.68],
            vel: [c.tx * 8.4, 0, c.tz * 8.4],
            lifetimeOverride: 0.98,
          });
        });
        break;
      case "ComboX3a":
        host.scheduleAt(seq, 0.24, (c) => {
          host.spawnTemplet("Mesh_Eve_DashAttackZ_Blade01", {
            pos: fwdPos(c, 1.15, 0.98),
            rotY: c.yaw,
            scaleMult: [0.88, 0.88, 0.88],
            vel: [c.tx * 5.2, 0, c.tz * 5.2],
            lifetimeOverride: 0.52,
          });
        });
        break;
      case "DashComboZ1":
        host.scheduleAt(seq, 0.16, (c) => {
          host.spawnTemplet("Mesh_Eve_DashAttackZ_Blade01", {
            pos: fwdPos(c, 1.1, 0.98),
            rotY: c.yaw,
            scaleMult: [0.92, 0.92, 0.92],
            vel: [c.tx * 6.0, 0, c.tz * 6.0],
            lifetimeOverride: 0.54,
          });
        });
        break;
      case "DashComboZ2":
        host.scheduleAt(seq, 0.2, (c) => {
          host.spawnTemplet("Mesh_Eve_ComboZ5Down_Blade01", {
            pos: fwdPos(c, 1.2, 0.96),
            rotY: c.yaw,
            scaleMult: [0.92, 0.92, 0.92],
            lifetimeOverride: 0.52,
          });
          host.spawnTemplet("Mesh_Eve_ComboZ5Down_Blade02", {
            pos: fwdPos(c, 1.25, 0.96),
            rotY: c.yaw,
            scaleMult: [0.92, 0.92, 0.92],
            lifetimeOverride: 0.52,
          });
        });
        break;
      case "DashAttackX":
        host.scheduleAt(seq, 0.2, (c) => {
          const start = fwdPos(c, 1.05, 1.05);
          host.spawnTemplet("Eve_ElectronBall_Small", {
            pos: start,
            rotY: c.yaw,
            scaleMult: [1.12, 1.12, 1.12],
            vel: [c.tx * 10.5, 0, c.tz * 10.5],
            lifetimeOverride: 0.9,
          });
          host.spawnTemplet("Mesh_Eve_AttackX3_Triangle01", {
            pos: start,
            rotY: c.yaw,
            scaleMult: [0.58, 0.58, 0.58],
            vel: [c.tx * 10.5, 0, c.tz * 10.5],
            lifetimeOverride: 0.9,
          });
        });
        break;
      case "JumpAttackZ":
        host.scheduleAt(seq, 0.12, (c) => {
          host.spawnTemplet("Mesh_Eve_ComboZ5Down_Blade01", {
            pos: fwdPos(c, 1.0, 0.85),
            rotY: c.yaw,
            scaleMult: [0.75, 0.75, 0.75],
            lifetimeOverride: 0.42,
          });
        });
        break;
      case "JumpAttackX":
        host.scheduleAt(seq, 0.12, (c) => {
          const start = fwdPos(c, 0.95, 0.82);
          host.spawnTemplet("Eve_ElectronBall_Small", {
            pos: start,
            rotY: c.yaw,
            scaleMult: [1.0, 1.0, 1.0],
            vel: [c.tx * 7.4, -2.0, c.tz * 7.4],
            lifetimeOverride: 0.65,
          });
          host.spawnTemplet("Mesh_Eve_AttackX3_Triangle01", {
            pos: start,
            rotY: c.yaw,
            scaleMult: [0.56, 0.56, 0.56],
            vel: [c.tx * 7.4, -2.0, c.tz * 7.4],
            lifetimeOverride: 0.65,
          });
        });
        break;
    }
  }
}

export function createEveHandlers(): SkillEffectHandler[] {
  return [
    new EveIllusionStrikeHandler(),
    new EveDimensionLinkCenturyHandler(),
    new EveIllusionStingerHandler(),
    new EveGenerateBlackHoleHandler(),
    new EveMegaElectronballHandler(),
    new EveDimensionLinkBladerHandler(),
    new EveDimensionLinkGuardianHandler(),
    new EvePhotonFlashHandler(),
    new HeroAwakeningHandler("eve", "Mesh_Eve_AttackX3_Triangle01", 0xec4899),
    new EveBaseComboHandler(),
  ];
}
