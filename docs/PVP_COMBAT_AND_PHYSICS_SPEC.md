<!-- [LAYER: UI] -->
# PvP Combat, 2.5D LineMap Rail & Secondary Physics Specification

Authoritative technical specification consolidating the combat, 2.5D rail topology, Season 2 PvP arena, Epic NPC, and anisotropic soft-tissue secondary physics systems built across commits `7f07775`, `ac510e7`, `0224bd4`, `1a519d9`, `4f8729a`, `647b00e`, `c70578c`, `8b45b7d`, `3522c44`, `2a8861e`, `c6cd644`, `830571c`, `e1d331a`, and `bae665b`.

> [!IMPORTANT]
> **Initial Release Gate ([`ADR-0009`](adr/ADR-0009-initial-release-pvp-and-combat-disabled.md)):** For the initial release of **HEAV3NS-CLIENT**, **PvP, Z/X attacks, skill activation, awakening, and PvP queue are strictly disabled across all 8 heroes** via `INITIAL_RELEASE_POLICY` (`web/src/releaseConfig.ts`). The combat & PvP subsystems specified below remain preserved and unit-tested in the repository for future release promotion.

## 1. Roster & Competitive Isolation (`4f8729a`, `830571c`)

| Tier | Heroes & 2nd Classes | Combat / PvP Status | Curated Skills |
|---|---|---|---|
| **Active PvP Fighters (`5`)** | `Elsword (Lord Knight)`, `Rena (Wind Sneaker)`, `Raven (Blade Master)`, `Ara (Sakra Devanam)`, `Elesis (Blazing Heart)` | Full Z/X combos, skills, awakening, 13-arena PvP queue & Epic NPC combat | `10` unique curated skills each (`50` PvP skills; zero `300 MP` wipes, A/B clones, or aura/stall bloat) |
| **Town-Only Showcase Heroes (`3`)** | `Aisha (Elemental Master)`, `Chung (Iron Paladin)`, `Eve (Code: Nemesis)` | Village exploration, idle poses & Cash Shop dress-up; hidden skill UI; strict Z/X, skill, awakening & PvP queue locks | `10` curated showcase skills each (`30` skills verified in GLBs/handlers, locked out of PvP) |

## 2. Zero-Teleport 2.5D LineMap Rail Topology (`2a8861e`, `7f07775`)

- **Orientation (`web/src/scene/orientation.ts`):** Character local `+X` forward axis aligns strictly along flat and curved LineMap segment tangents (`RG-027`).
- **Rail Continuity (`core/src/domain/rail_physics.rs`):**
  - Tracks curved arenas and multi-tier platform sweeps without snapping vertically or along `Z` onto overlapping segments.
  - Enforces hard stage wall containment across Ruben Village and all `13` PvP arena stages (`12` official Season 2 arenas + Training Room) in **both** compiled `elsword_client_core.wasm` and `EpicNpcBrain` (`RG-013`).

## 3. KOG Lua Framedata, Hitboxes & Aerial Juggle State Machine (`3522c44`, `8b45b7d`, `c70578c`, `c6cd644`)

```mermaid
stateDiagram-v2
    [*] --> Grounded
    Grounded --> Hitstun: Grounded Z/X or Special Active (0-KD tight recoil)
    Hitstun --> Grounded: Hitstun Recovery
    Grounded --> AirLaunch: RT_UP / RT_FLY
    AirLaunch --> AirJuggle: Mid-air Hit (DamageAirSmall + Air-Combo Stall)
    AirJuggle --> AirBounce: Gravity / RT_DOWN (DamageAirDownLanding)
    AirBounce --> Knockdown: Single Bounce (DamageDownFront)
    Knockdown --> StandUp: Invulnerable Get-Up (DamageStandUpFront)
    StandUp --> Grounded
```

- **Locomotion (`1a519d9`):** Combo and skill displacement follow KOG Lua `SPEED_TIME`, `ANIM_SPEED`, and `Bip01` root motion along the 2.5D rail (zero standing-in-place attacks).
- **Hit Detection (`combatHitbox.ts`, `combatFrameData.ts`):** Bone-tracked 2.5D hitbox vs. hurtbox intersection across straight and curved rails with hitstop, anti-slide pushboxes, and 3D impact/slam FX.
- **Official Epic NPCs (`647b00e`, `web/src/pvp/epicNpc/`):** `4` official Season 2 challengers (`Low`, `Edan`, `Lime`, `Penensio`) with real GLBs, KAC clips, slash trails, LineMap pursuit, hit trading, and KO/Victory settlement.
- **Competitive Camera Lock (`e1d331a`):** `cameraZoom.ts` hard-locks canonical FOV and distance in PvP, rejecting all wheel, trackpad, and pinch zoom mutations (`RG-015`).

## 4. Anisotropic Soft-Tissue Secondary Physics v3 (`bae665b`)

- **Core Module:** `web/src/scene/secondarySpringPhysics.ts` (`SpringOscillator3D`, `SecondarySpringPhysicsRig`).
- **Verified Mathematical Bounds (`web/tests/secondary-spring-physics.test.mjs`, `RG-024`):**
  - C1-smooth anisotropic multi-bounce ("boing-boing-settle") with strict `100G` acceleration saturation.
  - Exact `inverseBindMatrices` symmetry: `Rena (Bone13)` and `Ara (Bone09)` oscillate purely vertically with `0.000 cm` cross-axis roll and `det(S) === 1.0`.
  - Framerate consistency: `30 FPS`, `60 FPS`, and `120 FPS` match within `< 0.25 deg` at identical timestamps, stabilizing KOG's raw `38 deg` keyframe jitter.
  - Bit-exact zero drift across `1,000` frames on unkeyframed bones and clean teleport discontinuity handling.
