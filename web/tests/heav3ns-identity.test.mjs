import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

import {
  BRAND,
  CLASS_DISPLAY_IDENTITY,
  HERO_DISPLAY_IDENTITY,
  NPC_PORTRAIT_URLS,
  WORLD_DISPLAY_IDENTITY,
  formatAstrals,
  formatLumen,
  getClassDisplayName,
  getClassShortCode,
  getHeroDisplayName,
  getHeroLobbyBackdropUrl,
  getHeroPortraitUrl,
  getNpcPortraitUrl,
  getWorldDisplayName,
  sanitizeBrandText,
} from "../src/branding/brandIdentity.ts";
import { CASHSHOP_HERO_LABELS } from "../src/cashshop/cashShopState.ts";
import { UiSfxPlayer, getFootstepSurfaceForZone } from "../src/audio/uiSfx.ts";
import { getNpcRoleBadge, listNpcRoleBadges } from "../src/icons/npcRoleEmblems.ts";
import { buildStoryInviteSummary, downloadStoryInviteCardPng } from "../src/sparring/storyInviteCard.ts";
import { ALL_PASSPORT_REALM_SLUGS, ExplorerPassport } from "../src/worlds/explorerPassport.ts";
import { filterCommandItems } from "../src/ui/commandPalette.ts";
import { getSessionMoodLabel, getTimeOfDayGreeting } from "../src/branding/ambientPresence.ts";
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
  SKILL_SIGIL_FALLBACK_ICON,
  STARTER_GEAR_ICONS,
  createAstralCoreGemUri,
  createComboRankBadgeUri,
} from "../src/icons/celestialStarterIcons.ts";
import { NowPlayingToast } from "../src/ui/nowPlayingToast.ts";
import { GENERAL_ASTRAL_LORE, ZONE_MICRO_LORE, getLoreForZone } from "../src/branding/astralLore.ts";
import { STYLE_MUSE_POOL, getDailyStyleMuse } from "../src/cashshop/dailyStyleMuse.ts";
import { WORLD_BGM_TRACKS, WorldBgmPlayer } from "../src/audio/worldBgm.ts";
import {
  PROFILE_BANNERS,
  PROFILE_MOOD_TAGS,
  PROFILE_TITLES,
  ProfileCardState,
} from "../src/profile/profileCardState.ts";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = path.resolve(__dirname, "../public");

test("brandIdentity remaps all 16 worlds, 8 heroes, 3 NPCs, and scrubs legacy brand text", () => {
  const worlds = Object.keys(WORLD_DISPLAY_IDENTITY);
  assert.equal(worlds.length, 16);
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

test("Wave 2: PWA icons, manifest, hero lobby backdrops, zero legacy UI sprites, and NowPlayingToast invariants", () => {
  for (const icon of ["favicon-32.png", "apple-touch-icon.png", "icon-192.png", "icon-512.png"]) {
    const p = path.join(PUBLIC_DIR, "icons", icon);
    assert.ok(fs.existsSync(p), `Missing app icon: ${icon}`);
    assert.ok(fs.statSync(p).size > 1_000, `App icon too small: ${icon}`);
  }
  const manifest = JSON.parse(fs.readFileSync(path.join(PUBLIC_DIR, "manifest.webmanifest"), "utf8"));
  assert.ok(Array.isArray(manifest.icons) && manifest.icons.length >= 2, "manifest.webmanifest must define icons");

  for (const heroId of Object.keys(HERO_DISPLAY_IDENTITY)) {
    const bgUrl = getHeroLobbyBackdropUrl(heroId);
    const full = path.join(PUBLIC_DIR, bgUrl.replace(/^\//, ""));
    assert.ok(fs.existsSync(full), `Missing lobby backdrop for ${heroId}: ${bgUrl}`);
  }

  for (const [k, uri] of Object.entries(STARTER_GEAR_ICONS)) {
    assert.ok(uri.startsWith("data:image/svg+xml;"), `Starter icon ${k} must be SVG data URI`);
  }
  assert.ok(SKILL_SIGIL_FALLBACK_ICON.startsWith("data:image/svg+xml;"));
  assert.ok(createAstralCoreGemUri(true, 0).startsWith("data:image/svg+xml;"));
  assert.ok(createAstralCoreGemUri(false, 1).startsWith("data:image/svg+xml;"));
  assert.ok(createComboRankBadgeUri("S").startsWith("data:image/svg+xml;"));

  const srcFiles = [
    "src/inventory/inventoryState.ts",
    "src/skills/skillTreeState.ts",
    "src/hud/widgets/statusPlateWidget.ts",
    "src/hud/widgets/combatOverlayWidgets.ts",
  ];
  const webRoot = path.resolve(__dirname, "..");
  for (const rel of srcFiles) {
    const text = fs.readFileSync(path.join(webRoot, rel), "utf8");
    assert.doesNotMatch(
      text,
      /\/staging\/assets\/ui\/(?:icon_eq_|ell_|num_red_|combo_|cutin_elsword_|icon_mega_slash)/,
      `Legacy UI sprite still referenced in ${rel}`
    );
  }

  const toast = new NowPlayingToast(null);
  assert.doesNotThrow(() => toast.show("Celestial Sanctuary", "Forest Breeze & Chimes"));
  assert.doesNotThrow(() => toast.resetDedup());
  assert.doesNotThrow(() => toast.hide());
  assert.doesNotThrow(() => toast.dispose());
});

test("Wave 3: Astralyn micro-lore, Daily Style Muse, and automatic BGM follow without obtrusive Jukebox UI", () => {
  assert.equal(Object.keys(ZONE_MICRO_LORE).length, 16);
  assert.ok(GENERAL_ASTRAL_LORE.length >= 4);
  for (const slug of Object.keys(WORLD_DISPLAY_IDENTITY)) {
    const lore = getLoreForZone(slug);
    assert.ok(lore.length > 20, `Missing lore for ${slug}`);
    assert.doesNotMatch(lore, /Elsword|Elrios|Ruben|K-Ching|Cobo/i, `Legacy leak in lore for ${slug}`);
  }

  assert.equal(STYLE_MUSE_POOL.length, 14);
  const d1 = getDailyStyleMuse(new Date("2026-12-21T12:00:00Z"));
  const d1Repeat = getDailyStyleMuse(new Date("2026-12-21T23:59:00Z"));
  const d2 = getDailyStyleMuse(new Date("2026-12-22T12:00:00Z"));
  assert.equal(d1.dateKey, "2026-12-21");
  assert.equal(d1.id, d1Repeat.id, "Daily Style Muse must be deterministic per UTC day");
  assert.equal(d1.palette.length, 3);
  assert.ok(d2.title.length > 0);

  assert.equal(Object.keys(WORLD_BGM_TRACKS).length, 12);
  const bgm = new WorldBgmPlayer({ createDeck: () => null, persistPrefs: false });
  bgm.playForZone("ruben_village");
  assert.equal(bgm.isTrackLocked(), false);
  bgm.playTrack("sander_village");
  assert.equal(bgm.isTrackLocked(), true);
  assert.equal(bgm.getLockedTrackId(), "sander_village");
  // Zone warp must NOT override manual lock
  bgm.playForZone("hamel_village");
  assert.equal(bgm.getSnapshot().trackId, "sander_village");
  // Clearing lock snaps cleanly back to current zone (hamel_village)
  bgm.clearTrackLock();
  assert.equal(bgm.isTrackLocked(), false);
  assert.equal(bgm.getSnapshot().trackId, "hamel_village");
  bgm.dispose();

  // Regression guard: Astral Jukebox popover & buttons stay removed
  const webRoot = path.resolve(__dirname, "..");
  assert.equal(fs.existsSync(path.join(webRoot, "src/ui/jukeboxPopover.ts")), false);
  const html = fs.readFileSync(path.join(webRoot, "index.html"), "utf8");
  assert.ok(!html.includes("el-jukebox-popover"));
  assert.ok(!html.includes("btn-jukebox-toggle"));
  assert.ok(!html.includes("Open Astral Jukebox"));
  const mainTs = fs.readFileSync(path.join(webRoot, "src/main.ts"), "utf8");
  assert.ok(!mainTs.includes("jukeboxPopover"));
  assert.ok(mainTs.includes('kicker: "WELCOME BACK!"'), "Initial Lobby -> Town transition must greet with Welcome Back!");
  assert.ok(mainTs.includes("title: displayNick"), "Initial Lobby -> Town transition must show sanitized character name");
});

test("Wave 4: NPC role emblems, surface footsteps, portal hum, and Story Room invite cards", () => {
  const badges = listNpcRoleBadges();
  assert.ok(badges.length >= 12);
  for (const b of badges) {
    assert.ok(b.svgUri.startsWith("data:image/svg+xml;"), `Invalid SVG badge for ${b.role}`);
    assert.match(b.accentHex, /^#[0-9a-f]{6}$/i);
  }
  assert.equal(getNpcRoleBadge("unknown_role").role, "default");

  assert.equal(getFootstepSurfaceForZone("ruben_village"), "grass");
  assert.equal(getFootstepSurfaceForZone("hamel_village"), "water");
  assert.equal(getFootstepSurfaceForZone("sander_village"), "sand");
  assert.equal(getFootstepSurfaceForZone("velder_ship_to_hamel"), "wood");
  assert.equal(getFootstepSurfaceForZone("velder_village"), "stone");

  const sfx = new UiSfxPlayer(false);
  assert.doesNotThrow(() => sfx.playFootstep("grass", false));
  assert.doesNotThrow(() => sfx.playFootstep("stone", true));
  assert.doesNotThrow(() => sfx.setPortalProximity(0.75));
  assert.doesNotThrow(() => sfx.setPortalProximity(0));
  sfx.dispose();

  const summary = buildStoryInviteSummary({
    title: "Starlight Tea",
    roomCode: "#H3-104",
    themeLabel: "Chill Lounge",
    moodLabel: "Twilight",
    stageName: "Sylphwood Haven",
    castCount: 2,
    maxCast: 4,
  });
  assert.match(summary, /Starlight Tea/);
  assert.match(summary, /#H3-104/);
  assert.equal(
    downloadStoryInviteCardPng({
      title: "Starlight Tea",
      roomCode: "#H3-104",
      themeLabel: "Chill Lounge",
      moodLabel: "Twilight",
      stageName: "Sylphwood Haven",
      castCount: 2,
      maxCast: 4,
    }),
    false
  );
});

test("Wave 5: ExplorerPassport tracks visited realms and WorldMapUi remaps display names", () => {
  assert.equal(ALL_PASSPORT_REALM_SLUGS.length, 16);
  const pp = new ExplorerPassport(false);
  assert.deepEqual(pp.getSummary(), { visited: 0, total: 16, pct: 0 });
  assert.equal(pp.stampZone("ruben_village"), true);
  assert.equal(pp.stampZone("ruben_village"), false, "Duplicate stamp must return false");
  assert.equal(pp.stampZone("nonexistent_realm"), false);
  assert.equal(pp.stampZone("hamel_village"), true);
  assert.equal(pp.hasVisited("ruben_village"), true);
  assert.equal(pp.hasVisited("hamel_village"), true);
  assert.equal(pp.getSummary().visited, 2);

  const wm = fs.readFileSync(path.resolve(__dirname, "../src/ui/worldMapUi.ts"), "utf8");
  assert.ok(wm.includes("getWorldDisplayName"), "WorldMapUi must route labels through getWorldDisplayName()");
  const mainTs = fs.readFileSync(path.resolve(__dirname, "../src/main.ts"), "utf8");
  assert.ok(mainTs.includes("passport.stampZone"), "main.ts must stamp visited realms in ExplorerPassport");
});

test("Wave 6: sanitizeBrandText scrubs ALL live town_npcs_manifest titles/greetings and Command Palette filters cleanly", () => {
  const manifestPath = path.resolve(__dirname, "../../staging/assets/town_npcs_manifest.json");
  if (fs.existsSync(manifestPath)) {
    const raw = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
    const legacyRe = /\b(Elsword|Elrios|El\s+Search|K-?Ching|Cobo|Ruben|Elder|Bethma|Besma|Altera|Feita|Velder|Hamel|Sander|Nasod|Ponggos?|Wally's\s+Castle|Water\s+Temple|El\s+Tree|El\s+shards|Guild\s+Hall)\b/;
    const check = (obj) => {
      if (!obj || typeof obj !== "object") return;
      if (Array.isArray(obj)) {
        for (const it of obj) check(it);
        return;
      }
      for (const [k, v] of Object.entries(obj)) {
        if ((k === "title" || k === "greeting") && typeof v === "string") {
          const cleaned = sanitizeBrandText(v);
          assert.ok(
            !legacyRe.test(cleaned),
            `Legacy noun leaked after sanitizeBrandText [${k}]: "${v}" -> "${cleaned}"`
          );
        } else {
          check(v);
        }
      }
    };
    check(raw);
  }

  const sample = [
    { id: "1", group: "Realms", icon: "✦", label: "Sylphwood Haven", hint: "VERDANT REACH", run: () => {} },
    { id: "2", group: "Realms", icon: "✦", label: "Aetheria Citadel", hint: "SKY SPIRES", run: () => {} },
    { id: "3", group: "Atmosphere", icon: "✦", label: "Sky: Aurora", hint: "Amber Dunes", run: () => {} },
  ];
  assert.equal(filterCommandItems(sample, "aetheria")[0].id, "2");
  assert.equal(filterCommandItems(sample, "amber")[0].id, "3");
  assert.equal(filterCommandItems(sample, "zzzz_nope").length, 0);
});

test("Wave 7: Story Rooms, chat chips, arrival banner, and time-of-day greetings are 100% HEAV3NS", () => {
  const rp = fs.readFileSync(path.resolve(__dirname, "../src/sparring/roleplayEngine.ts"), "utf8");
  assert.doesNotMatch(rp, /\b(Elrios|Ruben|Sander Oasis|Winter Velder|Velder Ember|Hamel's founding)\b/);

  const chat = fs.readFileSync(path.resolve(__dirname, "../src/hud/replikaChatFeatures.ts"), "utf8");
  assert.ok(!chat.includes("Ruben Village"), "Quick suggestion chip must not mention Ruben Village");

  const mainTs = fs.readFileSync(path.resolve(__dirname, "../src/main.ts"), "utf8");
  assert.ok(mainTs.includes("info?.displayName ?? world.name"), "showZoneArrivalBanner must display remapped HEAV3NS name");
  assert.ok(
    !mainTs.includes("Initializing HEAV3NS-CLIENT (WebGL2 + elsword_client_core.wasm)"),
    "main.ts boot chat must not leak WASM filename"
  );

  assert.equal(getSessionMoodLabel(7), "Dawn Horizon");
  assert.equal(getSessionMoodLabel(14), "Sunlit Skies");
  assert.equal(getSessionMoodLabel(19), "Golden Dusk");
  assert.equal(getSessionMoodLabel(23), "Starlight Watch");
  assert.match(getTimeOfDayGreeting(9, "Vael", "Sylphwood Haven"), /Good morning, Vael/);
  assert.match(getTimeOfDayGreeting(22, "Lyra", "Mirage Oasis"), /Starlight greets you, Lyra/);
});

test("Hero & class display-name remap uses unique HEAV3NS names everywhere without mutating internal IDs", () => {
  const officialHeroNames = /\b(Elsword|Aisha|Rena|Raven|Eve|Chung|Ara|Elesis)\b/;
  const officialClassNames =
    /\b(Lord Knight|Rune Slayer|Elemental Master|Wind Sneaker|Blade Master|Code:\s*Nemesis|Iron Paladin|Sakra Devanam|Blazing Heart)\b/i;

  const expectedHeroes = {
    elsword: "Vael",
    aisha: "Lyra",
    rena: "Sylva",
    raven: "Kael",
    eve: "Seraph",
    chung: "Orin",
    ara: "Hana",
    elesis: "Astrid",
  };
  assert.equal(Object.keys(HERO_DISPLAY_IDENTITY).length, 8);
  const seenHeroNames = new Set();
  for (const [id, expected] of Object.entries(expectedHeroes)) {
    const actual = getHeroDisplayName(id);
    assert.equal(actual, expected, `Unexpected display name for ${id}`);
    assert.doesNotMatch(actual, officialHeroNames);
    assert.ok(!seenHeroNames.has(actual), `Duplicate hero display name: ${actual}`);
    seenHeroNames.add(actual);
    assert.equal(CASHSHOP_HERO_LABELS[id], expected, `CASHSHOP_HERO_LABELS mismatch for ${id}`);
  }
  assert.equal(CASHSHOP_HERO_LABELS.all, "Universal");

  const expectedClasses = {
    lord_knight: ["Solar Paladin", "SP"],
    rune_slayer: ["Rune Arcanist", "RA"],
    elemental_master: ["Astral Sage", "AS"],
    wind_sneaker: ["Gale Runner", "GR"],
    blade_master: ["Ashblade", "AB"],
    code_nemesis: ["Seraph Sovereign", "SS"],
    iron_paladin: ["Azure Bastion", "ZB"],
    sakra_devanam: ["Lotus Lancer", "LL"],
    blazing_heart: ["Dawnbreaker", "DB"],
  };
  assert.equal(Object.keys(CLASS_DISPLAY_IDENTITY).length, 9);
  for (const [classId, [expectedName, expectedCode]] of Object.entries(expectedClasses)) {
    assert.equal(getClassDisplayName(classId), expectedName, `Class name mismatch for ${classId}`);
    assert.equal(getClassShortCode(classId), expectedCode, `Short code mismatch for ${classId}`);
    assert.doesNotMatch(expectedName, officialClassNames);
  }

  // Case-sensitive hero scrubbing MUST protect common English words ("even", "evening", "ever")
  const scrubbed = sanitizeBrandText(
    "Elsword Lord Knight, Aisha Elemental Master, Rena Wind Sneaker, Raven Blade Master, Eve Code: Nemesis, Chung Iron Paladin, Ara Sakra Devanam, and Elesis Blazing Heart met even on an evening ever remembered."
  );
  assert.doesNotMatch(scrubbed, officialHeroNames);
  assert.doesNotMatch(scrubbed, officialClassNames);
  assert.match(scrubbed, /Vael Solar Paladin/);
  assert.match(scrubbed, /Lyra Astral Sage/);
  assert.match(scrubbed, /Sylva Gale Runner/);
  assert.match(scrubbed, /Kael Ashblade/);
  assert.match(scrubbed, /Seraph Seraph Sovereign/);
  assert.match(scrubbed, /Orin Azure Bastion/);
  assert.match(scrubbed, /Hana Lotus Lancer/);
  assert.match(scrubbed, /Astrid Dawnbreaker/);
  assert.match(scrubbed, /even on an evening ever remembered/);

  const webRoot = path.resolve(__dirname, "..");
  const invState = fs.readFileSync(path.join(webRoot, "src/inventory/inventoryState.ts"), "utf8");
  const invRen = fs.readFileSync(path.join(webRoot, "src/inventory/inventoryRenderer.ts"), "utf8");
  for (const name of Object.values(expectedHeroes)) {
    assert.ok(invState.includes(`"${name}"`), `inventoryState.ts missing hero display name ${name}`);
    assert.ok(invRen.includes(`"${name}"`), `inventoryRenderer.ts missing hero display name ${name}`);
  }
  const lobbyRen = fs.readFileSync(path.join(webRoot, "src/lobby/lobbyRenderer.ts"), "utf8");
  assert.ok(lobbyRen.includes("getHeroDisplayName("), "lobbyRenderer.ts must remap hero names via getHeroDisplayName()");
  assert.ok(lobbyRen.includes("getClassDisplayName("), "lobbyRenderer.ts must remap class names via getClassDisplayName()");
  assert.ok(lobbyRen.includes("getClassShortCode("), "lobbyRenderer.ts must remap short codes via getClassShortCode()");
  const pvpUi = fs.readFileSync(path.join(webRoot, "src/ui/pvpUi.ts"), "utf8");
  assert.ok(pvpUi.includes("getClassDisplayName("), "pvpUi.ts must remap class titles via getClassDisplayName()");
  assert.ok(!pvpUi.includes("Returned to Ruben Village"), "pvpUi.ts must not mention Ruben Village");

  const html = fs.readFileSync(path.join(webRoot, "index.html"), "utf8");
  assert.ok(!html.includes("Low (Lord Knight)"), "index.html Scene Cast must use Solar Paladin");
  assert.ok(!html.includes("Edan (Blade Master)"), "index.html Scene Cast must use Ashblade");
  assert.ok(!html.includes("Lime (Wind Sneaker)"), "index.html Scene Cast must use Gale Runner");
  assert.ok(!html.includes("Penensio (Rune Slayer)"), "index.html Scene Cast must use Rune Arcanist");
  assert.ok(html.includes('id="el-mm-region"'), "Minimap header must include Astrolabe region kicker");

  const guildUi = fs.readFileSync(path.join(webRoot, "src/ui/guildUi.ts"), "utf8");
  assert.ok(guildUi.includes("sanitizeBrandText(ad.guildName)"), "guildUi.ts must sanitize board guild names");
  const pcUi = fs.readFileSync(path.join(webRoot, "src/ui/profileCardUi.ts"), "utf8");
  assert.ok(pcUi.includes("Astralyn Lore Dispatches"), "profileCardUi.ts must render Astralyn Lore Dispatches");
  assert.equal(sanitizeBrandText("Wrath of the El · El Shard"), "Wrath of the Stars · Astral Shard");
});
