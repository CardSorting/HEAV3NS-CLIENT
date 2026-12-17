/**
 * Declarative Skill Package Factory (`skillPackageFactory.ts`).
 *
 * Replaces 1,763 LOC of repetitive per-hero `secondJob/*SecondJob.ts` boilerplate
 * with compact, strongly-typed KOG XMeshPlayer cue choreography descriptors.
 */
import type { SkillEffectHandler, SkillFrameContext, SkillFxRuntimeHost } from "../types.ts";
import { forwardPos, makeHeroHandler } from "../handlers/heroFxCommon.ts";

export interface SkillFxCueSpec {
  /** Exact KOG templet name from `hero_fx_manifest.json` / `fx_manifest.json` (or `[normal, awakened]`). */
  t: string | readonly [string, string];
  /** Optional `scheduleAt` delay in seconds (fires immediately on action start if omitted). */
  at?: number;
  /** Forward spawn distance in meters (default `1.4`). */
  fwd?: number;
  /** Vertical spawn height in meters (default `0.95`). */
  y?: number;
  /** Scale multiplier: scalar or `[sx, sy, sz]` (default `1.2`). */
  sc?: number | readonly [number, number, number];
  /** Velocity: forward speed (m/s) along hero facing, or `[fwdSpeed, vy]`. */
  spd?: number | readonly [number, number];
  /** Optional Y-axis spin (rad/s). */
  spinY?: number;
  /** Optional Z-axis tilt (rad). */
  rotZ?: number;
  /** Attach FX to follow player position. */
  trace?: boolean;
  /** Explicit lifetime floor/override in seconds. */
  life?: number;
}

export interface BlazingOrbCueSpec {
  at?: number;
  spd?: number;
  sc?: number;
  vy?: number;
  y?: number;
}

export interface CuratedSkillPackageSpec {
  /** KOG skill ID (maps strictly to `SK_<id>` in `field_<hero>.glb`). */
  id: number;
  /** One or more KOG templet cues (immediate or `scheduleAt` timed). */
  cues?: readonly SkillFxCueSpec[];
  /** Optional Blazing Heart dual-layer fireball projectile salvos. */
  orbs?: readonly BlazingOrbCueSpec[];
}

function fireCue(h: SkillFxRuntimeHost, c: SkillFrameContext, cue: SkillFxCueSpec): void {
  const name = typeof cue.t === "string" ? cue.t : c.awakened ? cue.t[1] : cue.t[0];
  const sc = cue.sc ?? 1.2;
  const scaleMult: [number, number, number] =
    typeof sc === "number" ? [sc, sc, sc] : [sc[0], sc[1], sc[2]];

  let vel: [number, number, number] | undefined;
  if (typeof cue.spd === "number") {
    vel = [c.tx * cue.spd, 0, c.tz * cue.spd];
  } else if (Array.isArray(cue.spd)) {
    vel = [c.tx * cue.spd[0], cue.spd[1], c.tz * cue.spd[0]];
  }

  h.spawnTemplet(name, {
    pos: forwardPos(c, cue.fwd ?? 1.4, cue.y ?? 0.95),
    rotY: c.yaw,
    rotZ: cue.rotZ,
    scaleMult,
    vel,
    spinY: cue.spinY,
    tracePlayer: cue.trace,
    lifetimeOverride: cue.life,
    awakened: c.awakened,
  });
}

function fireBlazingOrb(h: SkillFxRuntimeHost, c: SkillFrameContext, orb: BlazingOrbCueSpec): void {
  const speed = orb.spd ?? 13.5;
  const scale = orb.sc ?? 1.25;
  const vy = orb.vy ?? 0;
  const height = orb.y ?? 1.05;
  const vel: [number, number, number] = [c.tx * speed, vy, c.tz * speed];

  h.spawnTemplet("FireBallBig", {
    pos: forwardPos(c, 1.15, height),
    rotY: c.yaw,
    scaleMult: [scale, scale, scale],
    vel,
    spinY: 7.2,
    lifetimeOverride: 0.95,
    awakened: c.awakened,
  });
  h.spawnTemplet("Mesh_Elesis_SBH_Fire_Ball_Damage_M01", {
    pos: forwardPos(c, 1.15, height),
    rotY: c.yaw,
    scaleMult: [scale * 1.45, scale * 1.45, scale * 1.45],
    vel,
    spinY: 9.0,
    lifetimeOverride: 0.92,
    awakened: c.awakened,
  });
}

export function buildCuratedPackageHandlers(
  heroId: string,
  specs: readonly CuratedSkillPackageSpec[]
): SkillEffectHandler[] {
  return specs.map((spec) =>
    makeHeroHandler(`${heroId}_sk_${spec.id}`, [`SK_${spec.id}`], (h, c) => {
      for (const cue of spec.cues ?? []) {
        if (cue.at !== undefined && cue.at > 0) {
          h.scheduleAt(c.pose.action_seq, cue.at, (cc) => fireCue(h, cc, cue));
        } else {
          fireCue(h, c, cue);
        }
      }
      for (const orb of spec.orbs ?? []) {
        if (orb.at !== undefined && orb.at > 0) {
          h.scheduleAt(c.pose.action_seq, orb.at, (cc) => fireBlazingOrb(h, cc, orb));
        } else {
          fireBlazingOrb(h, c, orb);
        }
      }
    })
  );
}
