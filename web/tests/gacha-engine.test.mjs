/**
 * Automated Verification Suite for HEAV3NS Narrative Social Roleplay Celestial Wishes:
 *   1. Exact Markov soft-pity / hard-pity / consolidated probabilities across all 5 lanes
 *   2. 100,000-pull Monte Carlo statistical convergence proof & zero hard-pity / 50-50 guarantee breaches
 *   3. Live 8-hero x 5-banner Zero-Fallback Asset Custody proof on real staging/assets/ manifests
 *   4. Atomic EconomyLedger, Starlight Crest Spark (pity preserved), Departure 50-pull cap,
 *      300-Pull Grand Selector, Stardust Alchemy, and Pure-RP Daily Commissions / Login Diary
 *   5. Bespoke painted WebP banner key-art custody & end-to-end UI/Ritual/Audio wiring contracts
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
import {
  DAILY_ALL_CLEAR_BONUS_ASTRALS,
  EconomyLedger,
  REALM_DISCOVERY_REWARD_ASTRALS,
  STARLIGHT_DIARY_REWARDS,
} from "../src/gacha/economyLedger.ts";
import {
  GachaEngine,
  SHARDS_DUPE_3,
  STANDARD_SELECTOR_THRESHOLD,
  STARDUST_DUPE_4,
  STARDUST_DUPE_5,
  STARDUST_NEW_4,
  STARDUST_NEW_5,
} from "../src/gacha/gachaEngine.ts";
import {
  LANE_PITY_RULES,
  SeededTestRollProvider,
  analyzeBannerMarkovRates,
  computeFiveStarProbability,
  evaluateSingleRoll,
} from "../src/gacha/gachaMath.ts";
import { WishAudioSynth } from "../src/audio/wishAudioSynth.ts";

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
    baseUrl: "/staging/assets",
  };
}

test("Exact Markov soft-pity math & 100,000-pull Monte Carlo statistical convergence proof", () => {
  const coutureStats = analyzeBannerMarkovRates(LANE_PITY_RULES.chronicle_couture);
  const menagerieStats = analyzeBannerMarkovRates(LANE_PITY_RULES.astral_menagerie);
  const propsStats = analyzeBannerMarkovRates(LANE_PITY_RULES.aether_props);

  assert.equal(coutureStats.consolidatedFiveStarPct, 2.24);
  assert.equal(menagerieStats.consolidatedFiveStarPct, 2.782);
  assert.equal(propsStats.consolidatedFiveStarPct, 2.496);
  assert.equal(coutureStats.consolidatedFourStarPct, 14.633);
  assert.equal(computeFiveStarProbability(75, LANE_PITY_RULES.chronicle_couture), 1.0);
  assert.equal(computeFiveStarProbability(65, LANE_PITY_RULES.astral_menagerie), 1.0);
  assert.equal(computeFiveStarProbability(70, LANE_PITY_RULES.aether_props), 1.0);

  // 100,000-pull Monte Carlo simulation on Chronicle Couture lane
  const rng = new SeededTestRollProvider(0x13579bdf);
  const rules = LANE_PITY_RULES.chronicle_couture;
  let pity = {
    fiveStarPity: 0,
    fourStarPity: 0,
    guaranteedFeaturedFiveStar: false,
    guaranteedFeaturedFourStar: false,
    totalPulls: 0,
  };
  let fiveStars = 0;
  let featuredFives = 0;
  let consecutiveOffBannerFives = 0;
  let maxObservedPity = 0;
  const N = 100_000;

  for (let i = 0; i < N; i++) {
    const step = evaluateSingleRoll(pity, rules, rng.nextUniform(), rng.nextUniform());
    if (step.pityAtPull > maxObservedPity) maxObservedPity = step.pityAtPull;
    assert.ok(step.pityAtPull <= rules.hardPity, `Hard pity breach at pull ${step.pityAtPull}`);
    if (step.rarity === 5) {
      fiveStars += 1;
      if (step.isFeatured) {
        featuredFives += 1;
        consecutiveOffBannerFives = 0;
      } else {
        consecutiveOffBannerFives += 1;
        assert.ok(consecutiveOffBannerFives <= 1, "50/50 carry-over guarantee violated (2 off-banner 5★ in a row!)");
      }
    }
    pity = step.nextPity;
  }

  const empiricalPct = (fiveStars / N) * 100;
  assert.ok(
    Math.abs(empiricalPct - coutureStats.consolidatedFiveStarPct) < 0.15,
    `Empirical 5★ rate ${empiricalPct.toFixed(3)}% drifted from analytical ${coutureStats.consolidatedFiveStarPct}%`
  );
  // Featured ratio with 50/50 + guarantee converges to 2/3 (66.67%)
  const featuredRatio = featuredFives / fiveStars;
  assert.ok(
    Math.abs(featuredRatio - 2 / 3) < 0.03,
    `Featured 5★ ratio ${(featuredRatio * 100).toFixed(2)}% drifted from 66.67%`
  );
  assert.ok(maxObservedPity <= 75);
});

test("LIVE 8-HERO x 5-BANNER ZERO-FALLBACK CUSTODY PROOF: zero off-hero drops, zero missing icons, all 5 Google Flow Veo MP4s & WebP posters on disk", () => {
  // Verify all 4 bespoke banner WebPs + 4 seamless Veo 3.1 MP4 loops + Starfall ritual MP4/WebP exist with valid MP4 ftyp headers
  for (const b of GACHA_BANNERS) {
    const artAbs = path.join(PUBLIC_DIR, b.bannerArtUrl.replace(/^\/+/, ""));
    const vidAbs = path.join(PUBLIC_DIR, b.bannerVideoUrl.replace(/^\/+/, ""));
    assert.equal(fs.existsSync(artAbs), true, `Missing banner poster WebP: ${artAbs}`);
    assert.ok(fs.statSync(artAbs).size > 50_000, `Banner poster WebP unexpectedly small: ${artAbs}`);
    assert.equal(fs.existsSync(vidAbs), true, `Missing Google Flow banner MP4 loop: ${vidAbs}`);
    const head = fs.readFileSync(vidAbs).subarray(0, 12);
    assert.equal(head.subarray(4, 8).toString("ascii"), "ftyp", `Invalid MP4 header in ${vidAbs}`);
    assert.ok(fs.statSync(vidAbs).size > 500_000, `Banner MP4 unexpectedly small: ${vidAbs}`);
  }
  const ritualMp4 = path.join(PUBLIC_DIR, "gacha/wish_starfall_ritual.mp4");
  const ritualWebp = path.join(PUBLIC_DIR, "gacha/wish_starfall_ritual.webp");
  assert.equal(fs.existsSync(ritualMp4), true, "Missing Google Flow Starfall Ritual MP4");
  assert.equal(fs.existsSync(ritualWebp), true, "Missing Starfall Ritual WebP poster");
  assert.equal(fs.readFileSync(ritualMp4).subarray(4, 8).toString("ascii"), "ftyp");

  // Verify persistent zero-flicker video stage + atmosphere canvas + ritual video wiring
  const wishUiSrc = fs.readFileSync(path.join(WEB_ROOT, "src/ui/wishUi.ts"), "utf8");
  const ritualSrc = fs.readFileSync(path.join(WEB_ROOT, "src/gacha/wishRitualCanvas.ts"), "utf8");
  assert.ok(wishUiSrc.includes("h3-wish-media-stage"), "WishController must mount persistent media stage");
  assert.ok(wishUiSrc.includes("WishAtmosphereCanvas"), "WishController must drive per-banner atmosphere particles");
  assert.ok(ritualSrc.includes("/gacha/wish_starfall_ritual.mp4"), "WishRitualStage must play Veo Starfall MP4");

  const sources = loadLiveCatalogSources();
  const allHeroes = ["elsword", "aisha", "rena", "raven", "eve", "chung", "ara", "elesis"];

  for (const heroId of allHeroes) {
    for (const banner of GACHA_BANNERS) {
      const pool = buildAttunedBannerPool(banner.id, heroId, sources);
      assert.ok(
        pool.featuredFiveStar.length >= 2,
        `${heroId}/${banner.id}: featuredFiveStar floor < 2 (${pool.featuredFiveStar.length})`
      );
      assert.ok(
        pool.standardFiveStar.length >= 4,
        `${heroId}/${banner.id}: standardFiveStar floor < 4 (${pool.standardFiveStar.length})`
      );
      assert.ok(
        pool.featuredFourStar.length >= 3,
        `${heroId}/${banner.id}: featuredFourStar floor < 3 (${pool.featuredFourStar.length})`
      );
      assert.ok(
        pool.standardFourStar.length >= 10,
        `${heroId}/${banner.id}: standardFourStar floor < 10 (${pool.standardFourStar.length})`
      );
      assert.ok(
        pool.threeStar.length >= 20,
        `${heroId}/${banner.id}: threeStar floor < 20 (${pool.threeStar.length})`
      );

      const allItems = [
        ...pool.featuredFiveStar,
        ...pool.standardFiveStar,
        ...pool.featuredFourStar,
        ...pool.standardFourStar,
        ...pool.threeStar,
      ];
      for (const prize of allItems) {
        assert.ok(
          prize.heroId === heroId || prize.heroId === "all",
          `Off-hero drop leaked into ${heroId}/${banner.id}: ${prize.name} (${prize.heroId})`
        );
        // Verify every single icon exists on disk (staging/assets or web/public)
        const iconAbs = prize.icon.startsWith("/staging/assets/")
          ? path.join(ASSETS_DIR, prize.icon.replace(/^\/staging\/assets\//, ""))
          : path.join(PUBLIC_DIR, prize.icon.replace(/^\/+/, ""));
        assert.equal(fs.existsSync(iconAbs), true, `Missing prize icon on disk: ${iconAbs} (${prize.name})`);
        assert.doesNotMatch(
          prize.name,
          /\b(Elsword|Elrios|K-Ching|Nasod)\b/,
          `Unsanitized legacy brand leaked in prize name: ${prize.name}`
        );
      }
    }
  }
});

test("GachaEngine atomic commit, Starlight Crest Spark (pity preserved), Departure 50-pull cap, 300-Pull Selector & Stardust Alchemy", () => {
  const sources = loadLiveCatalogSources();
  const eco = new EconomyLedger(false);
  const engine = new GachaEngine(eco, {
    provider: new SeededTestRollProvider(424242),
    persist: false,
  });

  // 1. Atomic pull uses tickets first, then Astrals, and records history + crests
  const ch1Pool = buildAttunedBannerPool("ch1_starlight_choir", "elesis", sources);
  const beforeWal = eco.getWallet();
  assert.equal(beforeWal.limitedVouchers, 5);
  assert.equal(beforeWal.astrals, 3_200);

  const r10 = engine.executeWish("ch1_starlight_choir", 10, "elesis", ch1Pool);
  assert.equal(r10.ok, true);
  assert.equal(r10.results.length, 10);
  assert.equal(r10.ticketsSpent, 5);
  assert.equal(r10.astralsSpent, 800);
  assert.equal(r10.crestsEarned, 10);
  assert.equal(engine.getBannerCrests("ch1_starlight_choir"), 10);
  assert.equal(engine.getLaneHistory("chronicle_couture").length, 10);
  // 10-pull MUST contain at least one 4★+ drop
  assert.ok(r10.results.some((x) => x.rarity >= 4), "10-pull must guarantee at least one 4★+");

  // 2. Insufficient balance rejects cleanly with zero currency/pity mutation
  eco.setAstrals(0);
  const pitySnap = engine.getLanePity("chronicle_couture");
  const failRes = engine.executeWish("ch1_starlight_choir", 1, "elesis", ch1Pool);
  assert.equal(failRes.ok, false);
  assert.deepEqual(engine.getLanePity("chronicle_couture"), pitySnap);

  // 3. Starlight Crest Spark (120 Crests) claims Featured 5★ WITHOUT resetting pity!
  eco.applyDelta({ limitedVouchers: 110 });
  for (let i = 0; i < 11; i++) {
    const ok = engine.executeWish("ch1_starlight_choir", 10, "elesis", ch1Pool);
    assert.equal(ok.ok, true);
  }
  assert.equal(engine.getBannerCrests("ch1_starlight_choir"), 120);
  const pityBeforeSpark = engine.getLanePity("chronicle_couture").fiveStarPity;
  const sparkPrize = ch1Pool.featuredFiveStar[0];
  const sparkRes = engine.redeemSpark("ch1_starlight_choir", sparkPrize);
  assert.equal(sparkRes.ok, true);
  assert.equal(engine.getBannerCrests("ch1_starlight_choir"), 0);
  assert.equal(
    engine.getLanePity("chronicle_couture").fiveStarPity,
    pityBeforeSpark,
    "Starlight Crest Spark MUST preserve fiveStarPity untouched!"
  );
  assert.ok(
    sparkRes.stardustAwarded === STARDUST_NEW_5 || sparkRes.stardustAwarded === STARDUST_DUPE_5
  );

  // 4. Welcome Departure 20% discount (8 tickets / 10-pull) & strict 50-pull lifetime cap
  const depPool = buildAttunedBannerPool("departure_skies", "ara", sources);
  eco.applyDelta({ standardTickets: 40 });
  for (let i = 0; i < 5; i++) {
    const dep = engine.executeWish("departure_skies", 10, "ara", depPool);
    assert.equal(dep.ok, true);
    assert.equal(dep.ticketsSpent, 8, "Departure 10-pull must cost 8 tickets (20% off)");
  }
  assert.equal(engine.isDepartureCompleted(), true);
  const depOverflow = engine.executeWish("departure_skies", 1, "ara", depPool);
  assert.equal(depOverflow.ok, false);
  // Must have hit at least one 5★ within 50 pulls (hardPity = 50)
  const depFives = engine.getLaneHistory("welcome_departure").filter((h) => h.rarity === 5);
  assert.ok(depFives.length >= 1, "Departure banner must guarantee at least 1× 5★ within 50 pulls");

  // 5. Permanent Standard 300-Pull Grand Selector
  const stdPool = buildAttunedBannerPool("wanderers_atelier", "elsword", sources);
  eco.applyDelta({ standardTickets: STANDARD_SELECTOR_THRESHOLD });
  for (let i = 0; i < 30; i++) {
    assert.equal(engine.executeWish("wanderers_atelier", 10, "elsword", stdPool).ok, true);
  }
  assert.equal(engine.getStandardSelectorState().canClaim, true);
  const selRes = engine.redeemStandardSelector(stdPool.standardFiveStar[0]);
  assert.equal(selRes.ok, true);
  assert.equal(engine.getStandardSelectorState().claimed, true);
  assert.equal(engine.redeemStandardSelector(stdPool.standardFiveStar[0]).ok, false);

  // Verify Stardust Alchemy constants & history bound
  assert.equal(STARDUST_DUPE_5, 25);
  assert.equal(STARDUST_NEW_5, 10);
  assert.equal(STARDUST_DUPE_4, 5);
  assert.equal(STARDUST_NEW_4, 2);
  assert.equal(SHARDS_DUPE_3, 15);
  assert.equal(engine.getLaneHistory("standard_atelier").length, 200, "History bounded cleanly at 200 entries");
});

test("Pure Narrative RP EconomyLedger: 7-Day Diary, Daily Commissions, Realm Discovery, Monthly Shard Shop & Blessing Pass", () => {
  const eco = new EconomyLedger(false);
  const d1 = new Date("2026-12-22T12:00:00Z");

  // 1. 7-Day Starlight Diary (1 claim per UTC day)
  assert.equal(STARLIGHT_DIARY_REWARDS.length, 7);
  const claim1 = eco.claimDailyDiary(d1);
  assert.equal(claim1.ok, true);
  assert.equal(claim1.reward?.day, 1);
  assert.equal(eco.claimDailyDiary(d1).ok, false, "Duplicate same-day diary claim must be blocked");

  // 2. Daily RP Commissions + All-Clear Bonus
  assert.equal(eco.recordCommissionActivity("visit_realm", d1), true);
  assert.equal(eco.recordCommissionActivity("visit_realm", d1), false);
  assert.equal(eco.recordCommissionActivity("pose_or_photo", d1), true);
  assert.equal(eco.recordCommissionActivity("companion_or_story", d1), true);
  const c1 = eco.claimCommission("visit_realm", d1);
  assert.equal(c1.ok, true);
  assert.equal(c1.astrals, 60);
  const bonus = eco.claimDailyAllClearBonus(d1);
  assert.equal(bonus.ok, true);
  assert.equal(bonus.astrals, DAILY_ALL_CLEAR_BONUS_ASTRALS);
  assert.equal(eco.claimDailyAllClearBonus(d1).ok, false);

  // 3. Realm Discovery (+160 Astrals once per realm)
  const r1 = eco.recordRealmDiscovery("ruben_village");
  assert.equal(r1.isNew, true);
  assert.equal(r1.astralsAwarded, REALM_DISCOVERY_REWARD_ASTRALS);
  assert.equal(eco.recordRealmDiscovery("ruben_village").isNew, false);

  // 4. Monthly Lumen Shard Exchange (enforces 5/month cap)
  eco.applyDelta({ lumenShards: 1000 });
  const exOk = eco.redeemExchangeOffer("shards_monthly_limited", 5, d1);
  assert.equal(exOk.ok, true);
  assert.equal(eco.redeemExchangeOffer("shards_monthly_limited", 1, d1).ok, false);

  // 5. Blessing of the Astral Sky (300 instant + 90 daily)
  const pass = eco.activateBlessingPass(30, d1);
  assert.equal(pass.instantAstrals, 300);
  assert.equal(pass.dailyAstrals, 90);
  assert.equal(eco.claimDailyBlessing(d1).ok, false);
  const d2 = new Date("2026-12-23T12:00:00Z");
  assert.equal(eco.claimDailyBlessing(d2).astrals, 90);

  // 6. Audio synth safe no-op in Node & Client Wiring Contracts
  const synth = new WishAudioSynth();
  assert.doesNotThrow(() => {
    synth.playStarfall(5);
    synth.playSignStroke(0.5);
    synth.playMiracleUpgrade();
    synth.playReveal(5);
    synth.playCardFlip(4);
    synth.dispose();
  });

  const html = fs.readFileSync(path.join(WEB_ROOT, "index.html"), "utf8");
  const mainTs = fs.readFileSync(path.join(WEB_ROOT, "src/main.ts"), "utf8");
  assert.ok(html.includes('id="el-wish-root"'));
  assert.ok(html.includes('id="menu-wish"'));
  assert.ok(html.includes('id="mob-btn-wish"'));
  assert.ok(mainTs.includes("new WishController("));
  assert.ok(mainTs.includes("economyLedger.recordRealmDiscovery("));
  assert.ok(mainTs.includes("economyLedger.recordCommissionActivity("));
  assert.equal(getBannerSpec("ch1_starlight_choir").rules.sparkThreshold, 120);
});
