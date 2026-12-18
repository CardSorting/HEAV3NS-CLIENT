/**
 * Automated Node unit tests for Swappable Hero & Class Idle Poses (`web/src/poses/`):
 *   - Real extracted `pose_manifest.json` + 15 Animation-Only GLBs across all 8 heroes
 *   - Open/Closed `HeroPoseFactory` active-class prioritization, slash commands, & custom pose registration
 *   - `IdlePoseController` 4-mode state machine (3-phase `/sit`, `oneshot_hold`, instant movement/PvP yield,
 *     weapon hiding, lazy pack deduplication, Studio -> Village Idle promotion, & localStorage persistence)
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import * as THREE from "three";
import { createDefaultHeroPoseFactory } from "../src/poses/poseFactory.ts";
import { IdlePoseController } from "../src/poses/idlePoseController.ts";
import { buildCuratedRadialPages, computeRadialArcLayout } from "../src/ui/posePickerUi.ts";

const ASSETS_DIR = path.resolve(import.meta.dirname, "../../staging/assets");
const POSE_MANIFEST = JSON.parse(
  fs.readFileSync(path.join(ASSETS_DIR, "poses/pose_manifest.json"), "utf8")
);
const ALL_HEROES = ["elsword", "aisha", "rena", "raven", "eve", "chung", "ara", "elesis"];

function createMemoryStorage() {
  const map = new Map();
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => map.set(k, String(v)),
  };
}

test("pose_manifest.json covers all 8 heroes with 180+ verified poses and Animation-Only GLBs on disk", () => {
  assert.equal(POSE_MANIFEST.schema_version, 1);
  assert.equal(POSE_MANIFEST.hero_count, 8);
  assert.ok(POSE_MANIFEST.total_poses >= 180, `Expected >= 180 poses, got ${POSE_MANIFEST.total_poses}`);

  for (const h of ALL_HEROES) {
    const entry = POSE_MANIFEST.heroes[h];
    assert.ok(entry, `Missing pose manifest entry for ${h}`);
    assert.ok(entry.poses.length >= 18, `Expected >= 18 poses for ${h}, got ${entry.poses.length}`);
    assert.ok(entry.corePackPath && fs.existsSync(path.join(ASSETS_DIR, entry.corePackPath)));

    // Verify Core Animation-Only GLB header has 0 meshes, 0 images, 0 skins
    const raw = fs.readFileSync(path.join(ASSETS_DIR, entry.corePackPath));
    assert.equal(raw.subarray(0, 4).toString("ascii"), "glTF");
    const jlen = raw.readUInt32LE(12);
    const gltf = JSON.parse(raw.subarray(20, 20 + jlen).toString("utf8"));
    assert.equal(gltf.meshes?.length ?? 0, 0, `${h} core pose GLB must be animation-only (0 meshes)`);
    assert.equal(gltf.images?.length ?? 0, 0, `${h} core pose GLB must be animation-only (0 textures)`);
    assert.equal(gltf.skins?.length ?? 0, 0, `${h} core pose GLB must be animation-only (0 skins)`);
    assert.ok((gltf.animations?.length ?? 0) >= 15, `${h} core pose GLB must contain >= 15 animation clips`);
  }
});

test("HeroPoseFactory prioritizes active 2nd-job class stances, resolves slash commands, and supports custom poses", () => {
  const factory = createDefaultHeroPoseFactory().loadManifest(POSE_MANIFEST);

  const elsPoses = factory.getPosesForHero("elsword", "lord_knight", "all");
  assert.ok(elsPoses.length >= 20);
  assert.equal(elsPoses[0].classId, "lord_knight", "Active 2nd-job class stance must be pinned first");
  assert.equal(elsPoses[0].category, "class_stance");

  const elesisPoses = factory.getPosesForHero("elesis", "blazing_heart", "all");
  assert.equal(elesisPoses[0].classId, "blazing_heart");

  // Slash command resolution
  const sit = factory.resolveSlashCommand("elsword", "/sit");
  assert.ok(sit && sit !== "stand" && sit.playbackMode === "intro_loop_exit");
  assert.equal(factory.resolveSlashCommand("elsword", "/stand"), "stand");
  const hello = factory.resolveSlashCommand("aisha", "/greetings");
  assert.ok(hello && hello !== "stand" && hello.id === "aisha_hello");

  // Open/Closed custom pose registration
  factory.registerCustomPose("elsword", {
    id: "elsword_custom_throne",
    heroId: "elsword",
    classId: "lord_knight",
    classBadge: "Custom",
    category: "idle",
    label: "Throne Rest",
    icon: "👑",
    clipName: "Wait2",
    pack: "builtin",
    playbackMode: "seamless_loop",
    hideWeapon: true,
    lockRootXZ: false,
    durationSec: 2.0,
    xzDriftCm: 0,
  });
  assert.equal(factory.getPoseById("elsword_custom_throne")?.label, "Throne Rest");
});

test("IdlePoseController enforces 3-phase /sit, weapon hiding, movement/PvP yield, lazy deduplication, and persistence", async () => {
  const storage = createMemoryStorage();
  const fetchedUrls = [];
  const fakeClipLoader = async (url) => {
    fetchedUrls.push(url);
    return [
      new THREE.AnimationClip("Pose_elsword_lk_wait", 4.0, []),
      new THREE.AnimationClip("Pose_elsword_sit_Intro", 0.47, []),
      new THREE.AnimationClip("Pose_elsword_sit", 1.33, []),
      new THREE.AnimationClip("Pose_elsword_sit_Exit", 0.6, []),
      new THREE.AnimationClip("Pose_elsword_lk_win", 3.33, []),
    ];
  };

  const ctrl = new IdlePoseController(createDefaultHeroPoseFactory(), {
    baseUrl: "/staging/assets",
    storage,
    clipLoader: fakeClipLoader,
  });
  ctrl.setManifestDirect(POSE_MANIFEST);
  ctrl.setActiveHeroAndClass("elsword", "lord_knight");

  // 1. Select Lord Knight Stance in Cash Shop Studio -> lazy-loads Core pack ONCE
  await ctrl.selectPose("elsword_lk_wait", "studio");
  await ctrl.ensurePackLoaded("elsword", "core"); // second call must hit cache!
  assert.equal(fetchedUrls.length, 1, "Core pose pack must be fetched strictly ONCE per hero");

  const dStudio = ctrl.tick(0.016, { mode: "studio", isPlayerIdleGrounded: true });
  assert.equal(dStudio.clipName, "Pose_elsword_lk_wait");
  assert.equal(dStudio.loop, true);
  assert.equal(dStudio.hideWeapon, false);

  // 2. Promote Studio pose to persistent Village & Lobby idle + verify persistence across fresh instance
  assert.equal(ctrl.equipStudioPoseAsIdle(), true);
  const ctrlReloaded = new IdlePoseController(createDefaultHeroPoseFactory(), {
    baseUrl: "/staging/assets",
    storage,
    clipLoader: fakeClipLoader,
  });
  ctrlReloaded.setManifestDirect(POSE_MANIFEST);
  ctrlReloaded.setActiveHeroAndClass("elsword", "lord_knight");
  assert.equal(ctrlReloaded.getEquippedIdlePose()?.id, "elsword_lk_wait");

  // 3. 3-Phase `/sit` State Machine (`Intro` -> `Loop` -> `Exit`) with automatic weapon hiding!
  const okSit = await ctrl.triggerSlashCommand("/sit", "village");
  assert.equal(okSit, true);
  const dSitIntro = ctrl.tick(0.016, { mode: "village", isPlayerIdleGrounded: true });
  assert.equal(dSitIntro.clipName, "Pose_elsword_sit_Intro");
  assert.equal(dSitIntro.loop, false);
  assert.equal(dSitIntro.hideWeapon, true, "Weapons must hide while seated");

  // Advance until intro finishes -> transitions smoothly into looping SitWait
  const dSitLoop = ctrl.tick(0.5, { mode: "village", isPlayerIdleGrounded: true, activeClipFinished: true });
  assert.equal(dSitLoop.clipName, "Pose_elsword_sit");
  assert.equal(dSitLoop.loop, true);
  assert.equal(dSitLoop.hideWeapon, true);

  // `/stand` triggers Exit clip then returns smoothly to saved Lord Knight Stance!
  await ctrl.triggerSlashCommand("/stand", "village");
  const dSitExit = ctrl.tick(0.016, { mode: "village", isPlayerIdleGrounded: true });
  assert.equal(dSitExit.clipName, "Pose_elsword_sit_Exit");
  assert.equal(dSitExit.loop, false);
  const dBackToIdle = ctrl.tick(0.65, { mode: "village", isPlayerIdleGrounded: true, activeClipFinished: true });
  assert.equal(dBackToIdle.clipName, "Pose_elsword_lk_wait");
  assert.equal(dBackToIdle.hideWeapon, false, "Weapons must immediately reappear after standing up");

  // 4. Instant movement yield in Village & strict suppression during PvP Arena combat
  const dMoving = ctrl.tick(0.016, { mode: "village", isPlayerIdleGrounded: false });
  assert.equal(dMoving.clipName, null, "Movement/attack must immediately cancel idle pose");
  assert.equal(dMoving.hideWeapon, false);

  const dPvp = ctrl.tick(0.016, { mode: "pvp", isPlayerIdleGrounded: true });
  assert.equal(dPvp.clipName, null, "Active PvP combat must suppress custom idle poses");
  assert.equal(dPvp.hideWeapon, false);
});

test("computeRadialArcLayout enforces strict viewport containment, silhouette clearance, and wide overhead half-circle geometry", () => {
  const scenarios = [
    {
      name: "Desktop Village",
      vw: 1440,
      vh: 860,
      ax: 800,
      ay: 472,
      r: 162,
      orb: 64,
      bounds: undefined,
      heroHeadBox: { left: 762, right: 838, top: 445, bottom: 595 },
    },
    {
      name: "Desktop Studio (Drawer at x=880)",
      vw: 1440,
      vh: 860,
      ax: 440,
      ay: 407,
      r: 280,
      orb: 64,
      bounds: { left: 74, right: 866, top: 72, bottom: 840 },
      heroHeadBox: { left: 370, right: 510, top: 185, bottom: 540 },
    },
    {
      name: "Mobile Portrait Village",
      vw: 390,
      vh: 844,
      ax: 195,
      ay: 392,
      r: 134,
      orb: 56,
      bounds: undefined,
      heroHeadBox: { left: 162, right: 228, top: 366, bottom: 506 },
    },
    {
      name: "Mobile Studio Top Runway",
      vw: 390,
      vh: 844,
      ax: 195,
      ay: 206,
      r: 132,
      orb: 56,
      bounds: { left: 8, right: 382, top: 54, bottom: 320 },
      heroHeadBox: undefined,
    },
    { name: "Extreme Top-Left Edge", vw: 390, vh: 844, ax: 15, ay: 25, r: 124, orb: 56, bounds: undefined, heroHeadBox: undefined },
  ];

  for (const s of scenarios) {
    const layout = computeRadialArcLayout(5, s.ax, s.ay, s.r, s.vw, s.vh, s.orb, s.bounds);
    assert.equal(layout.orbs.length, 5, `${s.name}: expected 5 airy orbs`);
    const half = s.orb * 0.5;
    const minL = s.bounds?.left ?? 8;
    const maxR = s.bounds?.right ?? s.vw - 8;
    const minT = s.bounds?.top ?? 8;
    const maxB = s.bounds?.bottom ?? s.vh - 8;

    for (const o of layout.orbs) {
      assert.ok(o.x - half >= minL - 0.5, `${s.name}: orb ${o.index} clipped left (${o.x - half} < ${minL})`);
      assert.ok(o.x + half <= maxR + 0.5, `${s.name}: orb ${o.index} clipped right (${o.x + half} > ${maxR})`);
      assert.ok(o.y - half >= minT - 0.5, `${s.name}: orb ${o.index} clipped top (${o.y - half} < ${minT})`);
      assert.ok(o.y + half <= maxB + 0.5, `${s.name}: orb ${o.index} clipped bottom (${o.y + half} > ${maxB})`);
      if (s.heroHeadBox) {
        const hb = s.heroHeadBox;
        const overlapsHero =
          o.x + half > hb.left && o.x - half < hb.right && o.y + half > hb.top && o.y - half < hb.bottom;
        assert.equal(
          overlapsHero,
          false,
          `${s.name}: orb ${o.index} (${o.x.toFixed(1)},${o.y.toFixed(1)}) must not cover hero silhouette`
        );
      }
    }
    // Verify wing chevrons stay inside bounds AND outside the character's center body
    for (const w of [layout.prevBtn, layout.nextBtn, layout.pinBtn]) {
      assert.ok(w.x >= minL && w.x <= maxR, `${s.name}: wing button X out of bounds`);
      assert.ok(w.y >= minT && w.y <= maxB, `${s.name}: wing button Y out of bounds`);
    }
    assert.ok(
      layout.prevBtn.x < layout.centerX - 30 && layout.nextBtn.x > layout.centerX + 30,
      `${s.name}: wing chevrons must flank outside character body`
    );
    // Verify left-to-right monotonic ordering, wide airy gap, & crown orb highest
    for (let i = 1; i < layout.orbs.length; i++) {
      assert.ok(
        layout.orbs[i].x > layout.orbs[i - 1].x,
        `${s.name}: orb ${i} x (${layout.orbs[i].x}) must exceed orb ${i - 1} x (${layout.orbs[i - 1].x})`
      );
      const dist = Math.hypot(
        layout.orbs[i].x - layout.orbs[i - 1].x,
        layout.orbs[i].y - layout.orbs[i - 1].y
      );
      assert.ok(dist >= s.orb + 14, `${s.name}: adjacent orbs ${i - 1}&${i} too close (dist=${dist.toFixed(1)} < ${s.orb + 14})`);
    }
    assert.ok(
      layout.orbs[2].y < layout.orbs[0].y && layout.orbs[2].y < layout.orbs[4].y,
      `${s.name}: center orb must crown the upper semicircle`
    );
  }
});

test("buildCuratedRadialPages places 5 iconic distinct poses on Page 1 (👑 Class Stance first) and covers 100% of hero poses", () => {
  const factory = createDefaultHeroPoseFactory().loadManifest(POSE_MANIFEST);
  for (const h of ALL_HEROES) {
    const entry = factory.getHeroEntry(h);
    const allPoses = factory.getPosesForHero(h, entry?.activeClassId, "all");
    const pages = buildCuratedRadialPages(allPoses, entry?.activeClassId, 5);
    assert.ok(pages.length >= 3, `${h}: expected >= 3 radial pages`);
    assert.equal(pages[0].length, 5, `${h}: Page 1 must have 5 curated orbs`);
    assert.equal(pages[0][0].category, "class_stance", `${h}: first orb must be a class stance`);
    assert.ok(!pages[0][0].id.endsWith("_ready"), `${h}: first orb should be class idle stance (not _ready)`);
    assert.ok(
      pages[0].some((p) => p.playbackMode === "intro_loop_exit"),
      `${h}: Page 1 must include Sit & Rest`
    );
    const flattened = pages.flat();
    assert.equal(flattened.length, allPoses.length, `${h}: all hero poses must be reachable across radial pages`);
    assert.equal(new Set(flattened.map((p) => p.id)).size, allPoses.length, `${h}: zero duplicate poses across pages`);
  }
});
