/**
 * Mobile-First Top-Up, 1-Tap `K-Ching -> Astrals` Conversion & Store-Compliant Drop Rates Modal
 * (`ui/topUpModal.ts`).
 *
 * Satisfies Apple App Store (3.1.1 / 3.1.1(a) Loot Box Odds / Restore Purchases) and Google Play
 * Store monetization policies with large mobile touch targets (`>= 48–56px`):
 *   - Tab 1 (`store`): Blessing of the Astral Sky 30-day pass + 6 canonical K-Ching packs with
 *     localized store `displayPrice`, First-Time `2x` Bonus badges, and `Restore Purchases`.
 *   - Tab 2 (`convert`): Atomic 1:1 `K-Ching -> Astrals` conversion presets (`160`, `800`, `1600`, `3200`)
 *     feeding directly into Astral Wishes via `POST /v1/economy/convert-kc`.
 *   - Tab 3 (`odds`): Exact Base & Consolidated Pity Drop Rates computed live from `LANE_PITY_RULES`
 *     & `analyzeBannerMarkovRates()` (Apple 3.1.1(a) & Google Play Loot Box compliance).
 */
import { analyzeBannerMarkovRates, LANE_PITY_RULES } from "../gacha/gachaMath.ts";
import type { BannerLaneId } from "../gacha/types.ts";
import type { PlatformBillingBridge } from "../net/iapBridge.ts";
import type {
  ConvertKcResult,
  IapCatalogProduct,
  IapVerifyResult,
  OnlineServiceClient,
} from "../net/onlineServiceClient.ts";

export type TopUpModalTab = "store" | "convert" | "odds";

export interface TopUpModalCallbacks {
  onBalanceUpdated: (update: {
    kchingBalance?: number;
    astrals?: number;
    blessingExpiresAtMs?: number | null;
  }) => void;
  onRequireSignIn?: () => void;
  onClickSfx?: () => void;
  onLog?: (msg: string) => void;
}

export interface TopUpModalSnapshot {
  open: boolean;
  tab: TopUpModalTab;
  loading: boolean;
  busyProductId: string | null;
  kchingBalance: number;
  astrals: number;
  blessingDaysRemaining: number;
  productsCount: number;
  statusMessage: string | null;
}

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
  private kchingBalance = 0;
  private astrals = 0;
  private blessingExpiresAtMs: number | null = null;
  private products: IapCatalogProduct[] = [];
  private statusMessage: string | null = null;
  private statusIsError = false;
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
      if (this.openState && e.key === "Escape") {
        e.preventDefault();
        this.close();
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

  public getSnapshot(): TopUpModalSnapshot {
    const remMs = this.blessingExpiresAtMs ? Math.max(0, this.blessingExpiresAtMs - Date.now()) : 0;
    return {
      open: this.openState,
      tab: this.tab,
      loading: this.loading,
      busyProductId: this.busyProductId,
      kchingBalance: this.kchingBalance,
      astrals: this.astrals,
      blessingDaysRemaining: Math.ceil(remMs / 86_400_000),
      productsCount: this.products.length,
      statusMessage: this.statusMessage,
    };
  }

  public async open(initialTab: TopUpModalTab = "store"): Promise<void> {
    this.openState = true;
    this.tab = initialTab;
    this.statusMessage = null;
    this.statusIsError = false;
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
    if (this.rootEl) {
      this.rootEl.hidden = true;
      this.rootEl.setAttribute("aria-hidden", "true");
    }
  }

  public setTab(tab: TopUpModalTab): void {
    this.tab = tab;
    this.statusMessage = null;
    this.render();
  }

  public async refreshCatalog(): Promise<void> {
    this.loading = true;
    this.render();
    try {
      const cat = await this.online.getIapCatalog();
      if (cat) {
        this.products = cat.products;
        this.kchingBalance = cat.wallet.kching_balance;
        this.astrals = cat.wallet.astrals;
        this.blessingExpiresAtMs = cat.wallet.blessing_expires_at_ms;
        await this.billing.hydrateLocalizedPrices(cat.products);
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
      this.statusIsError = true;
      this.statusMessage = "Please sign in to your Astralyn account to make purchases.";
      this.render();
      this.cb.onRequireSignIn?.();
      return { ok: false, error: this.statusMessage };
    }
    this.busyProductId = productId;
    this.statusMessage = null;
    this.render();
    try {
      const res = await this.billing.purchaseProduct(productId);
      if (!res.ok) {
        this.statusIsError = true;
        this.statusMessage = res.error ?? "Purchase could not be completed.";
        return res;
      }
      if (res.pending) {
        this.statusIsError = false;
        this.statusMessage = "Payment pending store approval. K-Ching will arrive automatically.";
        return res;
      }
      if (typeof res.kching_balance === "number") {
        this.kchingBalance = res.kching_balance;
      }
      if (res.blessing_expires_at_ms !== undefined) {
        this.blessingExpiresAtMs = res.blessing_expires_at_ms;
      }
      this.statusIsError = false;
      this.statusMessage = `Granted +${(res.total_kching_granted ?? 0).toLocaleString()} K-Ching!`;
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
    if (!this.online.isAuthenticated()) {
      this.statusIsError = true;
      this.statusMessage = "Please sign in to convert K-Ching into Astrals.";
      this.render();
      return { ok: false, error: this.statusMessage };
    }
    this.busyProductId = `convert:${amountKc}`;
    this.statusMessage = null;
    this.render();
    try {
      const res = await this.online.convertKChingToAstrals(amountKc);
      if (!res.ok) {
        this.statusIsError = true;
        this.statusMessage = res.error ?? "Conversion failed.";
        return res;
      }
      if (typeof res.kching_balance === "number") this.kchingBalance = res.kching_balance;
      if (typeof res.astrals === "number") this.astrals = res.astrals;
      this.statusIsError = false;
      this.statusMessage = `Converted ${amountKc.toLocaleString()} K-Ching into +${amountKc.toLocaleString()} Astrals!`;
      this.cb.onBalanceUpdated({
        kchingBalance: res.kching_balance,
        astrals: res.astrals,
      });
      this.cb.onLog?.(`[STORE] Converted ${amountKc} K-Ching -> ${amountKc} Astrals.`);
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
    this.render();
    try {
      const res = await this.billing.restorePurchases();
      if (!res.ok) {
        this.statusIsError = true;
        this.statusMessage = res.error ?? "Restore failed.";
      } else {
        if (typeof res.kching_balance === "number") this.kchingBalance = res.kching_balance;
        if (typeof res.astrals === "number") this.astrals = res.astrals;
        if (res.blessing_expires_at_ms !== undefined) {
          this.blessingExpiresAtMs = res.blessing_expires_at_ms;
        }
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
    this.rootEl.addEventListener("click", (e) => {
      const target = e.target as HTMLElement | null;
      if (!target) return;
      if (target === this.rootEl || target.closest("[data-topup-close]")) {
        this.cb.onClickSfx?.();
        this.close();
        return;
      }
      const tabBtn = target.closest<HTMLButtonElement>("[data-topup-tab]");
      if (tabBtn?.dataset.topupTab) {
        this.cb.onClickSfx?.();
        this.setTab(tabBtn.dataset.topupTab as TopUpModalTab);
        return;
      }
      const buyBtn = target.closest<HTMLButtonElement>("[data-topup-buy]");
      if (buyBtn?.dataset.topupBuy) {
        this.cb.onClickSfx?.();
        void this.buyProduct(buyBtn.dataset.topupBuy);
        return;
      }
      const convBtn = target.closest<HTMLButtonElement>("[data-topup-convert]");
      if (convBtn?.dataset.topupConvert) {
        this.cb.onClickSfx?.();
        void this.convertKc(Number(convBtn.dataset.topupConvert));
        return;
      }
      if (target.closest("[data-topup-restore]")) {
        this.cb.onClickSfx?.();
        void this.triggerRestore();
      }
    });
  }

  private render(): void {
    if (!this.rootEl) return;
    const remDays = this.blessingExpiresAtMs
      ? Math.max(0, Math.ceil((this.blessingExpiresAtMs - Date.now()) / 86_400_000))
      : 0;

    let bodyHtml = "";
    if (this.tab === "store") {
      const cards = this.products
        .map((p) => {
          const price = this.billing.getDisplayPrice(p.product_id, p.display_price_usd);
          const isBusy = this.busyProductId === p.product_id;
          const bonusTag = p.first_time_bonus_available
            ? `<span class="h3-topup-bonus">2× FIRST BONUS (+${p.effective_bonus_kching.toLocaleString()})</span>`
            : p.effective_bonus_kching > 0
              ? `<span class="h3-topup-bonus subtle">+${p.effective_bonus_kching.toLocaleString()} Bonus</span>`
              : p.blessing_days > 0
                ? `<span class="h3-topup-bonus">${remDays > 0 ? `${remDays}d Active · ` : ""}+30 Days</span>`
                : "";
          return `
            <button type="button" class="h3-topup-sku${p.kind === "non_renewing_pass" ? " is-pass" : ""}" data-topup-buy="${p.product_id}" ${this.busyProductId ? "disabled" : ""}>
              <div class="h3-topup-sku-copy">
                <strong>${p.title}</strong>
                <span>${p.subtitle}</span>
                ${bonusTag}
              </div>
              <span class="h3-topup-price">${isBusy ? "..." : price}</span>
            </button>
          `;
        })
        .join("");

      bodyHtml = `
        <div class="h3-topup-list">
          ${this.loading && this.products.length === 0 ? '<p class="h3-topup-empty">Loading store catalog...</p>' : cards || '<p class="h3-topup-empty">Store catalog unavailable while offline.</p>'}
        </div>
        <div class="h3-topup-actions">
          <button type="button" class="h3-auth-secondary-btn" data-topup-restore ${this.busyProductId ? "disabled" : ""}>
            ${this.busyProductId === "restore" ? "Restoring..." : "Restore Purchases"}
          </button>
        </div>
      `;
    } else if (this.tab === "convert") {
      const btns = CONVERT_PRESETS.map((pr) => {
        const canAfford = this.kchingBalance >= pr.kc;
        return `
          <button type="button" class="h3-topup-conv-btn" data-topup-convert="${pr.kc}" ${!canAfford || this.busyProductId ? "disabled" : ""}>
            <strong>${pr.label}</strong>
            <span>${pr.kc.toLocaleString()} K-Ching → ${pr.sub}</span>
          </button>
        `;
      }).join("");
      bodyHtml = `
        <p class="h3-topup-note">Convert K-Ching into Astrals at a guaranteed 1:1 rate (160 Astrals = 1 Wish). Conversions settle atomically on the server.</p>
        <div class="h3-topup-conv-grid">${btns}</div>
      `;
    } else {
      const oddsRows = buildLootBoxOddsSummary()
        .map(
          (o) => `
          <div class="h3-topup-odds-card">
            <div class="h3-topup-odds-head">
              <strong>${o.name}</strong>
              <span>Hard Pity ${o.hardPity} · Soft ${o.softPity} · Spark ${o.sparkCost}</span>
            </div>
            <div class="h3-topup-odds-rows">
              <span>5★ SSR: <b>${o.ssrBasePct}</b> base (${o.ssrConsolidatedPct} incl. pity)</span>
              <span>4★ SR: <b>${o.srBasePct}</b> base (${o.srConsolidatedPct} incl. pity)</span>
              <span>3★ R: <b>${o.rareBasePct}</b> · 2★ U: <b>${o.uncommonBasePct}</b> · 1★ C: <b>${o.commonBasePct}</b></span>
            </div>
          </div>
        `
        )
        .join("");
      bodyHtml = `
        <p class="h3-topup-note">Exact drop probabilities disclosed prior to purchase. Every 10 wishes guarantee at least one 4★ or higher item; 5★ probability ramps steeply starting at soft pity.</p>
        <div class="h3-topup-odds-list" data-topup-odds>${oddsRows}</div>
      `;
    }

    const alertHtml = this.statusMessage
      ? `<div class="h3-topup-status${this.statusIsError ? " is-error" : ""}" role="status">${this.statusMessage}</div>`
      : "";

    this.rootEl.innerHTML = `
      <div class="h3-auth-sheet h3-topup-sheet">
        <div class="h3-auth-handle" aria-hidden="true"></div>
        <div class="h3-auth-head">
          <div class="h3-auth-title-group">
            <h2 class="h3-auth-heading">Astralyn Treasury</h2>
            <p class="h3-auth-subtitle">K-Ching: <b>${this.kchingBalance.toLocaleString()}</b> · Astrals: <b>${this.astrals.toLocaleString()}</b></p>
          </div>
          <button type="button" class="h3-auth-close" data-topup-close aria-label="Close treasury">×</button>
        </div>
        <div class="h3-topup-tabs" role="tablist">
          <button type="button" role="tab" aria-selected="${this.tab === "store"}" class="h3-auth-tab${this.tab === "store" ? " is-active" : ""}" data-topup-tab="store">Top Up</button>
          <button type="button" role="tab" aria-selected="${this.tab === "convert"}" class="h3-auth-tab${this.tab === "convert" ? " is-active" : ""}" data-topup-tab="convert">Convert</button>
          <button type="button" role="tab" aria-selected="${this.tab === "odds"}" class="h3-auth-tab${this.tab === "odds" ? " is-active" : ""}" data-topup-tab="odds">Drop Rates</button>
        </div>
        ${alertHtml}
        ${bodyHtml}
      </div>
    `;
  }
}
