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
  selectGearAnimationClip,
  updateGlowingAttachedMesh,
} from "../src/scene/equipmentEffects.ts";
import { createShaderGlobals, syncLinkedOutlineVisibility } from "../src/scene/characterShaders.ts";
import { EquipmentVisualManager, resolveDefaultBodyPartName } from "../src/scene/equipmentVisuals.ts";

const ASSETS_DIR = path.resolve(import.meta.dirname, "../../staging/assets");
const GEAR_MANIFEST_PATH = path.join(ASSETS_DIR, "gear_manifest.json");

function parseGlbJson(filePath) {
  const buf = fs.readFileSync(filePath);
  assert.equal(buf.subarray(0, 4).toString("ascii"), "glTF");
  const jsonLen = buf.readUInt32LE(12);
  return JSON.parse(buf.subarray(20, 20 + jsonLen).toString("utf8"));
}

test("gear_manifest v4 covers ALL 8 heroes + universal accessories with animated gear, self-skinned rigs, dual-model drones, XET swaps, Hyper meshes, and FX", () => {
  const manifest = JSON.parse(fs.readFileSync(GEAR_MANIFEST_PATH, "utf8"));
  assert.equal(manifest.schema_version, 4);
  assert.ok(manifest.gear_count >= 4500, `Expected >= 4500 recovered 3D gear items, got ${manifest.gear_count}`);
  assert.ok(manifest.animated_gear_count >= 140, `Expected >= 140 animated 3D gear items, got ${manifest.animated_gear_count}`);
  assert.ok(manifest.self_skinned_gear_count >= 60, `Expected >= 60 self-skinned animated accessories, got ${manifest.self_skinned_gear_count}`);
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

  // 5. Embedded KOG `.X` Animations & Self-Skinned Internal Bone Rigs + Per-Material Alpha Sanitization:
  //    - 130646 (Elsword self-skinned jiggle-bone cape/wings): real internal skin + glTF animations!
  //    - 117173 (Common self-skinned animated tail): real internal skin + glTF animations!
  //    - 131015 (Common animated face accessory): glTF animations AND opaque RGB (NOT alphaMode BLEND!)
  //    - 131835 (Multi-texture animated accessory): glTF animations with per-material alpha!
  for (const selfSkId of ["130646", "117173"]) {
    const ent = manifest.items[selfSkId];
    assert.ok(ent?.hasAnimation && ent?.selfSkinned, `Item ${selfSkId} must be animated + selfSkinned`);
    const gltf = parseGlbJson(path.join(ASSETS_DIR, ent.path));
    assert.ok((gltf.animations?.length ?? 0) >= 1, `${selfSkId} GLB must embed glTF animations`);
    assert.ok((gltf.skins?.length ?? 0) >= 1, `${selfSkId} GLB must embed internal self-skin joints`);
  }
  const faceAnim = manifest.items["131015"];
  assert.ok(faceAnim?.hasAnimation, "131015 must preserve its embedded 1.67s AnimationSet");
  const faceGltf = parseGlbJson(path.join(ASSETS_DIR, faceAnim.path));
  assert.ok((faceGltf.animations?.length ?? 0) >= 1);
  assert.ok(
    faceGltf.materials.every((m) => m.alphaMode !== "BLEND"),
    "131015 opaque abits=0 RGB texture must NOT use alphaMode BLEND (prevents depth-sort corruption)"
  );
});

test("selectGearAnimationClip prioritizes canonical looping KOG Normal/Wait clips and drives live THREE.AnimationMixer motion", () => {
  const kf = new THREE.QuaternionKeyframeTrack("Jiggle_Bone_1.quaternion", [0, 0.5, 1.0], [
    0, 0, 0, 1,
    0, 0.3827, 0, 0.9239,
    0, 0, 0, 1,
  ]);
  const clipOther = new THREE.AnimationClip("EffectOnly", 1.0, [kf]);
  const clipNormal = new THREE.AnimationClip("Normal", 1.0, [kf]);
  assert.equal(selectGearAnimationClip([clipOther, clipNormal]), clipNormal);
  assert.equal(selectGearAnimationClip([clipOther]), clipOther);
  assert.equal(selectGearAnimationClip([]), null);

  const root = new THREE.Group();
  const bone = new THREE.Bone();
  bone.name = "Jiggle_Bone_1";
  root.add(bone);

  const mixer = new THREE.AnimationMixer(root);
  const action = mixer.clipAction(clipNormal);
  action.setLoop(THREE.LoopRepeat, Infinity);
  action.reset().play();
  mixer.update(0);
  const q0 = bone.quaternion.y;
  mixer.update(0.5);
  const qHalf = bone.quaternion.y;
  assert.ok(Math.abs(qHalf - q0) > 0.3, `Expected live bone rotation delta > 0.3, got ${Math.abs(qHalf - q0)}`);
  mixer.stopAllAction();
  mixer.uncacheRoot(root);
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

test("Ara Han base Hair_1 regression: resolveDefaultBodyPartName ignores Hair skeleton Bone, resolves GLTFLoader Hair_1 SkinnedMesh, and hides linked outline", () => {
  // Mirror exact field_ara.glb hierarchy: Bone #5 named "Hair" + SkinnedMesh #81 deduplicated to "Hair_1" + sibling "Hair_1_Outline"
  const root = new THREE.Group();
  root.name = "Elsword_Root";

  const hairBone = new THREE.Bone();
  hairBone.name = "Hair";
  root.add(hairBone);

  const hairMesh = new THREE.SkinnedMesh(
    new THREE.BoxGeometry(1, 1, 1),
    new THREE.MeshBasicMaterial()
  );
  hairMesh.name = "Hair_1";
  root.add(hairMesh);

  const hairOutline = new THREE.SkinnedMesh(
    new THREE.BoxGeometry(1, 1, 1),
    new THREE.MeshBasicMaterial()
  );
  hairOutline.name = "Hair_1_Outline";
  hairOutline.userData.isElswordOutline = true;
  hairMesh.userData.outlineMesh = hairOutline;
  root.add(hairOutline);

  // Skeleton Bone "Hair" and outline sibling MUST NOT be registered as base Hair part!
  assert.equal(resolveDefaultBodyPartName(hairBone), null, "Skeleton Bone 'Hair' must never be registered as a hideable default part");
  assert.equal(resolveDefaultBodyPartName(hairOutline), null, "Outline shell must never be registered as a base part");
  // Deduplicated "Hair_1" SkinnedMesh MUST map to canonical "Hair"!
  assert.equal(resolveDefaultBodyPartName(hairMesh), "Hair", "Ara Han deduplicated SkinnedMesh 'Hair_1' must map to 'Hair'");

  // Toggling base Hair_1 visibility MUST synchronize its sibling outline mesh cleanly
  hairMesh.visible = false;
  syncLinkedOutlineVisibility(hairMesh);
  assert.equal(hairOutline.visible, false, "Hiding Ara Hair_1 must also hide Hair_1_Outline");

  hairMesh.visible = true;
  syncLinkedOutlineVisibility(hairMesh);
  assert.equal(hairOutline.visible, true, "Restoring Ara Hair_1 must also restore Hair_1_Outline");

  // Multi-primitive Group (e.g. Raven UpBody -> UpBody_1 + UpBody_2) must also resolve and sync child outlines
  const upGroup = new THREE.Group();
  upGroup.name = "UpBody";
  const upPrim1 = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial());
  upPrim1.name = "UpBody_1";
  const upOut1 = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial());
  upOut1.userData.isElswordOutline = true;
  upPrim1.userData.outlineMesh = upOut1;
  upGroup.add(upPrim1);
  assert.equal(resolveDefaultBodyPartName(upGroup), "UpBody");
  assert.equal(resolveDefaultBodyPartName(upPrim1), "UpBody");
  upGroup.visible = false;
  syncLinkedOutlineVisibility(upGroup);
  assert.equal(upOut1.visible, false, "Hiding multi-primitive Group must hide child mesh linked outlines");
});

test("Atomic Double-Buffered Swap guarantees ZERO missing-asset frames during equip, rapid re-equip, and synchronous unequip", async () => {
  const globals = createShaderGlobals();
  const mgr = new EquipmentVisualManager(globals, 1);

  // Build minimal hero scene graph with default Hair & UpBody + head/spine bones
  const scene = new THREE.Group();
  const root = new THREE.Group();
  root.name = "Elsword_Root";
  scene.add(root);

  const headBone = new THREE.Bone();
  headBone.name = "Bip01_Head";
  root.add(headBone);

  const defaultHair = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial());
  defaultHair.name = "Hair";
  root.add(defaultHair);

  mgr.attachCharacterRig(scene);

  // Inject mock manifest with 3 distinct Hair pieces
  mgr.manifest = {
    schema_version: 4,
    gear_count: 3,
    items: {
      "101": { path: "gear/hair_a.glb", mode: "attached", attachBone: "Bip01_Head", sourceMesh: "HairA.X", heroId: "elsword", equipPos: "EP_DEFENCE_HAIR", bytes: 10 },
      "102": { path: "gear/hair_b.glb", mode: "attached", attachBone: "Bip01_Head", sourceMesh: "HairB.X", heroId: "elsword", equipPos: "EP_DEFENCE_HAIR", bytes: 10 },
      "103": { path: "gear/hair_c.glb", mode: "attached", attachBone: "Bip01_Head", sourceMesh: "HairC.X", heroId: "elsword", equipPos: "EP_DEFENCE_HAIR", bytes: 10 },
    },
  };

  // Controlled deferred async fetch/parse harness to inspect live scene state mid-buffer!
  const deferreds = new Map();
  const makeMockGltf = (label) => {
    const g = new THREE.Group();
    const m = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial());
    m.name = label;
    g.add(m);
    return { scene: g, animations: [] };
  };
  mgr.fetchGlb = (relPath) =>
    new Promise((resolve) => {
      deferreds.set(relPath, () => resolve(new ArrayBuffer(8)));
    });
  mgr.parseGlbOffScene = async (buf) => (buf ? makeMockGltf("ParsedMesh") : null);

  const itemA = { id: "hA", productId: 101, tab: "costume", name: "Hair A", icon: "", qty: 1, desc: "", equipSlot: "costume_hair", isCashAvatar: true };
  const itemB = { id: "hB", productId: 102, tab: "costume", name: "Hair B", icon: "", qty: 1, desc: "", equipSlot: "costume_hair", isCashAvatar: true };
  const itemC = { id: "hC", productId: 103, tab: "costume", name: "Hair C", icon: "", qty: 1, desc: "", equipSlot: "costume_hair", isCashAvatar: true };

  // 1. Equip Hair A: while Hair A is still loading, defaultHair MUST stay visible (ZERO bald frames!)
  const pA = mgr.syncEquipped({ costume_hair: itemA });
  assert.equal(defaultHair.visible, true, "Default Hair MUST remain visible while Hair A is still loading!");
  deferreds.get("gear/hair_a.glb")();
  await pA;
  assert.equal(defaultHair.visible, false, "Default Hair hides atomically once Hair A commits");
  assert.equal(mgr.getActiveVisualSummary().mountedSlots.Hair?.itemName, "Hair A");

  // 2. Swap Hair A -> Hair B: while Hair B is in-flight, Hair A MUST remain mounted (ZERO bald gap!)
  const pB = mgr.syncEquipped({ costume_hair: itemB });
  assert.equal(mgr.getActiveVisualSummary().mountedSlots.Hair?.itemName, "Hair A", "Hair A MUST stay mounted while Hair B is buffering!");
  assert.equal(defaultHair.visible, false);

  // 3. Rapid superseding click Hair B -> Hair C before Hair B finishes: resolving stale Hair B MUST NOT unmount Hair A!
  const pC = mgr.syncEquipped({ costume_hair: itemC });
  deferreds.get("gear/hair_b.glb")();
  await pB;
  assert.equal(mgr.getActiveVisualSummary().mountedSlots.Hair?.itemName, "Hair A", "Stale Hair B resolution MUST NOT unmount Hair A!");

  // 4. Resolve Hair C -> atomic single-frame swap directly from Hair A to Hair C!
  deferreds.get("gear/hair_c.glb")();
  await pC;
  assert.equal(mgr.getActiveVisualSummary().mountedSlots.Hair?.itemName, "Hair C");
  assert.equal(defaultHair.visible, false);

  // 5. Unequip Hair C -> SYNCHRONOUS 0ms commit (no new loads!), restoring defaultHair BEFORE even awaiting!
  const pUnequip = mgr.syncEquipped({});
  assert.equal(mgr.getActiveVisualSummary().mountedSlots.Hair, undefined, "Unequip commits synchronously with zero buffer!");
  assert.equal(defaultHair.visible, true, "Default Hair restores synchronously on the exact same frame as unequip!");
  await pUnequip;
});
