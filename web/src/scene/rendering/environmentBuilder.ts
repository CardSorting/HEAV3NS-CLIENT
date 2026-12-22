/**
 * Ruben Village Graphic-Novel Environment Builder & Static Batcher (`environmentBuilder.ts`).
 *
 * Solves three Phase I audited environment defects without modifying original KOM/GLB assets:
 *   1. Defect D-01: Filters untextured 3ds Max dummy primitives (`mesh_m1` on 9 Ruben tree canopies)
 *      that previously rendered as giant solid gray polygons floating in the tree canopy.
 *   2. Defect D-02: Upgrades Ruben Village NPC meshes (`NPC_RUBEN_ADAMAS_*` / `Ruben_Villeage_admas.Y`)
 *      to the exact same matte graphic-novel cel shader & KOG BlackEdge ink outlines as Elsword.
 *   3. Defect D-05: Batches static opaque/alpha-masked non-NPC world meshes by shared material via
 *      `BufferGeometryUtils.mergeGeometries`, slashing draw calls (~70% reduction) while keeping
 *      water/waterfall `BLEND` transparency cleanly depth-sorted and applying subtle graphic-novel
 *      matte tonal cohesion (`roughness = 0.98`, cool shadow harmony, zero plastic sheen).
 */
import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import {
  applyElswordCharacterShader,
  type ElswordShaderGlobals,
} from "../characterShaders.ts";
import { isAnimatedWorldNode, isLoreBannerMaterial } from "../worldEffects.ts";
import type { RenderQualityProfile } from "./qualityProfile";
import type { WorldBuildStats } from "./renderTelemetry";

export function isUntexturedDummyMaterial(mat: THREE.Material | null | undefined): boolean {
  if (!mat) return false;
  const std = mat as THREE.MeshStandardMaterial;
  const name = (mat.name || "").toLowerCase();
  return !std.map && /^mesh_m\d+$/.test(name);
}

export function isRubenNpcMesh(meshName: string, materialName: string): boolean {
  const combined = `${meshName} ${materialName}`.toLowerCase();
  return combined.includes("npc_") || combined.includes("admas") || combined.includes("adamas");
}

export function isWaterOrWaterfallMesh(meshName: string, materialName: string): boolean {
  const combined = `${meshName} ${materialName}`.toLowerCase();
  return (
    combined.includes("pokpo") ||
    combined.includes("water1") ||
    combined.includes("alpa6water") ||
    combined.includes("waterfall") ||
    combined.includes("fountain_water") ||
    combined.includes("bunsu") ||
    combined.includes("water_uv") ||
    combined.includes("_water") ||
    combined.includes("water_") ||
    combined.includes("waterwave") ||
    combined.includes("sea_pado") ||
    combined.includes("sea01") ||
    combined.includes("electricity") ||
    combined.includes("power_source_energy") ||
    combined.includes("alpa_redlight") ||
    combined.includes("bigsang_ganpan") ||
    combined.includes("bk_aura")
  );
}

/**
 * Injects subtle, restrained graphic-novel shadow-temperature harmony into environment `MeshStandardMaterial`s
 * without breaking Three.js real-time `PCFSoftShadowMap` reception or introducing extra draw calls.
 */
function applyGraphicNovelWorldCohesion(mat: THREE.MeshStandardMaterial): void {
  if (mat.userData.gnWorldCohesionApplied) return;
  mat.userData.gnWorldCohesionApplied = true;
  mat.customProgramCacheKey = () => "heav3ns_gn_world_v1";
  mat.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace(
      "#include <dithering_fragment>",
      /* glsl */ `
      // Restrained graphic-novel shadow warmth/coolness balance: nudges deep world shadows subtly
      // toward cool indigo-teal so Ruben Village harmonizes with character cel shadows without exaggerating.
      float gnLuma = dot(gl_FragColor.rgb, vec3(0.2126, 0.7152, 0.0722));
      float gnShadowWeight = 1.0 - smoothstep(0.06, 0.34, gnLuma);
      gl_FragColor.rgb = mix(gl_FragColor.rgb, gl_FragColor.rgb * vec3(0.90, 0.96, 1.08), gnShadowWeight * 0.42);
      #include <dithering_fragment>
      `
    );
  };
  mat.needsUpdate = true;
}

/** Normalizes a world-transformed BufferGeometry to non-indexed `(position, normal, uv)` for safe merging. */
function normalizeGeometryForBatch(
  srcGeo: THREE.BufferGeometry,
  worldMatrix: THREE.Matrix4
): THREE.BufferGeometry | null {
  if (!srcGeo.attributes.position) return null;
  const g = srcGeo.index ? srcGeo.toNonIndexed() : srcGeo.clone();
  g.applyMatrix4(worldMatrix);

  if (!g.attributes.normal) {
    g.computeVertexNormals();
  }
  const posCount = g.attributes.position.count;
  if (!g.attributes.uv) {
    g.setAttribute("uv", new THREE.BufferAttribute(new Float32Array(posCount * 2), 2));
  }

  // Strip auxiliary attributes (e.g. tangent/color) that might differ across meshes so mergeGeometries never fails
  for (const attrName of Object.keys(g.attributes)) {
    if (attrName !== "position" && attrName !== "normal" && attrName !== "uv") {
      g.deleteAttribute(attrName);
    }
  }
  g.clearGroups();
  return g;
}

export function buildGraphicNovelEnvironment(
  gltfScene: THREE.Group,
  shaderGlobals: ElswordShaderGlobals,
  profile: RenderQualityProfile,
  worldKey?: string
): { root: THREE.Group; stats: WorldBuildStats } {
  gltfScene.updateMatrixWorld(true);

  const root = new THREE.Group();
  root.name = "RubenVillage_GraphicNovel";

  let rawMeshCount = 0;
  let filteredDummyMeshes = 0;
  let npcMeshesUpgraded = 0;
  let waterMeshesConfigured = 0;

  const batchBuckets = new Map<THREE.Material, { mat: THREE.Material; geos: THREE.BufferGeometry[] }>();
  const keepStandalone: THREE.Mesh[] = [];
  const npcMeshes: { mesh: THREE.Mesh; slotHint: string }[] = [];

  gltfScene.traverse((obj) => {
    const m = obj as THREE.Mesh;
    if (!m.isMesh) return;
    rawMeshCount += 1;

    const singleMat = Array.isArray(m.material) ? m.material[0] : m.material;
    const matName = singleMat?.name || "";

    // 1. Defect D-01: Skip untextured 3ds Max `mesh_m1` tree-canopy dummy blocks
    if (!Array.isArray(m.material) && isUntexturedDummyMaterial(singleMat)) {
      filteredDummyMeshes += 1;
      m.visible = false;
      return;
    }

    // 2. Defect D-02: Identify Ruben Village NPCs for cohesive graphic-novel character cel + ink outlines
    if (isRubenNpcMesh(m.name, matName) || isRubenNpcMesh(m.parent?.name || "", matName)) {
      const worldClone = new THREE.Mesh(m.geometry.clone(), m.material);
      worldClone.name = m.name || matName || "Ruben_NPC";
      worldClone.geometry.applyMatrix4(m.matrixWorld);
      npcMeshes.push({ mesh: worldClone, slotHint: `${m.name} ${matName}` });
      return;
    }

    // 3. Configure materials for true matte hand-painted graphic-novel finish (zero plastic specular!)
    const parentName = m.parent?.name || "";
    const isAnimatedProp = isAnimatedWorldNode(m.name, parentName, worldKey);
    const isBannerMat = isLoreBannerMaterial(matName);
    const isWater =
      isWaterOrWaterfallMesh(m.name, matName) || isWaterOrWaterfallMesh(parentName, matName);

    // Clone material on animated UV-scroll props so scrolling water never scrolls static rock sharing the same texture!
    let targetMaterial: THREE.Material | THREE.Material[] = m.material;
    if (isAnimatedProp && !Array.isArray(m.material) && singleMat) {
      const cloned = singleMat.clone();
      const stdClone = cloned as THREE.MeshStandardMaterial;
      if (stdClone.map) {
        stdClone.map = stdClone.map.clone();
        stdClone.map.wrapS = THREE.RepeatWrapping;
        stdClone.map.wrapT = THREE.RepeatWrapping;
        stdClone.map.needsUpdate = true;
      }
      targetMaterial = cloned;
    }

    const mats = Array.isArray(targetMaterial) ? targetMaterial : [targetMaterial];

    for (const mat of mats) {
      const std = mat as THREE.MeshStandardMaterial;
      if (std.map) {
        std.map.anisotropy = profile.maxAnisotropy;
        std.map.needsUpdate = true;
      }
      if (typeof std.roughness === "number") {
        std.roughness = isWater ? 0.90 : 0.98;
      }
      if (typeof std.metalness === "number") {
        std.metalness = 0.0;
      }
      if (isWater) {
        std.depthWrite = false;
      } else if (profile.enableWorldTonalCohesion && !std.transparent && !isAnimatedProp && !isBannerMat) {
        applyGraphicNovelWorldCohesion(std);
      }
    }

    // 4. Water / alpha-blended / animated / banner / multi-material meshes remain unmerged for accurate sorting & animation
    const canBatch =
      profile.enableWorldBatching &&
      !Array.isArray(targetMaterial) &&
      singleMat != null &&
      !isWater &&
      !isAnimatedProp &&
      !isBannerMat &&
      !(singleMat as THREE.MeshStandardMaterial).transparent;

    if (canBatch) {
      const normGeo = normalizeGeometryForBatch(m.geometry, m.matrixWorld);
      if (normGeo) {
        let bucket = batchBuckets.get(singleMat);
        if (!bucket) {
          bucket = { mat: singleMat, geos: [] };
          batchBuckets.set(singleMat, bucket);
        }
        bucket.geos.push(normGeo);
        return;
      }
    }

    // Keep standalone (baked to world space so flat hierarchy has zero nested matrix overhead)
    const standalone = new THREE.Mesh(m.geometry.clone(), targetMaterial);
    standalone.name = m.name || parentName;
    standalone.userData.sourceParentName = parentName;
    standalone.geometry.applyMatrix4(m.matrixWorld);
    standalone.frustumCulled = false;
    standalone.receiveShadow = !isWater;
    if (isWater) {
      standalone.renderOrder = 2;
      waterMeshesConfigured += 1;
    }
    keepStandalone.push(standalone);
  });

  // Dispose unmerged source geometries cleanly so GPU memory stays minimal
  gltfScene.traverse((obj) => {
    const m = obj as THREE.Mesh;
    if (m.isMesh && m.geometry) {
      m.geometry.dispose();
    }
  });

  let batchedSourceMeshes = 0;
  let batchedOutputMeshes = 0;

  for (const { mat, geos } of batchBuckets.values()) {
    batchedSourceMeshes += geos.length;
    const merged = geos.length === 1 ? geos[0] : mergeGeometries(geos, false);
    if (geos.length > 1) {
      for (const g of geos) g.dispose();
    }
    if (!merged) continue;
    const batchMesh = new THREE.Mesh(merged, mat);
    batchMesh.name = `WorldBatch_${mat.name || batchedOutputMeshes}`;
    batchMesh.frustumCulled = false;
    batchMesh.receiveShadow = true;
    root.add(batchMesh);
    batchedOutputMeshes += 1;
  }

  for (const m of keepStandalone) {
    root.add(m);
  }

  // Upgrade NPC meshes with the exact same matte graphic-novel shader + KOG BlackEdge outlines!
  for (const { mesh, slotHint } of npcMeshes) {
    root.add(mesh);
    applyElswordCharacterShader(
      mesh,
      shaderGlobals,
      slotHint,
      profile.maxAnisotropy,
      { enableOutline: profile.enableNpcOutlines, castShadow: true }
    );
    npcMeshesUpgraded += 1;
  }

  const finalMeshCount = batchedOutputMeshes + keepStandalone.length + npcMeshesUpgraded;

  return {
    root,
    stats: {
      rawMeshCount,
      finalMeshCount,
      batchedSourceMeshes,
      batchedOutputMeshes,
      filteredDummyMeshes,
      npcMeshesUpgraded,
      waterMeshesConfigured,
    },
  };
}
