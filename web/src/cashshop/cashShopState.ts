/**
 * Pure, DOM-free Cash Shop State Store (`CashShopState`).
 *
 * Uses `CashShopItemFactory` to instantiate every product archetype across all 8 heroes and manages:
 *   - K-Ching wallet balance (matching `elsword-rust` default sandbox wallet)
 *   - Hero Filter (`active` hero default, `all`, or any of the 8 heroes)
 *   - Category tabs, sub-category filters, search, sorting, and fast pagination (36 items/page)
 *   - Live 3D Try-On preview item resolution (single pieces & full Costume Packages)
 *   - Shopping Cart, Wishlist, Direct Buy, 1-Click Buy & Equip, Gifting, and Cash Locker
 */
import { resolveEquipSlot } from "../inventory/slotResolver.ts";
import { getSlotLayer, type EquipSlotId, type InventoryItem } from "../inventory/types.ts";
import type { CashShopItemFactory } from "./cashShopFactory.ts";
import { resolveSpecHeroId } from "./itemHandlers.ts";
import type {
  CashShopArchetype,
  CashShopCartEntry,
  CashShopCatalogItem,
  CashShopClaimResult,
  CashShopHeroFilter,
  CashShopLockerEntry,
  CashShopMainTab,
  CashShopManifest,
  CashShopPurchaseResult,
  CashShopSortMode,
  CashShopViewMode,
} from "./types.ts";

export const CASHSHOP_TABS: readonly { id: CashShopMainTab; label: string }[] = [
  { id: "hot", label: "Hot" },
  { id: "fashion", label: "Fashion" },
  { id: "accessory", label: "Accessory" },
  { id: "package", label: "Packages" },
  { id: "usable", label: "Usable" },
  { id: "setup", label: "Setup" },
  { id: "summon", label: "Pets & Mounts" },
];

export const CASHSHOP_HERO_LABELS: Record<string, string> = {
  elsword: "Elsword",
  aisha: "Aisha",
  rena: "Rena",
  raven: "Raven",
  eve: "Eve",
  chung: "Chung",
  ara: "Ara",
  elesis: "Elesis",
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

export interface CashShopPageResult {
  items: CashShopCatalogItem[];
  total: number;
  page: number;
  totalPages: number;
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
  public searchQuery = "";
  public sortMode: CashShopSortMode = "featured";
  public viewMode: CashShopViewMode = "browse";
  public selectedProductNo: number;
  public page = 1;
  public readonly pageSize = 36;

  private cart: CashShopCartEntry[] = [];
  private wishlist = new Set<number>();
  private locker: CashShopLockerEntry[] = [];
  private nextTransNo = 1001;

  constructor(
    manifest: CashShopManifest,
    factory: CashShopItemFactory,
    baseUrl = "/staging/assets"
  ) {
    this.manifest = manifest;
    this.baseUrl = baseUrl;
    const built = factory.createCatalog(manifest, baseUrl);
    this.items = built.items;
    this.byProductNo = built.byProductNo;
    this.countsByArchetype = built.countsByArchetype;
    this.balance = manifest.default_kching_balance || 100_000;
    const firstHot = this.queryVisibleItems()[0] ?? this.items[0];
    this.selectedProductNo = firstHot ? firstHot.spec.productNo : 0;
  }

  getEffectiveHeroFilter(): string {
    return this.heroFilter === "active" ? this.activeHeroId : this.heroFilter;
  }

  getItemHeroId(item: CashShopCatalogItem): string {
    return resolveSpecHeroId(item.spec.heroId, item.spec.unitType);
  }

  isItemCompatibleWithActiveHero(item: CashShopCatalogItem): boolean {
    const h = this.getItemHeroId(item);
    return h === "all" || h === this.activeHeroId;
  }

  setActiveHero(heroId: string): void {
    const normalized = heroId.trim().toLowerCase() || "elsword";
    this.activeHeroId = normalized;
    this.page = 1;
    const visible = this.queryVisibleItems();
    if (visible.length > 0 && !visible.some((i) => i.spec.productNo === this.selectedProductNo)) {
      this.selectedProductNo = visible[0].spec.productNo;
    }
  }

  setHeroFilter(filter: CashShopHeroFilter): void {
    this.heroFilter = filter;
    this.activeSubCategory = 0;
    this.page = 1;
    this.viewMode = "browse";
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
    // Universal ("all") items belong on every hero's Accessory, Usable, Setup, Summon & Hot tabs
    if (itemHero === "all") {
      return item.spec.mainTab !== "fashion";
    }
    return false;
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
      if (q) {
        const heroLbl = (CASHSHOP_HERO_LABELS[this.getItemHeroId(item)] ?? "").toLowerCase();
        return (
          s.name.toLowerCase().includes(q) ||
          s.categoryLabel.toLowerCase().includes(q) ||
          s.description.toLowerCase().includes(q) ||
          heroLbl.includes(q)
        );
      }
      const matchesTab = this.activeTab === "hot" ? s.isHot : s.mainTab === this.activeTab;
      if (!matchesTab) return false;
      if (this.activeSubCategory > 0 && s.categoryNo !== this.activeSubCategory) return false;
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
        // Prioritize active-hero exact items over universal items on Hot/Accessory tabs, then FX/Hot/3D!
        const aExact = effHero !== "all" && this.getItemHeroId(a) === effHero ? 1 : 0;
        const bExact = effHero !== "all" && this.getItemHeroId(b) === effHero ? 1 : 0;
        if (bExact !== aExact) return bExact - aExact;
        const fxDiff = Number(Boolean(b.spec.hasSpecialFx)) - Number(Boolean(a.spec.hasSpecialFx));
        if (fxDiff !== 0) return fxDiff;
        const hotDiff = Number(b.spec.isHot) - Number(a.spec.isHot);
        if (hotDiff !== 0) return hotDiff;
        const meshDiff = Number(Boolean(b.spec.has3dMesh)) - Number(Boolean(a.spec.has3dMesh));
        if (meshDiff !== 0) return meshDiff;
        return a.spec.productNo - b.spec.productNo;
      });
    }
    return list;
  }

  /** Returns a paginated slice of `queryVisibleItems()` so multi-thousand-item catalogs render at 60 FPS. */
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

  /** Builds a non-destructive 3D Try-On preview map for single wearables or complete Costume Packages. */
  buildPreviewOverlay(productNo: number): Partial<Record<EquipSlotId, InventoryItem>> | null {
    const item = this.getItem(productNo);
    if (!item) return null;
    if (!this.isItemCompatibleWithActiveHero(item)) return null;
    const arch = item.handler.archetype;
    if (arch !== "costume" && arch !== "accessory" && arch !== "package") return null;

    const delivered = item.handler.buildClaimDeliveries(item.spec, 1, this.baseUrl);
    const preview: Partial<Record<EquipSlotId, InventoryItem>> = {};
    let count = 0;
    for (const d of delivered) {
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

  setTab(tab: CashShopMainTab): void {
    this.activeTab = tab;
    this.activeSubCategory = 0;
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

  private pushLockerEntry(item: CashShopCatalogItem, quantity: number, paidPrice: number): CashShopLockerEntry {
    const transNo = this.nextTransNo++;
    const entry: CashShopLockerEntry = {
      entryId: `cs_ord_${transNo}`,
      transNo,
      productNo: item.spec.productNo,
      productId: item.spec.productId,
      name: item.spec.name,
      iconUrl: item.iconUrl,
      categoryLabel: item.spec.categoryLabel,
      archetype: item.handler.archetype,
      quantity,
      paidPrice,
      claimed: false,
      purchasedAt: Date.now(),
    };
    this.locker.unshift(entry);
    return entry;
  }

  /** Atomic direct purchase -> deducts K-Ching and places order into Cash Locker. */
  buyNow(productNo: number, quantity = 1): CashShopPurchaseResult {
    const item = this.getItem(productNo);
    if (!item) return { ok: false, reason: "Product not found in Cash Shop catalog." };
    const qty = Math.max(1, Math.min(20, Math.floor(quantity)));
    const totalCost = item.spec.salePrice * qty;
    if (this.balance < totalCost) {
      return {
        ok: false,
        reason: `Insufficient K-Ching (need ${totalCost.toLocaleString()} KC, have ${this.balance.toLocaleString()} KC).`,
      };
    }
    this.balance -= totalCost;
    const entry = this.pushLockerEntry(item, qty, totalCost);
    return {
      ok: true,
      totalCost,
      remainingBalance: this.balance,
      entries: [entry],
    };
  }

  /** Atomic 1-click Buy & Claim (records order in Cash Locker as claimed & returns delivered Bag items). */
  buyAndClaimNow(productNo: number, quantity = 1): CashShopClaimResult & { totalCost?: number } {
    const purchase = this.buyNow(productNo, quantity);
    if (!purchase.ok || !purchase.entries?.[0]) {
      return { ok: false, reason: purchase.reason };
    }
    const claim = this.claimLockerEntry(purchase.entries[0].entryId);
    return { ...claim, totalCost: purchase.totalCost };
  }

  /** Atomic cart checkout -> deducts total K-Ching and moves all items to Cash Locker. */
  checkoutCart(): CashShopPurchaseResult {
    const rows = this.getCart();
    if (rows.length === 0) return { ok: false, reason: "Your Cash Shop cart is empty." };
    const totalCost = this.getCartTotal();
    if (this.balance < totalCost) {
      return {
        ok: false,
        reason: `Insufficient K-Ching for cart (need ${totalCost.toLocaleString()} KC, have ${this.balance.toLocaleString()} KC).`,
      };
    }
    this.balance -= totalCost;
    const created: CashShopLockerEntry[] = [];
    for (const row of rows) {
      created.push(
        this.pushLockerEntry(row.item, row.entry.quantity, row.item.spec.salePrice * row.entry.quantity)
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
  giftProduct(productNo: number, recipientName: string): CashShopPurchaseResult {
    const trimmed = recipientName.trim();
    if (!trimmed) return { ok: false, reason: "Enter a recipient character name to send a gift." };
    const item = this.getItem(productNo);
    if (!item) return { ok: false, reason: "Product not found." };
    if (!item.spec.enableGift) return { ok: false, reason: `${item.spec.name} cannot be gifted.` };
    const cost = item.spec.salePrice;
    if (this.balance < cost) {
      return {
        ok: false,
        reason: `Insufficient K-Ching to gift ${item.spec.name} (need ${cost.toLocaleString()} KC).`,
      };
    }
    this.balance -= cost;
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
}
