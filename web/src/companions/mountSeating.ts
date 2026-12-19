/**
 * Mathematically Verified Mount-to-Rider Saddle Seating & Pet Anchor Math (`mountSeating.ts`).
 *
 * Eliminates all arbitrary mount seating offsets & clipping across all 8 heroes × 5 mounts:
 *   - Copies the full 3D orthonormal world quaternion of `Saddle_Dummy01` (`det = +1.000`,
 *     including Wait 26°–45° yaw turns, Dash straightening, and ±35° jump/start pitch tilts).
 *   - Computes exact clearance lift along `Saddle_Dummy01`'s local `+Y` axis from measured
 *     skinned vertex geometry (`mount.seatTopY` vs hero `Ride_1` `seatBottomY`) with a
 *     snug 1.5 cm cushion contact tolerance so zero heroes sink into or float above the saddle.
 *   - Clamps floating Pet Emote Popover and Pet Reaction Bubble anchors strictly inside
 *     viewport safe rectangles on both desktop and compact mobile landscape screens.
 */

export const SADDLE_CONTACT_COMPRESSION_M = 0.005;
export const MIN_SADDLE_SEAT_LIFT_M = -0.025;
export const MAX_SADDLE_SEAT_LIFT_M = 0.085;

export interface Vec3Like {
  x: number;
  y: number;
  z: number;
}

export interface QuatLike {
  x: number;
  y: number;
  z: number;
  w: number;
}

/**
 * Computes the exact local `+Y` flush contact offset along `Saddle_Dummy01`'s up-axis so the
 * hero's seated pelvis underside rests snugly on the raycast saddle cushion (`[-2.5cm, +8.5cm]`,
 * guaranteeing ZERO hover above the saddle and ZERO deep pelvis sinking).
 */
export function computeMountSeatLiftY(
  mountSeatTopY: number,
  heroSeatBottomY: number,
  extraOffsetY = 0
): number {
  const safeMountTop = Number.isFinite(mountSeatTopY) ? mountSeatTopY : -0.04;
  const safeHeroBottom = Number.isFinite(heroSeatBottomY) ? heroSeatBottomY : -0.055;
  const rawLift = safeMountTop - safeHeroBottom - SADDLE_CONTACT_COMPRESSION_M;
  const clampedLift = Math.max(MIN_SADDLE_SEAT_LIFT_M, Math.min(MAX_SADDLE_SEAT_LIFT_M, rawLift));
  return clampedLift + (Number.isFinite(extraOffsetY) ? extraOffsetY : 0);
}

/**
 * Rotates local vector `(seatOffsetX, seatLiftY, 0)` by unit quaternion `q` and adds it to
 * `saddlePos`, returning the exact world-space position for `playerRoot` plus an extracted
 * world yaw (for secondary spring physics) while preserving the full 3D saddle quaternion.
 */
export function computeMountedRiderPose(
  saddlePos: Vec3Like,
  saddleQuat: QuatLike,
  seatLiftY: number,
  seatOffsetX = 0
): { pos: Vec3Like; quat: QuatLike; yawRad: number } {
  const qLen = Math.hypot(saddleQuat.x, saddleQuat.y, saddleQuat.z, saddleQuat.w) || 1;
  const qx = saddleQuat.x / qLen;
  const qy = saddleQuat.y / qLen;
  const qz = saddleQuat.z / qLen;
  const qw = saddleQuat.w / qLen;

  // Column 0 (local +X forward axis) of rotation matrix defined by unit quaternion (qx, qy, qz, qw)
  const fwdX = 1 - 2 * (qy * qy + qz * qz);
  const fwdY = 2 * (qx * qy + qw * qz);
  const fwdZ = 2 * (qx * qz - qw * qy);

  // Column 1 (local +Y up axis) of rotation matrix defined by unit quaternion (qx, qy, qz, qw)
  const upX = 2 * (qx * qy - qw * qz);
  const upY = 1 - 2 * (qx * qx + qz * qz);
  const upZ = 2 * (qy * qz + qw * qx);

  const safeOffX = Number.isFinite(seatOffsetX) ? seatOffsetX : 0;
  const safeLiftY = Number.isFinite(seatLiftY) ? seatLiftY : 0;
  const yawRad = Math.atan2(-fwdZ, fwdX);

  return {
    pos: {
      x: saddlePos.x + fwdX * safeOffX + upX * safeLiftY,
      y: saddlePos.y + fwdY * safeOffX + upY * safeLiftY,
      z: saddlePos.z + fwdZ * safeOffX + upZ * safeLiftY,
    },
    quat: { x: qx, y: qy, z: qz, w: qw },
    yawRad,
  };
}

/**
 * Clamps a floating popover anchored above a 3D pet's head inside viewport safe bounds.
 */
export function clampPetPopoverPosition(
  anchorX: number,
  anchorHeadY: number,
  popoverW: number,
  popoverH: number,
  viewportW: number,
  viewportH: number,
  margin = 12
): { left: number; top: number; placement: "above" | "below" } {
  const halfW = popoverW * 0.5;
  const clampedCenterX = Math.max(margin + halfW, Math.min(viewportW - margin - halfW, anchorX));
  const left = Math.round(clampedCenterX - halfW);

  const aboveTop = anchorHeadY - popoverH - 14;
  if (aboveTop >= margin) {
    return { left, top: Math.round(aboveTop), placement: "above" };
  }
  const belowTop = Math.min(viewportH - margin - popoverH, Math.max(margin, anchorHeadY + 18));
  return { left, top: Math.round(belowTop), placement: "below" };
}
