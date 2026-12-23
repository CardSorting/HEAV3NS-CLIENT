/**
 * Cross-Platform Native Mobile Packaging & IAP Bridge (`iapBridge.ts`).
 *
 * Bridges Capacitor 7 native plugins on iOS (StoreKit 2 Swift `HeavensBilling`) and Android
 * (Google Play Billing v7 Kotlin `HeavensBilling`), while providing a strict web-only sandbox
 * fallback in browser dev environments (zero external checkout links on iOS/Android for Apple 3.1.1).
 *
 * Also handles native haptics, Keychain/EncryptedSharedPreferences token hydration, and
 * background/foreground WebGL2 lifecycle callbacks.
 */
import type {
  IapCatalogProduct,
  IapRestoreReceipt,
  IapRestoreResult,
  IapVerifyResult,
  OnlineServiceClient,
} from "./onlineServiceClient.ts";

export type MobilePlatformKind = "ios" | "android" | "web";

export interface LocalizedStoreProduct {
  productId: string;
  displayPrice: string;
  currencyCode?: string;
}

interface NativeBillingPlugin {
  fetchProducts(args: { productIds: string[] }): Promise<{ products: LocalizedStoreProduct[] }>;
  purchase(args: {
    productId: string;
    appAccountToken?: string;
    obfuscatedAccountId?: string;
  }): Promise<{
    platform: "apple" | "google";
    status?: "purchased" | "pending" | "cancelled" | "failed";
    productId: string;
    transactionId?: string;
    signedTransactionInfo?: string;
    purchaseToken?: string;
    orderId?: string;
    packageName?: string;
  }>;
  finishTransaction?(args: { transactionId: string }): Promise<void>;
  queryRestorablePurchases(): Promise<{ receipts: IapRestoreReceipt[] }>;
  addListener?(
    eventName: "transactionUpdated",
    cb: (payload: {
      platform: "apple" | "google";
      transactionId?: string;
      signedTransactionInfo?: string;
      productId?: string;
      purchaseToken?: string;
      orderId?: string;
      packageName?: string;
    }) => void
  ): Promise<{ remove: () => Promise<void> }>;
}

interface CapacitorGlobal {
  isNativePlatform?: () => boolean;
  getPlatform?: () => string;
  Plugins?: {
    HeavensBilling?: NativeBillingPlugin;
    Haptics?: { impact?: (opts: { style: "LIGHT" | "MEDIUM" | "HEAVY" }) => Promise<void> };
    App?: {
      addListener?: (
        event: "appStateChange",
        cb: (state: { isActive: boolean }) => void
      ) => Promise<{ remove: () => Promise<void> }>;
    };
  };
}

function getCapacitor(): CapacitorGlobal | undefined {
  if (typeof globalThis === "undefined") return undefined;
  return (globalThis as unknown as { Capacitor?: CapacitorGlobal }).Capacitor;
}

export function detectMobilePlatform(): MobilePlatformKind {
  const cap = getCapacitor();
  if (!cap?.isNativePlatform?.()) return "web";
  const p = (cap.getPlatform?.() ?? "").toLowerCase();
  if (p === "ios") return "ios";
  if (p === "android") return "android";
  return "web";
}

export function isNativeMobileShell(): boolean {
  return detectMobilePlatform() !== "web";
}

export function triggerNativeHaptic(style: "light" | "medium" | "heavy" = "light"): void {
  const haptics = getCapacitor()?.Plugins?.Haptics;
  if (!haptics?.impact) return;
  const mapped = style === "heavy" ? "HEAVY" : style === "medium" ? "MEDIUM" : "LIGHT";
  void haptics.impact({ style: mapped }).catch(() => undefined);
}

export function bindNativeAppLifecycle(handlers: {
  onBackground?: () => void;
  onForeground?: () => void;
}): () => void {
  const appPlugin = getCapacitor()?.Plugins?.App;
  let removed = false;
  let handle: { remove: () => Promise<void> } | null = null;
  if (appPlugin?.addListener) {
    void appPlugin
      .addListener("appStateChange", (state) => {
        if (state.isActive) handlers.onForeground?.();
        else handlers.onBackground?.();
      })
      .then((h) => {
        if (removed) void h.remove();
        else handle = h;
      })
      .catch(() => undefined);
  }
  return () => {
    removed = true;
    if (handle) void handle.remove().catch(() => undefined);
  };
}

export class PlatformBillingBridge {
  private readonly online: OnlineServiceClient;
  private readonly nativePluginOverride?: NativeBillingPlugin;
  private readonly platformOverride?: MobilePlatformKind;
  private readonly localizedPrices = new Map<string, string>();
  private txListenerHandle: { remove: () => Promise<void> } | null = null;

  constructor(
    online: OnlineServiceClient,
    options?: {
      nativePlugin?: NativeBillingPlugin;
      platform?: MobilePlatformKind;
    }
  ) {
    this.online = online;
    this.nativePluginOverride = options?.nativePlugin;
    this.platformOverride = options?.platform;
  }

  public getPlatform(): MobilePlatformKind {
    return this.platformOverride ?? detectMobilePlatform();
  }

  private getNativePlugin(): NativeBillingPlugin | undefined {
    return this.nativePluginOverride ?? getCapacitor()?.Plugins?.HeavensBilling;
  }

  /** Fetches localized prices from Apple StoreKit 2 / Google Play Billing v7 when running natively. */
  public async hydrateLocalizedPrices(products: IapCatalogProduct[]): Promise<Map<string, string>> {
    const plugin = this.getNativePlugin();
    if (plugin && products.length > 0) {
      try {
        const res = await plugin.fetchProducts({
          productIds: products.map((p) => p.product_id),
        });
        for (const item of res.products ?? []) {
          if (item.productId && item.displayPrice) {
            this.localizedPrices.set(item.productId, item.displayPrice);
          }
        }
      } catch {
        // fallback to server display_price_usd
      }
    }
    for (const p of products) {
      if (!this.localizedPrices.has(p.product_id)) {
        this.localizedPrices.set(p.product_id, p.display_price_usd);
      }
    }
    return new Map(this.localizedPrices);
  }

  public getDisplayPrice(productId: string, fallbackUsd: string): string {
    return this.localizedPrices.get(productId) ?? fallbackUsd;
  }

  /**
   * Attaches StoreKit 2 `Transaction.updates` / Play Billing background purchase listener
   * so Ask-to-Buy approvals or interrupted purchases settle automatically on next launch.
   */
  public async attachTransactionUpdatesListener(
    onSettled: (res: IapVerifyResult) => void
  ): Promise<void> {
    const plugin = this.getNativePlugin();
    if (!plugin?.addListener) return;
    this.txListenerHandle = await plugin.addListener("transactionUpdated", async (ev) => {
      if (!this.online.isAuthenticated()) return;
      if (ev.platform === "apple" && ev.signedTransactionInfo) {
        const res = await this.online.verifyAppleIap(ev.signedTransactionInfo);
        if (res.ok && res.finish_allowed && ev.transactionId) {
          await plugin.finishTransaction?.({ transactionId: ev.transactionId }).catch(() => {});
          onSettled(res);
        }
      } else if (ev.platform === "google" && ev.productId && ev.purchaseToken) {
        const res = await this.online.verifyGoogleIap({
          package_name: ev.packageName,
          product_id: ev.productId,
          purchase_token: ev.purchaseToken,
          order_id: ev.orderId,
        });
        if (res.ok) onSettled(res);
      }
    });
  }

  /**
   * Executes an end-to-end store purchase -> server verification -> finish/consume transaction.
   * On iOS, `finishTransaction()` is called ONLY after `HEAV3NS-SERVER` commits WAL finality (`finish_allowed: true`).
   */
  public async purchaseProduct(productId: string): Promise<IapVerifyResult> {
    if (!this.online.isAuthenticated() || !this.online.account) {
      return { ok: false, error: "Please sign in to your Astralyn account before purchasing." };
    }
    const platform = this.getPlatform();
    const plugin = this.getNativePlugin();

    if (platform === "ios" || platform === "android") {
      if (!plugin) {
        return {
          ok: false,
          error: "Native store billing plugin is unavailable on this device build.",
        };
      }
      let rawPurchase: Awaited<ReturnType<NativeBillingPlugin["purchase"]>>;
      try {
        rawPurchase = await plugin.purchase({
          productId,
          appAccountToken: this.online.account.account_id,
          obfuscatedAccountId: this.online.account.account_id,
        });
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err ?? "");
        const cancelled = /cancel/i.test(msg);
        return {
          ok: false,
          error: cancelled
            ? "Purchase cancelled."
            : "Store purchase could not be started. Please check your connection and try again.",
        };
      }

      if (rawPurchase.status === "cancelled") {
        return { ok: false, error: "Purchase cancelled." };
      }
      if (rawPurchase.status === "pending") {
        return { ok: true, pending: true, finish_allowed: false };
      }
      if (rawPurchase.status === "failed") {
        return {
          ok: false,
          error: "Store payment did not complete. If you were charged, tap Restore Purchases.",
        };
      }

      if (rawPurchase.platform === "apple" && rawPurchase.signedTransactionInfo) {
        try {
          const verified = await this.online.verifyAppleIap(rawPurchase.signedTransactionInfo);
          if (verified.ok && verified.finish_allowed && rawPurchase.transactionId) {
            await plugin.finishTransaction?.({ transactionId: rawPurchase.transactionId }).catch(() => {});
            triggerNativeHaptic("heavy");
          }
          return verified;
        } catch {
          return {
            ok: false,
            error: "Receipt verification was interrupted. Tap Restore Purchases to finish delivery.",
          };
        }
      }

      if (rawPurchase.platform === "google" && rawPurchase.purchaseToken) {
        try {
          const verified = await this.online.verifyGoogleIap({
            package_name: rawPurchase.packageName,
            product_id: rawPurchase.productId || productId,
            purchase_token: rawPurchase.purchaseToken,
            order_id: rawPurchase.orderId,
            obfuscated_account_id: this.online.account.account_id,
          });
          if (verified.ok && !verified.pending) {
            triggerNativeHaptic("heavy");
          }
          return verified;
        } catch {
          return {
            ok: false,
            error: "Play Store verification was interrupted. Tap Restore Purchases to finish delivery.",
          };
        }
      }

      return { ok: false, error: "Store purchase did not return a verifiable receipt." };
    }

    // Browser dev/sandbox mode (never reachable inside iOS/Android native shell)
    try {
      return await this.online.verifySandboxIap(productId);
    } catch {
      return {
        ok: false,
        error: "Could not reach the Treasury server. Please check your connection and retry.",
      };
    }
  }

  /** Apple Guideline 3.1.1 & Google Play Restore Purchases flow. */
  public async restorePurchases(): Promise<IapRestoreResult> {
    if (!this.online.isAuthenticated()) {
      return { ok: false, error: "Please sign in to restore purchases." };
    }
    const plugin = this.getNativePlugin();
    let receipts: IapRestoreReceipt[] = [];
    if (plugin) {
      try {
        const queried = await plugin.queryRestorablePurchases();
        receipts = queried.receipts ?? [];
      } catch {
        receipts = [];
      }
    }
    return this.online.restoreIapPurchases(receipts);
  }

  public dispose(): void {
    if (this.txListenerHandle) {
      void this.txListenerHandle.remove().catch(() => undefined);
      this.txListenerHandle = null;
    }
  }
}
