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

test("gear_manifest v5 covers ALL 8 heroes + universal accessories with binary XET swaps, 2015 finalized bones/offsets/rotates, animated gear, self-skinned rigs, dual-model drones, Hyper meshes, and FX", () => {
  const manifest = JSON.parse(fs.readFileSync(GEAR_MANIFEST_PATH, "utf8"));
  assert.equal(manifest.schema_version, 5);
  assert.ok(manifest.gear_count >= 4500, `Expected >= 4500 recovered 3D gear items, got ${manifest.gear_count}`);
  assert.ok(manifest.animated_gear_count >= 140, `Expected >= 140 animated 3D gear items, got ${manifest.animated_gear_count}`);
  assert.ok(manifest.self_skinned_gear_count >= 60, `Expected >= 60 self-skinned animated accessories, got ${manifest.self_skinned_gear_count}`);
  assert.ok(manifest.xet_swapped_count >= 3500, `Expected >= 3500 XET texture swaps (plaintext + binary XET v0x0100), got ${manifest.xet_swapped_count}`);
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

test("KOG X2Eqip.cpp D3DX9 LH -> Three.js RH attachment transform parity (exact to < 1e-12) + secondary dual-model & internal FX bone resolution", async () => {
  // 1. Verify exact matrix parity for D3DXMatrixScaling * D3DXMatrixRotationYawPitchRoll(ry,rx,rz) * D3DXMatrixTranslation
  //    conjugated by C = diag(1, 1, -1) into Three.js RH column-major Object3D.matrix!
  const mul4Row = (a, b) => {
    const o = new Array(16).fill(0);
    for (let r = 0; r < 4; r++) {
      for (let c = 0; c < 4; c++) {
        o[r * 4 + c] = a[r * 4] * b[c] + a[r * 4 + 1] * b[4 + c] + a[r * 4 + 2] * b[8 + c] + a[r * 4 + 3] * b[12 + c];
      }
    }
    return o;
  };
  const d3dxRef = (sx, sy, sz, rxDeg, ryDeg, rzDeg, ox, oy, oz) => {
    const rx = (rxDeg * Math.PI) / 180;
    const ry = (ryDeg * Math.PI) / 180;
    const rz = (rzDeg * Math.PI) / 180;
    const cx = Math.cos(rx), sxn = Math.sin(rx);
    const cy = Math.cos(ry), syn = Math.sin(ry);
    const cz = Math.cos(rz), szn = Math.sin(rz);
    const mS = [sx, 0, 0, 0, 0, sy, 0, 0, 0, 0, sz, 0, 0, 0, 0, 1];
    const mRx = [1, 0, 0, 0, 0, cx, sxn, 0, 0, -sxn, cx, 0, 0, 0, 0, 1];
    const mRy = [cy, 0, -syn, 0, 0, 1, 0, 0, syn, 0, cy, 0, 0, 0, 0, 1];
    const mRz = [cz, szn, 0, 0, -szn, cz, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
    const mT = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, ox, oy, oz, 1];
    const mLocal = mul4Row(mul4Row(mS, mul4Row(mul4Row(mRz, mRx), mRy)), mT);
    const s = [1, 1, -1, 1];
    const el = new Array(16);
    for (let r = 0; r < 4; r++) {
      for (let c = 0; c < 4; c++) el[r * 4 + c] = s[r] * mLocal[r * 4 + c] * s[c];
    }
    return new THREE.Matrix4().fromArray(el);
  };

  const globals = createShaderGlobals();
  const mgr = new EquipmentVisualManager(globals, 1);
  const scene = new THREE.Group();
  const root = new THREE.Group();
  root.name = "Elsword_Root";
  scene.add(root);
  const spineBone = new THREE.Bone();
  spineBone.name = "Bip01_Spine1";
  const lHandBone = new THREE.Bone();
  lHandBone.name = "Dummy2_Lhand";
  root.add(spineBone);
  root.add(lHandBone);
  mgr.attachCharacterRig(scene, { heroId: "aisha" });

  // Mock dual-model item with real Item 30030 Aisha offset/scale/rotate + internal Box01 FX mesh!
  const mockEntry = {
    path: "gear/primary.glb",
    secondaryPath: "gear/secondary.glb",
    mode: "attached",
    attachBone: "Bip01_Spine1",
    secondaryAttachBone: "Dummy2_Lhand",
    sourceMesh: "TestWing.X",
    heroId: "all",
    equipPos: "EP_AC_BODY",
    bytes: 100,
    frameOffsets: { aisha: [10, -5, -5] },
    heroScaleRotates: { aisha: [1.1, 0.95, 1.05, -25, -15, 15] },
    attachedMeshes: [{ path: "gear/fx_box01.glb", bone: "Box01", sourceMesh: "Effect_Test.Y", blend: "additive", layerIndex: 0 }],
  };
  mgr.manifest = { schema_version: 5, gear_count: 1, items: { "9001": mockEntry } };
  mgr.fetchGlb = async (p) => new TextEncoder().encode(p).buffer;
  mgr.parseGlbOffScene = async (buf) => {
    if (!buf) return null;
    const label = new TextDecoder().decode(buf);
    const g = new THREE.Group();
    if (label === "gear/primary.glb") {
      const box01 = new THREE.Object3D();
      box01.name = "Box01";
      box01.position.set(12, 34, 56);
      g.add(box01);
    }
    g.add(new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial()));
    return { scene: g, animations: [] };
  };

  await mgr.syncEquipped({
    back_acc: { id: "t1", productId: 9001, tab: "accessory", name: "Test Wing", icon: "", qty: 1, desc: "", equipSlot: "back_acc", isCashAvatar: true },
  });

  const primaryGroup = spineBone.children.find((c) => c.name.startsWith("Equipped_"));
  const secGroup = lHandBone.children.find((c) => c.name.startsWith("EquippedSec_"));
  assert.ok(primaryGroup && secGroup, "Both primary and secondary groups must mount on their bones");

  // Check exact matrix parity to < 1e-12 on BOTH primary AND secondary groups!
  const ref = d3dxRef(1.1, 0.95, 1.05, -25, -15, 15, 10, -5, -5);
  primaryGroup.updateMatrix();
  secGroup.updateMatrix();
  for (let k = 0; k < 16; k++) {
    assert.ok(
      Math.abs(primaryGroup.matrix.elements[k] - ref.elements[k]) < 1e-12,
      `Primary localMove matrix mismatch at [${k}]: ${primaryGroup.matrix.elements[k]} vs ${ref.elements[k]}`
    );
    assert.ok(
      Math.abs(secGroup.matrix.elements[k] - ref.elements[k]) < 1e-12,
      `Secondary localMove matrix mismatch at [${k}]: ${secGroup.matrix.elements[k]} vs ${ref.elements[k]}`
    );
  }

  // Check ATTACHED_MESH on internal gear bone `Box01` attached INSIDE `primaryGroup`'s `Box01` node!
  const box01Node = primaryGroup.getObjectByName("Box01");
  assert.ok(box01Node, "Primary gear internal Box01 node must exist");
  assert.ok(
    box01Node.children.some((c) => c.name === "GearGlowLayer_0"),
    "ATTACHED_MESH targeting internal gear bone Box01 must parent under primaryGroup's Box01 node (not raw hero bone)!"
  );
});

test("2015 finalized Item.lua regression pins: Ice Burner back accessories on Bip01_Spine1, binary XET swaps, and 2015 List offsets/rotates", () => {
  const manifest = JSON.parse(fs.readFileSync(GEAR_MANIFEST_PATH, "utf8"));

  // Flagship Ice Burner back accessories MUST mount on Bip01_Spine1 (NEVER legacy 2013 prototype Bip01!)
  for (const backId of ["88285", "88293", "88301", "88309", "88317", "88325", "88333", "81918", "81919", "81920", "81921", "81922", "81923", "81620", "81621", "81622", "81623", "81624", "81625", "81462", "81463", "81464", "81465", "81467", "88436", "81986"]) {
    const ent = manifest.items[backId];
    assert.ok(ent, `Flagship IB back accessory ${backId} must exist in gear_manifest v5`);
    assert.equal(ent.attachBone, "Bip01_Spine1", `Back accessory ${backId} (${ent.sourceMesh}) must attach to Bip01_Spine1, not ${ent.attachBone}`);
  }

  // Rena Event Weapon 15 (81410) must attach to Dummy2_Lhand (not Dummy1_Rhand!)
  if (manifest.items["81410"]) {
    assert.equal(manifest.items["81410"].attachBone, "Dummy2_Lhand");
  }
  // Dual-hand Arm Accessory 243320 must attach secondary hand to Bip01_R_Hand (not duplicate Bip01_L_Hand!)
  if (manifest.items["243320"]) {
    assert.equal(manifest.items["243320"].secondaryAttachBone, "Bip01_R_Hand");
  }
  // Binary XET v0x0100 texture swaps MUST be decoded & recorded (e.g. 66020, 81470, Elesis Noir Claymore)
  for (const binXetId of ["66020", "81470", "81471"]) {
    const ent = manifest.items[binXetId];
    if (ent) {
      assert.ok(ent.xet, `Binary XET v0x0100 item ${binXetId} must record decoded xet`);
    }
  }
  // 2015 m_FrameOffsetList + m_RenderScaleList + m_RenderRotateList (converted from radians -> degrees)
  const leg30274 = manifest.items["30274"];
  if (leg30274) {
    assert.ok(leg30274.heroScaleRotates && Object.keys(leg30274.heroScaleRotates).length >= 4, "Item 30274 must preserve 2015 m_RenderScaleList");
  }
  const arm81468 = manifest.items["81468"];
  if (arm81468) {
    assert.equal(arm81468.attachBone, "Bip01_L_Forearm");
    assert.ok(arm81468.heroScaleRotates?.raven?.[5] === -10, "Item 81468 must decode 2015 m_RenderRotateList radians -> -10 deg");
    assert.ok(arm81468.frameOffsets && Object.keys(arm81468.frameOffsets).length >= 4, "Item 81468 must preserve 2015 m_FrameOffsetList");
  }
});

test("Korean/Japanese 2015 Ice Burner recovery: 8/8 hero parity, 0 CJK/hero leaks, binary MK-B XETs, Bip01_Spine1 wings, and Celestial Wishes IB classification", async () => {
  const { isIceBurnerProduct } = await import("../src/gacha/factories/tierClassifierFactory.ts");
  const cs = JSON.parse(fs.readFileSync(path.resolve(path.dirname(GEAR_MANIFEST_PATH), "cashshop_manifest.json"), "utf8"));
  const gm = JSON.parse(fs.readFileSync(GEAR_MANIFEST_PATH, "utf8"));

  // 1. ZERO raw Hangul/Katakana/Kanji leaked into any English Cash Shop product name
  const cjkRe = /[\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af]/;
  const cjkLeaks = cs.products.filter((p) => cjkRe.test(p.name || ""));
  assert.equal(cjkLeaks.length, 0, `Found CJK-leaked names: ${cjkLeaks.slice(0, 5).map((p) => p.name).join(", ")}`);

  // 2. ZERO cross-hero parenthetical tag mismatches (guards against 2013/2015 ID reuse collisions like 88717/82068/88663)
  const heroParenRe = /\((Elsword|Aisha|Rena|Raven|Eve|Chung|Ara|Elesis)\)/i;
  const heroMismatches = cs.products.filter((p) => {
    if (p.packageItems?.length) return false;
    const m = heroParenRe.exec(p.name || "");
    return Boolean(m && m[1].toLowerCase() !== p.heroId);
  });
  assert.equal(heroMismatches.length, 0, `Found hero-tag mismatches: ${heroMismatches.slice(0, 5).map((p) => `${p.productId}:${p.heroId}:${p.name}`).join(", ")}`);

  // 3. All 9 localized KR/JP Ice Burner series achieve 8/8 hero parity + 100% gear_manifest backing + IB classifier match
  const ALL_8 = ["aisha", "ara", "chung", "elesis", "elsword", "eve", "raven", "rena"];
  const REQUIRED_SERIES = [
    ["Ignition Caligo", 64],
    ["Evil Tracer 2", 64],
    ["Nasod Battle Suit MK2", 64],
    ["Nasod Battle Suit MK-B", 64],
    ["Salvatore Ventus", 64],
    ["Salvatore Ebalon", 72],
    ["Salvatore Denif", 64],
    ["Thanatos - Death Instinct", 72],
    ["Miracle Alchemist", 72],
  ];
  for (const [series, minCount] of REQUIRED_SERIES) {
    const items = cs.products.filter((p) => !p.packageItems?.length && p.name.includes(series));
    assert.ok(items.length >= minCount, `${series} expected >= ${minCount} items, got ${items.length}`);
    const heroes = [...new Set(items.map((p) => p.heroId))].sort();
    assert.deepEqual(heroes, ALL_8, `${series} must cover all 8 heroes`);
    for (const p of items) {
      const key = String(p.productId ?? p.productNo);
      assert.ok(gm.items[key], `${series} item ${key} (${p.name}) must exist in gear_manifest`);
      assert.equal(isIceBurnerProduct(p), true, `${series} item (${p.name}) must classify as Ice Burner in Celestial Wishes`);
    }
  }

  // 4. Flagship recovered IB wings/marks MUST attach to Bip01_Spine1
  for (const wingId of ["88692", "88724", "82027", "82083", "88341", "88510", "88622", "81862", "82353", "85802", "81000"]) {
    const ent = gm.items[wingId];
    assert.ok(ent, `Recovered IB back accessory ${wingId} must exist in gear_manifest`);
    assert.equal(ent.attachBone, "Bip01_Spine1", `Recovered IB back accessory ${wingId} must attach to Bip01_Spine1`);
  }

  // 5. Nasod Battle Suit MK-B binary XET crimson swaps + animated glowing FX + Eve dual-drone parity
  const mkbEls = gm.items["88503"];
  assert.equal(mkbEls?.xet, "Mesh_Elsword_Event_Weapon21A.xet");
  assert.equal(mkbEls?.hasAnimation, true);
  assert.ok((mkbEls?.attachedMeshes?.length ?? 0) >= 1, "MK-B Sword must preserve animated glowing ATTACHED_MESH FX");

  const mkbEve = gm.items["88535"];
  assert.equal(mkbEve?.xet, "Mesh_Eve_Event_Weapon21A.xet");
  assert.equal(mkbEve?.secondaryAttachBone, "Dummy2_Lhand");
  assert.ok(mkbEve?.secondaryPath, "MK-B Eve Drone must compile secondary left-hand drone GLB");
});
