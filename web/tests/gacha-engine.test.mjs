/**
 * Automated Verification Suite for HEAV3NS Factory-Driven 4-Tier Celestial Wishes:
 *   1. Exact 4-tier Markov soft-pity / hard-pity / consolidated probabilities across all 5 lanes
 *   2. 100,000-pull Monte Carlo statistical convergence proof & zero hard-pity / 50-50 guarantee breaches
 *   3. Open/Closed Factory Pattern strict tier & banner separation proof across ALL 8 heroes x 5 banners:
 *        - Common (2★)     = JoySwordCloud Dungeon & NPC Equipment ONLY (weapon, top, bottom, gloves, shoes)
 *        - Rare (3★)       = Non-Ice-Burner Costumes ONLY
 *        - IB Rare (4★)    = Ice Burner Body Pieces (top, bottom, gloves, shoes)
 *        - Super Rare (5★) = IB Weapons, Hair, Wings, Crowns & All IB Accessories on IB banners;
 *                            Pets ONLY on Pets Banner; Mounts ONLY on Mounts Banner!
 *   4. Zero-Fallback Custody: every icon WebP, 216 Dungeon GLBs, and all 5 Google Flow Veo MP4s exist on disk
 *   5. Atomic EconomyLedger, Spark (pity preserved), Departure 50-pull cap, 300-Pull Selector & RP Commissions
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

import {
  GACHA_BANNERS,
  buildAttunedBannerPool,
  getBannerSpec,
} from "../src/gacha/bannerCatalog.ts";
import { createDefaultBannerPoolFactory } from "../src/gacha/factories/bannerPoolFactory.ts";
import {
  createDefaultGachaTierFactory,
  isIceBurnerProduct,
} from "../src/gacha/factories/tierClassifierFactory.ts";
import {
  DAILY_ALL_CLEAR_BONUS_ASTRALS,
  EconomyLedger,
  REALM_DISCOVERY_REWARD_ASTRALS,
  STARLIGHT_DIARY_REWARDS,
} from "../src/gacha/economyLedger.ts";
import {
  ABUNDANCE_MILESTONES,
  CRYSTAL_GRADE_YIELDS,
  FIRST_FIVE_STAR_ASTRAL_REBATE,
  GachaEngine,
  SHARDS_DUPE_2,
  SHARDS_DUPE_3,
  SHARDS_NEW_2,
  SHARDS_NEW_3,
  SHATTER_PITY_THRESHOLD,
  STANDARD_SELECTOR_THRESHOLD,
  STARDUST_DUPE_4,
  STARDUST_DUPE_5,
  STARDUST_NEW_4,
  STARDUST_NEW_5,
  TEN_PULL_ABUNDANCE_SHARDS,
} from "../src/gacha/gachaEngine.ts";
import {
  LANE_PITY_RULES,
  SeededTestRollProvider,
  analyzeBannerMarkovRates,
  computeFiveStarProbability,
  evaluateSingleRoll,
} from "../src/gacha/gachaMath.ts";
import { WishAudioSynth } from "../src/audio/wishAudioSynth.ts";
import {
  WISH_DIARY_TABS,
  WISH_EXCHANGE_TABS,
  resolveSmartDiaryTab,
  resolveSmartExchangeTab,
} from "../src/gacha/wishRenderer.ts";
import { InventoryState } from "../src/inventory/inventoryState.ts";
import { buildGearEntriesFromDungeonManifest } from "../src/scene/equipmentVisuals.ts";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const WEB_ROOT = path.resolve(__dirname, "..");
const PUBLIC_DIR = path.join(WEB_ROOT, "public");
const ASSETS_DIR = path.resolve(__dirname, "../../staging/assets");

function loadLiveCatalogSources() {
  return {
    cashShop: JSON.parse(fs.readFileSync(path.join(ASSETS_DIR, "cashshop_manifest.json"), "utf8")),
    remaster: JSON.parse(fs.readFileSync(path.join(ASSETS_DIR, "cashshop_remaster_manifest.json"), "utf8")),
    gear: JSON.parse(fs.readFileSync(path.join(ASSETS_DIR, "gear_manifest.json"), "utf8")),
    companions: JSON.parse(fs.readFileSync(path.join(ASSETS_DIR, "companions_manifest.json"), "utf8")),
    dungeonEquip: JSON.parse(fs.readFileSync(path.join(ASSETS_DIR, "dungeon_equip_manifest.json"), "utf8")),
    crystalFillers: JSON.parse(fs.readFileSync(path.join(ASSETS_DIR, "crystal_fillers_manifest.json"), "utf8")),
    baseUrl: "/staging/assets",
  };
}

test("Exact 5-tier scarce Markov soft-pity math & 100,000-pull Monte Carlo statistical convergence proof", () => {
  const ibStats = analyzeBannerMarkovRates(LANE_PITY_RULES.ice_burner);
  const petsStats = analyzeBannerMarkovRates(LANE_PITY_RULES.companion_pets);
  const mountsStats = analyzeBannerMarkovRates(LANE_PITY_RULES.companion_mounts);

  assert.equal(ibStats.baseFiveStarPct, 0.5);
  assert.equal(ibStats.consolidatedFiveStarPct, 1.549);
  assert.equal(petsStats.consolidatedFiveStarPct, 1.786);
  assert.equal(mountsStats.consolidatedFiveStarPct, 1.677);
  assert.equal(ibStats.consolidatedFourStarPct, 12.192);
  assert.equal(ibStats.baseThreeStarPct, 5);
  assert.equal(ibStats.baseCommonPct, 14);
  assert.equal(ibStats.baseCrystalFillerPct, 77);
  assert.ok(ibStats.baseCrystalFillerPct >= 75, "Crystal/Star/Stone filler relics must form >=75% base so equipment & costumes stay genuinely scarce");
  assert.ok(ibStats.baseCommonPct <= 15, "Dungeon equipment (2★) must be scarce (<= 15% base)");
  assert.ok(ibStats.baseThreeStarPct <= 6, "Rare (3★) costumes must be scarce (<= 6% base)");
  assert.ok(ibStats.baseFiveStarPct <= 0.6, "Super Rare (5★) must carry true flagship scarcity (<= 0.6% base)");
  assert.equal(computeFiveStarProbability(90, LANE_PITY_RULES.ice_burner), 1.0);
  assert.equal(computeFiveStarProbability(80, LANE_PITY_RULES.companion_pets), 1.0);
  assert.equal(computeFiveStarProbability(85, LANE_PITY_RULES.companion_mounts), 1.0);

  const rng = new SeededTestRollProvider(0x13579bdf);
  const rules = LANE_PITY_RULES.ice_burner;
  let pity = {
    fiveStarPity: 0,
    fourStarPity: 0,
    guaranteedFeaturedFiveStar: false,
    guaranteedFeaturedFourStar: false,
    totalPulls: 0,
  };
  let c5 = 0;
  let c4 = 0;
  let c3 = 0;
  let c2 = 0;
  let c1 = 0;
  let featuredFives = 0;
  let consecutiveOffBannerFives = 0;
  let maxObservedPity = 0;
  const N = 100_000;

  for (let i = 0; i < N; i++) {
    const step = evaluateSingleRoll(pity, rules, rng.nextUniform(), rng.nextUniform());
    if (step.pityAtPull > maxObservedPity) maxObservedPity = step.pityAtPull;
    assert.ok(step.pityAtPull <= rules.hardPity, `Hard pity breach at pull ${step.pityAtPull}`);
    if (step.rarity === 5) {
      c5 += 1;
      if (step.isFeatured) {
        featuredFives += 1;
        consecutiveOffBannerFives = 0;
      } else {
        consecutiveOffBannerFives += 1;
        assert.ok(consecutiveOffBannerFives <= 1, "50/50 carry-over guarantee violated!");
      }
    } else if (step.rarity === 4) {
      c4 += 1;
    } else if (step.rarity === 3) {
      c3 += 1;
    } else if (step.rarity === 2) {
      c2 += 1;
    } else {
      c1 += 1;
    }
    pity = step.nextPity;
  }

  const emp5 = (c5 / N) * 100;
  assert.ok(
    Math.abs(emp5 - ibStats.consolidatedFiveStarPct) < 0.15,
    `Empirical 5★ rate ${emp5.toFixed(3)}% drifted from analytical ${ibStats.consolidatedFiveStarPct}%`
  );
  assert.ok(c4 > 10_000 && c3 > 3_500 && c3 < 6_000 && c2 > 10_000 && c2 < 16_000 && c1 > 65_000, "All 5 scarce rarity tiers must populate cleanly with Crystal Fillers > 65%, Equipment < 16%, and Rares < 6%");
  const featuredRatio = featuredFives / c5;
  assert.ok(Math.abs(featuredRatio - 2 / 3) < 0.04);
  assert.ok(maxObservedPity <= 90);
});

test("STRICT FACTORY TIER & SEPARATE BANNER PROOF: Crystal Relics (1★), Dungeon/NPC Equip (2★), Non-IB Costumes (3★), IB Body (4★), Super Rare IB Weapons+Accessories/Hair (5★) | Separate Pets & Mounts Banners", () => {
  // 1. Verify Open/Closed Factory registers all 8 canonical tier handlers
  const tierFactory = createDefaultGachaTierFactory();
  assert.deepEqual(
    tierFactory.getHandlers().map((h) => h.id),
    [
      "mount_super_rare",
      "pet_super_rare",
      "ib_weapon_super_rare",
      "ib_accessory_super_rare",
      "ib_body_rare",
      "regular_costume_rare",
      "dungeon_equipment_common",
      "crystal_filler_relic",
    ]
  );

  // 2. Verify all 5 Google Flow Veo MP4s & WebP posters exist on disk
  for (const b of GACHA_BANNERS) {
    const artAbs = path.join(PUBLIC_DIR, b.bannerArtUrl.replace(/^\/+/, ""));
    const vidAbs = path.join(PUBLIC_DIR, b.bannerVideoUrl.replace(/^\/+/, ""));
    assert.equal(fs.existsSync(artAbs), true, `Missing banner poster WebP: ${artAbs}`);
    assert.equal(fs.existsSync(vidAbs), true, `Missing Google Flow banner MP4 loop: ${vidAbs}`);
    assert.equal(fs.readFileSync(vidAbs).subarray(4, 8).toString("ascii"), "ftyp");
  }
  const ritualMp4 = path.join(PUBLIC_DIR, "gacha/wish_starfall_ritual.mp4");
  const ritualWebp = path.join(PUBLIC_DIR, "gacha/wish_starfall_ritual.webp");
  assert.equal(fs.existsSync(ritualMp4), true);
  assert.equal(fs.existsSync(ritualWebp), true);
  assert.equal(fs.readFileSync(ritualMp4).subarray(4, 8).toString("ascii"), "ftyp");

  // 3. Verify 100% 3D GLB custody on extracted JoySwordCloud Dungeon/NPC Equipment (ZERO meshless items!)
  const sources = loadLiveCatalogSources();
  assert.ok(sources.dungeonEquip.item_count >= 240, "Must have >= 240 extracted JoySwordCloud dungeon/NPC items");
  assert.equal(
    sources.dungeonEquip.with_3d_glb_count,
    sources.dungeonEquip.item_count,
    "100% of dungeon/NPC equipment MUST have real 3D GLBs (ZERO glbPath: null items!)"
  );
  const allEightHeroes = ["elsword", "aisha", "rena", "raven", "eve", "chung", "ara", "elesis"];
  let dualWeaponCount = 0;
  let universal8HeroCount = 0;
  for (const eq of sources.dungeonEquip.items) {
    assert.equal(fs.existsSync(path.join(ASSETS_DIR, eq.icon)), true, `Missing dungeon equip icon ${eq.icon}`);
    assert.ok(eq.glbPath && eq.mode, `Dungeon equip ${eq.itemId} (${eq.name}) missing 3D GLB or mode!`);
    const glbAbs = path.join(ASSETS_DIR, eq.glbPath);
    assert.equal(fs.existsSync(glbAbs), true, `Missing dungeon equip GLB ${eq.glbPath}`);
    assert.equal(fs.readFileSync(glbAbs).subarray(0, 4).toString("ascii"), "glTF", `Invalid GLB magic: ${eq.glbPath}`);
    if (eq.heroId === "all") {
      universal8HeroCount += 1;
      assert.ok(eq.heroPaths, `Universal dungeon armor ${eq.itemId} MUST provide per-hero heroPaths`);
      for (const hid of allEightHeroes) {
        const hp = eq.heroPaths[hid];
        assert.ok(hp, `Universal armor ${eq.itemId} missing heroPath for ${hid}`);
        const hpAbs = path.join(ASSETS_DIR, hp);
        assert.equal(fs.existsSync(hpAbs), true, `Missing tailored hero GLB ${hp}`);
        assert.equal(fs.readFileSync(hpAbs).subarray(0, 4).toString("ascii"), "glTF");
      }
    }
    if (eq.secondaryPath) {
      dualWeaponCount += 1;
      const secAbs = path.join(ASSETS_DIR, eq.secondaryPath);
      assert.equal(fs.existsSync(secAbs), true, `Missing dual weapon secondary GLB ${eq.secondaryPath}`);
      assert.equal(fs.readFileSync(secAbs).subarray(0, 4).toString("ascii"), "glTF");
      assert.ok(eq.secondaryAttachBone, `Dual weapon ${eq.itemId} missing secondaryAttachBone`);
    }
  }
  assert.ok(universal8HeroCount >= 24, `Expected >= 24 universal 8-hero 3D armor sets, got ${universal8HeroCount}`);
  assert.ok(dualWeaponCount >= 6, `Expected >= 6 dual-weapon GLBs (Eve twin drones), got ${dualWeaponCount}`);

  // Verify buildGearEntriesFromDungeonManifest preserves heroPaths & secondaryPath for live EquipmentVisualManager
  const mergedMap = buildGearEntriesFromDungeonManifest(sources.dungeonEquip);
  assert.equal(Object.keys(mergedMap).length, sources.dungeonEquip.item_count);
  const sampleUniversal = sources.dungeonEquip.items.find((i) => i.heroId === "all");
  assert.ok(sampleUniversal && mergedMap[String(sampleUniversal.itemId)].heroPaths?.elesis);
  const sampleDual = sources.dungeonEquip.items.find((i) => Boolean(i.secondaryPath));
  assert.ok(sampleDual && mergedMap[String(sampleDual.itemId)].secondaryPath === sampleDual.secondaryPath);

  // Verify equipping dungeon armor with uncoverObscuringCostume=true visibly moves the Winter Atelier starter costume_top back to Bag
  const invTest = new InventoryState();
  invTest.setActiveHero("elesis");
  assert.equal(invTest.getEquipped("costume_top")?.productId, 990111, "Elesis starts wearing Winter Atelier costume_top");
  const universalTop = sources.dungeonEquip.items.find((i) => i.heroId === "all" && i.equipSlot === "top");
  assert.ok(universalTop);
  const delivered = invTest.addDeliveredItems([
    {
      id: `wish_deq_${universalTop.itemId}`,
      productId: universalTop.itemId,
      tab: "equip",
      name: universalTop.name,
      icon: `/staging/assets/${universalTop.icon}`,
      qty: 1,
      desc: universalTop.description,
      equipSlot: "top",
      isCashAvatar: false,
      heroId: universalTop.heroId,
    },
  ]);
  const eqRes = invTest.equipItem(delivered[0].id, { uncoverObscuringCostume: true });
  assert.equal(eqRes.ok, true);
  assert.equal(invTest.getEquipped("top")?.productId, universalTop.itemId);
  assert.equal(invTest.getEquipped("costume_top"), null, "Obscuring costume_top must be uncovered back to Bag!");
  assert.ok(eqRes.uncoveredCostumeNames && eqRes.uncoveredCostumeNames.length === 1);

  // 4. Strictly assert 4-tier purity & separate Pets vs Mounts banners across ALL 8 HEROES x ALL 5 BANNERS
  const poolFactory = createDefaultBannerPoolFactory();
  const allHeroes = ["elsword", "aisha", "rena", "raven", "eve", "chung", "ara", "elesis"];
  const commonEquipSlots = new Set(["weapon", "top", "bottom", "gloves", "shoes"]);
  const ibBodySlots = new Set(["costume_top", "costume_bottom", "costume_gloves", "costume_shoes"]);

  for (const heroId of allHeroes) {
    for (const banner of GACHA_BANNERS) {
      const pool = poolFactory.buildPool(banner.id, heroId, sources);

      assert.ok(pool.featuredSuperRare.length >= 2, `${heroId}/${banner.id}: featuredSuperRare < 2`);
      assert.ok(pool.standardSuperRare.length >= 4, `${heroId}/${banner.id}: standardSuperRare < 4`);
      assert.ok(pool.featuredIbRare.length >= 3, `${heroId}/${banner.id}: featuredIbRare < 3`);
      assert.ok(pool.standardIbRare.length >= 8, `${heroId}/${banner.id}: standardIbRare < 8`);
      assert.ok(pool.rareCostumes.length >= 15, `${heroId}/${banner.id}: rareCostumes < 15`);
      assert.ok(pool.commonEquipment.length >= 25, `${heroId}/${banner.id}: commonEquipment < 25`);
      assert.ok(pool.crystalFillers.length >= 60, `${heroId}/${banner.id}: crystalFillers < 60`);

      // STRICT CRYSTAL FILLER TIER RULE: Authentic JoySwordCloud Stars, Crystals, Stones & Shards (Break for Rolls!)
      for (const cf of pool.crystalFillers) {
        assert.equal(cf.tierId, "crystal_filler");
        assert.equal(cf.rarity, 1);
        assert.equal(cf.kind, "crystal_filler");
        assert.ok((cf.shatterAstrals ?? 0) >= 4 && (cf.shatterShards ?? 0) >= 4);
        assert.equal(
          /summon\s*stone|photo|fury|\(\d+\)|\bEl\b|Nasod|Elrios|Phoru|Ponggo/i.test(cf.name),
          false,
          `Impure/confusing crystal filler name leaked: ${cf.name}`
        );
      }

      // STRICT COMMON TIER RULE: ONLY JoySwordCloud Dungeon & NPC Equipment (weapon, top, bottom, gloves, shoes)
      for (const item of pool.commonEquipment) {
        assert.equal(item.tierId, "common");
        assert.equal(item.rarity, 2);
        assert.equal(item.kind, "dungeon_equipment");
        assert.ok(commonEquipSlots.has(item.equipSlot), `Common item must be weapon/top/bottom/gloves/shoes: ${item.name}`);
      }
      // Every hero must have ALL 5 equipment slots represented in Common!
      const heroCommonSlots = new Set(pool.commonEquipment.map((c) => c.equipSlot));
      for (const s of commonEquipSlots) {
        assert.ok(heroCommonSlots.has(s), `${heroId} Common pool missing dungeon equipment slot '${s}'`);
      }

      // STRICT RARE TIER RULE: ONLY Non-Ice-Burner Costumes
      for (const item of pool.rareCostumes) {
        assert.equal(item.tierId, "rare");
        assert.equal(item.rarity, 3);
        assert.equal(item.kind, "regular_costume");
        assert.equal(isIceBurnerProduct({ name: item.name }), false, `IB item leaked into Rare non-IB pool: ${item.name}`);
      }

      // STRICT IB RARE TIER RULE: ONLY Body Pieces (top, bottom, gloves, shoes)
      for (const item of [...pool.featuredIbRare, ...pool.standardIbRare]) {
        assert.equal(item.tierId, "ib_rare");
        assert.equal(item.rarity, 4);
        assert.ok(ibBodySlots.has(item.equipSlot), `IB Rare must be top/bottom/gloves/shoes: ${item.name} (${item.equipSlot})`);
      }

      // STRICT SUPER RARE SEPARATION PER BANNER!
      const allSr = [...pool.featuredSuperRare, ...pool.standardSuperRare];
      if (banner.id === "companion_pets") {
        // Dedicated Pets Banner -> STRICTLY PETS ONLY (zero mounts, zero IB!)
        for (const sr of allSr) {
          assert.equal(sr.kind, "spirit_pet", `Pets Banner Super Rare leaked non-pet: ${sr.name}`);
          assert.equal(sr.companionKind, "pet");
          assert.equal(sr.rarity, 5);
        }
      } else if (banner.id === "companion_mounts") {
        // Dedicated Mounts Banner -> STRICTLY MOUNTS ONLY (zero pets, zero IB!)
        for (const sr of allSr) {
          assert.equal(sr.kind, "riding_mount", `Mounts Banner Super Rare leaked non-mount: ${sr.name}`);
          assert.equal(sr.companionKind, "mount");
          assert.equal(sr.rarity, 5);
        }
      } else {
        // Ice Burner / Departure / Standard -> STRICTLY IB Weapons + IB Accessories/Hair (zero pets, zero mounts, zero body pieces!)
        for (const sr of allSr) {
          assert.ok(
            sr.kind === "ib_weapon" || sr.kind === "ib_accessory_hair",
            `IB Super Rare leaked wrong kind: ${sr.name} (${sr.kind})`
          );
          assert.equal(sr.rarity, 5);
        }
        // Every hero MUST have BOTH Super Rare IB Weapons AND Super Rare IB Accessories represented!
        assert.ok(
          pool.featuredSuperRare.some((sr) => sr.kind === "ib_weapon"),
          `${heroId}/${banner.id}: featuredSuperRare must showcase an IB Weapon`
        );
        assert.ok(
          pool.featuredSuperRare.some((sr) => sr.kind === "ib_accessory_hair"),
          `${heroId}/${banner.id}: featuredSuperRare must showcase an IB Accessory/Hair`
        );
        assert.ok(
          allSr.some((sr) => sr.kind === "ib_weapon"),
          `${heroId}/${banner.id}: Super Rare pool missing IB Weapons`
        );
        assert.ok(
          allSr.some((sr) => sr.kind === "ib_accessory_hair"),
          `${heroId}/${banner.id}: Super Rare pool missing IB Accessories`
        );
      }

      // Zero off-hero drops & zero missing icons on disk across ALL tiers
      const allItems = [
        ...allSr,
        ...pool.featuredIbRare,
        ...pool.standardIbRare,
        ...pool.rareCostumes,
        ...pool.commonEquipment,
        ...pool.crystalFillers,
      ];
      for (const prize of allItems) {
        assert.ok(
          prize.heroId === heroId || prize.heroId === "all",
          `Off-hero drop leaked into ${heroId}/${banner.id}: ${prize.name} (${prize.heroId})`
        );
        const iconAbs = prize.icon.startsWith("/staging/assets/")
          ? path.join(ASSETS_DIR, prize.icon.replace(/^\/staging\/assets\//, ""))
          : path.join(PUBLIC_DIR, prize.icon.replace(/^\/+/, ""));
        assert.equal(fs.existsSync(iconAbs), true, `Missing icon on disk: ${iconAbs} (${prize.name})`);
      }
    }
  }
});

test("GachaEngine atomic commit, Spark (pity preserved), Separate Pets & Mounts lanes, Departure 50-pull cap & 300-Pull Selector", () => {
  const sources = loadLiveCatalogSources();
  const eco = new EconomyLedger(false);
  const engine = new GachaEngine(eco, {
    provider: new SeededTestRollProvider(424242),
    persist: false,
  });

  // 1. Ice Burner Banner 10-pull uses tickets first, then Astrals
  const ibPool = buildAttunedBannerPool("ib_starlight_choir", "elesis", sources);
  const r10 = engine.executeWish("ib_starlight_choir", 10, "elesis", ibPool);
  assert.equal(r10.ok, true);
  assert.equal(r10.results.length, 10);
  assert.equal(r10.ticketsSpent, 5);
  assert.equal(r10.astralsSpent, 800);
  assert.equal(engine.getBannerCrests("ib_starlight_choir"), 10);
  assert.ok(r10.results.some((x) => x.rarity >= 4), "10-pull must guarantee at least one 4★+ IB Rare or Super Rare");
  // Hardened Relic Shatter-for-Rolls Pity Forge: locks, adversarial inputs, grade batch, 50-relic pity voucher & save sanitization
  const pouchBefore = engine.getCrystalPouchSummary();
  assert.ok(pouchBefore.totalCount >= 3, `Expected >=3 collected crystal filler drops in 10-pull, got ${pouchBefore.totalCount}`);
  const firstCrystal = pouchBefore.items[0];
  // Adversarial qty inputs MUST fail cleanly with zero wallet mutation
  assert.equal(engine.shatterCrystal(firstCrystal.itemId, Number.NaN).ok, false);
  assert.equal(engine.shatterCrystal(firstCrystal.itemId, 0).ok, false);
  assert.equal(engine.shatterCrystal(firstCrystal.itemId, -3).ok, false);
  assert.equal(engine.shatterCrystal(firstCrystal.itemId, Number.POSITIVE_INFINITY).ok, false);
  assert.equal(engine.shatterCrystal(99999999, 1).ok, false);
  // Collector Lock protection: locked relics are 100% immune to single & Break-All shattering
  assert.equal(engine.toggleCrystalLock(firstCrystal.itemId), true);
  assert.equal(engine.shatterCrystal(firstCrystal.itemId, 1).ok, false);
  const astralsPreShatter = eco.getWallet().astrals;
  const shardsPreShatter = eco.getWallet().lumenShards;
  const shUnlocked = engine.shatterAllCrystals();
  assert.equal(shUnlocked.ok, true);
  assert.equal(engine.getCrystalPouchSummary().lockedCount, firstCrystal.count);
  assert.equal(engine.getCrystalPouchSummary().unlockedCount, 0);
  // Unlock and shatter the protected crystal cleanly
  assert.equal(engine.toggleCrystalLock(firstCrystal.itemId), false);
  const shOne = engine.shatterCrystal(firstCrystal.itemId, firstCrystal.count);
  assert.equal(shOne.ok, true);
  assert.equal(engine.getCrystalPouchSummary().totalCount, 0);
  assert.equal(engine.shatterAllCrystals().ok, false);
  assert.equal(eco.getWallet().astrals, astralsPreShatter + shUnlocked.astralsGained + shOne.astralsGained);
  assert.equal(eco.getWallet().lumenShards, shardsPreShatter + shUnlocked.shardsGained + shOne.shardsGained);
  // Restore pre-shatter Astrals/Shards so downstream ticket/voucher math remains deterministic
  eco.applyDelta({
    astrals: -(shUnlocked.astralsGained + shOne.astralsGained),
    lumenShards: -(shUnlocked.shardsGained + shOne.shardsGained),
  });
  // Rule of Abundance: zero dead pulls (every 10-pull yields Cascade Shards + unlocks 10-wish Abundance Milestone!)
  assert.ok(r10.totalLumenShardsAwarded >= TEN_PULL_ABUNDANCE_SHARDS, "10-pull must grant Abundance Cascade shards");
  assert.equal(ABUNDANCE_MILESTONES.length, 8);
  const abState = engine.getAbundanceMilestoneState();
  assert.equal(abState.claimableCount, 1);
  assert.equal(abState.firstClaimable?.threshold, 10);
  const vouchersBefore = eco.getWallet().limitedVouchers;
  const claimAb = engine.claimAbundanceMilestone(10);
  assert.equal(claimAb.ok, true);
  assert.equal(eco.getWallet().limitedVouchers, vouchersBefore + 2, "10-wish Abundance Milestone must grant +2 Starlight Vouchers");
  assert.equal(engine.claimAbundanceMilestone(10).ok, false, "Abundance Milestone must not double-claim");
  // Consume the 2 bonus vouchers so subsequent test assertions match exact voucher math
  eco.applyDelta({ limitedVouchers: -2 });

  // 2. Dedicated Pets Banner & Dedicated Mounts Banner track independent pity lanes!
  eco.applyDelta({ limitedVouchers: 20 });
  const petsPool = buildAttunedBannerPool("companion_pets", "ara", sources);
  const mountsPool = buildAttunedBannerPool("companion_mounts", "ara", sources);
  assert.equal(engine.executeWish("companion_pets", 10, "ara", petsPool).ok, true);
  assert.equal(engine.executeWish("companion_mounts", 10, "ara", mountsPool).ok, true);
  assert.equal(engine.getLanePity("companion_pets").totalPulls, 10);
  assert.equal(engine.getLanePity("companion_mounts").totalPulls, 10);

  // 3. Starlight Crest Spark (160 Crests) claims Featured Super Rare WITHOUT resetting pity
  eco.applyDelta({ limitedVouchers: 150 });
  for (let i = 0; i < 15; i++) {
    assert.equal(engine.executeWish("ib_starlight_choir", 10, "elesis", ibPool).ok, true);
  }
  assert.equal(engine.getBannerCrests("ib_starlight_choir"), 160);
  const pityBeforeSpark = engine.getLanePity("ice_burner").fiveStarPity;
  const sparkRes = engine.redeemSpark("ib_starlight_choir", ibPool.featuredSuperRare[0]);
  assert.equal(sparkRes.ok, true);
  assert.equal(engine.getLanePity("ice_burner").fiveStarPity, pityBeforeSpark);

  // 4. Departure 50-pull cap (8 tickets / 10-pull) & Standard 300-Pull Selector
  const depPool = buildAttunedBannerPool("departure_skies", "ara", sources);
  eco.applyDelta({ standardTickets: 40 });
  for (let i = 0; i < 5; i++) {
    const dep = engine.executeWish("departure_skies", 10, "ara", depPool);
    assert.equal(dep.ok, true);
    assert.equal(dep.ticketsSpent, 8);
  }
  assert.equal(engine.isDepartureCompleted(), true);
  assert.equal(engine.executeWish("departure_skies", 1, "ara", depPool).ok, false);

  const stdPool = buildAttunedBannerPool("wanderers_atelier", "elsword", sources);
  eco.applyDelta({ standardTickets: STANDARD_SELECTOR_THRESHOLD });
  for (let i = 0; i < 30; i++) {
    assert.equal(engine.executeWish("wanderers_atelier", 10, "elsword", stdPool).ok, true);
  }
  assert.equal(engine.getStandardSelectorState().canClaim, true);
  assert.equal(engine.redeemStandardSelector(stdPool.standardSuperRare[0]).ok, true);

  // Verify 50-Relic Shatter Pity Rollover + Grade Batch Shatter + Save-Tampering Sanitization + Unlimited Shard Exchange
  const pouchAfterHeavyPulls = engine.getCrystalPouchSummary();
  assert.ok(
    pouchAfterHeavyPulls.totalCount >= SHATTER_PITY_THRESHOLD,
    `Expected >=${SHATTER_PITY_THRESHOLD} relics accumulated after heavy wishing, got ${pouchAfterHeavyPulls.totalCount}`
  );
  const vouchersBeforePityShatter = eco.getWallet().limitedVouchers;
  const fragOnly = engine.shatterByGrade("fragment");
  assert.equal(fragOnly.ok, true, "shatterByGrade('fragment') must shatter only Relic Stones");
  assert.equal(engine.getCrystalPouchSummary().byGrade.fragment.unlockedCount, 0);
  assert.ok(engine.getCrystalPouchSummary().byGrade.crystal.count > 0, "Crystals must remain untouched by fragment-only shatter");
  const restShatter = engine.shatterAllCrystals();
  assert.equal(restShatter.ok, true);
  const totalForgedVouchers = fragOnly.vouchersForged + restShatter.vouchersForged;
  assert.ok(totalForgedVouchers >= 1, "Breaking >=50 relics MUST forge at least 1 Bonus Starlight Voucher");
  assert.equal(eco.getWallet().limitedVouchers, vouchersBeforePityShatter + totalForgedVouchers);
  assert.equal(
    engine.getCrystalPouchSummary().shatterPityProgress,
    engine.getCrystalPouchSummary().totalCrystalsShattered % SHATTER_PITY_THRESHOLD,
    "Shatter pity modulo rollover must preserve exact overflow with zero lost relics"
  );

  // Verify unlimited scarce Shard-to-Roll forging (150 ✧ -> 1 🎫 & 120 ✧ -> 1 🎟️) never hits a monthly dead end
  eco.applyDelta({ lumenShards: 400 });
  assert.equal(eco.redeemExchangeOffer("shards_unlimited_limited", 1).ok, true);
  assert.equal(eco.redeemExchangeOffer("shards_unlimited_standard", 1).ok, true);

  // Adversarial save-tampering test: corrupt localStorage yields/Infinity/invalid grades must be neutralized on restore()
  const store = new Map();
  const prevLS = globalThis.localStorage;
  globalThis.localStorage = {
    getItem: (k) => store.get(k) ?? null,
    setItem: (k, v) => { store.set(k, String(v)); },
    removeItem: (k) => { store.delete(k); },
  };
  try {
    store.set(
      "heav3ns_gacha_engine_v2",
      JSON.stringify({
        crystalPouch: {
          "92317": {
            itemId: 92317,
            name: "Moonstone",
            icon: "/staging/assets/crystal_fillers/cf_92317.webp",
            grade: "star_core",
            shatterAstrals: 999999,
            shatterShards: 999999,
            count: 3.9,
          },
          "999": { itemId: 999, name: "BadInf", icon: "x", grade: "hacked", count: null },
        },
        lockedCrystalIds: [92317, -5, "bad"],
        shatterPityProgress: 127,
      })
    );
    const restoredEngine = new GachaEngine(new EconomyLedger(false), { persist: true });
    const rs = restoredEngine.getCrystalPouchSummary();
    assert.equal(rs.totalCount, 3, "Fractional count must floor cleanly and corrupt Infinity/null entries dropped");
    assert.equal(rs.items[0].shatterAstrals, CRYSTAL_GRADE_YIELDS.star_core.astrals, "Tampered shatterAstrals must clamp to canonical table");
    assert.equal(rs.items[0].shatterShards, CRYSTAL_GRADE_YIELDS.star_core.shards, "Tampered shatterShards must clamp to canonical table");
    assert.equal(rs.items[0].locked, true, "Valid locked IDs restored cleanly");
    assert.equal(rs.shatterPityProgress, 127 % SHATTER_PITY_THRESHOLD, "Out-of-range shatterPityProgress wrapped safely");
  } finally {
    if (prevLS === undefined) delete globalThis.localStorage;
    else globalThis.localStorage = prevLS;
  }

  assert.equal(STARDUST_DUPE_5, 25);
  assert.equal(STARDUST_NEW_5, 10);
  assert.equal(STARDUST_DUPE_4, 5);
  assert.equal(STARDUST_NEW_4, 2);
  assert.equal(SHARDS_DUPE_3, 15);
  assert.equal(SHARDS_NEW_3, 10);
  assert.equal(SHARDS_DUPE_2, 10);
  assert.equal(SHARDS_NEW_2, 5);
  assert.equal(TEN_PULL_ABUNDANCE_SHARDS, 15);
  assert.equal(FIRST_FIVE_STAR_ASTRAL_REBATE, 160);
  assert.equal(engine.getLaneHistory("standard_atelier").length, 200);
});

test("Pure Narrative RP EconomyLedger, AudioSynth & Client Wiring Contracts", () => {
  const eco = new EconomyLedger(false);
  const d1 = new Date("2026-12-22T12:00:00Z");

  assert.equal(STARLIGHT_DIARY_REWARDS.length, 7);
  assert.equal(eco.canClaimDailyFreeVoucher(d1), true);
  assert.equal(eco.claimDailyFreeVoucher(d1).ok, true);
  assert.equal(eco.claimDailyFreeVoucher(d1).ok, false);
  assert.equal(eco.claimDailyDiary(d1).ok, true);
  assert.equal(eco.claimDailyDiary(d1).ok, false);
  assert.equal(eco.recordCommissionActivity("visit_realm", d1), true);
  assert.equal(eco.recordCommissionActivity("pose_or_photo", d1), true);
  assert.equal(eco.recordCommissionActivity("companion_or_story", d1), true);
  assert.equal(eco.claimDailyAllClearBonus(d1).astrals, DAILY_ALL_CLEAR_BONUS_ASTRALS);
  assert.equal(eco.recordRealmDiscovery("ruben_village").astralsAwarded, REALM_DISCOVERY_REWARD_ASTRALS);

  const synth = new WishAudioSynth();
  assert.doesNotThrow(() => {
    synth.playBannerSwitch();
    synth.playDrawerToggle(true);
    synth.playDrawerToggle(false);
    synth.playStarfallMystery();
    synth.playStarfall(2);
    synth.playStarfall(5);
    synth.playSignStroke(0.5);
    synth.playSuspenseRiser(5);
    synth.playWaxBreak(3);
    synth.playWaxBreak(5);
    synth.playTierIgnition(3);
    synth.playTierIgnition(4);
    synth.playTierIgnition(5);
    synth.playMiracleUpgrade();
    synth.playStarStamp(0, 5);
    synth.playStarStamp(4, 5);
    synth.playReveal(2);
    synth.playCardFlip(3);
    synth.dispose();
  });

  // Verify all 5 alpha-extracted bespoke painted Celestial Invitation Envelope layers exist on disk
  for (const rel of [
    "gacha/envelope/env_body.webp",
    "gacha/envelope/env_flap.webp",
    "gacha/envelope/env_wax_seal.webp",
    "gacha/envelope/env_ornament_ring.webp",
    "gacha/envelope/env_letter_card.webp",
  ]) {
    const abs = path.join(PUBLIC_DIR, rel);
    assert.equal(fs.existsSync(abs), true, `Missing painted alpha envelope layer: ${abs}`);
    assert.equal(fs.readFileSync(abs).subarray(0, 4).toString("ascii"), "RIFF", `Invalid WebP header: ${rel}`);
  }

  // Verify full-bleed mobile-first Open-Cosmos Reveal Stage, Wish x10 gravity dock, zero green hue-rotate, and zero "blind box" UI leaks
  const hudCss = fs.readFileSync(path.join(WEB_ROOT, "src/ui/elswordHud.css"), "utf8");
  assert.ok(hudCss.includes(".h3-ritual-video.tier-mystery"), "Act I & II MUST start in neutral mystery palette with zero early rarity spoiler");
  assert.ok(hudCss.includes(".h3-ritual-grade"), "Missing studio cosmic radial color-grading overlay");
  assert.equal(hudCss.includes("hue-rotate(155deg)"), false, "Must NOT apply green-shifting hue-rotate(155deg) to golden ritual video");
  assert.equal(hudCss.includes("hue-rotate(175deg)"), false, "Must NOT apply green-shifting hue-rotate(175deg) to golden ritual video");
  assert.ok(hudCss.includes(".h3-open-reveal"), "Missing full-bleed open-cosmos reveal stage CSS");
  assert.ok(hudCss.includes(".h3-reveal-dock"), "Missing mobile-first bottom thumb-zone gravity dock CSS");
  assert.ok(hudCss.includes(".h3-gravity-strip"), "Missing pity/spark/abundance/teaser proximity gravity strip CSS");
  assert.ok(hudCss.includes(".h3-card-flipper"), "Missing persistent 3D double-sided card flipper CSS (zero-flicker flip)");
  assert.ok(hudCss.includes(".h3-card-slot.is-flipped .h3-card-flipper"), "Missing GPU rotateY(180deg) in-place flip transition");
  assert.ok(hudCss.includes(".h3-spotlight-overlay"), "Missing non-destructive 5★ Debut overlay layer CSS");
  assert.ok(hudCss.includes(".h3-shatter-panel"), "Missing Relic Shatter Forge UI panel CSS");
  assert.ok(hudCss.includes("align-items: flex-start;"), ".h3-rev-stage MUST use align-items: flex-start + margin: auto 0 to prevent top-row clipping");
  assert.ok(hudCss.includes(".h3-sealed-card"), "Missing identical face-down Sealed Celestial card CSS");
  assert.ok(hudCss.includes(".h3-spread-card.is-single"), "Missing giant collector x1 showcase pedestal CSS");
  assert.ok(hudCss.includes(".h3-cf-banner"), "Missing full-bleed color-coded SSR/SR/R/N rarity header ribbon CSS");
  assert.ok(hudCss.includes(".h3-cf-halo"), "Missing tier-keyed radial spotlight backplate inside Pull Center Frame");
  assert.ok(hudCss.includes(".h3-cf-stars"), "Missing high-contrast floating bottom-edge star plate CSS");
  assert.ok(hudCss.includes(".h3-cf-corner"), "Missing sculpted metallic corner brackets inside Pull Center Frame");
  assert.ok(hudCss.includes(".h3-single-aura.tier-5"), "Missing open-cosmos tiered spotlight aura for x1 pulls");
  assert.ok(hudCss.includes(".h3-wal-free-gift"), "Missing Daily Free Starlight Voucher Abundance CTA CSS");

  const ritualTs = fs.readFileSync(path.join(WEB_ROOT, "src/gacha/wishRitualCanvas.ts"), "utf8");
  const wishRendererTs = fs.readFileSync(path.join(WEB_ROOT, "src/gacha/wishRenderer.ts"), "utf8");
  const wishUiTs = fs.readFileSync(path.join(WEB_ROOT, "src/ui/wishUi.ts"), "utf8");
  assert.equal(
    ritualTs.includes(`<footer class="h3-reveal-dock" data-rev-dock="1"></footer>\n        <div class="h3-spotlight-overlay"`),
    false,
    ".h3-spotlight-overlay MUST be mounted outside .h3-open-reveal flex column so it never stacks under Reveal All"
  );
  assert.ok(ritualTs.includes("mountRevealStageOnce"), "Wish x10 reveal stage must mount ONCE without destructive innerHTML resets");
  assert.ok(ritualTs.includes("commitCardFlipInPlace"), "Each card reveal must flip in-place without re-mounting sibling cards");
  assert.ok(ritualTs.includes("patchRevealHudInPlace"), "Topbar tally & dock must patch surgically without touching the card grid");
  assert.ok(ritualTs.includes("prewarmOutcomeIcons"), "Prize icons must pre-decode during Act I/II for 0ms flip paint");
  assert.ok(ritualTs.includes("data-sealed-idx"), "Ritual must deal identical interactive face-down sealed cards");
  assert.ok(ritualTs.includes("h3-cf-banner"), "Revealed pull cards must render bold SSR/SR/R/N rarity banners");
  assert.ok(ritualTs.includes("h3-cf-stars"), "Revealed pull cards must render bold bottom-edge star emblems");
  assert.ok(ritualTs.includes("h3-single-aura"), "Single-pull reveal must project open-cosmos tiered aura");
  assert.ok(wishRendererTs.includes("h3-fc-ssr-pip"), "Banner Hall featured 5★ frames must display unified SSR emblem");
  assert.ok(ritualTs.includes("data-spread-again-10"), "Reveal dock must always surface the high-gravity Wish x10 CTA");
  assert.ok(ritualTs.includes("h3-gravity-strip"), "Reveal dock must render Goal-Gradient pity/spark/chest/teaser gravity hooks");
  assert.ok(ritualTs.includes("enterBlindBoxTable"), "Unsealing envelope must deal sealed cards without spoiling rarity");
  assert.ok(wishUiTs.includes("onCompleteReveal:"), "WishController must defer chat rarity log until reveal completes");
  assert.ok(wishUiTs.includes("getRevealContext:"), "WishController must supply live pity/spark/abundance/teaser gravity context");

  // Strict anti-leak invariant: ZERO player-visible "blind box" / "BLIND INVITATION" / "BLIND-BOX" / "UNBOX" strings in Wish UI!
  for (const [label, src] of [
    ["wishRitualCanvas.ts", ritualTs],
    ["wishRenderer.ts", wishRendererTs],
    ["wishUi.ts", wishUiTs],
  ]) {
    assert.equal(/BLIND BOX|BLIND INVITATION|BLIND-BOX|TAP TO UNBOX/i.test(src), false, `Player-visible blind-box jargon leaked in ${label}`);
  }
  assert.equal(ritualTs.includes("CELESTIAL HARVEST COMPLETE"), false, "Must NOT display raw receipt/harvest kicker in reveal topbar");

  assert.ok(hudCss.includes(".h3-env-flap"), "Missing 3D hinged envelope flap CSS");
  assert.ok(hudCss.includes(".h3-seal-envelope.is-flap-behind .h3-env-flap"), "Opened flap MUST drop strictly behind body & rising letter (z-index: 2)");
  assert.ok(hudCss.includes(".h3-seal-envelope.is-presented .h3-env-letter"), "Missing center-stage letter presentation elevation (z-index: 12)");
  assert.ok(hudCss.includes(".h3-env-godrays"), "Missing cathedral god-ray fan VFX");
  assert.ok(hudCss.includes(".h3-env-wreath-plane"), "Missing 3D floating filigree wreath plane CSS");
  assert.ok(hudCss.includes(".h3-wax-half.left"), "Missing two-half splitting wax seal CSS");
  assert.ok(hudCss.includes("rotateX(-174deg)"), "Missing 3D flap open transform");
  assert.ok(hudCss.includes("translateZ(58px)"), "Missing 3D elevated wax seal Z-plane");
  assert.ok(hudCss.includes("width: 218px;"), "Spotlight debut art frame must be large (>=218px desktop)");
  assert.match(hudCss, /\.h3-sp-img-wrap\s*\{\s*width:\s*92px;\s*height:\s*92px;/, "Mobile portrait spread icons must be large (92px)");

  const mainTs = fs.readFileSync(path.join(WEB_ROOT, "src/main.ts"), "utf8");
  assert.ok(mainTs.includes("dungeon_equip_manifest.json"));
  assert.ok(mainTs.includes("mergeGearManifestEntries("));
  assert.equal(getBannerSpec("ib_starlight_choir").rules.sparkThreshold, 160);
  assert.equal(getBannerSpec("companion_pets").lane, "companion_pets");
  assert.equal(getBannerSpec("companion_mounts").lane, "companion_mounts");

  // Full-Width Panoramic Tabbed Modals & Rates/History Removal Invariants
  assert.equal(wishRendererTs.includes('data-wish-drawer="rates"'), false, "Rates button must be removed from Wish page");
  assert.equal(wishRendererTs.includes('data-wish-drawer="history"'), false, "History button must be removed from Wish page");
  assert.equal(wishRendererTs.includes('drawer === "rates"'), false, "Rates drawer must be removed from Wish page");
  assert.equal(wishRendererTs.includes('drawer === "history"'), false, "History drawer must be removed from Wish page");
  assert.equal(hudCss.includes(".h3-rate-grid"), false, "Legacy Rates CSS must be removed");
  assert.equal(hudCss.includes(".h3-hist-table"), false, "Legacy History table CSS must be removed");

  const drawerRule = hudCss.match(/\.h3-wish-drawer\s*\{([^}]+)\}/);
  assert.ok(drawerRule, ".h3-wish-drawer CSS rule must exist");
  assert.match(drawerRule[1], /position:\s*fixed/, "Wish modals must use full-width fixed panoramic positioning");
  assert.match(drawerRule[1], /left:\s*clamp\(/, "Wish modals must span left edge");
  assert.match(drawerRule[1], /right:\s*clamp\(/, "Wish modals must span right edge");
  assert.match(drawerRule[1], /width:\s*auto/, "Wish modals must span full width (no cramped 640px side drawer)");

  assert.deepEqual([...WISH_EXCHANGE_TABS], ["break", "shop", "pass"]);
  assert.deepEqual([...WISH_DIARY_TABS], ["checkin", "tasks", "milestones"]);
  assert.ok(wishRendererTs.includes("h3-ped-flow"), "Exchange tabs must render labeled visual flow ribbons");
  assert.ok(wishRendererTs.includes("h3-cue-banner"), "Every Wish modal tab must display a crisp 1-line action cue banner");
  assert.ok(wishRendererTs.includes("h3-cue-arrow"), "Primary actionable buttons must display directional beckon cues");
  assert.ok(wishRendererTs.includes("data-go-comm"), "Uncompleted Daily tasks must offer direct Go deep-link buttons");
  assert.ok(wishRendererTs.includes("h3-ab-next-pip"), "Chests tab must highlight the immediate NEXT upcoming chest");
  assert.ok(wishRendererTs.includes("h3-shop-grid"), "Shop tab must render visual equation ticket cards");
  assert.ok(wishRendererTs.includes("h3-daily-track"), "Daily tab must render 3-step visual chest track");
  assert.ok(wishRendererTs.includes("data-claim-all-abundance"), "Chests tab must support 1-tap Claim All");
  assert.ok(wishRendererTs.includes("data-claim-all-daily"), "Daily tab must support 1-tap Claim All");
  assert.ok(wishUiTs.includes("prevBodyScrollTop"), "WishController must preserve modal scrollTop across in-place re-renders");
  assert.ok(wishUiTs.includes("closeDrawerAnimated"), "WishController must smoothly animate modal close instead of hard-cutting");
  assert.ok(wishUiTs.includes("animateDrawerEnterNext"), "Modal entrance animation must fire only on open (zero inner-click re-flash)");
  assert.ok(wishUiTs.includes("tabTransitionDirNext"), "Tab switching must apply directional slide transitions to inner panel only");
  assert.ok(hudCss.includes("h3WishPageEnter") && hudCss.includes("h3WishPageExit"), "Wish page must animate smoothly on both open and close");
  assert.ok(hudCss.includes("h3DrawerExit") && hudCss.includes("h3TabSlideRight"), "Wish modals must animate close and directional tab slides");
  assert.ok(wishRendererTs.includes("h3-wal-tile"), "Wish header must render large labeled currency tiles instead of tiny cryptic pills");
  assert.ok(wishRendererTs.includes("h3-wish-flow-cue"), "Wish header must display a concise visual orientation cue");
  assert.ok(wishRendererTs.includes("is-banner-active"), "Wish header must highlight which ticket type applies to the active banner");
  assert.equal(wishRendererTs.includes("🏛️"), false, "Cryptic unactionable vault pillar counter must stay removed from Wish header");
  assert.equal(wishRendererTs.includes("RELIC SHATTER PITY FORGE"), false, "Verbose Relic Shatter jargon header must be removed");
  assert.equal(wishRendererTs.includes("HIGH-GOODWILL MONTHLY PASS"), false, "Verbose Blessing Pass jargon must be removed");

  // Smart Pedagogical Tab Auto-Routing proofs
  assert.equal(resolveSmartExchangeTab({ unlockedRelics: 5, hasAffordableShopOffer: true, blessingClaimableToday: true }), "pass");
  assert.equal(resolveSmartExchangeTab({ unlockedRelics: 5, hasAffordableShopOffer: true, blessingClaimableToday: false }), "break");
  assert.equal(resolveSmartExchangeTab({ unlockedRelics: 0, hasAffordableShopOffer: true, blessingClaimableToday: false }), "shop");
  assert.equal(resolveSmartExchangeTab({ unlockedRelics: 0, hasAffordableShopOffer: false, blessingClaimableToday: false }), "break");

  assert.equal(resolveSmartDiaryTab({ checkinReady: true, tasksClaimable: true, milestonesClaimable: true }), "checkin");
  assert.equal(resolveSmartDiaryTab({ checkinReady: false, tasksClaimable: true, milestonesClaimable: true }), "tasks");
  assert.equal(resolveSmartDiaryTab({ checkinReady: false, tasksClaimable: false, milestonesClaimable: true }), "milestones");
  assert.equal(resolveSmartDiaryTab({ checkinReady: false, tasksClaimable: false, milestonesClaimable: false }), "checkin");
});

test("GachaEngine & EconomyLedger server-settled paid-delivery guarantee, zero-drop cloud snapshot round-trip & WishController wiring", () => {
  const sources = loadLiveCatalogSources();
  const pool = buildAttunedBannerPool("ib_starlight_choir", "elsword", sources);

  // 1. Server-settled paid-delivery guarantee: even if local wallet drifted to 0 after server
  //    debited POST /v1/economy/wish, serverSettled=true NEVER drops paid pulls!
  const eco = new EconomyLedger(false);
  eco.setAstrals(0);
  eco.reconcileAuthoritativeWallet({ astrals: 0, limitedVouchers: 0, standardTickets: 0 });
  const engine = new GachaEngine(eco, { persist: false });
  assert.equal(engine.prevalidateWish("ib_starlight_choir", 10).ok, false);

  const settledPull = engine.executeWish("ib_starlight_choir", 10, "elsword", pool, {
    serverSettled: true,
    authoritativeWallet: { astrals: 1440, limitedVouchers: 0, standardTickets: 10 },
    spentTickets: 5,
    spentAstrals: 800,
    receiptId: "wish_srv_tx_01",
  });
  assert.equal(settledPull.ok, true, "Server-settled wish must NEVER fail local deduction");
  assert.equal(settledPull.receiptId, "wish_srv_tx_01");
  assert.equal(settledPull.results.length, 10);
  assert.equal(eco.getWallet().astrals, 1440 + settledPull.celebrationAstralsAwarded);

  // 2. Full cloud snapshot round-trip for EconomyLedger + GachaEngine
  eco.claimDailyDiary();
  eco.claimDailyFreeVoucher();
  const ecoSnap = eco.exportCloudSnapshot();
  const gachaSnap = engine.exportCloudSnapshot();

  const eco2 = new EconomyLedger(false);
  const engine2 = new GachaEngine(eco2, { persist: false });
  assert.equal(eco2.hydrateFromCloudSnapshot(ecoSnap), true);
  assert.equal(engine2.hydrateFromCloudSnapshot(gachaSnap), true);
  assert.equal(eco2.getWallet().astrals, eco.getWallet().astrals);
  assert.equal(eco2.getWallet().limitedVouchers, eco.getWallet().limitedVouchers);
  assert.equal(eco2.getWallet().lumenShards, eco.getWallet().lumenShards);
  assert.equal(eco2.getDiaryStatus().claimedToday, true);
  assert.equal(eco2.canClaimDailyFreeVoucher(), false);
  assert.equal(engine2.getLanePity("ice_burner").totalPulls, 10);
  assert.equal(engine2.getBannerCrests("ib_starlight_choir"), 10);

  // 3. Static wiring proofs: WishController settles online via settleGachaWishOrder, guards double-taps,
  //    flushes profile after grants/claims, and equips without duplicating already-granted Bag items!
  const wishUiTs = fs.readFileSync(path.join(WEB_ROOT, "src/ui/wishUi.ts"), "utf8");
  const mainTs = fs.readFileSync(path.join(WEB_ROOT, "src/main.ts"), "utf8");
  assert.ok(wishUiTs.includes("private wishInFlight = false"), "WishController must guard double-tap wishes");
  assert.ok(wishUiTs.includes("this.cb.onSettleWish("), "WishController must settle wishes server-first");
  assert.ok(wishUiTs.includes("alreadyGranted: true"), "Equip Now must reuse already-granted Bag item without duplicating");
  assert.ok(mainTs.includes("onlineSyncRef.settleGachaWishOrder("), "main.ts must wire WishController to settleGachaWishOrder");
  assert.ok(mainTs.includes("inventory.equipDeliveredItemsOrAdd("), "main.ts must prevent duplicate Bag items on Equip Now");
  assert.ok(mainTs.includes("wishCtrl.engine.exportCloudSnapshot()"), "main.ts must persist GachaEngine cloud snapshot");
});
