/**
 * Comprehensive Node unit tests for HEAV3NS-CLIENT's Factory-Pattern Fashion Showcase Stylist:
 *   - Real-pixel `fashion_style_index.json` integrity (4,858+ items, KOG series + named series)
 *   - Perceptual color theory, circular hue harmony, neutral bridging & theme adjacency scoring
 *   - Open/Closed `FashionStylistFactory` registration & custom strategy extensibility
 *   - All 8 heroes × all 4 concrete strategies (`curated_set`, `color_harmony`, `theme_editorial`, `animated_fx`)
 *   - Anti-repeat `"auto"` rotation, Suit-vs-Body collision safety & `buyAndClaimFittingRoom()` parity
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { createDefaultCashShopFactory } from "../src/cashshop/cashShopFactory.ts";
import { CashShopState } from "../src/cashshop/cashShopState.ts";
import {
  circularHueDistance,
  scoreColorPair,
  scoreThemePair,
} from "../src/cashshop/styling/colorTheory.ts";
import { createDefaultFashionStylistFactory } from "../src/cashshop/styling/fashionStylistFactory.ts";

const ASSETS_DIR = path.resolve(import.meta.dirname, "../../staging/assets");
const CS_MANIFEST = JSON.parse(fs.readFileSync(path.join(ASSETS_DIR, "cashshop_manifest.json"), "utf8"));
const STYLE_INDEX = JSON.parse(fs.readFileSync(path.join(ASSETS_DIR, "fashion_style_index.json"), "utf8"));
const ALL_HEROES = ["elsword", "aisha", "rena", "raven", "eve", "chung", "ara", "elesis"];

test("fashion_style_index.json v1 indexes real-pixel palettes, KOG series, and named series across 4,800+ 3D items", () => {
  assert.equal(STYLE_INDEX.schema_version, 1);
  assert.ok(STYLE_INDEX.item_count >= 4500, `Expected >= 4500 styled items, got ${STYLE_INDEX.item_count}`);
  assert.ok(STYLE_INDEX.series_linked_count >= 4200, `Expected >= 4200 KOG series-linked items, got ${STYLE_INDEX.series_linked_count}`);
  assert.ok(STYLE_INDEX.named_series_count >= 1500, `Expected >= 1500 named-series items, got ${STYLE_INDEX.named_series_count}`);

  // Verify iconic animated/FX pieces carry accurate namedSeries, themes, and hex swatches
  const cape = STYLE_INDEX.items["130646"];
  assert.ok(cape, "Officer's Cape (130646) must exist in fashion_style_index.json");
  assert.equal(cape.ns, "el_search_party_officer");
  assert.equal(cape.an, 1);
  assert.equal(cape.ss, 1);
  assert.ok(cape.th.includes("royal"), `Expected royal theme on Officer's Cape, got ${cape.th}`);
  assert.match(cape.p, /^#[0-9a-f]{6}$/);

  const sunHalo = STYLE_INDEX.items["131835"];
  assert.ok(sunHalo, "Salvatore Solace - Shade of the Sun (131835) must exist");
  assert.equal(sunHalo.ns, "salvatore_solace");
  assert.equal(sunHalo.an, 1);
  assert.ok(sunHalo.th.includes("celestial"));

  const saber = STYLE_INDEX.items["130892"];
  assert.ok(saber, "Nasod Lightsaber (130892) must exist");
  assert.equal(saber.fx, 1);
  assert.ok(saber.th.includes("cyber"));
});

test("colorTheory enforces perceptual hue harmony, neutral bridging, and anti-clash theme adjacency", () => {
  assert.equal(circularHueDistance(10, 350), 20);
  assert.equal(circularHueDistance(0, 180), 180);
  assert.equal(circularHueDistance(-1, 120), -1);

  const crimson = { colorFamily: "crimson", hue: 355, sat: 78, light: 48, temperature: "warm" };
  const obsidian = { colorFamily: "obsidian", hue: -1, sat: 8, light: 16, temperature: "neutral" };
  const azure = { colorFamily: "azure", hue: 175, sat: 75, light: 50, temperature: "cool" };
  const muddyGreen = { colorFamily: "emerald", hue: 110, sat: 72, light: 45, temperature: "cool" };

  // Complementary pop rewards 180deg opposite over muddy mid-angle clash
  assert.ok(
    scoreColorPair(azure, crimson, "complementary") > scoreColorPair(muddyGreen, crimson, "complementary") + 20
  );
  // Royal contrast rewards Obsidian + Crimson/Gold pairing
  assert.ok(scoreColorPair(obsidian, crimson, "royal_contrast") >= 38);
  // Monochrome heavily penalizes discordant opposite hue
  assert.ok(scoreColorPair(muddyGreen, crimson, "monochrome") <= 10);

  // Cohesive vs jarring aesthetic themes
  assert.ok(scoreThemePair(["royal"], ["celestial"]) >= 24);
  assert.ok(scoreThemePair(["cyber"], ["whimsical"]) <= 10);
  assert.ok(scoreThemePair(["gothic"], ["whimsical"]) <= 10);
});

test("FashionStylistFactory registers 4 default strategies and supports open/closed custom strategy overrides", () => {
  const factory = createDefaultFashionStylistFactory();
  assert.deepEqual(factory.getRegisteredStrategies().sort(), [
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
        harmonyScheme: "royal_contrast",
        harmonyLabel: "Royal Contrast",
        colorFamily: first.colorFamily,
        swatches: [first.primaryHex],
        score: { totalScore: 99, colorScore: 40, themeScore: 30, pairScore: 20, completenessScore: 9 },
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

test("All 8 heroes × all 4 concrete styling strategies produce coordinated, high-harmony, zero-collision outfits", () => {
  const strategies = ["curated_set", "color_harmony", "theme_editorial", "animated_fx"];

  for (const heroId of ALL_HEROES) {
    const state = new CashShopState(CS_MANIFEST, createDefaultCashShopFactory(), "/staging/assets", STYLE_INDEX);
    state.setActiveHero(heroId);

    for (const mode of strategies) {
      const res = state.applyRandomStyleForActiveHero(42, { mode });
      assert.equal(res.ok, true, `${heroId} (${mode}) must generate a valid outfit`);
      assert.ok(res.plan, `${heroId} (${mode}) must return a StyledLookPlan`);
      assert.ok(res.summary.slots.length >= 2, `${heroId} (${mode}) must equip >= 2 slots, got ${res.summary.slots.length}`);
      assert.ok(res.plan.swatches.length >= 1 && res.plan.swatches.length <= 4, `${heroId} (${mode}) must produce 1..4 swatches`);
      assert.ok(
        res.plan.score.totalScore >= 68,
        `${heroId} (${mode}) harmony score too low: ${res.plan.score.totalScore}% (${res.plan.lookTitle})`
      );

      // Verify ZERO Suit-vs-Body-Piece slot collisions
      const slotSet = new Set(res.summary.slots.map((s) => s.slot));
      if (slotSet.has("costume_suit")) {
        for (const bodySlot of ["costume_top", "costume_bottom", "costume_gloves", "costume_shoes"]) {
          assert.equal(slotSet.has(bodySlot), false, `${heroId} (${mode}) must not collide Suit with ${bodySlot}`);
        }
      }

      // Verify 100% hero compatibility on every chosen piece
      for (const piece of res.plan.pieces) {
        assert.ok(
          piece.heroId === "all" || piece.heroId === heroId,
          `${heroId} (${mode}) selected incompatible piece for hero '${piece.heroId}': ${piece.item.spec.name}`
        );
      }

      // Animated FX strategy must always include at least 1 live animated or special-FX centerpiece
      if (mode === "animated_fx") {
        assert.ok(
          res.plan.pieces.some((p) => p.hasAnimation || p.hasSpecialFx),
          `${heroId} (animated_fx) must include an animated or special-FX centerpiece`
        );
      }
    }
  }
});

test("Auto styling rotates strategies with anti-repeat memory and supports atomic Buy & Equip checkout", () => {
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
  assert.ok(seenStrategies.size >= 3, `Expected auto mode to rotate >= 3 strategies, saw ${Array.from(seenStrategies).join(",")}`);
  assert.ok(state.lastStyledLook !== null);

  // Atomic Buy & Equip checkout clears Fitting Room & lastStyledLook cleanly
  const cost = state.getFittingRoomSummary().totalCost;
  const balBefore = state.balance;
  const buy = state.buyAndClaimFittingRoom();
  assert.equal(buy.ok, true);
  assert.equal(buy.totalCost, cost);
  assert.equal(state.balance, balBefore - cost);
  assert.equal(state.getFittingRoomSummary().slots.length, 0);
});
