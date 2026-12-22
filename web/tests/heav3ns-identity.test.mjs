import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

import {
  BRAND,
  HERO_DISPLAY_IDENTITY,
  NPC_PORTRAIT_URLS,
  WORLD_DISPLAY_IDENTITY,
  formatAstrals,
  formatLumen,
  getHeroPortraitUrl,
  getNpcPortraitUrl,
  getWorldDisplayName,
  sanitizeBrandText,
} from "../src/branding/brandIdentity.ts";
import { UiSfxPlayer } from "../src/audio/uiSfx.ts";
import {
  BIOME_AMBIENCE_SPECS,
  BiomeAmbiencePlayer,
} from "../src/audio/biomeAmbience.ts";
import {
  ATMOSPHERE_CHOICES,
  ATMOSPHERE_PRESETS,
  AtmosphereEngine,
  WEATHER_CHOICES,
  WEATHER_SPECS,
  getPostcardForZone,
  resolveAtmosphereForZone,
  resolveWeatherForZone,
} from "../src/scene/atmosphereEngine.ts";
import {
  PHOTO_CAMERA_PRESETS,
  PHOTO_FILTER_PRESETS,
  PHOTO_FRAME_PRESETS,
  PhotoModeState,
} from "../src/photo/photoModeState.ts";
import {
  decodeLookbookCode,
  encodeLookbookCode,
} from "../src/cashshop/lookbookCodes.ts";
import {
  PROFILE_BANNERS,
  PROFILE_MOOD_TAGS,
  PROFILE_TITLES,
  ProfileCardState,
} from "../src/profile/profileCardState.ts";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = path.resolve(__dirname, "../public");

test("brandIdentity remaps all 17 worlds, 8 heroes, 3 NPCs, and scrubs legacy brand text", () => {
  const worlds = Object.keys(WORLD_DISPLAY_IDENTITY);
  assert.equal(worlds.length, 17);
  for (const slug of worlds) {
    const info = WORLD_DISPLAY_IDENTITY[slug];
    assert.ok(info.displayName.length > 0);
    assert.ok(info.regionKicker.length > 0);
    assert.ok(info.tagline.length > 0);
    assert.equal(getWorldDisplayName(slug), info.displayName);
    assert.ok(BIOME_AMBIENCE_SPECS[info.ambienceId], `Invalid ambienceId for ${slug}`);
    assert.ok(ATMOSPHERE_PRESETS[info.defaultAtmosphere], `Invalid atmosphere for ${slug}`);
    assert.ok(WEATHER_SPECS[info.defaultWeather], `Invalid weather for ${slug}`);
  }

  const heroes = Object.keys(HERO_DISPLAY_IDENTITY);
  assert.equal(heroes.length, 8);
  for (const heroId of heroes) {
    const h = HERO_DISPLAY_IDENTITY[heroId];
    assert.ok(h.callname.length > 0);
    assert.ok(h.epithet.length > 0);
    assert.equal(getHeroPortraitUrl(heroId), h.portraitUrl);
  }

  assert.equal(Object.keys(NPC_PORTRAIT_URLS).length, 3);
  assert.equal(getNpcPortraitUrl("Camilla the Arena Mentor"), NPC_PORTRAIT_URLS.camilla);
  assert.equal(getNpcPortraitUrl("Luriel"), NPC_PORTRAIT_URLS.luriel);
  assert.equal(getNpcPortraitUrl("Ariel"), NPC_PORTRAIT_URLS.ariel);
  assert.equal(getNpcPortraitUrl("Unknown Guard"), null);

  assert.equal(formatAstrals(12500), `12,500 ${BRAND.currencyCode}`);
  assert.equal(formatLumen(4500), `4,500 ${BRAND.gold}`);

  const scrubbed = sanitizeBrandText(
    "Welcome to Elsword Cash Shop in Ruben Village of Elrios — spend K-Ching with Cobo!"
  );
  assert.doesNotMatch(scrubbed, /Elsword|Ruben Village|Elrios|K-Ching|Cobo/i);
  assert.match(scrubbed, /Celestial Atelier/);
  assert.match(scrubbed, /Sylphwood Haven/);
  assert.match(scrubbed, /Astralyn/);
  assert.match(scrubbed, /Astrals/);
  assert.match(scrubbed, /Astrolabe Guild/);
});

test("all bespoke sky dome, zone postcard, and portrait WebP assets exist on disk", () => {
  const skyFiles = ["sky_dawn.webp", "sky_golden.webp", "sky_starlight.webp", "sky_aurora.webp"];
  for (const f of skyFiles) {
    const full = path.join(PUBLIC_DIR, "sky", f);
    assert.ok(fs.existsSync(full), `Missing sky dome: ${f}`);
    assert.ok(fs.statSync(full).size > 10_000, `Sky dome too small: ${f}`);
  }

  const postcards = new Set(Object.values(WORLD_DISPLAY_IDENTITY).map((w) => w.postcardUrl));
  assert.equal(postcards.size, 5);
  for (const url of postcards) {
    const full = path.join(PUBLIC_DIR, url.replace(/^\//, ""));
    assert.ok(fs.existsSync(full), `Missing postcard: ${url}`);
    assert.ok(fs.statSync(full).size > 20_000, `Postcard too small: ${url}`);
  }

  const portraits = [
    ...Object.values(HERO_DISPLAY_IDENTITY).map((h) => h.portraitUrl),
    ...Object.values(NPC_PORTRAIT_URLS),
  ];
  assert.equal(portraits.length, 11);
  for (const url of portraits) {
    const full = path.join(PUBLIC_DIR, url.replace(/^\//, ""));
    assert.ok(fs.existsSync(full), `Missing portrait: ${url}`);
    assert.ok(fs.statSync(full).size > 10_000, `Portrait too small: ${url}`);
  }
});

test("UiSfxPlayer & BiomeAmbiencePlayer degrade safely in Node with clamped mute/volume prefs", () => {
  const sfx = new UiSfxPlayer(false);
  sfx.setVolume(2.5);
  assert.equal(sfx.getVolume(), 1);
  sfx.setVolume(-1);
  assert.equal(sfx.getVolume(), 0);
  sfx.setVolume(0.6);
  assert.equal(sfx.toggleMute(), true);
  assert.equal(sfx.isMuted(), true);
  sfx.setMuted(false);
  const cues = [
    "hover",
    "click",
    "open",
    "close",
    "equip",
    "unequip",
    "purchase",
    "unlock",
    "warp",
    "chatPop",
    "diceRoll",
    "favorite",
    "shutter",
  ];
  for (const c of cues) {
    assert.doesNotThrow(() => sfx.play(c));
  }
  assert.doesNotThrow(() => sfx.dispose());

  const amb = new BiomeAmbiencePlayer(false);
  assert.equal(Object.keys(BIOME_AMBIENCE_SPECS).length, 9);
  amb.setVolume(5);
  assert.equal(amb.getVolume(), 1);
  assert.equal(amb.setZone("ruben_village"), "forest_breeze");
  assert.equal(amb.setZone("hamel_village"), "water_capital");
  assert.equal(amb.setZone("altera_village"), "sky_citadel");
  assert.equal(amb.setZone("sander_village"), "desert_oasis");
  assert.equal(amb.setZone("guild_hall"), "hearth_sanctuary");
  assert.equal(amb.toggleMute(), true);
  assert.doesNotThrow(() => amb.dispose());
});

test("AtmosphereEngine resolves per-zone defaults and manual overrides across all presets", () => {
  assert.equal(ATMOSPHERE_CHOICES.length, 6);
  assert.equal(WEATHER_CHOICES.length, 7);
  assert.equal(resolveAtmosphereForZone("altera_village", "auto"), "aurora");
  assert.equal(resolveAtmosphereForZone("altera_village", "golden"), "golden");
  assert.equal(resolveWeatherForZone("hamel_village", "auto"), "rain");
  assert.equal(resolveWeatherForZone("hamel_village", "snow"), "snow");
  assert.equal(getPostcardForZone("sander_village"), "/postcards/postcard_oasis.webp");

  const engine = new AtmosphereEngine(false);
  const resolved = engine.setZone("velder_village");
  assert.equal(resolved.preset, "golden");
  assert.equal(resolved.weather, "clear");
  assert.equal(engine.setTimeChoice("starlight"), "starlight");
  assert.equal(engine.setWeatherChoice("embers"), "embers");
  engine.dispose();
});

test("PhotoModeState clamps values and returns valid CSS filter strings", () => {
  assert.equal(PHOTO_CAMERA_PRESETS.length, 5);
  assert.equal(PHOTO_FRAME_PRESETS.length, 5);
  assert.equal(PHOTO_FILTER_PRESETS.length, 6);

  const pm = new PhotoModeState();
  pm.setOpen(true);
  assert.equal(pm.isOpen(), true);
  pm.setCameraPreset("hero_bust");
  pm.setFrame("gacha_ssr");
  pm.setFilter("starlight");
  pm.setCaption("a".repeat(80));
  pm.setTiltDeg(99);
  pm.setExposure(5);
  const snap = pm.getSnapshot();
  assert.equal(snap.cameraPreset, "hero_bust");
  assert.equal(snap.frame, "gacha_ssr");
  assert.equal(snap.caption.length, 48);
  assert.ok(snap.tiltDeg <= 15);
  assert.ok(snap.exposure <= 1.4);
  assert.match(pm.getCssFilter(), /brightness/);
});

test("Lookbook share codes roundtrip cleanly and reject tampered or invalid payloads", () => {
  const code = encodeLookbookCode({
    heroId: "elesis",
    title: "Dawnbreaker Gala",
    slots: { costume_top: 1001, costume_hair: 2002, accessory_wing: 3003 },
  });
  assert.ok(code.startsWith("H3LOOK1."));
  const okRes = decodeLookbookCode(code);
  assert.equal(okRes.ok, true);
  if (okRes.ok) {
    assert.equal(okRes.recipe.heroId, "elesis");
    assert.equal(okRes.recipe.title, "Dawnbreaker Gala");
    assert.equal(okRes.recipe.slots.costume_top, 1001);
  }

  const badPrefix = decodeLookbookCode("OTHER.abc.123456");
  assert.equal(badPrefix.ok, false);

  const tampered = code.slice(0, -1) + (code.endsWith("0") ? "1" : "0");
  const badSig = decodeLookbookCode(tampered);
  assert.equal(badSig.ok, false);

  const emptyCode = encodeLookbookCode({ heroId: "elsword", title: "Empty", slots: {} });
  assert.equal(decodeLookbookCode(emptyCode).ok, false);
});

test("ProfileCardState validates banners, titles, moods, tiers, and clamps text fields", () => {
  assert.equal(PROFILE_BANNERS.length, 8);
  assert.equal(PROFILE_TITLES.length, 8);
  assert.equal(PROFILE_MOOD_TAGS.length, 6);

  const card = new ProfileCardState(false);
  const next = card.update({
    displayName: "Sky\nVoyager\t" + "x".repeat(40),
    titleCrest: "Celestial Icon",
    bio: "B".repeat(200),
    moodTag: "📸 Photo Mode",
    bannerId: "aurora_vault",
    frameTier: "sr",
  });
  assert.equal(next.displayName.length, 24);
  assert.equal(next.titleCrest, "Celestial Icon");
  assert.equal(next.bio.length, 120);
  assert.equal(next.moodTag, "📸 Photo Mode");
  assert.equal(next.bannerId, "aurora_vault");
  assert.equal(next.frameTier, "sr");
  assert.equal(card.getBannerSpec().id, "aurora_vault");

  const ignored = card.update({
    titleCrest: "Fake Unauthorized Title",
    bannerId: "nonexistent",
  });
  assert.equal(ignored.titleCrest, "Celestial Icon");
  assert.equal(ignored.bannerId, "aurora_vault");
});

test("player-facing UI surfaces contain zero legacy ELRIOS BOUTIQUE / K-Ching / Elrios Guild leaks", () => {
  const webRoot = path.resolve(__dirname, "..");
  const checks = [
    ["index.html", ["Ruben Village", "Elder Village", "Skill Tree — Elsword", "aria-label=\"Cash Shop\""]],
    ["src/cashshop/cashShopRenderer.ts", ["ELRIOS BOUTIQUE", "K-Ching", "Elrios Gacha Fashion Boutique"]],
    ["src/ui/guildUi.ts", ["Elrios Guild Hall", "Elrios Guild Board", "Found Your Own Elrios Guild"]],
    ["src/lobby/lobbyRenderer.ts", ["Elrios Worlds"]],
    ["src/inventory/inventoryRenderer.ts", ["Browse Cash Shop", "Open Cash Shop"]],
  ];
  for (const [rel, forbidden] of checks) {
    const content = fs.readFileSync(path.join(webRoot, rel), "utf8");
    for (const token of forbidden) {
      assert.ok(!content.includes(token), `Legacy template string '${token}' still present in ${rel}`);
    }
  }
});

test("PhotoModeController triggers synchronous renderNow() hook before capture and styles postcard frame", () => {
  const pmUi = fs.readFileSync(path.resolve(__dirname, "../src/ui/photoModeUi.ts"), "utf8");
  const ren = fs.readFileSync(path.resolve(__dirname, "../src/scene/renderer.ts"), "utf8");
  assert.ok(ren.includes("public renderNow(): void"), "ElswordRenderer must expose renderNow() for non-blank WebGL snapshots");
  assert.ok(pmUi.includes("this.cb.onBeforeCapture?.()"), "PhotoModeController must call onBeforeCapture() before drawImage()");
  assert.ok(pmUi.includes('snap.frame === "postcard"'), "PhotoModeController captureSnapshot() must style the postcard frame");
});
