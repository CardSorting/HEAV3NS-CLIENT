/**
 * Comprehensive Node unit tests for HEAV3NS-CLIENT's Zenith v3 Factory-Pattern Fashion Showcase Stylist:
 *   - Real-pixel `fashion_style_index.json` v3 integrity (K-Means OKLab palettes, 0 label-vs-Lab drift, 3D GLB geometry `bk`/`sp`)
 *   - Perceptual OKLab ΔE, 3D Geometry Bulk Harmony (`scoreGeometryPair`), Color Mood (`scoreColorMoodMatch`), & 7×7 Silhouette Register quarantine
 *   - Open/Closed `FashionStylistFactory` (5 default strategies + custom strategy extensibility)
 *   - All 8 heroes × all 5 concrete strategies (`curated_set`, `color_harmony`, `theme_editorial`, `animated_fx`, `anchor_remix`)
 *   - Interactive Paperdoll Slot Pinning (`📌`), Directed Theme Focus / Color Mood steering, & Look History Backtrack (`◀` / `▶`)
 *   - Anti-mode-collapse per-item exposure cooldown (eliminating accessory dominance across 25+ rolls)
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { createDefaultCashShopFactory } from "../src/cashshop/cashShopFactory.ts";
import { CashShopState } from "../src/cashshop/cashShopState.ts";
import {
  circularHueDistance,
  hexToOkLab,
  oklabDeltaE,
  scoreColorMoodMatch,
  scoreColorPair,
  scoreGeometryPair,
  scoreHairHeadClipGuard,
  scoreRegisterPair,
  scoreSkinSilhouetteChemistry,
  scoreSpicyAccessoryVibe,
  scoreThemePair,
} from "../src/cashshop/styling/colorTheory.ts";
import { createDefaultFashionStylistFactory } from "../src/cashshop/styling/fashionStylistFactory.ts";

const ASSETS_DIR = path.resolve(import.meta.dirname, "../../staging/assets");
const CS_MANIFEST = JSON.parse(fs.readFileSync(path.join(ASSETS_DIR, "cashshop_manifest.json"), "utf8"));
const STYLE_INDEX = JSON.parse(fs.readFileSync(path.join(ASSETS_DIR, "fashion_style_index.json"), "utf8"));
const ALL_HEROES = ["elsword", "aisha", "rena", "raven", "eve", "chung", "ara", "elesis"];

test("fashion_style_index.json v6 indexes K-Means OKLab palettes, real GLB skin%, hair-hat guard, 7 Named Spicy lanes & 16 Accessory Vibes with ZERO drift", () => {
  assert.equal(STYLE_INDEX.schema_version, 6);
  assert.ok(STYLE_INDEX.item_count >= 4500, `Expected >= 4500 styled items, got ${STYLE_INDEX.item_count}`);
  assert.ok(STYLE_INDEX.series_linked_count >= 4200, `Expected >= 4200 KOG series-linked items, got ${STYLE_INDEX.series_linked_count}`);
  assert.ok(STYLE_INDEX.named_series_count >= 2000, `Expected >= 2000 named-series items, got ${STYLE_INDEX.named_series_count}`);

  // All 7 Silhouette Registers must be populated
  for (const reg of [
    "regal_armor",
    "formal_tailored",
    "fantasy_mythic",
    "cyber_tech",
    "street_urban",
    "casual_beach",
    "novelty_gag",
  ]) {
    assert.ok((STYLE_INDEX.register_counts?.[reg] ?? 0) >= 100, `Register '${reg}' must have >= 100 items`);
  }

  // Zero label-vs-OKLab contradictions, balanced 3D bulk quartiles (0/1/2), and valid appeal/spice scores!
  let labelDriftCount = 0;
  let validGeomCount = 0;
  const bulkCounts = [0, 0, 0];
  let highAllureCount = 0;
  let highSkinCount = 0;
  let hatHairCount = 0;
  let bareHairCount = 0;
  const laneCounts = {};
  const accVibeCounts = {};
  for (const rec of Object.values(STYLE_INDEX.items)) {
    const [L, a, b] = rec.pl ?? [0.5, 0, 0];
    const C = Math.hypot(a, b);
    const isNeutralLabel = rec.c === "obsidian" || rec.c === "ivory" || rec.c === "silver";
    if (isNeutralLabel && C > 0.085 && L >= 0.20 && L <= 0.92) labelDriftCount++;
    if (!isNeutralLabel && C < 0.035) labelDriftCount++;
    if ((rec.bk === 0 || rec.bk === 1 || rec.bk === 2) && typeof rec.sp === "number" && rec.sp > 0) {
      validGeomCount++;
      bulkCounts[rec.bk]++;
    }
    assert.ok(typeof rec.ap === "number" && rec.ap >= 5 && rec.ap <= 100, "Every item must have valid appeal score");
    assert.ok(typeof rec.sp2 === "number" && rec.sp2 >= 0 && rec.sp2 <= 100, "Every item must have valid spice score");
    if ((rec.skp ?? 0) >= 18) highSkinCount++;
    if (rec.hk === "hat_hair") hatHairCount++;
    else if (rec.hk) bareHairCount++;
    if (rec.spg) {
      highAllureCount++;
      laneCounts[rec.spg] = (laneCounts[rec.spg] ?? 0) + 1;
    }
    if (rec.av) {
      accVibeCounts[rec.av] = (accVibeCounts[rec.av] ?? 0) + 1;
    }
  }
  assert.equal(labelDriftCount, 0, `Expected 0 label-vs-OKLab contradictions in v6 index, found ${labelDriftCount}`);
  assert.ok(validGeomCount >= 4500, `Expected >= 4500 items with valid 3D GLB geometry metrics, got ${validGeomCount}`);
  assert.ok(bulkCounts[0] >= 700 && bulkCounts[1] >= 1200 && bulkCounts[2] >= 1200, `Bulk quartiles must be balanced (got ${bulkCounts.join("/")})`);
  assert.ok(highAllureCount >= 1900, `Expected >= 1900 tagged high-allure items across all 8 heroes, got ${highAllureCount}`);
  assert.ok(highSkinCount >= 120, `Expected >= 120 real-GLB high-skin (>=18%) pieces discovered, got ${highSkinCount}`);
  assert.ok(hatHairCount >= 40 && bareHairCount >= 300, `Hair kinds must classify hat_hair (${hatHairCount}) vs bare hair (${bareHairCount})`);
  for (const lane of ["bikini_resort", "dark_succubus", "maid_coquette", "rebel_biker", "wild_huntress", "silk_oriental", "celestial_muse"]) {
    assert.ok((laneCounts[lane] ?? 0) >= 60, `Spicy lane '${lane}' must have >= 60 items, got ${laneCounts[lane] ?? 0}`);
  }
  assert.ok((accVibeCounts.face_mask ?? 0) >= 8, "face_mask accessories must be separated from wings/shades");
  assert.ok((accVibeCounts.cyber_wings ?? 0) >= 5, "cyber_wings accessories must be separated from demon_wings");
  assert.ok((accVibeCounts.chef_novelty ?? 0) >= 20, "chef_novelty accessories must be classified");
  assert.ok((accVibeCounts.blush_beauty ?? 0) >= 3, "blush_beauty accessories must be classified");
  // Verify word-boundary fix: Salvatore Solace - Shade of the Sun (131835) MUST be halo_radiant, NOT maid_lace!
  assert.equal(STYLE_INDEX.items["131835"]?.av, "halo_radiant");

  // Verify iconic animated/FX pieces carry accurate OKLab triplets, 3D geometry metrics, registers, and namedSeries
  const cape = STYLE_INDEX.items["130646"];
  assert.ok(cape, "Officer's Cape (130646) must exist");
  assert.equal(cape.ns, "el_search_party_officer");
  assert.equal(cape.reg, "regal_armor");
  assert.equal(cape.sub, "cloak_cape");
  assert.equal(cape.an, 1);
  assert.equal(cape.ss, 1);
  assert.equal(cape.pl?.length, 3);
  assert.equal(cape.al?.length, 3);
  assert.ok(cape.bk === 0 || cape.bk === 1 || cape.bk === 2);
  assert.ok(cape.sp > 10);

  const sunHalo = STYLE_INDEX.items["131835"];
  assert.ok(sunHalo, "Salvatore Solace - Shade of the Sun (131835) must exist");
  assert.equal(sunHalo.ns, "salvatore_solace");
  assert.equal(sunHalo.reg, "fantasy_mythic");
  assert.equal(sunHalo.sub, "halo_aura");
  assert.equal(sunHalo.an, 1);

  const saber = STYLE_INDEX.items["130892"];
  assert.ok(saber, "Nasod Lightsaber (130892) must exist");
  assert.equal(saber.reg, "cyber_tech");
  assert.equal(saber.fx, 1);
});

test("OKLab perceptual ΔE, color harmony, theme adjacency, and 7×7 Silhouette Register quarantine enforce strict anti-clash bounds", () => {
  assert.equal(circularHueDistance(10, 350), 20);
  assert.equal(circularHueDistance(0, 180), 180);

  const labRed = hexToOkLab("#c93842");
  const labCrimson = hexToOkLab("#b82d38");
  const labCyan = hexToOkLab("#22c3e0");
  assert.ok(oklabDeltaE(labRed, labCrimson) < 0.08, "Tonal crimson pair must have tiny OKLab ΔE");
  assert.ok(oklabDeltaE(labRed, labCyan) > 0.30, "Opposite crimson vs cyan must have large OKLab ΔE");

  const crimson = { colorFamily: "crimson", hue: 355, sat: 78, light: 48, temperature: "warm", primaryLab: labRed, accentLab: labRed };
  const obsidian = { colorFamily: "obsidian", hue: -1, sat: 8, light: 16, temperature: "neutral", primaryLab: hexToOkLab("#1c1d28"), accentLab: hexToOkLab("#d4a441") };
  const azure = { colorFamily: "azure", hue: 175, sat: 75, light: 50, temperature: "cool", primaryLab: labCyan, accentLab: labCyan };
  const muddyGreen = { colorFamily: "emerald", hue: 110, sat: 72, light: 45, temperature: "cool", primaryLab: hexToOkLab("#3fa14b"), accentLab: hexToOkLab("#3fa14b") };

  assert.ok(scoreColorPair(azure, crimson, "complementary") > scoreColorPair(muddyGreen, crimson, "complementary") + 18);
  assert.ok(scoreColorPair(obsidian, crimson, "royal_contrast") >= 34);
  assert.ok(scoreColorPair(muddyGreen, crimson, "monochrome") <= 10);

  // Theme & Silhouette Register hard quarantine
  assert.ok(scoreThemePair(["royal"], ["celestial"]) >= 20);
  assert.ok(scoreThemePair(["cyber"], ["whimsical"]) <= 8);
  assert.equal(scoreRegisterPair("regal_armor", "regal_armor"), 20);
  assert.ok(scoreRegisterPair("regal_armor", "casual_beach") <= -30, "Armor must hard-reject swimwear");
  assert.ok(scoreRegisterPair("cyber_tech", "casual_beach") <= -28, "Cyber tech must hard-reject swimwear");
  assert.ok(scoreRegisterPair("formal_tailored", "novelty_gag") <= -40, "Formal outfits must hard-reject gag items");

  // Zenith v3: 3D Geometry Bulk Harmony & Color Mood scoring
  assert.ok(scoreGeometryPair({ bulkTier: 2 }, { bulkTier: 2 }) > 0, "Matching voluminous armor silhouette gets positive geometry bonus");
  assert.ok(scoreGeometryPair({ bulkTier: 0 }, { bulkTier: 2 }) < 0, "Sleek vs overly bulky silhouette receives proportion penalty");
  assert.ok(scoreColorMoodMatch(crimson, "warm") > 0, "Crimson must positively match warm mood");
  assert.ok(scoreColorMoodMatch(crimson, "cool") < 0, "Crimson must be penalized under cool mood");
  assert.ok(scoreColorMoodMatch(obsidian, "noir_gold") > 0, "Obsidian + gold accent must positively match noir_gold mood");
  assert.ok(scoreColorMoodMatch(azure, "cool") > 0, "Azure must positively match cool mood");

  // Zenith v6: Strict 7-Lane × 16-Accessory-Vibe Quarantine, Hat-on-Hat 3D Clip Guard & Skin Continuity
  assert.equal(scoreSpicyAccessoryVibe("cyber_visor", "bikini_resort", true), -999, "Nasod Scouter must hard-quarantine from Bikini Resort");
  assert.equal(scoreSpicyAccessoryVibe("face_mask", "bikini_resort", true), -999, "Face masks must hard-quarantine from Spicy looks");
  assert.equal(scoreSpicyAccessoryVibe("cyber_wings", "maid_coquette", true), -999, "Nasod Battle Wings must hard-quarantine from Maid Coquette");
  assert.ok(scoreSpicyAccessoryVibe("cyber_wings", "wild_huntress", true) >= 14, "Nasod Battle Wings must pair with Battle Suit / Wild Huntress");
  assert.equal(scoreSpicyAccessoryVibe("chef_novelty", "maid_coquette", true), -999, "Chef Hat must hard-quarantine from Maid Coquette");
  assert.equal(scoreSpicyAccessoryVibe("dragon_tail", "bikini_resort", true), -999, "Dragon Tail must hard-quarantine from Bikini Resort");
  assert.equal(scoreSpicyAccessoryVibe("sunglasses_chic", "dark_succubus", true), -999, "Beach Shades must hard-quarantine from Dark Succubus");
  assert.ok(scoreSpicyAccessoryVibe("sunglasses_chic", "bikini_resort", true) >= 18, "Beach Shades must boost Bikini Resort");
  assert.ok(scoreSpicyAccessoryVibe("demon_wings", "dark_succubus", true) >= 18, "Demon Wings must boost Dark Succubus");
  assert.ok(scoreSpicyAccessoryVibe("blush_beauty", "bikini_resort", true) >= 18, "Rose Cheek Blush must flatter every Spicy lane");

  // ZERO Hat-on-Hat 3D Mesh Clipping proof
  assert.equal(
    scoreHairHeadClipGuard(
      { slot: "costume_hair", hairKind: "hat_hair", accVibe: "", subRole: "" },
      { slot: "head_acc", hairKind: "", accVibe: "kemono_ears", subRole: "headpiece" }
    ),
    -999,
    "Hat-hair (Sailor Beret) + Fox/Bunny Ears must hard-quarantine (-999) to prevent 3D mesh clipping"
  );
  assert.ok(
    scoreHairHeadClipGuard(
      { slot: "costume_hair", hairKind: "twintail", accVibe: "", subRole: "" },
      { slot: "head_acc", hairKind: "", accVibe: "maid_lace", subRole: "headpiece" }
    ) > 0,
    "Bare twintail hair + Maid Lace Headdress must receive positive framing synergy"
  );
  assert.ok(
    scoreSkinSilhouetteChemistry(
      { slot: "costume_top", skinPct: 42, bulkTier: 0 },
      { slot: "costume_bottom", skinPct: 38, bulkTier: 0 },
      true,
      true
    ) >= 12,
    "High-skin sleek top + bottom must earn hourglass silhouette continuity bonus"
  );
  assert.ok(
    scoreSkinSilhouetteChemistry(
      { slot: "costume_top", skinPct: 42, bulkTier: 0 },
      { slot: "costume_gloves", skinPct: 0, bulkTier: 2 },
      true,
      true
    ) <= -20,
    "High-skin bikini top + heavy armored gauntlets must be penalized"
  );
});

test("FashionStylistFactory registers 6 default strategies (including SpicyAllureStylist) and supports open/closed custom overrides", () => {
  const factory = createDefaultFashionStylistFactory();
  assert.deepEqual(factory.getRegisteredStrategies().sort(), [
    "anchor_remix",
    "animated_fx",
    "color_harmony",
    "curated_set",
    "spicy_allure",
    "theme_editorial",
  ]);

  let customInvoked = false;
  factory.registerStrategy("theme_editorial", () => ({
    id: "theme_editorial",
    label: "Custom Runway",
    badge: "Custom",
    description: "Custom test stylist",
    generateLook(pool) {
      customInvoked = true;
      const first = pool.allWearables[0];
      if (!first) return null;
      return {
        strategyId: "theme_editorial",
        strategyLabel: "Custom Runway",
        lookTitle: "Custom Look",
        subtitle: "Custom",
        themeId: "royal",
        themeLabel: "Royal & Knightly",
        register: "regal_armor",
        registerLabel: "Regal Armor",
        harmonyScheme: "royal_contrast",
        harmonyLabel: "Royal Contrast",
        colorFamily: first.colorFamily,
        swatches: [first.primaryHex],
        score: {
          totalScore: 99,
          colorScore: 35,
          themeScore: 25,
          registerScore: 20,
          pairScore: 12,
          completenessScore: 7,
          chromaticFamilyCount: 1,
          chromaticBudgetOk: true,
          distinctSeriesCount: 1,
        },
        pinnedCount: 0,
        productNos: [first.productNo],
        pieces: [first],
        lookSignature: `custom::${first.productId}`,
      };
    },
  }));

  const state = new CashShopState(CS_MANIFEST, createDefaultCashShopFactory(), "/staging/assets", STYLE_INDEX, factory);
  state.setActiveHero("elsword");
  const res = state.applyRandomStyleForActiveHero(1, { mode: "theme_editorial" });
  assert.equal(customInvoked, true);
  assert.equal(res.ok, true);
  assert.equal(res.plan?.lookTitle, "Custom Look");
});

test("All 8 heroes × all 5 concrete styling strategies achieve >= 78% harmony with ZERO novelty leaks & ZERO slot collisions", () => {
  const strategies = ["curated_set", "color_harmony", "theme_editorial", "animated_fx", "anchor_remix"];

  for (const heroId of ALL_HEROES) {
    const state = new CashShopState(CS_MANIFEST, createDefaultCashShopFactory(), "/staging/assets", STYLE_INDEX);
    state.setActiveHero(heroId);

    for (const mode of strategies) {
      const res = state.applyRandomStyleForActiveHero(42, { mode });
      assert.equal(res.ok, true, `${heroId} (${mode}) must generate a valid outfit`);
      assert.ok(res.plan, `${heroId} (${mode}) must return a StyledLookPlan`);
      assert.ok(res.summary.slots.length >= 2, `${heroId} (${mode}) must equip >= 2 slots`);
      assert.ok(res.plan.swatches.length >= 1 && res.plan.swatches.length <= 4);
      assert.ok(
        res.plan.score.totalScore >= 78,
        `${heroId} (${mode}) harmony floor regression: ${res.plan.score.totalScore}% (${res.plan.lookTitle})`
      );

      // Zero novelty_gag leaks on non-novelty outfits!
      if (res.plan.register !== "novelty_gag") {
        for (const p of res.plan.pieces) {
          assert.notEqual(
            p.register,
            "novelty_gag",
            `${heroId} (${mode}) leaked novelty_gag item '${p.item.spec.name}' onto '${res.plan.register}' look`
          );
          assert.notEqual(
            p.subRole,
            "mask_gag",
            `${heroId} (${mode}) leaked mask_gag item '${p.item.spec.name}'`
          );
        }
      }

      // Zero Suit-vs-Body collisions & 100% hero compatibility
      const slotSet = new Set(res.summary.slots.map((s) => s.slot));
      if (slotSet.has("costume_suit")) {
        for (const bodySlot of ["costume_top", "costume_bottom", "costume_gloves", "costume_shoes"]) {
          assert.equal(slotSet.has(bodySlot), false);
        }
      }
      for (const piece of res.plan.pieces) {
        assert.ok(piece.heroId === "all" || piece.heroId === heroId);
      }

      if (mode === "animated_fx") {
        assert.ok(res.plan.pieces.some((p) => p.hasAnimation || p.hasSpecialFx));
      }
      if (mode === "color_harmony" && ["elsword", "aisha", "rena", "raven", "eve", "chung"].includes(heroId)) {
        assert.ok(
          res.plan.score.distinctSeriesCount >= 2,
          `${heroId} (color_harmony) must genuinely mix >= 2 distinct series, got ${res.plan.score.distinctSeriesCount}`
        );
      }
    }
  }
});

test("Interactive Paperdoll Pinning preserves user-locked centerpiece(s) across re-rolls via AnchorRemixStylist", () => {
  const state = new CashShopState(CS_MANIFEST, createDefaultCashShopFactory(), "/staging/assets", STYLE_INDEX);
  state.setActiveHero("elsword");

  // Equip Nasod Lightsaber (productId 130892) and pin the costume_weapon slot
  const saberItem = state.items.find((it) => it.spec.productId === 130892);
  assert.ok(saberItem, "Nasod Lightsaber (130892) must exist in catalog");
  state.toggleFittingRoomProduct(saberItem.spec.productNo);
  assert.equal(state.togglePinSlot("costume_weapon"), true);
  assert.equal(state.isSlotPinned("costume_weapon"), true);

  // Rolling 3 consecutive times must ALWAYS preserve Nasod Lightsaber while styling matching Cyber/Regal pieces around it!
  for (let i = 0; i < 3; i++) {
    const res = state.applyRandomStyleForActiveHero(10 + i * 29);
    assert.equal(res.ok, true);
    assert.equal(res.plan?.strategyId, "anchor_remix");
    assert.equal(res.plan?.pinnedCount, 1);
    const wepSlot = res.summary.slots.find((s) => s.slot === "costume_weapon");
    assert.equal(wepSlot?.productNo, saberItem.spec.productNo, "Pinned Nasod Lightsaber must never be overwritten");
    assert.ok(res.summary.slots.length >= 5, "AnchorRemixStylist must build full outfit around pinned weapon");
    assert.ok((res.plan?.score.totalScore ?? 0) >= 80, `Pinned remix score should be >= 80%, got ${res.plan?.score.totalScore}`);
  }
});

test("Auto styling rotates strategies with anti-repeat memory and atomic Buy & Equip clears pins & look cleanly", () => {
  const state = new CashShopState(CS_MANIFEST, createDefaultCashShopFactory(), "/staging/assets", STYLE_INDEX);
  state.setActiveHero("elsword");
  state.setStyleMode("auto");

  const signatures = new Set();
  const seenStrategies = new Set();
  for (let i = 0; i < 8; i++) {
    const res = state.applyRandomStyleForActiveHero();
    assert.equal(res.ok, true);
    assert.ok(res.plan);
    signatures.add(res.plan.lookSignature);
    seenStrategies.add(res.plan.strategyId);
  }
  assert.ok(signatures.size >= 7, `Expected >= 7 distinct looks across 8 rolls, got ${signatures.size}`);
  assert.ok(seenStrategies.size >= 3);

  state.togglePinSlot("costume_weapon");
  const cost = state.getFittingRoomSummary().totalCost;
  const balBefore = state.balance;
  const buy = state.buyAndClaimFittingRoom();
  assert.equal(buy.ok, true);
  assert.equal(buy.totalCost, cost);
  assert.equal(state.balance, balBefore - cost);
  assert.equal(state.getPinnedSlots().length, 0);
  assert.equal(state.lastStyledLook, null);
});

test("Zenith v3 Look History Backtrack (◀/▶) restores exact prior & next looks cleanly", () => {
  const state = new CashShopState(CS_MANIFEST, createDefaultCashShopFactory(), "/staging/assets", STYLE_INDEX);
  state.setActiveHero("elsword");
  assert.equal(state.canStepLookHistory(-1), false);
  assert.equal(state.canStepLookHistory(1), false);

  const roll1 = state.applyRandomStyleForActiveHero(101);
  const roll2 = state.applyRandomStyleForActiveHero(202);
  const roll3 = state.applyRandomStyleForActiveHero(303);
  assert.equal(roll1.ok, true);
  assert.equal(roll2.ok, true);
  assert.equal(roll3.ok, true);
  assert.notEqual(roll1.plan?.lookSignature, roll2.plan?.lookSignature);
  assert.notEqual(roll2.plan?.lookSignature, roll3.plan?.lookSignature);

  assert.equal(state.getLookHistoryInfo().index, 2);
  assert.equal(state.getLookHistoryInfo().total, 3);
  assert.equal(state.canStepLookHistory(-1), true);
  assert.equal(state.canStepLookHistory(1), false);

  // Step backward to Roll 2
  const back1 = state.stepLookHistory(-1);
  assert.equal(back1.ok, true);
  assert.equal(back1.plan?.lookSignature, roll2.plan?.lookSignature);
  assert.deepEqual(
    back1.summary.slots.map((s) => s.productNo).sort((a, b) => a - b),
    roll2.summary.slots.map((s) => s.productNo).sort((a, b) => a - b)
  );

  // Step backward to Roll 1
  const back2 = state.stepLookHistory(-1);
  assert.equal(back2.ok, true);
  assert.equal(back2.plan?.lookSignature, roll1.plan?.lookSignature);
  assert.equal(state.canStepLookHistory(-1), false);
  assert.equal(state.canStepLookHistory(1), true);

  // Step forward back to Roll 2
  const fwd1 = state.stepLookHistory(1);
  assert.equal(fwd1.ok, true);
  assert.equal(fwd1.plan?.lookSignature, roll2.plan?.lookSignature);
});

test("Zenith v3 Directed Theme Focus & Color Mood filters steer outfits with high harmony", () => {
  const state = new CashShopState(CS_MANIFEST, createDefaultCashShopFactory(), "/staging/assets", STYLE_INDEX);
  state.setActiveHero("elsword");

  state.setStyleTheme("cyber");
  const cyberRes = state.applyRandomStyleForActiveHero(77);
  assert.equal(cyberRes.ok, true);
  assert.ok(cyberRes.plan);
  assert.ok(cyberRes.plan.score.totalScore >= 80, `Cyber theme focus harmony too low: ${cyberRes.plan.score.totalScore}`);
  assert.ok(
    cyberRes.plan.themeId === "cyber" || cyberRes.plan.pieces.some((p) => p.themes.includes("cyber")),
    `Expected cyber-aligned outfit, got theme '${cyberRes.plan.themeId}' (${cyberRes.plan.lookTitle})`
  );

  state.setStyleTheme(null);
  state.setColorMood("noir_gold");
  const noirRes = state.applyRandomStyleForActiveHero(88);
  assert.equal(noirRes.ok, true);
  assert.ok(noirRes.plan);
  assert.ok(noirRes.plan.score.totalScore >= 82, `Noir & Gold mood harmony too low: ${noirRes.plan.score.totalScore}`);
});

test("Zenith v3 Per-Item Exposure Cooldown eliminates accessory mode collapse on Elesis across 25 rolls", () => {
  const state = new CashShopState(CS_MANIFEST, createDefaultCashShopFactory(), "/staging/assets", STYLE_INDEX);
  state.setActiveHero("elesis");
  state.setStyleMode("auto");

  const backCounts = new Map();
  let backTotal = 0;
  for (let i = 0; i < 25; i++) {
    const res = state.applyRandomStyleForActiveHero(100 + i * 31);
    assert.equal(res.ok, true);
    assert.ok(res.plan);
    for (const p of res.plan.pieces) {
      if (res.plan.register !== "novelty_gag") {
        assert.notEqual(p.item.spec.name, "Mango the Macaw", "Novelty gag item must never leak onto non-novelty outfits");
      }
      if (p.slot === "back_acc") {
        backTotal++;
        backCounts.set(p.productId, (backCounts.get(p.productId) ?? 0) + 1);
      }
    }
  }
  const top3Sum = [...backCounts.values()]
    .sort((a, b) => b - a)
    .slice(0, 3)
    .reduce((acc, n) => acc + n, 0);
  const top3Pct = backTotal > 0 ? (top3Sum / backTotal) * 100 : 0;
  assert.ok(backCounts.size >= 10, `Expected >= 10 unique back accessories on Elesis across 25 rolls, got ${backCounts.size}`);
  assert.ok(top3Pct <= 45, `Accessory mode collapse regression: top-3 back concentration = ${top3Pct.toFixed(1)}% (must be <= 45%)`);
});

test("Zenith v6 8-Lane Scorching Spicy Toggle enforces ZERO scouter/mask/chef/hat-clip/drab leaks & broad multi-lane rotation across ALL 8 heroes", () => {
  for (const heroId of ALL_HEROES) {
    const state = new CashShopState(CS_MANIFEST, createDefaultCashShopFactory(), "/staging/assets", STYLE_INDEX);
    state.setActiveHero(heroId);
    assert.equal(state.spicyMode, false);
    assert.equal(state.toggleSpicyMode(), true);
    assert.equal(state.spicyMode, true);
    assert.equal(state.spicyHeat, "scorching");

    const spicyLooks = [];
    const seenLanes = new Set();
    for (let i = 0; i < 10; i++) {
      const res = state.applyRandomStyleForActiveHero(77 + i * 23);
      assert.equal(res.ok, true, `${heroId} Spicy roll ${i} must succeed`);
      assert.ok(res.plan);
      assert.equal(res.plan.spicyMode, true, `${heroId} Spicy roll ${i} must flag spicyMode=true`);
      assert.ok(
        res.plan.score.totalScore >= 78,
        `${heroId} Spicy harmony floor regression: ${res.plan.score.totalScore}% (${res.plan.lookTitle})`
      );
      assert.ok(
        res.plan.score.spiceAvg >= 58,
        `${heroId} Spicy allure floor too low: spiceAvg=${res.plan.score.spiceAvg} (${res.plan.lookTitle})`
      );
      const hair = res.plan.pieces.find((p) => p.slot === "costume_hair");
      const head = res.plan.pieces.find((p) => p.slot === "head_acc");
      if (hair && head) {
        assert.ok(
          scoreHairHeadClipGuard(hair, head) > -500,
          `${heroId} Hat-on-Hat 3D clip detected: '${hair.item.spec.name}' (${hair.hairKind}) + '${head.item.spec.name}' (${head.accVibe})`
        );
      }
      for (const p of res.plan.pieces) {
        assert.notEqual(p.register, "novelty_gag", `${heroId} Spicy look leaked novelty_gag '${p.item.spec.name}'`);
        assert.notEqual(p.subRole, "mask_gag", `${heroId} Spicy look leaked mask_gag '${p.item.spec.name}'`);
        assert.notEqual(p.subRole, "pet_mini", `${heroId} Spicy look leaked pet_mini '${p.item.spec.name}'`);
        assert.notEqual(p.accVibe, "cyber_visor", `${heroId} Spicy look leaked cyber_visor '${p.item.spec.name}'`);
        assert.notEqual(p.accVibe, "face_mask", `${heroId} Spicy look leaked face_mask '${p.item.spec.name}'`);
        assert.notEqual(p.accVibe, "chef_novelty", `${heroId} Spicy look leaked chef_novelty '${p.item.spec.name}'`);
        assert.ok(
          p.appealScore > 38,
          `${heroId} Spicy look leaked drab starter item '${p.item.spec.name}' (ap=${p.appealScore})`
        );
      }
      if (res.plan.spicyLaneId) seenLanes.add(res.plan.spicyLaneId);
      spicyLooks.push(res.plan);
    }

    assert.ok(
      spicyLooks.some((l) => l.strategyId === "spicy_allure"),
      `${heroId} Auto Spicy rotation must invoke spicy_allure`
    );
    if (["elsword", "aisha", "rena", "raven", "eve", "chung"].includes(heroId)) {
      assert.ok(
        seenLanes.size >= 4,
        `${heroId} Spicy auto rotation must explore >= 4 distinct allure lanes across 10 rolls, got [${[...seenLanes].join(", ")}]`
      );
    }

    // Verify focused Spicy Lane selection (Wild Huntress & Bikini Resort on Rena)
    if (heroId === "rena") {
      state.setSpicyLane("wild_huntress");
      const huntRes = state.applyRandomStyleForActiveHero(149);
      assert.equal(huntRes.ok, true);
      assert.equal(huntRes.plan?.spicyLaneId, "wild_huntress");

      state.setSpicyLane("bikini_resort");
      const swimRes = state.applyRandomStyleForActiveHero(131);
      assert.equal(swimRes.ok, true);
      assert.equal(swimRes.plan?.spicyLaneId, "bikini_resort");
    }

    assert.equal(state.toggleSpicyMode(), false);
    assert.equal(state.activeSpicyLane, "all");
  }
});
