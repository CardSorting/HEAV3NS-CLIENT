import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

import {
  buildMobActiveAttackVolumes,
  buildMobHurtSpheres,
  isAttackBoxEnabled,
  resolveMobDamage,
  testHitboxVsMobHurtSpheres,
  testMobAttackVsPlayerHurtbox,
  testObb25DVsCapsule,
  testObb25DVsSphere,
} from "../src/dungeons/dungeonHitbox.ts";
import { DungeonQueueState } from "../src/dungeons/dungeonQueueState.ts";
import {
  computeDungeonRankSummary,
  DungeonRuntimeController,
  evaluateDungeonClearCond,
  selectNextStageWeighted,
} from "../src/dungeons/dungeonRuntime.ts";
import {
  INITIAL_RELEASE_POLICY,
  resolveDungeonCombatEnabled,
  resolveEffectiveCombatEnabled,
} from "../src/releaseConfig.ts";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ASSETS_ROOT = path.resolve(__dirname, "../../staging/assets");
const MANIFEST_PATH = path.join(ASSETS_ROOT, "dungeons_manifest.json");
const HAS_STAGED_DUNGEONS = fs.existsSync(MANIFEST_PATH);

function loadJson(relPath) {
  return JSON.parse(fs.readFileSync(path.join(ASSETS_ROOT, relPath), "utf8"));
}

test("Release policy enables combat inside Dungeons for parity heroes while preserving Town ADR-0009 & showcase locks", () => {
  assert.equal(INITIAL_RELEASE_POLICY.combatActionsEnabled, false);
  assert.equal(resolveEffectiveCombatEnabled(true), false);
  assert.equal(resolveDungeonCombatEnabled(true), true);
  assert.equal(resolveDungeonCombatEnabled(false), false);
});

test("Binary KSM hitbox math: OBB vs Sphere, OBB vs Weapon Capsule, DISABLE_ATTACK_BOX, and PvE damage", () => {
  const invSqrt2 = Math.SQRT1_2;
  const obb = {
    center: [100, 90, 100],
    axisXZ: [invSqrt2, invSqrt2],
    halfLength: 120,
    halfHeight: 95,
    halfDepth: 130,
  };
  const nearSphere = { tag: "Upbody", center: [185, 110, 185], radius: 47.5 };
  const farSphere = { tag: "Upbody", center: [520, 110, 520], radius: 47.5 };

  assert.equal(testObb25DVsSphere(obb, nearSphere).hit, true);
  assert.equal(testObb25DVsSphere(obb, farSphere).hit, false);

  const playerHurt = {
    center: [0, 86, 0],
    axisXZ: [1, 0],
    halfLength: 44,
    halfHeight: 86,
    halfDepth: 90,
  };
  const swordSweep = {
    tag: "Benders",
    start: [145, 138, 0],
    end: [24, 72, 0],
    radius: 28,
  };
  const swordMiss = {
    tag: "Benders",
    start: [300, 320, 0],
    end: [200, 295, 0],
    radius: 24,
  };
  assert.equal(testObb25DVsCapsule(playerHurt, swordSweep).hit, true);
  assert.equal(testObb25DVsCapsule(playerHurt, swordMiss).hit, false);

  // KOG DISABLE_ATTACK_BOX exact tag filtering
  assert.equal(isAttackBoxEnabled("Benders", ["Benders", "Rfoot"]), false);
  assert.equal(isAttackBoxEnabled("Rfoot", ["Benders", "Rfoot"]), false);
  assert.equal(isAttackBoxEnabled("Lfoot", ["Benders", "Rfoot"]), true);

  // PvE Damage + Super Armor + Invulnerable + KD=100 knockdown
  const normalHit = resolveMobDamage({
    attackerAtk: 1400,
    skillMult: 1.5,
    awakened: false,
    comboCount: 4,
    defenderDef: 120,
    defenderDefenceRate: 0,
    defenderSuperArmor: false,
    defenderInvulnerable: false,
    defenderFallDown: true,
    currentKdGauge: 90,
    attackKdValue: 15,
    requestedReaction: "flinch",
  });
  assert.equal(normalHit.applied, true);
  assert.equal(normalHit.triggeredKnockdown, true);
  assert.equal(normalHit.newKdGauge, 0);

  const awakeHit = resolveMobDamage({
    attackerAtk: 1400,
    skillMult: 1.5,
    awakened: true,
    comboCount: 4,
    defenderDef: 120,
    defenderDefenceRate: 0,
    defenderSuperArmor: true,
    defenderInvulnerable: false,
    defenderFallDown: true,
    currentKdGauge: 90,
    attackKdValue: 15,
    requestedReaction: "launch",
  });
  assert.ok(awakeHit.damage > normalHit.damage, "Awakening must boost PvE damage");
  assert.equal(awakeHit.appliedHitstun, false, "Super Armor must ignore hitstun");
  assert.equal(awakeHit.triggeredKnockdown, false, "Super Armor must ignore knockdown");

  const invulnHit = resolveMobDamage({
    attackerAtk: 1400,
    skillMult: 2.0,
    awakened: true,
    comboCount: 1,
    defenderDef: 100,
    defenderDefenceRate: 0,
    defenderSuperArmor: false,
    defenderInvulnerable: true,
    defenderFallDown: true,
    currentKdGauge: 0,
    attackKdValue: 10,
    requestedReaction: "heavy",
  });
  assert.equal(invulnHit.applied, false);
  assert.equal(invulnHit.damage, 0);
});

test("DungeonQueueState manages singular-difficulty catalog, party queue pop, ready timeout & best-rank persistence", () => {
  const manifest = HAS_STAGED_DUNGEONS
    ? loadJson("dungeons_manifest.json")
    : {
        schema_version: 1,
        difficulty_mode: "singular",
        dungeon_count: 2,
        world_count: 4,
        mob_template_count: 10,
        unique_mob_rigs: 10,
        mobs_with_ksm_hitboxes: 8,
        mobs_with_weapon_attack_lines: 2,
        mobs_manifest_path: "dungeons/mobs/dungeon_mobs_manifest.json",
        mobs_manifest_sha256: "test",
        regions: ["Ruben", "Elder"],
        dungeons: [
          {
            dungeon_id: 30000,
            slug: "ruben_tree_of_el",
            name: "Tree of El",
            region: "Ruben",
            region_order: 1,
            order_in_region: 1,
            category: "standard",
            difficulty: "singular",
            min_level: 2,
            max_level: 3,
            npc_level: 2,
            boss_npc_id: 134,
            boss_name: "Banthus",
            summary: "Defend the El Tree.",
            stage_count: 3,
            sub_stage_count: 3,
            mob_spawn_count: 24,
            world_count: 3,
            def_path: "dungeons/defs/ruben_tree_of_el.json",
            def_sha256: "test",
            sky_color: "#8ed8e6",
            fog_color: "#bfeef2",
          },
          {
            dungeon_id: 30052,
            slug: "elder_banthus_cave",
            name: "Banthus' Cave",
            region: "Elder",
            region_order: 2,
            order_in_region: 2,
            category: "standard",
            difficulty: "singular",
            min_level: 11,
            max_level: 13,
            npc_level: 13,
            boss_npc_id: 42,
            boss_name: "Awakened Banthus",
            summary: "Corner Awakened Banthus.",
            stage_count: 5,
            sub_stage_count: 9,
            mob_spawn_count: 55,
            world_count: 5,
            def_path: "dungeons/defs/elder_banthus_cave.json",
            def_sha256: "test",
            sky_color: "#48425e",
            fog_color: "#6e6787",
          },
        ],
      };

  const q = new DungeonQueueState(manifest, false);
  q.setPlayerIdentity("ElswordTest", "Lord Knight", 65);

  if (HAS_STAGED_DUNGEONS) {
    assert.equal(manifest.difficulty_mode, "singular");
    assert.equal(manifest.dungeon_count, 49);
    assert.equal(q.getFilteredDungeons().length, 49);
    q.setRegion("Sander");
    assert.equal(q.getFilteredDungeons().length, 4);
    q.setRegion("All");
  }

  // Party Queue -> Searching -> Ready Check -> Timeout -> Re-Queue -> Accept
  assert.equal(q.startPartyQueue({ slug: "ruben_tree_of_el", serverBacked: false }), true);
  assert.equal(q.getSnapshot().phase, "searching");

  const popEv = q.tick(3.0, 42);
  assert.equal(popEv, "ready_check");
  assert.equal(q.getSnapshot().phase, "ready_check");
  assert.ok(q.getSnapshot().party.length >= 2, "Party queue must form multi-member party");

  // Ready check timeout cancels cleanly
  const toEv = q.tick(16.0, 42);
  assert.equal(toEv, "ready_timeout");
  assert.equal(q.getSnapshot().phase, "idle");

  // Solo start + Clear Record persistence (best rank never downgrades)
  const entered = q.startSolo("ruben_tree_of_el");
  assert.ok(entered);
  q.markDungeonLoaded();
  assert.equal(q.getSnapshot().phase, "in_dungeon");
  q.markDungeonCleared("S", 95.4);
  assert.equal(q.getSnapshot().clearRecords["ruben_tree_of_el"].bestRank, "S");
  assert.equal(q.getSnapshot().clearRecords["ruben_tree_of_el"].clears, 1);

  q.leaveDungeon();
  q.startSolo("ruben_tree_of_el");
  q.markDungeonLoaded();
  q.markDungeonCleared("B", 140.0);
  assert.equal(q.getSnapshot().clearRecords["ruben_tree_of_el"].bestRank, "S");
  assert.equal(q.getSnapshot().clearRecords["ruben_tree_of_el"].fastestSecs, 95.4);
  assert.equal(q.getSnapshot().clearRecords["ruben_tree_of_el"].clears, 2);
});

test("Real extracted Banthus Expert KSM hitboxes, DISABLE_ATTACK_BOX, and live Tree of El dungeon clear flow", { skip: !HAS_STAGED_DUNGEONS }, () => {
  const manifest = loadJson("dungeons_manifest.json");
  const mobsManifest = loadJson(manifest.mobs_manifest_path);

  // 1. Verify authentic extracted NUI_BENDERS_UPGRADE_NORMAL binary KSM hitboxes + DISABLE_ATTACK_BOX
  const benders = Object.values(mobsManifest.mobs).find((m) => m.enum_name === "NUI_BENDERS_UPGRADE_NORMAL");
  assert.ok(benders, "NUI_BENDERS_UPGRADE_NORMAL must exist in extracted mobs manifest");

  const hurtSpheres = buildMobHurtSpheres(benders, [500, 0, 0], [1, 0, 0], false);
  assert.ok(hurtSpheres.length >= 3, "Banthus must have >= 3 KSM COLLISION_SPHERE hurtboxes");

  const combo1 = benders.attack_states.find((a) => a.state_name === "BENDERS_COMBO1");
  const combo2 = benders.attack_states.find((a) => a.state_name === "BENDERS_COMBO2");
  assert.ok(combo1 && combo2);

  const c1Vols = buildMobActiveAttackVolumes(benders, combo1, [500, 0, 0], [1, 0, 0], false);
  assert.equal(c1Vols.capsules.length, 0, "BENDERS_COMBO1 disables weapon blade 'Benders'");
  assert.equal(c1Vols.spheres.length, 1, "BENDERS_COMBO1 enables ONLY 'Lfoot'");
  assert.equal(c1Vols.spheres[0].tag.toLowerCase(), "lfoot");

  const c2Vols = buildMobActiveAttackVolumes(benders, combo2, [500, 0, 0], [1, 0, 0], false);
  assert.equal(c2Vols.spheres.length, 0, "BENDERS_COMBO2 disables Lfoot and Rfoot");
  assert.equal(c2Vols.capsules.length, 1, "BENDERS_COMBO2 enables ONLY weapon blade 'Benders'");
  assert.equal(c2Vols.capsules[0].tag, "Benders");

  // Live Three.js bone override check
  const overrideBones = {
    collisionSpheres: [{ tag: "LiveHead", center: [520, 145, 0], radius: 40 }],
  };
  const liveHurt = buildMobHurtSpheres(benders, [500, 0, 0], [1, 0, 0], false, overrideBones);
  assert.equal(liveHurt.length, 1);
  assert.equal(liveHurt[0].tag, "LiveHead");

  // 2. Live end-to-end combat & clear condition test on REAL extracted Tree of El (30000)
  const treeEntry = manifest.dungeons.find((d) => d.slug === "ruben_tree_of_el");
  assert.ok(treeEntry);
  const treeDef = loadJson(treeEntry.def_path);
  const stage0Lm = loadJson(treeDef.stages[0].world.linemap_path);
  const bossStageIdx = treeDef.stages[treeDef.stages.length - 1].stage_idx;
  const bossStageLm = loadJson(treeDef.stages[treeDef.stages.length - 1].world.linemap_path);

  const rt = new DungeonRuntimeController({
    dungeon: treeDef,
    mobTemplates: mobsManifest.mobs,
    playerMaxHp: 12000,
    playerAtk: 9500,
    seed: 777,
  });

  // Enter Stage 0 -> verify authentic mobs & gate spawned
  const st0 = rt.enterStage(0, 0, stage0Lm);
  assert.ok(st0.mobs.length >= 4, "Tree of El Stage 0 must spawn authentic mobs and gate");

  // Stand next to the first alive mob and strike it with an active Special Active hitbox!
  const targetMob = st0.mobs[0];
  const strikePose = {
    pos: [targetMob.pos[0] - 80, targetMob.pos[1], targetMob.pos[2]],
    vel: [0, 0, 0],
    line_index: 0,
    tangent: [1, 0, 0],
    is_right: true,
    on_ground: true,
    anim_clip: "SP2a_FlameGeyser",
    anim_time: 0.25,
    anim_loop: false,
    anim_speed: 1,
    action_seq: 10,
    attack_active: true,
    hit_triggered: true,
    is_special_active: true,
    awakened_secs: 15,
    active_action_name: "Flame Geyser",
    mp: 120,
    max_mp: 300,
    in_hitstun: false,
    hit_reaction_phase: "none",
    kd_gauge: 0,
    juggle_count: 0,
    invulnerable_secs: 0,
    ground_slammed: false,
  };
  const tick1 = rt.tick(0.016, strikePose, { heroId: "elsword" });
  const mobHit = tick1.impacts.find((i) => i.target === "mob" && i.mobUid === targetMob.uid);
  assert.ok(mobHit && mobHit.damage > 0, "Player hitbox must strike real KSM mob hurtbox");

  // Enter final Boss stage -> defeat Boss -> verify CT_GAME clear scorecard & reward chest selection!
  const bossEnter = rt.enterStage(bossStageIdx, 0, bossStageLm);
  const bossMob = bossEnter.mobs.find((m) => m.isBoss) ?? bossEnter.mobs[0];
  assert.ok(bossMob, "Final stage must contain boss mob");

  let clearEvent = null;
  for (let step = 0; step < 80; step++) {
    const poseStep = {
      ...strikePose,
      pos: [bossMob.pos[0] - 60, bossMob.pos[1], bossMob.pos[2]],
      action_seq: 100 + step,
      anim_time: (step % 5) * 0.16,
    };
    const res = rt.tick(0.18, poseStep, { heroId: "elsword" });
    if (res.pendingTransition?.kind === "dungeon_clear") {
      clearEvent = res.pendingTransition.scorecard;
      break;
    }
  }
  assert.ok(clearEvent, "Defeating boss must trigger CT_GAME dungeon clear scorecard");
  assert.equal(clearEvent.chests.length, 4);
  const claimed = rt.selectRewardChest(2);
  assert.ok(claimed && claimed.opened);
  assert.equal(rt.selectRewardChest(1), null, "Second chest click must be rejected");
});

test("Rank settlement & weighted stage branch helper match Rust core semantics", () => {
  const rank = computeDungeonRankSummary({
    clearTimeSecs: 100,
    maxCombo: 50,
    skillKills: 16,
    totalKills: 20,
    damageTaken: 100,
    playerMaxHp: 12000,
    stagesCleared: 4,
  });
  assert.equal(rank.overallGrade, "SS");
  assert.equal(rank.bonusExpPct, 35);

  const opts = [
    { clear_type: 1, clear_type_name: "CT_STAGE", next_stage_idx: 2, next_sub_stage_idx: 0, rate: 50 },
    { clear_type: 1, clear_type_name: "CT_STAGE", next_stage_idx: 3, next_sub_stage_idx: 0, rate: 50 },
  ];
  assert.equal(selectNextStageWeighted(opts, 1, 10)?.next_stage_idx, 2);
  assert.equal(selectNextStageWeighted(opts, 1, 75)?.next_stage_idx, 3);
});
