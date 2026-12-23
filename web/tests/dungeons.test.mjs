import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

import {
  DungeonCombatAudioPlayer,
  normalizeMobCueRelPath,
  resolveDamageSoundPath,
  resolveHeroHitType,
} from "../src/audio/dungeonAudio.ts";
import { WorldBgmPlayer } from "../src/audio/worldBgm.ts";
import { WasmCoreBridge } from "../src/wasm/coreBridge.ts";
import {
  buildMobActiveAttackVolumes,
  buildMobHurtSpheres,
  isAttackBoxEnabled,
  resolveMobDamage,
  testObb25DVsCapsule,
  testObb25DVsSphere,
} from "../src/dungeons/dungeonHitbox.ts";
import { DungeonLazyAssetLoader } from "../src/dungeons/dungeonLazyLoader.ts";
import { DungeonQueueState } from "../src/dungeons/dungeonQueueState.ts";
import {
  computeDungeonRankSummary,
  DungeonRuntimeController,
  evaluateDungeonClearCond,
  selectNextStageWeighted,
} from "../src/dungeons/dungeonRuntime.ts";
import {
  buildContinentalRegionRoutes,
  buildDungeonRegionNodeLayout,
  DUNGEON_MAP_HEIGHT,
  DUNGEON_MAP_MIN_NODE_SPACING_PX,
  DUNGEON_MAP_MIN_REGION_SPACING_PX,
  DUNGEON_MAP_WIDTH,
  getAllDungeonRegionPlacements,
} from "../src/dungeons/dungeonWorldMapLayout.ts";
import { BaseDungeonHandler } from "../src/dungeons/factories/baseDungeonHandler.ts";
import { createDefaultDungeonFactory } from "../src/dungeons/factories/dungeonFactory.ts";
import {
  INITIAL_RELEASE_POLICY,
  resolveDungeonCombatEnabled,
  resolveEffectiveCombatEnabled,
} from "../src/releaseConfig.ts";
import { DynamicSkillRotator } from "../src/skills/dynamicSkillRotator.ts";
import { DungeonMobVisualManager } from "../src/scene/dungeonMobRenderer.ts";
import { SkillFxManager } from "../src/scene/skillFxManager.ts";
import { DungeonController } from "../src/ui/dungeonUi.ts";
import * as THREE from "three";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ASSETS_ROOT = path.resolve(__dirname, "../../staging/assets");
const HUD_CSS_PATH = path.resolve(__dirname, "../src/ui/elswordHud.css");
const INDEX_HTML_PATH = path.resolve(__dirname, "../index.html");
const RENDERER_TS_PATH = path.resolve(__dirname, "../src/scene/renderer.ts");
const MANIFEST_PATH = path.join(ASSETS_ROOT, "dungeons_manifest.json");
const HAS_STAGED_DUNGEONS = fs.existsSync(MANIFEST_PATH);

function loadJson(relPath) {
  return JSON.parse(fs.readFileSync(path.join(ASSETS_ROOT, relPath), "utf8"));
}

function makeIdlePose(pos) {
  return {
    pos: [...pos],
    vel: [0, 0, 0],
    line_index: 0,
    tangent: [1, 0, 0],
    is_right: true,
    on_ground: true,
    anim_clip: "Wait",
    anim_time: 0,
    anim_loop: true,
    anim_speed: 1,
    action_seq: 1,
    attack_active: false,
    hit_triggered: false,
    is_special_active: false,
    awakened_secs: 0,
    active_action_name: "",
    mp: 150,
    max_mp: 300,
    in_hitstun: false,
    hit_reaction_phase: "none",
    kd_gauge: 0,
    juggle_count: 0,
    invulnerable_secs: 0,
    ground_slammed: false,
    cooldowns: [0, 0, 0, 0, 0, 0, 0, 0],
  };
}

test("Release policy enables combat inside Dungeons for parity heroes while preserving Town ADR-0009 & showcase locks", () => {
  assert.equal(INITIAL_RELEASE_POLICY.combatActionsEnabled, false);
  assert.equal(resolveEffectiveCombatEnabled(true), false);
  assert.equal(resolveDungeonCombatEnabled(true), true);
  assert.equal(resolveDungeonCombatEnabled(false), false);
});

test("STRICT VISIBILITY GUARD: #win-dungeons NEVER appears without user interaction, stays hidden in Lobby/Splash/Title, and coalesces World GLB prefetch", () => {
  const css = fs.readFileSync(HUD_CSS_PATH, "utf8");
  const html = fs.readFileSync(INDEX_HTML_PATH, "utf8");
  const rendererSrc = fs.readFileSync(RENDERER_TS_PATH, "utf8");

  // 0. Strict CSS brace-balance guard across the entire elswordHud.css (prevents PostCSS Unclosed block errors!)
  let depth = 0;
  let inString = null;
  for (let i = 0; i < css.length; i++) {
    const c = css[i];
    if (!inString && c === "/" && css[i + 1] === "*") {
      const end = css.indexOf("*/", i + 2);
      if (end === -1) break;
      i = end + 1;
      continue;
    }
    if (inString) {
      if (c === "\\" && i + 1 < css.length) {
        i += 1;
        continue;
      }
      if (c === inString) inString = null;
      continue;
    }
    if (c === '"' || c === "'") {
      inString = c;
      continue;
    }
    if (c === "{") depth += 1;
    else if (c === "}") {
      depth -= 1;
      assert.ok(depth >= 0, "elswordHud.css has an unexpected extra closing '}' brace");
    }
  }
  assert.equal(depth, 0, `elswordHud.css has ${depth} unclosed '{' block(s)!`);

  // 1. No base `.dg-window` selector (without .open/.is-closing) may set display: flex/block/grid!
  const ruleRe = /([^{}]+)\{([^{}]*)\}/g;
  let m;
  let foundBaseDgWindow = false;
  while ((m = ruleRe.exec(css)) !== null) {
    const sel = m[1].trim();
    const body = m[2];
    const selectors = sel.split(",").map((s) => s.trim());
    for (const s of selectors) {
      if (/\.dg-window\b/.test(s) && !/\.dg-window\.(open|is-closing)\b/.test(s)) {
        foundBaseDgWindow = true;
        assert.doesNotMatch(
          body,
          /\bdisplay\s*:\s*(flex|block|grid|inline-flex)\b/i,
          `Base selector '${s}' must NEVER override .el-window { display: none; }!`
        );
      }
    }
  }
  assert.ok(foundBaseDgWindow, "Base .el-window.dg-window CSS rule must exist");

  // 2. Visibility strictly gated to .open / .is-closing & hard-suppressed in Lobby/Splash/Title
  assert.match(css, /\.el-window\.dg-window\.open[\s\S]{0,60}\{[^}]*display:\s*flex/);
  assert.match(css, /body\.lobby-mode\s+#win-dungeons[\s\S]*?display:\s*none\s*!important/);
  assert.match(css, /body\.splash-active\s+#win-dungeons[\s\S]*?display:\s*none\s*!important/);
  assert.match(css, /body\.title-menu-active\s+#win-dungeons[\s\S]*?display:\s*none\s*!important/);

  // 3. index.html #win-dungeons starts closed (no .open class) and has zero duplicate outer header chrome
  const winMatch = /<div\s+id="win-dungeons"([^>]*)>([\s\S]*?)<\/div>/.exec(html);
  assert.ok(winMatch, "#win-dungeons must exist in web/index.html");
  assert.doesNotMatch(winMatch[1], /\bopen\b/, "#win-dungeons must NOT start with .open class");
  assert.equal(winMatch[2].includes("el-win-head"), false, "#win-dungeons uses full-bleed map chrome without duplicate .el-win-head");

  // 4. Renderer switchWorldStage must coalesce in-flight prefetchWorldGlb downloads (zero duplicate GLB fetches!)
  assert.match(
    rendererSrc,
    /worldGlbPrefetchInFlight\.get\(worldKey\)[\s\S]{0,160}await\s+inflight/,
    "switchWorldStage must coalesce in-flight World GLB prefetch promises"
  );
});

test("Combat HUD CSS enables HP/MP plate, Z/X + Dynamic Auto-Rotating Skills and hides town dock in body.dungeon-active", () => {
  const css = fs.readFileSync(HUD_CSS_PATH, "utf8");
  assert.match(css, /body\.dungeon-active\s+#el-status/);
  assert.match(css, /body\.dungeon-active\s+\.mob-right-cluster/);
  assert.match(css, /body\.dungeon-active\s+#mob-action-dock/);
  assert.match(css, /body\.dungeon-active\s+#mob-top-actions/);
  assert.match(css, /body\.dungeon-active\s+#el-combo/);
  assert.match(css, /body\.mobile-ui\.dungeon-active\s+#el-chat\.imvu-chat/);

  // Verify DynamicSkillRotator hydrates & rotates 3 skill lanes cleanly for dungeon combat
  const rotator = new DynamicSkillRotator();
  const deck = [1, 2, 3, 4, 5, 6, 7, 8].map((slot) => ({
    slotIndex: slot - 1,
    playableSlot: slot,
    keyLabel: ["A", "S", "D", "C", "Q", "W", "E", "R"][slot - 1],
    skillId: 1000 + slot,
    name: `DungeonSkill_${slot}`,
    iconUrl: `/icon_${slot}.png`,
    mpCost: slot <= 2 ? 35 : slot <= 5 ? 100 : 200,
    cooldown: slot <= 2 ? 5 : slot <= 5 ? 10 : 20,
    recovered: true,
    recoveredClip: `SP${slot}_Clip`,
  }));
  rotator.setDeck(deck);
  rotator.syncPose(makeIdlePose([0, 0, 0]), 0.016);
  const snaps = rotator.getSnapshots();
  assert.equal(snaps.length, 3, "Must populate all 3 dynamic skill orbs (A·FLOW, S·BURST, D·ULT)");
  assert.deepEqual(
    snaps.map((s) => s.roleLabel),
    ["FLOW", "BURST", "ULT"]
  );
  assert.ok(snaps.every((s) => s.active && s.active.name.startsWith("DungeonSkill_")));
  const beforeName = snaps[0].active.name;
  const trig = rotator.resolveLaneTrigger(0);
  assert.ok(trig && trig.playableSlot >= 1, "Lane 0 must dispatch an active dungeon skill");
  // Simulate WASM confirming cooldown start -> Lane 0 MUST auto-rotate to next skill!
  const cdPose = makeIdlePose([0, 0, 0]);
  cdPose.cooldowns[trig.playableSlot - 1] = 5.0;
  rotator.syncPose(cdPose, 0.25);
  const snapsAfter = rotator.getSnapshots();
  assert.notEqual(snapsAfter[0].active.name, beforeName, "Lane 0 must auto-rotate after skill cast");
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

  assert.equal(isAttackBoxEnabled("Benders", ["Benders", "Rfoot"]), false);
  assert.equal(isAttackBoxEnabled("Rfoot", ["Benders", "Rfoot"]), false);
  assert.equal(isAttackBoxEnabled("Lfoot", ["Benders", "Rfoot"]), true);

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

test("Open/Closed DungeonFactory partitions all 49 real dungeons cleanly and supports custom handlers + slug overrides", { skip: !HAS_STAGED_DUNGEONS }, () => {
  const manifest = loadJson("dungeons_manifest.json");
  const factory = createDefaultDungeonFactory();
  assert.equal(factory.getRegisteredHandlerIds().length, 11);

  const expectedByCategory = {
    secret: "secret",
    henir: "henir",
    defence: "defence",
  };
  for (const d of manifest.dungeons) {
    const handler = factory.resolveHandler(d);
    const prof = factory.resolveProfile(d);
    const expectedId = expectedByCategory[d.category] ?? d.region.toLowerCase();
    assert.equal(handler.id, expectedId, `Dungeon ${d.slug} must resolve to handler ${expectedId}`);
    assert.ok(prof.spawnGraceSecs >= 1.0, `Dungeon ${d.slug} must enforce >= 1.0s spawn grace`);
    assert.ok(prof.accentHex.startsWith("#"));
    assert.ok(prof.entranceSubtitle.length > 0);
  }

  // Verify Henir rest stage hook heals player (rest milestones: 9, 19, 29, 38, 47 -> 65% heal)
  const henirEntry = manifest.dungeons.find((d) => d.category === "henir");
  assert.ok(henirEntry);
  const henirDef = loadJson(henirEntry.def_path);
  const plan = factory.buildPlan(henirDef, {});
  assert.equal(plan.hooks.getStageTransitionHealPct?.(9, 0), 0.65);
  assert.equal(plan.hooks.getStageTransitionHealPct?.(4, 0), 0.22);
  assert.match(plan.hooks.onStageCombatStart?.(9, henirDef.stages.length) ?? "", /Sanctuary/i);

  // Verify Open/Closed custom 12th handler + slug override
  class AbyssRaidHandler extends BaseDungeonHandler {
    constructor() {
      super({
        id: "abyss_raid",
        priority: 200,
        regionLabel: "Abyss",
        biomeTag: "abyss",
        mobHpMultiplier: 1.5,
        mobAtkMultiplier: 1.3,
        expMultiplier: 2.0,
        edMultiplier: 2.0,
        spawnGraceSecs: 2.0,
        enhancedBossSuperArmor: true,
        stageTransitionHealPct: 0.2,
        entranceSubtitle: "Abyss Raid · Singular",
        accentHex: "#f43f5e",
      });
    }
    matches(entry) {
      return entry.region === "Abyss";
    }
  }
  factory.registerHandler(new AbyssRaidHandler());
  assert.equal(factory.getRegisteredHandlerIds().length, 12);
  factory.registerSlugOverride("ruben_tree_of_el", new AbyssRaidHandler());
  assert.equal(
    factory.resolveHandler({ slug: "ruben_tree_of_el", region: "Ruben", category: "standard" }).id,
    "abyss_raid"
  );
});

test("DungeonLazyAssetLoader streams Tier 1 catalog (~38 KB only), deduplicates Tier 2 prefetch, and pre-warms Stage N+1", { skip: !HAS_STAGED_DUNGEONS }, async () => {
  const fetchedPaths = [];
  const mockFetch = async (url) => {
    const rel = String(url).replace(/^\/staging\/assets\//, "");
    fetchedPaths.push(rel);
    const data = loadJson(rel);
    return { ok: true, status: 200, json: async () => data };
  };

  const loader = new DungeonLazyAssetLoader("/staging/assets", { fetchImpl: mockFetch });

  // Tier 1: Opening Dungeon World Map fetches ONLY dungeons_manifest.json (NEVER the 1.52 MB mobs_manifest!)
  const cat1 = await loader.ensureCatalog();
  assert.equal(cat1.dungeon_count, 49);
  assert.deepEqual(fetchedPaths, ["dungeons_manifest.json"]);
  assert.equal(loader.getTelemetry().mobsManifestLoaded, false);

  // Cache hit on second open
  await loader.ensureCatalog();
  assert.equal(fetchedPaths.length, 1);
  assert.ok(loader.getTelemetry().cacheHits >= 1);

  // Tier 2: Hover/Select speculative prefetch (concurrent calls deduplicated!)
  const prefetchedWorlds = [];
  const prefetchedMobBatches = [];
  const hooks = {
    prefetchWorldGlb: (k, u) => {
      prefetchedWorlds.push({ k, u });
    },
    prefetchMobGlbs: (paths) => {
      prefetchedMobBatches.push([...paths]);
    },
  };
  const treeEntry = cat1.dungeons.find((d) => d.slug === "ruben_tree_of_el");
  await Promise.all([
    loader.prefetchDungeonEntry(treeEntry, hooks),
    loader.prefetchDungeonEntry(treeEntry, hooks),
  ]);
  assert.equal(loader.getTelemetry().mobsManifestLoaded, true);
  assert.equal(
    fetchedPaths.filter((p) => p === treeEntry.def_path).length,
    1,
    "Concurrent def fetches must deduplicate to 1 network request"
  );
  assert.equal(prefetchedWorlds.length, 1, "Stage 0 world GLB must be prefetched once");
  assert.ok(prefetchedMobBatches.flat().length >= 1, "Stage 0 unique mob GLBs must be prefetched");

  // Tier 3: Stage N+1 lookahead pre-warms Stage 1 world & linemap in background
  const def = await loader.ensureDungeonDef(treeEntry);
  await loader.prefetchNextStage(def, 0, hooks);
  assert.ok(prefetchedWorlds.length >= 2, "Tier 3 lookahead must pre-warm Stage 1 world GLB");
  assert.ok(loader.getTelemetry().cachedLineMapCount >= 2);
});

test("Spatial Dungeon World Map layout has zero overlapping regions or dungeon nodes across all 49 dungeons", { skip: !HAS_STAGED_DUNGEONS }, () => {
  const manifest = loadJson("dungeons_manifest.json");
  const regions = getAllDungeonRegionPlacements();
  assert.equal(regions.length, 9);
  const routes = buildContinentalRegionRoutes();
  assert.equal(routes.length, 8);

  // 1. Verify all 9 regions are bounded and pairwise separated
  for (let i = 0; i < regions.length; i++) {
    const a = regions[i];
    assert.ok(a.x >= 90 && a.x <= DUNGEON_MAP_WIDTH - 90, `Region ${a.region} X out of bounds`);
    assert.ok(a.y >= 95 && a.y <= DUNGEON_MAP_HEIGHT - 95, `Region ${a.region} Y out of bounds`);
    for (let j = i + 1; j < regions.length; j++) {
      const b = regions[j];
      const dist = Math.hypot(a.x - b.x, a.y - b.y);
      assert.ok(
        dist >= DUNGEON_MAP_MIN_REGION_SPACING_PX,
        `Regions ${a.region} and ${b.region} overlap (${dist.toFixed(1)}px < ${DUNGEON_MAP_MIN_REGION_SPACING_PX}px)`
      );
    }
  }

  // 2. Verify every single dungeon in every single region has bounded, non-overlapping pins
  let totalPlaced = 0;
  for (const r of manifest.regions) {
    const entries = manifest.dungeons.filter((d) => d.region === r);
    const { nodes } = buildDungeonRegionNodeLayout(entries);
    assert.equal(nodes.length, entries.length);
    totalPlaced += nodes.length;
    for (let i = 0; i < nodes.length; i++) {
      const a = nodes[i];
      assert.ok(a.x >= 100 && a.x <= DUNGEON_MAP_WIDTH - 100);
      assert.ok(a.y >= 110 && a.y <= DUNGEON_MAP_HEIGHT - 110);
      for (let j = i + 1; j < nodes.length; j++) {
        const b = nodes[j];
        const dist = Math.hypot(a.x - b.x, a.y - b.y);
        assert.ok(
          dist >= DUNGEON_MAP_MIN_NODE_SPACING_PX,
          `Dungeon pins ${a.entry.slug} and ${b.entry.slug} overlap (${dist.toFixed(1)}px)`
        );
      }
    }
  }
  assert.equal(totalPlaced, 49);
});

test("DungeonController gates Queue Drawer strictly to Dungeon World Map node selection and closes map SYNCHRONOUSLY on entrance", { skip: !HAS_STAGED_DUNGEONS }, async () => {
  // Minimal headless DOM stub for testing DungeonController click/render lifecycle
  function makeStubEl() {
    const listeners = new Map();
    return {
      innerHTML: "",
      addEventListener(type, fn) {
        listeners.set(type, fn);
      },
      dispatchClick(attrs) {
        const fakeTarget = {
          dataset: attrs,
          closest(sel) {
            const m = /^\[data-([a-z-]+)\]$/.exec(sel);
            if (!m) return null;
            const camel = m[1].replace(/-([a-z])/g, (_, c) => c.toUpperCase());
            return camel in attrs ? { dataset: attrs } : null;
          },
        };
        listeners.get("click")?.({ target: fakeTarget });
      },
    };
  }

  const mount = makeStubEl();
  const overlays = makeStubEl();
  const fetched = [];
  const loader = new DungeonLazyAssetLoader("/staging/assets", {
    fetchImpl: async (url) => {
      const rel = String(url).replace(/^\/staging\/assets\//, "");
      fetched.push(rel);
      const data = loadJson(rel);
      return { ok: true, status: 200, json: async () => data };
    },
  });

  let closeCount = 0;
  let lastCloseImmediate = false;
  let enterResolved = false;
  let closeCalledBeforeAsyncEnterFinished = false;
  let releaseEnter = null;

  const ctrl = new DungeonController(
    mount,
    overlays,
    {
      async onEnterDungeon() {
        await new Promise((resolve) => {
          releaseEnter = resolve;
        });
        enterResolved = true;
      },
      async onLeaveDungeon() {},
      onSelectRewardChest() {},
      onToggleHitboxDebug: () => false,
      onCloseWindow(immediate) {
        closeCount += 1;
        lastCloseImmediate = Boolean(immediate);
        if (!enterResolved) closeCalledBeforeAsyncEnterFinished = true;
      },
      onLog() {},
      getOnlineSession: () => null,
    },
    { lazyLoader: loader }
  );

  // 1. Before opening map: queue menu strictly hidden AND mount stays completely empty (zero phantom modal!)
  assert.equal(ctrl.isMapOpen(), false);
  assert.equal(ctrl.isQueueMenuVisible(), false);
  assert.equal(mount.innerHTML, "", "Closed DungeonController must not render placeholder DOM");

  // 2. Open map -> Continental World Map shown, Queue Drawer STILL hidden!
  ctrl.onMapOpen();
  await ctrl.ensureLoaded();
  assert.equal(ctrl.isMapOpen(), true);
  assert.equal(ctrl.getMapView(), "continent");
  assert.equal(ctrl.isQueueMenuVisible(), false);
  assert.equal(mount.innerHTML.includes('data-dg-queue-panel="open"'), false);
  assert.deepEqual(fetched, ["dungeons_manifest.json"]);

  // 3. Click Ruben region -> Region Trail Map shown, Queue Drawer STILL hidden until dungeon node clicked!
  mount.dispatchClick({ dgOpenRegion: "Ruben" });
  assert.equal(ctrl.getMapView(), "region");
  assert.equal(ctrl.isQueueMenuVisible(), false);
  assert.equal(mount.innerHTML.includes('data-dg-queue-panel="open"'), false);

  // 4. Click Tree of El dungeon node -> Contextual Queue Drawer opens!
  mount.dispatchClick({ dgSelect: "ruben_tree_of_el" });
  assert.equal(ctrl.isQueueMenuVisible(), true);
  assert.equal(mount.innerHTML.includes('data-dg-queue-panel="open"'), true);

  // 5. Click Enter Solo -> Map & Queue Drawer MUST close SYNCHRONOUSLY with immediate=true before async onEnterDungeon finishes!
  mount.dispatchClick({ dgSolo: "ruben_tree_of_el" });
  assert.equal(closeCount, 1, "onCloseWindow must fire synchronously on entrance click");
  assert.equal(lastCloseImmediate, true, "onCloseWindow must pass immediate=true to skip 380ms closing lag");
  assert.equal(closeCalledBeforeAsyncEnterFinished, true);
  assert.equal(ctrl.isMapOpen(), false);
  assert.equal(ctrl.isQueueMenuVisible(), false);
  assert.equal(mount.innerHTML, "");
  assert.equal(enterResolved, false, "Map closed BEFORE async stage loading completed");

  releaseEnter?.();
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(enterResolved, true);
});

test("Party Queue Ready-Check does NOT destroy overlays.innerHTML at 60 FPS so Accept & Enter always triggers entrance", { skip: !HAS_STAGED_DUNGEONS }, async () => {
  let overlayWriteCount = 0;
  function makeTrackedStub() {
    let html = "";
    const listeners = new Map();
    return {
      get innerHTML() {
        return html;
      },
      set innerHTML(v) {
        html = v;
        overlayWriteCount += 1;
      },
      querySelector: () => null,
      addEventListener(type, fn) {
        listeners.set(type, fn);
      },
      dispatchClick(attrs) {
        const fakeTarget = {
          dataset: attrs,
          closest(sel) {
            const m = /^\[data-([a-z-]+)\]$/.exec(sel);
            if (!m) return null;
            const camel = m[1].replace(/-([a-z])/g, (_, c) => c.toUpperCase());
            return camel in attrs ? { dataset: attrs } : null;
          },
        };
        listeners.get("click")?.({ target: fakeTarget });
      },
    };
  }

  const mount = makeTrackedStub();
  const overlays = makeTrackedStub();
  const loader = new DungeonLazyAssetLoader("/staging/assets", {
    fetchImpl: async (url) => {
      const rel = String(url).replace(/^\/staging\/assets\//, "");
      const data = loadJson(rel);
      return { ok: true, status: 200, json: async () => data };
    },
  });

  let enteredSlug = null;
  const ctrl = new DungeonController(
    mount,
    overlays,
    {
      async onEnterDungeon(entry) {
        enteredSlug = entry.slug;
      },
      async onLeaveDungeon() {},
      onSelectRewardChest() {},
      onToggleHitboxDebug: () => false,
      onCloseWindow() {},
      onLog() {},
      getOnlineSession: () => null,
    },
    { lazyLoader: loader }
  );

  ctrl.onMapOpen();
  await ctrl.ensureLoaded();
  mount.dispatchClick({ dgOpenRegion: "Ruben" });
  mount.dispatchClick({ dgSelect: "ruben_tree_of_el" });
  mount.dispatchClick({ dgQueue: "" });
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(ctrl.state.getSnapshot().phase, "searching");

  // Tick past 2.6s -> Ready Check pops!
  ctrl.tick(2.8);
  assert.equal(ctrl.state.getSnapshot().phase, "ready_check");
  assert.ok(overlays.innerHTML.includes("data-dg-accept"), "Ready Check modal must render Accept button");

  // Simulate 30 frames at 60 FPS inside the same second -> overlays.innerHTML MUST NOT be wiped!
  const writesBefore60fps = overlayWriteCount;
  for (let i = 0; i < 30; i++) {
    ctrl.tick(1 / 60);
  }
  assert.equal(
    overlayWriteCount,
    writesBefore60fps,
    "60 FPS ticks during Ready Check must NEVER wipe overlays.innerHTML and kill click events!"
  );

  // Clicking Accept & Enter immediately launches the dungeon!
  overlays.dispatchClick({ dgAccept: "" });
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(enteredSlug, "ruben_tree_of_el");
});

test("LIVE THREE.JS PROOF: DungeonMobVisualManager spawns all Tree of El Stage 0 mobs via SkeletonUtils.clone + cel shader with ZERO serialization crash", { skip: !HAS_STAGED_DUNGEONS }, async () => {
  const prevSelf = globalThis.self;
  const prevCreateBitmap = globalThis.createImageBitmap;
  const prevFetch = globalThis.fetch;
  const prevDoc = globalThis.document;
  globalThis.self = globalThis;
  globalThis.createImageBitmap = async () => ({ width: 2, height: 2, close() {} });
  globalThis.document = {
    createElement: () => ({
      width: 64,
      height: 64,
      getContext: () => ({
        createRadialGradient: () => ({ addColorStop() {} }),
        fillRect() {},
      }),
    }),
  };

  const fetchedGlbs = [];
  globalThis.fetch = async (url) => {
    const s = String(url);
    if (s.startsWith("blob:")) {
      return { ok: true, status: 200, blob: async () => new Blob([new Uint8Array(8)]) };
    }
    const rel = s.replace(/^\/staging\/assets\//, "");
    fetchedGlbs.push(rel);
    const buf = fs.readFileSync(path.join(ASSETS_ROOT, rel));
    const ab = buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
    return { ok: true, status: 200, arrayBuffer: async () => ab };
  };

  try {
    const manifest = loadJson("dungeons_manifest.json");
    const mobsManifest = loadJson(manifest.mobs_manifest_path);
    const treeDef = loadJson("dungeons/defs/ruben_tree_of_el.json");
    const stage0Lm = loadJson(treeDef.stages[0].world.linemap_path);
    const factory = createDefaultDungeonFactory();

    const { runtime: rt } = factory.createRuntime(treeDef, mobsManifest.mobs);
    const entered = rt.enterStage(0, 0, stage0Lm);
    assert.equal(entered.mobs.length, 7, "Tree of El Stage 0 has 7 combat/gate entities");

    const scene = new THREE.Scene();
    const shaderGlobals = {
      uSunDir: { value: new THREE.Vector3(0.4, 0.8, 0.4).normalize() },
      uRimColor: { value: new THREE.Color(0xffffff) },
      uRimBoost: { value: 0 },
      uPlayerFootY: { value: 0 },
      uTime: { value: 0 },
      uOutlineColor: { value: new THREE.Color(0x141824) },
    };

    const mgr = new DungeonMobVisualManager(scene, shaderGlobals, 4, 0.01, "/staging/assets");
    await mgr.syncSubStageMobs(entered.mobs, mobsManifest.mobs);

    // Every single mob rig must be mounted in the Three.js scene!
    const mobGroup = scene.getObjectByName("DungeonMobGroup");
    const mountedWrappers = mobGroup.children.filter((c) => c.name.startsWith("DungeonMob_"));
    assert.equal(
      mountedWrappers.length,
      entered.mobs.length,
      `All ${entered.mobs.length} Stage 0 mobs must mount cleanly in 3D scene (zero SkeletonUtils.clone crashes!)`
    );

    // Deduplicated prototype parsing: 7 mobs from ONLY 3 unique GLB files!
    assert.equal(
      fetchedGlbs.length,
      3,
      `7 mobs must fetch ONLY 3 unique GLB prototypes (got ${fetchedGlbs.length})`
    );

    // 1. ZERO dynamic THREE.PointLights on mobs (prevents WebGL2 NUM_POINT_LIGHTS PBR shader recompiles!)
    const perf = mgr.getPerformanceStats();
    assert.equal(perf.pointLightCount, 0, "DungeonMobGroup must contain ZERO THREE.PointLights");
    assert.equal(perf.mountedMobCount, entered.mobs.length);

    // 2. Shared contact shadow geometry/material across all mobs (1 shared texture, NOT N!)
    const shadowMeshes = mobGroup.children.filter((c) => !c.name.startsWith("DungeonMob_"));
    assert.equal(shadowMeshes.length, entered.mobs.length);
    for (const sm of shadowMeshes) {
      assert.equal(sm.geometry, shadowMeshes[0].geometry, "All mobs must share 1 static contact shadow geometry");
      assert.equal(sm.material, shadowMeshes[0].material, "All mobs must share 1 static contact shadow material");
    }

    // 3. Regular trash mobs skip expensive real-time shadow-map passes & doubled outline SkinnedMeshes (50% lower GPU skinning cost!)
    let shadedMeshCount = 0;
    let outlineMeshCount = 0;
    for (const w of mountedWrappers) {
      w.traverse((o) => {
        if (o.userData?.elswordShaded) {
          shadedMeshCount += 1;
          assert.equal(o.castShadow, false, "Non-boss trash mobs must skip shadow-map casting");
        }
        if (o.userData?.isElswordOutline) outlineMeshCount += 1;
      });
    }
    assert.ok(shadedMeshCount >= 7, "Every mounted mob must be cel-shaded");
    assert.equal(
      outlineMeshCount,
      0,
      "Non-boss trash mobs must omit doubled outline SkinnedMeshes to halve GPU skinning draw calls"
    );

    // 3b. Bosses/Mini-Bosses MUST retain full skeleton-bound black-edge outlines & shadows!
    const bossStageLm = loadJson(treeDef.stages[2].world.linemap_path);
    const bossEntered = rt.enterStage(2, 0, bossStageLm, { autoReady: true });
    const bossPoseOnly = bossEntered.mobs.filter((m) => m.isBoss);
    assert.ok(bossPoseOnly.length >= 1, "Tree of El Stage 2 must include Boss Banthus");
    await mgr.syncSubStageMobs([...entered.mobs, ...bossPoseOnly], mobsManifest.mobs);
    let bossOutlineCount = 0;
    const bossWrapper = mobGroup.children.find((c) => c.name.startsWith(`DungeonMob_${bossPoseOnly[0].uid}_`));
    assert.ok(bossWrapper, "Boss wrapper must mount cleanly alongside trash mobs");
    bossWrapper.traverse((o) => {
      if (o.userData?.isElswordOutline) bossOutlineCount += 1;
    });
    assert.ok(bossOutlineCount >= 1, "Bosses must receive skeleton-bound black-edge outlines");
    await mgr.syncSubStageMobs(entered.mobs, mobsManifest.mobs);

    // 4. Zero-allocation bone hitbox sampler reuses exact Map & per-mob buffers across frames!
    const liveBones1 = mgr.sampleLiveMobBoneHitboxes();
    assert.ok(liveBones1.size >= 4, "Live KSM bone hitbox sampler must bind to cloned skeletons");
    const firstEntryKey = liveBones1.keys().next().value;
    const firstBufRef = liveBones1.get(firstEntryKey);
    const liveBones2 = mgr.sampleLiveMobBoneHitboxes();
    assert.equal(liveBones2, liveBones1, "sampleLiveMobBoneHitboxes must reuse persistent Map (0 allocations)");
    assert.equal(liveBones2.get(firstEntryKey), firstBufRef, "Per-mob bone buffer must be updated in-place");

    // 5. Shader-uniform hit flash + shared MeshBasicMaterial floor drops (0 PBR compiles on kill!)
    const cam = new THREE.PerspectiveCamera(45, 16 / 9, 0.1, 500);
    const flashedMobs = entered.mobs.map((m, idx) =>
      idx === 0 ? { ...m, hitFlashSecs: 0.16 } : m
    );
    mgr.update({
      mobs: flashedMobs,
      projectiles: [],
      drops: [
        { id: 1, kind: "ed", pos: [350, 40, 0], velY: 0, amount: 100, label: "100 ED", collected: false, ageSecs: 0 },
        { id: 2, kind: "hp_orb", pos: [380, 40, 0], velY: 0, amount: 500, label: "+HP", collected: false, ageSecs: 0 },
      ],
      activeCurtainLines: [],
      segments: stage0Lm.segments,
      exitPortalPos: null,
      dt: 0.016,
      camera: cam,
    });
    const fxGroup = scene.getObjectByName("DungeonStageFxGroup");
    assert.equal(fxGroup.children.length, 2, "2 drops must mount in DungeonStageFxGroup");
    for (const dm of fxGroup.children) {
      assert.equal(dm.material.type, "MeshBasicMaterial", "Drops must use lightweight MeshBasicMaterial (0 PBR shader compiles)");
    }

    // Re-spawning after clearAll() must reuse cached prototypes with ZERO extra GLB fetches!
    mgr.clearAll();
    const fetchesBeforeRespawn = fetchedGlbs.length;
    await mgr.syncSubStageMobs(entered.mobs, mobsManifest.mobs);
    assert.equal(fetchedGlbs.length, fetchesBeforeRespawn, "Respawn must hit warm prototype cache with 0 network fetches");
    const remounted = mobGroup.children.filter((c) => c.name.startsWith("DungeonMob_"));
    assert.equal(remounted.length, entered.mobs.length);
  } finally {
    globalThis.self = prevSelf;
    globalThis.createImageBitmap = prevCreateBitmap;
    globalThis.fetch = prevFetch;
    globalThis.document = prevDoc;
  }
});

test("DungeonController.syncLiveRunHud performs ZERO overlays.innerHTML wipes across 50 rapid combat hits", { skip: !HAS_STAGED_DUNGEONS }, async () => {
  let overlayInnerHtmlWrites = 0;
  const fakeEl = { textContent: "", style: { width: "", background: "" } };
  function makeStub() {
    let html = "";
    return {
      get innerHTML() {
        return html;
      },
      set innerHTML(v) {
        html = v;
        overlayInnerHtmlWrites += 1;
      },
      querySelector: () => fakeEl,
      addEventListener() {},
    };
  }

  const mount = makeStub();
  const overlays = makeStub();
  const loader = new DungeonLazyAssetLoader("/staging/assets", {
    fetchImpl: async (url) => {
      const rel = String(url).replace(/^\/staging\/assets\//, "");
      const data = loadJson(rel);
      return { ok: true, status: 200, json: async () => data };
    },
  });
  const ctrl = new DungeonController(
    mount,
    overlays,
    {
      async onEnterDungeon() {},
      async onLeaveDungeon() {},
      onSelectRewardChest() {},
      onToggleHitboxDebug: () => false,
      onCloseWindow() {},
      onLog() {},
      getOnlineSession: () => null,
    },
    { lazyLoader: loader }
  );
  await ctrl.ensureLoaded();
  ctrl.state.startSolo("ruben_tree_of_el");
  ctrl.state.markDungeonLoaded();
  const treeDef = loadJson("dungeons/defs/ruben_tree_of_el.json");

  overlayInnerHtmlWrites = 0;
  for (let i = 0; i < 50; i++) {
    ctrl.syncLiveRunHud({
      def: treeDef,
      stageIdx: 2,
      subStageIdx: 0,
      elapsedSecs: 10 + i * 0.08,
      clearedNodes: ["0:0", "1:0"],
      goDirection: "none",
      readiness: "combat_live",
      spawnGraceRemainingSecs: 0,
      bossMob: {
        uid: 99,
        npcId: 5,
        name: "Banthus",
        level: 3,
        hp: 10000 - i * 150,
        maxHp: 10000,
        alive: true,
        isBoss: true,
        isSubBoss: false,
        bossHpLines: 4,
        superArmor: false,
      },
    });
  }
  assert.equal(
    overlayInnerHtmlWrites,
    1,
    `50 rapid combat HUD updates must trigger ONLY 1 initial innerHTML mount and 0 per-hit wipes (got ${overlayInnerHtmlWrites})`
  );
});

test("Mobs CANNOT target, chase, attack, or damage player while assets are loading or during spawn grace", { skip: !HAS_STAGED_DUNGEONS }, () => {
  const manifest = loadJson("dungeons_manifest.json");
  const mobsManifest = loadJson(manifest.mobs_manifest_path);
  const treeEntry = manifest.dungeons.find((d) => d.slug === "ruben_tree_of_el");
  const treeDef = loadJson(treeEntry.def_path);
  const stage0Lm = loadJson(treeDef.stages[0].world.linemap_path);
  const factory = createDefaultDungeonFactory();

  const { runtime: rt } = factory.createRuntime(treeDef, mobsManifest.mobs, {
    playerMaxHp: 10000,
    playerAtk: 1500,
    seed: 101,
  });

  // Enter stage WITHOUT calling markStageAssetsReady() -> readiness MUST be "loading_assets"!
  const entered = rt.enterStage(0, 0, stage0Lm);
  assert.equal(rt.readiness, "loading_assets");
  assert.equal(rt.isPlayerTargetable(), false);

  // Stand player literally ON TOP of first combat mob for 60 ticks (1 full second) while loading!
  const combatMob = entered.mobs.find((m) => !m.isGate && !m.isBox) ?? entered.mobs[0];
  const onTopPose = makeIdlePose(combatMob.pos);
  for (let i = 0; i < 60; i++) {
    const res = rt.tick(1 / 60, onTopPose, { heroId: "elsword" });
    assert.equal(res.readiness, "loading_assets");
    assert.equal(res.playerTargetable, false);
    assert.equal(res.playerHp, 10000, "Player MUST take ZERO damage while assets are loading");
    assert.equal(res.impacts.length, 0, "ZERO combat impacts allowed while loading");
    assert.equal(res.projectiles.length, 0, "ZERO mob projectiles allowed while loading");
    assert.equal(res.elapsedSecs, 0, "Stage clock MUST remain paused while loading");
    for (const m of res.mobs) {
      assert.equal(m.aiState, "idle", `Mob ${m.name} must stay strictly idle while loading`);
    }
  }

  // Mark stage assets ready -> enters spawning_grace (mobs STILL cannot target player!)
  rt.markStageAssetsReady();
  assert.equal(rt.readiness, "spawning_grace");
  const graceTick = rt.tick(0.2, onTopPose, { heroId: "elsword" });
  assert.equal(graceTick.readiness, "spawning_grace");
  assert.equal(graceTick.playerTargetable, false);
  assert.equal(graceTick.playerHp, 10000);

  // Once spawn grace expires -> transitions cleanly into combat_live!
  let liveRes = null;
  for (let i = 0; i < 50; i++) {
    liveRes = rt.tick(0.05, onTopPose, { heroId: "elsword" });
  }
  assert.equal(liveRes.readiness, "combat_live");
  assert.equal(liveRes.playerTargetable, true);
  assert.ok(liveRes.elapsedSecs > 0, "Stage clock resumes once combat_live begins");

  // Stage transition lock immediately re-protects player!
  rt.beginStageTransition();
  assert.equal(rt.readiness, "transitioning");
  assert.equal(rt.isPlayerTargetable(), false);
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

  assert.equal(q.startPartyQueue({ slug: "ruben_tree_of_el", serverBacked: false }), true);
  assert.equal(q.getSnapshot().phase, "searching");

  const popEv = q.tick(3.0, 42);
  assert.equal(popEv, "ready_check");
  assert.equal(q.getSnapshot().phase, "ready_check");
  assert.ok(q.getSnapshot().party.length >= 2, "Party queue must form multi-member party");

  const toEv = q.tick(16.0, 42);
  assert.equal(toEv, "ready_timeout");
  assert.equal(q.getSnapshot().phase, "idle");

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

test("Real extracted Banthus KSM hitboxes, DISABLE_ATTACK_BOX, and live Tree of El dungeon clear flow", { skip: !HAS_STAGED_DUNGEONS }, () => {
  const manifest = loadJson("dungeons_manifest.json");
  const mobsManifest = loadJson(manifest.mobs_manifest_path);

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

  const overrideBones = {
    collisionSpheres: [{ tag: "LiveHead", center: [520, 145, 0], radius: 40 }],
  };
  const liveHurt = buildMobHurtSpheres(benders, [500, 0, 0], [1, 0, 0], false, overrideBones);
  assert.equal(liveHurt.length, 1);
  assert.equal(liveHurt[0].tag, "LiveHead");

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

  const st0 = rt.enterStage(0, 0, stage0Lm, { autoReady: true });
  assert.ok(st0.mobs.length >= 4, "Tree of El Stage 0 must spawn authentic mobs and gate");

  const targetMob = st0.mobs[0];
  const strikePose = {
    ...makeIdlePose([targetMob.pos[0] - 80, targetMob.pos[1], targetMob.pos[2]]),
    anim_clip: "SP2a_FlameGeyser",
    anim_time: 0.25,
    anim_loop: false,
    action_seq: 10,
    attack_active: true,
    hit_triggered: true,
    is_special_active: true,
    awakened_secs: 15,
    active_action_name: "Flame Geyser",
    mp: 120,
  };
  const tick1 = rt.tick(0.016, strikePose, { heroId: "elsword" });
  const mobHit = tick1.impacts.find((i) => i.target === "mob" && i.mobUid === targetMob.uid);
  assert.ok(mobHit && mobHit.damage > 0, "Player hitbox must strike real KSM mob hurtbox");

  const bossEnter = rt.enterStage(bossStageIdx, 0, bossStageLm, { autoReady: true });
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

test("Pass 4: Exhaustive 49-dungeon Boss-Alive Guard, Stage Spawn Parity & Portal Geometry (all 317 stages)", () => {
  const manifest = loadJson("dungeons_manifest.json");
  const mobsManifest = loadJson(manifest.mobs_manifest_path);
  const linemapCache = new Map();
  const getLm = (rel) => {
    if (!linemapCache.has(rel)) linemapCache.set(rel, loadJson(rel));
    return linemapCache.get(rel);
  };

  // 1. Tree of El end-to-end forensic verification:
  //    Stage 0 -> Stage 1 (world_381 spiral!) -> Stage 2 (Banthus boss chamber!)
  const treeDef = loadJson("dungeons/defs/ruben_tree_of_el.json");
  const rtTree = new DungeonRuntimeController({
    dungeon: treeDef,
    mobTemplates: mobsManifest.mobs,
    playerMaxHp: 12000,
    playerAtk: 9500,
    seed: 42,
  });

  // Stage 1 (world_381): spiral map MUST spawn at authentic linemap.spawn (~1730, 378, -1652),
  // NOT skipped to leftmost Gate (625) at (~99, 1079, 2466)!
  const st1Lm = getLm(treeDef.stages[1].world.linemap_path);
  const st1Enter = rtTree.enterStage(1, 0, st1Lm, { autoReady: true });
  assert.ok(
    Math.hypot(
      st1Enter.spawnPos[0] - st1Lm.spawn[0],
      st1Enter.spawnPos[1] - st1Lm.spawn[1],
      st1Enter.spawnPos[2] - st1Lm.spawn[2]
    ) < 1,
    "Stage 1 (world_381) must spawn at authentic KOG linemap.spawn, never teleporting to exit Gate"
  );
  const gateMob = st1Enter.mobs.find((m) => m.classType === "NCT_THING_GATE");
  assert.ok(gateMob, "Tree of El Stage 1 must spawn breakable Gate 625");
  const st1Portal = rtTree.getExitPortalPosition();
  assert.ok(st1Portal, "Tree of El Stage 1 must resolve an exit portal position");
  assert.ok(
    Math.hypot(st1Portal[0] - gateMob.pos[0], st1Portal[2] - gateMob.pos[2]) < 5,
    "Stage 1 exit portal must sit exactly at Gate 625 anchor, not at max_x"
  );
  // Idling at spawn for 2 seconds MUST NOT auto-clear Stage 1!
  for (let i = 0; i < 40; i++) {
    const r = rtTree.tick(0.05, makeIdlePose(st1Enter.spawnPos), { heroId: "elsword" });
    assert.equal(r.subStageCleared, false, "Tree of El Stage 1 must not auto-clear while Gate 625 stands");
    assert.equal(r.pendingTransition, null);
  }

  // Stage 2 (Banthus Boss Chamber): MUST spawn Banthus (NPC 5), MUST NEVER auto-clear while idling for 5s!
  const st2Lm = getLm(treeDef.stages[2].world.linemap_path);
  const st2Enter = rtTree.enterStage(2, 0, st2Lm, { autoReady: true });
  const banthus = st2Enter.mobs.find((m) => m.npcId === 5 && m.isBoss);
  assert.ok(banthus, "Tree of El Stage 2 must spawn Boss Banthus (NPC 5)");
  for (let i = 0; i < 100; i++) {
    const r = rtTree.tick(0.05, makeIdlePose(st2Enter.spawnPos), { heroId: "elsword" });
    assert.equal(r.subStageCleared, false, "Boss stage must NEVER auto-clear while Banthus is alive!");
    assert.equal(r.pendingTransition, null, "CT_GAME must NEVER fire while Banthus is alive!");
    assert.ok(r.bossMob && r.bossMob.alive, "Boss HUD telemetry must remain live while Banthus lives");
  }

  // 2. Sweep ALL 49 dungeons × ALL 317 stages: ZERO boss stages may auto-clear on idle,
  //    and Secret Dungeon unspawned Luto Gate (593) must NEVER trigger Frame-1 auto-clear!
  let bossStagesVerified = 0;
  let totalStagesSwept = 0;
  for (const entry of manifest.dungeons) {
    const def = loadJson(entry.def_path);
    const rt = new DungeonRuntimeController({
      dungeon: def,
      mobTemplates: mobsManifest.mobs,
      playerMaxHp: 12000,
      playerAtk: 1500,
      seed: entry.dungeon_id,
    });
    for (const st of def.stages) {
      totalStagesSwept += 1;
      const lm = getLm(st.world.linemap_path);
      const entered = rt.enterStage(st.stage_idx, st.sub_stages[0]?.sub_stage_idx ?? 0, lm, {
        autoReady: true,
      });
      const hasBoss = entered.mobs.some((m) => m.isBoss && m.alive);
      const hasAliveActiveCombat = entered.mobs.some(
        (m) => m.alive && m.active && m.classType !== "NCT_THING_GATE" && m.classType !== "NCT_THING_BOX"
      );

      // Tick 1.5s idle at authentic stage spawn
      let lastRes = null;
      for (let t = 0; t < 30; t++) {
        lastRes = rt.tick(0.05, makeIdlePose(entered.spawnPos), { heroId: "elsword" });
      }
      if (hasBoss) {
        bossStagesVerified += 1;
        assert.equal(
          lastRes.subStageCleared,
          false,
          `${entry.slug} stage ${st.stage_idx} auto-cleared with living Boss!`
        );
        assert.notEqual(
          lastRes.pendingTransition?.kind,
          "dungeon_clear",
          `${entry.slug} stage ${st.stage_idx} triggered dungeon_clear with living Boss!`
        );
      } else if (hasAliveActiveCombat) {
        // Non-CC_TIME combat rooms must never auto-clear while mobs are still alive
        const sub0 = st.sub_stages[0];
        const isTimedRoom = sub0?.clear_conds.some((c) => c.condition_code === 6);
        if (!isTimedRoom) {
          assert.equal(
            lastRes.subStageCleared,
            false,
            `${entry.slug} stage ${st.stage_idx} auto-cleared while combat mobs remained alive!`
          );
        }
      }
    }
  }
  assert.equal(totalStagesSwept, 317, "Must sweep all 317 stages across 49 dungeons");
  assert.ok(bossStagesVerified >= 45, `Expected >= 45 boss stages verified, got ${bossStagesVerified}`);
});

test("Pass 4: Authentic DamageSound.lua surface matrix, per-mob SFX & Dungeon BGM deduplication/crossfade", async () => {
  const manifest = loadJson("dungeons_manifest.json");
  assert.ok(manifest.sfx_manifest_path, "dungeons_manifest.json must link sfx_manifest_path");
  const sfxManifest = loadJson(manifest.sfx_manifest_path);

  // 1. Verify exact KOG DamageSound.lua HT_* × HTD_* surface resolution
  assert.equal(
    resolveDamageSoundPath(sfxManifest, "HT_SWORD_SLASH", "HTD_MEAT"),
    "dungeons/sfx/hits/hitslash.wav"
  );
  assert.equal(
    resolveDamageSoundPath(sfxManifest, "HT_SWORD_SLASH", "HTD_WOOD"),
    "dungeons/sfx/hits/hitwood.wav"
  );
  assert.equal(
    resolveDamageSoundPath(sfxManifest, "HT_SWORD_SLASH", "HTD_METAL"),
    "dungeons/sfx/hits/hitmetal.wav"
  );
  assert.equal(
    resolveDamageSoundPath(sfxManifest, "HT_SWORD_SLASH", "HTD_STONE"),
    "dungeons/sfx/hits/hitstone.wav"
  );
  assert.equal(
    resolveDamageSoundPath(sfxManifest, "HT_SPEAR_HIT", "HTD_MEAT"),
    "dungeons/sfx/hits/hit_spear_meat.wav"
  );
  assert.equal(
    resolveDamageSoundPath(sfxManifest, "HT_KICK_SLASH", "HTD_MEAT"),
    "dungeons/sfx/hits/kickhit.ogg"
  );
  assert.equal(
    resolveDamageSoundPath(sfxManifest, "HT_ARROW_HIT", "HTD_MEAT"),
    "dungeons/sfx/hits/hitarrow.wav"
  );

  // 2. Verify hero hit-type classification & mob cue path normalization
  assert.equal(resolveHeroHitType("elsword", false, "Z Slash"), "HT_SWORD_SLASH");
  assert.equal(resolveHeroHitType("elsword", true, "Flame Geyser"), "HT_FIRE2");
  assert.equal(resolveHeroHitType("ara", false, "X Thrust"), "HT_SPEAR_HIT");
  assert.equal(resolveHeroHitType("rena", false, "Bow X"), "HT_ARROW_HIT");
  assert.equal(resolveHeroHitType("rena", false, "Kick Z"), "HT_KICK_SLASH");
  assert.equal(normalizeMobCueRelPath("Benders_KickSlash.ogg"), "dungeons/sfx/mobs/benders_kickslash.ogg");

  // 3. Verify DungeonRuntimeController emits hitType, defenderHittedType & mobNpcId on real combat impact
  const mobsManifest = loadJson(manifest.mobs_manifest_path);
  const treeDef = loadJson("dungeons/defs/ruben_tree_of_el.json");
  const st0Lm = loadJson(treeDef.stages[0].world.linemap_path);
  const rt = new DungeonRuntimeController({
    dungeon: treeDef,
    mobTemplates: mobsManifest.mobs,
    playerMaxHp: 12000,
    playerAtk: 1800,
    seed: 99,
  });
  const entered = rt.enterStage(0, 0, st0Lm, { autoReady: true });
  const target = entered.mobs[0];
  const strike = {
    ...makeIdlePose([target.pos[0] - 60, target.pos[1], target.pos[2]]),
    anim_clip: "ComboZ1",
    anim_time: 0.2,
    anim_loop: false,
    action_seq: 5,
    attack_active: true,
    hit_triggered: true,
    is_special_active: false,
    active_action_name: "Slash",
  };
  const tickRes = rt.tick(0.016, strike, { heroId: "elsword" });
  const hit = tickRes.impacts.find((i) => i.target === "mob");
  assert.ok(hit, "Strike must land on Tree of El mob");
  assert.equal(hit.hitType, "HT_SWORD_SLASH");
  assert.ok(hit.defenderHittedType && hit.defenderHittedType.startsWith("HTD_"));
  assert.equal(hit.mobNpcId, target.npcId);

  // 4. Verify DungeonCombatAudioPlayer loads manifest & enforces mute discipline cleanly in headless Node
  const audioPlayer = new DungeonCombatAudioPlayer("/staging/assets", {
    fetchJson: async () => sfxManifest,
  });
  const loaded = await audioPlayer.ensureLoaded();
  assert.equal(loaded.hit_sfx_count, sfxManifest.hit_sfx_count);
  audioPlayer.setMuted(true);
  assert.equal(audioPlayer.playHitSound("HT_SWORD_SLASH", "HTD_MEAT", true), false);

  // 5. Verify WorldBgmPlayer.playCustomTrack() deduplicates same-track dungeon stages,
  //    crossfades cleanly to Boss BGM, and restores Village BGM on exit!
  const createdDecks = [];
  const bgm = new WorldBgmPlayer({
    persistPrefs: false,
    crossfadeMs: 0,
    createDeck: (url) => {
      const deck = {
        src: url,
        loop: true,
        preload: "auto",
        volume: 0,
        paused: true,
        play: () => {
          deck.paused = false;
          return Promise.resolve();
        },
        pause: () => {
          deck.paused = true;
        },
      };
      createdDecks.push(deck);
      return deck;
    },
  });

  // Start in Ruben Village
  bgm.playForZone("ruben_village");
  assert.equal(createdDecks.length, 1);
  assert.equal(bgm.getSnapshot().trackId, "ruben_village");

  // Enter Tree of El Stage 0 (music034_stage.ogg) -> switches to authentic dungeon BGM
  const st0Bgm = `/staging/assets/${treeDef.stages[0].world.bgm_path}`;
  const st1Bgm = `/staging/assets/${treeDef.stages[1].world.bgm_path}`;
  const st2Bgm = `/staging/assets/${treeDef.stages[2].world.bgm_path}`;
  bgm.playCustomTrack(st0Bgm, "Tree of El", "dungeon:ruben_tree_of_el:0");
  assert.equal(createdDecks.length, 2);
  assert.equal(bgm.getSnapshot().customUrl, st0Bgm);
  assert.equal(bgm.getSnapshot().trackId, null);
  assert.equal(bgm.getSnapshot().trackTitle, "Tree of El");

  // Stage 1 shares the same stage BGM -> MUST deduplicate (no new Audio deck created!)
  if (st1Bgm === st0Bgm) {
    bgm.playCustomTrack(st1Bgm, "Tree of El", "dungeon:ruben_tree_of_el:1");
    assert.equal(createdDecks.length, 2, "Consecutive stages sharing BGM must not restart audio deck");
  }

  // Stage 2 (Boss Chamber) -> switches to authentic Boss BGM!
  bgm.playCustomTrack(st2Bgm, "Tree of El — Boss", "dungeon:ruben_tree_of_el:2");
  assert.equal(bgm.getSnapshot().customUrl, st2Bgm);
  assert.equal(bgm.getSnapshot().trackTitle, "Tree of El — Boss");

  // Leave dungeon -> restores Village BGM seamlessly!
  bgm.playForZone("ruben_village");
  assert.equal(bgm.getSnapshot().trackId, "ruben_village");
  assert.equal(bgm.getSnapshot().customUrl, null);
  bgm.dispose();
});

test("Pass 5: Live compiled WASM walk across ALL 263 dungeon worlds (0 oscillation traps, 0 ring-outs, Tree of El Stage 1 full spiral traversal)", async () => {
  const wasmPath = path.resolve(__dirname, "../public/wasm/elsword_client_core.wasm");
  const wasmBytes = fs.readFileSync(wasmPath);
  const origFetch = globalThis.fetch;
  globalThis.fetch = async () => ({
    ok: true,
    arrayBuffer: async () =>
      wasmBytes.buffer.slice(wasmBytes.byteOffset, wasmBytes.byteOffset + wasmBytes.byteLength),
  });
  let core;
  try {
    core = await WasmCoreBridge.load("/wasm/elsword_client_core.wasm");
  } finally {
    globalThis.fetch = origFetch;
  }

  const manifest = loadJson("dungeons_manifest.json");
  const checked = new Set();
  const traps = [];
  const ringOuts = [];
  const stuckBothWays = [];

  for (const entry of manifest.dungeons) {
    const def = loadJson(entry.def_path);
    for (const st of def.stages) {
      const wid = st.world.world_id;
      if (checked.has(wid)) continue;
      checked.add(wid);

      const lm = loadJson(st.world.linemap_path);
      // Test walking in BOTH directions (+1 and -1) so right-to-left stages (world_161, world_147) are validated too
      let bestMoved = 0;
      for (const dir of [1, -1]) {
        let pose = core.loadLineMap(wid, lm.segments, lm.spawn);
        const startPos = [...pose.pos];
        let prevTan = [...pose.tangent];
        let tanFlips = 0;
        let lineOsc = 0;
        let prevLine = pose.line_index;
        let prevPrevLine = -1;
        for (let f = 0; f < 160; f++) {
          pose = core.stepPlayer({ move_x: dir, sprint: true, jump: false, dt: 0.016 });
          const moved = Math.hypot(pose.pos[0] - startPos[0], pose.pos[2] - startPos[2]);
          if (moved > bestMoved) bestMoved = moved;
          if (pose.pos[1] < lm.land_height - 580) {
            ringOuts.push({ wid, slug: entry.slug, stage: st.stage_idx, dir, y: Math.round(pose.pos[1]) });
            break;
          }
          const dot = prevTan[0] * pose.tangent[0] + prevTan[2] * pose.tangent[2];
          if (dot < -0.5) tanFlips++;
          prevTan = [...pose.tangent];
          if (pose.line_index !== prevLine) {
            if (pose.line_index === prevPrevLine) lineOsc++;
            prevPrevLine = prevLine;
            prevLine = pose.line_index;
          }
        }
        if (tanFlips > 0 || lineOsc >= 3) {
          traps.push({ wid, slug: entry.slug, stage: st.stage_idx, dir, tanFlips, lineOsc });
        }
      }
      if (bestMoved < 80) {
        stuckBothWays.push({ wid, slug: entry.slug, stage: st.stage_idx, bestMoved });
      }
    }
  }

  assert.equal(checked.size, 263, "Must audit all 263 unique dungeon worlds in live WASM");
  assert.deepEqual(traps, [], `Zero 180-deg tangent flips or oscillation traps allowed across 263 worlds`);
  assert.deepEqual(ringOuts, [], `Zero ring-out fall loops allowed across 263 worlds`);
  assert.deepEqual(stuckBothWays, [], `Every dungeon world must permit smooth player movement from spawn`);

  // End-to-end live WASM traversal of Tree of El Stage 1 (world_381) spiral:
  // Spawn on L4 -> walk to L6 -> jump +240cm onto L7 -> walk continuously around 90-deg bend L11->L12->L13..L33!
  const lm381 = loadJson("dungeons/worlds/world_381.linemap.json");
  let p381 = core.loadLineMap(381, lm381.segments, lm381.spawn);
  let reachedL7 = false;
  let reachedSpiralUpper = false;
  for (let f = 0; f < 650; f++) {
    const needJump = p381.line_index === 6 && p381.on_ground && p381.pos[0] > 2150;
    p381 = core.stepPlayer({ move_x: 1, sprint: true, jump: needJump, dt: 0.016 });
    if (p381.line_index >= 7) reachedL7 = true;
    if (p381.line_index >= 18) reachedSpiralUpper = true;
  }
  assert.equal(reachedL7, true, "Player must cleanly jump +240cm from L6 onto L7 in Tree of El Stage 1");
  assert.equal(reachedSpiralUpper, true, "Player must smoothly traverse past 90-deg spiral bend L12->L13..L33 without reversing!");
});

test("Pass 5: Secondary bosses spawn reliably on sub0->sub1 transitions & curtains block premature passage", () => {
  const manifest = loadJson("dungeons_manifest.json");
  const mobsManifest = loadJson(manifest.mobs_manifest_path);

  // Banthus Cave Stage 0: sub0 (mls=0, curtain L11 at set=1) -> sub1 (mls=2, Secondary Boss NUI_PPORU_GIANT_RED [28]!)
  const caveDef = loadJson("dungeons/defs/elder_banthus_cave.json");
  const st0Lm = loadJson(caveDef.stages[0].world.linemap_path);
  const rt = new DungeonRuntimeController({
    dungeon: caveDef,
    mobTemplates: mobsManifest.mobs,
    playerMaxHp: 12000,
    playerAtk: 15000,
    seed: 123,
  });

  const sub0 = rt.enterStage(0, 0, st0Lm, { autoReady: true });
  assert.ok(sub0.mobs.length >= 6);

  // 1. Before sub0 is cleared, closed curtain L11 ([5750..6750]) MUST block moving right into sub1!
  const nearCurtainPose = makeIdlePose([6120, 1316, 0]);
  assert.equal(
    rt.isInputBlockedByClosedCurtain(nearCurtainPose, 1),
    true,
    "Closed sub0 curtain must block walking right into unspawned sub1"
  );
  assert.equal(
    rt.isInputBlockedByClosedCurtain(nearCurtainPose, -1),
    false,
    "Player must always be able to walk away (left) from a closed curtain"
  );

  // 2. Defeat all active combat mobs in sub0 (tracking live mob pos after knockback!)
  let stepSeq = 10;
  let liveMobs = sub0.mobs;
  for (let round = 0; round < 180; round++) {
    const aliveTarget = liveMobs.find(
      (m) => m.alive && m.active && m.classType !== "NCT_THING_GATE" && m.classType !== "NCT_THING_BOX"
    );
    if (!aliveTarget) break;
    const strike = {
      ...makeIdlePose([aliveTarget.pos[0] - 45, aliveTarget.pos[1], aliveTarget.pos[2]]),
      anim_clip: "SP2a_FlameGeyser",
      anim_time: (round % 5) * 0.16,
      anim_loop: false,
      action_seq: stepSeq++,
      attack_active: true,
      hit_triggered: true,
      is_special_active: true,
      awakened_secs: 10,
      active_action_name: "Flame Geyser",
    };
    const r = rt.tick(0.18, strike, { heroId: "elsword" });
    liveMobs = r.mobs;
    if (r.subStageCleared) break;
  }

  // 3. Walk across end_line_set=1 (line 11) -> MUST immediately emit `sub_stage` transition to sub1!
  const crossPose = { ...makeIdlePose([6250, 1316, 0]), line_index: 11 };
  const crossRes = rt.tick(0.05, crossPose, { heroId: "elsword" });
  assert.equal(crossRes.subStageCleared, true, "sub0 must be cleared after defeating all active mobs");
  assert.equal(
    rt.isInputBlockedByClosedCurtain(nearCurtainPose, 1),
    false,
    "Cleared sub0 curtain must open immediately"
  );
  assert.equal(
    crossRes.pendingTransition?.kind,
    "sub_stage",
    "Crossing opened end_line_set must trigger CT_SUB_STAGE to sub1"
  );
  assert.equal(crossRes.pendingTransition?.nextSubStageIdx, 1);

  // 4. Enter sub1 -> Secondary Boss NUI_PPORU_GIANT_RED (NPC 28) MUST spawn active with valid hurtboxes & Boss HUD!
  const sub1 = rt.enterSubStageInSameWorld(1, { autoReady: true });
  const redPporu = sub1.mobs.find((m) => m.npcId === 28 && m.isSubBoss);
  assert.ok(redPporu, "Secondary Boss NUI_PPORU_GIANT_RED (NPC 28) must spawn in Banthus Cave st0.sub1!");
  assert.equal(redPporu.alive, true);
  assert.equal(redPporu.active, true);
  assert.ok(redPporu.hurtSpheres.length > 0, "Secondary boss must have valid KSM hurtboxes");

  const sub1Tick = rt.tick(0.05, makeIdlePose([7200, 1076, 0]), { heroId: "elsword" });
  assert.equal(
    sub1Tick.bossMob?.npcId,
    28,
    "Secondary boss must surface in live HUD bossMob telemetry!"
  );

  // 5. Verify Shadow Forest Stage 1 sub1 Secondary Boss (NUI_GHOST_CLOWN_THUNDER, NPC 208)
  const sfDef = loadJson("dungeons/defs/elder_shadow_forest.json");
  const sfSt1Lm = loadJson(sfDef.stages[1].world.linemap_path);
  const rtSf = new DungeonRuntimeController({
    dungeon: sfDef,
    mobTemplates: mobsManifest.mobs,
    seed: 55,
  });
  rtSf.enterStage(1, 0, sfSt1Lm, { autoReady: true });
  const sfSub1 = rtSf.enterSubStageInSameWorld(1, { autoReady: true });
  const ghostClown = sfSub1.mobs.find((m) => m.npcId === 208 && m.isSubBoss);
  assert.ok(ghostClown && ghostClown.alive && ghostClown.active, "Secondary Boss NUI_GHOST_CLOWN_THUNDER must spawn in Shadow Forest st1.sub1!");

  // 6. Verify DungeonMobVisualManager updates curtain positions even when curtain count stays 1 -> 1 across rooms!
  const scene = new THREE.Scene();
  const dummyGlobals = {
    uLightDir: { value: new THREE.Vector3(0, 1, 0) },
    uLightColor: { value: new THREE.Color(1, 1, 1) },
    uAmbientColor: { value: new THREE.Color(0.6, 0.6, 0.6) },
    uShadowTint: { value: new THREE.Color(0.5, 0.5, 0.6) },
    uOutlineColor: { value: new THREE.Color(0, 0, 0) },
    uRimColor: { value: new THREE.Color(1, 1, 1) },
    uFogColor: { value: new THREE.Color(0.5, 0.6, 0.7) },
    uFogNear: { value: 10 },
    uFogFar: { value: 100 },
  };
  const mgr = new DungeonMobVisualManager(scene, dummyGlobals, 1, 0.01);
  const cam = new THREE.PerspectiveCamera();
  const mockSegs = [
    { line_num: 7, line_type: 0, before_line: -1, next_line: -1, start: [1000, 0, 0], end: [1200, 0, 0] },
    { line_num: 19, line_type: 0, before_line: -1, next_line: -1, start: [5000, 0, 0], end: [5200, 0, 0] },
  ];
  mgr.update({ mobs: [], projectiles: [], drops: [], activeCurtainLines: [7], segments: mockSegs, exitPortalPos: null, dt: 0.016, camera: cam });
  const fxGroup = scene.getObjectByName("DungeonStageFxGroup");
  assert.equal(fxGroup.children.length, 1);
  assert.ok(Math.abs(fxGroup.children[0].position.x - 11.0) < 0.05);
  mgr.update({ mobs: [], projectiles: [], drops: [], activeCurtainLines: [19], segments: mockSegs, exitPortalPos: null, dt: 0.016, camera: cam });
  assert.equal(fxGroup.children.length, 1);
  assert.ok(
    Math.abs(fxGroup.children[0].position.x - 51.0) < 0.05,
    "Curtain mesh must relocate when activeCurtainLines changes from [7] to [19] with same length!"
  );
});

test("Pass 6: Zero mob hit-teleportation across spiral & multi-platform stages + Zero-allocation pooled impact FX", () => {
  const manifest = loadJson("dungeons_manifest.json");
  const mobsManifest = loadJson(manifest.mobs_manifest_path);

  // 1. Stress-test hitting mobs across hitstun, launch, knockdown & death on Tree of El Stage 1 (world_381 spiral!)
  //    AND Banthus Cave Stage 0 (world_30 multi-platform): prove ZERO single-frame teleport jumps!
  for (const [slug, stageIdx] of [
    ["ruben_tree_of_el", 1],
    ["elder_banthus_cave", 0],
  ]) {
    const def = loadJson(`dungeons/defs/${slug}.json`);
    const st = def.stages[stageIdx];
    const lm = loadJson(st.world.linemap_path);
    const rt = new DungeonRuntimeController({
      dungeon: def,
      mobTemplates: mobsManifest.mobs,
      playerMaxHp: 12000,
      playerAtk: 1400,
      seed: 901,
    });
    const entered = rt.enterStage(stageIdx, 0, lm, { autoReady: true });
    // Warm 1 idle frame so initial spawn rail binding settles
    let prevRes = rt.tick(0.016, makeIdlePose(entered.spawnPos), { heroId: "elsword" });
    const prevPosByUid = new Map(prevRes.mobs.map((m) => [m.uid, [...m.pos]]));

    let totalHitsLanded = 0;
    let maxHorizJumpCm = 0;
    let maxVertJumpCm = 0;

    for (let f = 0; f < 160; f++) {
      const target = prevRes.mobs.find(
        (m) => m.alive && m.active && m.classType !== "NCT_THING_GATE" && m.classType !== "NCT_THING_BOX"
      );
      if (!target) break;
      const isSpecial = f % 4 === 0;
      const strike = {
        ...makeIdlePose([target.pos[0] - 42, target.pos[1], target.pos[2]]),
        anim_clip: isSpecial ? "SP2a_RisingSlash" : "ComboZ3",
        anim_time: (f % 5) * 0.15,
        anim_loop: false,
        action_seq: 100 + f,
        attack_active: true,
        hit_triggered: true,
        is_special_active: isSpecial,
        active_action_name: isSpecial ? "Rising Slash" : "Slash",
      };
      const res = rt.tick(0.016, strike, { heroId: "elsword" });
      totalHitsLanded += res.impacts.filter((i) => i.target === "mob").length;

      for (const m of res.mobs) {
        const prev = prevPosByUid.get(m.uid);
        if (prev) {
          const hStep = Math.hypot(m.pos[0] - prev[0], m.pos[2] - prev[2]);
          const vStep = Math.abs(m.pos[1] - prev[1]);
          if (hStep > maxHorizJumpCm) maxHorizJumpCm = hStep;
          if (vStep > maxVertJumpCm) maxVertJumpCm = vStep;
        }
        prevPosByUid.set(m.uid, [...m.pos]);
      }
      prevRes = res;
    }

    assert.ok(totalHitsLanded >= 10, `${slug} st${stageIdx}: expected >= 10 combat hits, got ${totalHitsLanded}`);
    assert.ok(
      maxHorizJumpCm < 35,
      `${slug} st${stageIdx}: mob horizontal jump ${maxHorizJumpCm.toFixed(1)}cm/frame indicates teleport!`
    );
    assert.ok(
      maxVertJumpCm < 45,
      `${slug} st${stageIdx}: mob vertical jump ${maxVertJumpCm.toFixed(1)}cm/frame indicates platform snap teleport!`
    );
  }

  // 2. Verify SkillFxManager.spawnCombatImpactFx uses its pre-allocated ring pool (0 clones/materials per hit!)
  const fxScene = new THREE.Scene();
  const fxMgr = new SkillFxManager(fxScene);
  const protoMesh = new THREE.Mesh(
    new THREE.PlaneGeometry(1, 1),
    new THREE.MeshStandardMaterial({ color: 0xffffff })
  );
  const protoGroup = new THREE.Group();
  protoGroup.add(protoMesh);
  // Inject template directly to exercise pooled impact recycling in headless Node
  fxMgr["templates"].set("shockwave", { root: protoGroup, animations: [], duration: 0.25, hasSkin: false });

  for (let i = 0; i < 60; i++) {
    fxMgr.spawnCombatImpactFx([i * 10, 80, 0], i % 3 === 0 ? "heavy" : "hit", "HT_SWORD_SLASH", true);
  }
  const diag = fxMgr.getImpactPoolDiagnostics();
  assert.equal(diag.poolKeys, 1);
  assert.equal(diag.totalSlots, 6, "Impact pool must pre-allocate fixed 6 slots");
  assert.equal(diag.allocations, 6, "60 hits must perform ZERO additional clones/material allocations!");
  assert.equal(diag.recycledHits, 60);
  assert.equal(fxMgr.getActiveFxCount(), 6);

  // Advance past lifetime -> all pooled slots hide cleanly with 0 scene removals/disposals
  fxMgr.update(0.35, makeIdlePose([0, 0, 0]), 0, 0, 0, 0);
  assert.equal(fxMgr.getActiveFxCount(), 0);
  assert.equal(fxMgr.getImpactPoolDiagnostics().allocations, 6);
});

test("Pass 7: Smooth mob death shader dissolve (0 blink-out), Bip01 root-motion teleport lock, air-juggle preservation, and zero-reflow HUD hot-path", async () => {
  const { createShaderGlobals } = await import("../src/scene/characterShaders.ts");
  const { DungeonMobVisualManager } = await import("../src/scene/dungeonMobRenderer.ts");
  const { DungeonMobEntity } = await import("../src/dungeons/dungeonMobBrain.ts");

  // Provide minimal headless `document.createElement("canvas")` shim for createContactShadowMesh in Node
  const origDocument = globalThis.document;
  if (!globalThis.document) {
    globalThis.document = {
      createElement: () => ({ width: 128, height: 128, getContext: () => null }),
    };
  }

  try {
    const manifest = loadJson("dungeons_manifest.json");
    const mobsManifest = loadJson(manifest.mobs_manifest_path);

    // 1. Verify mobs without a `Die` clip (like NUI_CHICKEN [618] & NUI_THIEF_THIN_ZERO [201])
    //    select a real collapse clip (`DamageDownFront` / `DamageBig`) on death instead of `Wait`!
    for (const npcId of ["201", "618", "28"]) {
      const tpl = mobsManifest.mobs[npcId];
      assert.ok(tpl, `Missing template ${npcId}`);
      const ent = new DungeonMobEntity(
        900 + Number(npcId),
        {
          npc_id: Number(npcId),
          key_code: 0,
          active: true,
          show_gage: true,
          boss_gauge: false,
          show_boss_name: false,
          show_sub_boss_name: false,
          boss_hp_lines: 1,
          level: 5,
          pos: [1000, 0, 0],
          is_right: false,
          no_drop: false,
        },
        tpl
      );
      const killRes = ent.applyPlayerHit({
        attackerAtk: 999999,
        skillMult: 10,
        awakened: true,
        comboCount: 1,
        attackKdValue: 10,
        reactionType: "heavy",
        knockbackX: 250,
        knockbackY: 0,
        attackerIsRight: true,
        attackerPos: [920, 0, 0],
      });
      assert.equal(killRes.killed, true);
      assert.notEqual(
        ent.animClip.toLowerCase(),
        "wait",
        `NPC ${npcId} (${tpl.enum_name}) must play a death/collapse clip instead of Wait!`
      );
    }

    // 2. Verify air-juggle preservation: hitting a launched mob with a normal `flinch` attack
    //    MUST keep it airborne instead of teleport-snapping Y down to floorY!
    const seg = {
      line_num: 0,
      start: [0, 0, 0],
      end: [2000, 0, 0],
      line_type: 0,
      before_line: -1,
      next_line: -1,
      line_set: 0,
    };
    const bounds = { minX: 0, maxX: 2000, landHeight: -400 };
    const thiefTpl = mobsManifest.mobs["201"];
    const airMob = new DungeonMobEntity(
      950,
      {
        npc_id: 201,
        key_code: 0,
        active: true,
        show_gage: true,
        boss_gauge: false,
        show_boss_name: false,
        show_sub_boss_name: false,
        boss_hp_lines: 1,
        level: 5,
        pos: [600, 0, 0],
        is_right: false,
        no_drop: false,
      },
      thiefTpl
    );
    // Launch mob into the air
    airMob.applyPlayerHit({
      attackerAtk: 40,
      skillMult: 1,
      awakened: false,
      comboCount: 1,
      attackKdValue: 5,
      reactionType: "launch",
      knockbackX: 160,
      knockbackY: 820,
      attackerIsRight: true,
      attackerPos: [520, 0, 0],
    });
    for (let i = 0; i < 10; i++) {
      airMob.tick(0.016, [520, 0, 0], [seg], bounds);
    }
    const yBeforeAirHit = airMob.pos[1];
    assert.ok(yBeforeAirHit > 55, `Expected mob launched >55cm above floor, got ${yBeforeAirHit}`);

    // Strike airborne mob with normal Z `flinch` -> MUST stay airborne (ZERO snap to Y=0!)
    airMob.applyPlayerHit({
      attackerAtk: 40,
      skillMult: 1,
      awakened: false,
      comboCount: 2,
      attackKdValue: 5,
      reactionType: "flinch",
      knockbackX: 100,
      knockbackY: 0,
      attackerIsRight: true,
      attackerPos: [520, 0, 0],
    });
    airMob.tick(0.016, [520, 0, 0], [seg], bounds);
    assert.ok(
      airMob.pos[1] > yBeforeAirHit - 15,
      `Airborne hit snapped mob to floor! yBefore=${yBeforeAirHit.toFixed(1)}, yAfter=${airMob.pos[1].toFixed(1)}`
    );

    // 3. Live Three.js DungeonMobVisualManager test:
    //    (a) Bip01 root-motion lock clamps +220cm/+1640cm KAC jumps to <= 14cm XZ!
    //    (b) Death smoothly dissolves opacity 1.0 -> mid -> 0.0 + shrinks shadow + fires 1 dissolve burst!
    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(45, 16 / 9, 0.1, 200);
    const globals = createShaderGlobals();
    const mgr = new DungeonMobVisualManager(scene, globals, 4, 0.01);

    const protoScene = new THREE.Group();
    const rootScale = new THREE.Group();
    rootScale.name = "Elsword_Root";
    rootScale.scale.setScalar(0.01);
    const bip01 = new THREE.Object3D();
    bip01.name = "Bip01";
    bip01.position.set(0, 86, 0);
    const mesh = new THREE.Mesh(
      new THREE.BoxGeometry(40, 80, 40),
      new THREE.MeshStandardMaterial({ color: 0xffffff })
    );
    mesh.name = "MobBody";
    bip01.add(mesh);
    rootScale.add(bip01);
    protoScene.add(rootScale);

    // Extreme KAC root-motion clip mimicking Banthus Dying (+1845cm X, +1642cm Y)
    const dyingClip = new THREE.AnimationClip("Dying", 1.2, [
      new THREE.VectorKeyframeTrack("Bip01.position", [0, 0.5, 1.2], [0, 86, 0, 950, 900, 40, 1845, 1728, 57]),
    ]);
    const dmgClip = new THREE.AnimationClip("DamageDownFront", 1.0, [
      new THREE.VectorKeyframeTrack("Bip01.position", [0, 0.5, 1.0], [0, 86, 0, 220, 40, 25, 220, 32, 25]),
    ]);
    mgr.registerPrototypeForTests("dungeons/mobs/test_banthus.glb", protoScene, [dmgClip, dyingClip]);

    const makePose = (overrides = {}) => ({
      uid: 777,
      npcId: 5,
      name: "Banthus",
      classType: "NCT_MONSTER",
      level: 5,
      pos: [1000, 0, 0],
      tangent: [1, 0, 0],
      isRight: false,
      onGround: true,
      aiState: "hitstun",
      animClip: "DamageDownFront",
      animLoop: false,
      animTime: 0.45,
      actionSeq: 2,
      hp: 500,
      maxHp: 1000,
      alive: true,
      active: true,
      isBoss: true,
      isSubBoss: false,
      bossHpLines: 1,
      showGage: true,
      keyCode: 0,
      superArmor: false,
      invulnerable: false,
      hitFlashSecs: 0.12,
      kdGauge: 20,
      unitScale: 1.0,
      unitWidth: 90,
      unitHeight: 170,
      glbPath: "dungeons/mobs/test_banthus.glb",
      attackActive: false,
      hurtSpheres: [],
      activeAttackSpheres: [],
      activeAttackLines: [],
      ...overrides,
    });

    await mgr.syncSubStageMobs([makePose()], {});

    // Step through extreme +220cm DamageDownFront root motion -> Bip01 XZ MUST stay clamped <= 14.01cm!
    mgr.update({
      mobs: [makePose({ animClip: "DamageDownFront", animTime: 0.5 })],
      projectiles: [],
      drops: [],
      activeCurtainLines: [],
      segments: [],
      exitPortalPos: null,
      dt: 0.5,
      camera,
    });
    const hitDiag = mgr.getMountedRigDiagnostics(777);
    assert.ok(hitDiag && hitDiag.visible, "Alive mob rig must be visible");
    assert.ok(
      hitDiag.rootBoneMaxDeltaXZ <= 14.05,
      `Bip01 XZ root-motion escaped clamp (${hitDiag.rootBoneMaxDeltaXZ.toFixed(1)}cm) — visual teleport!`
    );
    assert.equal(hitDiag.opacity, 1.0);

    // Kill mob and step through smooth dissolve timeline (0.10s -> 0.40s -> 0.75s -> 1.05s -> 1.25s)
    let dissolveBursts = 0;
    const stepDead = (animTime, dt) => {
      mgr.update({
        mobs: [
          makePose({
            alive: false,
            hp: 0,
            aiState: "dead",
            animClip: "Dying",
            animTime,
            actionSeq: 3,
            hitFlashSecs: 0,
          }),
        ],
        projectiles: [],
        drops: [],
        activeCurtainLines: [],
        segments: [],
        exitPortalPos: null,
        dt,
        camera,
        onMobDissolve: () => {
          dissolveBursts += 1;
        },
      });
      return mgr.getMountedRigDiagnostics(777);
    };

    const dHold = stepDead(0.25, 0.25);
    assert.equal(dHold.visible, true);
    assert.equal(dHold.opacity, 1.0, "During initial collapse hold (0..0.42s), opacity remains 1.0");
    assert.ok(dHold.rootBoneMaxDeltaXZ <= 14.05, "Even +1845cm Dying clip must stay clamped <= 14cm XZ!");
    assert.equal(dissolveBursts, 0);

    const dMid = stepDead(0.75, 0.5);
    assert.equal(dMid.visible, true);
    assert.ok(dMid.opacity > 0.35 && dMid.opacity < 0.92, `Expected smooth mid-dissolve opacity, got ${dMid.opacity}`);
    assert.ok(dMid.dissolveGlow > 0.3, `Expected luminous dissolve glow at mid-fade, got ${dMid.dissolveGlow}`);
    assert.ok(dMid.shadowScale < dHold.shadowScale, "Contact shadow must shrink smoothly during death dissolve");
    assert.equal(dissolveBursts, 1, "Astral dissolve burst must fire once at dissolve onset");

    const dLate = stepDead(1.08, 0.33);
    assert.equal(dLate.visible, true);
    assert.ok(dLate.opacity > 0.01 && dLate.opacity < dMid.opacity, `Expected monotonic fade-out, got ${dLate.opacity}`);
    assert.equal(dissolveBursts, 1);

    const dSettled = stepDead(1.25, 0.17);
    assert.equal(dSettled.settledDead, true);
    assert.equal(dSettled.visible, false);
    assert.equal(dSettled.opacity, 0);
    assert.equal(dSettled.shadowVisible, false);

    // 4. Static anti-regression checks for zero per-frame layout reflows in HUD & renderer
    const statusSrc = fs.readFileSync(path.resolve(__dirname, "../src/hud/widgets/statusPlateWidget.ts"), "utf8");
    assert.equal(/\.offsetWidth\b/.test(statusSrc), false, "StatusPlateWidget must NOT call forced-reflow .offsetWidth");
    assert.ok(statusSrc.includes("lastBeadLitCount"), "StatusPlateWidget must dirty-check Astral Core gem SVG URIs");

    const hotbarSrc = fs.readFileSync(path.resolve(__dirname, "../src/hud/widgets/hotbarWidgets.ts"), "utf8");
    assert.ok(hotbarSrc.includes("skillCdEls"), "SkillHotbarWidget must cache .skill-cd elements instead of querySelector every frame");

    const rendererSrc = fs.readFileSync(path.resolve(__dirname, "../src/scene/renderer.ts"), "utf8");
    assert.ok(rendererSrc.includes("cachedCanvasRect"), "ElswordRenderer must cache canvas rect instead of calling getBoundingClientRect() twice every frame");
  } finally {
    if (!origDocument) {
      delete globalThis.document;
    }
  }

  // 5. Strict in-dungeon menu/modal lock + large ceremonial Dungeon Clear Modal invariants
  const { WindowManagerWidget } = await import("../src/hud/widgets/utilityWidgets.ts");
  const wm = new WindowManagerWidget();
  wm["ctx"] = { bus: { emit: () => {} }, callbacks: {}, getInventory: () => null };
  wm.toggleWindow("win-bag");
  assert.equal(wm.getOpenWindowId(), "win-bag");
  wm.setAllWindowsLocked(true);
  assert.equal(wm.getOpenWindowId(), null, "Locking windows on dungeon entry must close open inventory immediately");
  for (const blocked of [
    "win-bag",
    "win-worlds",
    "win-dungeons",
    "win-shop",
    "win-skill",
    "win-guild",
    "win-companions",
    "win-sparring",
    "win-pvp",
    "win-hub",
    "win-help",
  ]) {
    wm.toggleWindow(blocked);
    assert.equal(wm.getOpenWindowId(), null, `Window '${blocked}' must stay strictly blocked inside dungeons`);
  }
  wm.setAllWindowsLocked(false);
  wm.toggleWindow("win-bag");
  assert.equal(wm.getOpenWindowId(), "win-bag", "Unlocking after dungeon exit restores normal window access");

  const cssSrc = fs.readFileSync(path.resolve(__dirname, "../src/ui/elswordHud.css"), "utf8");
  assert.match(
    cssSrc,
    /body\.dungeon-active\s+#mob-top-actions[\s\S]*?body\.dungeon-active\s+\.el-window[\s\S]*?display:\s*none\s*!important/,
    "body.dungeon-active must hide top-right menus, minimap, atmosphere popover, and modal windows"
  );
  assert.match(
    cssSrc,
    /\.dg-clear-card\.dg-clear-minimal[\s\S]*?width:\s*min\(360px,\s*90vw\)/,
    "Dungeon Clear modal must be compressed to a minimal compact card (<= 360px)"
  );

  const uiSrc = fs.readFileSync(path.resolve(__dirname, "../src/ui/dungeonUi.ts"), "utf8");
  assert.ok(uiSrc.includes("dg-clear-minimal"), "DungeonController must render compressed minimal clear modal");
  assert.ok(uiSrc.includes("dg-rank-medallion"), "DungeonController must render rank medallion");
  assert.ok(uiSrc.includes("data-dg-replay") && uiSrc.includes("data-dg-leave"), "DungeonController must render Re-Run and Return to Village buttons");
  assert.equal(uiSrc.includes("dg-chest-section"), false, "Minimal dungeon clear modal must omit chest picker bloat");
  assert.equal(uiSrc.includes("COMBAT EVALUATION"), false, "Minimal dungeon clear modal must omit evaluation grid bloat");
});

test("AAA Anime Gacha Dungeon Campaign Atlas: all 10 painted WebP maps exist on disk, landmark alignment & pedagogical wayfinder", async () => {
  const {
    DUNGEON_CONTINENT_MAP_ART_URL,
    getAllDungeonRegionPlacements,
    buildDungeonRegionNodeLayout,
    resolveRecommendedNextDungeon,
  } = await import("../src/dungeons/dungeonWorldMapLayout.ts");

  const webPublic = path.resolve(__dirname, "../public");
  const allPlacements = getAllDungeonRegionPlacements();
  assert.equal(allPlacements.length, 9);

  // 1. Verify Continental Atlas WebP + all 9 Region Campaign WebPs exist as valid non-trivial WebP files!
  const expectedUrls = [DUNGEON_CONTINENT_MAP_ART_URL, ...allPlacements.map((p) => p.mapArtUrl)];
  assert.equal(new Set(expectedUrls).size, 10, "Must have 1 continental map + 9 unique region paintings");
  for (const url of expectedUrls) {
    const filePath = path.join(webPublic, url.replace(/^\//, ""));
    assert.ok(fs.existsSync(filePath), `Missing painted dungeon map WebP: ${url}`);
    const buf = fs.readFileSync(filePath);
    assert.ok(buf.byteLength > 40_000, `Painted map WebP too small: ${url} (${buf.byteLength}B)`);
    assert.equal(buf.subarray(0, 4).toString("ascii"), "RIFF", `${url} must have RIFF header`);
    assert.equal(buf.subarray(8, 12).toString("ascii"), "WEBP", `${url} must be valid WEBP`);
  }

  // 2. Verify pedagogical wayfinder & gacha stage codes (`1-1`, `1-2`, `...-EX`) across all 49 dungeons
  const manifest = loadJson("dungeons_manifest.json");
  const rec0 = resolveRecommendedNextDungeon(manifest.dungeons, {});
  assert.ok(rec0 && rec0.region === "Ruben", "Fresh campaign must point NEXT beacon at Ruben first dungeon");

  const fakeClears = { [rec0.slug]: { slug: rec0.slug, bestRank: "SS", fastestSecs: 45, clears: 1 } };
  const rec1 = resolveRecommendedNextDungeon(manifest.dungeons, fakeClears);
  assert.ok(rec1 && rec1.slug !== rec0.slug, "Clearing first dungeon must advance NEXT frontier beacon");

  for (const reg of manifest.regions) {
    const inReg = manifest.dungeons.filter((d) => d.region === reg);
    const { nodes } = buildDungeonRegionNodeLayout(inReg);
    assert.equal(nodes.length, inReg.length);
    for (const n of nodes) {
      assert.match(n.stageCode, /^(?:\d+|EX)-(?:\d+|EX\d*)$/, `Invalid stage code '${n.stageCode}' for ${n.entry.slug}`);
    }
  }

  // 3. Verify DungeonController UI uses painted art, 3-step wayfinder & keeps queue drawer lean
  const uiSrc = fs.readFileSync(path.resolve(__dirname, "../src/ui/dungeonUi.ts"), "utf8");
  assert.ok(uiSrc.includes("DUNGEON_CONTINENT_MAP_ART_URL"), "Must render painted continental map");
  assert.ok(uiSrc.includes("dg-wayfinder"), "Must render 3-step Realm -> Stage -> Deploy wayfinder");
  assert.ok(uiSrc.includes("dg-chapter-cartouche"), "Must render gacha chapter cartouche banner");
  assert.equal(uiSrc.includes("dg-stats-grid"), false, "Queue drawer must omit excess stats grid");
  assert.equal(uiSrc.includes("TACTICAL CONDITIONS"), false, "Queue drawer must omit tactical conditions bloat");
  assert.equal(uiSrc.includes("EXPECTED VICTORY SPOILS"), false, "Queue drawer must omit expected spoils bloat");
  assert.equal(uiSrc.includes("dg-record-bar"), false, "Queue drawer must omit clear record bloat");
  assert.equal(uiSrc.includes("Factory: <b>"), false, "Must NOT leak internal 'Factory:' jargon to players");
});
