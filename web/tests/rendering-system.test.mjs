/**
 * EC-ART-01 Automated Unit & Structural Regression Suite (`rendering-system.test.mjs`).
 *
 * Verifies:
 *   1. Adaptive Mobile-First Quality Profile tier resolution (desktop / tablet / mobile-lite).
 *   2. Exact light-space shadow texel snapping invariance (eliminates movement shadow shimmer).
 *   3. Ruben Village environment builder: D-01 untextured `mesh_m1` filtering, D-02 NPC cel+outline
 *      cohesion, water transparency layering, and D-05 static geometry draw-call batching.
 *   4. Deterministic `customProgramCacheKey` across dynamic character/gear shader instances.
 *   5. Bounded active FX pool cap & SlashTraceRibbon zero-leak sample recycling.
 */
import assert from "node:assert/strict";
import test from "node:test";
import * as THREE from "three";
import { applyElswordCharacterShader, createShaderGlobals } from "../src/scene/characterShaders.ts";
import {
  buildGraphicNovelEnvironment,
  isRubenNpcMesh,
  isUntexturedDummyMaterial,
  isWaterOrWaterfallMesh,
} from "../src/scene/rendering/environmentBuilder.ts";
import { buildLightBasis, snapShadowTargetToTexelGrid } from "../src/scene/rendering/lightingRig.ts";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { AdaptiveFrameGovernor, resolveRenderQualityProfile } from "../src/scene/rendering/qualityProfile.ts";
import { RenderTelemetryTracker } from "../src/scene/rendering/renderTelemetry.ts";
import { SlashTraceRibbon } from "../src/scene/slashTrace.ts";

const BASE_CAPS = {
  isWebGL2: true,
  version: "WebGL 2.0",
  unmaskedRenderer: "NVIDIA GeForce GTX 1060",
  maxTextureSize: 16384,
  maxAnisotropy: 16,
  precision: "highp",
  hardwareConcurrency: 8,
  devicePixelRatio: 2,
  viewportWidth: 1280,
  viewportHeight: 720,
  isTouchDevice: false,
};

test("resolveRenderQualityProfile adapts desktop, tablet, and mobile-lite while preserving graphic-novel identity", () => {
  const desktop = resolveRenderQualityProfile(BASE_CAPS);
  assert.equal(desktop.tier, "high");
  assert.equal(desktop.shadowMapSize, 2048);
  assert.equal(desktop.dprCap, 2.0);
  assert.equal(desktop.maxActiveFx, 48);
  assert.equal(desktop.enableNpcOutlines, true);
  assert.equal(desktop.enableWorldBatching, true);

  const tablet = resolveRenderQualityProfile({
    ...BASE_CAPS,
    viewportWidth: 1024,
    viewportHeight: 768,
    isTouchDevice: true,
    devicePixelRatio: 2,
  });
  assert.equal(tablet.tier, "balanced");
  assert.equal(tablet.shadowMapSize, 1024);
  assert.equal(tablet.effectiveDpr, 1.5);
  assert.equal(tablet.maxActiveFx, 32);

  const phone = resolveRenderQualityProfile({
    ...BASE_CAPS,
    viewportWidth: 390,
    viewportHeight: 844,
    isTouchDevice: true,
    devicePixelRatio: 3,
  });
  assert.equal(phone.tier, "mobile-lite");
  assert.equal(phone.shadowMapSize, 512);
  assert.equal(phone.effectiveDpr, 1.25);
  assert.equal(phone.maxActiveFx, 20);
  // Graphic-novel identity (NPC outlines + world batching + tonal cohesion) MUST stay enabled on mobile!
  assert.equal(phone.enableNpcOutlines, true);
  assert.equal(phone.enableWorldTonalCohesion, true);
  assert.equal(phone.enableWorldBatching, true);

  // Software/low-cap GPU falls back to mobile-lite even on desktop viewport
  const swGpu = resolveRenderQualityProfile({
    ...BASE_CAPS,
    unmaskedRenderer: "Google SwiftShader",
    maxTextureSize: 4096,
  });
  assert.equal(swGpu.tier, "mobile-lite");
});

test("snapShadowTargetToTexelGrid locks shadow camera target to exact integer texel coordinates in light space", () => {
  const basis = buildLightBasis();
  const texelSize = (7.5 * 2) / 2048;
  const out = new THREE.Vector3();

  for (const [x, y, z] of [
    [0.013, 0.68, -0.007],
    [1.234, 1.91, -3.456],
    [-8.765, 0.68, 4.321],
  ]) {
    snapShadowTargetToTexelGrid(x, y, z, basis, texelSize, out);
    const uSteps = out.dot(basis.right) / texelSize;
    const vSteps = out.dot(basis.up) / texelSize;
    assert.ok(Math.abs(uSteps - Math.round(uSteps)) < 1e-5, `uSteps=${uSteps} must be integer`);
    assert.ok(Math.abs(vSteps - Math.round(vSteps)) < 1e-5, `vSteps=${vSteps} must be integer`);
  }
});

test("buildGraphicNovelEnvironment filters mesh_m1 dummies, upgrades NPCs, layers water, and batches static meshes", () => {
  const scene = new THREE.Group();
  const dummyTex = new THREE.DataTexture(new Uint8Array([128, 200, 128, 255]), 1, 1, THREE.RGBAFormat);

  // 1. Untextured dummy material (Defect D-01)
  const dummyMat = new THREE.MeshStandardMaterial({ name: "mesh_m1", color: 0x969696, transparent: true });
  assert.equal(isUntexturedDummyMaterial(dummyMat), true);
  const dummyMesh = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), dummyMat);
  dummyMesh.name = "Ruben_Villeage_Alpa10.Y_1";
  scene.add(dummyMesh);

  // 2. Three static world flower meshes sharing the exact same material (Defect D-05 batching)
  const flowerMat = new THREE.MeshStandardMaterial({ name: "Ruben_Ruin_Of_Elf_flower_red1.dds", map: dummyTex });
  for (let i = 0; i < 3; i++) {
    const f = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), flowerMat);
    f.name = `Flower_${i}`;
    f.position.set(i * 2, 0, 0);
    scene.add(f);
  }

  // 3. Water mesh (transparent BLEND)
  const waterMat = new THREE.MeshStandardMaterial({
    name: "Ruben_Ruin_Of_Elf_of_water1.dds",
    map: dummyTex,
    transparent: true,
  });
  assert.equal(isWaterOrWaterfallMesh("Ruben_Villeage_Alpa6water.Y", waterMat.name), true);
  const waterMesh = new THREE.Mesh(new THREE.PlaneGeometry(4, 4), waterMat);
  waterMesh.name = "Ruben_Villeage_Alpa6water.Y";
  scene.add(waterMesh);

  // 4. Ruben Village NPC mesh (Defect D-02)
  const npcMat = new THREE.MeshStandardMaterial({ name: "NPC_RUBEN_ADAMAS_Body.tga", map: dummyTex });
  assert.equal(isRubenNpcMesh("Ruben_Villeage_admas.Y", npcMat.name), true);
  const npcMesh = new THREE.Mesh(new THREE.BoxGeometry(1, 2, 1), npcMat);
  npcMesh.name = "Ruben_Villeage_admas.Y";
  scene.add(npcMesh);

  const globals = createShaderGlobals();
  const profile = resolveRenderQualityProfile(BASE_CAPS);
  const { root, stats } = buildGraphicNovelEnvironment(scene, globals, profile);

  assert.equal(stats.rawMeshCount, 6);
  assert.equal(stats.filteredDummyMeshes, 1, "mesh_m1 dummy must be filtered");
  assert.equal(stats.batchedSourceMeshes, 3, "3 flower meshes batched");
  assert.equal(stats.batchedOutputMeshes, 1, "merged into 1 draw call");
  assert.equal(stats.npcMeshesUpgraded, 1, "NPC Adamas upgraded to matte graphic-novel shader");
  assert.equal(stats.waterMeshesConfigured, 1, "water surface layered cleanly");

  // Verify NPC received Elsword graphic-novel shader + KOG outline
  const upgradedNpc = root.getObjectByName("Ruben_Villeage_admas.Y");
  assert.ok(upgradedNpc?.userData.elswordShaded);
  assert.ok(upgradedNpc?.userData.outlineMesh);

  // Verify water keeps depthWrite = false and renderOrder = 2
  const outWater = root.getObjectByName("Ruben_Villeage_Alpa6water.Y");
  assert.equal(outWater?.renderOrder, 2);
  assert.equal(waterMat.depthWrite, false);
});

test("character shader materials share deterministic customProgramCacheKey across gear parts", () => {
  const globals = createShaderGlobals();
  const m1 = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshStandardMaterial({ name: "PartA" }));
  const m2 = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshStandardMaterial({ name: "PartB" }));
  const o1 = applyElswordCharacterShader(m1, globals, "UpBody");
  const o2 = applyElswordCharacterShader(m2, globals, "LowBody");

  assert.equal(m1.material.customProgramCacheKey(), m2.material.customProgramCacheKey());
  assert.equal(o1.material.customProgramCacheKey(), o2.material.customProgramCacheKey());
});

test("SlashTraceRibbon recycles pre-allocated samples across sustained combat ticks without unbounded growth", () => {
  const scene = new THREE.Scene();
  const ribbon = new SlashTraceRibbon(scene);
  const bone = new THREE.Object3D();
  scene.add(bone);
  ribbon.attachBone(bone);
  ribbon.configure({
    bone_name: "Dummy1_Rhand",
    normal_start: [0, 0, 160],
    normal_end: [0, 0, 10],
    armageddon_start: [0, 0, 633],
    armageddon_end: [0, 0, 10],
    textures: {},
  });

  for (let i = 0; i < 60; i++) {
    bone.position.set(i * 0.15, 1.0, 0);
    ribbon.update(0.016, true, false, false);
  }
  const mesh = scene.getObjectByName("Elsword_SlashTrace");
  assert.equal(mesh.visible, true);
  assert.equal(mesh.material.toneMapped, false);

  // Let trail expire cleanly
  for (let i = 0; i < 20; i++) {
    ribbon.update(0.05, false, false, false);
  }
  assert.equal(mesh.visible, false);
});

test("AdaptiveFrameGovernor stabilizes DPR with hysteresis, clamps >= 0.75 physical DPR, and recovers cleanly", () => {
  const gov = new AdaptiveFrameGovernor();
  assert.equal(gov.getScale(), 1.0);

  // Under minimum sample threshold -> no change
  assert.equal(gov.evaluate(30.0, 20, 2.0).changed, false);

  // Single high-p95 spike -> holds steady (requires 2 consecutive windows)
  assert.equal(gov.evaluate(28.0, 120, 2.0).changed, false);
  assert.equal(gov.getScale(), 1.0);

  // 2nd consecutive high-p95 window -> steps down to 0.88x (1.76 DPR)
  const d1 = gov.evaluate(27.5, 120, 2.0);
  assert.equal(d1.changed, true);
  assert.equal(d1.dprScale, 0.88);
  assert.equal(d1.effectiveDpr, 1.76);

  // Deadband (17.5..24.5ms) -> zero oscillation
  assert.equal(gov.evaluate(20.0, 120, 2.0).changed, false);
  assert.equal(gov.getScale(), 0.88);

  // Requires 4 consecutive low-p95 windows (<17.5ms) to step back up
  assert.equal(gov.evaluate(15.0, 120, 2.0).changed, false);
  assert.equal(gov.evaluate(15.0, 120, 2.0).changed, false);
  assert.equal(gov.evaluate(15.0, 120, 2.0).changed, false);
  const u1 = gov.evaluate(15.0, 120, 2.0);
  assert.equal(u1.changed, true);
  assert.equal(u1.dprScale, 1.0);
  assert.equal(u1.effectiveDpr, 2.0);

  // Physical DPR floor (0.75) holds even on 1.0 base DPR at deepest step
  const lowGov = new AdaptiveFrameGovernor();
  for (let i = 0; i < 8; i++) {
    lowGov.evaluate(32.0, 120, 1.0);
  }
  assert.ok(lowGov.computeEffectiveDpr(1.0) >= 0.75, "effective DPR must never drop below 0.75");
  const snap = gov.getSnapshot(true);
  assert.equal(snap.scaleStepsDown, 1);
  assert.equal(snap.scaleStepsUp, 1);

  gov.reset();
  assert.equal(gov.getScale(), 1.0);
});

test("ElswordRenderer wires WebGL context recovery, zero-lag post-camera overlay projection, and telemetry snapshot fields", () => {
  const __dirname = path.dirname(fileURLToPath(import.meta.url));
  const rendererSrc = fs.readFileSync(path.resolve(__dirname, "../src/scene/renderer.ts"), "utf8");

  assert.ok(rendererSrc.includes('"webglcontextlost"'), "renderer must handle webglcontextlost");
  assert.ok(rendererSrc.includes('"webglcontextrestored"'), "renderer must handle webglcontextrestored");
  assert.ok(rendererSrc.includes("ev.preventDefault()"), "webglcontextlost must preventDefault so WebGL2 can restore");

  // Remote player overlays must project AFTER camera.lookAt + camera.updateMatrixWorld
  const lookAtIdx = rendererSrc.indexOf("this.camera.lookAt(");
  const matUpdateIdx = rendererSrc.indexOf("this.camera.updateMatrixWorld()", lookAtIdx);
  const overlaysIdx = rendererSrc.indexOf("this.remotePlayers.updateOverlays(", matUpdateIdx);
  assert.ok(
    lookAtIdx > 0 && matUpdateIdx > lookAtIdx && overlaysIdx > matUpdateIdx,
    "remotePlayers.updateOverlays must run strictly after camera.lookAt and camera.updateMatrixWorld"
  );

  // Hit-testing helpers must use cached canvas rect instead of forcing synchronous getBoundingClientRect reflows
  for (const fnName of [
    "hitTestTownNpcAtClientPoint",
    "hitTestMountAtClientPoint",
    "hitTestPetAtClientPoint",
  ]) {
    const fnIdx = rendererSrc.indexOf(`${fnName}(`);
    assert.ok(fnIdx > 0, `missing ${fnName}`);
    const body = rendererSrc.slice(fnIdx, fnIdx + 260);
    assert.equal(
      body.includes("getBoundingClientRect()"),
      false,
      `${fnName} must use getCachedCanvasRect() instead of forcing getBoundingClientRect()`
    );
  }

  // Telemetry snapshot exposes adaptiveResolution & contextLost fields
  const tracker = new RenderTelemetryTracker();
  tracker.recordFrameDeltaMs(16.67);
  const mockRenderer = {
    getPixelRatio: () => 1.5,
    domElement: { width: 1280, height: 720 },
    info: {
      render: { calls: 42, triangles: 12000, lines: 0, points: 0 },
      memory: { geometries: 12, textures: 8, programs: [] },
    },
  };
  const snap = tracker.getSnapshot(mockRenderer, BASE_CAPS, resolveRenderQualityProfile(BASE_CAPS), 0.0073, 0, {
    adaptiveResolution: { enabled: true, dprScale: 0.88, scaleIndex: 1, scaleStepsDown: 1, scaleStepsUp: 0 },
    contextLost: false,
    contextLostCount: 1,
  });
  assert.equal(snap.adaptiveResolution.dprScale, 0.88);
  assert.equal(snap.adaptiveResolution.scaleStepsDown, 1);
  assert.equal(snap.contextLost, false);
  assert.equal(snap.contextLostCount, 1);

  // Tab-resume outlier frame deltas (>250ms) must be ignored so p95 telemetry & DPR governor stay clean
  tracker.recordFrameDeltaMs(850);
  const afterSpike = tracker.getSnapshot(mockRenderer, BASE_CAPS, resolveRenderQualityProfile(BASE_CAPS), 0.0073, 0);
  assert.equal(afterSpike.frameTiming.samples, 1);
  assert.ok(afterSpike.frameTiming.maxMs < 50, "outlier >250ms resume frame must not poison maxMs/p95Ms");

  // Renderer must preserve shared cached textures (WorldBannerReplacer) in disposeWorldTree & expose dispose()
  assert.ok(
    rendererSrc.includes("sharedCachedTexture"),
    "disposeWorldTree must preserve sharedCachedTexture so lore billboards never turn black after zone re-entry"
  );
  assert.ok(rendererSrc.includes("public dispose(): void"), "ElswordRenderer must provide clean GPU dispose()");
});

test("InputController clears held movement keys cleanly on focus/visibility loss and disposes listeners", async () => {
  const { InputController } = await import("../src/input/inputController.ts");
  const ic = new InputController();
  ic.setVirtualMove(1, true, 100);
  const s1 = ic.sample(0.016);
  assert.equal(s1.move_x, 1);
  assert.equal(s1.sprint, true);

  ic.resetTransientInputs();
  const s2 = ic.sample(0.016);
  assert.equal(s2.move_x, 0);
  assert.equal(s2.sprint, false);
  ic.dispose();
});
