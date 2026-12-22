/**
 * HEAV3NS Town Lore Announcement Banner Replacer (`worldEffects.ts`).
 *
 * Replaces legacy town announcement billboards, posters, and signs
 * (`Village_ADBoard_A01..A03`, `B01..B03`, `Rest_ADBoard`, `Elder_Village_Poster1/2`,
 * `ruben_board_wanted`, `Besma_Village_Board_Name01`) with bespoke `/banners/*.webp`
 * HEAV3NS Astralyn lore artwork using cached GPU textures (`flipY = false`, `SRGBColorSpace`).
 */
import * as THREE from "three";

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
  "ruben_village_pvp_bong.dds": "/banners/pennant_celestial_vanguard.webp",
  "elder_village_sign_bank.dds": "/banners/sign_lumen_vault.webp",
  "belder_village_builld_banesa_emblem.dds": "/banners/emblem_solstice_vanguard.webp",
});

export function getLoreBannerOverrideUrl(materialName: string): string | null {
  const norm = String(materialName || "").toLowerCase().trim();
  if (!norm) return null;
  if (WORLD_BANNER_OVERRIDES[norm]) return WORLD_BANNER_OVERRIDES[norm];
  const base = norm.replace(/_\d+$/, "");
  if (WORLD_BANNER_OVERRIDES[base]) return WORLD_BANNER_OVERRIDES[base];
  if (WORLD_BANNER_OVERRIDES[`${base}.dds`]) return WORLD_BANNER_OVERRIDES[`${base}.dds`];
  return null;
}

export function isLoreBannerMaterial(materialName: string): boolean {
  return getLoreBannerOverrideUrl(materialName) !== null;
}

export class WorldBannerReplacer {
  private readonly texCache = new Map<string, THREE.Texture>();
  private readonly loader: THREE.TextureLoader | null;

  constructor() {
    this.loader = typeof Image !== "undefined" ? new THREE.TextureLoader() : null;
  }

  private getOrLoadTexture(url: string, maxAnisotropy = 8): THREE.Texture | null {
    const cached = this.texCache.get(url);
    if (cached) return cached;
    if (!this.loader) return null;
    const tex = this.loader.load(url, (loaded) => {
      loaded.needsUpdate = true;
    });
    tex.flipY = false;
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = maxAnisotropy;
    tex.wrapS = THREE.ClampToEdgeWrapping;
    tex.wrapT = THREE.ClampToEdgeWrapping;
    this.texCache.set(url, tex);
    return tex;
  }

  /** Replaces legacy announcement billboard/poster textures in place on the loaded world tree. */
  public applyToWorld(worldRoot: THREE.Object3D, maxAnisotropy = 8): number {
    let replaced = 0;
    worldRoot.traverse((obj) => {
      const m = obj as THREE.Mesh;
      if (!m.isMesh) return;
      const mats = Array.isArray(m.material) ? m.material : [m.material];
      for (const mat of mats) {
        const std = mat as THREE.MeshStandardMaterial;
        if (!std) continue;
        const url = getLoreBannerOverrideUrl(std.name || "");
        if (!url) continue;
        const loreTex = this.getOrLoadTexture(url, maxAnisotropy);
        if (loreTex && std.map !== loreTex) {
          std.map = loreTex;
          if (
            url.endsWith("sign_sunstone_vault.webp") ||
            url.endsWith("sign_lumen_vault.webp") ||
            url.endsWith("pennant_celestial_vanguard.webp")
          ) {
            std.transparent = true;
            std.alphaTest = 0.15;
          }
          std.needsUpdate = true;
        }
        replaced += 1;
      }
    });
    return replaced;
  }

  public dispose(): void {
    for (const tex of this.texCache.values()) {
      tex.dispose();
    }
    this.texCache.clear();
  }
}
