/**
 * Celestial Astral Wishes Controller (`ui/wishUi.ts`).
 *
 * Bridges `GachaEngine`, `EconomyLedger`, `buildAttunedBannerPool`, `WishRitualStage`,
 * `WishAudioSynth`, `WishAtmosphereCanvas`, and the main HEAV3NS client (`InventoryController`,
 * `CompanionState`, `CashShopController`, `ElswordRenderer` Live 3D Try-On & `PhotoModeController`).
 */
import { WishAudioSynth } from "../audio/wishAudioSynth.ts";
import {
  GACHA_BANNERS,
  buildAttunedBannerPool,
  getBannerSpec,
  type BannerCatalogSources,
} from "../gacha/bannerCatalog.ts";
import { EconomyLedger } from "../gacha/economyLedger.ts";
import { GachaEngine } from "../gacha/gachaEngine.ts";
import type { DailyCommissionId, GachaBannerId, GachaBannerPool, GachaPrizeSpec } from "../gacha/types.ts";
import { WishAtmosphereCanvas } from "../gacha/wishAtmosphereCanvas.ts";
import {
  WISH_DIARY_TABS,
  WISH_EXCHANGE_TABS,
  renderWishHallDom,
  resolveSmartDiaryTab,
  resolveSmartExchangeTab,
  type WishDiaryTab,
  type WishDrawerMode,
  type WishExchangeTab,
  type WishShatterFilter,
} from "../gacha/wishRenderer.ts";
import { WishRitualStage } from "../gacha/wishRitualCanvas.ts";
import { resolveCdnAssetUrl } from "../net/cdnAssetUrl.ts";
import { generateIdempotencyKey } from "../net/onlineServiceClient.ts";
import type { WishSettlementResult } from "../net/onlineSyncBridge.ts";

export interface WishControllerCallbacks {
  ensureCatalogSources: () => Promise<BannerCatalogSources | null>;
  getActiveHeroId: () => string;
  onGrantPrize: (
    prize: GachaPrizeSpec,
    equipImmediately: boolean,
    options?: { alreadyGranted?: boolean }
  ) => void;
  onSettleWish?: (req: {
    bannerId: GachaBannerId;
    count: 1 | 10;
    heroId: string;
    idempotencyKey: string;
  }) => Promise<WishSettlementResult>;
  onProfileDirty?: (flushNow?: boolean) => void;
  onTryOnPrize3d: (prize: GachaPrizeSpec) => void;
  onOpenPhotoMode: () => void;
  onOpenTreasury?: (tab: "store" | "convert" | "odds") => void;
  onGoToActivity?: (id: DailyCommissionId) => void;
  onOpenChange?: (open: boolean) => void;
  onClickSfx?: () => void;
  onLog?: (msg: string) => void;
}

export class WishController {
  private readonly rootEl: HTMLElement;
  private readonly mediaStageEl: HTMLElement;
  private readonly posterEl: HTMLElement;
  private readonly videoEl: HTMLVideoElement;
  private readonly flashEl: HTMLElement;
  private readonly atmosphere: WishAtmosphereCanvas;
  private readonly hallEl: HTMLElement;
  private readonly ritualEl: HTMLElement;
  private readonly cb: WishControllerCallbacks;

  public readonly economy: EconomyLedger;
  public readonly engine: GachaEngine;
  public readonly audio = new WishAudioSynth();
  private readonly ritual: WishRitualStage;

  private sources: BannerCatalogSources | null = null;
  private readonly poolCache = new Map<string, GachaBannerPool>();
  private envelopePreloaded = false;

  private preloadEnvelopeAssets(): void {
    if (this.envelopePreloaded || typeof Image === "undefined") return;
    this.envelopePreloaded = true;
    for (const url of [
      "/gacha/envelope/env_body.webp",
      "/gacha/envelope/env_flap.webp",
      "/gacha/envelope/env_wax_seal.webp",
      "/gacha/envelope/env_ornament_ring.webp",
      "/gacha/envelope/env_letter_card.webp",
    ]) {
      const img = new Image();
      img.src = resolveCdnAssetUrl(url);
    }
  }

  private openState = false;
  private activeBannerId: GachaBannerId = "ib_starlight_choir";
  private mountedMediaBannerId: GachaBannerId | null = null;
  private resonanceHeroId = "elsword";
  private drawer: WishDrawerMode = "none";
  private exchangeTab: WishExchangeTab = "break";
  private diaryTab: WishDiaryTab = "checkin";
  private shatterFilter: WishShatterFilter = "all";
  private lastRenderedModalKey = "";
  private animateStageNext = false;
  private animateDrawerEnterNext = false;
  private tabTransitionDirNext: -1 | 0 | 1 = 0;
  private drawerCloseTimer: ReturnType<typeof setTimeout> | null = null;
  private pageCloseTimer: ReturnType<typeof setTimeout> | null = null;
  private toastMsg = "";
  private toastTimer: ReturnType<typeof setTimeout> | null = null;
  private wishInFlight = false;

  constructor(rootEl: HTMLElement, economy: EconomyLedger, cb: WishControllerCallbacks) {
    this.rootEl = rootEl;
    this.economy = economy;
    this.engine = new GachaEngine(economy);
    this.cb = cb;

    // 3 persistent layers so clicks/drawers NEVER restart or flicker the living Google Flow video!
    this.rootEl.innerHTML = `
      <div class="h3-wish-media-stage" aria-hidden="true">
        <div class="h3-wish-poster"></div>
        <video class="h3-wish-video" autoplay loop muted playsinline crossorigin="anonymous" preload="auto"></video>
        <div class="h3-wish-light-veil"></div>
        <canvas class="h3-wish-atmo-canvas"></canvas>
        <div class="h3-wish-scrim"></div>
        <div class="h3-wish-banner-flash"></div>
      </div>
      <div class="h3-wish-hall"></div>
      <div class="h3-ritual-root" hidden></div>
    `;
    this.mediaStageEl = this.rootEl.querySelector<HTMLElement>(".h3-wish-media-stage")!;
    this.posterEl = this.rootEl.querySelector<HTMLElement>(".h3-wish-poster")!;
    this.videoEl = this.rootEl.querySelector<HTMLVideoElement>(".h3-wish-video")!;
    this.flashEl = this.rootEl.querySelector<HTMLElement>(".h3-wish-banner-flash")!;
    const atmoCanvas = this.rootEl.querySelector<HTMLCanvasElement>(".h3-wish-atmo-canvas")!;
    this.atmosphere = new WishAtmosphereCanvas(atmoCanvas);
    this.hallEl = this.rootEl.querySelector<HTMLElement>(".h3-wish-hall")!;
    this.ritualEl = this.rootEl.querySelector<HTMLElement>(".h3-ritual-root")!;

    this.videoEl.addEventListener("canplay", () => {
      this.videoEl.classList.add("is-ready");
    });

    // Honkai/Blue Archive pointer parallax + physical stardust wake on the living banner backdrop
    this.rootEl.addEventListener("pointermove", (e) => {
      if (!this.openState || this.ritual.isActive()) return;
      const nx = (e.clientX / Math.max(1, window.innerWidth) - 0.5) * 2;
      const ny = (e.clientY / Math.max(1, window.innerHeight) - 0.5) * 2;
      this.mediaStageEl.style.setProperty("--px", `${(-nx * 9).toFixed(1)}px`);
      this.mediaStageEl.style.setProperty("--py", `${(-ny * 5.5).toFixed(1)}px`);
      this.atmosphere.setPointerNormalized(nx, ny, e.clientX, e.clientY);
    });
    window.addEventListener("resize", () => {
      if (this.openState) this.atmosphere.resize();
    });
    window.addEventListener("keydown", (e) => this.handleKeyDown(e));

    this.ritual = new WishRitualStage(this.ritualEl, this.audio, {
      onEquipPrize: (prize) => {
        this.cb.onGrantPrize(prize, true, { alreadyGranted: true });
        this.cb.onProfileDirty?.(true);
        this.close();
      },
      onOpenPhotoMode: () => {
        this.close();
        this.cb.onOpenPhotoMode();
      },
      onWishAgain: (count) => {
        void this.executeWish(count);
      },
      onOpenExchange: () => {
        this.openDrawerWithSmartRouting("exchange");
      },
      onShatterAllCrystals: () => {
        const res = this.engine.shatterAllCrystals();
        if (res.ok) {
          this.cb.onProfileDirty?.(true);
          const bonus = res.vouchersForged > 0 ? ` · 🎉 FORGED +${res.vouchersForged} 🎫!` : "";
          this.showToast(
            `⚒ Shattered ${res.countBroken} Relics → +${res.astralsGained} ✦ · +${res.shardsGained} ✧${bonus}`
          );
          return `⚒ Broke ${res.countBroken} Relics → +${res.astralsGained} ✦ · +${res.shardsGained} ✧ · Forge Pity ${res.shatterPityProgress}/${res.shatterPityThreshold}${bonus}`;
        }
        return null;
      },
      onClaimAbundanceMilestone: (threshold) => {
        const res = this.engine.claimAbundanceMilestone(threshold);
        if (res.ok && res.milestone) {
          this.cb.onProfileDirty?.(true);
          this.showToast(`🎁 Abundance Bonus Claimed: ${res.milestone.label}!`);
          return true;
        }
        return false;
      },
      getRevealContext: () => {
        const banner = getBannerSpec(this.activeBannerId);
        const pity = this.engine.getLanePity(banner.lane);
        const wallet = this.economy.getWallet();
        const ab = this.engine.getAbundanceMilestoneState();
        const cost1 = this.engine.getPullCost(banner.id, 1);
        const cost10 = this.engine.getPullCost(banner.id, 10);
        const aff1 = this.economy.canAffordPull(cost1.currencyKind, cost1.ticketCost, cost1.singleCostAstrals);
        const aff10 = this.economy.canAffordPull(cost10.currencyKind, cost10.ticketCost, cost10.singleCostAstrals);
        const icon = banner.currencyKind === "limited" ? "🎫" : "🎟️";
        const haveTickets = banner.currencyKind === "limited" ? wallet.limitedVouchers : wallet.standardTickets;
        const cost1Label = haveTickets >= 1 ? `${icon} 1` : `✦ ${cost1.singleCostAstrals}`;
        const cost10Label =
          haveTickets >= cost10.ticketCost
            ? `${icon} ${cost10.ticketCost}`
            : aff10.ticketsToUse > 0
              ? `${icon}${aff10.ticketsToUse} + ✦${aff10.astralsNeeded.toLocaleString()}`
              : `✦ ${banner.rules.tenCostAstrals.toLocaleString()}`;
        const pool = this.getPool(this.activeBannerId, this.resonanceHeroId);
        const pouch = this.engine.getCrystalPouchSummary();
        return {
          pityCurrent: pity.fiveStarPity,
          softPityStart: banner.rules.softPityStart,
          hardPity: banner.rules.hardPity,
          guaranteedFeatured: pity.guaranteedFeaturedFiveStar,
          crestsCurrent: this.engine.getBannerCrests(banner.id),
          sparkThreshold: banner.rules.sparkThreshold,
          claimableMilestone: ab.firstClaimable,
          nextMilestone: ab.nextTarget,
          totalWishes: ab.totalWishes,
          featuredTeaser: pool?.featuredSuperRare[0] ?? null,
          cost1Label,
          cost10Label,
          canWish1: aff1.ok,
          canWish10: aff10.ok,
          isDepartureDone: banner.id === "departure_skies" && this.engine.isDepartureCompleted(),
          crystalCount: pouch.unlockedCount,
          crystalAstrals: pouch.unlockedAstrals,
          crystalShards: pouch.unlockedShards,
          crystalProjectedVouchers: pouch.projectedVouchersOnBreakAll,
          shatterPityProgress: pouch.shatterPityProgress,
          shatterPityThreshold: pouch.shatterPityThreshold,
        };
      },
      onCompleteReveal: (outcome) => {
        const fiveCount = outcome.results.filter((r) => r.rarity === 5).length;
        this.cb.onLog?.(
          `[WISH] Cast ${outcome.count}× on ${getBannerSpec(outcome.bannerId).title} (${fiveCount}× 5★ · Pity ${outcome.pityAfter.fiveStarPity})`
        );
      },
      onClose: () => {
        if (this.openState) {
          this.atmosphere.start();
          void this.videoEl.play().catch(() => undefined);
          this.render();
        }
      },
    });

    this.economy.onChange(() => {
      if (this.openState && !this.ritual.isActive()) this.render();
    });
    this.engine.onChange(() => {
      if (this.openState && !this.ritual.isActive()) this.render();
    });
  }

  private handleKeyDown(e: KeyboardEvent): void {
    if (!this.openState) return;
    if (this.ritual.isActive()) {
      this.ritual.handleKeyDown(e);
      return;
    }
    const tag = (e.target as HTMLElement | null)?.tagName;
    if (tag === "INPUT" || tag === "TEXTAREA") return;

    if (e.key === "Escape") {
      e.preventDefault();
      if (this.drawer !== "none") {
        this.closeDrawerAnimated();
      } else {
        this.cb.onClickSfx?.();
        this.close();
      }
      return;
    }

    if (this.drawer !== "none") {
      if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
        const delta: -1 | 1 = e.key === "ArrowRight" ? 1 : -1;
        if (this.drawer === "exchange") {
          e.preventDefault();
          const idx = WISH_EXCHANGE_TABS.indexOf(this.exchangeTab);
          this.exchangeTab =
            WISH_EXCHANGE_TABS[(idx + delta + WISH_EXCHANGE_TABS.length) % WISH_EXCHANGE_TABS.length];
          this.tabTransitionDirNext = delta;
          this.cb.onClickSfx?.();
          this.render();
        } else if (this.drawer === "diary") {
          e.preventDefault();
          const idx = WISH_DIARY_TABS.indexOf(this.diaryTab);
          this.diaryTab =
            WISH_DIARY_TABS[(idx + delta + WISH_DIARY_TABS.length) % WISH_DIARY_TABS.length];
          this.tabTransitionDirNext = delta;
          this.cb.onClickSfx?.();
          this.render();
        }
      }
      return;
    }

    if (e.key >= "1" && e.key <= String(GACHA_BANNERS.length)) {
      const target = GACHA_BANNERS[Number(e.key) - 1];
      if (target && target.id !== this.activeBannerId) {
        e.preventDefault();
        this.switchBanner(target.id);
      }
      return;
    }

    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      const idx = GACHA_BANNERS.findIndex((b) => b.id === this.activeBannerId);
      const delta = e.key === "ArrowDown" ? 1 : -1;
      const next = GACHA_BANNERS[(idx + delta + GACHA_BANNERS.length) % GACHA_BANNERS.length];
      if (next) this.switchBanner(next.id);
    }
  }

  private triggerBannerFlash(): void {
    this.flashEl.classList.remove("is-flashing");
    void this.flashEl.offsetWidth;
    this.flashEl.classList.add("is-flashing");
  }

  private switchBanner(id: GachaBannerId): void {
    if (id === this.activeBannerId) return;
    this.activeBannerId = id;
    this.drawer = "none";
    this.animateStageNext = true;
    this.audio.playBannerSwitch();
    this.triggerBannerFlash();
    this.render();
  }

  private cancelDrawerCloseTimer(): void {
    if (this.drawerCloseTimer !== null) {
      clearTimeout(this.drawerCloseTimer);
      this.drawerCloseTimer = null;
    }
  }

  private closeDrawerAnimated(): void {
    if (this.drawer === "none") return;
    this.cancelDrawerCloseTimer();
    this.audio.playDrawerToggle(false);
    const drawerEl = this.hallEl.querySelector<HTMLElement>(".h3-wish-drawer");
    const backdropEl = this.hallEl.querySelector<HTMLElement>(".h3-wish-drawer-backdrop");
    if (drawerEl || backdropEl) {
      drawerEl?.classList.remove("is-entering");
      backdropEl?.classList.remove("is-entering");
      drawerEl?.classList.add("is-closing");
      backdropEl?.classList.add("is-closing");
      this.drawerCloseTimer = setTimeout(() => {
        this.drawerCloseTimer = null;
        this.drawer = "none";
        if (this.openState && !this.ritual.isActive()) this.render();
      }, 220);
    } else {
      this.drawer = "none";
      this.render();
    }
  }

  private openDrawerWithSmartRouting(
    mode: WishDrawerMode,
    explicitTab?: WishExchangeTab | WishDiaryTab
  ): void {
    if (mode === "none") {
      this.closeDrawerAnimated();
      return;
    }
    this.cancelDrawerCloseTimer();
    const wasClosed = this.drawer === "none";
    const switchingDrawer = !wasClosed && this.drawer !== mode;
    this.drawer = mode;
    this.animateDrawerEnterNext = wasClosed || switchingDrawer;
    this.tabTransitionDirNext = 0;

    if (mode === "exchange") {
      if (explicitTab === "break" || explicitTab === "shop" || explicitTab === "pass") {
        this.exchangeTab = explicitTab;
      } else {
        const wallet = this.economy.getWallet();
        const pouch = this.engine.getCrystalPouchSummary();
        const offers = this.economy.getExchangeOffers();
        const hasAffordableShopOffer = offers.some(
          (o) => wallet[o.costCurrency] >= o.costAmount && (o.remaining === null || o.remaining > 0)
        );
        const blessingClaimableToday =
          wallet.blessingDaysRemaining > 0 &&
          wallet.blessingClaimedTodayKey !== new Date().toISOString().slice(0, 10);
        this.exchangeTab = resolveSmartExchangeTab({
          unlockedRelics: pouch.unlockedCount,
          hasAffordableShopOffer,
          blessingClaimableToday,
        });
      }
    } else if (mode === "diary") {
      if (explicitTab === "checkin" || explicitTab === "tasks" || explicitTab === "milestones") {
        this.diaryTab = explicitTab;
      } else {
        const diary = this.economy.getDiaryStatus();
        const comms = this.economy.getDailyCommissions();
        const ab = this.engine.getAbundanceMilestoneState();
        const tasksClaimable =
          comms.items.some((c) => c.completed && !c.claimed) ||
          (comms.allCleared && !comms.bonusClaimed);
        this.diaryTab = resolveSmartDiaryTab({
          checkinReady: !diary.claimedToday,
          tasksClaimable,
          milestonesClaimable: ab.claimableCount > 0,
        });
      }
    }
    this.audio.playDrawerToggle(true);
    this.render();
  }

  private syncBannerMedia(bannerId: GachaBannerId): void {
    const banner = getBannerSpec(bannerId);
    this.mediaStageEl.style.setProperty("--b-accent", banner.accentHex);
    this.mediaStageEl.style.setProperty("--b-accent2", banner.secondaryHex);
    this.atmosphere.setTheme(banner.atmosphereTheme);

    if (this.mountedMediaBannerId === bannerId) {
      if (this.videoEl.paused) void this.videoEl.play().catch(() => undefined);
      return;
    }
    this.mountedMediaBannerId = bannerId;
    const artUrl = resolveCdnAssetUrl(banner.bannerArtUrl);
    const videoUrl = resolveCdnAssetUrl(banner.bannerVideoUrl);
    this.posterEl.style.backgroundImage = `url('${artUrl}')`;
    this.videoEl.classList.remove("is-ready");
    this.videoEl.poster = artUrl;
    if (this.videoEl.getAttribute("src") !== videoUrl) {
      this.videoEl.src = videoUrl;
      this.videoEl.load();
    }
    void this.videoEl.play().catch(() => undefined);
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
    if (this.pageCloseTimer !== null) {
      clearTimeout(this.pageCloseTimer);
      this.pageCloseTimer = null;
    }
    this.cancelDrawerCloseTimer();
    if (bannerId) this.activeBannerId = bannerId;
    this.resonanceHeroId = this.cb.getActiveHeroId() || this.resonanceHeroId;
    this.drawer = "none";
    this.animateStageNext = true;
    this.animateDrawerEnterNext = false;
    this.tabTransitionDirNext = 0;
    this.openState = true;
    this.rootEl.classList.remove("is-closing");
    this.rootEl.hidden = false;
    this.rootEl.classList.add("is-open");
    document.body.classList.add("wish-open");
    this.cb.onOpenChange?.(true);
    this.syncBannerMedia(this.activeBannerId);
    this.preloadEnvelopeAssets();
    this.atmosphere.start();
    this.audio.playBannerSwitch();

    if (!this.sources) {
      this.hallEl.innerHTML = `<div class="h3-wish-loading">✦ Aligning Celestial Resonance Starlight...</div>`;
      this.sources = await this.cb.ensureCatalogSources();
    }
    this.render();
  }

  public close(immediate = false): void {
    if (!this.openState) return;
    this.cancelDrawerCloseTimer();
    if (this.pageCloseTimer !== null) {
      clearTimeout(this.pageCloseTimer);
      this.pageCloseTimer = null;
    }
    if (this.ritual.isActive()) this.ritual.close();
    this.atmosphere.stop();
    this.videoEl.pause();
    this.openState = false;
    this.drawer = "none";
    document.body.classList.remove("wish-open");
    this.cb.onOpenChange?.(false);

    if (immediate) {
      this.rootEl.classList.remove("is-open", "is-closing");
      this.rootEl.hidden = true;
      return;
    }

    this.rootEl.classList.remove("is-open");
    this.rootEl.classList.add("is-closing");
    this.pageCloseTimer = setTimeout(() => {
      this.pageCloseTimer = null;
      this.rootEl.classList.remove("is-closing");
      this.rootEl.hidden = true;
    }, 280);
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

  private async executeWish(count: 1 | 10): Promise<void> {
    if (this.wishInFlight) {
      this.showToast("Settling your Celestial Wish...");
      return;
    }
    const bannerId = this.activeBannerId;
    const heroId = this.resonanceHeroId;
    const pool = this.getPool(bannerId, heroId);
    if (!pool) {
      this.showToast("Starlight catalog is still aligning — try again in a moment.");
      return;
    }

    const precheck = this.engine.prevalidateWish(bannerId, count);
    if (!precheck.ok) {
      if (/insufficient|astrals/i.test(precheck.error ?? "")) {
        this.openDrawerWithSmartRouting("exchange");
      }
      this.showToast(precheck.error ?? "Unable to cast wish.");
      return;
    }

    this.wishInFlight = true;
    let settled: WishSettlementResult = { ok: true, settledOnline: false };
    try {
      if (this.cb.onSettleWish) {
        settled = await this.cb.onSettleWish({
          bannerId,
          count,
          heroId,
          idempotencyKey: generateIdempotencyKey("wish"),
        });
        if (!settled.ok) {
          if (settled.wallet) {
            this.economy.reconcileAuthoritativeWallet(settled.wallet);
          }
          if (/insufficient|astrals/i.test(settled.error ?? "")) {
            this.openDrawerWithSmartRouting("exchange");
          }
          this.showToast(settled.error ?? "Wish could not be completed by server.");
          return;
        }
      }

      const outcome = this.engine.executeWish(bannerId, count, heroId, pool, {
        serverSettled: settled.settledOnline,
        authoritativeWallet: settled.wallet,
        spentTickets: settled.spent_tickets,
        spentAstrals: settled.spent_astrals,
        receiptId: settled.tx_id,
      });
      if (!outcome.ok) {
        if (/insufficient|astrals/i.test(outcome.error ?? "")) {
          this.openDrawerWithSmartRouting("exchange");
        }
        this.showToast(outcome.error ?? "Unable to cast wish.");
        return;
      }

      // Atomic Commit-Before-Animation: grant every won 3D outfit / weapon / mount / pet immediately
      // and flush authoritative inventory + companions + gacha state straight to the cloud profile!
      for (const r of outcome.results) {
        this.cb.onGrantPrize(r.prize, false);
      }
      this.cb.onProfileDirty?.(true);

      // Pause background hall media while full-screen Celestial Ritual takes over (0 dual decode cost & 0 chat spoiler!)
      this.atmosphere.stop();
      this.videoEl.pause();
      this.ritual.start(outcome);
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Wish failed due to a network error.";
      this.showToast(msg);
    } finally {
      this.wishInFlight = false;
    }
  }

  public render(): void {
    if (!this.openState) return;
    this.syncBannerMedia(this.activeBannerId);
    const pool = this.getPool(this.activeBannerId, this.resonanceHeroId);
    if (!pool) return;
    const banner = getBannerSpec(this.activeBannerId);
    const animateStage = this.animateStageNext;
    const animateDrawerEnter = this.animateDrawerEnterNext;
    const tabTransitionDir = this.tabTransitionDirNext;
    this.animateStageNext = false;
    this.animateDrawerEnterNext = false;
    this.tabTransitionDirNext = 0;

    // Preserve scroll position inside panoramic modals across in-place actions (lock/break/buy/claim)
    const nextModalKey = `${this.drawer}:${this.exchangeTab}:${this.diaryTab}`;
    const prevBodyScrollTop =
      nextModalKey === this.lastRenderedModalKey
        ? (this.hallEl.querySelector<HTMLElement>(".h3-wd-body")?.scrollTop ?? 0)
        : 0;
    this.lastRenderedModalKey = nextModalKey;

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
          this.switchBanner(id);
        },
        onSelectResonanceHero: (heroId) => {
          this.cb.onClickSfx?.();
          this.resonanceHeroId = heroId;
          this.animateStageNext = true;
          this.render();
        },
        onWish: (count) => {
          void this.executeWish(count);
        },
        onTryOnPrize: (prize) => {
          this.cb.onClickSfx?.();
          this.close(true);
          this.cb.onTryOnPrize3d(prize);
        },
        onOpenDrawer: (mode, initialTab) => {
          this.openDrawerWithSmartRouting(mode, initialTab);
        },
        onChangeExchangeTab: (tab) => {
          if (tab === this.exchangeTab) return;
          const prevIdx = WISH_EXCHANGE_TABS.indexOf(this.exchangeTab);
          const nextIdx = WISH_EXCHANGE_TABS.indexOf(tab);
          this.tabTransitionDirNext = nextIdx >= prevIdx ? 1 : -1;
          this.cb.onClickSfx?.();
          this.exchangeTab = tab;
          this.render();
        },
        onChangeDiaryTab: (tab) => {
          if (tab === this.diaryTab) return;
          const prevIdx = WISH_DIARY_TABS.indexOf(this.diaryTab);
          const nextIdx = WISH_DIARY_TABS.indexOf(tab);
          this.tabTransitionDirNext = nextIdx >= prevIdx ? 1 : -1;
          this.cb.onClickSfx?.();
          this.diaryTab = tab;
          this.render();
        },
        onChangeShatterFilter: (filter) => {
          this.cb.onClickSfx?.();
          this.shatterFilter = filter;
          this.render();
        },
        onClaimDiary: () => {
          const res = this.economy.claimDailyDiary();
          if (res.ok) this.cb.onProfileDirty?.(true);
          this.showToast(res.ok ? `✦ Claimed ${res.reward?.label}!` : res.error ?? "Already claimed.");
        },
        onClaimDailyFreeVoucher: () => {
          const res = this.economy.claimDailyFreeVoucher();
          if (res.ok) {
            this.cb.onProfileDirty?.(true);
            this.audio.playReveal(4);
            this.showToast("🎁 Daily Abundance Gift: +1 🎫 Starlight Voucher claimed!");
          } else {
            this.showToast(res.error ?? "Already claimed today.");
          }
        },
        onClaimAbundanceMilestone: (threshold) => {
          const res = this.engine.claimAbundanceMilestone(threshold);
          if (res.ok && res.milestone) {
            this.cb.onProfileDirty?.(true);
            this.audio.playReveal(5);
            this.showToast(`🎁 Claimed: ${res.milestone.label}!`);
          } else {
            this.showToast(res.error ?? "Not ready yet.");
          }
        },
        onClaimAllAbundanceMilestones: () => {
          const state = this.engine.getAbundanceMilestoneState();
          let claimed = 0;
          for (const item of state.items) {
            if (item.canClaim && this.engine.claimAbundanceMilestone(item.threshold).ok) {
              claimed += 1;
            }
          }
          if (claimed > 0) {
            this.cb.onProfileDirty?.(true);
            this.audio.playReveal(5);
            this.showToast(`🎁 Claimed ${claimed} Milestone Chests!`);
          }
        },
        onClaimCommission: (id) => {
          const res = this.economy.claimCommission(id);
          if (res.ok) {
            this.cb.onProfileDirty?.(true);
            this.showToast(`✦ +${res.astrals} Astrals!`);
          }
        },
        onGoToCommission: (id) => {
          this.cb.onClickSfx?.();
          this.close(true);
          this.cb.onGoToActivity?.(id);
        },
        onClaimDailyBonus: () => {
          const res = this.economy.claimDailyAllClearBonus();
          if (res.ok) {
            this.cb.onProfileDirty?.(true);
            this.showToast(`🎁 +${res.astrals} Astrals!`);
          }
        },
        onClaimAllDaily: () => {
          const comms = this.economy.getDailyCommissions();
          let totalAstrals = 0;
          for (const item of comms.items) {
            if (item.completed && !item.claimed) {
              const r = this.economy.claimCommission(item.id);
              if (r.ok) totalAstrals += r.astrals;
            }
          }
          if (comms.allCleared && !comms.bonusClaimed) {
            const b = this.economy.claimDailyAllClearBonus();
            if (b.ok) totalAstrals += b.astrals;
          }
          if (totalAstrals > 0) {
            this.cb.onProfileDirty?.(true);
            this.audio.playReveal(4);
            this.showToast(`⚡ Claimed All: +${totalAstrals} ✦!`);
          }
        },
        onRedeemExchange: (offerId) => {
          const res = this.economy.redeemExchangeOffer(offerId, 1);
          if (res.ok) this.cb.onProfileDirty?.(true);
          this.showToast(res.ok ? "✦ Exchanged cleanly!" : res.error ?? "Exchange unavailable.");
        },
        onShatterCrystal: (itemId, qty) => {
          const res = this.engine.shatterCrystal(itemId, qty);
          if (res.ok) {
            this.cb.onProfileDirty?.(true);
            this.audio.playCrystalShatter();
            const bonus = res.vouchersForged > 0 ? ` · 🎉 FORGED +${res.vouchersForged} 🎫!` : "";
            this.showToast(
              `⚒ Broke ${res.countBroken}× ${res.name} → +${res.astralsGained} ✦ · +${res.shardsGained} ✧${bonus}`
            );
          } else {
            this.showToast(res.error ?? "Cannot break crystal.");
          }
        },
        onShatterByGrade: (grade) => {
          const res = this.engine.shatterByGrade(grade);
          if (res.ok) {
            this.cb.onProfileDirty?.(true);
            this.audio.playCrystalShatter();
            const bonus = res.vouchersForged > 0 ? ` · 🎉 FORGED +${res.vouchersForged} 🎫!` : "";
            this.showToast(
              `⚒ Broke ${res.countBroken} ${res.name}s → +${res.astralsGained} ✦ · +${res.shardsGained} ✧${bonus}`
            );
          } else {
            this.showToast(res.error ?? "No unlocked relics in this grade.");
          }
        },
        onShatterAllCrystals: () => {
          const res = this.engine.shatterAllCrystals();
          if (res.ok) {
            this.cb.onProfileDirty?.(true);
            this.audio.playCrystalShatter();
            const bonus = res.vouchersForged > 0 ? ` · 🎉 FORGED +${res.vouchersForged} 🎫!` : "";
            this.showToast(
              `⚒ Shattered ${res.countBroken} Relics → +${res.astralsGained} ✦ · +${res.shardsGained} ✧${bonus}`
            );
          } else {
            this.showToast(res.error ?? "No unlocked relics held.");
          }
        },
        onToggleCrystalLock: (itemId) => {
          this.cb.onClickSfx?.();
          const nowLocked = this.engine.toggleCrystalLock(itemId);
          this.cb.onProfileDirty?.(false);
          this.showToast(nowLocked ? "🔒 Relic locked (protected from Break All)." : "🔓 Relic unlocked.");
        },
        onActivateBlessing: () => {
          if (this.cb.onOpenTreasury) {
            this.cb.onOpenTreasury("store");
            return;
          }
          const res = this.economy.activateBlessingPass(30);
          this.cb.onProfileDirty?.(true);
          this.showToast(
            `🌙 Blessing of the Astral Sky active! +${res.instantAstrals + res.dailyAstrals} ✦ granted.`
          );
        },
        onClaimDailyBlessing: () => {
          const res = this.economy.claimDailyBlessing();
          if (res.ok) {
            this.cb.onProfileDirty?.(true);
            this.showToast(`🌙 Claimed daily Blessing (+${res.astrals} ✦)!`);
          }
        },
        onRedeemSpark: (prize) => {
          const res = this.engine.redeemSpark(this.activeBannerId, prize);
          if (res.ok) {
            this.cb.onGrantPrize(prize, true);
            this.cb.onProfileDirty?.(true);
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
            this.cb.onProfileDirty?.(true);
            this.showToast(`👑 Claimed ${prize.name} from the 300-Pull Grand Selector!`);
            this.drawer = "none";
          } else {
            this.showToast(res.error ?? "Selector not ready yet.");
          }
        },
        onSandboxTopUp: () => {
          if (this.cb.onOpenTreasury) {
            this.cb.onOpenTreasury("convert");
            return;
          }
          this.economy.applyDelta({ astrals: 1_600 });
          this.showToast("✦ Sandbox grant: +1,600 Astrals added!");
        },
        onClose: () => {
          this.cb.onClickSfx?.();
          this.close();
        },
      },
      {
        animateStage,
        animateDrawerEnter,
        tabTransitionDir,
        exchangeTab: this.exchangeTab,
        diaryTab: this.diaryTab,
        shatterFilter: this.shatterFilter,
      }
    );

    if (prevBodyScrollTop > 0) {
      const nextBody = this.hallEl.querySelector<HTMLElement>(".h3-wd-body");
      if (nextBody) nextBody.scrollTop = prevBodyScrollTop;
    }
  }
}
