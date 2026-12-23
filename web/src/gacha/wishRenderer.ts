/**
 * Full-Bleed Triple-AAA Narrative Social Roleplay Astral Wishes Banner Hall Renderer (`gacha/wishRenderer.ts`).
 *
 * Designed after Genshin Impact, Honkai: Star Rail, Zenless Zone Zero & Blue Archive:
 *   - Luminous Left Banner Rail with animated accent indicator, hotkey numbers (1–5) & live badges
 *   - Open Editorial Center Stage with Hero Resonance Selector (8 heroes) & 3D-Tilting Featured SSR Cards
 *   - Full-Width Panoramic Tabbed Modals with Smooth Directional Tab Transitions, Labeled Icon Pedagogy,
 *     Interactive Visual Cues, and Direct `Go ➜` Deep-Links (Rates & History Removed):
 *       * `exchange` — `⚒ Break` (Gems → Astrals+Shards + 50→Free Wish), `🎫 Shop` (Trade → Tickets), `🌙 Pass`
 *       * `diary`    — `📅 7-Day` Streak Calendar, `⚡ Daily` 3-Step Track + `Go ➜`, `🎁 Chests` Wish Milestones
 *       * `spark`    — Full-Width Holographic 5★ Selector (`🌟 Spark` / `👑 300 Pick`)
 */
import { getHeroDisplayName, getHeroPortraitUrl } from "../branding/brandIdentity.ts";
import { CASHSHOP_HERO_ORDER } from "../cashshop/cashShopState.ts";
import { resolveCdnAssetUrl } from "../net/cdnAssetUrl.ts";
import { bindDragScroll } from "../ui/touchDragScroll.ts";
import type { GachaEngine } from "./gachaEngine.ts";
import type {
  CrystalFillerGrade,
  DailyCommissionId,
  GachaBannerId,
  GachaBannerPool,
  GachaBannerSpec,
  GachaPrizeSpec,
  StarlightDiaryDay,
} from "./types.ts";

export type WishDrawerMode = "none" | "exchange" | "diary" | "spark";
export type WishExchangeTab = "break" | "shop" | "pass";
export type WishDiaryTab = "checkin" | "tasks" | "milestones";
export type WishShatterFilter = "all" | CrystalFillerGrade;

export const WISH_EXCHANGE_TABS: readonly WishExchangeTab[] = Object.freeze(["break", "shop", "pass"]);
export const WISH_DIARY_TABS: readonly WishDiaryTab[] = Object.freeze(["checkin", "tasks", "milestones"]);

export interface WishRenderOptions {
  readonly animateStage?: boolean;
  /** True ONLY when transitioning from closed (`none`) to open — prevents re-flashing the modal frame on inner clicks. */
  readonly animateDrawerEnter?: boolean;
  /** Directional slide (-1 left, 0 none, +1 right) applied ONLY to inner tab body on tab switches. */
  readonly tabTransitionDir?: -1 | 0 | 1;
  readonly exchangeTab?: WishExchangeTab;
  readonly diaryTab?: WishDiaryTab;
  readonly shatterFilter?: WishShatterFilter;
  readonly focusedFeaturedIndex?: number;
}

export interface WishDomActions {
  onSelectBanner: (id: GachaBannerId) => void;
  onSelectResonanceHero: (heroId: string) => void;
  onWish: (count: 1 | 10) => void;
  onTryOnPrize: (prize: GachaPrizeSpec) => void;
  onOpenDrawer: (mode: WishDrawerMode, initialTab?: WishExchangeTab | WishDiaryTab) => void;
  onChangeExchangeTab?: (tab: WishExchangeTab) => void;
  onChangeDiaryTab?: (tab: WishDiaryTab) => void;
  onChangeShatterFilter?: (filter: WishShatterFilter) => void;
  onClaimDiary: () => void;
  onClaimDailyFreeVoucher?: () => void;
  onClaimAbundanceMilestone?: (threshold: number) => void;
  onClaimAllAbundanceMilestones?: () => void;
  onClaimCommission: (id: DailyCommissionId) => void;
  onGoToCommission?: (id: DailyCommissionId) => void;
  onClaimDailyBonus: () => void;
  onClaimAllDaily?: () => void;
  onRedeemExchange: (offerId: string) => void;
  onShatterCrystal?: (itemId: number, qty: number) => void;
  onShatterByGrade?: (grade: CrystalFillerGrade) => void;
  onShatterAllCrystals?: () => void;
  onToggleCrystalLock?: (itemId: number) => void;
  onActivateBlessing: () => void;
  onClaimDailyBlessing: () => void;
  onRedeemSpark: (prize: GachaPrizeSpec) => void;
  onRedeemStandardSelector: (prize: GachaPrizeSpec) => void;
  onSandboxTopUp: () => void;
  onClose: () => void;
}

/** Pure smart-routing selector: picks the most actionable Exchange tab automatically. */
export function resolveSmartExchangeTab(params: {
  unlockedRelics: number;
  hasAffordableShopOffer: boolean;
  blessingClaimableToday: boolean;
}): WishExchangeTab {
  if (params.blessingClaimableToday) return "pass";
  if (params.unlockedRelics > 0) return "break";
  if (params.hasAffordableShopOffer) return "shop";
  return "break";
}

/** Pure smart-routing selector: opens Rewards directly on the first tab with a ready reward. */
export function resolveSmartDiaryTab(params: {
  checkinReady: boolean;
  tasksClaimable: boolean;
  milestonesClaimable: boolean;
}): WishDiaryTab {
  if (params.checkinReady) return "checkin";
  if (params.tasksClaimable) return "tasks";
  if (params.milestonesClaimable) return "milestones";
  return "checkin";
}

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function formatCountdown(iso: string | null): string {
  if (!iso) return "Permanent";
  const ms = Date.parse(iso) - Date.now();
  if (!Number.isFinite(ms) || ms <= 0) return "Soon";
  const days = Math.floor(ms / 86_400_000);
  const hrs = Math.floor((ms % 86_400_000) / 3_600_000);
  return `${days}d ${hrs}h`;
}

function slotIconForPrize(p: GachaPrizeSpec): string {
  if (p.kind === "crystal_filler") return "💎";
  if (p.kind === "ib_weapon") return "⚔";
  if (p.kind === "riding_mount") return "🐎";
  if (p.kind === "spirit_pet") return "🐾";
  if (p.equipSlot === "back_acc") return "🪽";
  if (p.equipSlot === "head_acc" || p.equipSlot === "face_mid") return "👑";
  if (p.equipSlot === "costume_hair") return "✨";
  if (p.kind === "ib_body_piece") return "💎";
  if (p.kind === "dungeon_equipment") return "🛡";
  return "✦";
}

function formatDiaryDayReward(d: StarlightDiaryDay): { amount: string; unit: string } {
  if (d.astrals && d.astrals > 0) return { amount: `+${d.astrals}`, unit: "Astrals" };
  if (d.limitedVouchers && d.limitedVouchers > 0) {
    return { amount: `×${d.limitedVouchers}`, unit: d.limitedVouchers === 1 ? "Voucher" : "Vouchers" };
  }
  if (d.standardTickets && d.standardTickets > 0) {
    return { amount: `×${d.standardTickets}`, unit: d.standardTickets === 1 ? "Ticket" : "Tickets" };
  }
  return { amount: d.label, unit: "" };
}

function formatCompactCommissionVisual(id: DailyCommissionId): {
  action: string;
  target: string;
  keys: string;
} {
  switch (id) {
    case "visit_realm":
      return { action: "Visit a Realm", target: "Open World Map", keys: "N" };
    case "pose_or_photo":
      return { action: "Take a Photo", target: "Pose or Camera", keys: "B · F9" };
    case "companion_or_story":
      return { action: "Pets or Rooms", target: "Interact Once", keys: "U · T" };
  }
}

function formatCompactMilestoneRewards(m: {
  astrals?: number;
  limitedVouchers?: number;
  standardTickets?: number;
  radiantStardust?: number;
}): string {
  const chips: string[] = [];
  if (m.limitedVouchers) chips.push(`<span class="h3-rew-pill gold">+${m.limitedVouchers} 🎫</span>`);
  if (m.standardTickets) chips.push(`<span class="h3-rew-pill sky">+${m.standardTickets} 🎟️</span>`);
  if (m.astrals) chips.push(`<span class="h3-rew-pill cyan">+${m.astrals} ✦</span>`);
  if (m.radiantStardust) chips.push(`<span class="h3-rew-pill violet">+${m.radiantStardust} ✨</span>`);
  return chips.join("");
}

/** Attaches smooth GPU-composited 3D perspective tilt + dynamic prismatic glare to AAA cards. */
export function attachHoloTilt(el: HTMLElement, maxDeg = 10): void {
  const onMove = (e: PointerEvent) => {
    const rect = el.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    const px = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    const py = Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height));
    const ry = (px - 0.5) * 2 * maxDeg;
    const rx = (0.5 - py) * 2 * maxDeg;
    el.style.setProperty("--rx", `${rx.toFixed(2)}deg`);
    el.style.setProperty("--ry", `${ry.toFixed(2)}deg`);
    el.style.setProperty("--gx", `${Math.round(px * 100)}%`);
    el.style.setProperty("--gy", `${Math.round(py * 100)}%`);
    el.classList.add("is-tilting");
  };
  const onLeave = () => {
    el.style.setProperty("--rx", "0deg");
    el.style.setProperty("--ry", "0deg");
    el.style.setProperty("--gx", "50%");
    el.style.setProperty("--gy", "50%");
    el.classList.remove("is-tilting");
  };
  el.addEventListener("pointermove", onMove);
  el.addEventListener("pointerleave", onLeave);
}

export function renderWishHallDom(
  container: HTMLElement,
  engine: GachaEngine,
  activeBanner: GachaBannerSpec,
  activeHeroId: string,
  pool: GachaBannerPool,
  drawer: WishDrawerMode,
  toastMsg: string,
  actions: WishDomActions,
  opts: WishRenderOptions = {}
): void {
  const wallet = engine.economy.getWallet();
  const pity = engine.getLanePity(activeBanner.lane);
  const crests = engine.getBannerCrests(activeBanner.id);
  const selector = engine.getStandardSelectorState();
  const abundance = engine.getAbundanceMilestoneState();
  const crystalPouch = engine.getCrystalPouchSummary();
  const canClaimFreeDaily = engine.economy.canClaimDailyFreeVoucher();
  const diary = engine.economy.getDiaryStatus();
  const comms = engine.economy.getDailyCommissions();
  const disc = engine.economy.getDiscoverySummary();
  const offers = engine.economy.getExchangeOffers();

  const checkinReady = !diary.claimedToday;
  const tasksClaimableCount =
    comms.items.filter((c) => c.completed && !c.claimed).length +
    (comms.allCleared && !comms.bonusClaimed ? 1 : 0);
  const unclaimedCount = (checkinReady ? 1 : 0) + tasksClaimableCount + abundance.claimableCount;

  const blessingTodayClaimable =
    wallet.blessingDaysRemaining > 0 &&
    wallet.blessingClaimedTodayKey !== new Date().toISOString().slice(0, 10);
  const affordableOffersCount = offers.filter(
    (o) => wallet[o.costCurrency] >= o.costAmount && (o.remaining === null || o.remaining > 0)
  ).length;
  const exchangeActionableCount =
    (crystalPouch.unlockedCount > 0 ? 1 : 0) +
    (affordableOffersCount > 0 ? 1 : 0) +
    (blessingTodayClaimable ? 1 : 0);

  const isDepartureDone = activeBanner.id === "departure_skies" && engine.isDepartureCompleted();
  const isSoftPityActive = pity.fiveStarPity >= activeBanner.rules.softPityStart;
  const exchangeTab: WishExchangeTab = opts.exchangeTab ?? "break";
  const diaryTab: WishDiaryTab = opts.diaryTab ?? "checkin";
  const shatterFilter: WishShatterFilter = opts.shatterFilter ?? "all";
  const drawerEnterCls = opts.animateDrawerEnter ? " is-entering" : "";
  const tabAnimCls =
    opts.tabTransitionDir === 1
      ? " is-tab-enter-right"
      : opts.tabTransitionDir === -1
        ? " is-tab-enter-left"
        : "";

  const cost1 = engine.getPullCost(activeBanner.id, 1);
  const cost10 = engine.getPullCost(activeBanner.id, 10);
  const afford1 = engine.economy.canAffordPull(cost1.currencyKind, cost1.ticketCost, cost1.singleCostAstrals);
  const afford10 = engine.economy.canAffordPull(cost10.currencyKind, cost10.ticketCost, cost10.singleCostAstrals);

  const ticketIcon = activeBanner.currencyKind === "limited" ? "🎫" : "🎟️";
  const ticketName = activeBanner.currencyKind === "limited" ? "Vouchers" : "Tickets";
  const haveTickets =
    activeBanner.currencyKind === "limited" ? wallet.limitedVouchers : wallet.standardTickets;
  const totalPullsReady = haveTickets + Math.floor(wallet.astrals / Math.max(1, cost1.singleCostAstrals));

  const railHtml = engine
    .getAllBanners()
    .map((b, idx) => {
      const active = b.id === activeBanner.id;
      const doneTag = b.id === "departure_skies" && engine.isDepartureCompleted() ? " · DONE" : "";
      const bPity = engine.getLanePity(b.lane);
      const bSoft = bPity.fiveStarPity >= b.rules.softPityStart;
      return `
        <button type="button" class="h3-wish-tab${active ? " is-active" : ""}" data-wish-banner="${b.id}" style="--b-accent:${b.accentHex};">
          <span class="h3-wt-num">${idx + 1}</span>
          <img class="h3-wt-thumb" src="${escapeHtml(resolveCdnAssetUrl(b.bannerArtUrl))}" alt="" loading="lazy" />
          <div class="h3-wt-copy">
            <span class="h3-wt-tag">${escapeHtml(b.currencyKind === "limited" ? "LIMITED" : b.id === "departure_skies" ? "20% OFF" : "STANDARD")}${doneTag}${bSoft ? " · ⚡" : ""}</span>
            <b>${escapeHtml(b.title)}</b>
          </div>
        </button>
      `;
    })
    .join("");

  const heroPillsHtml = CASHSHOP_HERO_ORDER.map((hid) => {
    const active = hid === activeHeroId;
    const name = getHeroDisplayName(hid, hid);
    return `
      <button type="button" class="h3-res-hero${active ? " is-active" : ""}" data-res-hero="${hid}" title="${escapeHtml(name)}">
        <img src="${escapeHtml(getHeroPortraitUrl(hid))}" alt="${escapeHtml(name)}" />
        <span>${escapeHtml(name)}</span>
      </button>
    `;
  }).join("");

  const featuredList = pool.featuredSuperRare.slice(0, 4);
  const featuredStripHtml = featuredList
    .map((p, idx) => {
      const badge = p.slotTag || (p.kind === "ib_weapon" ? "IB Weapon" : "Super Rare");
      return `
      <button type="button" class="h3-feat-chip h3-holo-card" data-tryon-feat="${idx}" style="--stagger:${idx * 55}ms;" title="Tap to preview ${escapeHtml(p.name)} live in 3D">
        <span class="h3-holo-glare" aria-hidden="true"></span>
        <div class="h3-fc-art-frame">
          <span class="h3-fc-ssr-pip">SSR</span>
          <img src="${escapeHtml(p.icon)}" alt="${escapeHtml(p.name)}" />
        </div>
        <div class="h3-fc-meta">
          <div class="h3-fc-top-row">
            <span class="h3-fc-stars">★★★★★</span>
            <span class="h3-fc-slot">${slotIconForPrize(p)} ${escapeHtml(badge)}</span>
          </div>
          <b>${escapeHtml(p.name)}</b>
          <small>${escapeHtml(p.subtitle)}</small>
        </div>
        <span class="h3-fc-eye">👁 3D</span>
      </button>
    `;
    })
    .join("");

  const pityPct = Math.min(100, Math.round((pity.fiveStarPity / activeBanner.rules.hardPity) * 100));
  const sparkThreshold = activeBanner.rules.sparkThreshold;
  const sparkPct = sparkThreshold > 0 ? Math.min(100, Math.round((crests / sparkThreshold) * 100)) : 0;
  const sparkReady = sparkThreshold > 0 && crests >= sparkThreshold;

  const isLimitedBanner = activeBanner.currencyKind === "limited";
  const modalWalletStripHtml = `
    <div class="h3-wd-wallets" aria-label="Balances">
      <span class="h3-wd-wal relic" title="Gems — Break for Astrals & Shards"><i>💎</i><b>${crystalPouch.totalCount.toLocaleString()}</b><em>Gems</em></span>
      <span class="h3-wd-wal astrals" title="Astrals — Universal Wish Currency"><i>✦</i><b>${wallet.astrals.toLocaleString()}</b><em>Astrals</em></span>
      <span class="h3-wd-wal shards" title="Shards — Trade for Wish Tickets"><i>✧</i><b>${wallet.lumenShards.toLocaleString()}</b><em>Shards</em></span>
      <span class="h3-wd-wal dust" title="Stardust — Trade for Wish Tickets"><i>✨</i><b>${wallet.radiantStardust.toLocaleString()}</b><em>Dust</em></span>
      <span class="h3-wd-wal limited" title="Limited Wish Vouchers"><i>🎫</i><b>${wallet.limitedVouchers}</b><em>Limited</em></span>
      <span class="h3-wd-wal standard" title="Standard Wish Tickets"><i>🎟️</i><b>${wallet.standardTickets}</b><em>Standard</em></span>
    </div>
  `;

  const wishBridgeBarHtml =
    totalPullsReady >= 1 && !isDepartureDone
      ? `<footer class="h3-wd-bridge">
          <div class="h3-wd-bridge-stat">
            <span class="h3-wd-bridge-ico">🌠</span>
            <b>${totalPullsReady}</b>
            <span>${ticketIcon} Ready to Wish</span>
          </div>
          <div class="h3-sh-bridge-ctas">
            <button type="button" class="h3-wish-btn primary" data-wish-pull="1">Wish ×1</button>
            ${totalPullsReady >= 10 ? `<button type="button" class="h3-wish-btn gold h3-cue-pulse" data-wish-pull="10">🌠 WISH ×10 <i class="h3-cue-arrow">➜</i></button>` : ""}
          </div>
        </footer>`
      : "";

  let drawerHtml = "";
  if (drawer === "exchange") {
    let tabBodyHtml = "";
    if (exchangeTab === "break") {
      const pityPctForge = Math.min(
        100,
        Math.round((crystalPouch.shatterPityProgress / crystalPouch.shatterPityThreshold) * 100)
      );
      const filteredRelics = crystalPouch.items.filter(
        (c) => shatterFilter === "all" || c.grade === shatterFilter
      );
      tabBodyHtml = `
        <div class="h3-cue-banner">
          <div class="h3-cb-headline">
            <span class="h3-cb-dot cyan"></span>
            <b>Break Gems for Wish Currency</b>
            <small>🔒 Lock keeps favorites safe</small>
          </div>
          <div class="h3-ped-flow" aria-hidden="true">
            <span class="h3-pf-node cyan">💎 <b>${crystalPouch.unlockedCount}</b><em>Gems</em></span>
            <span class="h3-pf-arrow">➜</span>
            <span class="h3-pf-node gold">⚒ <b>Break</b><em>Tap</em></span>
            <span class="h3-pf-arrow">➜</span>
            <span class="h3-pf-node">✦ + ✧<em>Astrals &amp; Shards</em></span>
            <span class="h3-pf-plus">+</span>
            <span class="h3-pf-node flame">🔥 50 ➜ +1 🎫<em>Free Wish</em></span>
          </div>
        </div>

        <div class="h3-shatter-panel">
          <div class="h3-shatter-hero">
            <div class="h3-shatter-pity">
              <div class="h3-sp-pity-row">
                <span class="h3-sp-pity-main">🔥 Free Wish Meter: <b>${crystalPouch.shatterPityProgress}</b> / ${crystalPouch.shatterPityThreshold}</span>
                <span class="h3-sp-pity-target">${crystalPouch.shatterPityRemaining} left ➜ <b>+1 🎫</b></span>
              </div>
              <div class="h3-grav-bar"><i style="width:${pityPctForge}%"></i></div>
            </div>

            <div class="h3-shatter-head-ctas">
              ${
                crystalPouch.byGrade.fragment.unlockedCount > 0 &&
                crystalPouch.byGrade.fragment.unlockedCount < crystalPouch.unlockedCount
                  ? `<button type="button" class="h3-wish-btn ghost" data-shatter-grade="fragment" title="Break Stones only (keeps Crystals & Star Cores)">🪨 Break Stones (${crystalPouch.byGrade.fragment.unlockedCount})</button>`
                  : ""
              }
              <button type="button" class="h3-wish-btn gold h3-break-all-btn${crystalPouch.unlockedCount > 0 ? " h3-cue-pulse" : ""}" data-shatter-all="1" ${crystalPouch.unlockedCount > 0 ? "" : "disabled"}>
                ${
                  crystalPouch.unlockedCount > 0
                    ? `⚒ Break All <em>+${crystalPouch.unlockedAstrals} ✦ · +${crystalPouch.unlockedShards} ✧${crystalPouch.projectedVouchersOnBreakAll > 0 ? ` · +${crystalPouch.projectedVouchersOnBreakAll} 🎫` : ""}</em><i class="h3-cue-arrow">➜</i>`
                    : crystalPouch.lockedCount > 0
                      ? "🔒 All Locked"
                      : "No Gems Held"
                }
              </button>
            </div>
          </div>

          ${
            crystalPouch.items.length === 0
              ? `<div class="h3-empty-visual">
                  <div class="h3-ev-eq">
                    <span>🌠</span><i>➜</i><span>💎</span><i>➜</i><span>⚒</span><i>➜</i><span>✦ ✧ 🎫</span>
                  </div>
                  <b class="h3-ev-cue">Cast Wishes to collect Gems, then break them here for bonus rolls</b>
                  <button type="button" class="h3-wish-btn gold" data-wish-drawer="none">🌠 Go Wish <i class="h3-cue-arrow">➜</i></button>
                </div>`
              : `
                <div class="h3-tier-filters" role="tablist" aria-label="Relic Grade Filter">
                  ${(
                    [
                      ["all", `All (${crystalPouch.totalCount})`],
                      ["star_core", `⭐ Stars (${crystalPouch.byGrade.star_core.count})`],
                      ["crystal", `💎 Crystals (${crystalPouch.byGrade.crystal.count})`],
                      ["fragment", `🪨 Stones (${crystalPouch.byGrade.fragment.count})`],
                    ] as const
                  )
                    .map(
                      ([key, label]) =>
                        `<button type="button" class="h3-tf-pill${shatterFilter === key ? " is-active" : ""}" data-shatter-filter="${key}">${label}</button>`
                    )
                    .join("")}
                </div>
                <div class="h3-shatter-grid">
                  ${filteredRelics
                    .map(
                      (c) => `
                      <div class="h3-shatter-card grade-${c.grade}${c.locked ? " is-locked" : ""}">
                        <div class="h3-sh-thumb">
                          <img src="${escapeHtml(c.icon)}" alt="${escapeHtml(c.name)}" loading="lazy" />
                          <span class="h3-sh-qty">×${c.count}</span>
                        </div>
                        <div class="h3-sh-info">
                          <b>${escapeHtml(c.name)}</b>
                          <div class="h3-sh-yield">
                            <span>+${c.shatterAstrals} ✦</span>
                            <span>+${c.shatterShards} ✧</span>
                          </div>
                        </div>
                        <div class="h3-sh-actions">
                          <button type="button" class="h3-sh-lock${c.locked ? " is-locked" : ""}" data-shatter-lock="${c.itemId}" title="${c.locked ? "Unlock to allow breaking" : "Lock to protect from Break All"}" aria-label="Lock ${escapeHtml(c.name)}">${c.locked ? "🔒" : "🔓"}</button>
                          <button type="button" class="h3-sh-btn" data-shatter-one="${c.itemId}" data-shatter-qty="1" ${c.locked ? "disabled" : ""} title="Break 1">×1</button>
                          ${c.count > 1 ? `<button type="button" class="h3-sh-btn all" data-shatter-one="${c.itemId}" data-shatter-qty="${c.count}" ${c.locked ? "disabled" : ""} title="Break all ${c.count}">All</button>` : ""}
                        </div>
                      </div>`
                    )
                    .join("")}
                </div>
              `
          }
        </div>
      `;
    } else if (exchangeTab === "shop") {
      tabBodyHtml = `
        <div class="h3-cue-banner">
          <div class="h3-cb-headline">
            <span class="h3-cb-dot gold"></span>
            <b>Trade Stardust &amp; Shards for Wish Tickets</b>
            <small>Tap any glowing gold button to trade</small>
          </div>
          <div class="h3-ped-flow">
            <span class="h3-pf-node violet">✨ <b>${wallet.radiantStardust}</b><em>Stardust</em></span>
            <span class="h3-pf-plus">/</span>
            <span class="h3-pf-node cyan">✧ <b>${wallet.lumenShards}</b><em>Shards</em></span>
            <span class="h3-pf-arrow">➜</span>
            <span class="h3-pf-node gold">🎫 / 🎟️<em>Wish Tickets</em></span>
            ${
              affordableOffersCount === 0 && crystalPouch.unlockedCount > 0
                ? `<button type="button" class="h3-pf-jump" data-exchange-tab="break">💎 Break ${crystalPouch.unlockedCount} Gems for ✧ <i class="h3-cue-arrow">➜</i></button>`
                : ""
            }
          </div>
        </div>
        <div class="h3-shop-grid">
          ${offers
            .map((o) => {
              const costIcon = o.costCurrency === "radiantStardust" ? "✨" : "✧";
              const haveCost = wallet[o.costCurrency];
              const isSoldOut = o.remaining === 0;
              const canBuy = haveCost >= o.costAmount && !isSoldOut;
              const isLimited = o.grantCurrency === "limitedVouchers";
              const fillPct = Math.min(100, Math.round((haveCost / Math.max(1, o.costAmount)) * 100));
              const limitTag =
                o.remaining !== null
                  ? `<span class="h3-sc-tag ${o.remaining > 0 ? "deal" : "sold"}">${o.remaining > 0 ? `🔥 Deal · ${o.remaining}/${o.monthlyLimit}` : `Sold Out`}</span>`
                  : `<span class="h3-sc-tag">∞ Unlimited</span>`;
              const ctaContent = isSoldOut
                ? `<span>✓ Monthly Max</span>`
                : canBuy
                  ? `<span>${costIcon} ${o.costAmount}</span><i class="h3-cue-arrow">➜</i><b>Get ${o.icon} ${o.grantAmount}</b>`
                  : `<span class="h3-sc-short">${costIcon} <em>${haveCost}</em> / ${o.costAmount}</span>`;
              return `
                <div class="h3-shop-card ${isLimited ? "is-limited" : "is-standard"}${canBuy ? " is-ready" : ""}${isSoldOut ? " is-sold" : ""}">
                  <div class="h3-sc-top">
                    <span class="h3-sc-lane">${isLimited ? "LIMITED WISH" : "STANDARD WISH"}</span>
                    ${limitTag}
                  </div>
                  <div class="h3-sc-art">
                    <span class="h3-sc-ico">${o.icon}</span>
                    <b class="h3-sc-amt">×${o.grantAmount}</b>
                  </div>
                  <div class="h3-sc-title">${isLimited ? "Starlight Voucher" : "Wanderer's Ticket"}</div>
                  ${!canBuy && !isSoldOut ? `<div class="h3-grav-bar h3-sc-bar"><i style="width:${fillPct}%"></i></div>` : ""}
                  <button type="button" class="h3-sc-buy${canBuy ? " is-ready" : ""}" data-redeem-offer="${o.id}" ${canBuy ? "" : "disabled"}>
                    ${ctaContent}
                  </button>
                </div>
              `;
            })
            .join("")}
        </div>
      `;
    } else {
      tabBodyHtml = `
        <div class="h3-cue-banner">
          <div class="h3-cb-headline">
            <span class="h3-cb-dot gold"></span>
            <b>30-Day Astrals Pass</b>
            <small>${blessingTodayClaimable ? "Today's +90 ✦ is ready to claim!" : wallet.blessingDaysRemaining > 0 ? `${wallet.blessingDaysRemaining} days active` : "Instant +300 ✦ + daily +90 ✦"}</small>
          </div>
        </div>
        <div class="h3-pass-stage">
          <div class="h3-pass-hero">
            <div class="h3-pass-emblem">
              <span>🌙</span>
              <b class="h3-pass-days">${wallet.blessingDaysRemaining}d Active</b>
            </div>
            <div class="h3-pass-eq">
              <div class="h3-pe-box"><b>+300 ✦</b><span>Instant</span></div>
              <i>+</i>
              <div class="h3-pe-box"><b>90 ✦ × 30d</b><span>Daily Login</span></div>
              <i>=</i>
              <div class="h3-pe-box total"><b>3,000 ✦</b><span>Total Value</span></div>
            </div>
            <div class="h3-pass-ctas">
              ${
                blessingTodayClaimable
                  ? `<button type="button" class="h3-wish-btn gold h3-pass-cta h3-cue-pulse" data-claim-blessing="1">✦ Claim +90 ✦ Today <i class="h3-cue-arrow">➜</i></button>`
                  : `<button type="button" class="h3-wish-btn gold h3-pass-cta" data-activate-blessing="1">🌙 Activate 30-Day Pass <i class="h3-cue-arrow">➜</i></button>`
              }
              <button type="button" class="h3-wish-btn ghost" data-sandbox-topup="1">Exchange K-Ching → Astrals</button>
            </div>
          </div>
        </div>
      `;
    }

    drawerHtml = `
      <div class="h3-wish-drawer-backdrop${drawerEnterCls}" data-wish-drawer="none"></div>
      <div class="h3-wish-drawer is-panoramic${drawerEnterCls}" role="dialog" aria-modal="true" aria-label="Forge and Shop">
        <div class="h3-wd-head">
          <div class="h3-wd-tabs" role="tablist">
            <button type="button" role="tab" aria-selected="${exchangeTab === "break"}" class="h3-wd-tab${exchangeTab === "break" ? " is-active" : ""}" data-exchange-tab="break">
              <span>⚒</span><b>Break</b>${crystalPouch.unlockedCount > 0 ? `<em class="h3-wd-badge cyan">${crystalPouch.unlockedCount}</em>` : ""}
            </button>
            <button type="button" role="tab" aria-selected="${exchangeTab === "shop"}" class="h3-wd-tab${exchangeTab === "shop" ? " is-active" : ""}" data-exchange-tab="shop">
              <span>🎫</span><b>Shop</b>${affordableOffersCount > 0 ? `<em class="h3-wd-badge gold">${affordableOffersCount}</em>` : ""}
            </button>
            <button type="button" role="tab" aria-selected="${exchangeTab === "pass"}" class="h3-wd-tab${exchangeTab === "pass" ? " is-active" : ""}" data-exchange-tab="pass">
              <span>🌙</span><b>Pass</b>${blessingTodayClaimable ? `<em class="h3-wd-badge gold">!</em>` : ""}
            </button>
          </div>
          ${modalWalletStripHtml}
          <button type="button" class="h3-wd-close" data-wish-drawer="none" aria-label="Close">✕</button>
        </div>
        <div class="h3-wd-body">
          <div class="h3-wd-panel${tabAnimCls}">${tabBodyHtml}</div>
        </div>
        ${wishBridgeBarHtml}
      </div>
    `;
  } else if (drawer === "diary") {
    let tabBodyHtml = "";
    if (diaryTab === "checkin") {
      tabBodyHtml = `
        <div class="h3-cue-banner">
          <div class="h3-cb-headline">
            <span class="h3-cb-dot gold"></span>
            <b>${diary.claimedToday ? `Day ${diary.currentDayNumber} Collected — Come Back Tomorrow!` : `Tap Glowing Day ${diary.currentDayNumber} to Collect Today's Gift`}</b>
            <small>7-Day Streak</small>
          </div>
        </div>
        <div class="h3-diary-stage">
          <div class="h3-diary-grid">
            ${diary.days
              .map((d) => {
                const isToday = d.day === diary.currentDayNumber && !diary.claimedToday;
                const isDone =
                  d.day < diary.currentDayNumber ||
                  (d.day === diary.currentDayNumber && diary.claimedToday);
                const isDay7 = d.day === 7;
                const rew = formatDiaryDayReward(d);
                return `
                  <button
                    type="button"
                    class="h3-diary-day${isToday ? " is-today" : ""}${isDone ? " is-done" : ""}${isDay7 ? " is-grand" : ""}"
                    ${isToday ? `data-claim-diary="1"` : "disabled"}
                  >
                    <span class="h3-dd-num">DAY ${d.day}</span>
                    <i class="h3-dd-ico">${d.icon}</i>
                    <b class="h3-dd-amt">${escapeHtml(rew.amount)}</b>
                    <em class="h3-dd-unit">${escapeHtml(rew.unit)}</em>
                    <span class="h3-dd-state">${isDone ? "✓ Done" : isToday ? "👇 TAP" : "Locked"}</span>
                  </button>`;
              })
              .join("")}
          </div>
          <div class="h3-diary-cta-bar">
            <button type="button" class="h3-wish-btn gold h3-diary-claim-btn${!diary.claimedToday ? " h3-cue-pulse" : ""}" data-claim-diary="1" ${diary.claimedToday ? "disabled" : ""}>
              ${diary.claimedToday ? `✓ Day ${diary.currentDayNumber} Collected` : `✦ Collect Day ${diary.currentDayNumber} Gift <i class="h3-cue-arrow">➜</i>`}
            </button>
          </div>
        </div>
      `;
    } else if (diaryTab === "tasks") {
      const bonusReady = comms.allCleared && !comms.bonusClaimed;
      const trackPct = Math.min(100, Math.round((comms.completedCount / 3) * 100));
      tabBodyHtml = `
        <div class="h3-cue-banner">
          <div class="h3-cb-headline">
            <span class="h3-cb-dot cyan"></span>
            <b>Do 3 Quick Activities → Open Bonus Chest (+${comms.bonusAstrals} ✦)</b>
            <small>${comms.completedCount} / 3 Completed Today</small>
          </div>
        </div>
        <div class="h3-daily-stage">
          <div class="h3-daily-track">
            <div class="h3-dt-steps">
              <span class="h3-dt-node${comms.completedCount >= 1 ? " is-lit" : ""}">1</span>
              <span class="h3-dt-node${comms.completedCount >= 2 ? " is-lit" : ""}">2</span>
              <span class="h3-dt-node${comms.completedCount >= 3 ? " is-lit" : ""}">3</span>
              <div class="h3-dt-line"><i style="width:${trackPct}%"></i></div>
            </div>
            <button type="button" class="h3-dt-chest${bonusReady ? " is-ready" : ""}${comms.bonusClaimed ? " is-done" : ""}" data-claim-bonus="1" ${bonusReady ? "" : "disabled"}>
              <span>🎁</span>
              <b>${comms.bonusClaimed ? "✓ Opened" : bonusReady ? `Tap +${comms.bonusAstrals} ✦` : `+${comms.bonusAstrals} ✦`}</b>
            </button>
            ${
              tasksClaimableCount >= 2
                ? `<button type="button" class="h3-wish-btn gold h3-cue-pulse" data-claim-all-daily="1">✦ Claim All (${tasksClaimableCount}) <i class="h3-cue-arrow">➜</i></button>`
                : ""
            }
          </div>

          <div class="h3-daily-grid">
            ${comms.items
              .map((c) => {
                const vis = formatCompactCommissionVisual(c.id);
                const ready = c.completed && !c.claimed;
                return `
                  <div class="h3-daily-card${ready ? " is-ready" : ""}${c.claimed ? " is-done" : ""}">
                    <span class="h3-dc-key">${vis.keys}</span>
                    <i class="h3-dc-ico">${c.icon}</i>
                    <b class="h3-dc-name">${vis.action}</b>
                    <small class="h3-dc-sub">${vis.target}</small>
                    <span class="h3-dc-rew">+${c.rewardAstrals} ✦</span>
                    ${
                      ready
                        ? `<button type="button" class="h3-wish-btn gold h3-cue-pulse" data-claim-comm="${c.id}">✦ Claim +${c.rewardAstrals} ✦</button>`
                        : c.claimed
                          ? `<button type="button" class="h3-wish-btn ghost" disabled>✓ Claimed</button>`
                          : `<button type="button" class="h3-wish-btn primary" data-go-comm="${c.id}">Go <i class="h3-cue-arrow">➜</i></button>`
                    }
                  </div>
                `;
              })
              .join("")}
          </div>

          <div class="h3-disc-grid">
            <div class="h3-disc-card">
              <span class="h3-disc-ico">🗺️</span>
              <div class="h3-disc-meta">
                <div class="h3-dm-row"><span>Realms Discovered</span><b>${disc.realmsFound} / 16</b></div>
                <div class="h3-grav-bar"><i style="width:${Math.round((disc.realmsFound / 16) * 100)}%"></i></div>
              </div>
              <span class="h3-disc-rew">+160 ✦ each</span>
            </div>
            <div class="h3-disc-card">
              <span class="h3-disc-ico">🎭</span>
              <div class="h3-disc-meta">
                <div class="h3-dm-row"><span>Stories Played</span><b>${disc.storiesCompleted} / 8</b></div>
                <div class="h3-grav-bar"><i style="width:${Math.round((disc.storiesCompleted / 8) * 100)}%"></i></div>
              </div>
              <span class="h3-disc-rew">+160 ✦ each</span>
            </div>
          </div>
        </div>
      `;
    } else {
      const maxThreshold = abundance.items[abundance.items.length - 1]?.threshold ?? 300;
      const totalPct = Math.min(100, Math.round((abundance.totalWishes / Math.max(1, maxThreshold)) * 100));
      const nextThreshold = abundance.nextTarget?.threshold ?? -1;
      tabBodyHtml = `
        <div class="h3-cue-banner">
          <div class="h3-cb-headline">
            <span class="h3-cb-dot gold"></span>
            <b>Cast Wishes Anywhere → Unlock Bonus Chests</b>
            <small>${abundance.claimableCount > 0 ? `${abundance.claimableCount} Ready to Open!` : abundance.nextTarget ? `${abundance.nextTarget.threshold - abundance.totalWishes} more wishes to next chest` : "All Chests Unlocked!"}</small>
          </div>
        </div>
        <div class="h3-mile-stage">
          <div class="h3-mile-bar-card">
            <div class="h3-mb-left">
              <span>🌠</span>
              <b>${abundance.totalWishes}</b>
              <em>/ ${maxThreshold} Wishes</em>
            </div>
            <div class="h3-grav-bar h3-mb-track"><i style="width:${totalPct}%"></i></div>
            ${
              abundance.claimableCount > 1
                ? `<button type="button" class="h3-wish-btn gold h3-cue-pulse" data-claim-all-abundance="1">🎁 Open All (${abundance.claimableCount}) <i class="h3-cue-arrow">➜</i></button>`
                : abundance.firstClaimable
                  ? `<button type="button" class="h3-wish-btn gold h3-cue-pulse" data-claim-abundance="${abundance.firstClaimable.threshold}">🎁 Open Next <i class="h3-cue-arrow">➜</i></button>`
                  : ""
            }
          </div>

          <div class="h3-ab-grid">
            ${abundance.items
              .map((m) => {
                const pct = Math.min(100, Math.round((abundance.totalWishes / m.threshold) * 100));
                const isNext = !m.claimed && !m.canClaim && m.threshold === nextThreshold;
                const remaining = Math.max(0, m.threshold - abundance.totalWishes);
                return `<div class="h3-ab-card${m.canClaim ? " is-ready" : ""}${m.claimed ? " is-done" : ""}${isNext ? " is-next" : ""}">
                  <div class="h3-ab-top">
                    <span class="h3-ab-step">${m.threshold} 🌠</span>
                    ${isNext ? `<span class="h3-ab-next-pip">NEXT</span>` : m.canClaim ? `<span class="h3-ab-ready-pip">READY</span>` : ""}
                  </div>
                  <i>${m.icon}</i>
                  <div class="h3-ab-rews">${formatCompactMilestoneRewards(m)}</div>
                  <div class="h3-grav-bar h3-ab-bar"><i style="width:${pct}%"></i></div>
                  <button type="button" class="h3-wish-btn ${m.canClaim ? "gold h3-cue-pulse" : "ghost"}" data-claim-abundance="${m.threshold}" ${m.canClaim ? "" : "disabled"}>
                    ${m.claimed ? "✓ Opened" : m.canClaim ? "🎁 Tap to Open" : `${remaining} more 🌠`}
                  </button>
                </div>`;
              })
              .join("")}
          </div>
        </div>
      `;
    }

    drawerHtml = `
      <div class="h3-wish-drawer-backdrop${drawerEnterCls}" data-wish-drawer="none"></div>
      <div class="h3-wish-drawer is-panoramic${drawerEnterCls}" role="dialog" aria-modal="true" aria-label="Rewards">
        <div class="h3-wd-head">
          <div class="h3-wd-tabs" role="tablist">
            <button type="button" role="tab" aria-selected="${diaryTab === "checkin"}" class="h3-wd-tab${diaryTab === "checkin" ? " is-active" : ""}" data-diary-tab="checkin">
              <span>📅</span><b>7-Day</b>${checkinReady ? `<em class="h3-wd-badge gold">1</em>` : ""}
            </button>
            <button type="button" role="tab" aria-selected="${diaryTab === "tasks"}" class="h3-wd-tab${diaryTab === "tasks" ? " is-active" : ""}" data-diary-tab="tasks">
              <span>⚡</span><b>Daily</b>${tasksClaimableCount > 0 ? `<em class="h3-wd-badge gold">${tasksClaimableCount}</em>` : ""}
            </button>
            <button type="button" role="tab" aria-selected="${diaryTab === "milestones"}" class="h3-wd-tab${diaryTab === "milestones" ? " is-active" : ""}" data-diary-tab="milestones">
              <span>🎁</span><b>Chests</b>${abundance.claimableCount > 0 ? `<em class="h3-wd-badge gold">${abundance.claimableCount}</em>` : ""}
            </button>
          </div>
          ${modalWalletStripHtml}
          <button type="button" class="h3-wd-close" data-wish-drawer="none" aria-label="Close">✕</button>
        </div>
        <div class="h3-wd-body">
          <div class="h3-wd-panel${tabAnimCls}">${tabBodyHtml}</div>
        </div>
      </div>
    `;
  } else if (drawer === "spark") {
    const isStandardSel = activeBanner.id === "wanderers_atelier";
    const picks = isStandardSel ? pool.standardSuperRare.slice(0, 8) : pool.featuredSuperRare;
    const curProgress = isStandardSel ? selector.progress : crests;
    const maxProgress = isStandardSel ? selector.threshold : sparkThreshold;
    const canClaim = isStandardSel ? selector.canClaim : crests >= sparkThreshold;
    const remaining = Math.max(0, maxProgress - curProgress);
    const pct = Math.min(100, Math.round((curProgress / Math.max(1, maxProgress)) * 100));
    drawerHtml = `
      <div class="h3-wish-drawer-backdrop${drawerEnterCls}" data-wish-drawer="none"></div>
      <div class="h3-wish-drawer is-panoramic${drawerEnterCls}" role="dialog" aria-modal="true" aria-label="5-Star Selector">
        <div class="h3-wd-head">
          <div class="h3-spark-head-bar">
            <span class="h3-shb-ico">${isStandardSel ? "👑" : "🌟"}</span>
            <b>${curProgress} / ${maxProgress}</b>
            <div class="h3-grav-bar h3-shb-track"><i style="width:${pct}%"></i></div>
            <span class="h3-shb-goal">${canClaim ? "Tap Any 5★ to Claim!" : `${remaining} more ➜ Free 5★`}</span>
          </div>
          <button type="button" class="h3-wd-close" data-wish-drawer="none" aria-label="Close">✕</button>
        </div>
        <div class="h3-wd-body">
          <div class="h3-wd-panel">
            <div class="h3-cue-banner">
              <div class="h3-cb-headline">
                <span class="h3-cb-dot gold"></span>
                <b>${canClaim ? "Ready! Pick Any 5★ Prize Below" : `Cast ${remaining} More Wishes → Pick Any 5★ Prize Free`}</b>
                <small>Pity Counter Stays Safe</small>
              </div>
            </div>
            <div class="h3-spark-grid">
              ${picks
                .map(
                  (p, idx) => `
                  <div class="h3-spark-card h3-holo-card">
                    <span class="h3-holo-glare" aria-hidden="true"></span>
                    <img src="${escapeHtml(p.icon)}" alt="${escapeHtml(p.name)}" />
                    <span class="h3-fc-slot">${slotIconForPrize(p)} ${escapeHtml(p.slotTag || "SSR")}</span>
                    <b>${escapeHtml(p.name)}</b>
                    <button type="button" class="h3-wish-btn gold${canClaim ? " h3-cue-pulse" : ""}" data-spark-pick="${idx}" ${canClaim ? "" : "disabled"}>
                      ${canClaim ? "✦ Pick Free ➜" : `${curProgress}/${maxProgress}`}
                    </button>
                  </div>`
                )
                .join("")}
            </div>
          </div>
        </div>
      </div>
    `;
  }

  container.innerHTML = `
    <header class="h3-wish-topbar">
      <div class="h3-wish-brand">
        <span class="h3-wish-mark" aria-hidden="true">🌠</span>
        <div class="h3-wish-brand-copy">
          <div class="h3-wish-heading">Astral Wishes</div>
          <div class="h3-wish-flow-cue">
            <span>Pick Banner</span><i>➜</i><span>Cast Wishes</span><i>➜</i><span>Break Gems for Bonus Rolls</span>
          </div>
        </div>
      </div>
      <div class="h3-wish-wallets" aria-label="Wish Currencies">
        ${
          canClaimFreeDaily
            ? `<button type="button" class="h3-wal-free-gift" data-claim-free-daily="1">
                <span class="h3-wfg-ico">🎁</span>
                <span class="h3-wfg-copy"><b>+1 🎫</b><em>FREE DAILY</em></span>
              </button>`
            : ""
        }
        ${
          crystalPouch.totalCount > 0
            ? `<button type="button" class="h3-wal-tile relic is-action" data-wish-drawer="exchange" data-wish-tab="break" title="Tap to Break Gems into Astrals, Shards & Free Wishes">
                <span class="h3-wt-ico">💎</span>
                <span class="h3-wt-stack"><b>${crystalPouch.totalCount.toLocaleString()}</b><em>Gems</em></span>
                <span class="h3-wt-cta cyan">⚒ Break</span>
              </button>`
            : ""
        }
        <button type="button" class="h3-wal-tile astrals is-action" data-wish-drawer="exchange" title="Astrals (160 = 1 Wish) — Tap to get more">
          <span class="h3-wt-ico">✦</span>
          <span class="h3-wt-stack"><b>${wallet.astrals.toLocaleString()}</b><em>Astrals</em></span>
          <span class="h3-wal-plus">+</span>
        </button>
        <div class="h3-wal-tile limited${isLimitedBanner ? " is-banner-active" : ""}" title="Limited Banner Wish Vouchers">
          <span class="h3-wt-ico">🎫</span>
          <span class="h3-wt-stack"><b>${wallet.limitedVouchers}</b><em>${isLimitedBanner ? "Limited · Active" : "Limited"}</em></span>
        </div>
        <div class="h3-wal-tile standard${!isLimitedBanner ? " is-banner-active" : ""}" title="Departure & Standard Wish Tickets">
          <span class="h3-wt-ico">🎟️</span>
          <span class="h3-wt-stack"><b>${wallet.standardTickets}</b><em>${!isLimitedBanner ? "Standard · Active" : "Standard"}</em></span>
        </div>
        <button type="button" class="h3-wal-tile dust is-action" data-wish-drawer="exchange" data-wish-tab="shop" title="Stardust — Tap to trade for Wish Tickets">
          <span class="h3-wt-ico">✨</span>
          <span class="h3-wt-stack"><b>${wallet.radiantStardust.toLocaleString()}</b><em>Stardust</em></span>
          <span class="h3-wt-cta violet">Shop</span>
        </button>
        <button type="button" class="h3-wish-close" data-wish-close="1" aria-label="Close Astral Wishes" title="Close (Esc)">✕</button>
      </div>
    </header>

    ${toastMsg ? `<div class="h3-wish-toast" role="status">${escapeHtml(toastMsg)}</div>` : ""}

    <div class="h3-wish-layout">
      <aside class="h3-wish-rail" aria-label="Banner Selection">
        ${railHtml}
        <div class="h3-rail-kbd-hint" aria-hidden="true"><b>1–5</b> · <b>↑↓</b> · <b>Esc</b></div>
      </aside>

      <main class="h3-wish-stage" style="--b-accent:${activeBanner.accentHex};--b-accent2:${activeBanner.secondaryHex};">
        <div class="h3-wish-editorial${opts.animateStage ? " is-entering" : ""}">
          <div class="h3-wh-meta">
            <span class="h3-wh-tag">${escapeHtml(activeBanner.chapterTag)}</span>
            <span class="h3-wh-time">⏳ ${escapeHtml(formatCountdown(activeBanner.rotationEndsAtIso))}</span>
            ${pity.guaranteedFeaturedFiveStar ? `<span class="h3-wh-guar">✦ NEXT 5★ FEATURED</span>` : ""}
            ${isSoftPityActive ? `<span class="h3-wh-soft">⚡ SOFT PITY</span>` : ""}
          </div>
          <h2 class="h3-wh-title">${escapeHtml(activeBanner.title)}</h2>
          <div class="h3-wh-rule" aria-hidden="true"><span></span><i>✦</i><span></span></div>
          <p class="h3-wh-sub">${escapeHtml(activeBanner.subtitle)}</p>

          <div class="h3-res-bar">
            <span class="h3-res-lbl">HERO</span>
            <div class="h3-res-list">${heroPillsHtml}</div>
          </div>

          ${
            featuredList[0]
              ? `<div class="h3-spot-bar" data-spot-bar="1">
                  <span class="h3-spot-badge">${slotIconForPrize(featuredList[0])} ${escapeHtml(featuredList[0].slotTag || "SSR")}</span>
                  <b class="h3-spot-name">${escapeHtml(featuredList[0].name)}</b>
                </div>`
              : ""
          }

          <div class="h3-feat-strip">
            ${featuredStripHtml}
          </div>
        </div>

        <footer class="h3-wish-dock">
          <div class="h3-wish-gauges">
            <div class="h3-gauge${isSoftPityActive ? " is-soft-pity" : ""}">
              <div class="h3-g-top">
                <span>${isSoftPityActive ? "⚡ 5★ Pity" : "★★★★★ Pity"}</span>
                <b>${pity.fiveStarPity} / ${activeBanner.rules.hardPity}</b>
              </div>
              <div class="h3-g-track"><i style="width:${pityPct}%"></i></div>
            </div>
            ${
              sparkThreshold > 0
                ? `<button type="button" class="h3-gauge spark${sparkReady ? " is-ready" : ""}" data-wish-drawer="spark">
                    <div class="h3-g-top">
                      <span>${sparkReady ? "🌟 Pick 5★!" : "🌟 Crests"}</span>
                      <b>${crests} / ${sparkThreshold}</b>
                    </div>
                    <div class="h3-g-track"><i style="width:${sparkPct}%"></i></div>
                  </button>`
                : activeBanner.id === "wanderers_atelier"
                  ? `<button type="button" class="h3-gauge spark${selector.canClaim ? " is-ready" : ""}" data-wish-drawer="spark">
                      <div class="h3-g-top">
                        <span>${selector.canClaim ? "👑 Pick 5★!" : "👑 300 Pick"}</span>
                        <b>${selector.progress} / ${selector.threshold}</b>
                      </div>
                      <div class="h3-g-track"><i style="width:${Math.min(100, Math.round((selector.progress / selector.threshold) * 100))}%"></i></div>
                    </button>`
                  : `<div class="h3-gauge">
                      <div class="h3-g-top">
                        <span>Pulls</span>
                        <b>${pity.totalPulls} / ${activeBanner.rules.maxLifetimePulls}</b>
                      </div>
                      <div class="h3-g-track"><i style="width:${Math.min(100, Math.round((pity.totalPulls / activeBanner.rules.maxLifetimePulls) * 100))}%"></i></div>
                    </div>`
            }
            ${
              abundance.firstClaimable
                ? `<button type="button" class="h3-gauge abundance is-ready" data-claim-abundance="${abundance.firstClaimable.threshold}">
                    <div class="h3-g-top">
                      <span>🎁 CLAIM!</span>
                      <b>${escapeHtml(abundance.firstClaimable.label)}</b>
                    </div>
                    <div class="h3-g-track"><i style="width:100%"></i></div>
                  </button>`
                : abundance.nextTarget
                  ? `<button type="button" class="h3-gauge abundance" data-wish-drawer="diary" data-wish-tab="milestones">
                      <div class="h3-g-top">
                        <span>🎁 ${escapeHtml(abundance.nextTarget.label)}</span>
                        <b>${abundance.totalWishes} / ${abundance.nextTarget.threshold}</b>
                      </div>
                      <div class="h3-g-track"><i style="width:${Math.min(100, Math.round((abundance.totalWishes / abundance.nextTarget.threshold) * 100))}%"></i></div>
                    </button>`
                  : ""
            }
          </div>

          <div class="h3-wish-subnav">
            <button type="button" class="h3-wsub-btn${drawer === "diary" ? " is-active" : ""}" data-wish-drawer="diary">
              🎁 Rewards${unclaimedCount > 0 ? `<em class="h3-dot">${unclaimedCount}</em>` : ""}
            </button>
            <button type="button" class="h3-wsub-btn${drawer === "exchange" ? " is-active" : ""}" data-wish-drawer="exchange">
              ⚒ Forge &amp; Shop${exchangeActionableCount > 0 ? `<em class="h3-dot cyan">${crystalPouch.unlockedCount > 0 ? crystalPouch.unlockedCount : "!"}</em>` : ""}
            </button>
          </div>

          <div class="h3-wish-ctas">
            <button type="button" class="h3-pull-btn single" data-wish-pull="1" ${isDepartureDone ? "disabled" : ""}>
              <b>Wish ×1</b>
              <small>${haveTickets >= 1 ? `${ticketIcon} 1 ${ticketName}` : `✦ ${cost1.singleCostAstrals}`}${!afford1 ? " (+)" : ""}</small>
            </button>
            <button type="button" class="h3-pull-btn ten" data-wish-pull="10" ${isDepartureDone ? "disabled" : ""}>
              <i class="h3-pull-sheen" aria-hidden="true"></i>
              <span class="h3-pull-badge">4★+ GUARANTEED · +15 ✧</span>
              <b>🌠 WISH ×10</b>
              <small>${
                haveTickets >= cost10.ticketCost
                  ? `${ticketIcon} ${cost10.ticketCost}`
                  : afford10.ticketsToUse > 0
                    ? `${ticketIcon}${afford10.ticketsToUse} + ✦${afford10.astralsNeeded.toLocaleString()}`
                    : `✦ ${activeBanner.rules.tenCostAstrals.toLocaleString()}`
              }</small>
            </button>
          </div>
        </footer>
      </main>
    </div>

    ${drawerHtml}
  `;

  // Attach interactive 3D holographic tilt to every AAA featured & spark card
  container.querySelectorAll<HTMLElement>(".h3-holo-card").forEach((card) => attachHoloTilt(card, 9));

  // Attach smooth touch/mouse drag scrolling to modal scroll surfaces
  const wdBody = container.querySelector<HTMLElement>(".h3-wd-body");
  if (wdBody) bindDragScroll(wdBody, "y");
  const wdTabs = container.querySelector<HTMLElement>(".h3-wd-tabs");
  if (wdTabs) bindDragScroll(wdTabs, "x");

  // Wire declarative DOM interactions cleanly
  container.querySelector<HTMLButtonElement>("[data-wish-close]")?.addEventListener("click", () => actions.onClose());
  container.querySelectorAll<HTMLButtonElement>("[data-wish-banner]").forEach((btn) => {
    btn.addEventListener("click", () => actions.onSelectBanner(btn.dataset.wishBanner as GachaBannerId));
  });
  container.querySelectorAll<HTMLButtonElement>("[data-res-hero]").forEach((btn) => {
    btn.addEventListener("click", () => actions.onSelectResonanceHero(btn.dataset.resHero ?? "elsword"));
  });
  const spotBadgeEl = container.querySelector<HTMLElement>(".h3-spot-badge");
  const spotNameEl = container.querySelector<HTMLElement>(".h3-spot-name");
  container.querySelectorAll<HTMLButtonElement>("[data-tryon-feat]").forEach((btn) => {
    const idx = Number(btn.dataset.tryonFeat ?? 0);
    const p = featuredList[idx];
    const focusSpotlight = () => {
      if (!p) return;
      if (spotBadgeEl) spotBadgeEl.textContent = `${slotIconForPrize(p)} ${p.slotTag || "SSR"}`;
      if (spotNameEl) spotNameEl.textContent = p.name;
    };
    btn.addEventListener("pointerenter", focusSpotlight);
    btn.addEventListener("focus", focusSpotlight);
    btn.addEventListener("click", () => {
      if (p) actions.onTryOnPrize(p);
    });
  });
  container.querySelectorAll<HTMLElement>("[data-wish-drawer]").forEach((el) => {
    el.addEventListener("click", () => {
      const mode = (el.dataset.wishDrawer ?? "none") as WishDrawerMode;
      const tab = el.dataset.wishTab as WishExchangeTab | WishDiaryTab | undefined;
      if (mode === drawer && !tab) {
        actions.onOpenDrawer("none");
      } else {
        actions.onOpenDrawer(mode, tab);
      }
    });
  });
  container.querySelectorAll<HTMLButtonElement>("[data-exchange-tab]").forEach((btn) => {
    btn.addEventListener("click", () => {
      actions.onChangeExchangeTab?.((btn.dataset.exchangeTab ?? "break") as WishExchangeTab);
    });
  });
  container.querySelectorAll<HTMLButtonElement>("[data-diary-tab]").forEach((btn) => {
    btn.addEventListener("click", () => {
      actions.onChangeDiaryTab?.((btn.dataset.diaryTab ?? "checkin") as WishDiaryTab);
    });
  });
  container.querySelectorAll<HTMLButtonElement>("[data-wish-pull]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const cnt = btn.dataset.wishPull === "1" ? 1 : 10;
      actions.onWish(cnt);
    });
  });
  container.querySelectorAll<HTMLButtonElement>("[data-claim-diary]").forEach((btn) => {
    btn.addEventListener("click", () => actions.onClaimDiary());
  });
  container.querySelector<HTMLButtonElement>("[data-claim-free-daily]")?.addEventListener("click", () => actions.onClaimDailyFreeVoucher?.());
  container.querySelectorAll<HTMLButtonElement>("[data-claim-abundance]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const threshold = Number(btn.dataset.claimAbundance ?? 0);
      if (threshold > 0) actions.onClaimAbundanceMilestone?.(threshold);
    });
  });
  container.querySelector<HTMLButtonElement>("[data-claim-all-abundance]")?.addEventListener("click", () => {
    actions.onClaimAllAbundanceMilestones?.();
  });
  container.querySelector<HTMLButtonElement>("[data-claim-bonus]")?.addEventListener("click", () => actions.onClaimDailyBonus());
  container.querySelector<HTMLButtonElement>("[data-claim-all-daily]")?.addEventListener("click", () => {
    actions.onClaimAllDaily?.();
  });
  container.querySelectorAll<HTMLButtonElement>("[data-claim-comm]").forEach((btn) => {
    btn.addEventListener("click", () => actions.onClaimCommission(btn.dataset.claimComm as DailyCommissionId));
  });
  container.querySelectorAll<HTMLButtonElement>("[data-go-comm]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const id = btn.dataset.goComm as DailyCommissionId | undefined;
      if (id) actions.onGoToCommission?.(id);
    });
  });
  container.querySelectorAll<HTMLButtonElement>("[data-redeem-offer]").forEach((btn) => {
    btn.addEventListener("click", () => actions.onRedeemExchange(btn.dataset.redeemOffer ?? ""));
  });
  container.querySelector<HTMLButtonElement>("[data-shatter-all]")?.addEventListener("click", () => {
    actions.onShatterAllCrystals?.();
  });
  container.querySelectorAll<HTMLButtonElement>("[data-shatter-grade]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const grade = btn.dataset.shatterGrade as CrystalFillerGrade | undefined;
      if (grade) actions.onShatterByGrade?.(grade);
    });
  });
  container.querySelectorAll<HTMLButtonElement>("[data-shatter-filter]").forEach((btn) => {
    btn.addEventListener("click", () => {
      actions.onChangeShatterFilter?.((btn.dataset.shatterFilter ?? "all") as WishShatterFilter);
    });
  });
  container.querySelectorAll<HTMLButtonElement>("[data-shatter-lock]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const id = Number(btn.dataset.shatterLock ?? 0);
      if (id > 0) actions.onToggleCrystalLock?.(id);
    });
  });
  container.querySelectorAll<HTMLButtonElement>("[data-shatter-one]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const id = Number(btn.dataset.shatterOne ?? 0);
      const qty = Number(btn.dataset.shatterQty ?? 1);
      if (id > 0) actions.onShatterCrystal?.(id, qty);
    });
  });
  container.querySelector<HTMLButtonElement>("[data-activate-blessing]")?.addEventListener("click", () => actions.onActivateBlessing());
  container.querySelector<HTMLButtonElement>("[data-claim-blessing]")?.addEventListener("click", () => actions.onClaimDailyBlessing());
  container.querySelector<HTMLButtonElement>("[data-sandbox-topup]")?.addEventListener("click", () => actions.onSandboxTopUp());
  container.querySelectorAll<HTMLButtonElement>("[data-spark-pick]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const idx = Number(btn.dataset.sparkPick ?? 0);
      const isStandardSel = activeBanner.id === "wanderers_atelier";
      const picks = isStandardSel ? pool.standardSuperRare.slice(0, 8) : pool.featuredSuperRare;
      const prize = picks[idx];
      if (!prize) return;
      if (isStandardSel) actions.onRedeemStandardSelector(prize);
      else actions.onRedeemSpark(prize);
    });
  });
}
