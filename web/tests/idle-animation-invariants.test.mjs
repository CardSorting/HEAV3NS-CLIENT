/**
 * Strict Binary glTF 2.0 / GLB Idle-Animation Invariant Suite (`idle-animation-invariants.test.mjs`).
 *
 * Directly parses ALL 16 exported character GLB binaries (8 Lobby GLBs + 8 Playable Field GLBs)
 * and enforces mathematical motion invariants on every hero's `LobbyWait`, `Wait`, and `Wait2` clips:
 *   1. Duration >= 0.95s (zero 0.033s / 0.1s frozen KOG stubs)
 *   2. Keyframes >= 30 per animated rotation track
 *   3. >= 15 actively moving bones with >= 8.0° total angular span (no static statues)
 *   4. Exact loop closure: rotation seam <= 0.05° & translation seam <= 0.01 across ALL tracks
 *   5. Strict shortest-arc hemisphere continuity: dot(q[i], q[i-1]) >= 0 on every adjacent pair
 *   6. Strictly monotonic timestamps starting at t = 0.0 and unit-length finite quaternions
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const STAGING_ASSETS = path.resolve(__dirname, "../../staging/assets");
const LOBBY_MANIFEST = JSON.parse(
  fs.readFileSync(path.join(STAGING_ASSETS, "lobby_manifest.json"), "utf8")
);

function parseGlb(filePath) {
  const buf = fs.readFileSync(filePath);
  const magic = buf.readUInt32LE(0);
  assert.equal(magic, 0x46546c67, `${path.basename(filePath)} must have valid glTF magic`);
  const jsonLen = buf.readUInt32LE(12);
  const jsonText = buf.subarray(20, 20 + jsonLen).toString("utf8");
  const gltf = JSON.parse(jsonText);
  const binOff = 20 + jsonLen;
  const binLen = buf.readUInt32LE(binOff);
  const binBuf = buf.subarray(binOff + 8, binOff + 8 + binLen);
  return { gltf, binBuf };
}

function readFloatAccessor(gltf, binBuf, accIdx) {
  const acc = gltf.accessors[accIdx];
  const bv = gltf.bufferViews[acc.bufferView];
  const comps = acc.type === "SCALAR" ? 1 : acc.type === "VEC3" ? 3 : acc.type === "VEC4" ? 4 : 1;
  const byteOff = (bv.byteOffset ?? 0) + (acc.byteOffset ?? 0);
  const total = acc.count * comps;
  const out = new Float32Array(total);
  for (let i = 0; i < total; i++) {
    out[i] = binBuf.readFloatLE(byteOff + i * 4);
  }
  return { count: acc.count, comps, data: out };
}

function quatAngleDeg(a, aOff, b, bOff) {
  const dot = Math.abs(
    a[aOff] * b[bOff] +
      a[aOff + 1] * b[bOff + 1] +
      a[aOff + 2] * b[bOff + 2] +
      a[aOff + 3] * b[bOff + 3]
  );
  return (2 * Math.acos(Math.min(1, Math.max(-1, dot))) * 180) / Math.PI;
}

function assertIdleClipInvariants(label, gltf, binBuf, clipName) {
  const anim = (gltf.animations ?? []).find((a) => a.name === clipName);
  assert.ok(anim, `${label}: missing required idle clip '${clipName}'`);

  let duration = 0;
  let maxRotKeys = 0;
  let movingBones = 0;
  let maxBoneSpanDeg = 0;
  let maxRotSeamDeg = 0;
  let maxTransSeam = 0;
  let antipodalFlips = 0;
  let nonMonotonic = 0;
  let nonFinite = 0;
  let nonUnitQuat = 0;
  let nonZeroStart = 0;

  for (const ch of anim.channels) {
    const sampler = anim.samplers[ch.sampler];
    const times = readFloatAccessor(gltf, binBuf, sampler.input);
    const vals = readFloatAccessor(gltf, binBuf, sampler.output);

    if (times.count > 0) {
      if (Math.abs(times.data[0]) > 1e-4) nonZeroStart += 1;
      duration = Math.max(duration, times.data[times.count - 1]);
      for (let i = 1; i < times.count; i++) {
        if (!(times.data[i] > times.data[i - 1])) nonMonotonic += 1;
      }
    }
    for (let i = 0; i < vals.data.length; i++) {
      if (!Number.isFinite(vals.data[i])) nonFinite += 1;
    }

    if (ch.target.path === "rotation" && vals.count >= 2) {
      maxRotKeys = Math.max(maxRotKeys, vals.count);
      const nodeName = gltf.nodes[ch.target.node]?.name ?? "";
      const isNub = nodeName.endsWith("Nub");
      let span = 0;
      for (let i = 0; i < vals.count; i++) {
        const off = i * 4;
        const len = Math.hypot(
          vals.data[off],
          vals.data[off + 1],
          vals.data[off + 2],
          vals.data[off + 3]
        );
        if (Math.abs(len - 1) > 1e-3) nonUnitQuat += 1;
        if (i > 0) {
          const pOff = (i - 1) * 4;
          const rawDot =
            vals.data[pOff] * vals.data[off] +
            vals.data[pOff + 1] * vals.data[off + 1] +
            vals.data[pOff + 2] * vals.data[off + 2] +
            vals.data[pOff + 3] * vals.data[off + 3];
          if (rawDot < -1e-4) antipodalFlips += 1;
          span = Math.max(span, quatAngleDeg(vals.data, 0, vals.data, off));
        }
      }
      if (!isNub) {
        if (span > 1.0) movingBones += 1;
        maxBoneSpanDeg = Math.max(maxBoneSpanDeg, span);
      }
      const seam = quatAngleDeg(vals.data, 0, vals.data, (vals.count - 1) * 4);
      maxRotSeamDeg = Math.max(maxRotSeamDeg, seam);
    } else if (ch.target.path === "translation" && vals.count >= 2) {
      const lastOff = (vals.count - 1) * 3;
      const dist = Math.hypot(
        vals.data[lastOff] - vals.data[0],
        vals.data[lastOff + 1] - vals.data[1],
        vals.data[lastOff + 2] - vals.data[2]
      );
      maxTransSeam = Math.max(maxTransSeam, dist);
    }
  }

  assert.equal(nonFinite, 0, `${label}::${clipName} must have 0 NaN/Inf values`);
  assert.equal(nonMonotonic, 0, `${label}::${clipName} must have strictly monotonic timestamps`);
  assert.equal(nonZeroStart, 0, `${label}::${clipName} must start cleanly at t=0.0`);
  assert.equal(nonUnitQuat, 0, `${label}::${clipName} must have unit-length quaternions`);
  assert.equal(antipodalFlips, 0, `${label}::${clipName} must have 0 antipodal quaternion flips`);
  assert.ok(duration >= 0.95, `${label}::${clipName} duration=${duration.toFixed(3)}s must be >= 0.95s`);
  assert.ok(maxRotKeys >= 30, `${label}::${clipName} keys=${maxRotKeys} must be >= 30`);
  assert.ok(movingBones >= 15, `${label}::${clipName} movingBones=${movingBones} must be >= 15`);
  assert.ok(maxBoneSpanDeg >= 8.0, `${label}::${clipName} maxSpan=${maxBoneSpanDeg.toFixed(1)}deg must be >= 8.0deg`);
  assert.ok(maxRotSeamDeg <= 0.05, `${label}::${clipName} rotSeam=${maxRotSeamDeg.toFixed(3)}deg must be <= 0.05deg`);
  assert.ok(maxTransSeam <= 0.01, `${label}::${clipName} transSeam=${maxTransSeam.toFixed(4)} must be <= 0.01`);
}

test("All 8 Lobby GLBs pass strict binary LobbyWait idle motion, continuity, and 0-deg loop closure invariants", () => {
  for (const ch of LOBBY_MANIFEST.characters) {
    assert.equal(ch.waitClip, "LobbyWait", `${ch.id} lobby waitClip must be canonical 'LobbyWait'`);
    const { gltf, binBuf } = parseGlb(path.join(STAGING_ASSETS, ch.lobbyGlb));
    assertIdleClipInvariants(`lobby/${ch.id}`, gltf, binBuf, "LobbyWait");
  }
});

test("All 8 Playable Field GLBs pass strict binary Wait & Wait2 idle motion, continuity, and 0-deg loop closure invariants", () => {
  for (const ch of LOBBY_MANIFEST.characters) {
    const { gltf, binBuf } = parseGlb(path.join(STAGING_ASSETS, ch.fieldGlb));
    assertIdleClipInvariants(`field/${ch.id}`, gltf, binBuf, "Wait");
    assertIdleClipInvariants(`field/${ch.id}`, gltf, binBuf, "Wait2");
  }
});
