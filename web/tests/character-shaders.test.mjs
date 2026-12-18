/**
 * Automated Node unit tests for Elsword's Matte Anime Cel Shader & KOG BlackEdge system.
 * Enforces anti-gloss, energy conservation, shared uniform binding, transparency resilience,
 * and GPU resource disposal invariants.
 */
import assert from "node:assert/strict";
import test from "node:test";
import * as THREE from "three";
import {
  applyElswordCharacterShader,
  CHARACTER_SHADER_PRESETS,
  createShaderGlobals,
  disposeShadedObjectTree,
  getCharacterShaderRole,
  getWhiteFallbackTexture,
  syncLinkedOutlineVisibility,
} from "../src/scene/characterShaders.ts";

test("getCharacterShaderRole classifies face, hair, body, weapon, and accessory meshes accurately", () => {
  assert.equal(getCharacterShaderRole("Face"), "face");
  assert.equal(getCharacterShaderRole("Hair"), "hair");
  assert.equal(getCharacterShaderRole("Gear_81025", "Hair Shadow Incubus Hair"), "hair");
  assert.equal(getCharacterShaderRole("UpBody"), "body");
  assert.equal(getCharacterShaderRole("Weapon"), "weapon");
  assert.equal(getCharacterShaderRole("Gear_81020", "weapon_visual Shadow Incubus Nightmare Sword"), "weapon");
  assert.equal(getCharacterShaderRole("Gear_81000", "back_acc Salvatore Denif Wings"), "accessory");
  assert.equal(getCharacterShaderRole("Gear_90001", "head_acc Archangel Crown"), "accessory");
});

test("CHARACTER_SHADER_PRESETS enforce strict matte anti-gloss and flat anime cel invariants", () => {
  const { face, hair, body, weapon, accessory } = CHARACTER_SHADER_PRESETS;

  // Face and clothing/body MUST be 100% matte (zero plastic Blinn-Phong specular!)
  assert.equal(face.specStrength, 0.0);
  assert.equal(body.specStrength, 0.0);

  // Subtle flat cel accents on hair/weapon/accessory stay strictly bounded (never glossy/chrome)
  assert.ok(hair.specStrength > 0 && hair.specStrength <= 0.06);
  assert.ok(weapon.specStrength > 0 && weapon.specStrength <= 0.15);
  assert.ok(accessory.specStrength > 0 && accessory.specStrength <= 0.08);

  // Razor-thin Fresnel silhouette exponents + PBR 1/PI matched matte shadow floors + ~0.8-1.5px outlines
  for (const [name, p] of Object.entries(CHARACTER_SHADER_PRESETS)) {
    assert.ok(p.rimPower >= 5.0, `${name} rimPower must be >= 5.0`);
    assert.ok(p.rimStrength <= 0.06, `${name} rimStrength must be <= 0.06 in normal state`);
    assert.ok(p.shadowFloor >= 0.24 && p.shadowFloor <= 0.55, `${name} linear shadowFloor matched to PBR 1/PI`);
    assert.ok(p.outlineWidth >= 0.007 && p.outlineWidth <= 0.018, `${name} outlineWidth calibrated for 9.5m gameplay camera`);
  }

  // Face stays flatter/softer than body and weapon
  assert.ok(face.shadowFloor > body.shadowFloor);
  assert.ok(face.outlineWidth < body.outlineWidth);

  const globals = createShaderGlobals();
  assert.ok(Math.abs(globals.uSunDir.value.length() - 1.0) < 1e-5);
  assert.equal(globals.uRimBoost.value, 1.0);
  assert.ok(globals.uPlayerFootY.value >= 0);
});

test("applyElswordCharacterShader binds direct shared globals, handles transparency, and disposes cleanly", () => {
  const globals = createShaderGlobals();

  // 1. Standard opaque/masked body mesh gets matte cel material, depth material, and KOG outline
  const parent = new THREE.Group();
  const bodyGeo = new THREE.BoxGeometry(1, 1, 1);
  const bodyMat = new THREE.MeshStandardMaterial({ color: 0xffffff });
  const bodyMesh = new THREE.Mesh(bodyGeo, bodyMat);
  bodyMesh.name = "UpBody";
  parent.add(bodyMesh);

  const outline = applyElswordCharacterShader(bodyMesh, globals, "UpBody", 4);
  assert.ok(outline, "opaque mesh should receive a KOG BlackEdge outline mesh");
  assert.equal(bodyMesh.castShadow, true);
  assert.ok(bodyMesh.customDepthMaterial instanceof THREE.MeshDepthMaterial);

  const toonMat = bodyMesh.material;
  // Shared reactive uniform references MUST NOT be cloned!
  assert.strictEqual(toonMat.uniforms.uSunDir, globals.uSunDir);
  assert.strictEqual(toonMat.uniforms.uRimColor, globals.uRimColor);
  assert.strictEqual(toonMat.uniforms.uRimBoost, globals.uRimBoost);
  assert.strictEqual(toonMat.uniforms.uPlayerFootY, globals.uPlayerFootY);
  assert.strictEqual(toonMat.uniforms.uTime, globals.uTime);

  const outlineMat = outline.material;
  assert.strictEqual(outlineMat.uniforms.uOutlineColor, globals.uOutlineColor);

  // Linked visibility sync
  bodyMesh.visible = false;
  syncLinkedOutlineVisibility(bodyMesh);
  assert.equal(outline.visible, false);

  // 2. Purely translucent energy mesh skips black outline & solid shadow casting
  const fxMesh = new THREE.Mesh(
    new THREE.PlaneGeometry(1, 1),
    new THREE.MeshStandardMaterial({ transparent: true, alphaTest: 0 })
  );
  fxMesh.name = "Aura_Wing";
  const fxOutline = applyElswordCharacterShader(fxMesh, globals, "back_acc Aura Wing", 4);
  assert.equal(fxOutline, null, "translucent alpha-blended mesh must skip opaque ink outline");
  assert.equal(fxMesh.castShadow, false);
  assert.equal(fxMesh.material.depthWrite, false);

  // 3. Explicit RepeatWrapping & mirrored negative-scale outline culling flip (fixes Archangel's Wing / Fox Tail!)
  const clampTex = new THREE.DataTexture(new Uint8Array([255, 128, 64, 255]), 1, 1, THREE.RGBAFormat);
  clampTex.wrapS = THREE.ClampToEdgeWrapping;
  clampTex.wrapT = THREE.ClampToEdgeWrapping;
  const mirroredGroup = new THREE.Group();
  mirroredGroup.scale.set(1, 1, -1);
  const mirroredWing = new THREE.Mesh(
    new THREE.BoxGeometry(1, 1, 1),
    new THREE.MeshStandardMaterial({ map: clampTex })
  );
  mirroredWing.name = "Wing_Mirrored";
  mirroredGroup.add(mirroredWing);
  const mirroredOutline = applyElswordCharacterShader(mirroredWing, globals, "back_acc Archangel Wing", 4);
  assert.ok(mirroredOutline, "mirrored wing should receive an outline mesh");
  assert.equal(clampTex.wrapS, THREE.RepeatWrapping, "shader must force RepeatWrapping on wrapS");
  assert.equal(clampTex.wrapT, THREE.RepeatWrapping, "shader must force RepeatWrapping on wrapT");
  assert.equal(
    mirroredOutline.material.side,
    THREE.FrontSide,
    "negative-determinant mirrored mesh must flip outline culling to FrontSide so ink stays behind silhouette"
  );
  disposeShadedObjectTree(mirroredGroup);

  // 4. Disposal cleans customDepthMaterial and parent link without breaking shared white fallback
  const fallbackBefore = getWhiteFallbackTexture();
  disposeShadedObjectTree(bodyMesh);
  assert.equal(bodyMesh.parent, null);
  assert.equal(bodyMesh.customDepthMaterial, undefined);
  assert.strictEqual(getWhiteFallbackTexture(), fallbackBefore);
});
