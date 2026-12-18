/**
 * Runtime Fashion Style Profile Catalog & Per-Hero Indexer (`profileCatalog.ts`).
 *
 * Hydrates every 3D wearable `CashShopCatalogItem` with its perceptual color palette,
 * KOG `(seriesKey, variantKey)`, named series link, aesthetic themes, and live animation/FX
 * capabilities from `fashion_style_index.json` (with deterministic name-based fallback so
 * offline / unit-test execution never degrades).
 */
import { resolveEquipSlot } from "../../inventory/slotResolver.ts";
import type { EquipSlotId } from "../../inventory/types.ts";
import { resolveSpecHeroId } from "../itemHandlers.ts";
import type { CashShopCatalogItem } from "../types.ts";
import type {
  CompactFashionStyleEntry,
  FashionColorFamily,
  FashionStyleIndex,
  FashionTemperature,
  FashionThemeId,
  HeroFashionPool,
  ItemStyleProfile,
} from "./types.ts";

const FALLBACK_COLOR_META: Record<FashionColorFamily, [FashionTemperature, string, number]> = {
  crimson: ["warm", "#c93842", 355],
  gold: ["warm", "#d9a441", 42],
  bronze: ["warm", "#8c5c3c", 26],
  rose: ["warm", "#df74a3", 332],
  emerald: ["cool", "#349468", 148],
  azure: ["cool", "#38a3c7", 195],
  cobalt: ["cool", "#3459b8", 224],
  violet: ["cool", "#7c4bc4", 272],
  obsidian: ["neutral", "#232533", -1],
  silver: ["neutral", "#9aa3b2", -1],
  ivory: ["neutral", "#ece9e2", -1],
};

const NAME_COLOR_PATTERNS: readonly [RegExp, FashionColorFamily][] = [
  [/\b(red|crimson|scarlet|ruby|blood|flame|fire|burgundy|wine)\b/i, "crimson"],
  [/\b(pink|rose|magenta|peach|coral|strawberry|sakura)\b/i, "rose"],
  [/\b(yellow|gold|golden|amber|sun|solar|blonde|orange)\b/i, "gold"],
  [/\b(brown|choco|coffee|khaki|bronze|copper|tan|beige)\b/i, "bronze"],
  [/\b(green|emerald|lime|mint|olive|forest|jade)\b/i, "emerald"],
  [/\b(teal|cyan|aqua|turquoise|sky\s*blue|azure|ice|frost|blue-green)\b/i, "azure"],
  [/\b(blue|cobalt|navy|sapphire|indigo|dark\s*blue|marine)\b/i, "cobalt"],
  [/\b(purple|violet|plum|lavender|amethyst|lilac)\b/i, "violet"],
  [/\b(black|dark|obsidian|shadow|ebony|noir|abyss)\b/i, "obsidian"],
  [/\b(white|ivory|snow|pearl|cream|pure|platinum)\b/i, "ivory"],
  [/\b(silver|gray|grey|steel|chrome|iron)\b/i, "silver"],
];

const NAMED_SERIES_PATTERNS: readonly [string, RegExp][] = [
  ["salvatore_solace", /salvatore\s+solace/i],
  ["el_search_party_officer", /el\s*search\s*party\s*officer|officer'?s/i],
  ["velder_imperial_guard", /velder\s*imperial\s*guard|imperial\s*guard/i],
  ["archangel", /arch\s*angel/i],
  ["archdevil", /arch\s*devil/i],
  ["shadow_incubus", /shadow\s*incubus|incubus/i],
  ["royal_maid", /royal\s*maid/i],
  ["royal_servant", /royal\s*servant|servant/i],
  ["nasod_battle_suit", /nasod\s*battle/i],
  ["dragon_knight", /dragon\s*knight/i],
  ["diamond_yaksha", /diamond\s*yaksha|yaksha/i],
  ["evil_tracer", /evil\s*tracer/i],
  ["miracle_alchemist", /miracle\s*alchemist/i],
  ["wonderland", /wonderland/i],
  ["nasod_lightsaber", /nasod\s*(lightsaber|arithmetic|controller|core)/i],
  ["halloween_nightmare", /halloween|vampire|reaper|frankenstein|pumpkin/i],
  ["winter_holiday", /rudolph|santa|christmas|polar\s*bear/i],
  ["wedding_formal", /wedding|tuxedo|bride|aristocrat|noble/i],
];

const THEME_PATTERNS: readonly [FashionThemeId, RegExp][] = [
  ["royal", /\b(royal|knight|officer|imperial|guard|noble|aristocrat|crown|cape|cloak|military|captain|servant|butler|tuxedo|formal|wedding)\b/i],
  ["celestial", /\b(angel|archangel|seraph|solace|salvatore|sun|solar|halo|wing|wings|holy|valkyrie|star|celestial|glacial|frost|aurora)\b/i],
  ["gothic", /\b(shadow|incubus|demon|devil|dark|vampire|reaper|gothic|abyss|evil|tracer|wyvern|dragon|bat|skull|nightmare|phantom|punk)\b/i],
  ["cyber", /\b(nasod|cyber|mech|lightsaber|plasma|tech|tron|neon|drone|core|arithmetic|future|visor|steampunk|alchemist)\b/i],
  ["street", /\b(street|casual|hoodie|denim|school|academy|uniform|idol|pop|rock|sport|sailor|glasses|headphone|summer|beach|swim|blazer|jacket)\b/i],
  ["oriental", /\b(yaksha|oriental|eastern|kimono|yukata|hanbok|ninja|samurai|shrine|fox|kitsune|lotus|sakura|phoenix|martial|lunar|dynasty)\b/i],
  ["whimsical", /\b(wonderland|maid|bunny|bear|panda|cat|kitty|rudolph|santa|halloween|pumpkin|witch|fairy|ribbon|lace|sweet|easter|pirate|tail)\b/i],
];

function inferFallbackProfile(
  item: CashShopCatalogItem,
  heroId: string,
  slot: EquipSlotId
): ItemStyleProfile {
  const name = item.spec.name;
  let colorFamily: FashionColorFamily = "silver";
  for (const [pat, fam] of NAME_COLOR_PATTERNS) {
    if (pat.test(name)) {
      colorFamily = fam;
      break;
    }
  }
  const [temperature, primaryHex, hue] = FALLBACK_COLOR_META[colorFamily];

  let namedSeries = "";
  for (const [slug, pat] of NAMED_SERIES_PATTERNS) {
    if (pat.test(name)) {
      namedSeries = slug;
      break;
    }
  }

  const themes: FashionThemeId[] = [];
  for (const [tid, pat] of THEME_PATTERNS) {
    if (pat.test(name)) {
      themes.push(tid);
      if (themes.length >= 2) break;
    }
  }
  if (themes.length === 0) {
    themes.push(colorFamily === "obsidian" ? "gothic" : colorFamily === "gold" || colorFamily === "ivory" ? "royal" : "street");
  }

  return {
    productNo: item.spec.productNo,
    productId: item.spec.productId,
    heroId,
    slot,
    item,
    primaryHex,
    accentHex: primaryHex,
    hue,
    sat: hue >= 0 ? 55 : 8,
    light: 52,
    colorFamily,
    temperature,
    themes,
    seriesKey: "",
    variantKey: "",
    namedSeries,
    hasAnimation: false,
    selfSkinned: false,
    hasSpecialFx: Boolean(item.spec.hasSpecialFx),
  };
}

function hydrateProfile(
  item: CashShopCatalogItem,
  heroId: string,
  slot: EquipSlotId,
  raw?: CompactFashionStyleEntry
): ItemStyleProfile {
  if (!raw) return inferFallbackProfile(item, heroId, slot);
  return {
    productNo: item.spec.productNo,
    productId: item.spec.productId,
    heroId,
    slot,
    item,
    primaryHex: raw.p,
    accentHex: raw.a,
    hue: raw.h,
    sat: raw.s,
    light: raw.l,
    colorFamily: raw.c,
    temperature: raw.t,
    themes: raw.th.length > 0 ? raw.th : ["street"],
    seriesKey: raw.sk ?? "",
    variantKey: raw.vk ?? "",
    namedSeries: raw.ns ?? "",
    hasAnimation: Boolean(raw.an),
    selfSkinned: Boolean(raw.ss),
    hasSpecialFx: Boolean(raw.fx || item.spec.hasSpecialFx),
  };
}

/** Builds a fast, immutable `HeroFashionPool` for `heroId` from catalog items & optional pixel index. */
export function buildHeroFashionPool(
  heroId: string,
  items: readonly CashShopCatalogItem[],
  styleIndex: FashionStyleIndex | null
): HeroFashionPool {
  const normalizedHero = heroId.trim().toLowerCase() || "elsword";
  const allWearables: ItemStyleProfile[] = [];
  const packages: CashShopCatalogItem[] = [];
  const bySlotMut = new Map<EquipSlotId, ItemStyleProfile[]>();
  const bySeriesVarMut = new Map<string, ItemStyleProfile[]>();
  const byNamedMut = new Map<string, ItemStyleProfile[]>();
  const byThemeMut = new Map<FashionThemeId, ItemStyleProfile[]>();
  const byColorMut = new Map<FashionColorFamily, ItemStyleProfile[]>();
  const animatedOrFx: ItemStyleProfile[] = [];

  for (const item of items) {
    if (!item.spec.has3dMesh) continue;
    const itemHero = resolveSpecHeroId(item.spec.heroId, item.spec.unitType);
    const compatible = itemHero === "all" || itemHero === normalizedHero;
    if (!compatible) continue;

    if (item.handler.archetype === "package") {
      if (itemHero === normalizedHero && item.spec.packageItems.length > 0) {
        packages.push(item);
      }
      continue;
    }

    if (item.handler.archetype !== "costume" && item.handler.archetype !== "accessory") {
      continue;
    }

    const slot = resolveEquipSlot(
      item.spec.equipPos,
      item.spec.name,
      item.spec.categoryLabel,
      item.handler.archetype === "costume"
    );
    if (!slot) continue;

    const raw = styleIndex?.items[String(item.spec.productId)];
    const profile = hydrateProfile(item, itemHero, slot, raw);
    allWearables.push(profile);

    const slotList = bySlotMut.get(slot);
    if (slotList) slotList.push(profile);
    else bySlotMut.set(slot, [profile]);

    if (profile.seriesKey) {
      const svKey = `${profile.seriesKey}|${profile.variantKey}`;
      const list = bySeriesVarMut.get(svKey);
      if (list) list.push(profile);
      else bySeriesVarMut.set(svKey, [profile]);
    }

    if (profile.namedSeries) {
      const list = byNamedMut.get(profile.namedSeries);
      if (list) list.push(profile);
      else byNamedMut.set(profile.namedSeries, [profile]);
    }

    for (const th of profile.themes) {
      const list = byThemeMut.get(th);
      if (list) list.push(profile);
      else byThemeMut.set(th, [profile]);
    }

    const cList = byColorMut.get(profile.colorFamily);
    if (cList) cList.push(profile);
    else byColorMut.set(profile.colorFamily, [profile]);

    if (profile.hasAnimation || profile.hasSpecialFx) {
      animatedOrFx.push(profile);
    }
  }

  return {
    heroId: normalizedHero,
    allWearables,
    packages,
    bySlot: bySlotMut,
    bySeriesVariant: bySeriesVarMut,
    byNamedSeries: byNamedMut,
    byTheme: byThemeMut,
    byColor: byColorMut,
    animatedOrFx,
  };
}
