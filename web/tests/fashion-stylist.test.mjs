/**
 * Comprehensive Node unit tests for HEAV3NS-CLIENT's Zenith v2 Factory-Pattern Fashion Showcase Stylist:
 *   - Real-pixel `fashion_style_index.json` v2 integrity (OKLab palettes, 7 Silhouette Registers, KOG series)
 *   - Perceptual OKLab ΔE, 60-30-10 chromatic budget discipline & 7×7 Silhouette Register quarantine
 *   - Open/Closed `FashionStylistFactory` (5 default strategies + custom strategy extensibility)
 *   - All 8 heroes × all 5 concrete strategies (`curated_set`, `color_harmony`, `theme_editorial`, `animated_fx`, `anchor_remix`)
 *   - Interactive Paperdoll Slot Pinning (`📌`) preserving pinned centerpiece(s) across re-rolls
 *   - Anti-repeat `"auto"` rotation, Suit-vs-Body collision safety & atomic `buyAndClaimFittingRoom()` parity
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
  scoreColorPair,
  scoreRegisterPair,
  scoreThemePair,
} from "../src/cashshop/styling/colorTheory.ts";
import { createDefaultFashionStylistFactory } from "../src/cashshop/styling/fashionStylistFactory.ts";

const ASSETS_DIR = path.resolve(import.meta.dirname, "../../staging/assets");
const CS_MANIFEST = JSON.parse(fs.readFileSync(path.join(ASSETS_DIR, "cashshop_manifest.json"), "utf8"));
const STYLE_INDEX = JSON.parse(fs.readFileSync(path.join(ASSETS_DIR, "fashion_style_index.json"), "utf8"));
const ALL_HEROES = ["elsword", "aisha", "rena", "raven", "eve", "chung", "ara", "elesis"];

test("fashion_style_index.json v2 indexes OKLab palettes, 7 Silhouette Registers, and KOG series across 4,800+ 3D items", () => {
  assert.equal(STYLE_INDEX.schema_version, 2);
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

  // Verify iconic animated/FX pieces carry accurate OKLab triplets, registers, and namedSeries
  const cape = STYLE_INDEX.items["130646"];
  assert.ok(cape, "Officer's Cape (130646) must exist");
  assert.equal(cape.ns, "el_search_party_officer");
  assert.equal(cape.reg, "regal_armor");
  assert.equal(cape.sub, "cloak_cape");
  assert.equal(cape.an, 1);
  assert.equal(cape.ss, 1);
  assert.equal(cape.pl?.length, 3);
  assert.equal(cape.al?.length, 3);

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
});

test("FashionStylistFactory registers 5 default strategies and supports open/closed custom strategy overrides", () => {
  const factory = createDefaultFashionStylistFactory();
  assert.deepEqual(factory.getRegisteredStrategies().sort(), [
    "anchor_remix",
    "animated_fx",
    "color_harmony",
    "curated_set",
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
