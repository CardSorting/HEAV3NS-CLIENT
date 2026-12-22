import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import * as THREE from "three";

import {
  WORLD_BANNER_OVERRIDES,
  WorldBannerReplacer,
  getLoreBannerOverrideUrl,
  isLoreBannerMaterial,
  isVillageSignpostMesh,
} from "../src/scene/worldEffects.ts";
import { buildGraphicNovelEnvironment } from "../src/scene/rendering/environmentBuilder.ts";
import { createShaderGlobals } from "../src/scene/characterShaders.ts";
import { resolveRenderQualityProfile } from "../src/scene/rendering/qualityProfile.ts";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = path.resolve(__dirname, "../public");

test("all bespoke HEAV3NS lore announcement banners, pennants, emblems, and vault signs exist on disk", () => {
  const urls = new Set(Object.values(WORLD_BANNER_OVERRIDES));
  assert.equal(urls.size, 11);
  for (const url of urls) {
    const full = path.join(PUBLIC_DIR, url.replace(/^\//, ""));
    assert.ok(fs.existsSync(full), `Missing lore banner asset: ${url}`);
    assert.ok(fs.statSync(full).size > 2_000, `Lore banner asset too small: ${url}`);
  }

  const required = [
    "Village_ADBoard_A01.dds",
    "Village_ADBoard_A02.dds",
    "Village_ADBoard_A03.dds",
    "Village_ADBoard_B01.dds",
    "Village_ADBoard_B02.dds",
    "Village_ADBoard_B03.dds",
    "Rest_ADBoard.dds",
    "Elder_Village_Poster1.dds",
    "Elder_Village_Poster2.dds",
    "ruben_board_wanted.dds",
    "Besma_Village_Board_Name01.dds",
    "ruben_village_pvp_bong.dds",
    "Elder_Village_sign_bank.dds",
    "Belder_Village_Builld_BANESA_EMBLEM.dds",
  ];
  for (const mat of required) {
    assert.ok(isLoreBannerMaterial(mat), `Legacy banner material not overridden: ${mat}`);
    assert.ok(getLoreBannerOverrideUrl(mat)?.startsWith("/banners/"));
  }
  assert.equal(getLoreBannerOverrideUrl("Ruben_Road_Grass.dds"), null);
});

test("WorldBannerReplacer matches announcement materials cleanly and degrades safely in Node", () => {
  const root = new THREE.Group();
  root.add(
    new THREE.Mesh(
      new THREE.PlaneGeometry(2, 1),
      new THREE.MeshStandardMaterial({ name: "Village_ADBoard_A03.dds" })
    )
  );
  root.add(
    new THREE.Mesh(
      new THREE.BoxGeometry(1, 1, 1),
      new THREE.MeshStandardMaterial({ name: "Ruben_Road_Grass.dds" })
    )
  );
  const replacer = new WorldBannerReplacer();
  assert.equal(replacer.applyToWorld(root, 8), 1);
  assert.doesNotThrow(() => replacer.dispose());
});

test("isVillageSignpostMesh removes all legacy village directional signposts while preserving buildings, fences, and lore billboards", () => {
  const shouldRemove = [
    ["Obj_62_Elder_Village_Gr1_leejungpyo1Y", "", "Elder_Village_leejungpyo.dds"],
    ["Primitive_0", "Obj_145_Elder_Village_pointer1Y", "Elder_Village_leejungpyo.dds"],
    ["Obj_84_Besma_Village_Milestone01Y", "", "Besma_Village_Stone01.dds"],
    ["Obj_52_Besma_Village_HeadlineBoardY", "", "Elder_Village_sign_arms.dds"],
    ["Obj_61_Altera_village_ganpan1Y", "", "ruben_middle_gidung.dds"],
    ["Obj_53_Velder_village_leejungpyo1Y", "", "ruben_middle_gidung.dds"],
    ["Obj_69_Village_Hamel_Milestone01Y", "", "Village_Hamel_Signpost.dds"],
    ["Obj_93_sand_villeage_information1Y", "", "sand_villeage_Board.dds"],
    ["Obj_115_sand_villeage_Sign_ExitY", "", "sand_villeage_Board.dds"],
    ["Obj_28_Field_Peita_Villeage_signY", "", "Field_Peita_Type1.dds"],
    ["Obj_15_Field_Velder_Rest_Stage_NaviY", "", "Field_velder_Ty1.dds"],
    ["Obj_10_Field_Sander_Rest_TypeY", "", "Field_Sand_Type1.dds"],
    ["Obj_70_Field_Elder_StageRest_alpaguideY", "", "Field_Elder_Type1.dds"],
    ["Obj_34_Ruben_Villeage_alpaGR1-22Y", "", "Elder_village_villagename.dds"],
    ["Obj_47_Ruben_Villeage_alpaGR2-21Y", "", "Field_Ruben_Dungeon_Gate_Font.dds"],
  ];
  for (const [m, p, mat] of shouldRemove) {
    assert.equal(isVillageSignpostMesh(m, p, mat), true, `Expected signpost removal for ${m}/${p}/${mat}`);
  }

  const shouldKeep = [
    ["Obj_57_Ruben_Villeage_Build_SignY", "", "Village_ADBoard_A03.dds"],
    ["Obj_54_Ruben_Villeage_Build_fence1Y", "", "RUBEN_SWAMP_fence.dds"],
    ["Obj_48_Village_Hamel_Fence_Far02Y", "", "Village_Hamel_Fence.dds"],
    ["Obj_37_Altera_village_bankY", "", "Altera_Village_Bank1.dds"],
    ["Obj_39_Altera_village_bigsang_ganpan1Y", "", "Altera_village_bigsangin_ganpan.dds"],
    ["Obj_61_Ruben_Villeage_Gr1Y", "", "Ruben_Villeage_Road_grassNew.dds"],
  ];
  for (const [m, p, mat] of shouldKeep) {
    assert.equal(isVillageSignpostMesh(m, p, mat), false, `Must NOT strip non-signpost mesh ${m}/${mat}`);
  }

  // Verify buildGraphicNovelEnvironment omits signposts while keeping roads & lore billboards
  const gltfScene = new THREE.Group();
  const road = new THREE.Mesh(
    new THREE.PlaneGeometry(10, 10),
    new THREE.MeshStandardMaterial({ name: "Ruben_Road.dds", map: new THREE.Texture() })
  );
  road.name = "Obj_61_Ruben_Villeage_Gr1Y";
  gltfScene.add(road);

  const signpost = new THREE.Mesh(
    new THREE.BoxGeometry(0.5, 2, 0.5),
    new THREE.MeshStandardMaterial({ name: "Elder_Village_leejungpyo.dds", map: new THREE.Texture() })
  );
  signpost.name = "Obj_62_Elder_Village_Gr1_leejungpyo1Y";
  gltfScene.add(signpost);

  const quality = resolveRenderQualityProfile(
    { viewportWidth: 1280, viewportHeight: 720, devicePixelRatio: 1, maxTextureSize: 4096, maxAnisotropy: 8 },
    "desktop"
  );
  const { root, stats } = buildGraphicNovelEnvironment(gltfScene, createShaderGlobals(), quality);
  assert.equal(stats.rawMeshCount, 2);
  assert.equal(stats.finalMeshCount, 1);
  assert.equal(root.children.length, 1);
});
