<!-- [LAYER: UI] -->
# KOG Animation Container (`KAC`) v0x0100 — Binary Decoding Specification

**Status:** `VERIFIED` (Disassembled from `x2.exe`, verified across `998 / 998` KSM+KAC files / `35,912,497` keyframes with `0` errors, and cross-validated against native `d3dx9_43.dll`).  
**Baseline Executable:** `c:/Users/media/Downloads/JoySwordCloud/client/data/x2.exe` (`SHA-256: fe84cc1a95fc38b6d0d441997298828b133c7645e10a879978903e504d52d2f1`, fixed `ImageBase: 0x32830000`).

---

## 1. Binary Evidence Anchors in `x2.exe`

| Function / Data | Virtual Address (`x2.exe`) | Role |
|---|---|---|
| KAC Container Loader | `0x329227b0..0x32922930` (`'KAC '` check at `0x329227e5`) | Validates `KAC ` magic + version `0x100`, creates `ID3DXAnimationController` (`0x329228b1`), iterates clips calling `0x329220d0`. |
| KAC Clip Loader | `0x329220d0..0x329226df` | Branches on `clip_type == 0` (`D3DXCreateKeyframedAnimationSet` @ `0x329221b8`) vs `clip_type == 1` (`D3DXCreateBuffer` @ `0x32922603` -> `D3DXCreateCompressedAnimationSet` @ `0x32922688`). |
| **KAC Track Decoder** | **`0x3291dff0..0x3291e20b`** | Decodes bitmask-delta SRT keyframes into `D3DXKEY_VECTOR3` (Scale, Translation) and `D3DXKEY_QUATERNION` (Rotation). |
| Default Scale Constant | `0x3345fcfc` (`.data`) | `(1.0f, 1.0f, 1.0f)` |
| Default Rotation Constant | `0x3345fd08` (`.data`) | `(0.0f, 0.0f, 0.0f, 1.0f)` (`x, y, z, w`) |
| Default Translation Constant | `0x3347b424` (`.data` BSS) | `(0.0f, 0.0f, 0.0f)` |

---

## 2. Container Layout (Embedded Inside `KSM` v0x0200 at `u32[2]`)

All multi-byte values are **Little-Endian**.

```text
Offset  Size        Type      Field
0x00    4           char[4]   magic = "KAC " (0x2043414B)
0x04    4           u32       version = 0x00000100
0x08    4           u32       clip_count
0x0C    4*N         u32[N]    clip_offsets[0..clip_count] (relative to start of KAC)
```

### Clip Header (at `KAC + clip_offsets[i]`)

```text
Offset  Size        Type      Field
+0x00   4           u32       name_offset (relative to start of KAC; points to [u32 len][ascii len bytes])
+0x04   4           u32       clip_type (0 = KOG Keyframed SRT, 1 = Raw D3DXCompressedAnimationSet)
+0x08   8           f64       ticks_per_second (standard 4800.0)
+0x10   4           u32       playback_type (0 = LOOP, 1 = ONCE, 2 = PINGPONG)
+0x14   4           u32       track_count (if clip_type == 0) or compressed_byte_size (if clip_type == 1)
```

Empirical Corpus Result (`145` KOMs): **100% (`16,282 / 16,282`) of clips use `clip_type == 0`** (`0` clips use `clip_type == 1`).

---

## 3. Track Payload Format (`clip_type == 0`, Verified at `0x3291dff0`)

Immediately following the 24-byte clip header:
- `u32 track_lens[track_count]`
- Concatenated track blobs of lengths `track_lens[0..track_count]`

Each track blob:
```text
+0x00   4           u32       bone_index (index into parent KSM bone table)
+0x04   4           u32       num_keys
+0x08   5*K         struct    key_headers[0..num_keys]: { f32 time_ticks, u8 flags }
+0x08+5*K  4*F      f32[F]    packed float stream (remaining bytes must be 4-byte aligned)
```

### Stateful Delta-Bitmask Decoding Algorithm (`0x3291e019..0x3291e20b`)

Initialize per-track registers:
- `scale = (1.0, 1.0, 1.0)`
- `trans = (0.0, 0.0, 0.0)`
- `rot   = (0.0, 0.0, 0.0, 1.0)` `(x, y, z, w)`

For each key header `(time_ticks, flags)` in `0..num_keys`:
1. Consume floats from `float_stream` in strict bit order:
   - `flags & 0x01` -> `scale.x = next_f32()`
   - `flags & 0x02` -> `scale.y = next_f32()`
   - `flags & 0x04` -> `scale.z = next_f32()`
   - `flags & 0x08` -> `trans.x = next_f32()`
   - `flags & 0x10` -> `trans.y = next_f32()`
   - `flags & 0x20` -> `trans.z = next_f32()`
   - `flags & 0x40` -> `rot = (next_f32(), next_f32(), next_f32(), next_f32())`
2. Emit channel keys (`bit 7 = 0x80` controls sparse omission):
   - If `(flags & 0x80) == 0` OR `(flags & 0x07) != 0`: append `ScaleKey(time_ticks, scale)`
   - If `(flags & 0x80) == 0` OR `(flags & 0x38) != 0`: append `TransKey(time_ticks, trans)`
   - If `(flags & 0x80) == 0` OR `(flags & 0x40) != 0`: append `RotKey(time_ticks, rot)`
3. Integrity assertion (`0x3291e1fa`): total consumed floats MUST equal `(track_len - 8 - 5 * num_keys) / 4`. Otherwise `x2.exe` returns `E_FAIL (0x80004005)`.

---

## 4. Verification Summary

- **Full-Corpus Verification (`145` KOMs):**
  - `998 / 998` `KSM+KAC` files decoded with **`0` errors**
  - `16,282` clips (`100%` `clip_type == 0`), `968,472` bone tracks, `35,912,497` keyframes verified to exact float count
  - `0` files used sparse `bit 7 (0x80)` (still supported for spec fidelity)
- **Native `d3dx9_43.dll` Reference Validation (`Motion_Elsword_Field.x`):**
  - All 7 clips (`Wait2` 0.033s, `Dash` 0.467s, `DashJump` 0.333s, `JumpDown` 1.000s, `JumpUp` 1.000s, `Walk` 0.733s, `Ride_1` 0.667s) registered cleanly via `D3DXCreateKeyframedAnimationSet` + `RegisterAnimationSRTKeys` (67 tracks each) and evaluated via `GetSRT` with exact unit quaternions (`norm = 1.000000`).
