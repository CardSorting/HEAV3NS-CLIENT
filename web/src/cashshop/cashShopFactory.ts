/**
 * Modular Cash Shop Item Factory (`CashShopItemFactory`).
 *
 * Maps every authentic KOG `CashShopCategory.lua` category ID (11..63) — plus optional
 * per-product overrides — to its concrete `CashShopItemHandler` archetype and instantiates
 * validated `CashShopCatalogItem` records from `cashshop_manifest.json`.
 */
import {
  AccessoryItemHandler,
  ConsumableItemHandler,
  CostumeItemHandler,
  PackageBundleHandler,
  SetupItemHandler,
  SummonItemHandler,
} from "./itemHandlers.ts";
import type {
  CashShopArchetype,
  CashShopCatalogItem,
  CashShopItemHandler,
  CashShopManifest,
  CashShopProductSpec,
} from "./types";

export type CashShopHandlerCreator = () => CashShopItemHandler;

export class CashShopItemFactory {
  private readonly categoryCreators = new Map<number, CashShopHandlerCreator>();
  private readonly productOverrides = new Map<number, CashShopHandlerCreator>();
  private readonly fallbackCreator: CashShopHandlerCreator = () => new ConsumableItemHandler();

  constructor() {
    this.registerDefaultArchetypes();
  }

  private registerDefaultArchetypes(): void {
    // Fashion / Avatar Costumes (11..17)
    for (const cat of [11, 12, 13, 14, 15, 16, 17]) {
      this.registerCategory(cat, () => new CostumeItemHandler());
    }
    // Accessories (21..27)
    for (const cat of [21, 22, 23, 24, 25, 26, 27]) {
      this.registerCategory(cat, () => new AccessoryItemHandler());
    }
    // Usables / Recovery / Premium Cubes / Reset Scrolls (31..34)
    for (const cat of [31, 32, 33, 34]) {
      this.registerCategory(cat, () => new ConsumableItemHandler());
    }
    // Setup / Skill Slot B / Inventory & Bank Slots (41..43)
    for (const cat of [41, 42, 43]) {
      this.registerCategory(cat, () => new SetupItemHandler());
    }
    // Costume & Item Packages (51)
    this.registerCategory(51, () => new PackageBundleHandler());
    // Pets, Pet Consumables, Mounts (61..63)
    for (const cat of [61, 62, 63]) {
      this.registerCategory(cat, () => new SummonItemHandler());
    }
  }

  registerCategory(categoryNo: number, creator: CashShopHandlerCreator): this {
    this.categoryCreators.set(categoryNo, creator);
    return this;
  }

  registerProductOverride(productId: number, creator: CashShopHandlerCreator): this {
    this.productOverrides.set(productId, creator);
    return this;
  }

  getRegisteredCategories(): number[] {
    return Array.from(this.categoryCreators.keys()).sort((a, b) => a - b);
  }

  /** Instantiates a single Cash Shop product with its concrete archetype handler. */
  createProduct(spec: CashShopProductSpec, baseUrl = "/staging/assets"): CashShopCatalogItem {
    const creator =
      this.productOverrides.get(spec.productId) ??
      this.categoryCreators.get(spec.categoryNo) ??
      this.fallbackCreator;
    const handler = creator();
    return {
      spec,
      handler,
      iconUrl: `${baseUrl}/${spec.icon}`,
    };
  }

  /** Instantiates the entire manifest catalog through the Factory and indexes by productNo. */
  createCatalog(
    manifest: CashShopManifest,
    baseUrl = "/staging/assets"
  ): {
    items: CashShopCatalogItem[];
    byProductNo: Map<number, CashShopCatalogItem>;
    countsByArchetype: Record<CashShopArchetype, number>;
  } {
    const items: CashShopCatalogItem[] = [];
    const byProductNo = new Map<number, CashShopCatalogItem>();
    const countsByArchetype: Record<CashShopArchetype, number> = {
      costume: 0,
      accessory: 0,
      consumable: 0,
      setup: 0,
      package: 0,
      summon: 0,
    };

    for (const spec of manifest.products) {
      if (byProductNo.has(spec.productNo)) continue;
      const item = this.createProduct(spec, baseUrl);
      items.push(item);
      byProductNo.set(spec.productNo, item);
      countsByArchetype[item.handler.archetype] += 1;
    }

    return { items, byProductNo, countsByArchetype };
  }
}

export function createDefaultCashShopFactory(): CashShopItemFactory {
  return new CashShopItemFactory();
}
