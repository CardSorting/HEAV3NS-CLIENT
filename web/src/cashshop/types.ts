/**
 * Canonical domain types for HEAV3NS-CLIENT's Factory-Pattern Cash Shop system.
 * Mirrors KOG `KBillProductInfo` / `CashShopCategory.lua` and `elsword-rust` wire schema.
 */

export type CashShopMainTab =
  | "hot"
  | "fashion"
  | "accessory"
  | "usable"
  | "setup"
  | "package"
  | "summon";

export type CashShopBoutiquePillar = "showcase" | "dressup" | "companions";

export type CashShopBoutiqueShelf =
  | "featured"
  | "sets"
  | "weapon"
  | "hair"
  | "top"
  | "bottom"
  | "gloves"
  | "shoes"
  | "suit"
  | "acc"
  | "pets"
  | "mounts"
  | "more";

export type CashShopRarityTier = "ssr" | "sr" | "r" | "n";

export type CashShopQuickFilter = "all" | "ssr" | "fx" | "wishlist";

export interface CashShopFittingSlotEntry {
  slot: string;
  slotLabel: string;
  productNo: number;
  sourcePackageNo?: number;
  name: string;
  iconUrl: string;
  price: number;
}

export type CashShopArchetype =
  | "costume"
  | "accessory"
  | "consumable"
  | "setup"
  | "package"
  | "summon";

export type CashShopSortMode = "featured" | "price_asc" | "price_desc" | "name";
export type CashShopViewMode = "browse" | "cart" | "locker";

export type CashShopHeroFilter =
  | "active"
  | "all"
  | "elsword"
  | "aisha"
  | "rena"
  | "raven"
  | "eve"
  | "chung"
  | "ara"
  | "elesis";

export interface CashShopPackageComponent {
  item_id: number;
  name: string;
  equipPos?: string;
  unitType?: string;
  heroId?: string;
  icon?: string;
  has3dMesh?: boolean;
}

export interface CashShopProductSpec {
  productNo: number;
  productId: number;
  name: string;
  description: string;
  categoryNo: number;
  categoryLabel: string;
  mainTab: Exclude<CashShopMainTab, "hot">;
  salePrice: number;
  realPrice: number;
  period: number;
  quantity: number;
  isSale: boolean;
  isHot: boolean;
  isNew: boolean;
  enableGift: boolean;
  limitLevel: number;
  unitType: string;
  heroId?: string;
  equipPos: string;
  grade: string;
  has3dMesh?: boolean;
  hasSpecialFx?: boolean;
  icon: string;
  sourceImage: string;
  companionKind?: "pet" | "mount";
  companionId?: string;
  companionCategory?: string;
  packageItems: CashShopPackageComponent[];
}

export interface CashShopManifest {
  schema_version: number;
  default_kching_balance: number;
  total_production_products: number;
  total_production_packages: number;
  total_lua_prices: number;
  product_count: number;
  icon_count: number;
  by_hero_counts?: Record<string, number>;
  by_hero_3d_counts?: Record<string, number>;
  products: CashShopProductSpec[];
}

export type BagDeliveryTab = "consume" | "equip" | "material" | "quest" | "special";

export interface CashShopDeliveredBagItem {
  id: string;
  productId: number;
  tab: BagDeliveryTab;
  name: string;
  icon: string;
  qty: number;
  desc: string;
  hpRestore?: number;
  mpRestore?: number;
  fullRecovery?: boolean;
  cdSecs?: number;
  equipSlot?: string;
  isCashAvatar?: boolean;
  categoryLabel?: string;
  heroId?: string;
  unitType?: string;
  companionKind?: "pet" | "mount";
  companionId?: string;
}

/** Factory-constructed product behavior handler contract. */
export interface CashShopItemHandler {
  readonly archetype: CashShopArchetype;
  readonly badgeLabel: string;
  readonly deliveryHint: string;
  buildClaimDeliveries(
    spec: CashShopProductSpec,
    quantity: number,
    baseUrl: string
  ): CashShopDeliveredBagItem[];
}

/** Product instance materialized by `CashShopItemFactory`. */
export interface CashShopCatalogItem {
  readonly spec: CashShopProductSpec;
  readonly handler: CashShopItemHandler;
  iconUrl: string;
}

export interface CashShopRemasterManifest {
  schema_version: number;
  pipeline: string;
  target_size: number;
  total_manifest_products: number;
  visible_product_count: number;
  omitted_disabled_count: number;
  total_unique_visible_icons?: number;
  remastered_icon_count: number;
  completed_batches?: string[];
  missing_source_count?: number;
  studio_assets?: Record<string, string>;
  icons: Record<string, string>;
}

export interface CashShopCartEntry {
  productNo: number;
  quantity: number;
}

export interface CashShopLockerEntry {
  entryId: string;
  transNo: number;
  productNo: number;
  productId: number;
  name: string;
  iconUrl: string;
  categoryLabel: string;
  archetype: CashShopArchetype;
  quantity: number;
  paidPrice: number;
  claimed: boolean;
  purchasedAt: number;
}

export interface CashShopPurchaseResult {
  ok: boolean;
  reason?: string;
  totalCost?: number;
  remainingBalance?: number;
  entries?: CashShopLockerEntry[];
}

export interface CashShopClaimResult {
  ok: boolean;
  reason?: string;
  entry?: CashShopLockerEntry;
  deliveredItems?: CashShopDeliveredBagItem[];
  summaryMessage?: string;
}
