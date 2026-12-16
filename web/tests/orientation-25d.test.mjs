/**
 * Regression tests for 2.5D LineMap character yaw alignment.
 * Verifies local +X forward maps strictly along the 2.5D RH rail tangent (not perpendicular 3D depth).
 */
import assert from "node:assert/strict";
import test from "node:test";
import { compute25DCharacterYaw } from "../src/scene/orientation.ts";

function rotateLocalPlusX(yaw) {
  // Three.js RH Y-up: R_y(yaw) * (1, 0, 0) = (cos(yaw), 0, -sin(yaw))
  return [Math.cos(yaw), 0, -Math.sin(yaw)];
}

test("compute25DCharacterYaw aligns local +X strictly along flat 2.5D rail (right and left)", () => {
  const flatLh = [1, 0, 0];

  const yawRight = compute25DCharacterYaw(flatLh, true);
  const fwdRight = rotateLocalPlusX(yawRight);
  assert.ok(Math.abs(fwdRight[0] - 1) < 1e-6, `Expected +X forward right, got ${fwdRight}`);
  assert.ok(Math.abs(fwdRight[2]) < 1e-6, `Expected zero Z depth stride, got ${fwdRight}`);

  const yawLeft = compute25DCharacterYaw(flatLh, false);
  const fwdLeft = rotateLocalPlusX(yawLeft);
  assert.ok(Math.abs(fwdLeft[0] + 1) < 1e-6, `Expected -X forward left, got ${fwdLeft}`);
  assert.ok(Math.abs(fwdLeft[2]) < 1e-6, `Expected zero Z depth stride, got ${fwdLeft}`);
});

test("compute25DCharacterYaw aligns local +X along curved Ruben Village LineMap segments", () => {
  // Ruben Line #0 (LH delta = +265.5, 0, +171.7 -> unit LH [0.8398, 0, 0.5429] -> RH [0.8398, 0, -0.5429])
  const seg0Lh = [0.8398, 0, 0.5429];
  const fwdR = rotateLocalPlusX(compute25DCharacterYaw(seg0Lh, true));
  assert.ok(Math.abs(fwdR[0] - 0.8398) < 1e-4, `Expected RH tx=0.8398, got ${fwdR}`);
  assert.ok(Math.abs(fwdR[2] - -0.5429) < 1e-4, `Expected RH tz=-0.5429, got ${fwdR}`);

  const fwdL = rotateLocalPlusX(compute25DCharacterYaw(seg0Lh, false));
  assert.ok(Math.abs(fwdL[0] + 0.8398) < 1e-4, `Expected RH tx=-0.8398, got ${fwdL}`);
  assert.ok(Math.abs(fwdL[2] - 0.5429) < 1e-4, `Expected RH tz=+0.5429, got ${fwdL}`);

  // Ruben Line #11 (LH unit [0.8285, 0, -0.5601] -> RH [0.8285, 0, +0.5601])
  const seg11Lh = [0.8285, 0, -0.5601];
  const yaw11R = compute25DCharacterYaw(seg11Lh, true);
  const yaw11L = compute25DCharacterYaw(seg11Lh, false);
  const diff = Math.abs(Math.atan2(Math.sin(yaw11L - yaw11R), Math.cos(yaw11L - yaw11R)));
  assert.ok(Math.abs(diff - Math.PI) < 1e-6, `Expected exact PI flip between right/left, got ${diff}`);
});
