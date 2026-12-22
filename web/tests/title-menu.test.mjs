import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

import { TITLE_SCENES, TitleMenuController } from "../src/ui/titleMenu.ts";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const WEB_DIR = path.resolve(__dirname, "..");

test("title menu assets exist as valid non-trivial WebP files on disk", () => {
  assert.equal(TITLE_SCENES.length, 3);
  for (const scene of TITLE_SCENES) {
    const file = path.join(WEB_DIR, "public", scene.url.replace(/^\//, ""));
    assert.ok(fs.existsSync(file), `Missing title scene WebP: ${scene.url}`);
    const buf = fs.readFileSync(file);
    assert.ok(buf.byteLength > 20_000, `Title scene too small: ${scene.url}`);
    assert.equal(buf.subarray(0, 4).toString("ascii"), "RIFF");
    assert.equal(buf.subarray(8, 12).toString("ascii"), "WEBP");
  }
});

test("index.html positions #el-title-menu cleanly between #el-splash and #el-lobby-root with zero legacy leaks", () => {
  const html = fs.readFileSync(path.join(WEB_DIR, "index.html"), "utf8");
  const splashIdx = html.indexOf('id="el-splash"');
  const titleIdx = html.indexOf('id="el-title-menu"');
  const lobbyIdx = html.indexOf('id="el-lobby-root"');
  assert.ok(splashIdx > 0 && titleIdx > splashIdx && lobbyIdx > titleIdx);

  const section = html.slice(titleIdx, html.indexOf('id="viewport"'));
  assert.ok(section.includes("TOUCH TO START"));
  assert.ok(section.includes("HEAV3NS"));
  assert.doesNotMatch(section, /\b(Elsword|Elrios|Ruben|K-Ching|Cobo|WASM|WebGL|x2\.exe)\b/i);
});

test("TitleMenuController manages open, scene switching, roster/server state, and clean start handoff", async () => {
  let started = 0;
  let sfx = 0;
  const ctrl = new TitleMenuController(null, {
    onStart: () => {
      started += 1;
    },
    onStartSfx: () => {
      sfx += 1;
    },
  });

  assert.equal(ctrl.isVisible(), false);
  ctrl.setRosterCount(5);
  ctrl.setServerStatus("online");
  ctrl.setScene("horizon");
  ctrl.open();

  const snap = ctrl.getSnapshot();
  assert.equal(snap.visible, true);
  assert.equal(snap.scene, "horizon");
  assert.equal(snap.rosterCount, 5);
  assert.equal(snap.serverStatus, "online");

  await ctrl.triggerStart();
  assert.equal(ctrl.isVisible(), false);
  assert.equal(started, 1);
  assert.equal(sfx, 1);
  ctrl.dispose();
});
