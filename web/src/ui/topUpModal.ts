/**
 * Full-Width Astralyn Treasury — Crystal Shop, Interactive 1:1 `K-Ching -> Astrals` Exchange,
 * and Store-Compliant Wish Rates & Pity Disclosure (`ui/topUpModal.ts`).
 *
 * Designed for instant comprehension on desktop and landscape mobile viewports:
 *   - Tab 1 (`store` — Crystal Shop): 2-zone full-width layout with featured 30-day
 *     `Blessing of the Astral Sky` pass alongside a 3×2 crystal pack showcase grid,
 *     an inline order-confirmation sheet before charging, and `Restore Purchases`.
 *   - Tab 2 (`convert` — Exchange for Wishes): Interactive 1:1 `K-Ching -> Astrals`
 *     workbench (`160 Astrals = 1 Wish`) with quick presets, stepper/slider, and live
 *     Before -> After balance delta preview via `POST /v1/economy/convert-kc`.
 *   - Tab 3 (`promo` — Promo Codes): Coupon & gift code redemption form crediting
 *     K-Ching / Astrals atomically via `POST /v1/iap/promo/redeem`, with live wallet
 *     summary and server-synced recent redemption history.
 *   - Tab 4 (`odds` — Wish Rates & Pity): Exact Base & Consolidated Pity probabilities
 *     computed live from `LANE_PITY_RULES` & `analyzeBannerMarkovRates()` (Apple 3.1.1(a)
 *     and Google Play Loot Box disclosure).
 */
import { analyzeBannerMarkovRates, LANE_PITY_RULES } from "../gacha/gachaMath.ts";
import type { BannerLaneId } from "../gacha/types.ts";
import type { MobilePlatformKind, PlatformBillingBridge } from "../net/iapBridge.ts";
import type {
  ConvertKcResult,
  IapCatalogProduct,
  IapVerifyResult,
  OnlineServiceClient,
  PromoRedemptionEntry,
  RedeemPromoCodeResult,
} from "../net/onlineServiceClient.ts";

export type TopUpModalTab = "store" | "convert" | "promo" | "odds";

export interface TopUpModalCallbacks {
  onBalanceUpdated: (update: {
    kchingBalance?: number;
    astrals?: number;
    blessingExpiresAtMs?: number | null;
  }) => void;
  onRequireSignIn?: () => void;
  onOpenWish?: () => void;
  onClickSfx?: () => void;
  onLog?: (msg: string) => void;
}

export interface TopUpModalSnapshot {
  open: boolean;
  tab: TopUpModalTab;
  loading: boolean;
  busyProductId: string | null;
  pendingConfirmProductId: string | null;
  convertAmount: number;
  kchingBalance: number;
  astrals: number;
  blessingDaysRemaining: number;
  productsCount: number;
  promoCodeInput: string;
  promoHistoryCount: number;
  catalogError: string | null;
  statusMessage: string | null;
}

const ASTRALS_PER_WISH = 160;
const PROMO_CODE_RE = /^[A-Z0-9_-]{3,32}$/;

const LANE_DISPLAY_NAMES: Record<BannerLaneId, string> = {
  ice_burner: "Limited Starlight Couture",
  companion_pets: "Celestial Companions (Pets)",
  companion_mounts: "Astral Steeds (Mounts)",
  welcome_departure: "Newcomer Departure",
  standard_atelier: "Standard Atelier",
};

const CONVERT_PRESETS = [
  { kc: 160, label: "1 Wish", sub: "160 Astrals" },
  { kc: 800, label: "5 Wishes", sub: "800 Astrals" },
  { kc: 1600, label: "10 Wishes", sub: "1,600 Astrals" },
  { kc: 3200, label: "20 Wishes", sub: "3,200 Astrals" },
] as const;

function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function platformRailLabel(platform: MobilePlatformKind): string {
  if (platform === "ios") return "Apple App Store";
  if (platform === "android") return "Google Play Billing";
  return "Web Test Sandbox";
}

/** Crisp authored geometric SVG icons (consistent stroke/weight, zero emoji substitution). */
const SVG_KCHING_ICON = `<svg class="tu-ico" viewBox="0 0 24 24" aria-hidden="true"><polygon points="12,2 21,9 12,22 3,9" fill="#0ea5e9" stroke="#0369a1" stroke-width="1.5" stroke-linejoin="round"/><polygon points="12,2 16.5,9 12,22 7.5,9" fill="#7dd3fc" opacity="0.72"/><line x1="3" y1="9" x2="21" y2="9" stroke="#e0f2fe" stroke-width="1.2"/></svg>`;

const SVG_ASTRAL_ICON = `<svg class="tu-ico" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2.5 14.8 9.2 21.5 12 14.8 14.8 12 21.5 9.2 14.8 2.5 12 9.2 9.2Z" fill="#f59e0b" stroke="#b45309" stroke-width="1.4" stroke-linejoin="round"/><circle cx="12" cy="12" r="2.6" fill="#fef3c7"/></svg>`;

const SVG_PASS_CREST = `<svg class="tu-pass-svg" viewBox="0 0 88 88" aria-hidden="true"><defs><linearGradient id="tuPassRing" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#fde68a"/><stop offset="100%" stop-color="#d97706"/></linearGradient><linearGradient id="tuPassCore" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#38bdf8"/><stop offset="100%" stop-color="#1d4ed8"/></linearGradient></defs><circle cx="44" cy="44" r="39" fill="none" stroke="url(#tuPassRing)" stroke-width="2.5" stroke-dasharray="5 4" opacity="0.85"/><circle cx="44" cy="44" r="31" fill="#0f2547" stroke="url(#tuPassRing)" stroke-width="2"/><path d="M49 23a21 21 0 1 0 15 35.2A17 17 0 1 1 49 23Z" fill="url(#tuPassRing)"/><path d="M55 28 57.6 34.4 64 37 57.6 39.6 55 46 52.4 39.6 46 37 52.4 34.4Z" fill="url(#tuPassCore)" stroke="#e0f2fe" stroke-width="1"/></svg>`;

const SVG_CLOSE_ICON = `<svg viewBox="0 0 20 20" width="18" height="18" aria-hidden="true"><path d="M5 5l10 10M15 5L5 15" stroke="currentColor" stroke-width="2.1" stroke-linecap="round"/></svg>`;

const SVG_ARROW_ICON = `<svg viewBox="0 0 20 20" width="16" height="16" aria-hidden="true"><path d="M4 10h12m-4.5-4.5L16 10l-4.5 4.5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>`;

const SVG_REFRESH_ICON = `<svg viewBox="0 0 20 20" width="15" height="15" aria-hidden="true"><path d="M16 10a6 6 0 1 1-1.76-4.24M16 4v3.5h-3.5" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"/></svg>`;

const SVG_PROMO_ICON = `<svg class="tu-ico" viewBox="0 0 24 24" aria-hidden="true"><path d="M3.5 7.5A2 2 0 0 1 5.5 5.5h13a2 2 0 0 1 2 2v2.1a2.4 2.4 0 0 0 0 4.8v2.1a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2v-2.1a2.4 2.4 0 0 0 0-4.8Z" fill="#e0f2fe" stroke="#0284c7" stroke-width="1.6" stroke-linejoin="round"/><line x1="9.5" y1="6.5" x2="9.5" y2="17.5" stroke="#0284c7" stroke-width="1.4" stroke-dasharray="2.5 2.2"/><path d="M15.2 9.2 16 11.1 17.9 11.9 16 12.7 15.2 14.6 14.4 12.7 12.5 11.9 14.4 11.1Z" fill="#f59e0b"/></svg>`;

function formatPromoDate(iso: string): string {
  const ts = Date.parse(iso);
  if (!Number.isFinite(ts)) return "";
  try {
    return new Date(ts).toLocaleDateString(undefined, {
      month: "short",
      day: "numeric",
      year: "numeric",
    });
  } catch {
    return iso.slice(0, 10);
  }
}

function formatPromoRewardSummary(entry: {
  kching_granted: number;
  astrals_granted: number;
  blessing_days_granted: number;
}): string {
  const parts: string[] = [];
  if (entry.kching_granted > 0) {
    parts.push(`+${entry.kching_granted.toLocaleString()} K-Ching`);
  }
  if (entry.astrals_granted > 0) {
    parts.push(`+${entry.astrals_granted.toLocaleString()} Astrals`);
  }
  if (entry.blessing_days_granted > 0) {
    parts.push(`+${entry.blessing_days_granted}d Blessing`);
  }
  return parts.join(" · ") || "Account credited";
}

/** Progressive geometric crystal-cluster SVG scaled cleanly across the 6 K-Ching pack tiers. */
function renderCrystalClusterSvg(baseKc: number): string {
  if (baseKc <= 60) {
    return `<svg class="tu-pack-svg" viewBox="0 0 72 64" aria-hidden="true"><polygon points="36,8 52,26 36,56 20,26" fill="#38bdf8" stroke="#0369a1" stroke-width="1.8" stroke-linejoin="round"/><polygon points="36,8 44,26 36,56 28,26" fill="#bae6fd" opacity="0.8"/><line x1="20" y1="26" x2="52" y2="26" stroke="#f0f9ff" stroke-width="1.3"/></svg>`;
  }
  if (baseKc <= 300) {
    return `<svg class="tu-pack-svg" viewBox="0 0 72 64" aria-hidden="true"><polygon points="24,18 35,31 24,54 13,31" fill="#0284c7" stroke="#0c4a6e" stroke-width="1.6" stroke-linejoin="round"/><polygon points="44,8 58,26 44,56 30,26" fill="#38bdf8" stroke="#0369a1" stroke-width="1.8" stroke-linejoin="round"/><polygon points="44,8 51,26 44,56 37,26" fill="#e0f2fe" opacity="0.78"/></svg>`;
  }
  if (baseKc <= 980) {
    return `<svg class="tu-pack-svg" viewBox="0 0 72 64" aria-hidden="true"><polygon points="20,22 30,34 20,54 10,34" fill="#0284c7" stroke="#0c4a6e" stroke-width="1.5" stroke-linejoin="round"/><polygon points="52,22 62,34 52,54 42,34" fill="#0284c7" stroke="#0c4a6e" stroke-width="1.5" stroke-linejoin="round"/><polygon points="36,6 50,25 36,56 22,25" fill="#38bdf8" stroke="#0369a1" stroke-width="1.8" stroke-linejoin="round"/><polygon points="36,6 43,25 36,56 29,25" fill="#e0f2fe" opacity="0.82"/></svg>`;
  }
  if (baseKc <= 1980) {
    return `<svg class="tu-pack-svg" viewBox="0 0 72 64" aria-hidden="true"><polygon points="16,24 26,35 16,54 7,35" fill="#0369a1" stroke="#0c4a6e" stroke-width="1.4" stroke-linejoin="round"/><polygon points="56,24 65,35 56,54 46,35" fill="#0369a1" stroke="#0c4a6e" stroke-width="1.4" stroke-linejoin="round"/><polygon points="36,6 52,25 36,56 20,25" fill="#2563eb" stroke="#1e3a8a" stroke-width="1.8" stroke-linejoin="round"/><polygon points="36,6 45,25 36,56 27,25" fill="#7dd3fc" opacity="0.88"/><path d="M58 10 59.8 14.2 64 16 59.8 17.8 58 22 56.2 17.8 52 16 56.2 14.2Z" fill="#f59e0b"/></svg>`;
  }
  if (baseKc <= 3280) {
    return `<svg class="tu-pack-svg" viewBox="0 0 72 64" aria-hidden="true"><polygon points="15,24 25,36 15,54 6,36" fill="#1d4ed8" stroke="#1e3a8a" stroke-width="1.4" stroke-linejoin="round"/><polygon points="57,24 66,36 57,54 47,36" fill="#1d4ed8" stroke="#1e3a8a" stroke-width="1.4" stroke-linejoin="round"/><polygon points="27,14 38,28 27,54 16,28" fill="#0ea5e9" stroke="#0369a1" stroke-width="1.5" stroke-linejoin="round"/><polygon points="45,14 56,28 45,54 34,28" fill="#0ea5e9" stroke="#0369a1" stroke-width="1.5" stroke-linejoin="round"/><polygon points="36,4 49,24 36,56 23,24" fill="#38bdf8" stroke="#0c4a6e" stroke-width="1.8" stroke-linejoin="round"/><polygon points="36,4 42,24 36,56 30,24" fill="#f0f9ff" opacity="0.85"/><path d="M13 10 14.5 13.5 18 15 14.5 16.5 13 20 11.5 16.5 8 15 11.5 13.5Z" fill="#f59e0b"/><path d="M59 8 60.8 12.2 65 14 60.8 15.8 59 20 57.2 15.8 53 14 57.2 12.2Z" fill="#f59e0b"/></svg>`;
  }
  return `<svg class="tu-pack-svg" viewBox="0 0 72 64" aria-hidden="true"><polygon points="13,26 23,38 13,55 4,38" fill="#1e40af" stroke="#1e3a8a" stroke-width="1.4" stroke-linejoin="round"/><polygon points="59,26 68,38 59,55 49,38" fill="#1e40af" stroke="#1e3a8a" stroke-width="1.4" stroke-linejoin="round"/><polygon points="25,13 37,28 25,55 13,28" fill="#2563eb" stroke="#1e3a8a" stroke-width="1.5" stroke-linejoin="round"/><polygon points="47,13 59,28 47,55 35,28" fill="#2563eb" stroke="#1e3a8a" stroke-width="1.5" stroke-linejoin="round"/><polygon points="36,3 51,24 36,57 21,24" fill="#38bdf8" stroke="#0c4a6e" stroke-width="1.8" stroke-linejoin="round"/><polygon points="36,3 44,24 36,57 28,24" fill="#fef3c7" opacity="0.88"/><path d="M11 8 13 12.6 17.6 14.6 13 16.6 11 21.2 9 16.6 4.4 14.6 9 12.6Z" fill="#f59e0b"/><path d="M61 8 63 12.6 67.6 14.6 63 16.6 61 21.2 59 16.6 54.4 14.6 59 12.6Z" fill="#f59e0b"/></svg>`;
}

export function buildLootBoxOddsSummary(): Array<{
  lane: BannerLaneId;
  name: string;
  ssrBasePct: string;
  ssrConsolidatedPct: string;
  srBasePct: string;
  srConsolidatedPct: string;
  rareBasePct: string;
  uncommonBasePct: string;
  commonBasePct: string;
  softPity: number;
  hardPity: number;
  sparkCost: number;
}> {
  return (Object.keys(LANE_PITY_RULES) as BannerLaneId[]).map((lane) => {
    const rule = LANE_PITY_RULES[lane];
    const stats = analyzeBannerMarkovRates(rule);
    return {
      lane,
      name: LANE_DISPLAY_NAMES[lane],
      ssrBasePct: `${stats.baseFiveStarPct.toFixed(2)}%`,
      ssrConsolidatedPct: `${stats.consolidatedFiveStarPct.toFixed(3)}%`,
      srBasePct: `${(rule.baseFourStarRate * 100).toFixed(2)}%`,
      srConsolidatedPct: `${stats.consolidatedFourStarPct.toFixed(3)}%`,
      rareBasePct: `${stats.baseThreeStarPct.toFixed(1)}%`,
      uncommonBasePct: `${stats.baseCommonPct.toFixed(1)}%`,
      commonBasePct: `${stats.baseCrystalFillerPct.toFixed(1)}%`,
      softPity: rule.softPityStart,
      hardPity: rule.hardPity,
      sparkCost: rule.sparkThreshold,
    };
  });
}

export class TopUpModalController {
  private readonly rootEl: HTMLElement | null;
  private readonly online: OnlineServiceClient;
  private readonly billing: PlatformBillingBridge;
  private readonly cb: TopUpModalCallbacks;

  private openState = false;
  private tab: TopUpModalTab = "store";
  private loading = false;
  private busyProductId: string | null = null;
  private pendingConfirmProductId: string | null = null;
  private convertAmount = ASTRALS_PER_WISH;
  private kchingBalance = 0;
  private astrals = 0;
  private blessingExpiresAtMs: number | null = null;
  private products: IapCatalogProduct[] = [];
  private promoCodeInput = "";
  private promoHistory: PromoRedemptionEntry[] = [];
  private lastPromoReceipt: PromoRedemptionEntry | null = null;
  private catalogError: string | null = null;
  private statusMessage: string | null = null;
  private statusIsError = false;
  private statusCtaKind: "to_convert" | "to_wish" | "to_store" | null = null;
  private readonly onKeyDownBound: (e: KeyboardEvent) => void;

  constructor(
    rootEl: HTMLElement | null,
    online: OnlineServiceClient,
    billing: PlatformBillingBridge,
    cb: TopUpModalCallbacks
  ) {
    this.rootEl = rootEl;
    this.online = online;
    this.billing = billing;
    this.cb = cb;
    this.onKeyDownBound = (e: KeyboardEvent) => {
      if (!this.openState) return;
      if (e.key === "Escape") {
        e.preventDefault();
        if (this.pendingConfirmProductId && !this.busyProductId) {
          this.pendingConfirmProductId = null;
          this.render();
          return;
        }
        this.close();
        return;
      }
      if (
        (e.key === "ArrowLeft" || e.key === "ArrowRight") &&
        (e.target as HTMLElement | null)?.closest?.("[role='tablist']")
      ) {
        e.preventDefault();
        const order: TopUpModalTab[] = ["store", "convert", "promo", "odds"];
        const idx = order.indexOf(this.tab);
        const nextIdx = (idx + (e.key === "ArrowRight" ? 1 : -1) + order.length) % order.length;
        this.setTab(order[nextIdx]);
      }
    };
    if (typeof window !== "undefined") {
      window.addEventListener("keydown", this.onKeyDownBound);
    }
    this.bindEvents();
  }

  public isOpen(): boolean {
    return this.openState;
  }

  /** Pre-hydrates wallet counters from live client state so Frame 0 never flashes `0`. */
  public syncWallet(update: {
    kchingBalance?: number;
    astrals?: number;
    blessingExpiresAtMs?: number | null;
  }): void {
    if (typeof update.kchingBalance === "number" && Number.isFinite(update.kchingBalance)) {
      this.kchingBalance = Math.max(0, Math.floor(update.kchingBalance));
    }
    if (typeof update.astrals === "number" && Number.isFinite(update.astrals)) {
      this.astrals = Math.max(0, Math.floor(update.astrals));
    }
    if (update.blessingExpiresAtMs !== undefined) {
      this.blessingExpiresAtMs = update.blessingExpiresAtMs;
    }
    this.clampConvertAmount();
    if (this.openState) {
      this.render();
    }
  }

  public getSnapshot(): TopUpModalSnapshot {
    const remMs = this.blessingExpiresAtMs ? Math.max(0, this.blessingExpiresAtMs - Date.now()) : 0;
    return {
      open: this.openState,
      tab: this.tab,
      loading: this.loading,
      busyProductId: this.busyProductId,
      pendingConfirmProductId: this.pendingConfirmProductId,
      convertAmount: this.convertAmount,
      kchingBalance: this.kchingBalance,
      astrals: this.astrals,
      blessingDaysRemaining: Math.ceil(remMs / 86_400_000),
      productsCount: this.products.length,
      promoCodeInput: this.promoCodeInput,
      promoHistoryCount: this.promoHistory.length,
      catalogError: this.catalogError,
      statusMessage: this.statusMessage,
    };
  }

  public async open(initialTab: TopUpModalTab = "store"): Promise<void> {
    this.openState = true;
    this.tab = initialTab;
    this.pendingConfirmProductId = null;
    this.statusMessage = null;
    this.statusIsError = false;
    this.statusCtaKind = null;
    this.clampConvertAmount();
    if (this.rootEl) {
      this.rootEl.hidden = false;
      this.rootEl.setAttribute("aria-hidden", "false");
    }
    this.render();
    await this.refreshCatalog();
  }

  public close(): void {
    if (!this.openState) return;
    this.openState = false;
    this.pendingConfirmProductId = null;
    if (this.rootEl) {
      this.rootEl.hidden = true;
      this.rootEl.setAttribute("aria-hidden", "true");
    }
  }

  public setTab(tab: TopUpModalTab): void {
    this.tab = tab;
    this.pendingConfirmProductId = null;
    this.statusMessage = null;
    this.statusCtaKind = null;
    this.clampConvertAmount();
    this.render();
  }

  /** Opens the inline purchase confirmation drawer for a specific SKU (zero accidental 1-tap charges). */
  public openPurchasePreview(productId: string): void {
    if (this.busyProductId) return;
    const exists = this.products.some((p) => p.product_id === productId);
    if (!exists) return;
    this.pendingConfirmProductId = productId;
    this.statusMessage = null;
    this.statusCtaKind = null;
    this.render();
  }

  public cancelPurchasePreview(): void {
    if (this.busyProductId) return;
    this.pendingConfirmProductId = null;
    this.render();
  }

  public setConvertAmount(amountKc: number): void {
    const clean = Math.max(0, Math.floor(Number.isFinite(amountKc) ? amountKc : 0));
    this.convertAmount = this.kchingBalance > 0 ? Math.min(clean, this.kchingBalance) : clean;
    this.render();
  }

  public setPromoCodeInput(raw: string): void {
    this.promoCodeInput = raw.slice(0, 32);
    this.render();
  }

  public async redeemPromoCode(codeOverride?: string): Promise<RedeemPromoCodeResult> {
    if (this.busyProductId) {
      return { ok: false, error: "Transaction already in progress." };
    }
    const raw = (codeOverride !== undefined ? codeOverride : this.promoCodeInput).trim().toUpperCase();
    if (!raw) {
      this.statusIsError = true;
      this.statusMessage = "Enter a promo code to redeem.";
      this.statusCtaKind = null;
      this.render();
      return { ok: false, error: this.statusMessage };
    }
    if (!PROMO_CODE_RE.test(raw)) {
      this.statusIsError = true;
      this.statusMessage =
        "Promo codes must be 3–32 characters using letters, numbers, hyphens, or underscores.";
      this.statusCtaKind = null;
      this.render();
      return { ok: false, error: this.statusMessage };
    }
    if (!this.online.isAuthenticated()) {
      this.statusIsError = true;
      this.statusMessage = "Please sign in to your Astralyn account to redeem promo codes.";
      this.statusCtaKind = null;
      this.render();
      this.cb.onRequireSignIn?.();
      return { ok: false, error: this.statusMessage };
    }

    this.busyProductId = "promo";
    this.statusMessage = null;
    this.statusCtaKind = null;
    this.render();
    try {
      const res = await this.online.redeemPromoCode(raw);
      if (!res.ok) {
        this.statusIsError = true;
        this.statusMessage = res.error ?? "Promo code could not be redeemed. Please check the code.";
        return res;
      }
      if (typeof res.kching_balance === "number") this.kchingBalance = res.kching_balance;
      if (typeof res.astrals === "number") this.astrals = res.astrals;
      if (res.blessing_expires_at_ms !== undefined) {
        this.blessingExpiresAtMs = res.blessing_expires_at_ms;
      }
      this.clampConvertAmount();
      this.promoCodeInput = "";

      const entry: PromoRedemptionEntry = {
        code: res.code ?? raw,
        title: res.title ?? "Promo Reward",
        kching_granted: res.kching_granted ?? 0,
        astrals_granted: res.astrals_granted ?? 0,
        blessing_days_granted: res.blessing_days_granted ?? 0,
        redeemed_at: res.redeemed_at ?? new Date().toISOString(),
      };
      this.lastPromoReceipt = entry;
      this.promoHistory = [
        entry,
        ...this.promoHistory.filter((item) => item.code !== entry.code),
      ].slice(0, 20);

      const rewardSummary = formatPromoRewardSummary(entry);
      this.statusIsError = false;
      this.statusMessage = `Redeemed ${entry.code}: ${rewardSummary} credited to your account.`;
      if (entry.kching_granted > 0) {
        this.statusCtaKind = "to_convert";
      } else if (entry.astrals_granted > 0 && this.cb.onOpenWish) {
        this.statusCtaKind = "to_wish";
      } else {
        this.statusCtaKind = null;
      }
      this.cb.onBalanceUpdated({
        kchingBalance: res.kching_balance,
        astrals: res.astrals,
        blessingExpiresAtMs: res.blessing_expires_at_ms,
      });
      this.cb.onLog?.(`[STORE] Redeemed promo code ${entry.code} (${rewardSummary}).`);
      return res;
    } finally {
      this.busyProductId = null;
      this.render();
    }
  }

  private clampConvertAmount(): void {
    if (this.kchingBalance <= 0) {
      this.convertAmount = ASTRALS_PER_WISH;
      return;
    }
    if (this.convertAmount <= 0 || this.convertAmount > this.kchingBalance) {
      const wholeWishes = Math.floor(this.kchingBalance / ASTRALS_PER_WISH);
      this.convertAmount = wholeWishes >= 1 ? Math.min(wholeWishes, 10) * ASTRALS_PER_WISH : this.kchingBalance;
    }
  }

  public async refreshCatalog(): Promise<void> {
    this.loading = true;
    this.catalogError = null;
    this.render();
    try {
      const cat = await this.online.getIapCatalog();
      if (cat && Array.isArray(cat.products) && cat.products.length > 0) {
        this.products = cat.products;
        this.kchingBalance = cat.wallet.kching_balance;
        this.astrals = cat.wallet.astrals;
        this.blessingExpiresAtMs = cat.wallet.blessing_expires_at_ms;
        if (Array.isArray(cat.promo_history)) {
          this.promoHistory = cat.promo_history;
        }
        this.catalogError = null;
        this.clampConvertAmount();
        await this.billing.hydrateLocalizedPrices(cat.products);
      } else if (this.products.length === 0) {
        this.catalogError = "Unable to load store items right now. Check your connection and try again.";
      }
    } catch {
      if (this.products.length === 0) {
        this.catalogError = "Unable to reach the Astralyn Treasury server. Please retry.";
      }
    } finally {
      this.loading = false;
      this.render();
    }
  }

  public async buyProduct(productId: string): Promise<IapVerifyResult> {
    if (this.busyProductId) {
      return { ok: false, error: "Another purchase is already in progress." };
    }
    if (!this.online.isAuthenticated()) {
      this.pendingConfirmProductId = null;
      this.statusIsError = true;
      this.statusMessage = "Please sign in to your Astralyn account to make purchases.";
      this.statusCtaKind = null;
      this.render();
      this.cb.onRequireSignIn?.();
      return { ok: false, error: this.statusMessage };
    }
    this.busyProductId = productId;
    this.statusMessage = null;
    this.statusCtaKind = null;
    this.render();
    try {
      const res = await this.billing.purchaseProduct(productId);
      if (!res.ok) {
        this.pendingConfirmProductId = null;
        this.statusIsError = true;
        this.statusMessage = res.error ?? "Purchase could not be completed.";
        return res;
      }
      if (res.pending) {
        this.pendingConfirmProductId = null;
        this.statusIsError = false;
        this.statusMessage = "Payment pending store approval. K-Ching will arrive automatically once approved.";
        return res;
      }
      if (typeof res.kching_balance === "number") {
        this.kchingBalance = res.kching_balance;
      }
      if (res.blessing_expires_at_ms !== undefined) {
        this.blessingExpiresAtMs = res.blessing_expires_at_ms;
      }
      this.pendingConfirmProductId = null;
      this.clampConvertAmount();
      this.statusIsError = false;
      this.statusMessage = `Added +${(res.total_kching_granted ?? 0).toLocaleString()} K-Ching to your wallet.`;
      this.statusCtaKind = "to_convert";
      this.cb.onBalanceUpdated({
        kchingBalance: res.kching_balance,
        blessingExpiresAtMs: res.blessing_expires_at_ms,
      });
      this.cb.onLog?.(`[STORE] Verified ${productId} (+${res.total_kching_granted ?? 0} K-Ching).`);
      await this.refreshCatalog();
      return res;
    } finally {
      this.busyProductId = null;
      this.render();
    }
  }

  public async convertKc(amountKc: number): Promise<ConvertKcResult> {
    if (this.busyProductId) {
      return { ok: false, error: "Transaction already in progress." };
    }
    const cleanAmount = Math.floor(Number.isFinite(amountKc) ? amountKc : 0);
    if (cleanAmount <= 0) {
      this.statusIsError = true;
      this.statusMessage = "Select an amount greater than 0 K-Ching to exchange.";
      this.render();
      return { ok: false, error: this.statusMessage };
    }
    if (!this.online.isAuthenticated()) {
      this.statusIsError = true;
      this.statusMessage = "Please sign in to exchange K-Ching into Astrals.";
      this.render();
      this.cb.onRequireSignIn?.();
      return { ok: false, error: this.statusMessage };
    }
    if (cleanAmount > this.kchingBalance) {
      this.statusIsError = true;
      this.statusMessage = `Not enough K-Ching (need ${cleanAmount.toLocaleString()}, have ${this.kchingBalance.toLocaleString()}).`;
      this.statusCtaKind = "to_store";
      this.render();
      return { ok: false, error: this.statusMessage };
    }
    this.busyProductId = `convert:${cleanAmount}`;
    this.statusMessage = null;
    this.statusCtaKind = null;
    this.render();
    try {
      const res = await this.online.convertKChingToAstrals(cleanAmount);
      if (!res.ok) {
        this.statusIsError = true;
        this.statusMessage = res.error ?? "Exchange could not be completed. Please try again.";
        return res;
      }
      if (typeof res.kching_balance === "number") this.kchingBalance = res.kching_balance;
      if (typeof res.astrals === "number") this.astrals = res.astrals;
      this.clampConvertAmount();
      this.statusIsError = false;
      const wishesGained = Math.floor(cleanAmount / ASTRALS_PER_WISH);
      const wishNote = wishesGained > 0 ? ` (${wishesGained} Wish${wishesGained === 1 ? "" : "es"})` : "";
      this.statusMessage = `Exchanged ${cleanAmount.toLocaleString()} K-Ching into +${cleanAmount.toLocaleString()} Astrals${wishNote}.`;
      this.statusCtaKind = this.cb.onOpenWish ? "to_wish" : null;
      this.cb.onBalanceUpdated({
        kchingBalance: res.kching_balance,
        astrals: res.astrals,
      });
      this.cb.onLog?.(`[STORE] Converted ${cleanAmount} K-Ching -> ${cleanAmount} Astrals.`);
      return res;
    } finally {
      this.busyProductId = null;
      this.render();
    }
  }

  public async triggerRestore(): Promise<void> {
    if (this.busyProductId) return;
    this.busyProductId = "restore";
    this.statusMessage = null;
    this.statusCtaKind = null;
    this.render();
    try {
      const res = await this.billing.restorePurchases();
      if (!res.ok) {
        this.statusIsError = true;
        this.statusMessage = res.error ?? "Restore could not be completed. Please retry.";
      } else {
        if (typeof res.kching_balance === "number") this.kchingBalance = res.kching_balance;
        if (typeof res.astrals === "number") this.astrals = res.astrals;
        if (res.blessing_expires_at_ms !== undefined) {
          this.blessingExpiresAtMs = res.blessing_expires_at_ms;
        }
        this.clampConvertAmount();
        this.statusIsError = false;
        this.statusMessage =
          (res.restored_count ?? 0) > 0
            ? `Restored ${res.restored_count} purchase(s) cleanly.`
            : "All purchases and entitlements are up to date.";
        this.cb.onBalanceUpdated({
          kchingBalance: res.kching_balance,
          astrals: res.astrals,
          blessingExpiresAtMs: res.blessing_expires_at_ms,
        });
      }
    } finally {
      this.busyProductId = null;
      this.render();
    }
  }

  public dispose(): void {
    if (typeof window !== "undefined") {
      window.removeEventListener("keydown", this.onKeyDownBound);
    }
  }

  private bindEvents(): void {
    if (!this.rootEl) return;
    this.rootEl.addEventListener("input", (e) => {
      const target = e.target as HTMLInputElement | null;
      if (target?.matches("[data-topup-slider]")) {
        const nextVal = Number(target.value);
        if (Number.isFinite(nextVal)) {
          this.convertAmount = Math.max(0, Math.min(this.kchingBalance, Math.floor(nextVal)));
          this.updateConvertLiveReadout();
        }
        return;
      }
      if (target?.matches("[data-topup-promo-input]")) {
        this.promoCodeInput = target.value.slice(0, 32);
        this.updatePromoLiveControls();
      }
    });

    this.rootEl.addEventListener("submit", (e) => {
      const form = (e.target as HTMLElement | null)?.closest?.("[data-topup-promo-form]");
      if (form) {
        e.preventDefault();
        this.cb.onClickSfx?.();
        void this.redeemPromoCode();
      }
    });

    this.rootEl.addEventListener("click", (e) => {
      const target = e.target as HTMLElement | null;
      if (!target) return;
      if (target === this.rootEl || target.closest("[data-topup-close]")) {
        this.cb.onClickSfx?.();
        this.close();
        return;
      }
      if (target.closest("[data-topup-cancel-preview]")) {
        this.cb.onClickSfx?.();
        this.cancelPurchasePreview();
        return;
      }
      if (target.closest("[data-topup-retry]")) {
        this.cb.onClickSfx?.();
        void this.refreshCatalog();
        return;
      }
      const tabBtn = target.closest<HTMLButtonElement>("[data-topup-tab]");
      if (tabBtn?.dataset.topupTab) {
        this.cb.onClickSfx?.();
        this.setTab(tabBtn.dataset.topupTab as TopUpModalTab);
        return;
      }
      if (target.closest("[data-topup-open-wish]")) {
        this.cb.onClickSfx?.();
        this.close();
        this.cb.onOpenWish?.();
        return;
      }
      const previewBtn = target.closest<HTMLButtonElement>("[data-topup-preview]");
      if (previewBtn?.dataset.topupPreview) {
        this.cb.onClickSfx?.();
        this.openPurchasePreview(previewBtn.dataset.topupPreview);
        return;
      }
      const buyBtn = target.closest<HTMLButtonElement>("[data-topup-buy]");
      if (buyBtn?.dataset.topupBuy) {
        this.cb.onClickSfx?.();
        void this.buyProduct(buyBtn.dataset.topupBuy);
        return;
      }
      const stepBtn = target.closest<HTMLButtonElement>("[data-topup-step]");
      if (stepBtn?.dataset.topupStep) {
        this.cb.onClickSfx?.();
        const delta = Number(stepBtn.dataset.topupStep);
        if (Number.isFinite(delta)) {
          this.setConvertAmount(this.convertAmount + delta);
        }
        return;
      }
      const presetBtn = target.closest<HTMLButtonElement>("[data-topup-preset]");
      if (presetBtn?.dataset.topupPreset) {
        this.cb.onClickSfx?.();
        const raw = presetBtn.dataset.topupPreset;
        if (raw === "max") {
          this.setConvertAmount(this.kchingBalance);
        } else {
          this.setConvertAmount(Number(raw));
        }
        return;
      }
      const convBtn = target.closest<HTMLButtonElement>("[data-topup-convert]");
      if (convBtn?.dataset.topupConvert) {
        this.cb.onClickSfx?.();
        const raw = convBtn.dataset.topupConvert;
        const amt = raw === "current" ? this.convertAmount : Number(raw);
        void this.convertKc(amt);
        return;
      }
      if (target.closest("[data-topup-promo-clear]")) {
        this.cb.onClickSfx?.();
        this.promoCodeInput = "";
        const inp = this.rootEl?.querySelector<HTMLInputElement>("[data-topup-promo-input]");
        if (inp) {
          inp.value = "";
          inp.focus();
        }
        this.updatePromoLiveControls();
        return;
      }
      if (target.closest("[data-topup-restore]")) {
        this.cb.onClickSfx?.();
        void this.triggerRestore();
      }
    });
  }

  /** Updates numeric readouts in-place during slider drag so the thumb never loses pointer capture. */
  private updateConvertLiveReadout(): void {
    if (!this.rootEl) return;
    const amt = this.convertAmount;
    const wishesAdded = Math.floor(amt / ASTRALS_PER_WISH);
    const afterKc = Math.max(0, this.kchingBalance - amt);
    const afterAstrals = this.astrals + amt;
    const afterWishes = Math.floor(afterAstrals / ASTRALS_PER_WISH);

    const setTxt = (sel: string, txt: string) => {
      const el = this.rootEl?.querySelector(sel);
      if (el) el.textContent = txt;
    };
    setTxt("[data-tu-amt-kc]", amt.toLocaleString());
    setTxt("[data-tu-amt-ast]", `+${amt.toLocaleString()}`);
    setTxt("[data-tu-amt-wishes]", `${wishesAdded} Wish${wishesAdded === 1 ? "" : "es"}`);
    setTxt("[data-tu-after-kc]", afterKc.toLocaleString());
    setTxt("[data-tu-after-ast]", afterAstrals.toLocaleString());
    setTxt("[data-tu-after-wishes]", `${afterWishes} Wish${afterWishes === 1 ? "" : "es"}`);
    const submitBtn = this.rootEl.querySelector<HTMLButtonElement>('[data-topup-convert="current"]');
    if (submitBtn) {
      submitBtn.disabled = Boolean(this.busyProductId) || amt <= 0 || amt > this.kchingBalance;
      submitBtn.textContent = `Exchange ${amt.toLocaleString()} K-Ching for ${amt.toLocaleString()} Astrals`;
    }
  }

  /** Updates Promo tab button/clear state in-place while typing so focus & caret never jump. */
  private updatePromoLiveControls(): void {
    if (!this.rootEl) return;
    const trimmed = this.promoCodeInput.trim();
    const submitBtn = this.rootEl.querySelector<HTMLButtonElement>("[data-topup-promo-submit]");
    if (submitBtn) {
      submitBtn.disabled = Boolean(this.busyProductId) || trimmed.length < 3;
    }
    const clearBtn = this.rootEl.querySelector<HTMLButtonElement>("[data-topup-promo-clear]");
    if (clearBtn) {
      clearBtn.hidden = this.promoCodeInput.length === 0;
    }
  }

  private renderStoreTab(remDays: number): string {
    if (this.loading && this.products.length === 0) {
      return `
        <div class="tu-store-grid tu-is-skeleton" aria-busy="true">
          <div class="tu-skeleton-pass"></div>
          <div class="tu-packs-grid">
            ${Array.from({ length: 6 }, () => '<div class="tu-skeleton-card"></div>').join("")}
          </div>
        </div>
      `;
    }

    if (this.products.length === 0) {
      return `
        <div class="tu-empty-state">
          <p class="tu-empty-title">${escapeHtml(this.catalogError ?? "Store catalog is currently unavailable.")}</p>
          <p class="tu-empty-sub">Your existing K-Ching and Astrals remain safe on your Astralyn account.</p>
          <div class="tu-empty-actions">
            <button type="button" class="tu-btn-primary" data-topup-retry>${SVG_REFRESH_ICON}<span>Retry Loading Shop</span></button>
            <button type="button" class="tu-btn-ghost" data-topup-restore ${this.busyProductId ? "disabled" : ""}>Restore Purchases</button>
          </div>
        </div>
      `;
    }

    const passProduct = this.products.find((p) => p.kind === "non_renewing_pass") ?? null;
    const packProducts = this.products.filter((p) => p.kind !== "non_renewing_pass");
    const railName = platformRailLabel(this.billing.getPlatform());

    let passHtml = "";
    if (passProduct) {
      const passPrice = escapeHtml(
        this.billing.getDisplayPrice(passProduct.product_id, passProduct.display_price_usd)
      );
      const isBusy = this.busyProductId === passProduct.product_id;
      const dailyTotal = passProduct.blessing_days > 0 ? passProduct.blessing_days * 90 : 2700;
      const combinedValue = passProduct.base_kching + dailyTotal;
      const totalWishes = Math.floor(combinedValue / ASTRALS_PER_WISH);
      passHtml = `
        <section class="tu-pass-panel" aria-label="${escapeHtml(passProduct.title)}">
          <div class="tu-pass-top">
            <span class="tu-tag-gold">${escapeHtml(passProduct.badge || "Best Value")}</span>
            ${remDays > 0 ? `<span class="tu-tag-active">${remDays}d Active</span>` : `<span class="tu-tag-days">30-Day Pass</span>`}
          </div>
          <div class="tu-pass-visual">${SVG_PASS_CREST}</div>
          <h3 class="tu-pass-title">${escapeHtml(passProduct.title)}</h3>
          <p class="tu-pass-desc">300 K-Ching right away, plus 90 Astrals every day you log in for 30 days.</p>
          <dl class="tu-pass-breakdown">
            <div><dt>Instant</dt><dd>${passProduct.base_kching.toLocaleString()} K-Ching</dd></div>
            <div><dt>Daily (30d)</dt><dd>${dailyTotal.toLocaleString()} Astrals</dd></div>
            <div class="is-total"><dt>Total Value</dt><dd>${combinedValue.toLocaleString()} (${totalWishes}+ Wishes)</dd></div>
          </dl>
          <button
            type="button"
            class="tu-pass-cta"
            data-topup-preview="${escapeHtml(passProduct.product_id)}"
            ${this.busyProductId ? "disabled" : ""}
          >
            <span>${isBusy ? "Verifying..." : remDays > 0 ? "Extend 30 Days" : "Get 30-Day Pass"}</span>
            <strong>${passPrice}</strong>
          </button>
          <button
            type="button"
            class="tu-restore-link"
            data-topup-restore
            ${this.busyProductId ? "disabled" : ""}
          >
            ${SVG_REFRESH_ICON}
            <span>${this.busyProductId === "restore" ? "Restoring Purchases..." : "Restore Purchases"}</span>
          </button>
        </section>
      `;
    }

    const packsHtml = packProducts
      .map((p) => {
        const price = escapeHtml(this.billing.getDisplayPrice(p.product_id, p.display_price_usd));
        const isBusy = this.busyProductId === p.product_id;
        const totalWishes = Math.floor(p.total_kching / ASTRALS_PER_WISH);
        const topBadge = p.first_time_bonus_available
          ? `<span class="tu-tag-gold">2× First Bonus +${p.effective_bonus_kching.toLocaleString()}</span>`
          : p.effective_bonus_kching > 0
            ? `<span class="tu-tag-blue">+${p.effective_bonus_kching.toLocaleString()} Bonus</span>`
            : "";
        const secondaryBadge = p.badge ? `<span class="tu-tag-pop">${escapeHtml(p.badge)}</span>` : "";
        const bonusSummary =
          p.effective_bonus_kching > 0
            ? `${p.total_kching.toLocaleString()} total${totalWishes > 0 ? ` · ${totalWishes} Wishes` : ""}`
            : totalWishes > 0
              ? `${totalWishes} Wish${totalWishes === 1 ? "" : "es"}`
              : "Boutique & Wishes";

        return `
          <button
            type="button"
            class="tu-pack-card${p.badge ? " is-featured" : ""}"
            data-topup-preview="${escapeHtml(p.product_id)}"
            ${this.busyProductId ? "disabled" : ""}
          >
            <div class="tu-pack-badges">${topBadge}${secondaryBadge}</div>
            <div class="tu-pack-art">${renderCrystalClusterSvg(p.base_kching)}</div>
            <div class="tu-pack-amount">${p.base_kching.toLocaleString()} <span>K-Ching</span></div>
            <div class="tu-pack-sub">${bonusSummary}</div>
            <div class="tu-pack-price">${isBusy ? "Verifying..." : price}</div>
          </button>
        `;
      })
      .join("");

    return `
      <div class="tu-store-grid${passProduct ? "" : " is-packs-only"}">
        ${passHtml}
        <section class="tu-packs-stage" aria-label="K-Ching Crystal Packs">
          <div class="tu-packs-grid">${packsHtml}</div>
          <div class="tu-store-foot">
            <span>Spend K-Ching directly in the Celestial Atelier, or exchange 1:1 into Astrals for Wishes.</span>
            <span class="tu-rail-pill">${escapeHtml(railName)}</span>
          </div>
        </section>
      </div>
    `;
  }

  private renderConvertTab(): string {
    const canConvertAny = this.kchingBalance > 0;
    const amt = canConvertAny ? Math.max(0, Math.min(this.convertAmount, this.kchingBalance)) : 0;
    const wishesAdded = Math.floor(amt / ASTRALS_PER_WISH);
    const afterKc = Math.max(0, this.kchingBalance - amt);
    const afterAstrals = this.astrals + amt;
    const afterWishes = Math.floor(afterAstrals / ASTRALS_PER_WISH);
    const sliderStep = this.kchingBalance >= ASTRALS_PER_WISH ? 10 : 1;

    const presetButtons = CONVERT_PRESETS.map((pr) => {
      const canAfford = this.kchingBalance >= pr.kc;
      const isSelected = amt === pr.kc;
      return `
        <button
          type="button"
          class="tu-preset-chip${isSelected ? " is-selected" : ""}"
          data-topup-preset="${pr.kc}"
          ${!canAfford || this.busyProductId ? "disabled" : ""}
        >
          <strong>${pr.label}</strong>
          <span>${pr.kc.toLocaleString()} K-Ching</span>
        </button>
      `;
    }).join("");

    const maxSelected = canConvertAny && amt === this.kchingBalance;

    return `
      <div class="tu-convert-layout">
        <section class="tu-convert-left" aria-label="Choose Exchange Amount">
          <div class="tu-rate-banner">
            <span class="tu-rate-pair">${SVG_KCHING_ICON} <b>1 K-Ching</b></span>
            <span class="tu-rate-eq">${SVG_ARROW_ICON}</span>
            <span class="tu-rate-pair">${SVG_ASTRAL_ICON} <b>1 Astral</b></span>
            <span class="tu-rate-sep" aria-hidden="true">·</span>
            <span class="tu-rate-wish">160 Astrals = 1 Wish</span>
          </div>

          <div class="tu-preset-row" role="group" aria-label="Quick Wish Presets">
            ${presetButtons}
            <button
              type="button"
              class="tu-preset-chip${maxSelected ? " is-selected" : ""}"
              data-topup-preset="max"
              ${!canConvertAny || this.busyProductId ? "disabled" : ""}
            >
              <strong>Max</strong>
              <span>${this.kchingBalance.toLocaleString()} K-Ching</span>
            </button>
          </div>

          <div class="tu-stepper-box">
            <div class="tu-stepper-head">
              <span class="tu-stepper-label">Custom Amount</span>
              <span class="tu-stepper-val"><b data-tu-amt-kc>${amt.toLocaleString()}</b> K-Ching → <b data-tu-amt-ast>+${amt.toLocaleString()}</b> Astrals (<span data-tu-amt-wishes>${wishesAdded} Wish${wishesAdded === 1 ? "" : "es"}</span>)</span>
            </div>
            <div class="tu-stepper-controls">
              <button type="button" class="tu-step-btn" data-topup-step="-160" aria-label="Subtract 160 K-Ching" ${!canConvertAny || amt <= 0 || this.busyProductId ? "disabled" : ""}>−160</button>
              <input
                type="range"
                class="tu-range-slider"
                data-topup-slider
                min="0"
                max="${Math.max(1, this.kchingBalance)}"
                step="${sliderStep}"
                value="${amt}"
                aria-label="K-Ching to exchange into Astrals"
                ${!canConvertAny || this.busyProductId ? "disabled" : ""}
              />
              <button type="button" class="tu-step-btn" data-topup-step="160" aria-label="Add 160 K-Ching" ${!canConvertAny || amt >= this.kchingBalance || this.busyProductId ? "disabled" : ""}>+160</button>
            </div>
          </div>

          ${
            !canConvertAny
              ? `<div class="tu-need-kc-bar">
                   <span>You have 0 K-Ching available to exchange.</span>
                   <button type="button" class="tu-inline-link" data-topup-tab="store">Go to Crystal Shop ${SVG_ARROW_ICON}</button>
                 </div>`
              : ""
          }
        </section>

        <section class="tu-convert-right" aria-label="Exchange Summary">
          <h3 class="tu-summary-title">Wallet After Exchange</h3>
          <dl class="tu-delta-list">
            <div class="tu-delta-row">
              <dt>${SVG_KCHING_ICON}<span>K-Ching</span></dt>
              <dd>
                <span class="tu-num-before">${this.kchingBalance.toLocaleString()}</span>
                <span class="tu-num-arrow" aria-hidden="true">→</span>
                <strong class="tu-num-after" data-tu-after-kc>${afterKc.toLocaleString()}</strong>
              </dd>
            </div>
            <div class="tu-delta-row">
              <dt>${SVG_ASTRAL_ICON}<span>Astrals</span></dt>
              <dd>
                <span class="tu-num-before">${this.astrals.toLocaleString()}</span>
                <span class="tu-num-arrow" aria-hidden="true">→</span>
                <strong class="tu-num-after is-gain" data-tu-after-ast>${afterAstrals.toLocaleString()}</strong>
              </dd>
            </div>
            <div class="tu-delta-row is-highlight">
              <dt><span>Wishes Ready</span></dt>
              <dd><strong data-tu-after-wishes>${afterWishes} Wish${afterWishes === 1 ? "" : "es"}</strong></dd>
            </div>
          </dl>

          <button
            type="button"
            class="tu-btn-primary tu-convert-cta"
            data-topup-convert="current"
            ${!canConvertAny || amt <= 0 || this.busyProductId ? "disabled" : ""}
          >
            ${
              this.busyProductId?.startsWith("convert:")
                ? "Exchanging..."
                : `Exchange ${amt.toLocaleString()} K-Ching for ${amt.toLocaleString()} Astrals`
            }
          </button>
          <p class="tu-summary-note">1:1 guaranteed rate · Settled atomically on the server with instant delivery.</p>
        </section>
      </div>
    `;
  }

  private renderPromoTab(): string {
    const isBusy = this.busyProductId === "promo";
    const trimmed = this.promoCodeInput.trim();
    const canSubmit = !this.busyProductId && trimmed.length >= 3;
    const currentWishes = Math.floor(this.astrals / ASTRALS_PER_WISH);

    const receiptHtml = this.lastPromoReceipt
      ? `
        <div class="tu-promo-receipt" role="status" aria-live="polite">
          <div class="tu-promo-receipt-top">
            <span class="tu-promo-code-pill">${escapeHtml(this.lastPromoReceipt.code)}</span>
            <span class="tu-promo-receipt-ok">Credited</span>
          </div>
          <p class="tu-promo-receipt-title">${escapeHtml(this.lastPromoReceipt.title)}</p>
          <p class="tu-promo-receipt-val">${escapeHtml(formatPromoRewardSummary(this.lastPromoReceipt))}</p>
        </div>
      `
      : "";

    const historyHtml =
      this.promoHistory.length > 0
        ? `<ul class="tu-promo-history-list" data-topup-promo-history>
            ${this.promoHistory
              .map((entry) => {
                const dateStr = formatPromoDate(entry.redeemed_at);
                return `
                  <li class="tu-promo-history-item">
                    <div class="tu-promo-history-main">
                      <span class="tu-promo-code-pill">${escapeHtml(entry.code)}</span>
                      <span class="tu-promo-history-title">${escapeHtml(entry.title)}</span>
                    </div>
                    <div class="tu-promo-history-meta">
                      <strong class="tu-promo-history-reward">${escapeHtml(formatPromoRewardSummary(entry))}</strong>
                      ${dateStr ? `<span class="tu-promo-history-date">${escapeHtml(dateStr)}</span>` : ""}
                    </div>
                  </li>
                `;
              })
              .join("")}
          </ul>`
        : `<div class="tu-promo-history-empty" data-topup-promo-history>
             <p>No promo codes redeemed on this account yet.</p>
             <span>Redeemed coupons and credited amounts will appear here.</span>
           </div>`;

    return `
      <div class="tu-promo-layout">
        <section class="tu-promo-left" aria-label="Redeem Promo Code">
          <div class="tu-promo-head">
            <div class="tu-promo-icon-badge">${SVG_PROMO_ICON}</div>
            <div>
              <h3 class="tu-summary-title">Redeem Promo Code</h3>
              <p class="tu-promo-desc">Enter an official coupon or event code to credit K-Ching or Astrals straight to your account.</p>
            </div>
          </div>

          <form class="tu-promo-form" data-topup-promo-form novalidate>
            <label class="tu-promo-label" for="tu-promo-code-input">Coupon / Promo Code</label>
            <div class="tu-promo-field">
              <input
                id="tu-promo-code-input"
                type="text"
                class="tu-promo-input"
                data-topup-promo-input
                value="${escapeHtml(this.promoCodeInput)}"
                placeholder="Enter promo code (e.g. ASTRALWELCOME)"
                maxlength="32"
                autocomplete="off"
                autocapitalize="characters"
                spellcheck="false"
                ${this.busyProductId ? "disabled" : ""}
              />
              <button
                type="button"
                class="tu-promo-clear"
                data-topup-promo-clear
                aria-label="Clear promo code"
                ${this.promoCodeInput.length === 0 || this.busyProductId ? "hidden" : ""}
              >${SVG_CLOSE_ICON}</button>
            </div>

            <button
              type="submit"
              class="tu-btn-primary tu-promo-submit"
              data-topup-promo-submit
              ${canSubmit ? "" : "disabled"}
            >
              ${isBusy ? "Redeeming Code..." : "Redeem Code"}
            </button>
          </form>

          ${receiptHtml}

          <p class="tu-promo-note">Codes are not case-sensitive · Each code may be redeemed once per account and is verified atomically on the server.</p>
        </section>

        <section class="tu-promo-right" aria-label="Account Balance and Redemption History">
          <h3 class="tu-summary-title">Account Balance</h3>
          <div class="tu-promo-wallet-strip">
            <div class="tu-promo-wallet-card">
              <div class="tu-promo-wallet-k">${SVG_KCHING_ICON}<span>K-Ching</span></div>
              <strong>${this.kchingBalance.toLocaleString()}</strong>
            </div>
            <div class="tu-promo-wallet-card is-astral">
              <div class="tu-promo-wallet-k">${SVG_ASTRAL_ICON}<span>Astrals</span></div>
              <strong>${this.astrals.toLocaleString()} <em>(${currentWishes}W)</em></strong>
            </div>
          </div>

          <div class="tu-promo-history-head">
            <h4>Recent Redemptions</h4>
            <span>${this.promoHistory.length} claimed</span>
          </div>
          ${historyHtml}
        </section>
      </div>
    `;
  }

  private renderOddsTab(): string {
    const oddsRows = buildLootBoxOddsSummary()
      .map(
        (o) => `
        <article class="tu-odds-card">
          <header class="tu-odds-head">
            <h3>${escapeHtml(o.name)}</h3>
            <span class="tu-pity-pill">Soft ${o.softPity} · Hard ${o.hardPity} · Spark ${o.sparkCost}</span>
          </header>
          <table class="tu-odds-table">
            <thead>
              <tr><th>Rarity</th><th>Base Rate</th><th>Incl. Pity</th></tr>
            </thead>
            <tbody>
              <tr class="is-ssr"><td>5★ SSR</td><td>${o.ssrBasePct}</td><td><b>${o.ssrConsolidatedPct}</b></td></tr>
              <tr class="is-sr"><td>4★ SR</td><td>${o.srBasePct}</td><td><b>${o.srConsolidatedPct}</b></td></tr>
              <tr><td>3★ Rare</td><td>${o.rareBasePct}</td><td>—</td></tr>
              <tr><td>2★ Uncommon</td><td>${o.uncommonBasePct}</td><td>—</td></tr>
              <tr><td>1★ Crystal Relic</td><td>${o.commonBasePct}</td><td>—</td></tr>
            </tbody>
          </table>
        </article>
      `
      )
      .join("");

    return `
      <div class="tu-odds-wrap">
        <p class="tu-odds-intro">Exact Wish probabilities disclosed before purchase. Every 10 wishes guarantee at least one 4★ or higher reward; 5★ probability increases steeply from soft pity to guaranteed hard pity.</p>
        <div class="tu-odds-grid" data-topup-odds>${oddsRows}</div>
      </div>
    `;
  }

  private renderConfirmOverlay(remDays: number): string {
    if (!this.pendingConfirmProductId) return "";
    const prod = this.products.find((p) => p.product_id === this.pendingConfirmProductId);
    if (!prod) return "";

    const price = escapeHtml(this.billing.getDisplayPrice(prod.product_id, prod.display_price_usd));
    const isPass = prod.kind === "non_renewing_pass";
    const isBusy = this.busyProductId === prod.product_id;
    const afterKc = this.kchingBalance + prod.total_kching;
    const wishEq = Math.floor(prod.total_kching / ASTRALS_PER_WISH);
    const railName = platformRailLabel(this.billing.getPlatform());

    return `
      <div class="tu-confirm-scrim" role="dialog" aria-modal="true" aria-label="Confirm Purchase">
        <div class="tu-confirm-card">
          <div class="tu-confirm-head">
            <div class="tu-confirm-art">${isPass ? SVG_PASS_CREST : renderCrystalClusterSvg(prod.base_kching)}</div>
            <div class="tu-confirm-titles">
              <h3>${escapeHtml(prod.title)}</h3>
              <p>${escapeHtml(prod.subtitle)}</p>
            </div>
          </div>
          <dl class="tu-confirm-rows">
            <div><dt>Base K-Ching</dt><dd>+${prod.base_kching.toLocaleString()}</dd></div>
            ${
              prod.effective_bonus_kching > 0
                ? `<div class="is-bonus"><dt>${prod.first_time_bonus_available ? "First-Time 2× Bonus" : "Pack Bonus"}</dt><dd>+${prod.effective_bonus_kching.toLocaleString()}</dd></div>`
                : ""
            }
            ${
              isPass
                ? `<div class="is-bonus"><dt>Daily Astrals (30 Days)</dt><dd>+2,700 Astrals (90/day)${remDays > 0 ? ` · Extends to ${remDays + 30}d` : ""}</dd></div>`
                : ""
            }
            <div class="is-total"><dt>Instant Credit</dt><dd>+${prod.total_kching.toLocaleString()} K-Ching${wishEq > 0 ? ` (${wishEq} Wishes)` : ""}</dd></div>
            <div><dt>K-Ching After</dt><dd>${this.kchingBalance.toLocaleString()} → <b>${afterKc.toLocaleString()}</b></dd></div>
            <div><dt>Billing Method</dt><dd>${escapeHtml(railName)}</dd></div>
          </dl>
          <div class="tu-confirm-actions">
            <button type="button" class="tu-btn-ghost" data-topup-cancel-preview ${isBusy ? "disabled" : ""}>Cancel</button>
            <button type="button" class="tu-btn-primary" data-topup-buy="${escapeHtml(prod.product_id)}" ${isBusy ? "disabled" : ""}>
              ${isBusy ? "Verifying Receipt..." : `Confirm Purchase · ${price}`}
            </button>
          </div>
        </div>
      </div>
    `;
  }

  private render(): void {
    if (!this.rootEl) return;
    const remDays = this.blessingExpiresAtMs
      ? Math.max(0, Math.ceil((this.blessingExpiresAtMs - Date.now()) / 86_400_000))
      : 0;
    const currentWishes = Math.floor(this.astrals / ASTRALS_PER_WISH);

    let bodyHtml = "";
    if (this.tab === "store") {
      bodyHtml = this.renderStoreTab(remDays);
    } else if (this.tab === "convert") {
      bodyHtml = this.renderConvertTab();
    } else if (this.tab === "promo") {
      bodyHtml = this.renderPromoTab();
    } else {
      bodyHtml = this.renderOddsTab();
    }

    let statusCtaHtml = "";
    if (!this.statusIsError && this.statusCtaKind === "to_convert") {
      statusCtaHtml = `<button type="button" class="tu-status-cta" data-topup-tab="convert">Exchange for Wishes ${SVG_ARROW_ICON}</button>`;
    } else if (!this.statusIsError && this.statusCtaKind === "to_wish" && this.cb.onOpenWish) {
      statusCtaHtml = `<button type="button" class="tu-status-cta" data-topup-open-wish>Open Astral Wishes ${SVG_ARROW_ICON}</button>`;
    } else if (this.statusIsError && this.statusCtaKind === "to_store") {
      statusCtaHtml = `<button type="button" class="tu-status-cta" data-topup-tab="store">Go to Crystal Shop ${SVG_ARROW_ICON}</button>`;
    }

    const alertHtml = this.statusMessage
      ? `<div class="tu-status-bar${this.statusIsError ? " is-error" : ""}" role="status" aria-live="polite">
           <span>${escapeHtml(this.statusMessage)}</span>
           ${statusCtaHtml}
         </div>`
      : "";

    this.rootEl.innerHTML = `
      <div class="tu-shell">
        <header class="tu-header">
          <div class="tu-brand">
            <div class="tu-brand-mark">${SVG_KCHING_ICON}</div>
            <div class="tu-brand-copy">
              <h2 class="tu-heading">Astralyn Treasury</h2>
              <p class="tu-subtitle">Buy K-Ching for outfits, or exchange 1:1 into Astrals for Wishes.</p>
            </div>
          </div>

          <nav class="tu-tabs" role="tablist" aria-label="Treasury Sections">
            <button type="button" role="tab" aria-selected="${this.tab === "store"}" class="tu-tab${this.tab === "store" ? " is-active" : ""}" data-topup-tab="store">Crystal Shop</button>
            <button type="button" role="tab" aria-selected="${this.tab === "convert"}" class="tu-tab${this.tab === "convert" ? " is-active" : ""}" data-topup-tab="convert">Exchange for Wishes</button>
            <button type="button" role="tab" aria-selected="${this.tab === "promo"}" class="tu-tab${this.tab === "promo" ? " is-active" : ""}" data-topup-tab="promo">Promo Codes</button>
            <button type="button" role="tab" aria-selected="${this.tab === "odds"}" class="tu-tab${this.tab === "odds" ? " is-active" : ""}" data-topup-tab="odds">Wish Rates &amp; Pity</button>
          </nav>

          <div class="tu-wallet-cluster">
            <div class="tu-wallet-pill" title="K-Ching (Boutique & 1:1 Exchange)">
              ${SVG_KCHING_ICON}
              <span class="tu-wallet-val">${this.kchingBalance.toLocaleString()}</span>
              <span class="tu-wallet-lbl">K-Ching</span>
            </div>
            <div class="tu-wallet-pill is-astral" title="Astrals (160 = 1 Wish)">
              ${SVG_ASTRAL_ICON}
              <span class="tu-wallet-val">${this.astrals.toLocaleString()}</span>
              <span class="tu-wallet-lbl">${currentWishes}W</span>
            </div>
            <button type="button" class="tu-close-btn" data-topup-close aria-label="Close Astralyn Treasury">${SVG_CLOSE_ICON}</button>
          </div>
        </header>

        ${alertHtml}

        <div class="tu-body">
          ${bodyHtml}
        </div>

        ${this.renderConfirmOverlay(remDays)}
      </div>
    `;
  }
}
