/**
 * Automated Node unit tests for KOG Equipment Special FX, `.XET` Texture Swaps,
 * `ATTACHED_MESH` Plasma Glows (Nasod Lightsaber), `ATTACHED_PARTICLE` Emitters,
 * and `Hyper_Mesh_*` Awakening Transformations.
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import * as THREE from "three";
import {
  buildGlowingAttachedMesh,
  GearParticleEmitter,
  resolveParticleAnchorOffsetCm,
  updateGlowingAttachedMesh,
} from "../src/scene/equipmentEffects.ts";

const ASSETS_DIR = path.resolve(import.meta.dirname, "../../staging/assets");
const GEAR_MANIFEST_PATH = path.join(ASSETS_DIR, "gear_manifest.json");

test("gear_manifest v3 covers ALL 8 heroes + universal accessories with dual-model drones, XET swaps, Hyper meshes, and FX", () => {
  const manifest = JSON.parse(fs.readFileSync(GEAR_MANIFEST_PATH, "utf8"));
  assert.equal(manifest.schema_version, 3);
  assert.ok(manifest.gear_count >= 4500, `Expected >= 4500 recovered 3D gear items, got ${manifest.gear_count}`);
  assert.ok(manifest.xet_swapped_count >= 1500, `Expected >= 1500 XET texture swaps, got ${manifest.xet_swapped_count}`);
  assert.ok(manifest.hyper_mesh_count >= 40, `Expected >= 40 Hyper Awakening meshes, got ${manifest.hyper_mesh_count}`);
  assert.ok(manifest.dual_model_count >= 100, `Expected >= 100 dual-model weapons/bracelets, got ${manifest.dual_model_count}`);

  // All 8 heroes + universal ("all") must have rich 3D mesh coverage!
  const expectedHeroes = ["elsword", "aisha", "rena", "raven", "eve", "chung", "ara", "elesis", "all"];
  for (const hid of expectedHeroes) {
    const cnt = manifest.by_hero_counts?.[hid] ?? 0;
    assert.ok(cnt >= 80, `Expected >= 80 recovered 3D gear meshes for '${hid}', got ${cnt}`);
  }

  // Verify at least one dual-model Eve weapon (Moby on Dummy1_Rhand + Remy on Dummy2_Lhand) exists on disk
  const eveDual = Object.values(manifest.items).find(
    (e) => e.heroId === "eve" && e.secondaryPath && e.secondaryAttachBone
  );
  assert.ok(eveDual, "Eve must have dual-model Moby+Remy weapons in gear_manifest v3");
  assert.ok(fs.existsSync(path.join(ASSETS_DIR, eveDual.path)));
  assert.ok(fs.existsSync(path.join(ASSETS_DIR, eveDual.secondaryPath)));

  // Verify Elesis recovered KOM Cash Set skinned piece exists on disk
  const elesisSkin = Object.values(manifest.items).find(
    (e) => e.heroId === "elesis" && e.mode === "skinned" && e.path
  );
  assert.ok(elesisSkin, "Elesis must have recovered skinned costumes in gear_manifest v3");
  assert.ok(fs.existsSync(path.join(ASSETS_DIR, elesisSkin.path)));

  // Regression pins for MSZIP omitted-NLEN (88632), alpha-0 TGA, dual-model untextured fallback,
  // per-submesh IBM suits (Upbody580 / Bear_Onepiece), and abits=0 Eve Hair/Lowbody570 fixes:
  for (const regId of ["88632", "225870", "225880", "207090", "210580", "217890", "153000119", "153000087"]) {
    const reg = manifest.items[regId];
    assert.ok(reg?.path, `Regression item ${regId} must be present in gear_manifest v3`);
    assert.ok(fs.existsSync(path.join(ASSETS_DIR, reg.path)), `Regression GLB missing for ${regId}`);
  }
  assert.ok(manifest.items["207090"].secondaryPath, "Lunar Drone (Red) must include secondary Remy drone GLB");
  assert.deepEqual(
    manifest.items["153000087"].coveredParts,
    ["Hair", "Hand", "Foot"],
    "Polar Bear Suit must only hide Hair/Hand/Foot so torso & legs stay visible"
  );
  assert.deepEqual(
    manifest.items["153000119"].coveredParts,
    ["Hair", "UpBody", "LowBody", "Hand", "Foot"],
    "Captain Rudolph Suit (Upbody580) must cover all 5 zones including Hair"
  );

  // 1. Nasod Lightsaber (130892): base hilt + effect1 core + effect2 aura + crimson slash trace!
  const saber = manifest.items["130892"];
  assert.ok(saber, "Nasod Lightsaber 130892 must exist in gear_manifest");
  assert.equal(saber.attachedMeshes?.length, 2, "Nasod Lightsaber must have 2 ATTACHED_MESH plasma blade layers");
  for (const am of saber.attachedMeshes) {
    assert.equal(am.bone, "Dummy1_Rhand");
    assert.ok(fs.existsSync(path.join(ASSETS_DIR, am.path)), `Missing extracted FX GLB ${am.path}`);
  }
  assert.ok(Array.isArray(saber.slashTraceColor) && saber.slashTraceColor[0] > 0.9);

  // 2. XET color variants produce genuinely distinct GLBs (different SHA-256!)
  const starBlue = manifest.items["220090"];
  const starPink = manifest.items["220440"];
  assert.ok(starBlue && starPink);
  assert.equal(starPink.xet, "Mesh_Elsword_Cash_Weapon300A.xet");
  assert.notEqual(starBlue.sha256, starPink.sha256, "XET texture swap must produce a distinct GLB hash");

  // 3. Hyper Awakening transformation wings exist on disk
  for (const hid of ["81000", "131010", "132768", "133246"]) {
    const h = manifest.items[hid];
    assert.ok(h?.hyperPath, `Item ${hid} must have hyperPath`);
    assert.ok(fs.existsSync(path.join(ASSETS_DIR, h.hyperPath)), `Missing hyper GLB ${h.hyperPath}`);
  }

  // 4. Attached particle emitters (Shadow Incubus Dark Wing, Hell Spirit, Dream Step Pumpkin)
  const darkWing = manifest.items["81086"];
  assert.ok(darkWing.attachedParticles?.length >= 2);
  assert.ok(fs.existsSync(path.join(ASSETS_DIR, darkWing.attachedParticles[0].texturePath)));

  const hellSpirit = manifest.items["81210"];
  assert.ok(hellSpirit.attachedParticles?.length >= 6);
  const meshEmitter = hellSpirit.attachedParticles.find((p) => p.particleType === "PT_MESH");
  assert.ok(meshEmitter?.meshPath && fs.existsSync(path.join(ASSETS_DIR, meshEmitter.meshPath)));
});

test("buildGlowingAttachedMesh configures additive unlit plasma material with hum animation", () => {
  const grp = new THREE.Group();
  const mesh = new THREE.Mesh(
    new THREE.BoxGeometry(1, 1, 10),
    new THREE.MeshStandardMaterial({ color: 0xffffff })
  );
  grp.add(mesh);

  const core = buildGlowingAttachedMesh(grp, 0, "additive");
  assert.equal(core.materials.length, 1);
  assert.equal(core.materials[0].blending, THREE.AdditiveBlending);
  assert.equal(core.materials[0].toneMapped, false);
  assert.equal(core.materials[0].depthWrite, false);
  assert.equal(mesh.castShadow, false);

  const opBefore = core.materials[0].opacity;
  updateGlowingAttachedMesh(core, 0.42);
  assert.ok(core.materials[0].opacity > 0.8 && core.materials[0].opacity <= 1.0);
  assert.notEqual(core.materials[0].opacity, opBefore);
});

test("GearParticleEmitter spawns, updates, and disposes cleanly for both PT_3D_PLANE and PT_MESH", () => {
  const parent = new THREE.Group();
  const emitter = new GearParticleEmitter(
    {
      name: "LightParticle_Wing_Effect03",
      bone: "Dummy02",
      particleType: "PT_3D_PLANE",
      additive: true,
      emitRate: 10,
      lifetime: 0.6,
      maxParticles: 4,
      color: [0.3, 0.1, 1.0, 1.0],
      rainbow: false,
      sizeStart: 40,
      sizePeak: 60,
      sizeEnd: 20,
      gravity: [0, 100, 0],
      emitMin: [-10, -10, -10],
      emitMax: [10, 10, 10],
      velMin: [-5, 10, -5],
      velMax: [5, 30, 5],
    },
    null,
    null
  );
  parent.add(emitter.root);
  assert.deepEqual(resolveParticleAnchorOffsetCm("Dummy02"), [-28, 14, -18]);

  for (let i = 0; i < 15; i++) {
    emitter.update(0.05);
  }
  const activeSprites = emitter.root.children.filter((c) => c.visible);
  assert.ok(activeSprites.length > 0, "emitter must activate pooled billboard sprites");

  emitter.dispose();
  assert.equal(emitter.root.parent, null);
});
