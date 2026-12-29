/**
 * Pure, DOM-free Modern Gacha & 3D Dress-Up Boutique Cash Shop State Store (`CashShopState`).
 *
 * Uses `CashShopItemFactory` to instantiate every product archetype across all 8 heroes and manages:
 *   - K-Ching wallet balance (matching `elsword-rust` default sandbox wallet)
 *   - Hero Filter (`active` hero default, `all`, or any of the 8 heroes with portrait avatars)
 *   - Iconic Dress-Up Boutique Shelves (`featured`, `sets`, `weapon`, `hair`, `top`, `bottom`, `gloves`, `shoes`, `suit`, `acc`, `more`)
 *   - Gacha Rarity Tiers (`ssr`, `sr`, `r`, `n`) + Featured Spotlight Banner selection
 *   - Multi-Slot Mix-and-Match 3D Fitting Room (`tryOnInFittingRoom`, `removeFittingSlot`, `buyAndClaimFittingRoom`)
 *   - Fast pagination (24 large visual gacha cards/page), Shopping Cart, Wishlist, Direct Buy, Gifting, and Cash Locker
 */
import { resolveEquipSlot } from "../inventory/slotResolver.ts";
import { resolveCdnAssetUrl } from "../net/cdnAssetUrl.ts";
import {
  ACCESSORY_SLOT_IDS,
  EQUIP_SLOT_DEFS,
  getSlotLayer,
  isAccessorySlot,
  type AccessorySlotId,
  type EquipSlotId,
  type InventoryItem,
} from "../inventory/types.ts";
import type { CashShopItemFactory } from "./cashShopFactory.ts";
import { resolveSpecHeroId } from "./itemHandlers.ts";
import {
  createDefaultFashionStylistFactory,
  type FashionStylistFactory,
} from "./styling/fashionStylistFactory.ts";
import { buildHeroFashionPool } from "./styling/profileCatalog.ts";
import {
  FASHION_THEME_LABELS,
  type FashionColorFamily,
  type FashionColorMood,
  type FashionStyleIndex,
  type FashionStyleModeId,
  type FashionThemeId,
  type HeroFashionPool,
  type ItemStyleProfile,
  type SpicyFocusLane,
  type SpicyHeatLevel,
  type StyledLookPlan,
} from "./styling/types.ts";
import type {
  CashShopArchetype,
  CashShopBoutiquePillar,
  CashShopBoutiqueShelf,
  CashShopCartEntry,
  CashShopCatalogItem,
  CashShopCheckoutLineItem,
  CashShopClaimResult,
  CashShopDeliveredBagItem,
  CashShopDeliveryMode,
  CashShopFittingSlotEntry,
  CashShopHeroFilter,
  CashShopLockerEntry,
  CashShopMainTab,
  CashShopManifest,
  CashShopPurchasePlan,
  CashShopPurchaseResult,
  CashShopQuickFilter,
  CashShopRarityTier,
  CashShopRemasterManifest,
  CashShopServerLockerEntry,
  CashShopSortMode,
  CashShopViewMode,
} from "./types.ts";

export const CASHSHOP_TABS: readonly { id: CashShopMainTab; label: string }[] = [
  { id: "hot", label: "Hot" },
  { id: "fashion", label: "Fashion" },
  { id: "accessory", label: "Accessory" },
  { id: "package", label: "Packages" },
  { id: "setup", label: "Setup" },
  { id: "summon", label: "Pets & Mounts" },
];

export const BOUTIQUE_PILLARS: readonly {
  id: CashShopBoutiquePillar;
  icon: string;
  label: string;
}[] = [
  { id: "showcase", icon: "✦", label: "Showcase" },
  { id: "dressup", icon: "👗", label: "Dress-Up" },
  { id: "companions", icon: "🐾", label: "Pets & Mounts" },
];

export const COMPANION_SHELVES: readonly {
  id: Extract<CashShopBoutiqueShelf, "pets" | "mounts">;
  icon: string;
  label: string;
}[] = [
  { id: "pets", icon: "🐾", label: "Pets" },
  { id: "mounts", icon: "🐎", label: "Mounts" },
];

export const DRESSUP_SHELVES: readonly {
  id: CashShopBoutiqueShelf;
  icon: string;
  label: string;
}[] = [
  { id: "sets", icon: "👗", label: "Sets" },
  { id: "weapon", icon: "⚔", label: "Weapon" },
  { id: "hair", icon: "💇", label: "Hair" },
  { id: "top", icon: "🧥", label: "Top" },
  { id: "bottom", icon: "👖", label: "Bottom" },
  { id: "gloves", icon: "🧤", label: "Gloves" },
  { id: "shoes", icon: "👢", label: "Shoes" },
  { id: "suit", icon: "🎭", label: "Suit" },
  { id: "acc", icon: "💎", label: "Acc" },
];

export const BOUTIQUE_SHELVES: readonly {
  id: CashShopBoutiqueShelf;
  icon: string;
  label: string;
}[] = [
  { id: "featured", icon: "✨", label: "Featured" },
  { id: "sets", icon: "👗", label: "Sets" },
  { id: "weapon", icon: "⚔", label: "Weapon" },
  { id: "hair", icon: "💇", label: "Hair" },
  { id: "top", icon: "🧥", label: "Top" },
  { id: "bottom", icon: "👖", label: "Bottom" },
  { id: "gloves", icon: "🧤", label: "Gloves" },
  { id: "shoes", icon: "👢", label: "Shoes" },
  { id: "suit", icon: "🎭", label: "Suit" },
  { id: "acc", icon: "💎", label: "Acc" },
  { id: "more", icon: "🎁", label: "More" },
];

export const CASHSHOP_HERO_LABELS: Record<string, string> = {
  elsword: "Vael",
  aisha: "Lyra",
  rena: "Sylva",
  raven: "Kael",
  eve: "Seraph",
  chung: "Orin",
  ara: "Hana",
  elesis: "Astrid",
  all: "Universal",
};

export const CASHSHOP_HERO_ORDER: readonly Exclude<CashShopHeroFilter, "active" | "all">[] = [
  "elsword",
  "aisha",
  "rena",
  "raven",
  "eve",
  "chung",
  "ara",
  "elesis",
];

const SLOT_LABELS = new Map<EquipSlotId, string>(EQUIP_SLOT_DEFS.map((d) => [d.id, d.label]));

const BODY_PIECE_SLOTS: readonly EquipSlotId[] = [
  "costume_top",
  "costume_bottom",
  "costume_gloves",
  "costume_shoes",
];

export interface CashShopPageResult {
  items: CashShopCatalogItem[];
  total: number;
  page: number;
  totalPages: number;
}

interface InternalFittingEntry {
  slot: EquipSlotId;
  productNo: number;
  sourcePackageNo?: number;
  item: InventoryItem;
  name: string;
  iconUrl: string;
  price: number;
}

export interface FittingRoomSummary {
  slots: CashShopFittingSlotEntry[];
  uniqueProductNos: number[];
  totalCost: number;
  overlay: Partial<Record<EquipSlotId, InventoryItem>> | null;
}

export class CashShopState {
  public readonly manifest: CashShopManifest;
  public readonly baseUrl: string;
  public readonly items: CashShopCatalogItem[];
  public readonly byProductNo: Map<number, CashShopCatalogItem>;
  public readonly countsByArchetype: Record<CashShopArchetype, number>;

  public balance: number;
  public activeHeroId = "elsword";
  public heroFilter: CashShopHeroFilter = "active";
  public activeTab: CashShopMainTab = "hot";
  public activeSubCategory = 0; // 0 = All subcategories in active tab
  public activeAccSlotFilter: AccessorySlotId | "all" = "all";
  public activePillar: CashShopBoutiquePillar = "showcase";
  public activeShelf: CashShopBoutiqueShelf = "featured";
  public activeCompanionCategory: "All" | "Mascots" | "Mythic" | "Arcane" | "Event" = "All";
  public quickFilter: CashShopQuickFilter = "all";
  public searchQuery = "";
  public sortMode: CashShopSortMode = "featured";
  public viewMode: CashShopViewMode = "browse";
  public selectedProductNo: number;
  public page = 1;
  public readonly pageSize = 18;

  private cart: CashShopCartEntry[] = [];
  private wishlist = new Set<number>();
  private ownedProductNos = new Set<number>();
  private locker: CashShopLockerEntry[] = [];
  private fittingSlots = new Map<EquipSlotId, InternalFittingEntry>();
  private nextTransNo = 1001;
  private readonly stylistFactory: FashionStylistFactory;
  private fashionStyleIndex: FashionStyleIndex | null = null;
  private remasterIconMap = new Map<string, string>();
  private readonly heroFashionPools = new Map<string, HeroFashionPool>();
  private pinnedSlots = new Set<EquipSlotId>();
  private lookHistory: StyledLookPlan[] = [];
  private lookHistoryCursor = -1;
  public activeStyleMode: FashionStyleModeId = "auto";
  public activeStyleTheme: FashionThemeId | null = null;
  public activeColorMood: FashionColorMood = "any";
  public spicyMode = false;
  public spicyHeat: SpicyHeatLevel = "scorching";
  public activeSpicyLane: SpicyFocusLane = "all";
  public lastStyledLook: StyledLookPlan | null = null;

  constructor(
    manifest: CashShopManifest,
    factory: CashShopItemFactory,
    baseUrl = "/staging/assets",
    styleIndex: FashionStyleIndex | null = null,
    stylistFactory: FashionStylistFactory = createDefaultFashionStylistFactory()
  ) {
    this.manifest = manifest;
    this.baseUrl = baseUrl;
    this.fashionStyleIndex = styleIndex;
    this.stylistFactory = stylistFactory;
    const built = factory.createCatalog(manifest, baseUrl);
    // Filter strictly to verified 3D wearable Fashion, Accessories & Costume Packages (zero empty non-3D Try-On items!)
    this.items = built.items.filter((item) => {
      if (
        item.handler.archetype === "consumable" ||
        item.handler.archetype === "setup" ||
        item.spec.mainTab === "usable" ||
        item.spec.mainTab === "setup" ||
        item.spec.categoryNo === 62
      ) {
        return false;
      }
      if (item.spec.categoryNo === 51) {
        return Boolean(item.spec.packageItems?.some((c) => c.has3dMesh));
      }
      return Boolean(item.spec.has3dMesh);
    });
    this.byProductNo = new Map(this.items.map((item) => [item.spec.productNo, item]));
    const filteredCounts: Record<CashShopArchetype, number> = {
      costume: 0,
      accessory: 0,
      consumable: 0,
      setup: 0,
      package: 0,
      summon: 0,
    };
    for (const it of this.items) {
      filteredCounts[it.handler.archetype] += 1;
    }
    this.countsByArchetype = filteredCounts;
    this.balance = manifest.default_kching_balance || 100_000;
    const firstHot = this.queryVisibleItems()[0] ?? this.items[0];
    this.selectedProductNo = firstHot ? firstHot.spec.productNo : 0;
  }

  getEffectiveHeroFilter(): string {
    return this.heroFilter === "active" ? this.activeHeroId : this.heroFilter;
  }

  /**
   * Applies the visible-only Cash Shop icon remaster manifest (`cashshop_remaster_manifest.json`),
   * upgrading all visible products & package pieces to 192×192 Retina WebP icons while strictly
   * omitting all disabled items.
   */
  public applyRemasterManifest(remaster: CashShopRemasterManifest | null): void {
    this.remasterIconMap.clear();
    if (remaster?.icons) {
      for (const [origRel, remRel] of Object.entries(remaster.icons)) {
        if (origRel && remRel) {
          this.remasterIconMap.set(origRel, remRel);
        }
      }
    }
    for (const item of this.items) {
      const s = item.spec;
      if (s.categoryNo === 51 && (s.packageItems?.filter((c) => Boolean(c.icon)).length ?? 0) < 2) {
        item.iconUrl = this.resolvePackageBoxIconUrl(this.getItemRarityTier(item));
      } else {
        item.iconUrl = this.resolveIconUrl(s.icon);
      }
    }
  }

  public resolveIconUrl(relIconPath: string): string {
    const raw = (relIconPath || "").trim();
    if (!raw) return "";
    if (raw.startsWith("data:") || raw.startsWith("blob:")) return raw;

    // Normalize already-prefixed CDN or `/staging/assets/` icon URLs so remaster lookup
    // stays idempotent and NEVER produces double-prefixed `/v1/assets/https://.../v1/assets/...` 404s.
    let clean = raw;
    const baseClean = this.baseUrl.replace(/\/+$/, "");
    if (baseClean && clean.startsWith(`${baseClean}/`)) {
      clean = clean.slice(baseClean.length + 1);
    } else if (/^https?:\/\//i.test(clean)) {
      const assetsMarker = clean.indexOf("/v1/assets/");
      if (assetsMarker !== -1) {
        clean = clean.slice(assetsMarker + "/v1/assets/".length);
      } else {
        return clean;
      }
    }
    clean = clean.replace(/^\/+/, "").replace(/^staging\/assets\//, "");
    if (!clean) return "";
    const remastered = this.remasterIconMap.get(clean);
    if (remastered) {
      return `${baseClean}/${remastered.replace(/^\/+/, "")}`;
    }
    return `${baseClean}/${clean}`;
  }

  public resolvePackageBoxIconUrl(tier: CashShopRarityTier): string {
    if (tier === "ssr") return resolveCdnAssetUrl("/cashshop/pkg_ssr_couture_box.webp");
    if (tier === "sr") return resolveCdnAssetUrl("/cashshop/pkg_sr_wardrobe_case.webp");
    return resolveCdnAssetUrl("/cashshop/pkg_r_gift_coffer.webp");
  }

  public getRemasteredIconCount(): number {
    return this.remasterIconMap.size;
  }

  getItemHeroId(item: CashShopCatalogItem): string {
    return resolveSpecHeroId(item.spec.heroId, item.spec.unitType);
  }

  isItemCompatibleWithActiveHero(item: CashShopCatalogItem): boolean {
    const h = this.getItemHeroId(item);
    return h === "all" || h === this.activeHeroId;
  }

  /** Classifies items into modern Gacha visual rarity tiers (SSR Gold, SR Violet, R Azure, N Slate). */
  getItemRarityTier(item: CashShopCatalogItem): CashShopRarityTier {
    const s = item.spec;
    if (s.hasSpecialFx || item.handler.archetype === "package" || s.grade === "IG_UNIQUE") {
      return "ssr";
    }
    if (s.grade === "IG_ELITE" || s.categoryNo === 17) {
      return "sr";
    }
    if (
      s.grade === "IG_RARE" ||
      item.handler.archetype === "summon" ||
      item.handler.archetype === "costume" ||
      item.handler.archetype === "accessory"
    ) {
      return "r";
    }
    return "n";
  }

  /** Picks up to `limit` top SSR Costume Sets / FX Weapons for the Gacha Spotlight Carousel. */
  getSpotlightBanners(limit = 3): CashShopCatalogItem[] {
    const effHero = this.getEffectiveHeroFilter();
    const pool = this.items.filter((it) => {
      const h = this.getItemHeroId(it);
      if (effHero !== "all" && h !== effHero) return false;
      return Boolean(it.spec.has3dMesh) && (it.handler.archetype === "package" || Boolean(it.spec.hasSpecialFx));
    });
    pool.sort((a, b) => {
      const pkgDiff =
        Number(b.handler.archetype === "package") - Number(a.handler.archetype === "package");
      if (pkgDiff !== 0) return pkgDiff;
      const fxDiff = Number(Boolean(b.spec.hasSpecialFx)) - Number(Boolean(a.spec.hasSpecialFx));
      if (fxDiff !== 0) return fxDiff;
      return b.spec.packageItems.length - a.spec.packageItems.length || a.spec.productNo - b.spec.productNo;
    });
    const out: CashShopCatalogItem[] = [];
    const seenNames = new Set<string>();
    for (const it of pool) {
      const base = it.spec.name.replace(/\([^)]*\)/g, "").trim().toLowerCase();
      if (seenNames.has(base)) continue;
      seenNames.add(base);
      out.push(it);
      if (out.length >= limit) break;
    }
    return out.length > 0 ? out : this.queryVisibleItems().slice(0, 1);
  }

  /** Picks the active/filtered hero's signature Gacha Spotlight Banner item (Set or FX Glow weapon). */
  getFeaturedBannerItem(): CashShopCatalogItem | null {
    return this.getSpotlightBanners(1)[0] ?? null;
  }

  setQuickFilter(filter: CashShopQuickFilter): void {
    this.quickFilter = filter;
    this.page = 1;
    this.viewMode = "browse";
    const visible = this.queryVisibleItems();
    if (visible.length > 0 && !visible.some((i) => i.spec.productNo === this.selectedProductNo)) {
      this.selectedProductNo = visible[0].spec.productNo;
    }
  }

  getWishlistCount(): number {
    return this.wishlist.size;
  }

  /** Switches between the 3 Gacha Boutique pillars (Showcase / Dress-Up / Pets & Mounts). */
  setBoutiquePillar(pillar: CashShopBoutiquePillar): void {
    this.activePillar = pillar;
    this.quickFilter = "all";
    this.viewMode = "browse";
    this.page = 1;
    if (pillar === "showcase") {
      this.activeShelf = "featured";
      this.activeTab = "hot";
      this.activeSubCategory = 0;
      this.activeAccSlotFilter = "all";
    } else if (pillar === "dressup") {
      if (
        this.activeShelf === "featured" ||
        this.activeShelf === "more" ||
        this.activeShelf === "pets" ||
        this.activeShelf === "mounts"
      ) {
        this.activeShelf = "sets";
        this.activeTab = "package";
        this.activeSubCategory = 0;
        this.activeAccSlotFilter = "all";
      }
    } else if (pillar === "companions") {
      if (this.activeShelf !== "pets" && this.activeShelf !== "mounts") {
        this.activeShelf = "pets";
      }
      this.activeTab = "summon";
      this.activeSubCategory = this.activeShelf === "mounts" ? 63 : 61;
      this.activeAccSlotFilter = "all";
    }
    const visible = this.queryVisibleItems();
    if (visible.length > 0 && !visible.some((i) => i.spec.productNo === this.selectedProductNo)) {
      this.selectedProductNo = visible[0].spec.productNo;
    }
  }

  setCompanionCategoryFilter(cat: "All" | "Mascots" | "Mythic" | "Arcane" | "Event"): void {
    this.activePillar = "companions";
    this.activeShelf = "pets";
    this.activeTab = "summon";
    this.activeSubCategory = 61;
    this.activeCompanionCategory = cat;
    this.quickFilter = "all";
    this.viewMode = "browse";
    this.page = 1;
    const visible = this.queryVisibleItems();
    if (visible.length > 0 && !visible.some((i) => i.spec.productNo === this.selectedProductNo)) {
      this.selectedProductNo = visible[0].spec.productNo;
    }
  }

  /** Deep-links straight into the Item Mall's Pets & Mounts pillar and highlights a specific Pet or Mount. */
  focusCompanionProduct(kind: "pet" | "mount", companionId: string): CashShopCatalogItem | null {
    const match = this.items.find(
      (it) => it.spec.companionKind === kind && it.spec.companionId === companionId
    );
    this.searchQuery = "";
    this.quickFilter = "all";
    this.activeCompanionCategory = "All";
    this.viewMode = "browse";
    this.setBoutiqueShelf(kind === "mount" ? "mounts" : "pets");
    if (!match) return null;
    const visible = this.queryVisibleItems();
    const idx = visible.findIndex((it) => it.spec.productNo === match.spec.productNo);
    if (idx >= 0) {
      this.page = Math.floor(idx / this.pageSize) + 1;
    }
    this.selectedProductNo = match.spec.productNo;
    return match;
  }

  hasFittingInShelf(shelf: CashShopBoutiqueShelf): boolean {
    const slots = this.fittingSlots;
    switch (shelf) {
      case "weapon":
        return slots.has("costume_weapon") || slots.has("weapon");
      case "hair":
        return slots.has("costume_hair");
      case "top":
        return slots.has("costume_top") || slots.has("top");
      case "bottom":
        return slots.has("costume_bottom") || slots.has("bottom");
      case "gloves":
        return slots.has("costume_gloves") || slots.has("gloves");
      case "shoes":
        return slots.has("costume_shoes") || slots.has("shoes");
      case "suit":
        return slots.has("costume_suit");
      case "acc":
        return ACCESSORY_SLOT_IDS.some((id) => slots.has(id));
      case "sets":
        return (
          Array.from(slots.values()).some((e) => Boolean(e.sourcePackageNo)) ||
          (this.lastStyledLook !== null && slots.size >= 3)
        );
      default:
        return false;
    }
  }

  /** Attaches the real-pixel `fashion_style_index.json` payload and refreshes cached hero pools. */
  setFashionStyleIndex(index: FashionStyleIndex | null): void {
    this.fashionStyleIndex = index;
    this.heroFashionPools.clear();
  }

  getFashionStylistFactory(): FashionStylistFactory {
    return this.stylistFactory;
  }

  setStyleMode(mode: FashionStyleModeId): void {
    this.activeStyleMode = mode;
  }

  setStyleTheme(theme: FashionThemeId | null): void {
    this.activeStyleTheme = theme && theme in FASHION_THEME_LABELS ? theme : null;
  }

  setColorMood(mood: FashionColorMood): void {
    this.activeColorMood = mood;
  }

  setSpicyMode(enabled: boolean): void {
    this.spicyMode = Boolean(enabled);
    if (!this.spicyMode) {
      this.activeSpicyLane = "all";
    }
  }

  toggleSpicyMode(): boolean {
    this.spicyMode = !this.spicyMode;
    if (!this.spicyMode) {
      this.activeSpicyLane = "all";
    }
    return this.spicyMode;
  }

  setSpicyLane(lane: SpicyFocusLane): void {
    this.activeSpicyLane = lane;
    if (lane !== "all") {
      this.spicyMode = true;
    }
  }

  setSpicyHeat(heat: SpicyHeatLevel): void {
    this.spicyHeat = heat;
    this.spicyMode = true;
  }

  canStepLookHistory(delta: -1 | 1): boolean {
    const next = this.lookHistoryCursor + delta;
    return next >= 0 && next < this.lookHistory.length;
  }

  getLookHistoryInfo(): { index: number; total: number } {
    return { index: this.lookHistoryCursor, total: this.lookHistory.length };
  }

  /** Steps backward (`-1`) or forward (`+1`) through previously generated styled outfits without losing them! */
  stepLookHistory(delta: -1 | 1): {
    ok: boolean;
    plan: StyledLookPlan | null;
    summary: FittingRoomSummary;
  } {
    const next = this.lookHistoryCursor + delta;
    if (next < 0 || next >= this.lookHistory.length) {
      return { ok: false, plan: this.lastStyledLook, summary: this.getFittingRoomSummary() };
    }
    this.lookHistoryCursor = next;
    const plan = this.lookHistory[next];
    this.fittingSlots.clear();
    for (const pno of plan.productNos) {
      this.toggleFittingRoomProduct(pno);
    }
    this.selectedProductNo = plan.productNos[0] ?? this.selectedProductNo;
    this.lastStyledLook = plan;
    return { ok: true, plan, summary: this.getFittingRoomSummary() };
  }

  togglePinSlot(slot: EquipSlotId): boolean {
    if (!this.fittingSlots.has(slot)) {
      this.pinnedSlots.delete(slot);
      return false;
    }
    if (this.pinnedSlots.has(slot)) {
      this.pinnedSlots.delete(slot);
      return false;
    }
    this.pinnedSlots.add(slot);
    return true;
  }

  isSlotPinned(slot: EquipSlotId): boolean {
    return this.pinnedSlots.has(slot) && this.fittingSlots.has(slot);
  }

  getPinnedSlots(): EquipSlotId[] {
    return Array.from(this.pinnedSlots).filter((s) => this.fittingSlots.has(s));
  }

  clearPinnedSlots(): void {
    this.pinnedSlots.clear();
  }

  getHeroFashionPool(heroId = this.activeHeroId): HeroFashionPool {
    const key = heroId.trim().toLowerCase() || "elsword";
    let pool = this.heroFashionPools.get(key);
    if (!pool) {
      pool = buildHeroFashionPool(key, this.items, this.fashionStyleIndex);
      this.heroFashionPools.set(key, pool);
    }
    return pool;
  }

  /**
   * "Style Me!" 1-tap Fashion Showcase makeover powered by `FashionStylistFactory` (Zenith v2):
   * Runs Global Multi-Slot Beam Search with OKLab ΔE, 60-30-10 color discipline, and Silhouette
   * Register locking — preserving any user-pinned Paperdoll slot(s) automatically!
   */
  applyRandomStyleForActiveHero(
    seed?: number,
    options?: {
      mode?: FashionStyleModeId;
      preferredTheme?: FashionThemeId;
      preferredColor?: FashionColorFamily;
      preferredMood?: FashionColorMood;
      spicyMode?: boolean;
      spicyHeat?: SpicyHeatLevel;
      spicyLane?: SpicyFocusLane;
    }
  ): {
    ok: boolean;
    styledName: string;
    plan: StyledLookPlan | null;
    summary: FittingRoomSummary;
  } {
    const pool = this.getHeroFashionPool(this.activeHeroId);
    const reqMode = options?.mode ?? this.activeStyleMode;
    const rawTheme = options?.preferredTheme ?? this.activeStyleTheme ?? undefined;
    const reqTheme = rawTheme && rawTheme in FASHION_THEME_LABELS ? rawTheme : undefined;
    const reqMood = options?.preferredMood ?? this.activeColorMood;
    const reqSpicyLane = options?.spicyLane ?? this.activeSpicyLane;
    const reqSpicyHeat = options?.spicyHeat ?? this.spicyHeat;
    const reqSpicy = options?.spicyMode ?? (this.spicyMode || reqSpicyLane !== "all");

    const pinnedProfiles: ItemStyleProfile[] = [];
    for (const slot of this.getPinnedSlots()) {
      const ent = this.fittingSlots.get(slot);
      if (!ent) continue;
      const prof = pool.byProductNo.get(ent.productNo);
      if (prof) pinnedProfiles.push(prof);
    }
    if (pinnedProfiles.length === 0 && reqMode === "anchor_remix" && this.fittingSlots.size > 0) {
      const focalOrder: EquipSlotId[] = [
        "back_acc",
        "costume_weapon",
        "costume_top",
        "costume_suit",
        "head_acc",
        "costume_hair",
      ];
      for (const sl of focalOrder) {
        const ent = this.fittingSlots.get(sl);
        const prof = ent ? pool.byProductNo.get(ent.productNo) : undefined;
        if (prof) {
          pinnedProfiles.push(prof);
          break;
        }
      }
    }

    const plan = this.stylistFactory.generateStyledLook(pool, {
      mode: reqMode,
      seed,
      preferredTheme: reqTheme,
      preferredColor: options?.preferredColor,
      preferredMood: reqMood,
      spicyMode: reqSpicy,
      spicyHeat: reqSpicyHeat,
      spicyLane: reqSpicy ? reqSpicyLane : "all",
      pinnedPieces: pinnedProfiles,
    });

    this.fittingSlots.clear();
    this.lastStyledLook = null;

    if (plan && plan.productNos.length > 0) {
      for (const pno of plan.productNos) {
        this.toggleFittingRoomProduct(pno);
      }
      for (const sl of Array.from(this.pinnedSlots)) {
        if (!this.fittingSlots.has(sl)) this.pinnedSlots.delete(sl);
      }
      this.selectedProductNo = plan.productNos[0];
      this.lastStyledLook = plan;
      // Push to bounded Look History stack (supports instant Prev/Next backtrack!)
      if (this.lookHistoryCursor < this.lookHistory.length - 1) {
        this.lookHistory.splice(this.lookHistoryCursor + 1);
      }
      this.lookHistory.push(plan);
      if (this.lookHistory.length > 20) {
        this.lookHistory.shift();
      }
      this.lookHistoryCursor = this.lookHistory.length - 1;
      const summary = this.getFittingRoomSummary();
      return {
        ok: summary.slots.length > 0,
        styledName: `${plan.lookTitle} (${plan.score.totalScore}% Match)`,
        plan,
        summary,
      };
    }

    const fallbackPkg = this.items.find(
      (it) =>
        this.getItemHeroId(it) === this.activeHeroId &&
        it.handler.archetype === "package" &&
        it.spec.has3dMesh
    );
    if (fallbackPkg) {
      this.toggleFittingRoomProduct(fallbackPkg.spec.productNo);
      this.selectedProductNo = fallbackPkg.spec.productNo;
      const summary = this.getFittingRoomSummary();
      return { ok: summary.slots.length > 0, styledName: fallbackPkg.spec.name, plan: null, summary };
    }
    const summary = this.getFittingRoomSummary();
    return { ok: false, styledName: "Custom Outfit", plan: null, summary };
  }

  setActiveHero(heroId: string): void {
    const normalized = heroId.trim().toLowerCase() || "elsword";
    if (normalized !== this.activeHeroId) {
      this.fittingSlots.clear();
      this.pinnedSlots.clear();
      this.lookHistory = [];
      this.lookHistoryCursor = -1;
      this.lastStyledLook = null;
    }
    this.activeHeroId = normalized;
    this.page = 1;
    const visible = this.queryVisibleItems();
    if (visible.length > 0 && !visible.some((i) => i.spec.productNo === this.selectedProductNo)) {
      this.selectedProductNo = visible[0].spec.productNo;
    }
  }

  setHeroFilter(filter: CashShopHeroFilter): void {
    this.heroFilter = filter;
    this.page = 1;
    this.viewMode = "browse";
    const visible = this.queryVisibleItems();
    if (visible.length > 0 && !visible.some((i) => i.spec.productNo === this.selectedProductNo)) {
      this.selectedProductNo = visible[0].spec.productNo;
    }
  }

  /** Switches the iconic 1-tap Dress-Up Boutique shelf (maps cleanly onto canonical KOG tabs/subcats). */
  setBoutiqueShelf(shelf: CashShopBoutiqueShelf): void {
    this.activeShelf = shelf;
    this.activePillar =
      shelf === "featured"
        ? "showcase"
        : shelf === "pets" || shelf === "mounts" || shelf === "more"
          ? "companions"
          : "dressup";
    this.viewMode = "browse";
    this.page = 1;
    switch (shelf) {
      case "featured":
        this.activeTab = "hot";
        this.activeSubCategory = 0;
        break;
      case "sets":
        this.activeTab = "package";
        this.activeSubCategory = 0;
        break;
      case "weapon":
        this.activeTab = "fashion";
        this.activeSubCategory = 11;
        break;
      case "top":
        this.activeTab = "fashion";
        this.activeSubCategory = 12;
        break;
      case "bottom":
        this.activeTab = "fashion";
        this.activeSubCategory = 13;
        break;
      case "hair":
        this.activeTab = "fashion";
        this.activeSubCategory = 14;
        break;
      case "gloves":
        this.activeTab = "fashion";
        this.activeSubCategory = 15;
        break;
      case "shoes":
        this.activeTab = "fashion";
        this.activeSubCategory = 16;
        break;
      case "suit":
        this.activeTab = "fashion";
        this.activeSubCategory = 17;
        break;
      case "acc":
        this.activeTab = "accessory";
        this.activeSubCategory = 0;
        break;
      case "pets":
        this.activeTab = "summon";
        this.activeSubCategory = 61;
        this.activeAccSlotFilter = "all";
        break;
      case "mounts":
        this.activeTab = "summon";
        this.activeSubCategory = 63;
        this.activeAccSlotFilter = "all";
        break;
      case "more":
        this.activeTab = "summon";
        this.activeSubCategory = 0;
        this.activeAccSlotFilter = "all";
        break;
    }
    if (shelf !== "acc") {
      this.activeAccSlotFilter = "all";
    }
    const visible = this.queryVisibleItems();
    if (visible.length > 0 && !visible.some((i) => i.spec.productNo === this.selectedProductNo)) {
      this.selectedProductNo = visible[0].spec.productNo;
    }
  }

  setPage(nextPage: number): void {
    const total = this.queryVisibleItems().length;
    const totalPages = Math.max(1, Math.ceil(total / this.pageSize));
    this.page = Math.max(1, Math.min(totalPages, Math.floor(nextPage)));
  }

  getCountForHero(heroId: string): number {
    if (heroId === "all") return this.items.length;
    let count = 0;
    for (const item of this.items) {
      if (this.getItemHeroId(item) === heroId) count += 1;
    }
    return count;
  }

  getItem(productNo: number): CashShopCatalogItem | null {
    return this.byProductNo.get(productNo) ?? null;
  }

  getSelectedItem(): CashShopCatalogItem | null {
    return this.getItem(this.selectedProductNo) ?? this.queryVisibleItems()[0] ?? this.items[0] ?? null;
  }

  private matchesHeroFilter(item: CashShopCatalogItem): boolean {
    const eff = this.getEffectiveHeroFilter();
    if (eff === "all") return true;
    const itemHero = this.getItemHeroId(item);
    if (itemHero === eff) return true;
    if (itemHero === "all") {
      return item.spec.mainTab !== "fashion";
    }
    return false;
  }

  /** Resolves any catalog item to its canonical zero-collision EquipSlotId. */
  resolveCatalogItemSlot(item: CashShopCatalogItem): EquipSlotId | undefined {
    const s = item.spec;
    return resolveEquipSlot(
      s.equipPos || undefined,
      s.name,
      s.categoryLabel,
      s.mainTab === "fashion"
    );
  }

  /** Filters the Accessory shelf to a specific one of the 8 authentic KOG accessory sub-slots (or "all"). */
  setAccessorySlotFilter(slot: AccessorySlotId | "all"): void {
    this.activePillar = "dressup";
    this.activeShelf = "acc";
    this.activeTab = "accessory";
    this.activeSubCategory = 0;
    this.activeAccSlotFilter = slot;
    this.quickFilter = "all";
    this.viewMode = "browse";
    this.page = 1;
    const visible = this.queryVisibleItems();
    if (visible.length > 0 && !visible.some((i) => i.spec.productNo === this.selectedProductNo)) {
      this.selectedProductNo = visible[0].spec.productNo;
    }
  }

  /** Jumps directly from a Studio Accessory Dock socket into that exact accessory sub-slot shelf. */
  jumpToAccessorySlot(slot: AccessorySlotId): void {
    this.heroFilter = "active";
    this.searchQuery = "";
    this.setAccessorySlotFilter(slot);
  }

  /** Returns live counts per accessory sub-slot (8 slots) for the currently selected hero filter. */
  getAccessorySlotCounts(): { slot: AccessorySlotId; count: number; total: number }[] {
    const counts = new Map<AccessorySlotId, number>(ACCESSORY_SLOT_IDS.map((s) => [s, 0]));
    let total = 0;
    for (const item of this.items) {
      if (!this.matchesHeroFilter(item)) continue;
      if (item.spec.mainTab !== "accessory") continue;
      total += 1;
      const resolved = this.resolveCatalogItemSlot(item);
      if (isAccessorySlot(resolved)) {
        counts.set(resolved, (counts.get(resolved) ?? 0) + 1);
      }
    }
    return ACCESSORY_SLOT_IDS.map((slot) => ({
      slot,
      count: counts.get(slot) ?? 0,
      total,
    }));
  }

  getFittingAccessoryCount(): number {
    let cnt = 0;
    for (const slot of ACCESSORY_SLOT_IDS) {
      if (this.fittingSlots.has(slot)) cnt += 1;
    }
    return cnt;
  }

  clearFittingAccessories(): FittingRoomSummary {
    for (const slot of ACCESSORY_SLOT_IDS) {
      this.fittingSlots.delete(slot);
      this.pinnedSlots.delete(slot);
    }
    return this.getFittingRoomSummary();
  }

  getSubCategoriesForTab(tab: CashShopMainTab = this.activeTab): { categoryNo: number; label: string }[] {
    const map = new Map<number, string>();
    for (const item of this.items) {
      if (!this.matchesHeroFilter(item)) continue;
      if (tab === "hot" ? item.spec.isHot : item.spec.mainTab === tab) {
        if (!map.has(item.spec.categoryNo)) {
          map.set(item.spec.categoryNo, item.spec.categoryLabel);
        }
      }
    }
    return Array.from(map.entries())
      .sort((a, b) => a[0] - b[0])
      .map(([categoryNo, label]) => ({ categoryNo, label }));
  }

  queryVisibleItems(): CashShopCatalogItem[] {
    const q = this.searchQuery.trim().toLowerCase();
    const effHero = this.getEffectiveHeroFilter();
    let list = this.items.filter((item) => {
      if (!this.matchesHeroFilter(item)) return false;
      const s = item.spec;
      if (this.quickFilter === "wishlist") {
        if (!this.wishlist.has(s.productNo)) return false;
      } else if (this.quickFilter === "ssr") {
        if (this.getItemRarityTier(item) !== "ssr") return false;
      } else if (this.quickFilter === "fx") {
        if (!s.hasSpecialFx) return false;
      }
      if (q) {
        const heroLbl = (CASHSHOP_HERO_LABELS[this.getItemHeroId(item)] ?? "").toLowerCase();
        return (
          s.name.toLowerCase().includes(q) ||
          s.categoryLabel.toLowerCase().includes(q) ||
          s.description.toLowerCase().includes(q) ||
          heroLbl.includes(q)
        );
      }
      if (this.quickFilter === "wishlist") {
        return true;
      }
      if (this.activeShelf === "more") {
        return s.mainTab === "summon" || s.mainTab === "setup";
      }
      const matchesTab = this.activeTab === "hot" ? s.isHot : s.mainTab === this.activeTab;
      if (!matchesTab) return false;
      if (this.activeTab === "accessory" && this.activeAccSlotFilter !== "all") {
        if (this.resolveCatalogItemSlot(item) !== this.activeAccSlotFilter) return false;
      }
      if (this.activeSubCategory > 0 && s.categoryNo !== this.activeSubCategory) return false;
      if (
        this.activeTab === "summon" &&
        this.activeShelf === "pets" &&
        this.activeCompanionCategory !== "All" &&
        s.companionCategory !== this.activeCompanionCategory
      ) {
        return false;
      }
      return true;
    });

    list = [...list];
    if (this.sortMode === "price_asc") {
      list.sort((a, b) => a.spec.salePrice - b.spec.salePrice);
    } else if (this.sortMode === "price_desc") {
      list.sort((a, b) => b.spec.salePrice - a.spec.salePrice);
    } else if (this.sortMode === "name") {
      list.sort((a, b) => a.spec.name.localeCompare(b.spec.name));
    } else {
      list.sort((a, b) => {
        const aExact = effHero !== "all" && this.getItemHeroId(a) === effHero ? 1 : 0;
        const bExact = effHero !== "all" && this.getItemHeroId(b) === effHero ? 1 : 0;
        if (bExact !== aExact) return bExact - aExact;
        const fxDiff = Number(Boolean(b.spec.hasSpecialFx)) - Number(Boolean(a.spec.hasSpecialFx));
        if (fxDiff !== 0) return fxDiff;
        const pkgDiff =
          Number(b.handler.archetype === "package") - Number(a.handler.archetype === "package");
        if (this.activeTab === "hot" && pkgDiff !== 0) return pkgDiff;
        const hotDiff = Number(b.spec.isHot) - Number(a.spec.isHot);
        if (hotDiff !== 0) return hotDiff;
        const meshDiff = Number(Boolean(b.spec.has3dMesh)) - Number(Boolean(a.spec.has3dMesh));
        if (meshDiff !== 0) return meshDiff;
        return a.spec.productNo - b.spec.productNo;
      });
    }
    return list;
  }

  /** Returns a paginated slice of `queryVisibleItems()` so 5,800+ items stay 60 FPS on mobile & desktop. */
  queryPage(): CashShopPageResult {
    const all = this.queryVisibleItems();
    const total = all.length;
    const totalPages = Math.max(1, Math.ceil(total / this.pageSize));
    if (this.page > totalPages) this.page = totalPages;
    if (this.page < 1) this.page = 1;
    const start = (this.page - 1) * this.pageSize;
    return {
      items: all.slice(start, start + this.pageSize),
      total,
      page: this.page,
      totalPages,
    };
  }

  /** Builds a single-product 3D Try-On preview map (backwards-compatible helper). */
  buildPreviewOverlay(productNo: number): Partial<Record<EquipSlotId, InventoryItem>> | null {
    const item = this.getItem(productNo);
    if (!item) return null;
    if (!this.isItemCompatibleWithActiveHero(item)) return null;
    const arch = item.handler.archetype;
    if (arch !== "costume" && arch !== "accessory" && arch !== "package") return null;

    const delivered = item.handler.buildClaimDeliveries(item.spec, 1, this.baseUrl);
    const pkgMeshIds =
      item.spec.categoryNo === 51 && item.spec.packageItems
        ? new Set(item.spec.packageItems.filter((c) => c.has3dMesh).map((c) => c.item_id))
        : null;
    const preview: Partial<Record<EquipSlotId, InventoryItem>> = {};
    let count = 0;
    for (const d of delivered) {
      // Skip non-3D bonus items bundled inside costume packages (e.g. EXP Boost Medals) during 3D Try-On
      if (pkgMeshIds && d.productId !== undefined && !pkgMeshIds.has(d.productId)) continue;
      const slot = resolveEquipSlot(d.equipSlot, d.name, d.categoryLabel ?? "", Boolean(d.isCashAvatar));
      if (!slot) continue;
      const isCostumeSlot = getSlotLayer(slot) === "costume";
      preview[slot] = {
        id: d.id,
        productId: d.productId,
        tab: isCostumeSlot ? "costume" : d.tab,
        name: d.name,
        icon: d.icon,
        qty: 1,
        desc: d.desc,
        equipSlot: slot,
        isCashAvatar: isCostumeSlot,
        heroId: d.heroId,
        unitType: d.unitType,
      };
      count += 1;
    }
    return count > 0 ? preview : null;
  }

  // --- Multi-Slot Mix-and-Match 3D Fitting Room (Shining Nikki / Infinity Nikki Dress-Up Flow) ---

  isProductInFittingRoom(productNo: number): boolean {
    for (const e of this.fittingSlots.values()) {
      if (e.productNo === productNo || e.sourcePackageNo === productNo) return true;
    }
    return false;
  }

  /**
   * Toggles a compatible wearable product or complete Costume Package in the live multi-slot Fitting Room.
   * Preserves all non-conflicting slots so players can mix-and-match Hair + Top + Bottom + Weapon + Wings!
   */
  toggleFittingRoomProduct(productNo: number): {
    ok: boolean;
    action: "added" | "removed" | "blocked";
    reason?: string;
    summary: FittingRoomSummary;
  } {
    const item = this.getItem(productNo);
    if (!item) {
      return { ok: false, action: "blocked", reason: "Item not found.", summary: this.getFittingRoomSummary() };
    }
    if (!this.isItemCompatibleWithActiveHero(item)) {
      const targetName = CASHSHOP_HERO_LABELS[this.getItemHeroId(item)] ?? this.getItemHeroId(item);
      return {
        ok: false,
        action: "blocked",
        reason: `Switch to ${targetName} in Lobby to try on ${item.spec.name}.`,
        summary: this.getFittingRoomSummary(),
      };
    }

    // If this exact product/package is already worn in the Fitting Room, toggle it off!
    if (this.isProductInFittingRoom(productNo)) {
      for (const [slot, ent] of Array.from(this.fittingSlots.entries())) {
        if (ent.productNo === productNo || ent.sourcePackageNo === productNo) {
          this.fittingSlots.delete(slot);
        }
      }
      return { ok: true, action: "removed", summary: this.getFittingRoomSummary() };
    }

    const overlay = this.buildPreviewOverlay(productNo);
    if (!overlay) {
      return {
        ok: false,
        action: "blocked",
        reason: `${item.spec.name} is not a 3D wearable item.`,
        summary: this.getFittingRoomSummary(),
      };
    }

    const isPackage = item.handler.archetype === "package";
    const entries = Object.entries(overlay) as [EquipSlotId, InventoryItem][];
    const hasSuit = entries.some(([s]) => s === "costume_suit");
    const hasBodyPart = entries.some(([s]) => BODY_PIECE_SLOTS.includes(s));

    if (hasSuit) {
      for (const bs of BODY_PIECE_SLOTS) this.fittingSlots.delete(bs);
    } else if (hasBodyPart) {
      this.fittingSlots.delete("costume_suit");
    }

    for (const [slot, invItem] of entries) {
      this.fittingSlots.set(slot, {
        slot,
        productNo,
        sourcePackageNo: isPackage ? productNo : undefined,
        item: invItem,
        name: invItem.name,
        iconUrl: invItem.icon || item.iconUrl,
        price: item.spec.salePrice,
      });
    }
    return { ok: true, action: "added", summary: this.getFittingRoomSummary() };
  }

  removeFittingSlot(slot: EquipSlotId): FittingRoomSummary {
    this.fittingSlots.delete(slot);
    this.pinnedSlots.delete(slot);
    return this.getFittingRoomSummary();
  }

  clearFittingRoom(): FittingRoomSummary {
    this.fittingSlots.clear();
    this.pinnedSlots.clear();
    this.lastStyledLook = null;
    return this.getFittingRoomSummary();
  }

  getFittingRoomSummary(): FittingRoomSummary {
    const slots: CashShopFittingSlotEntry[] = [];
    const seenProducts = new Set<number>();
    const overlay: Partial<Record<EquipSlotId, InventoryItem>> = {};
    let totalCost = 0;

    for (const ent of this.fittingSlots.values()) {
      slots.push({
        slot: ent.slot,
        slotLabel: SLOT_LABELS.get(ent.slot) ?? ent.slot,
        productNo: ent.productNo,
        sourcePackageNo: ent.sourcePackageNo,
        name: ent.name,
        iconUrl: ent.iconUrl,
        price: ent.price,
      });
      overlay[ent.slot] = ent.item;
      const chargePno = ent.sourcePackageNo ?? ent.productNo;
      if (!seenProducts.has(chargePno)) {
        seenProducts.add(chargePno);
        const prod = this.getItem(chargePno);
        if (prod) totalCost += prod.spec.salePrice;
      }
    }

    return {
      slots,
      uniqueProductNos: Array.from(seenProducts),
      totalCost,
      overlay: slots.length > 0 ? overlay : null,
    };
  }

  private buildLineItem(item: CashShopCatalogItem, quantity: number): CashShopCheckoutLineItem {
    const qty = Math.max(1, Math.min(50, Math.floor(quantity)));
    return {
      item_id: String(item.spec.productId || item.spec.productNo),
      product_no: item.spec.productNo,
      product_id: item.spec.productId,
      name: item.spec.name,
      category_label: item.spec.categoryLabel,
      archetype: item.handler.archetype,
      hero_id: this.getItemHeroId(item),
      price_kc: item.spec.salePrice,
      quantity: qty,
    };
  }

  /** Pre-validates a single product purchase without mutating balance or locker. */
  buildSinglePurchasePlan(
    productNo: number,
    quantity = 1,
    deliveryMode: CashShopDeliveryMode = "equip",
    giftRecipient?: string
  ): CashShopPurchasePlan {
    const item = this.getItem(productNo);
    if (!item) {
      return {
        ok: false,
        reason: "Product not found in Cash Shop catalog.",
        totalCost: 0,
        lines: [],
        uniqueProductNos: [],
        deliveryMode,
      };
    }
    if (deliveryMode === "gift") {
      const trimmed = (giftRecipient ?? "").trim();
      if (!trimmed) {
        return {
          ok: false,
          reason: "Enter a recipient character name to send a gift.",
          totalCost: 0,
          lines: [],
          uniqueProductNos: [],
          deliveryMode,
        };
      }
      if (!item.spec.enableGift) {
        return {
          ok: false,
          reason: `${item.spec.name} cannot be gifted.`,
          totalCost: 0,
          lines: [],
          uniqueProductNos: [],
          deliveryMode,
        };
      }
    }
    const qty = deliveryMode === "gift" ? 1 : Math.max(1, Math.min(20, Math.floor(quantity)));
    const totalCost = item.spec.salePrice * qty;
    if (this.balance < totalCost) {
      return {
        ok: false,
        reason: `Insufficient K-Ching (need ${totalCost.toLocaleString()} KC, have ${this.balance.toLocaleString()} KC).`,
        totalCost,
        lines: [],
        uniqueProductNos: [],
        deliveryMode,
      };
    }
    return {
      ok: true,
      totalCost,
      lines: [this.buildLineItem(item, qty)],
      uniqueProductNos: [productNo],
      deliveryMode,
      giftRecipient: deliveryMode === "gift" ? (giftRecipient ?? "").trim() : undefined,
    };
  }

  /** Pre-validates an atomic Fitting Room Look purchase without mutating state. */
  buildFittingRoomPurchasePlan(): CashShopPurchasePlan {
    const summary = this.getFittingRoomSummary();
    if (summary.uniqueProductNos.length === 0) {
      return {
        ok: false,
        reason: "Try on at least one item in the Fitting Room first.",
        totalCost: 0,
        lines: [],
        uniqueProductNos: [],
        deliveryMode: "equip",
      };
    }
    const lines: CashShopCheckoutLineItem[] = [];
    let totalCost = 0;
    for (const pno of summary.uniqueProductNos) {
      const item = this.getItem(pno);
      if (!item) {
        return {
          ok: false,
          reason: `Product #${pno} is no longer available in the catalog.`,
          totalCost: 0,
          lines: [],
          uniqueProductNos: [],
          deliveryMode: "equip",
        };
      }
      lines.push(this.buildLineItem(item, 1));
      totalCost += item.spec.salePrice;
    }
    if (this.balance < totalCost) {
      return {
        ok: false,
        reason: `Insufficient K-Ching for full look (need ${totalCost.toLocaleString()} KC, have ${this.balance.toLocaleString()} KC).`,
        totalCost,
        lines: [],
        uniqueProductNos: [],
        deliveryMode: "equip",
      };
    }
    return {
      ok: true,
      totalCost,
      lines,
      uniqueProductNos: summary.uniqueProductNos,
      deliveryMode: "equip",
    };
  }

  /** Pre-validates an atomic Shopping Cart checkout without mutating state. */
  buildCartPurchasePlan(): CashShopPurchasePlan {
    const rows = this.getCart();
    if (rows.length === 0) {
      return {
        ok: false,
        reason: "Your Cash Shop cart is empty.",
        totalCost: 0,
        lines: [],
        uniqueProductNos: [],
        deliveryMode: "locker",
      };
    }
    const lines: CashShopCheckoutLineItem[] = [];
    const uniqueProductNos: number[] = [];
    let totalCost = 0;
    for (const row of rows) {
      lines.push(this.buildLineItem(row.item, row.entry.quantity));
      uniqueProductNos.push(row.item.spec.productNo);
      totalCost += row.item.spec.salePrice * row.entry.quantity;
    }
    if (this.balance < totalCost) {
      return {
        ok: false,
        reason: `Insufficient K-Ching for cart (need ${totalCost.toLocaleString()} KC, have ${this.balance.toLocaleString()} KC).`,
        totalCost,
        lines: [],
        uniqueProductNos: [],
        deliveryMode: "locker",
      };
    }
    return {
      ok: true,
      totalCost,
      lines,
      uniqueProductNos,
      deliveryMode: "locker",
    };
  }

  /** Atomically buys & claims every unique item/package currently styled in the live Fitting Room. */
  buyAndClaimFittingRoom(
    serverEntries?: CashShopServerLockerEntry[],
    opts?: { serverSettled?: boolean; authoritativeBalance?: number }
  ): {
    ok: boolean;
    reason?: string;
    totalCost?: number;
    productCount?: number;
    deliveredItems?: CashShopDeliveredBagItem[];
  } {
    const summary = this.getFittingRoomSummary();
    if (summary.uniqueProductNos.length === 0) {
      return { ok: false, reason: "Try on at least one item in the Fitting Room first." };
    }
    if (!opts?.serverSettled) {
      const plan = this.buildFittingRoomPurchasePlan();
      if (!plan.ok) {
        return { ok: false, reason: plan.reason };
      }
    }

    const delivered: CashShopDeliveredBagItem[] = [];
    let spent = 0;
    for (let i = 0; i < summary.uniqueProductNos.length; i += 1) {
      const pno = summary.uniqueProductNos[i];
      const serverMeta = serverEntries?.[i];
      const res = this.buyAndClaimNow(pno, 1, serverMeta, {
        serverSettled: opts?.serverSettled,
      });
      if (!res.ok || !res.deliveredItems) {
        return { ok: false, reason: res.reason ?? "Failed to claim fitting room item." };
      }
      delivered.push(...res.deliveredItems);
      spent += res.totalCost ?? 0;
    }
    if (opts?.serverSettled && typeof opts.authoritativeBalance === "number") {
      this.setBalance(opts.authoritativeBalance);
    }
    this.fittingSlots.clear();
    this.pinnedSlots.clear();
    this.lastStyledLook = null;
    return {
      ok: true,
      totalCost: spent,
      productCount: summary.uniqueProductNos.length,
      deliveredItems: delivered,
    };
  }

  setTab(tab: CashShopMainTab): void {
    this.activeTab = tab;
    this.activeSubCategory = 0;
    this.activePillar = tab === "hot" ? "showcase" : tab === "summon" ? "companions" : "dressup";
    this.activeShelf =
      tab === "hot"
        ? "featured"
        : tab === "package"
          ? "sets"
          : tab === "accessory"
            ? "acc"
            : tab === "summon"
              ? "pets"
              : tab === "fashion"
                ? "weapon"
                : "more";
    if (tab === "summon") {
      this.activeSubCategory = 0;
    }
    if (tab === "fashion") {
      this.activeSubCategory = 0;
      this.activeShelf = "featured"; // preserve full fashion tab when called directly
    }
    this.page = 1;
    this.viewMode = "browse";
    const visible = this.queryVisibleItems();
    if (visible.length > 0 && !visible.some((i) => i.spec.productNo === this.selectedProductNo)) {
      this.selectedProductNo = visible[0].spec.productNo;
    }
  }

  setSubCategory(catNo: number): void {
    this.activeSubCategory = catNo;
    this.page = 1;
    const visible = this.queryVisibleItems();
    if (visible.length > 0 && !visible.some((i) => i.spec.productNo === this.selectedProductNo)) {
      this.selectedProductNo = visible[0].spec.productNo;
    }
  }

  setSearchQuery(q: string): void {
    this.searchQuery = q;
    this.page = 1;
    this.viewMode = "browse";
  }

  toggleWishlist(productNo: number): boolean {
    if (this.wishlist.has(productNo)) {
      this.wishlist.delete(productNo);
      return false;
    }
    this.wishlist.add(productNo);
    return true;
  }

  isWishlisted(productNo: number): boolean {
    return this.wishlist.has(productNo);
  }

  isProductOwned(productNo: number): boolean {
    return this.ownedProductNos.has(productNo);
  }

  getOwnedProductCount(): number {
    return this.ownedProductNos.size;
  }

  markOwnedProductNos(nos: Iterable<number>): void {
    for (const n of nos) {
      if (Number.isInteger(n) && n > 0) this.ownedProductNos.add(n);
    }
  }

  getCart(): { entry: CashShopCartEntry; item: CashShopCatalogItem }[] {
    const out: { entry: CashShopCartEntry; item: CashShopCatalogItem }[] = [];
    for (const entry of this.cart) {
      const item = this.getItem(entry.productNo);
      if (item) out.push({ entry, item });
    }
    return out;
  }

  getCartCount(): number {
    return this.cart.reduce((sum, c) => sum + c.quantity, 0);
  }

  getCartTotal(): number {
    return this.getCart().reduce((sum, row) => sum + row.item.spec.salePrice * row.entry.quantity, 0);
  }

  addToCart(productNo: number, quantity = 1): boolean {
    if (!this.byProductNo.has(productNo) || quantity <= 0) return false;
    const existing = this.cart.find((c) => c.productNo === productNo);
    if (existing) {
      existing.quantity = Math.min(20, existing.quantity + quantity);
    } else {
      this.cart.push({ productNo, quantity: Math.min(20, quantity) });
    }
    return true;
  }

  updateCartQty(productNo: number, delta: number): void {
    const idx = this.cart.findIndex((c) => c.productNo === productNo);
    if (idx === -1) return;
    const next = this.cart[idx].quantity + delta;
    if (next <= 0) {
      this.cart.splice(idx, 1);
    } else {
      this.cart[idx].quantity = Math.min(20, next);
    }
  }

  removeFromCart(productNo: number): void {
    this.cart = this.cart.filter((c) => c.productNo !== productNo);
  }

  getLockerEntries(): CashShopLockerEntry[] {
    return [...this.locker];
  }

  getUnclaimedLockerCount(): number {
    return this.locker.filter((e) => !e.claimed).length;
  }

  private pushLockerEntry(
    item: CashShopCatalogItem,
    quantity: number,
    paidPrice: number,
    serverMeta?: CashShopServerLockerEntry
  ): CashShopLockerEntry {
    const transNo = this.nextTransNo++;
    const serverEntryId = serverMeta?.entry_id?.trim() || undefined;
    const entry: CashShopLockerEntry = {
      entryId: serverEntryId ?? `cs_ord_${transNo}`,
      serverEntryId,
      txId: serverMeta?.tx_id,
      transNo,
      productNo: item.spec.productNo,
      productId: item.spec.productId,
      name: item.spec.name,
      iconUrl: item.iconUrl,
      categoryLabel: item.spec.categoryLabel,
      archetype: item.handler.archetype,
      heroId: this.getItemHeroId(item),
      quantity,
      paidPrice,
      claimed: false,
      purchasedAt: serverMeta?.purchased_at ? Date.parse(serverMeta.purchased_at) || Date.now() : Date.now(),
    };
    this.locker.unshift(entry);
    this.ownedProductNos.add(item.spec.productNo);
    return entry;
  }

  /** Atomic direct purchase -> deducts K-Ching and places order into Cash Locker. */
  buyNow(
    productNo: number,
    quantity = 1,
    serverMeta?: CashShopServerLockerEntry,
    opts?: { serverSettled?: boolean; authoritativeBalance?: number }
  ): CashShopPurchaseResult {
    const item = this.getItem(productNo);
    if (!item) return { ok: false, reason: "Product not found in Cash Shop catalog." };
    const qty = Math.max(1, Math.min(20, Math.floor(quantity)));
    const totalCost = item.spec.salePrice * qty;
    if (!opts?.serverSettled) {
      if (this.balance < totalCost) {
        return {
          ok: false,
          reason: `Insufficient K-Ching (need ${totalCost.toLocaleString()} KC, have ${this.balance.toLocaleString()} KC).`,
        };
      }
      this.balance -= totalCost;
    } else if (typeof opts.authoritativeBalance === "number") {
      this.setBalance(opts.authoritativeBalance);
    } else {
      this.balance = Math.max(0, this.balance - totalCost);
    }
    const entry = this.pushLockerEntry(item, qty, totalCost, serverMeta);
    return {
      ok: true,
      totalCost,
      remainingBalance: this.balance,
      entries: [entry],
    };
  }

  /** Atomic 1-click Buy & Claim (records order in Cash Locker as claimed & returns delivered Bag items). */
  buyAndClaimNow(
    productNo: number,
    quantity = 1,
    serverMeta?: CashShopServerLockerEntry,
    opts?: { serverSettled?: boolean; authoritativeBalance?: number }
  ): CashShopClaimResult & { totalCost?: number } {
    const purchase = this.buyNow(productNo, quantity, serverMeta, opts);
    if (!purchase.ok || !purchase.entries?.[0]) {
      return { ok: false, reason: purchase.reason };
    }
    const claim = this.claimLockerEntry(purchase.entries[0].entryId);
    return { ...claim, totalCost: purchase.totalCost };
  }

  /** Atomic cart checkout -> deducts total K-Ching and moves all items to Cash Locker. */
  checkoutCart(
    serverEntries?: CashShopServerLockerEntry[],
    opts?: { serverSettled?: boolean; authoritativeBalance?: number }
  ): CashShopPurchaseResult {
    const rows = this.getCart();
    if (rows.length === 0) return { ok: false, reason: "Your Cash Shop cart is empty." };
    const totalCost = this.getCartTotal();
    if (!opts?.serverSettled) {
      if (this.balance < totalCost) {
        return {
          ok: false,
          reason: `Insufficient K-Ching for cart (need ${totalCost.toLocaleString()} KC, have ${this.balance.toLocaleString()} KC).`,
        };
      }
      this.balance -= totalCost;
    } else if (typeof opts.authoritativeBalance === "number") {
      this.setBalance(opts.authoritativeBalance);
    } else {
      this.balance = Math.max(0, this.balance - totalCost);
    }
    const created: CashShopLockerEntry[] = [];
    for (let i = 0; i < rows.length; i += 1) {
      const row = rows[i];
      created.push(
        this.pushLockerEntry(
          row.item,
          row.entry.quantity,
          row.item.spec.salePrice * row.entry.quantity,
          serverEntries?.[i]
        )
      );
    }
    this.cart = [];
    return {
      ok: true,
      totalCost,
      remainingBalance: this.balance,
      entries: created,
    };
  }

  /** Sends a gift to another adventurer (deducts K-Ching without adding to buyer's locker). */
  giftProduct(
    productNo: number,
    recipientName: string,
    opts?: { serverSettled?: boolean; authoritativeBalance?: number }
  ): CashShopPurchaseResult {
    const trimmed = recipientName.trim();
    if (!trimmed) return { ok: false, reason: "Enter a recipient character name to send a gift." };
    const item = this.getItem(productNo);
    if (!item) return { ok: false, reason: "Product not found." };
    if (!item.spec.enableGift) return { ok: false, reason: `${item.spec.name} cannot be gifted.` };
    const cost = item.spec.salePrice;
    if (!opts?.serverSettled) {
      if (this.balance < cost) {
        return {
          ok: false,
          reason: `Insufficient K-Ching to gift ${item.spec.name} (need ${cost.toLocaleString()} KC).`,
        };
      }
      this.balance -= cost;
    } else if (typeof opts.authoritativeBalance === "number") {
      this.setBalance(opts.authoritativeBalance);
    } else {
      this.balance = Math.max(0, this.balance - cost);
    }
    return {
      ok: true,
      totalCost: cost,
      remainingBalance: this.balance,
      entries: [],
    };
  }

  /** Claims a purchased Cash Locker item using its Factory handler to produce live Bag items. */
  claimLockerEntry(entryId: string): CashShopClaimResult {
    const entry = this.locker.find((e) => e.entryId === entryId);
    if (!entry) return { ok: false, reason: "Cash Locker entry not found." };
    if (entry.claimed) return { ok: false, reason: "Item has already been claimed to Bag." };
    const item = this.getItem(entry.productNo);
    if (!item) return { ok: false, reason: "Product definition missing from catalog." };

    const deliveredItems = item.handler.buildClaimDeliveries(item.spec, entry.quantity, this.baseUrl);
    entry.claimed = true;
    return {
      ok: true,
      entry,
      deliveredItems,
      summaryMessage:
        deliveredItems.length > 1
          ? `Unpacked ${entry.name} (${deliveredItems.length} items) into Item Bag!`
          : `Claimed ${entry.name} ×${entry.quantity} into Item Bag!`,
    };
  }

  claimAllLocker(): CashShopClaimResult[] {
    const results: CashShopClaimResult[] = [];
    for (const entry of this.locker) {
      if (!entry.claimed) {
        results.push(this.claimLockerEntry(entry.entryId));
      }
    }
    return results;
  }

  topUpKChing(amount = 10_000): number {
    this.balance += Math.max(0, Math.floor(amount));
    return this.balance;
  }

  setBalance(nextBalance: number): number {
    this.balance = Math.max(0, Math.floor(nextBalance));
    return this.balance;
  }

  /** Exports safe client-owned preferences for `PUT /v1/profile/state` (never financial fields). */
  exportCloudPreferences(): Record<string, unknown> {
    return {
      wishlist: Array.from(this.wishlist).slice(0, 200),
      lastHeroFilter: this.heroFilter,
      preferredStyleMode: this.activeStyleMode,
    };
  }

  /**
   * Hydrates authoritative wallet balance, wishlist, owned product IDs, and persisted Cash Locker
   * entries from `HEAV3NS-SERVER` (`profile.kching_balance` + `profile.cashshop_json`).
   */
  hydrateFromCloudProfile(
    kchingBalance: number | undefined,
    cashshopJson: Record<string, unknown> | null | undefined
  ): void {
    if (typeof kchingBalance === "number" && Number.isFinite(kchingBalance)) {
      this.setBalance(kchingBalance);
    }
    if (!cashshopJson || typeof cashshopJson !== "object") return;

    if (typeof kchingBalance !== "number" && typeof cashshopJson.walletKc === "number") {
      this.setBalance(cashshopJson.walletKc);
    }

    if (Array.isArray(cashshopJson.wishlist)) {
      this.wishlist.clear();
      for (const raw of cashshopJson.wishlist) {
        const n = Number(raw);
        if (Number.isInteger(n) && n > 0 && this.byProductNo.has(n)) {
          this.wishlist.add(n);
        }
      }
    }

    if (Array.isArray(cashshopJson.owned_product_nos)) {
      this.markOwnedProductNos(
        cashshopJson.owned_product_nos.map((v) => Number(v)).filter((n) => Number.isInteger(n) && n > 0)
      );
    }

    if (Array.isArray(cashshopJson.locker)) {
      const hydrated: CashShopLockerEntry[] = [];
      const seenIds = new Set<string>();
      for (const rawEntry of cashshopJson.locker) {
        if (!rawEntry || typeof rawEntry !== "object") continue;
        const r = rawEntry as CashShopServerLockerEntry;
        const entryId = String(r.entry_id || r.tx_id || "").trim();
        if (!entryId || seenIds.has(entryId)) continue;
        seenIds.add(entryId);

        const rawPno = Number(r.product_no || r.product_id || r.item_id || 0);
        const catalogItem =
          (Number.isInteger(rawPno) && rawPno > 0 ? this.getItem(rawPno) : null) ??
          this.items.find((it) => String(it.spec.productId) === String(r.item_id ?? "")) ??
          null;
        if (!catalogItem) continue;

        this.ownedProductNos.add(catalogItem.spec.productNo);
        const purchasedMs = r.purchased_at ? Date.parse(r.purchased_at) : Date.now();
        hydrated.push({
          entryId,
          serverEntryId: entryId,
          txId: r.tx_id,
          transNo: this.nextTransNo++,
          productNo: catalogItem.spec.productNo,
          productId: catalogItem.spec.productId,
          name: r.name || catalogItem.spec.name,
          iconUrl: catalogItem.iconUrl,
          categoryLabel: r.category_label || catalogItem.spec.categoryLabel,
          archetype: catalogItem.handler.archetype,
          heroId: r.hero_id || this.getItemHeroId(catalogItem),
          quantity: Math.max(1, Math.min(50, Math.floor(Number(r.quantity) || 1))),
          paidPrice: Math.max(0, Math.floor(Number(r.spent_kc ?? catalogItem.spec.salePrice))),
          claimed: Boolean(r.claimed),
          purchasedAt: Number.isFinite(purchasedMs) ? purchasedMs : Date.now(),
        });
      }
      // Show newest orders first, preserving any local-only unclaimed entries not yet on server
      hydrated.sort((a, b) => b.purchasedAt - a.purchasedAt);
      this.locker = hydrated;
    }
  }
}
