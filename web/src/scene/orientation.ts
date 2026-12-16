/**
 * 2.5D LineMap character orientation math.
 *
 * Empirically verified against native `d3dx9_43.dll` (`D3DXMatrixTransformation`) on
 * `Motion_Elsword_Field.x` (`Wait2`, `Walk`, `Dash`):
 *   - Character local forward axis is `+X` (feet stride along X, knees bend toward +X, toes point +X).
 *   - Character local hip/depth axis is `Z` (left hip `-Z`, right hip `+Z` in glTF/Three.js RH).
 *   - In Three.js RH Y-up coordinates, `R_y(yaw) * (+1, 0, 0) = (cos(yaw), 0, -sin(yaw))`.
 *   - Therefore aligning local `+X` along horizontal RH rail tangent `(tx, 0, tz)` requires `atan2(-tz, tx)`.
 */
export function compute25DCharacterYaw(
  tangentLh: readonly [number, number, number],
  isRight: boolean
): number {
  const dir = isRight ? 1 : -1;
  const tx = tangentLh[0] * dir;
  const tz = -tangentLh[2] * dir;
  return Math.atan2(-tz, tx);
}
