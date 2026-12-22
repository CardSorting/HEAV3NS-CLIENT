/**
 * Celestial Astral Wishes Controller (`ui/wishUi.ts`).
 *
 * Bridges `GachaEngine`, `EconomyLedger`, `buildAttunedBannerPool`, `WishRitualStage`,
 * `WishAudioSynth`, and the main HEAV3NS client (`InventoryController`, `CompanionState`,
 * `CashShopController`, `ElswordRenderer` Live 3D Try-On & `PhotoModeController`).
 */
import { WishAudioSynth } from "../audio/wishAudioSynth.ts";
import {
  buildAttunedBannerPool,
  getBannerSpec,
  type BannerCatalogSources,
} from "../gacha/bannerCatalog.ts";
import { EconomyLedger } from "../gacha/economyLedger.ts";
import { GachaEngine } from "../gacha/gachaEngine.ts";
import type { GachaBannerId, GachaBannerPool, GachaPrizeSpec } from "../gacha/types.ts";
import { renderWishHallDom, type WishDrawerMode } from "../gacha/wishRenderer.ts";
import { WishRitualStage } from "../gacha/wishRitualCanvas.ts";

export interface WishControllerCallbacks {
  ensureCatalogSources: () => Promise<BannerCatalogSources | null>;
  getActiveHeroId: () => string;
  onGrantPrize: (prize: GachaPrizeSpec, equipImmediately: boolean) => void;
  onTryOnPrize3d: (prize: GachaPrizeSpec) => void;
  onOpenPhotoMode: () => void;
  onOpenChange?: (open: boolean) => void;
  onClickSfx?: () => void;
  onLog?: (msg: string) => void;
}

export class WishController {
  private readonly rootEl: HTMLElement;
  private readonly hallEl: HTMLElement;
  private readonly ritualEl: HTMLElement;
  private readonly cb: WishControllerCallbacks;

  public readonly economy: EconomyLedger;
  public readonly engine: GachaEngine;
  public readonly audio = new WishAudioSynth();
  private readonly ritual: WishRitualStage;

  private sources: BannerCatalogSources | null = null;
  private readonly poolCache = new Map<string, GachaBannerPool>();

  private openState = false;
  private activeBannerId: GachaBannerId = "ch1_starlight_choir";
  private resonanceHeroId = "elsword";
  private drawer: WishDrawerMode = "none";
  private toastMsg = "";
  private toastTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(rootEl: HTMLElement, economy: EconomyLedger, cb: WishControllerCallbacks) {
    this.rootEl = rootEl;
    this.economy = economy;
    this.engine = new GachaEngine(economy);
    this.cb = cb;

    this.rootEl.innerHTML = `
      <div class="h3-wish-hall"></div>
      <div class="h3-ritual-root" hidden></div>
    `;
    this.hallEl = this.rootEl.querySelector<HTMLElement>(".h3-wish-hall")!;
    this.ritualEl = this.rootEl.querySelector<HTMLElement>(".h3-ritual-root")!;

    this.ritual = new WishRitualStage(this.ritualEl, this.audio, {
      onEquipPrize: (prize) => {
        this.cb.onGrantPrize(prize, true);
        this.close();
      },
      onOpenPhotoMode: () => {
        this.close();
        this.cb.onOpenPhotoMode();
      },
      onWishAgain: (count) => {
        this.executeWish(count);
      },
      onClose: () => {
        this.render();
      },
    });

    this.economy.onChange(() => {
      if (this.openState && !this.ritual.isActive()) this.render();
    });
    this.engine.onChange(() => {
      if (this.openState && !this.ritual.isActive()) this.render();
    });
  }

  public isOpen(): boolean {
    return this.openState;
  }

  public isRitualActive(): boolean {
    return this.ritual.isActive();
  }

  public setMuted(muted: boolean): void {
    this.audio.setMuted(muted);
  }

  public setActiveHero(heroId: string): void {
    const norm = heroId.trim().toLowerCase() || "elsword";
    this.resonanceHeroId = norm;
    if (this.openState) this.render();
  }

  public async open(bannerId?: GachaBannerId): Promise<void> {
    if (bannerId) this.activeBannerId = bannerId;
    this.resonanceHeroId = this.cb.getActiveHeroId() || this.resonanceHeroId;
    this.drawer = "none";
    this.openState = true;
    this.rootEl.hidden = false;
    this.rootEl.classList.add("is-open");
    document.body.classList.add("wish-open");
    this.cb.onOpenChange?.(true);

    if (!this.sources) {
      this.hallEl.innerHTML = `<div class="h3-wish-loading">✦ Aligning Celestial Resonance Starlight...</div>`;
      this.sources = await this.cb.ensureCatalogSources();
    }
    this.render();
  }

  public close(): void {
    if (!this.openState) return;
    if (this.ritual.isActive()) this.ritual.close();
    this.openState = false;
    this.drawer = "none";
    this.rootEl.classList.remove("is-open");
    this.rootEl.hidden = true;
    document.body.classList.remove("wish-open");
    this.cb.onOpenChange?.(false);
  }

  public async toggle(): Promise<void> {
    if (this.openState) this.close();
    else await this.open();
  }

  private getPool(bannerId: GachaBannerId, heroId: string): GachaBannerPool | null {
    if (!this.sources) return null;
    const key = `${bannerId}::${heroId}`;
    let hit = this.poolCache.get(key);
    if (!hit) {
      hit = buildAttunedBannerPool(bannerId, heroId, this.sources);
      this.poolCache.set(key, hit);
    }
    return hit;
  }

  private showToast(msg: string): void {
    this.toastMsg = msg;
    if (this.toastTimer) clearTimeout(this.toastTimer);
    this.toastTimer = setTimeout(() => {
      this.toastMsg = "";
      if (this.openState && !this.ritual.isActive()) this.render();
    }, 3200);
    if (this.openState && !this.ritual.isActive()) this.render();
  }

  private executeWish(count: 1 | 10): void {
    const pool = this.getPool(this.activeBannerId, this.resonanceHeroId);
    if (!pool) {
      this.showToast("Starlight catalog is still aligning — try again in a moment.");
      return;
    }
    const outcome = this.engine.executeWish(this.activeBannerId, count, this.resonanceHeroId, pool);
    if (!outcome.ok) {
      this.showToast(outcome.error ?? "Unable to cast wish.");
      return;
    }

    // Atomic Commit-Before-Animation: grant every won 3D outfit / mount / pet immediately!
    for (const r of outcome.results) {
      this.cb.onGrantPrize(r.prize, false);
    }

    const fiveCount = outcome.results.filter((r) => r.rarity === 5).length;
    this.cb.onLog?.(
      `[WISH] Cast ${count}× on ${getBannerSpec(this.activeBannerId).title} (${fiveCount}× 5★ · Pity ${outcome.pityAfter.fiveStarPity})`
    );
    this.ritual.start(outcome);
  }

  public render(): void {
    if (!this.openState) return;
    const pool = this.getPool(this.activeBannerId, this.resonanceHeroId);
    if (!pool) return;
    const banner = getBannerSpec(this.activeBannerId);

    renderWishHallDom(
      this.hallEl,
      this.engine,
      banner,
      this.resonanceHeroId,
      pool,
      this.drawer,
      this.toastMsg,
      {
        onSelectBanner: (id) => {
          this.cb.onClickSfx?.();
          this.activeBannerId = id;
          this.drawer = "none";
          this.render();
        },
        onSelectResonanceHero: (heroId) => {
          this.cb.onClickSfx?.();
          this.resonanceHeroId = heroId;
          this.render();
        },
        onWish: (count) => {
          this.executeWish(count);
        },
        onTryOnPrize: (prize) => {
          this.cb.onClickSfx?.();
          this.close();
          this.cb.onTryOnPrize3d(prize);
        },
        onOpenDrawer: (mode) => {
          this.cb.onClickSfx?.();
          this.drawer = mode;
          this.render();
        },
        onClaimDiary: () => {
          const res = this.economy.claimDailyDiary();
          this.showToast(res.ok ? `✦ Claimed ${res.reward?.label}!` : res.error ?? "Already claimed.");
        },
        onClaimCommission: (id) => {
          const res = this.economy.claimCommission(id);
          if (res.ok) this.showToast(`✦ Commission claimed (+${res.astrals} Astrals)!`);
        },
        onClaimDailyBonus: () => {
          const res = this.economy.claimDailyAllClearBonus();
          if (res.ok) this.showToast(`✦ All-Clear Daily Bonus (+${res.astrals} Astrals)!`);
        },
        onRedeemExchange: (offerId) => {
          const res = this.economy.redeemExchangeOffer(offerId, 1);
          this.showToast(res.ok ? "✦ Exchanged cleanly!" : res.error ?? "Exchange unavailable.");
        },
        onActivateBlessing: () => {
          const res = this.economy.activateBlessingPass(30);
          this.showToast(
            `🌙 Blessing of the Astral Sky active! +${res.instantAstrals + res.dailyAstrals} ✦ granted.`
          );
        },
        onClaimDailyBlessing: () => {
          const res = this.economy.claimDailyBlessing();
          if (res.ok) this.showToast(`🌙 Claimed daily Blessing (+${res.astrals} ✦)!`);
        },
        onRedeemSpark: (prize) => {
          const res = this.engine.redeemSpark(this.activeBannerId, prize);
          if (res.ok) {
            this.cb.onGrantPrize(prize, true);
            this.showToast(`🌟 Sparked ${prize.name}! Pity counter preserved.`);
            this.drawer = "none";
          } else {
            this.showToast(res.error ?? "Not enough Starlight Crests.");
          }
        },
        onRedeemStandardSelector: (prize) => {
          const res = this.engine.redeemStandardSelector(prize);
          if (res.ok) {
            this.cb.onGrantPrize(prize, true);
            this.showToast(`👑 Claimed ${prize.name} from the 300-Pull Grand Selector!`);
            this.drawer = "none";
          } else {
            this.showToast(res.error ?? "Selector not ready yet.");
          }
        },
        onSandboxTopUp: () => {
          this.economy.applyDelta({ astrals: 1_600 });
          this.showToast("✦ Sandbox grant: +1,600 Astrals added!");
        },
        onClose: () => {
          this.cb.onClickSfx?.();
          this.close();
        },
      }
    );
  }
}
