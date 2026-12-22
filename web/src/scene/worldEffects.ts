/**
 * Town Lore Banner Replacer & Authentic World Animation / FX Engine (`worldEffects.ts`).
 *
 * Restores living town motion and replaces legacy announcement billboards with
 * bespoke **HEAV3NS** Astralyn lore artwork across all 17 worlds:
 *   1. **Lore Banner Replacement**: Maps all 9 legacy announcement/poster/ADBoard/
 *      wanted/Bethma Bank material names (`Village_ADBoard_A01..A03`, `B01..B03`,
 *      `Rest_ADBoard`, `Elder_Village_Poster1/2`, `ruben_board_wanted`,
 *      `Besma_Village_Board_Name01`) to crisp `/banners/*.webp` art with cached
 *      GPU textures (`flipY = false`, `SRGBColorSpace`).
 *   2. **Authentic KOG UV Scrolling (126 surfaces)**: Restores exact Lua
 *      `SetTex0UVSpeed(u, v)` scrolling on waterfalls, fountains, rivers, canals,
 *      waves, energy conduits, red lights, and flags (with `RepeatWrapping`).
 *   3. **Rotating Cloud/Sky Domes (8 domes)**: Restores exact `SetRotationSpeed`
 *      drifting sky/cloud layers.
 *   4. **3D Fountain Spray, Waterfall Mist, Embers & Alchemy Bubbles**: Spawns
 *      lightweight recycled `THREE.Points` particle plumes at all 28 exact
 *      `Add3DEffectBGM_LUA` coordinates across the towns and rest areas.
 *   5. **Material-Safe Emissive Pulses**: Gentle ambient pulse on glowing signs,
 *      street lamps, electricity, energy streams, and crystal lights.
 */
import * as THREE from "three";
import {
  WORLD_ANIMATIONS_BY_SLUG,
  type WorldFxAnchorKind,
  type WorldFxAnchorSpec,
} from "../worlds/worldAnimationsData.ts";

export const WORLD_BANNER_OVERRIDES: Readonly<Record<string, string>> = Object.freeze({
  "village_adboard_a01.dds": "/banners/adboard_a01.webp",
  "village_adboard_a02.dds": "/banners/adboard_a02.webp",
  "village_adboard_a03.dds": "/banners/adboard_a03.webp",
  "village_adboard_b01.dds": "/banners/adboard_a01.webp",
  "village_adboard_b02.dds": "/banners/adboard_a02.webp",
  "village_adboard_b03.dds": "/banners/adboard_a03.webp",
  "rest_adboard.dds": "/banners/adboard_rest.webp",
  "elder_village_poster1.dds": "/banners/poster_vanguard_edict.webp",
  "elder_village_poster2.dds": "/banners/poster_astral_atelier.webp",
  "ruben_board_wanted.dds": "/banners/poster_sylphwood_notice.webp",
  "besma_village_board_name01.dds": "/banners/sign_sunstone_vault.webp",
});

export function getLoreBannerOverrideUrl(materialName: string): string | null {
  const norm = String(materialName || "").toLowerCase().trim();
  if (!norm) return null;
  if (WORLD_BANNER_OVERRIDES[norm]) return WORLD_BANNER_OVERRIDES[norm];
  // Tolerate Three.js/glTF suffixes like ".dds_0" or missing extension
  const base = norm.replace(/_\d+$/, "");
  if (WORLD_BANNER_OVERRIDES[base]) return WORLD_BANNER_OVERRIDES[base];
  if (WORLD_BANNER_OVERRIDES[`${base}.dds`]) return WORLD_BANNER_OVERRIDES[`${base}.dds`];
  return null;
}

export function isLoreBannerMaterial(materialName: string): boolean {
  return getLoreBannerOverrideUrl(materialName) !== null;
}

function normalizeNodeMatchKey(name: string): string {
  return String(name || "")
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9_]/g, "_");
}

function matchesAnimatedNode(meshName: string, parentName: string, targetNode: string): boolean {
  const target = normalizeNodeMatchKey(targetNode);
  if (!target) return false;
  const mn = normalizeNodeMatchKey(meshName);
  const pn = normalizeNodeMatchKey(parentName);
  if (mn === target || pn === target) return true;
  if (mn.startsWith(target) || pn.startsWith(target)) return true;
  // Also match stripped `.Y` suffix (glTF sanitizers sometimes turn dots into underscores or strip extensions)
  const targetStem = target.replace(/_y$/, "");
  return targetStem.length >= 6 && (mn.includes(targetStem) || pn.includes(targetStem));
}

export function isAnimatedWorldNode(
  meshName: string,
  parentName: string,
  worldKey?: string
): boolean {
  if (!worldKey) return false;
  const spec = WORLD_ANIMATIONS_BY_SLUG[worldKey];
  if (!spec) return false;
  for (const s of spec.uvScrolls) {
    if (matchesAnimatedNode(meshName, parentName, s.node)) return true;
  }
  for (const r of spec.skyRotations) {
    if (matchesAnimatedNode(meshName, parentName, r.node)) return true;
  }
  return false;
}

interface UvScrollBinding {
  map: THREE.Texture;
  uSpeed: number;
  vSpeed: number;
  waveAmp: number;
  waveFreq: number;
  phase: number;
}

interface SkyRotationBinding {
  mesh: THREE.Object3D;
  radPerSec: number;
}

interface EmissivePulseBinding {
  mat: THREE.MeshStandardMaterial;
  baseColor: THREE.Color;
  phase: number;
  amp: number;
  freq: number;
}

interface ParticleEmitterBinding {
  kind: WorldFxAnchorKind;
  points: THREE.Points;
  origin: THREE.Vector3;
  count: number;
  phases: Float32Array;
  seeds: Float32Array;
  speed: number;
}

function createSoftParticleTexture(innerRgba: string, outerRgba: string): THREE.CanvasTexture | null {
  if (typeof document === "undefined") return null;
  const size = 64;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  const grad = ctx.createRadialGradient(size / 2, size / 2, 1, size / 2, size / 2, size / 2);
  grad.addColorStop(0, innerRgba);
  grad.addColorStop(0.45, outerRgba);
  grad.addColorStop(1, "rgba(255,255,255,0)");
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function createEmitterForAnchor(
  anchor: WorldFxAnchorSpec,
  scale: number,
  sharedTexMap: Map<WorldFxAnchorKind, THREE.Texture | null>
): ParticleEmitterBinding {
  const origin = new THREE.Vector3(anchor.pos[0] * scale, anchor.pos[1] * scale, -anchor.pos[2] * scale);
  let count = 28;
  let size = 0.42;
  let opacity = 0.72;
  let color = 0xdbf4ff;
  let speed = 0.75;
  let innerRgba = "rgba(240, 252, 255, 1)";
  let outerRgba = "rgba(125, 211, 252, 0.55)";

  if (anchor.kind === "fountain") {
    count = 44;
    size = 0.34;
    opacity = 0.85;
    color = 0xe0f7ff;
    speed = 0.88;
  } else if (anchor.kind === "waterfall") {
    count = 56;
    size = 0.78;
    opacity = 0.46;
    color = 0xd8f3ff;
    speed = 0.52;
    outerRgba = "rgba(186, 230, 253, 0.42)";
  } else if (anchor.kind === "mist") {
    count = 26;
    size = 0.62;
    opacity = 0.34;
    color = 0xe0f2fe;
    speed = 0.34;
  } else if (anchor.kind === "embers") {
    count = 32;
    size = 0.24;
    opacity = 0.92;
    color = 0xffc857;
    speed = 0.68;
    innerRgba = "rgba(255, 244, 178, 1)";
    outerRgba = "rgba(249, 115, 22, 0.55)";
  } else if (anchor.kind === "bubbles") {
    count = 22;
    size = 0.26;
    opacity = 0.74;
    color = 0xa7f3d0;
    speed = 0.44;
    innerRgba = "rgba(236, 254, 255, 1)";
    outerRgba = "rgba(56, 189, 248, 0.52)";
  }

  if (!sharedTexMap.has(anchor.kind)) {
    sharedTexMap.set(anchor.kind, createSoftParticleTexture(innerRgba, outerRgba));
  }
  const sprite = sharedTexMap.get(anchor.kind) ?? null;

  const positions = new Float32Array(count * 3);
  const phases = new Float32Array(count);
  const seeds = new Float32Array(count * 2);
  for (let i = 0; i < count; i++) {
    phases[i] = i / count;
    // Deterministic golden-ratio spread so tests & frames are reproducible
    seeds[i * 2] = ((i * 0.61803398875) % 1) * Math.PI * 2;
    seeds[i * 2 + 1] = ((i * 0.38196601125 + 0.17) % 1);
    positions[i * 3] = origin.x;
    positions[i * 3 + 1] = origin.y;
    positions[i * 3 + 2] = origin.z;
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  const mat = new THREE.PointsMaterial({
    color,
    size,
    ...(sprite ? { map: sprite } : {}),
    transparent: true,
    opacity,
    depthWrite: false,
    blending: anchor.kind === "embers" ? THREE.AdditiveBlending : THREE.NormalBlending,
    sizeAttenuation: true,
  });

  const points = new THREE.Points(geo, mat);
  points.name = `WorldFx_${anchor.kind}_${anchor.source}`;
  points.frustumCulled = false;
  points.renderOrder = 4;

  return { kind: anchor.kind, points, origin, count, phases, seeds, speed };
}

export class WorldEffectsAnimator {
  private readonly fxRoot = new THREE.Group();
  private readonly scale: number;
  private readonly bannerTexCache = new Map<string, THREE.Texture>();
  private readonly spriteTexCache = new Map<WorldFxAnchorKind, THREE.Texture | null>();
  private readonly uvScrolls: UvScrollBinding[] = [];
  private readonly skyRotations: SkyRotationBinding[] = [];
  private readonly pulses: EmissivePulseBinding[] = [];
  private readonly emitters: ParticleEmitterBinding[] = [];
  private readonly ownedTextures = new Set<THREE.Texture>();
  private readonly loader: THREE.TextureLoader | null;
  private elapsed = 0;
  private activeWorldKey = "";

  constructor(scene: THREE.Scene, scale = 0.01) {
    this.scale = scale;
    this.fxRoot.name = "WorldAmbientFX";
    scene.add(this.fxRoot);
    this.loader = typeof Image !== "undefined" ? new THREE.TextureLoader() : null;
  }

  public getStats(): {
    worldKey: string;
    uvScrollCount: number;
    skyRotationCount: number;
    pulseCount: number;
    emitterCount: number;
    bannerCount: number;
  } {
    return {
      worldKey: this.activeWorldKey,
      uvScrollCount: this.uvScrolls.length,
      skyRotationCount: this.skyRotations.length,
      pulseCount: this.pulses.length,
      emitterCount: this.emitters.length,
      bannerCount: this.bannerTexCache.size,
    };
  }

  public clear(): void {
    this.uvScrolls.length = 0;
    this.skyRotations.length = 0;
    this.pulses.length = 0;
    for (const em of this.emitters) {
      this.fxRoot.remove(em.points);
      em.points.geometry.dispose();
      (em.points.material as THREE.Material).dispose();
    }
    this.emitters.length = 0;
    this.ownedTextures.clear();
    this.activeWorldKey = "";
  }

  private getOrLoadBannerTexture(url: string, maxAnisotropy = 8): THREE.Texture | null {
    const cached = this.bannerTexCache.get(url);
    if (cached) return cached;
    if (!this.loader) return null;
    const tex = this.loader.load(url, (loaded) => {
      loaded.needsUpdate = true;
    });
    tex.flipY = false; // glTF UV convention (matches existing extracted DDS textures!)
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = maxAnisotropy;
    tex.wrapS = THREE.ClampToEdgeWrapping;
    tex.wrapT = THREE.ClampToEdgeWrapping;
    this.bannerTexCache.set(url, tex);
    return tex;
  }

  /**
   * Scans the freshly built world root to:
   *   1. Swap legacy announcement/poster/ADBoard/wanted/Bethma Bank textures with HEAV3NS lore art
   *   2. Bind all exact KOG `SetTex0UVSpeed` UV scrolls & ambient water flow
   *   3. Bind all exact KOG `SetRotationSpeed` sky/cloud dome spins
   *   4. Spawn `THREE.Points` fountain spray, waterfall mist, embers & alchemy bubbles
   */
  public bindWorld(worldKey: string, worldRoot: THREE.Object3D, maxAnisotropy = 8): void {
    this.clear();
    this.activeWorldKey = worldKey;
    const spec = WORLD_ANIMATIONS_BY_SLUG[worldKey];
    const boundMaps = new Set<THREE.Texture>();
    const boundPulses = new Set<THREE.Material>();
    let phaseIdx = 0;

    worldRoot.traverse((obj) => {
      const m = obj as THREE.Mesh;
      if (!m.isMesh) return;
      const parentName = (m.userData?.sourceParentName as string) || m.parent?.name || "";
      const mats = Array.isArray(m.material) ? m.material : [m.material];

      // 1. Exact SkyDome rotation binding
      if (spec) {
        for (const sr of spec.skyRotations) {
          if (matchesAnimatedNode(m.name, parentName, sr.node)) {
            this.skyRotations.push({
              mesh: m,
              radPerSec: -(sr.degPerSec * Math.PI) / 180,
            });
            break;
          }
        }
      }

      // 2. Material inspection: Lore Banner swap + UV scroll + glow pulses
      for (const mat of mats) {
        const std = mat as THREE.MeshStandardMaterial;
        if (!std) continue;
        const matName = std.name || "";

        // 2A. HEAV3NS Lore Banner Swap
        const bannerUrl = getLoreBannerOverrideUrl(matName);
        if (bannerUrl) {
          const loreTex = this.getOrLoadBannerTexture(bannerUrl, maxAnisotropy);
          if (loreTex && std.map !== loreTex) {
            std.map = loreTex;
            std.roughness = 0.94;
            std.metalness = 0.0;
            if (bannerUrl.endsWith("sign_sunstone_vault.webp")) {
              std.transparent = true;
              std.alphaTest = 0.15;
              std.depthWrite = false;
            }
            std.needsUpdate = true;
          }
          continue;
        }

        // 2B. Exact KOG SetTex0UVSpeed binding
        let matchedScroll: { u: number; v: number } | null = null;
        if (spec) {
          for (const uv of spec.uvScrolls) {
            if (matchesAnimatedNode(m.name, parentName, uv.node)) {
              matchedScroll = { u: uv.u, v: uv.v };
              break;
            }
          }
        }

        // Subtle fallback scroll for water/fountain/waterfall surfaces missing explicit Lua speeds
        const combinedLower = `${m.name} ${parentName} ${matName}`.toLowerCase();
        if (!matchedScroll) {
          if (combinedLower.includes("fountain_water") || combinedLower.includes("bunsu")) {
            matchedScroll = { u: 0, v: -0.75 };
          } else if (combinedLower.includes("waterfall") || combinedLower.includes("pokpo")) {
            matchedScroll = { u: 0, v: -0.55 };
          } else if (
            combinedLower.includes("water_wave") ||
            combinedLower.includes("sea_pado") ||
            combinedLower.includes("waterwave")
          ) {
            matchedScroll = { u: 0.12, v: 0.06 };
          }
        }

        if (matchedScroll && std.map && !boundMaps.has(std.map)) {
          std.map.wrapS = THREE.RepeatWrapping;
          std.map.wrapT = THREE.RepeatWrapping;
          std.map.needsUpdate = true;
          boundMaps.add(std.map);
          this.ownedTextures.add(std.map);
          const isWave =
            combinedLower.includes("wave") ||
            combinedLower.includes("shake") ||
            combinedLower.includes("pado") ||
            combinedLower.includes("sub");
          this.uvScrolls.push({
            map: std.map,
            uSpeed: matchedScroll.u,
            vSpeed: matchedScroll.v,
            waveAmp: isWave ? 0.018 : 0,
            waveFreq: 1.4,
            phase: phaseIdx++ * 0.73,
          });
        }

        // 2C. Gentle luminous pulse on red lights, energy streams, street lamps, electricity & crystals
        if (
          !boundPulses.has(std) &&
          std.color &&
          (combinedLower.includes("redlight") ||
            combinedLower.includes("electricity") ||
            combinedLower.includes("power_source_energy") ||
            combinedLower.includes("gem_b") ||
            combinedLower.includes("bk_aura") ||
            combinedLower.includes("minilight"))
        ) {
          boundPulses.add(std);
          this.pulses.push({
            mat: std,
            baseColor: std.color.clone(),
            phase: phaseIdx++ * 1.1,
            amp: combinedLower.includes("electricity") ? 0.24 : 0.14,
            freq: combinedLower.includes("electricity") ? 9.0 : 2.1,
          });
        }
      }
    });

    // 3. Spawn exact 3D fountain spray, waterfall mist, stream shimmer, embers & alchemy bubble plumes
    if (spec) {
      for (const anchor of spec.fxAnchors) {
        const emitter = createEmitterForAnchor(anchor, this.scale, this.spriteTexCache);
        this.emitters.push(emitter);
        this.fxRoot.add(emitter.points);
      }
    }
    this.update(0);
  }

  public update(dt: number): void {
    const safeDt = Number.isFinite(dt) ? Math.min(Math.max(dt, 0), 0.1) : 0;
    this.elapsed += safeDt;

    // 1. Advance UV scrolling (wraps modulo 1 cleanly so float precision never drifts)
    for (let i = 0; i < this.uvScrolls.length; i++) {
      const s = this.uvScrolls[i];
      let nextX = (s.map.offset.x + s.uSpeed * safeDt) % 1;
      let nextY = (s.map.offset.y + s.vSpeed * safeDt) % 1;
      if (s.waveAmp > 0) {
        nextX += Math.sin(this.elapsed * s.waveFreq + s.phase) * s.waveAmp * safeDt * 4;
      }
      if (!Number.isFinite(nextX)) nextX = 0;
      if (!Number.isFinite(nextY)) nextY = 0;
      s.map.offset.set(nextX, nextY);
    }

    // 2. Rotate cloud / sky domes
    for (let i = 0; i < this.skyRotations.length; i++) {
      const r = this.skyRotations[i];
      r.mesh.rotation.y += r.radPerSec * safeDt;
    }

    // 3. Subtle luminous pulse on lights / energy / electricity
    for (let i = 0; i < this.pulses.length; i++) {
      const p = this.pulses[i];
      const boost = 1 + Math.sin(this.elapsed * p.freq + p.phase) * p.amp;
      p.mat.color.copy(p.baseColor).multiplyScalar(boost);
    }

    // 4. Advance recycled 3D particle plumes (zero allocations)
    for (let e = 0; e < this.emitters.length; e++) {
      const em = this.emitters[e];
      const attr = em.points.geometry.getAttribute("position") as THREE.BufferAttribute;
      const arr = attr.array as Float32Array;
      const ox = em.origin.x;
      const oy = em.origin.y;
      const oz = em.origin.z;

      for (let i = 0; i < em.count; i++) {
        let t = em.phases[i] + safeDt * em.speed * (0.72 + em.seeds[i * 2 + 1] * 0.56);
        if (t >= 1) t -= Math.floor(t);
        em.phases[i] = t;

        const angle = em.seeds[i * 2] + (em.kind === "fountain" ? 0 : this.elapsed * 0.25);
        const spread = em.seeds[i * 2 + 1];
        const i3 = i * 3;

        if (em.kind === "fountain") {
          // Classic parabolic arcing water jets splashing outward in a 360° crown
          const r = 0.18 + t * (1.25 + spread * 1.15);
          const arcY = 4 * t * (1 - t) * (1.85 + spread * 1.25);
          arr[i3] = ox + Math.cos(angle) * r;
          arr[i3 + 1] = oy + arcY;
          arr[i3 + 2] = oz + Math.sin(angle) * r;
        } else if (em.kind === "waterfall") {
          // Billowing mist rising & drifting softly out from the falls base
          const r = 0.4 + t * (2.4 + spread * 2.1);
          arr[i3] = ox + Math.cos(angle) * r;
          arr[i3 + 1] = oy + t * (2.8 + spread * 1.6);
          arr[i3 + 2] = oz + Math.sin(angle) * r * 0.7;
        } else if (em.kind === "mist") {
          // Gentle horizontal river shimmer & low surface spray
          const r = 0.35 + spread * 2.6;
          arr[i3] = ox + Math.cos(angle + t * 1.8) * r;
          arr[i3 + 1] = oy + 0.18 + Math.sin(t * Math.PI) * 0.85;
          arr[i3 + 2] = oz + Math.sin(angle + t * 1.8) * r * 0.65;
        } else if (em.kind === "embers") {
          // Warm rising fire embers meandering upward
          const sway = Math.sin(this.elapsed * 2.4 + angle) * (0.28 + t * 0.45);
          arr[i3] = ox + sway + Math.cos(angle) * (0.25 + spread * 0.7);
          arr[i3 + 1] = oy + t * (3.2 + spread * 1.4);
          arr[i3 + 2] = oz + Math.sin(angle) * (0.25 + spread * 0.7);
        } else {
          // Alchemy shop bubbles rising serenely
          const wobble = Math.sin(this.elapsed * 2.0 + angle) * 0.24;
          arr[i3] = ox + wobble + Math.cos(angle) * (0.2 + spread * 0.55);
          arr[i3 + 1] = oy + t * (2.6 + spread * 0.9);
          arr[i3 + 2] = oz + Math.sin(angle) * (0.2 + spread * 0.55);
        }
      }
      attr.needsUpdate = true;
    }
  }

  public dispose(): void {
    this.clear();
    for (const tex of this.bannerTexCache.values()) {
      tex.dispose();
    }
    this.bannerTexCache.clear();
    for (const tex of this.spriteTexCache.values()) {
      tex?.dispose();
    }
    this.spriteTexCache.clear();
    this.fxRoot.parent?.remove(this.fxRoot);
  }
}
