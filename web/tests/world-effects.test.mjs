import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import * as THREE from "three";

import { WORLD_ANIMATIONS_BY_SLUG } from "../src/worlds/worldAnimationsData.ts";
import {
  WORLD_BANNER_OVERRIDES,
  WorldEffectsAnimator,
  getLoreBannerOverrideUrl,
  isAnimatedWorldNode,
  isLoreBannerMaterial,
} from "../src/scene/worldEffects.ts";
import {
  buildGraphicNovelEnvironment,
  isWaterOrWaterfallMesh,
} from "../src/scene/rendering/environmentBuilder.ts";
import { createShaderGlobals } from "../src/scene/characterShaders.ts";
import { resolveRenderQualityProfile } from "../src/scene/rendering/qualityProfile.ts";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = path.resolve(__dirname, "../public");

test("all bespoke HEAV3NS lore announcement banners and posters exist on disk", () => {
  const urls = new Set(Object.values(WORLD_BANNER_OVERRIDES));
  assert.equal(urls.size, 8);
  for (const url of urls) {
    const full = path.join(PUBLIC_DIR, url.replace(/^\//, ""));
    assert.ok(fs.existsSync(full), `Missing lore banner asset: ${url}`);
    assert.ok(fs.statSync(full).size > 2_000, `Lore banner asset too small: ${url}`);
  }

  // Verify all legacy announcement/poster/ADBoard/wanted/Bethma Bank materials are remapped
  const required = [
    "Village_ADBoard_A01.dds",
    "Village_ADBoard_A02.dds",
    "Village_ADBoard_A03.dds",
    "Village_ADBoard_B01.dds",
    "Village_ADBoard_B02.dds",
    "Village_ADBoard_B03.dds",
    "Rest_ADBoard.dds",
    "Elder_Village_Poster1.dds",
    "Elder_Village_Poster2.dds",
    "ruben_board_wanted.dds",
    "Besma_Village_Board_Name01.dds",
  ];
  for (const mat of required) {
    assert.ok(isLoreBannerMaterial(mat), `Legacy banner material not overridden: ${mat}`);
    assert.ok(getLoreBannerOverrideUrl(mat)?.startsWith("/banners/"));
  }
  assert.equal(getLoreBannerOverrideUrl("Ruben_Road_Grass.dds"), null);
});

test("worldAnimationsData covers exact KOG UV scrolls, sky rotations, and 3D FX anchors", () => {
  const slugs = Object.keys(WORLD_ANIMATIONS_BY_SLUG);
  assert.ok(slugs.length >= 14, `Expected >= 14 animated worlds, got ${slugs.length}`);

  let uvTotal = 0;
  let rotTotal = 0;
  let anchorTotal = 0;
  for (const slug of slugs) {
    const spec = WORLD_ANIMATIONS_BY_SLUG[slug];
    uvTotal += spec.uvScrolls.length;
    rotTotal += spec.skyRotations.length;
    anchorTotal += spec.fxAnchors.length;
    for (const s of spec.uvScrolls) {
      assert.ok(Number.isFinite(s.u) && Number.isFinite(s.v));
      assert.ok(Math.abs(s.u) > 0 || Math.abs(s.v) > 0);
    }
    for (const r of spec.skyRotations) {
      assert.ok(Number.isFinite(r.degPerSec) && Math.abs(r.degPerSec) > 0);
    }
    for (const a of spec.fxAnchors) {
      assert.equal(a.pos.length, 3);
      assert.ok(["fountain", "waterfall", "mist", "embers", "bubbles"].includes(a.kind));
    }
  }
  assert.equal(uvTotal, 126);
  assert.equal(rotTotal, 8);
  assert.equal(anchorTotal, 28);

  assert.equal(isAnimatedWorldNode("Obj_14_Ruben_Villeage_Alpa4pokpo.Y", "", "ruben_village"), true);
  assert.equal(isAnimatedWorldNode("Obj_25_Elder_Village_center_bunsu_UV.Y", "", "elder_village"), true);
  assert.equal(isAnimatedWorldNode("Obj_51_Village_Hamel_Fountain_Water_Left01.Y", "", "hamel_village"), true);
  assert.equal(isAnimatedWorldNode("SkyDome_1_VILLAGE_HAMEL_CLOUD01.Y", "", "hamel_village"), true);
  assert.equal(isWaterOrWaterfallMesh("Obj_25_Elder_Village_center_bunsu_UV.Y", "Fountain_Water.dds"), true);
  assert.equal(isWaterOrWaterfallMesh("Obj_1_Field_Altera_Rest_Stage_Power_Source_Electricity.Y", "fx.dds"), true);
});

test("WorldEffectsAnimator scrolls water UVs, spins cloud domes, updates fountain plumes, and keeps animated meshes unbatched", () => {
  const scene = new THREE.Scene();
  const gltfScene = new THREE.Group();

  // 1. Static rock sharing same material texture with scrolling waterfall
  const sharedTex = new THREE.Texture();
  const sharedMat = new THREE.MeshStandardMaterial({ name: "Shared_Water.dds", map: sharedTex });
  const rock = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), sharedMat);
  rock.name = "Obj_1_Static_Rock.Y";
  gltfScene.add(rock);

  const fallParent = new THREE.Group();
  fallParent.name = "Obj_14_Ruben_Villeage_Alpa4pokpo.Y";
  const fallMesh = new THREE.Mesh(new THREE.PlaneGeometry(2, 4), sharedMat);
  fallMesh.name = "Primitive_0";
  fallParent.add(fallMesh);
  gltfScene.add(fallParent);

  // 2. Rotating sky dome (hamel_village)
  const skyMat = new THREE.MeshStandardMaterial({ name: "Cloud01.dds", map: new THREE.Texture() });
  const skyMesh = new THREE.Mesh(new THREE.SphereGeometry(20, 8, 8), skyMat);
  skyMesh.name = "SkyDome_1_VILLAGE_HAMEL_CLOUD01.Y";
  gltfScene.add(skyMesh);

  // 3. Lore banner mesh (must NOT be merged into static batches)
  const bannerMat = new THREE.MeshStandardMaterial({ name: "Village_ADBoard_A03.dds", map: new THREE.Texture() });
  const bannerMesh = new THREE.Mesh(new THREE.PlaneGeometry(3, 1.5), bannerMat);
  bannerMesh.name = "Obj_179_AD_Board.Y";
  gltfScene.add(bannerMesh);

  const quality = resolveRenderQualityProfile(
    { viewportWidth: 1280, viewportHeight: 720, devicePixelRatio: 1, maxTextureSize: 4096, maxAnisotropy: 8 },
    "desktop"
  );
  const { root } = buildGraphicNovelEnvironment(
    gltfScene,
    createShaderGlobals(),
    quality,
    "ruben_village"
  );
  scene.add(root);

  const fx = new WorldEffectsAnimator(scene, 0.01);
  fx.bindWorld("ruben_village", root, 8);
  const statsRuben = fx.getStats();
  assert.equal(statsRuben.uvScrollCount, 1);
  assert.equal(statsRuben.emitterCount, 2); // Ruben stream mist + waterfall mist

  // Verify rock material was NOT mutated by waterfall clone/scroll
  const rockBatch = root.children.find((c) => c.name.startsWith("WorldBatch_"));
  const fallStandalone = root.children.find((c) => c.userData?.sourceParentName === "Obj_14_Ruben_Villeage_Alpa4pokpo.Y");
  assert.ok(rockBatch, "Static rock should batch normally");
  assert.ok(fallStandalone, "Animated waterfall must remain standalone");
  assert.notEqual(
    rockBatch.material.map,
    fallStandalone.material.map,
    "Scrolling waterfall must use a cloned Texture so static meshes never scroll"
  );

  // Step 5 x 0.1s (respecting dt clamp) and verify UV scroll offset advanced downward & particles remain finite
  for (let i = 0; i < 5; i++) fx.update(0.1);
  const fallMap = fallStandalone.material.map;
  assert.equal(fallMap.wrapS, THREE.RepeatWrapping);
  assert.equal(fallMap.wrapT, THREE.RepeatWrapping);
  assert.ok(fallMap.offset.y < -0.2, `Expected negative V scroll for Ruben waterfall, got ${fallMap.offset.y}`);

  // Verify Hamel cloud dome rotation binding & angular delta
  const hamelGroup = new THREE.Group();
  const hSky = new THREE.Mesh(
    new THREE.SphereGeometry(20, 8, 8),
    new THREE.MeshStandardMaterial({ name: "Hamel_Cloud.dds", map: new THREE.Texture() })
  );
  hSky.name = "SkyDome_1_VILLAGE_HAMEL_CLOUD01.Y";
  hamelGroup.add(hSky);
  scene.add(hamelGroup);
  fx.bindWorld("hamel_village", hamelGroup, 8);
  assert.equal(fx.getStats().skyRotationCount, 1);
  assert.equal(fx.getStats().emitterCount, 4); // 2 bronze fountains + 1 central waterfall + 1 alchemy bubble
  const rotBefore = hSky.rotation.y;
  fx.update(0.5);
  assert.notEqual(hSky.rotation.y, rotBefore, "Hamel sky dome must rotate smoothly over time");

  // Confirm zero NaNs in particle position buffers
  const fxObj = scene.getObjectByName("WorldAmbientFX");
  fxObj.traverse((o) => {
    if (o.isPoints) {
      const arr = o.geometry.getAttribute("position").array;
      for (let i = 0; i < arr.length; i++) {
        assert.ok(Number.isFinite(arr[i]), `Non-finite particle coord at ${i} in ${o.name}`);
      }
    }
  });

  assert.doesNotThrow(() => fx.dispose());
});
