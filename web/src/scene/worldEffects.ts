/**
 * HEAV3NS Town Lore Announcement Banner Replacer (`worldEffects.ts`).
 *
 * Replaces legacy town announcement billboards, posters, and signs
 * (`Village_ADBoard_A01..A03`, `B01..B03`, `Rest_ADBoard`, `Elder_Village_Poster1/2`,
 * `ruben_board_wanted`, `Besma_Village_Board_Name01`) with bespoke `/banners/*.webp`
 * HEAV3NS Astralyn lore artwork using cached GPU textures (`flipY = false`, `SRGBColorSpace`).
 */
import * as THREE from "three";
import { resolveCdnAssetUrl } from "../net/cdnAssetUrl.ts";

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

const VILLAGE_SIGNPOST_NODE_RE =
  /(leejungpyo|ijungpyo|elder_village_pointer|elder_village_typo\d|altera_village_ganpan\d|besma_village_milestone|village_hamel_milestone|sand_villeage_information\d|sand_villeage_sign_(exit|start|type)|field_peita_villeage_sign|field_elder_stage.*guide|field_.*_navi(?:\.?y)?(?:_\d+)?$|field_altera_rest_stage_type_[ab]|field_hamel_(rest_stage_type|stage1_typo)_[ab]|field_sander_rest_type(?:\.?y)?(?:_\d+)?$|besma_village_headlineboard)/i;

const VILLAGE_SIGNPOST_MATERIALS = new Set<string>([
  "elder_village_villagename.dds",
  "elder_village_leejungpyo.dds",
  "elder_village_ganpan_typo.dds",
  "elder_village_typo_bigsangin.dds",
  "ruben_build_typo.dds",
  "ruben_build_icon.dds",
  "field_ruben_dungeon_gate_font.dds",
  "ruben_dungeon_gate_font.dds",
  "elder_dungeon_gate_font.dds",
  "field_elder_type1.dds",
  "besma_village_milestone.dds",
  "field_besma_village_milestone.dds",
  "field_besma_milestone.dds",
  "field_besma_milestone_lv.dds",
  "field_altera_type.dds",
  "field_altera_type1.dds",
  "field_peita_type1.dds",
  "belder_village_type1.dds",
  "field_velder_ty1.dds",
  "village_hamel_milesto_typo.dds",
  "field_hamel_type1.dds",
  "field_hamel_type2.dds",
  "sand_villeage_type.dds",
  "field_sand_type1.dds",
  "field_sand_navi.dds",
  "besma_village_board_name.dds",
]);

/**
 * Identifies obsolete village/rest-area directional signposts, wooden milestones,
 * town-name pointers, and dungeon-gate direction text overlays so they are
 * omitted cleanly while preserving buildings, fences, roads, and HEAV3NS lore billboards.
 */
export function isVillageSignpostMesh(
  meshName: string,
  parentName: string,
  materialName: string
): boolean {
  if (VILLAGE_SIGNPOST_NODE_RE.test(meshName) || VILLAGE_SIGNPOST_NODE_RE.test(parentName)) {
    return true;
  }
  const matNorm = String(materialName || "").toLowerCase().trim();
  if (!matNorm) return false;
  if (VILLAGE_SIGNPOST_MATERIALS.has(matNorm)) return true;
  const matBase = matNorm.replace(/_\d+$/, "");
  return VILLAGE_SIGNPOST_MATERIALS.has(matBase);
}

export class WorldBannerReplacer {
  private readonly texCache = new Map<string, THREE.Texture>();
  private readonly loader: THREE.TextureLoader | null;

  constructor() {
    this.loader = typeof Image !== "undefined" ? new THREE.TextureLoader() : null;
    this.loader?.setCrossOrigin("anonymous");
  }

  private getOrLoadTexture(url: string, maxAnisotropy = 8): THREE.Texture | null {
    const resolved = resolveCdnAssetUrl(url);
    const cached = this.texCache.get(resolved);
    if (cached) return cached;
    if (!this.loader) return null;
    const tex = this.loader.load(resolved, (loaded) => {
      loaded.needsUpdate = true;
    });
    tex.flipY = false;
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = maxAnisotropy;
    tex.wrapS = THREE.ClampToEdgeWrapping;
    tex.wrapT = THREE.ClampToEdgeWrapping;
    tex.userData.sharedCachedTexture = true;
    this.texCache.set(resolved, tex);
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
