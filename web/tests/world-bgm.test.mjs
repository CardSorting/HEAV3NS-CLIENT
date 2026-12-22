import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

import {
  WORLD_BGM_TRACKS,
  WorldBgmPlayer,
  computeEqualPowerGains,
  resolveBgmTrackForZone,
} from "../src/audio/worldBgm.ts";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const WEB_DIR = path.resolve(__dirname, "..");
const MANIFEST_PATH = path.resolve(__dirname, "../../staging/assets/worlds_manifest.json");

test("All 12 Lyria 4 Title, Town, Zone & Sanctuary BGM MP3 files exist on disk with valid MP3/ID3 headers", () => {
  const entries = Object.values(WORLD_BGM_TRACKS);
  assert.equal(entries.length, 12);

  for (const track of entries) {
    assert.ok(track.url.startsWith("/audio/bgm/"), `unexpected BGM URL: ${track.url}`);
    const relPath = track.url.replace(/^\//, "");
    const absPath = path.join(WEB_DIR, "public", relPath);
    assert.ok(fs.existsSync(absPath), `Missing staged BGM MP3: ${absPath}`);
    const buf = fs.readFileSync(absPath);
    assert.ok(buf.byteLength > 1_000_000, `BGM MP3 unexpectedly small (${buf.byteLength} bytes): ${track.id}`);
    const isId3 = buf.subarray(0, 3).toString("ascii") === "ID3";
    const isMpegSync = buf[0] === 0xff && (buf[1] & 0xe0) === 0xe0;
    assert.ok(isId3 || isMpegSync, `Invalid MP3/ID3 header in ${track.id}`);
  }
});

test("resolveBgmTrackForZone maps all 17 worlds, paired rest areas, Lobby, and Story Rooms cleanly", () => {
  const manifest = JSON.parse(fs.readFileSync(MANIFEST_PATH, "utf8"));
  for (const w of manifest.worlds) {
    const track = resolveBgmTrackForZone(w.slug);
    assert.ok(track && track.url.endsWith(".mp3"), `Missing BGM track for world ${w.slug}`);
  }

  // Paired town + rest area share seamless track IDs (no jarring restart across gates)
  assert.equal(resolveBgmTrackForZone("elder_village").id, resolveBgmTrackForZone("elder_rest").id);
  assert.equal(resolveBgmTrackForZone("besma_village").id, resolveBgmTrackForZone("besma_rest").id);
  assert.equal(resolveBgmTrackForZone("altera_village").id, resolveBgmTrackForZone("altera_rest").id);
  assert.equal(resolveBgmTrackForZone("feita_village").id, resolveBgmTrackForZone("feita_rest").id);
  assert.equal(resolveBgmTrackForZone("velder_village").id, resolveBgmTrackForZone("velder_rest").id);
  assert.equal(resolveBgmTrackForZone("hamel_village").id, resolveBgmTrackForZone("hamel_rest").id);
  assert.equal(resolveBgmTrackForZone("sander_village").id, resolveBgmTrackForZone("sander_rest").id);

  // Distinct themes for Hamel Ship, Guild Hall, and Lobby Sanctuary
  assert.equal(resolveBgmTrackForZone("velder_ship_to_hamel").id, "velder_ship_to_hamel");
  assert.equal(resolveBgmTrackForZone("guild_hall").id, "guild_hall");
  assert.equal(resolveBgmTrackForZone("lobby_sanctuary").id, "lobby_sanctuary");
  assert.equal(resolveBgmTrackForZone("title_menu").id, "title_theme");
  assert.equal(resolveBgmTrackForZone("splash").id, "title_theme");
});

test("WorldBgmPlayer recovers cleanly from autoplay rejection via unlockPlayback without getting stuck at volume 0", async () => {
  let allowPlay = false;
  const decks = [];
  const createDeck = (url) => {
    const d = {
      src: url,
      loop: false,
      preload: "auto",
      volume: 0,
      paused: true,
      async play() {
        if (!allowPlay) {
          const err = new Error("Autoplay blocked");
          err.name = "NotAllowedError";
          throw err;
        }
        this.paused = false;
      },
      pause() {
        this.paused = true;
      },
    };
    decks.push(d);
    return d;
  };
  const bgm = new WorldBgmPlayer({ createDeck, crossfadeMs: 800, persistPrefs: false });
  bgm.setVolume(0.5);
  bgm.playForZone("title_menu");
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(bgm.getSnapshot().awaitingGesture, true);

  // Switching track while blocked must NOT leave incoming deck stuck at volume 0
  bgm.playForZone("lobby_sanctuary");
  await new Promise((r) => setTimeout(r, 10));
  assert.ok(decks[1].volume > 0.4, `Expected non-zero target volume, got ${decks[1].volume}`);

  // Explicit unlock succeeds and starts playback cleanly
  allowPlay = true;
  bgm.unlockPlayback();
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(bgm.getSnapshot().awaitingGesture, false);
  assert.equal(decks[1].paused, false);
  bgm.dispose();
});

test("resolveBgmTrackForZone check", () => {
  assert.equal(resolveBgmTrackForZone("sparring_sander_oasis").id, "sander_village");
  assert.equal(resolveBgmTrackForZone("sparring_garpai_rock").id, "besma_village");
  assert.equal(resolveBgmTrackForZone("sparring_druid_forest_glade").id, "ruben_village");
});

test("WorldBgmPlayer preserves seamless playback across paired zones, crossfades across biomes, and enforces mute/volume/dispose", async () => {
  const decks = [];
  const createDeck = (url) => {
    const d = {
      src: url,
      loop: false,
      preload: "auto",
      volume: 0,
      paused: true,
      playCalls: 0,
      pauseCalls: 0,
      async play() {
        this.playCalls += 1;
        this.paused = false;
      },
      pause() {
        this.pauseCalls += 1;
        this.paused = true;
      },
    };
    decks.push(d);
    return d;
  };

  const bgm = new WorldBgmPlayer({ createDeck, crossfadeMs: 60, persistPrefs: false });
  bgm.playForZone("elder_village");
  assert.equal(decks.length, 1);
  assert.equal(bgm.getSnapshot().trackId, "elder_village");
  assert.equal(decks[0].loop, true);
  assert.equal(decks[0].paused, false);

  // Moving to paired Elder Rest Area MUST NOT spawn a second deck or restart the track
  bgm.playForZone("elder_rest");
  assert.equal(decks.length, 1, "paired town -> rest area must continue seamlessly without deck reset");
  assert.equal(bgm.getSnapshot().zoneKey, "elder_rest");

  // Moving to a new biome (Hamel Village) crossfades cleanly and releases previous deck
  bgm.playForZone("hamel_village");
  assert.equal(decks.length, 2);
  assert.equal(bgm.getSnapshot().trackId, "hamel_village");

  for (let i = 0; i < 40 && !decks[0].paused; i++) {
    await new Promise((r) => setTimeout(r, 25));
  }
  assert.equal(decks[0].paused, true, "old deck must be paused after crossfade");
  assert.equal(decks[0].src, "", "old deck src must be released to prevent memory leaks");
  assert.ok(decks[1].volume > 0.3, `new deck should reach target volume, got ${decks[1].volume}`);

  // Mute & unmute toggle
  bgm.toggleMute();
  assert.equal(bgm.isMuted(), true);
  assert.equal(decks[1].paused, true);

  bgm.setVolume(0.75);
  assert.equal(bgm.isMuted(), false, "raising volume should cleanly unmute");
  assert.equal(decks[1].paused, false);

  bgm.dispose();
  assert.equal(decks[1].paused, true);
  assert.equal(decks[1].src, "");
});

test("computeEqualPowerGains preserves constant acoustic energy (cos^2 + sin^2 === 1) across the entire crossfade", () => {
  for (const t of [0, 0.1, 0.25, 0.5, 0.75, 0.9, 1]) {
    const { outGain, inGain } = computeEqualPowerGains(t);
    const power = outGain * outGain + inGain * inGain;
    assert.ok(Math.abs(power - 1) < 1e-9, `Expected unit power at t=${t}, got ${power}`);
  }
  const mid = computeEqualPowerGains(0.5);
  assert.ok(mid.outGain > 0.7 && mid.inGain > 0.7, "Midpoint must be ~0.707 (-3 dB each, 0 dB summed)");
});

test("WorldBgmPlayer handles rapid re-entrant mid-fade switches cleanly with zero ghost deck leaks", async () => {
  const decks = [];
  const createDeck = (url) => {
    const d = {
      src: url,
      loop: false,
      preload: "auto",
      volume: 0,
      paused: true,
      async play() {
        this.paused = false;
      },
      pause() {
        this.paused = true;
      },
    };
    decks.push(d);
    return d;
  };
  const bgm = new WorldBgmPlayer({ createDeck, crossfadeMs: 120, persistPrefs: false });
  bgm.playForZone("ruben_village");
  bgm.playForZone("elder_village");
  bgm.playForZone("hamel_village");
  bgm.playForZone("sander_village");

  for (let i = 0; i < 40 && decks.some((d, idx) => idx < 3 && !d.paused); i++) {
    await new Promise((r) => setTimeout(r, 20));
  }
  assert.equal(decks[0].paused, true);
  assert.equal(decks[1].paused, true);
  assert.equal(decks[2].paused, true);
  assert.equal(decks[3].paused, false);
  assert.ok(decks[3].volume > 0.35);
  bgm.dispose();
});
