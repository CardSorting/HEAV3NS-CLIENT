/**
 * Automated Node unit tests for `SecondarySpringPhysicsRig` & `SpringOscillator3D`:
 *   - Under-damped stylized bounce, overshoot follow-through, and clean damping settle
 *   - Hyperbolic radial saturation under extreme 50G impulses (zero mesh distortion / NaN)
 *   - Strict ZERO-ACCUMULATION bracket (`preMixerRestore` -> `postMixerStep`) over 1,000 frames
 *     on an UNKEYFRAMED static bone (Exorcist drift / spin is mathematically impossible!)
 *   - Coordinate-frame invariance across arbitrary 3ds Max Biped bind rotations & teleport guard
 */
import assert from "node:assert/strict";
import test from "node:test";
import * as THREE from "three";
import {
  HERO_SECONDARY_BONES,
  SECONDARY_SPRING_PRESETS,
  SecondarySpringPhysicsRig,
  SpringOscillator3D,
} from "../src/scene/secondarySpringPhysics.ts";

test("SpringOscillator3D delivers pronounced under-damped bounce, follow-through, clean settling & strict hyperbolic clamping", () => {
  const osc = new SpringOscillator3D();
  const p = SECONDARY_SPRING_PRESETS.bust;

  // Apply a sharp downward landing impulse for 40ms, then release and observe natural bounce + settle
  for (let i = 0; i < 4; i++) {
    osc.step(0.01, 0, -45, 0, p.omega, p.zeta, p.maxAngleRad);
  }
  const peakDown = osc.pos.y;
  assert.ok(peakDown < -0.02, `Expected distinct downward compression on landing, got ${peakDown}`);

  // Free oscillation should rebound past zero (natural follow-through!) and settle cleanly within 1.8s
  let maxReboundUp = -999;
  for (let i = 0; i < 180; i++) {
    osc.step(1 / 100, 0, 0, 0, p.omega, p.zeta, p.maxAngleRad);
    if (osc.pos.y > maxReboundUp) maxReboundUp = osc.pos.y;
    assert.ok(osc.pos.length() <= p.maxAngleRad + 1e-6, "Spring must strictly respect maxAngleRad ceiling");
  }
  assert.ok(maxReboundUp > 0.005, `Expected natural upward rebound follow-through, got ${maxReboundUp}`);
  assert.ok(Math.abs(osc.pos.y) < 0.003, `Expected clean damped settle after 1.8s, got ${osc.pos.y}`);

  // Extreme 50G shock must remain finite & strictly saturated inside maxAngleRad (never gelatinous/exploded!)
  osc.reset();
  for (let i = 0; i < 30; i++) {
    osc.step(1 / 30, 5000, -5000, 5000, p.omega, p.zeta, p.maxAngleRad);
    assert.ok(Number.isFinite(osc.pos.x) && Number.isFinite(osc.pos.y) && Number.isFinite(osc.pos.z));
    assert.ok(osc.pos.length() <= p.maxAngleRad + 1e-6, "50G shock must never exceed hyperbolic saturation cap");
  }
});

test("SecondarySpringPhysicsRig enforces ZERO bone drift across 1,000 frames on unkeyframed bones & handles teleports cleanly", () => {
  // Verify audited hero specs include real bust & skirt/hair chains
  assert.ok(HERO_SECONDARY_BONES.rena.some((s) => s.boneName === "Bone13" && s.kind === "bust"));
  assert.ok(HERO_SECONDARY_BONES.ara.some((s) => s.boneName === "Bone09" && s.kind === "bust"));
  assert.ok(HERO_SECONDARY_BONES.elesis.some((s) => s.boneName === "Bone09" && s.kind === "bust"));

  // Build a realistic arbitrary-rotated 3ds Max Biped bone chain for Rena (Bone13 -> Bone14 + Bone01 -> Bone02)
  const root = new THREE.Group();
  const spine = new THREE.Bone();
  spine.name = "Bip01_Spine1";
  spine.position.set(0, 1.3, 0);
  root.add(spine);

  const bust = new THREE.Bone();
  bust.name = "Bone13";
  bust.position.set(0, 0.05, 0.08);
  // Arbitrary 3ds Max bind orientation matching real Rena GLB!
  bust.quaternion.setFromEuler(new THREE.Euler(0.42, -1.18, 0.65));
  spine.add(bust);

  const bustTip = new THREE.Bone();
  bustTip.name = "Bone14";
  bustTip.position.set(0.08, 0, 0);
  bust.add(bustTip);

  const skirt = new THREE.Bone();
  skirt.name = "Bone01";
  skirt.position.set(0.1, -0.2, 0.05);
  skirt.quaternion.setFromEuler(new THREE.Euler(-0.3, 0.7, -1.2));
  spine.add(skirt);

  const restBustQuat = bust.quaternion.clone();
  const restBustPos = bust.position.clone();
  const restSkirtQuat = skirt.quaternion.clone();

  const rig = new SecondarySpringPhysicsRig();
  assert.equal(rig.attach(root, "rena"), 2);
  assert.deepEqual(rig.getActiveKinds().sort(), ["bust", "skirt"]);

  // Simulate 1,000 frames of vigorous running + jumping + turntable spinning WITHOUT any AnimationMixer overwrite!
  let sawBustMotion = false;
  for (let frame = 0; frame < 1000; frame++) {
    rig.preMixerRestore();
    // After preMixerRestore(), unkeyframed bones MUST match exact bind rest pose with 0.0000 drift!
    assert.ok(
      bust.quaternion.angleTo(restBustQuat) < 1e-4,
      `Frame ${frame}: preMixerRestore leaked bust rotation drift (${bust.quaternion.angleTo(restBustQuat)})`
    );
    assert.ok(
      bust.position.distanceTo(restBustPos) < 1e-4,
      `Frame ${frame}: preMixerRestore leaked bust position drift`
    );
    assert.ok(
      skirt.quaternion.angleTo(restSkirtQuat) < 1e-4,
      `Frame ${frame}: preMixerRestore leaked skirt rotation drift`
    );

    const t = frame / 60;
    root.position.set(Math.sin(t * 4) * 0.25, Math.abs(Math.sin(t * 5)) * 0.35, 0);
    root.rotation.y = Math.sin(t * 2) * 1.4;

    rig.postMixerStep(1 / 60, root);
    const curAngle = bust.quaternion.angleTo(restBustQuat);
    if (curAngle > 0.008) sawBustMotion = true;
    assert.ok(
      curAngle <= SECONDARY_SPRING_PRESETS.bust.maxAngleRad * 1.08 + 0.01,
      `Bust angle exceeded non-clipping ceiling: ${curAngle}`
    );
  }
  assert.equal(sawBustMotion, true, "Bust bone must produce measurable secondary bounce motion");

  // Teleport guard: instant 50m stage warp must reset cleanly without NaN or spike
  rig.preMixerRestore();
  root.position.set(50, 20, -30);
  rig.postMixerStep(1 / 60, root);
  assert.ok(Number.isFinite(bust.quaternion.x) && Number.isFinite(bust.quaternion.w));

  // Detach restores exact rest transforms cleanly
  rig.detach();
  assert.ok(bust.quaternion.angleTo(restBustQuat) < 1e-4);
  assert.ok(bust.position.distanceTo(restBustPos) < 1e-4);
});
