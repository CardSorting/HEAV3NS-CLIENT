/**
 * Automated Node unit tests for Optical Field-of-View & Critically-Damped Spring Zoom
 * (`web/src/scene/cameraZoom.ts`):
 *   - Perceptually uniform exponential magnification (`0.58×` wide vista .. `1.00×` .. `2.15×` close-up)
 *   - Critically-damped 2nd-order spring stability (monotonic convergence, ZERO overshoot)
 *   - STRICT PvP Competitive Parity Invariant: ZERO FOV/dolly zoom allowed in PvP, all mutations
 *     rejected, spring velocity zeroed, and seamless Village zoom restore on return
 *   - Mouse wheel + laptop trackpad `ctrlKey` pinch normalization + mobile touch pinch ratio
 *   - ZERO permanent visible zoom buttons in `index.html` / `elswordHud.css`
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import {
  evaluateFieldCameraRig,
  FieldZoomController,
  FIELD_ZOOM_STORAGE_KEY,
  pinchRatioToZoomStep,
  stepCriticallyDampedSpring,
  wheelDeltaToZoomStep,
} from "../src/scene/cameraZoom.ts";

function createMemoryStorage() {
  const map = new Map();
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => map.set(k, String(v)),
  };
}

test("evaluateFieldCameraRig enforces perceptually uniform optical magnification and safe bounds", () => {
  const def = evaluateFieldCameraRig(0, { compact: false, isPvp: false, isBoutique: false });
  assert.equal(def.fovDeg, 45);
  assert.equal(def.camDist, 9.5);
  assert.equal(def.zoomFactor, 1.0);
  assert.equal(def.zoomAllowed, true);

  const midIn = evaluateFieldCameraRig(0.5, { compact: false, isPvp: false, isBoutique: false });
  const maxIn = evaluateFieldCameraRig(1, { compact: false, isPvp: false, isBoutique: false });
  assert.ok(Math.abs(maxIn.fovDeg - 28) < 0.05);
  assert.ok(Math.abs(maxIn.camDist - 3.85) < 0.01);
  assert.ok(Math.abs(maxIn.zoomFactor - 2.15) < 0.01);
  // Exponential perceptual linearity: ratio(0 -> 0.5) === ratio(0.5 -> 1.0)!
  const ratio1 = midIn.camDist / def.camDist;
  const ratio2 = maxIn.camDist / midIn.camDist;
  assert.ok(Math.abs(ratio1 - ratio2) < 1e-6, `Expected uniform perceptual ratio, got ${ratio1} vs ${ratio2}`);

  const maxOut = evaluateFieldCameraRig(-1, { compact: false, isPvp: false, isBoutique: false });
  assert.ok(Math.abs(maxOut.fovDeg - 62) < 0.05);
  assert.ok(Math.abs(maxOut.camDist - 15.6) < 0.01);
  assert.ok(Math.abs(maxOut.zoomFactor - 0.58) < 0.01);

  // Over-range & NaN safety
  assert.ok(Math.abs(evaluateFieldCameraRig(99, { compact: false, isPvp: false, isBoutique: false }).fovDeg - 28) < 0.05);
  assert.ok(Math.abs(evaluateFieldCameraRig(-99, { compact: false, isPvp: false, isBoutique: false }).fovDeg - 62) < 0.05);
  assert.equal(evaluateFieldCameraRig(Number.NaN, { compact: false, isPvp: false, isBoutique: false }).fovDeg, 45);
});

test("stepCriticallyDampedSpring converges smoothly and monotonically with ZERO overshoot", () => {
  let value = 0;
  let velocity = 0;
  for (let i = 0; i < 60; i++) {
    const prev = value;
    ({ value, velocity } = stepCriticallyDampedSpring(value, velocity, 1.0, 0.016, 15.0));
    assert.ok(value >= prev - 1e-9, `Spring moved backward at step ${i}: ${prev} -> ${value}`);
    assert.ok(value <= 1.0 + 1e-6, `Critically damped spring overshot target at step ${i}: ${value}`);
  }
  assert.equal(value, 1.0);
  assert.equal(velocity, 0);
});

test("STRICT PvP COMPETITIVE PARITY: PvP hard-locks canonical FOV & distance and rejects all zoom mutations", () => {
  const storage = createMemoryStorage();
  const ctrl = new FieldZoomController(storage);

  // Player zooms all the way OUT in Ruben Village (step realistic 60fps spring frames)
  assert.equal(ctrl.setTargetNormalized(-1), true);
  let rig = ctrl.tick(0.016, { compact: false, isPvp: false, isBoutique: false });
  for (let i = 0; i < 50; i++) {
    rig = ctrl.tick(0.016, { compact: false, isPvp: false, isBoutique: false });
  }
  assert.ok(rig.fovDeg > 61.5, `Expected wide village FOV ~62°, got ${rig.fovDeg}`);

  // Enter PvP Arena -> FOV & distance MUST immediately lock to exact canonical PvP framing!
  ctrl.setPvpLocked(true);
  assert.equal(ctrl.isAllowed(), false);
  assert.equal(ctrl.nudgeWheel(-120, 0, false), false, "Mouse wheel zoom must be rejected in PvP");
  assert.equal(ctrl.nudgeWheel(-15, 0, true), false, "Trackpad pinch zoom must be rejected in PvP");
  assert.equal(ctrl.applyPinch(100, 180), false, "Touch pinch zoom must be rejected in PvP");
  assert.equal(ctrl.stepIn(), false, "Step-in zoom must be rejected in PvP");
  assert.equal(ctrl.stepOut(), false, "Step-out zoom must be rejected in PvP");
  assert.equal(ctrl.reset(), false, "Reset must be ignored while PvP-locked");
  assert.equal(ctrl.setTargetNormalized(1), false, "Direct target mutation must be rejected in PvP");

  const pvpDesk = ctrl.tick(0.016, { compact: false, isPvp: true, isBoutique: false });
  assert.equal(pvpDesk.fovDeg, 45, "Desktop PvP FOV must stay locked at canonical 45°");
  assert.equal(pvpDesk.camDist, 11.4, "Desktop PvP camera distance must stay locked at 11.4m");
  assert.equal(pvpDesk.zoomAllowed, false);

  const pvpMob = ctrl.tick(0.016, { compact: true, isPvp: true, isBoutique: false });
  assert.equal(pvpMob.fovDeg, 48, "Compact PvP FOV must stay locked at canonical 48°");
  assert.equal(pvpMob.camDist, 12.2, "Compact PvP camera distance must stay locked at 12.2m");
  assert.equal(pvpMob.zoomAllowed, false);

  // Return to Ruben Village -> saved Village zoom smoothly restores without pop!
  ctrl.setPvpLocked(false);
  assert.equal(ctrl.isAllowed(), true);
  const firstFrameBack = ctrl.tick(0.016, { compact: false, isPvp: false, isBoutique: false });
  assert.ok(firstFrameBack.fovDeg > 45 && firstFrameBack.fovDeg < 50, "Zoom should ease smoothly back from 45°");
  for (let i = 0; i < 60; i++) {
    rig = ctrl.tick(0.016, { compact: false, isPvp: false, isBoutique: false });
  }
  assert.ok(Math.abs(rig.fovDeg - 62) < 0.2, `Expected restored wide Village FOV ~62°, got ${rig.fovDeg}`);
});

test("Wheel/trackpad/pinch normalization, persistence, and zero-visible-zoom-buttons invariants hold cleanly", () => {
  // Wheel UP / Trackpad spread zooms IN (+); Wheel DOWN / Trackpad pinch zooms OUT (-)
  assert.ok(wheelDeltaToZoomStep(-100, 0, false) > 0);
  assert.ok(wheelDeltaToZoomStep(100, 0, false) < 0);
  assert.ok(wheelDeltaToZoomStep(-3, 1, false) > 0);
  assert.equal(wheelDeltaToZoomStep(0, 0, false), 0);
  // Trackpad ctrlKey pinch has higher sensitivity than mouse wheel for small fractional deltas
  assert.ok(
    wheelDeltaToZoomStep(-10, 0, true) > wheelDeltaToZoomStep(-10, 0, false) * 4,
    "Trackpad pinch must amplify small fractional deltas smoothly"
  );

  // Mobile 2-finger pinch ratio
  assert.ok(pinchRatioToZoomStep(120, 180) > 0);
  assert.ok(pinchRatioToZoomStep(180, 120) < 0);
  assert.equal(pinchRatioToZoomStep(5, 100), 0);

  // Persistence across reload
  const storage = createMemoryStorage();
  const c1 = new FieldZoomController(storage);
  c1.stepIn();
  c1.stepIn();
  assert.ok(storage.getItem(FIELD_ZOOM_STORAGE_KEY) !== null);
  const c2 = new FieldZoomController(storage);
  assert.ok(
    Math.abs(c2.getSnapshot().targetNormalized - c1.getSnapshot().targetNormalized) < 0.002,
    "Saved Village FOV zoom must persist cleanly across reloads"
  );

  // ZERO visible zoom buttons in HTML/CSS + ephemeral whisper is pointer-events:none & hidden in PvP!
  const indexHtml = fs.readFileSync(path.resolve(import.meta.dirname, "../index.html"), "utf8");
  const hudCss = fs.readFileSync(path.resolve(import.meta.dirname, "../src/ui/elswordHud.css"), "utf8");
  assert.ok(!indexHtml.includes("btn-fov-in"), "Zoom-in button must not exist on screen");
  assert.ok(!indexHtml.includes("btn-fov-out"), "Zoom-out button must not exist on screen");
  assert.ok(!indexHtml.includes("el-field-zoom"), "Permanent zoom button bar must not exist");
  assert.ok(indexHtml.includes("el-fov-whisper"), "Ephemeral non-interactive whisper must exist");
  assert.match(hudCss, /#el-fov-whisper\s*\{[^}]*pointer-events:\s*none;/);
  assert.ok(hudCss.includes("body.pvp-active #el-fov-whisper"), "PvP mode must hard-hide zoom whisper");
});
