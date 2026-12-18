/**
 * Runtime Fashion Style Profile Catalog & Per-Hero Indexer (`profileCatalog.ts` — Zenith v2).
 *
 * Hydrates every 3D wearable `CashShopCatalogItem` with perceptual OKLab coordinates,
 * Silhouette/Formality Register, Accessory Sub-Role, KOG `(seriesKey, variantKey)`,
 * named series link, aesthetic themes, and live animation/FX capabilities.
 */
import { resolveEquipSlot } from "../../inventory/slotResolver.ts";
import type { EquipSlotId } from "../../inventory/types.ts";
import { resolveSpecHeroId } from "../itemHandlers.ts";
import type { CashShopCatalogItem } from "../types.ts";
import { hexToOkLab } from "./colorTheory.ts";
import type {
  AccessorySubRole,
  AccessoryVibe,
  AllureArchetypeTag,
  CompactFashionStyleEntry,
  FashionColorFamily,
  FashionStyleIndex,
  FashionTemperature,
  FashionThemeId,
  HairKind,
  HeroFashionPool,
  ItemStyleProfile,
  SilhouetteRegister,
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
  [/\b(teal|cyan|aqua|turquoise|sky[\s-]*blue|azure|ice|frost|blue-green)\b/i, "azure"],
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
  ["royal_blood", /royal\s*blood/i],
  ["nasod_battle_suit", /nasod\s*battle/i],
  ["dragon_knight", /dragon\s*knight/i],
  ["diamond_yaksha", /diamond\s*yaksha|yaksha/i],
  ["evil_tracer", /evil\s*tracer/i],
  ["miracle_alchemist", /miracle\s*alchemist|alchemist/i],
  ["grace_fairy", /grace\s*fairy/i],
  ["wonderland", /wonderland/i],
  ["nasod_lightsaber", /nasod\s*(lightsaber|arithmetic|controller|core)/i],
  ["halloween_nightmare", /halloween|vampire|reaper|frankenstein|pumpkin/i],
  ["winter_holiday", /rudolph|santa|christmas|polar\s*bear/i],
  ["wedding_formal", /wedding|tuxedo|bride|groom|aristocrat|noble/i],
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

const NOVELTY_RE = /(fresh\s*fish|snowman\s*phoru|monster\s*mask|oba\s*trock|cat\s*on\s*my\s*head|carrot\s*on\s*a\s*stick|shark\s*tube|mini\s*palm|pumpkin|watermelon|ski\s*helmet|polar\s*bear|rudolph|santa|panda\s*doll|harvest\s*moon\s*rabbit|baby\s*phoru|easter\s*bunny)/i;
const BEACH_RE = /\b(beach|swim|summer\s*casual|summer\s*beach|surf|sandal|resort|sailor|sporty\s*beach)\b/i;
const CYBER_RE = /\b(nasod|cyber|mech|lightsaber|plasma|arithmetic|drone|battle\s*suit|steampunk|evil\s*tracer|visor)\b/i;
const ARMOR_RE = /\b(imperial\s*guard|officer|knight|paladin|dragon\s*knight|time\s*conqueror|henir|military|commander|armor|valkyrie|royal\s*blood)\b/i;
const FORMAL_RE = /\b(royal\s*servant|royal\s*maid|maid|servant|butler|aristocrat|noble|wedding|groom|bride|tuxedo|formal|academy|uniform|wonderland)\b/i;
const MYTHIC_RE = /\b(archangel|archdevil|angel|salvatore|solace|shadow\s*incubus|yaksha|grace\s*fairy|glacial|thanatos|wyvern|oriental|kimono|hanbok|ninja|samurai|vampire|reaper|gothic)\b/i;

function inferFallbackRegister(name: string, themes: readonly FashionThemeId[]): SilhouetteRegister {
  if (NOVELTY_RE.test(name)) return "novelty_gag";
  if (BEACH_RE.test(name)) return "casual_beach";
  if (CYBER_RE.test(name)) return "cyber_tech";
  if (ARMOR_RE.test(name)) return "regal_armor";
  if (FORMAL_RE.test(name)) return "formal_tailored";
  if (MYTHIC_RE.test(name)) return "fantasy_mythic";
  const t0 = themes[0] ?? "street";
  if (t0 === "cyber") return "cyber_tech";
  if (t0 === "royal") return "formal_tailored";
  if (t0 === "celestial" || t0 === "gothic" || t0 === "oriental") return "fantasy_mythic";
  if (t0 === "whimsical") return "novelty_gag";
  return "street_urban";
}

function inferFallbackSubRole(name: string, slot: EquipSlotId): AccessorySubRole {
  if (slot !== "head_acc" && slot !== "back_acc" && slot !== "arm_acc" && slot !== "ring") return "";
  if (NOVELTY_RE.test(name)) return "mask_gag";
  if (/mini-?me|\bmini\b|arithmetic\s*unit/i.test(name)) return "pet_mini";
  if (/\b(cape|cloak|mantle|scarf)\b/i.test(name)) return "cloak_cape";
  if (/\b(wing|wings|feather|booster)\b/i.test(name)) return "wings";
  if (/\b(halo|shade\s*of\s*the\s*sun|solace|aura|gloria)\b/i.test(name)) return "halo_aura";
  if (/\btail\b/i.test(name)) return "tail";
  if (/\b(glasses|sunglasses|monocle|eyepatch|visor)\b/i.test(name)) return "eyewear";
  if (/\b(crown|tiara|circlet|horn|headgear|hat|beret)\b/i.test(name)) return "headpiece";
  return "";
}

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
  const lab = hexToOkLab(primaryHex);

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

  const register = inferFallbackRegister(name, themes);
  const subRole = inferFallbackSubRole(name, slot);

  return {
    productNo: item.spec.productNo,
    productId: item.spec.productId,
    heroId,
    slot,
    item,
    primaryHex,
    accentHex: primaryHex,
    tertiaryHex: "",
    primaryLab: lab,
    accentLab: lab,
    primaryRatio: 0.7,
    hue,
    sat: hue >= 0 ? 55 : 8,
    light: 52,
    colorFamily,
    temperature,
    themes,
    register,
    subRole,
    bulkTier: 1,
    spanCm: 60,
    seriesKey: "",
    variantKey: "",
    namedSeries,
    hasAnimation: false,
    selfSkinned: false,
    hasSpecialFx: Boolean(item.spec.hasSpecialFx),
    appealScore: register === "novelty_gag" ? 14 : namedSeries ? 74 : 56,
    spiceScore: register === "novelty_gag" ? 0 : register === "casual_beach" ? 78 : 34,
    skinPct: 0,
    hairKind: "",
    allureTag: register === "casual_beach" ? "bikini_resort" : "",
    accVibe: "",
  };
}

function hydrateProfile(
  item: CashShopCatalogItem,
  heroId: string,
  slot: EquipSlotId,
  raw?: CompactFashionStyleEntry
): ItemStyleProfile {
  if (!raw) return inferFallbackProfile(item, heroId, slot);
  const themes: readonly FashionThemeId[] = raw.th.length > 0 ? raw.th : ["street"];
  const primaryLab = raw.pl ?? hexToOkLab(raw.p);
  const accentLab = raw.al ?? hexToOkLab(raw.a);
  const register = raw.reg ?? inferFallbackRegister(item.spec.name, themes);
  const subRole = raw.sub ?? inferFallbackSubRole(item.spec.name, slot);
  const allureTag: AllureArchetypeTag = raw.spg ?? (register === "casual_beach" ? "bikini_resort" : "");
  const accVibe: AccessoryVibe = raw.av ?? "";
  const hairKind: HairKind =
    slot === "costume_hair" && /\bpirate\s*(?:cosplay\s*)?hair\b/i.test(item.spec.name)
      ? "hat_hair"
      : raw.hk ?? "";
  const skinPct = typeof raw.skp === "number" ? raw.skp : 0;
  const appealScore =
    typeof raw.ap === "number"
      ? raw.ap
      : register === "novelty_gag"
      ? 14
      : raw.ns
      ? 76
      : 58;
  const spiceScore =
    typeof raw.sp2 === "number"
      ? raw.sp2
      : register === "novelty_gag"
      ? 0
      : register === "casual_beach"
      ? 78
      : 34;
  return {
    productNo: item.spec.productNo,
    productId: item.spec.productId,
    heroId,
    slot,
    item,
    primaryHex: raw.p,
    accentHex: raw.a,
    tertiaryHex: raw.t3 ?? "",
    primaryLab,
    accentLab,
    primaryRatio: raw.pr ?? 0.68,
    hue: raw.h,
    sat: raw.s,
    light: raw.l,
    colorFamily: raw.c,
    temperature: raw.t,
    themes,
    register,
    subRole,
    bulkTier: (raw.bk === 0 || raw.bk === 2 ? raw.bk : 1) as 0 | 1 | 2,
    spanCm: raw.sp ?? 60,
    seriesKey: raw.sk ?? "",
    variantKey: raw.vk ?? "",
    namedSeries: raw.ns ?? "",
    hasAnimation: Boolean(raw.an),
    selfSkinned: Boolean(raw.ss),
    hasSpecialFx: Boolean(raw.fx || item.spec.hasSpecialFx),
    appealScore,
    spiceScore,
    skinPct,
    hairKind,
    allureTag,
    accVibe,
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
  const byProductNo = new Map<number, ItemStyleProfile>();
  const packages: CashShopCatalogItem[] = [];
  const bySlotMut = new Map<EquipSlotId, ItemStyleProfile[]>();
  const bySeriesVarMut = new Map<string, ItemStyleProfile[]>();
  const byNamedMut = new Map<string, ItemStyleProfile[]>();
  const byThemeMut = new Map<FashionThemeId, ItemStyleProfile[]>();
  const byColorMut = new Map<FashionColorFamily, ItemStyleProfile[]>();
  const byRegMut = new Map<SilhouetteRegister, ItemStyleProfile[]>();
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
    byProductNo.set(profile.productNo, profile);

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

    const rList = byRegMut.get(profile.register);
    if (rList) rList.push(profile);
    else byRegMut.set(profile.register, [profile]);

    if (profile.hasAnimation || profile.hasSpecialFx) {
      animatedOrFx.push(profile);
    }
  }

  const spicyWearables = allWearables
    .filter((p) => p.register !== "novelty_gag" && p.subRole !== "mask_gag" && p.spiceScore >= 58)
    .sort((a, b) => b.spiceScore - a.spiceScore || b.appealScore - a.appealScore);

  return {
    heroId: normalizedHero,
    allWearables,
    byProductNo,
    packages,
    bySlot: bySlotMut,
    bySeriesVariant: bySeriesVarMut,
    byNamedSeries: byNamedMut,
    byTheme: byThemeMut,
    byColor: byColorMut,
    byRegister: byRegMut,
    animatedOrFx,
    spicyWearables,
  };
}
