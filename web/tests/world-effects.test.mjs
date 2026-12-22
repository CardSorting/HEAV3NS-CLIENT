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
} from "../src/scene/worldEffects.ts";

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
