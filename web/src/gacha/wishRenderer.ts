/**
 * Full-Bleed Triple-AAA Narrative Social Roleplay Astral Wishes Banner Hall Renderer (`gacha/wishRenderer.ts`).
 *
 * Designed after Genshin Impact, Honkai: Star Rail, Blue Archive & Infinity Nikki for Desktop & Mobile:
 *   - Luminous Left Banner Rail with animated accent indicator, hotkey numbers (1–5) & live badges
 *   - Open Editorial Center Stage with staggered reveal transitions, Hero Resonance Selector (8 heroes),
 *     Interactive 3D-Tilting Holographic Featured Prize Cards (IB Weapons, IB Wings, IB Crowns, IB Hair,
 *     Dedicated Pets, Dedicated Mounts) with prestige slot badges & 1-click Live 3D Try-On
 *   - Dynamic Soft-Pity Surge & Ready-to-Claim Spark beacons
 *   - Backdrop-Dismissible Slide-Over Drawers:
 *       * `rates`    — Interactive Tier Filter (`All`/`5★`/`4★`/`3★`/`2★`), exact Markov rates & 1-click 3D Try-On
 *       * `history`  — 200-entry Pull History ledger
 *       * `exchange` — Radiant Stardust & Lumen Shard Ticket Exchange + Blessing Pass
 *       * `diary`    — 7-Day Starlight Login Diary + 3 Pure-RP Daily Commissions
 *       * `spark`    — Starlight Crest Spark & 300-Pull Grand Selector
 */
import { getHeroDisplayName, getHeroPortraitUrl } from "../branding/brandIdentity.ts";
import { CASHSHOP_HERO_ORDER } from "../cashshop/cashShopState.ts";
import { analyzeBannerMarkovRates } from "./gachaMath.ts";
import type { GachaEngine } from "./gachaEngine.ts";
import type {
  CrystalFillerGrade,
  DailyCommissionId,
  GachaBannerId,
  GachaBannerPool,
  GachaBannerSpec,
  GachaPrizeSpec,
} from "./types.ts";

export type WishDrawerMode = "none" | "rates" | "history" | "exchange" | "diary" | "spark";
export type WishRatesFilter = "all" | "5" | "4" | "3" | "2" | "1";
export type WishShatterFilter = "all" | CrystalFillerGrade;

export interface WishRenderOptions {
  readonly animateStage?: boolean;
  readonly ratesFilter?: WishRatesFilter;
  readonly shatterFilter?: WishShatterFilter;
  readonly focusedFeaturedIndex?: number;
}

export interface WishDomActions {
  onSelectBanner: (id: GachaBannerId) => void;
  onSelectResonanceHero: (heroId: string) => void;
  onWish: (count: 1 | 10) => void;
  onTryOnPrize: (prize: GachaPrizeSpec) => void;
  onOpenDrawer: (mode: WishDrawerMode) => void;
  onChangeRatesFilter?: (filter: WishRatesFilter) => void;
  onChangeShatterFilter?: (filter: WishShatterFilter) => void;
  onClaimDiary: () => void;
  onClaimDailyFreeVoucher?: () => void;
  onClaimAbundanceMilestone?: (threshold: number) => void;
  onClaimCommission: (id: DailyCommissionId) => void;
  onClaimDailyBonus: () => void;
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
  if (!Number.isFinite(ms) || ms <= 0) return "Rotating Soon";
  const days = Math.floor(ms / 86_400_000);
  const hrs = Math.floor((ms % 86_400_000) / 3_600_000);
  return `${days}d ${hrs}h left`;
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
  const markov = analyzeBannerMarkovRates(activeBanner.rules);
  const selector = engine.getStandardSelectorState();
  const abundance = engine.getAbundanceMilestoneState();
  const crystalPouch = engine.getCrystalPouchSummary();
  const canClaimFreeDaily = engine.economy.canClaimDailyFreeVoucher();
  const ownedTotal = engine.getOwnedCount();
  const unclaimedCount = engine.economy.getUnclaimedRewardBadgeCount() + abundance.claimableCount;
  const isDepartureDone = activeBanner.id === "departure_skies" && engine.isDepartureCompleted();
  const isSoftPityActive = pity.fiveStarPity >= activeBanner.rules.softPityStart;
  const ratesFilter: WishRatesFilter = opts.ratesFilter ?? "all";
  const shatterFilter: WishShatterFilter = opts.shatterFilter ?? "all";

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
          <img class="h3-wt-thumb" src="${escapeHtml(b.bannerArtUrl)}" alt="" loading="lazy" />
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
      <button type="button" class="h3-res-hero${active ? " is-active" : ""}" data-res-hero="${hid}" title="Attune Couture, Weapons & Accessories to ${escapeHtml(name)}">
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

  // Lookup table so clicking ANY item in the Rates & Pool drawer can launch Live 3D Try-On!
  const ratesTryOnLookup: GachaPrizeSpec[] = [];
  const renderPoolSection = (
    tierKey: "5" | "4" | "3" | "2" | "1",
    heading: string,
    items: readonly GachaPrizeSpec[],
    chipCls: string,
    cap = 28
  ): string => {
    if (ratesFilter !== "all" && ratesFilter !== tierKey) return "";
    const sliced = items.slice(0, cap);
    const chips = sliced
      .map((p) => {
        const refIdx = ratesTryOnLookup.push(p) - 1;
        const canPreview = Boolean(p.productNo || p.companionKind || p.dungeonEquipItemId);
        return `<button type="button" class="h3-pp-chip ${chipCls}${canPreview ? " is-clickable" : ""}" data-pool-tryon="${refIdx}" title="${canPreview ? "Click to preview live in 3D" : escapeHtml(p.subtitle)}">
          <img src="${escapeHtml(p.icon)}" alt="" loading="lazy" />
          <span>${escapeHtml(p.name)}</span>
          ${p.slotTag ? `<em>${escapeHtml(p.slotTag)}</em>` : ""}
        </button>`;
      })
      .join("");
    const extra =
      items.length > cap
        ? `<span class="h3-pp-more">+${items.length - cap} more in vault</span>`
        : "";
    return `
      <section class="h3-pool-sec">
        <h5>${heading}</h5>
        <div class="h3-pool-pills">${chips}${extra}</div>
      </section>
    `;
  };

  let drawerHtml = "";
  if (drawer === "rates") {
    const allSuperRare = [...pool.featuredSuperRare, ...pool.standardSuperRare];
    const allIbRare = [...pool.featuredIbRare, ...pool.standardIbRare];
    drawerHtml = `
      <div class="h3-wish-drawer-backdrop" data-wish-drawer="none"></div>
      <div class="h3-wish-drawer" role="dialog" aria-label="Transparent Rates and Prize Pool">
        <div class="h3-wd-head">
          <h4>📊 Transparent Rates &amp; Vault — ${escapeHtml(activeBanner.title)}</h4>
          <button type="button" class="h3-wd-close" data-wish-drawer="none" aria-label="Close drawer">✕</button>
        </div>
        <div class="h3-wd-body">
          <div class="h3-rate-grid five-tier">
            <div class="h3-rate-box gold"><b>${markov.baseFiveStarPct}%</b><span>SSR · Super Rare 5★ (${markov.consolidatedFiveStarPct}% incl. pity)</span></div>
            <div class="h3-rate-box violet"><b>${(activeBanner.rules.baseFourStarRate * 100).toFixed(1)}%</b><span>SR · IB Rare 4★ (${markov.consolidatedFourStarPct}% incl. 10-pull pity)</span></div>
            <div class="h3-rate-box blue"><b>${markov.baseThreeStarPct}%</b><span>R · Rare 3★ (Scarce Costumes)</span></div>
            <div class="h3-rate-box emerald"><b>${markov.baseCommonPct}%</b><span>U · Equip 2★ (Scarce 3D Gear)</span></div>
            <div class="h3-rate-box"><b>${markov.baseCrystalFillerPct}%</b><span>C · Relics 1★ (Break for Rolls)</span></div>
          </div>
          <p class="h3-wd-note">
            <b>5-Tier Scarce Factory Separation (${escapeHtml(getHeroDisplayName(activeHeroId, activeHeroId))}):</b>
            C (1★) = Quest &amp; Dungeon Stars, Crystals &amp; Stones (break apart in Exchange for Astrals &amp; Shards to forge new Wishes!);
            U (2★) = Scarce Dungeon/NPC 3D Equipment;
            R (3★) = Scarce Non-IB Costumes;
            SR (4★) = Ice Burner Body Pieces;
            SSR (5★) = ${escapeHtml(activeBanner.superRareLabel)}.
            Soft pity begins at Pull ${activeBanner.rules.softPityStart}, hard pity at Pull ${activeBanner.rules.hardPity}.
            Tap any costume, weapon, wing, pet, or mount chip below to preview live in 3D!
          </p>
          <div class="h3-tier-filters" role="tablist">
            ${(
              [
                ["all", "All Tiers"],
                ["5", `★★★★★ SSR (${allSuperRare.length})`],
                ["4", `★★★★ SR (${allIbRare.length})`],
                ["3", `★★★ R (${pool.rareCostumes.length})`],
                ["2", `★★ U Equip (${pool.commonEquipment.length})`],
                ["1", `★ C Relics (${pool.crystalFillers.length})`],
              ] as const
            )
              .map(
                ([key, label]) =>
                  `<button type="button" class="h3-tf-pill${ratesFilter === key ? " is-active" : ""}" data-rates-filter="${key}">${label}</button>`
              )
              .join("")}
          </div>
          ${renderPoolSection("5", `★★★★★ SSR Super Rare — ${escapeHtml(activeBanner.superRareLabel)} (${pool.featuredSuperRare.length} Featured · ${pool.standardSuperRare.length} Vault)`, allSuperRare, "t5", ratesFilter === "5" ? 60 : 14)}
          ${renderPoolSection("4", `★★★★ SR IB Rare — Ice Burner Body Pieces (${pool.featuredIbRare.length} Featured · ${pool.standardIbRare.length} Vault)`, allIbRare, "t4", ratesFilter === "4" ? 48 : 12)}
          ${renderPoolSection("3", `★★★ R Rare — Scarce Non-IB Costumes (${pool.rareCostumes.length})`, pool.rareCostumes, "t3", ratesFilter === "3" ? 48 : 10)}
          ${renderPoolSection("2", `★★ U Equipment — Scarce Dungeon & NPC 3D Gear (${pool.commonEquipment.length})`, pool.commonEquipment, "t2", ratesFilter === "2" ? 48 : 10)}
          ${renderPoolSection("1", `★ C Crystal Relics — Stars, Crystals & Stones to Break Apart for Rolls (${pool.crystalFillers.length})`, pool.crystalFillers, "t1", ratesFilter === "1" ? 81 : 12)}
        </div>
      </div>
    `;
  } else if (drawer === "history") {
    const entries = engine.getLaneHistory(activeBanner.lane);
    drawerHtml = `
      <div class="h3-wish-drawer-backdrop" data-wish-drawer="none"></div>
      <div class="h3-wish-drawer" role="dialog" aria-label="Wish History Ledger">
        <div class="h3-wd-head">
          <h4>📜 Wish History Ledger (${entries.length} / 200 · ${escapeHtml(activeBanner.title)})</h4>
          <button type="button" class="h3-wd-close" data-wish-drawer="none" aria-label="Close drawer">✕</button>
        </div>
        <div class="h3-wd-body">
          ${
            entries.length === 0
              ? `<p class="h3-wd-empty">No wishes recorded in this lane yet. Cast your first Celestial Resonance!</p>`
              : `<table class="h3-hist-table">
                  <thead><tr><th>Rarity</th><th>Prize</th><th>Hero</th><th>Pity</th><th>Time</th></tr></thead>
                  <tbody>
                    ${entries
                      .slice(0, 60)
                      .map(
                        (e) => `<tr class="r-${e.rarity}">
                          <td>${"★".repeat(e.rarity)}</td>
                          <td>${escapeHtml(e.prizeName)}${e.isFeatured ? ` <em>UP</em>` : ""}${e.isDuplicate ? ` <small>(Dup)</small>` : ""}</td>
                          <td>${escapeHtml(getHeroDisplayName(e.heroId, e.heroId))}</td>
                          <td>#${e.pityAtPull}</td>
                          <td>${new Date(e.timestamp).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}</td>
                        </tr>`
                      )
                      .join("")}
                  </tbody>
                </table>`
          }
        </div>
      </div>
    `;
  } else if (drawer === "exchange") {
    const offers = engine.economy.getExchangeOffers();
    const blessingTodayClaimable =
      wallet.blessingDaysRemaining > 0 &&
      wallet.blessingClaimedTodayKey !== new Date().toISOString().slice(0, 10);
    drawerHtml = `
      <div class="h3-wish-drawer-backdrop" data-wish-drawer="none"></div>
      <div class="h3-wish-drawer" role="dialog" aria-label="Starlight Exchange and Blessings">
        <div class="h3-wd-head">
          <h4>✨ Starlight Exchange &amp; Astral Blessings</h4>
          <button type="button" class="h3-wd-close" data-wish-drawer="none" aria-label="Close drawer">✕</button>
        </div>
        <div class="h3-wd-body">
          <div class="h3-ex-balances">
            <span>💎 Relics Held: <b>${crystalPouch.totalCount.toLocaleString()}</b></span>
            <span>✨ Radiant Stardust: <b>${wallet.radiantStardust.toLocaleString()}</b></span>
            <span>✧ Lumen Shards: <b>${wallet.lumenShards.toLocaleString()}</b></span>
            <span>✦ Astrals: <b>${wallet.astrals.toLocaleString()}</b></span>
          </div>
          <div class="h3-shatter-panel">
            <div class="h3-shatter-head">
              <div>
                <span class="h3-bl-kicker">RELIC SHATTER PITY FORGE · BREAK CRYSTALS FOR NEW ROLLS</span>
                <h5>⚒ Break Stars, Crystals &amp; Stones (${crystalPouch.unlockedCount} Unlocked${crystalPouch.lockedCount > 0 ? ` · ${crystalPouch.lockedCount} 🔒` : ""})</h5>
              </div>
              <div class="h3-shatter-head-ctas">
                ${
                  crystalPouch.byGrade.fragment.unlockedCount > 0 && crystalPouch.byGrade.fragment.unlockedCount < crystalPouch.unlockedCount
                    ? `<button type="button" class="h3-wish-btn ghost" data-shatter-grade="fragment" title="Break only unlocked Relic Stones (keeps Crystals & Star Cores safe)">🪨 Stones (${crystalPouch.byGrade.fragment.unlockedCount})</button>`
                    : ""
                }
                <button type="button" class="h3-wish-btn gold" data-shatter-all="1" ${crystalPouch.unlockedCount > 0 ? "" : "disabled"}>
                  ${
                    crystalPouch.unlockedCount > 0
                      ? `⚒ Break All (+${crystalPouch.unlockedAstrals} ✦ · +${crystalPouch.unlockedShards} ✧${crystalPouch.projectedVouchersOnBreakAll > 0 ? ` · +${crystalPouch.projectedVouchersOnBreakAll} 🎫!` : ""})`
                      : crystalPouch.lockedCount > 0
                        ? "All Relics Locked 🔒"
                        : "No Relics Held"
                  }
                </button>
              </div>
            </div>

            <div class="h3-shatter-pity">
              <div class="h3-sp-pity-row">
                <span>🔥 Shatter Pity Forge: <b>${crystalPouch.shatterPityProgress} / ${crystalPouch.shatterPityThreshold}</b> (${crystalPouch.shatterPityRemaining} to FREE +1 🎫)</span>
                <em>${crystalPouch.totalCrystalsShattered} Broken · ${crystalPouch.totalVouchersForged} 🎫 Forged</em>
              </div>
              <div class="h3-grav-bar"><i style="width:${Math.min(100, Math.round((crystalPouch.shatterPityProgress / crystalPouch.shatterPityThreshold) * 100))}%"></i></div>
            </div>

            ${
              crystalPouch.items.length === 0
                ? `<p class="h3-wd-note">Dungeon &amp; Quest Stars, Crystals, and Stones pulled from Wishes collect here. Break them apart for scarce Astrals (✦), Lumen Shards (✧), and <b>+1 FREE Starlight Voucher every 50 broken relics</b>!</p>`
                : `
                  <div class="h3-tier-filters" role="tablist">
                    ${(
                      [
                        ["all", `All (${crystalPouch.totalCount})`],
                        ["star_core", `⭐ Star Cores (${crystalPouch.byGrade.star_core.count})`],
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
                    ${crystalPouch.items
                      .filter((c) => shatterFilter === "all" || c.grade === shatterFilter)
                      .map(
                        (c) => `
                        <div class="h3-shatter-card grade-${c.grade}${c.locked ? " is-locked" : ""}">
                          <img src="${escapeHtml(c.icon)}" alt="${escapeHtml(c.name)}" loading="lazy" />
                          <div class="h3-sh-info">
                            <b>${escapeHtml(c.name)} <em>×${c.count}</em></b>
                            <small>${escapeHtml(c.gradeLabel)} · +${c.shatterAstrals} ✦ · +${c.shatterShards} ✧</small>
                          </div>
                          <div class="h3-sh-actions">
                            <button type="button" class="h3-sh-lock${c.locked ? " is-locked" : ""}" data-shatter-lock="${c.itemId}" title="${c.locked ? "Unlock relic" : "Lock relic to protect from Break All"}" aria-label="Toggle lock for ${escapeHtml(c.name)}">${c.locked ? "🔒" : "🔓"}</button>
                            <button type="button" class="h3-sh-btn" data-shatter-one="${c.itemId}" data-shatter-qty="1" ${c.locked ? "disabled" : ""}>×1</button>
                            ${c.count > 1 ? `<button type="button" class="h3-sh-btn all" data-shatter-one="${c.itemId}" data-shatter-qty="${c.count}" ${c.locked ? "disabled" : ""}>All</button>` : ""}
                          </div>
                        </div>`
                      )
                      .join("")}
                  </div>
                `
            }
            ${
              totalPullsReady >= 1 && !isDepartureDone
                ? `<div class="h3-shatter-bridge">
                    <span>🌠 <b>${totalPullsReady}</b> ${totalPullsReady === 1 ? "Wish" : "Wishes"} Ready on ${escapeHtml(activeBanner.title)}</span>
                    <div class="h3-sh-bridge-ctas">
                      <button type="button" class="h3-wish-btn primary" data-wish-pull="1">Wish ×1</button>
                      ${totalPullsReady >= 10 ? `<button type="button" class="h3-wish-btn gold" data-wish-pull="10">🌠 WISH ×10</button>` : ""}
                    </div>
                  </div>`
                : ""
            }
          </div>
          <div class="h3-ex-grid">
            ${offers
              .map((o) => {
                const costIcon = o.costCurrency === "radiantStardust" ? "✨" : "✧";
                const canBuy =
                  wallet[o.costCurrency] >= o.costAmount &&
                  (o.remaining === null || o.remaining > 0);
                return `
                  <div class="h3-ex-card">
                    <div class="h3-ex-ico">${o.icon}</div>
                    <div class="h3-ex-info">
                      <b>${escapeHtml(o.title)}</b>
                      <small>${escapeHtml(o.desc)}</small>
                      <em>${o.remaining !== null ? `Monthly Limit: ${o.remaining}/${o.monthlyLimit}` : "Unlimited"}</em>
                    </div>
                    <button type="button" class="h3-wish-btn primary" data-redeem-offer="${o.id}" ${canBuy ? "" : "disabled"}>
                      ${o.costAmount} ${costIcon}
                    </button>
                  </div>
                `;
              })
              .join("")}
          </div>
          <div class="h3-blessing-card">
            <div>
              <span class="h3-bl-kicker">HIGH-GOODWILL MONTHLY PASS · ZERO PAY-TO-WIN</span>
              <h5>🌙 Blessing of the Astral Sky</h5>
              <p>Instant <b>300 ✦ Astrals</b> + <b>90 ✦ daily</b> for 30 days (<b>3,000 ✦</b> total). Active days: <b>${wallet.blessingDaysRemaining}d</b>.</p>
            </div>
            <div class="h3-bl-actions">
              ${
                blessingTodayClaimable
                  ? `<button type="button" class="h3-wish-btn gold" data-claim-blessing="1">Claim +90 ✦ Today</button>`
                  : `<button type="button" class="h3-wish-btn gold" data-activate-blessing="1">Activate 30-Day Pass (Preview)</button>`
              }
              <button type="button" class="h3-wish-btn ghost" data-sandbox-topup="1">+1,600 ✦ Sandbox Grant</button>
            </div>
          </div>
        </div>
      </div>
    `;
  } else if (drawer === "diary") {
    const diary = engine.economy.getDiaryStatus();
    const comms = engine.economy.getDailyCommissions();
    const disc = engine.economy.getDiscoverySummary();
    drawerHtml = `
      <div class="h3-wish-drawer-backdrop" data-wish-drawer="none"></div>
      <div class="h3-wish-drawer" role="dialog" aria-label="Starlight Diary and RP Commissions">
        <div class="h3-wd-head">
          <h4>📖 Starlight Diary &amp; Narrative RP Commissions</h4>
          <button type="button" class="h3-wd-close" data-wish-drawer="none" aria-label="Close drawer">✕</button>
        </div>
        <div class="h3-wd-body">
          <div class="h3-diary-head-row">
            <span>7-Day Starlight Check-In · Day <b>${diary.currentDayNumber}</b></span>
            <button type="button" class="h3-wish-btn gold" data-claim-diary="1" ${diary.claimedToday ? "disabled" : ""}>
              ${diary.claimedToday ? "✓ Stamped Today" : "✦ Stamp Today's Diary"}
            </button>
          </div>
          <div class="h3-diary-grid">
            ${diary.days
              .map((d) => {
                const isToday = d.day === diary.currentDayNumber && !diary.claimedToday;
                const isDone = d.day < diary.currentDayNumber || (d.day === diary.currentDayNumber && diary.claimedToday);
                return `<div class="h3-diary-day${isToday ? " is-today" : ""}${isDone ? " is-done" : ""}">
                  <span>Day ${d.day}</span>
                  <i>${d.icon}</i>
                  <b>${escapeHtml(d.label)}</b>
                </div>`;
              })
              .join("")}
          </div>
          <div class="h3-comm-head">
            <span>Daily Narrative Commissions (${comms.completedCount}/3)</span>
            <button type="button" class="h3-wish-btn primary" data-claim-bonus="1" ${comms.allCleared && !comms.bonusClaimed ? "" : "disabled"}>
              ${comms.bonusClaimed ? "✓ Bonus Claimed" : `All-Clear Bonus +${comms.bonusAstrals} ✦`}
            </button>
          </div>
          <div class="h3-comm-list">
            ${comms.items
              .map(
                (c) => `
                <div class="h3-comm-row${c.completed ? " is-done" : ""}">
                  <span class="h3-comm-ico">${c.icon}</span>
                  <div class="h3-comm-copy">
                    <b>${escapeHtml(c.title)}</b>
                    <small>${escapeHtml(c.desc)}</small>
                  </div>
                  <button type="button" class="h3-wish-btn ${c.completed && !c.claimed ? "gold" : "ghost"}" data-claim-comm="${c.id}" ${c.completed && !c.claimed ? "" : "disabled"}>
                    ${c.claimed ? "✓ Done" : c.completed ? `Claim +${c.rewardAstrals} ✦` : `+${c.rewardAstrals} ✦`}
                  </button>
                </div>`
              )
              .join("")}
          </div>
          <div class="h3-disc-foot">
            🗺️ Realms Discovered: <b>${disc.realmsFound} / 16</b> (+160 ✦ each) · 🎭 Story Chronicles: <b>${disc.storiesCompleted} / 8</b> (+160 ✦ each)
          </div>
          <div class="h3-comm-head">
            <span>🎁 Celestial Abundance Milestones (${abundance.totalWishes} Total Wishes)</span>
          </div>
          <div class="h3-ab-grid">
            ${abundance.items
              .map(
                (m) => `<div class="h3-ab-card${m.canClaim ? " is-ready" : ""}${m.claimed ? " is-done" : ""}">
                  <span class="h3-ab-step">${m.threshold} Wishes</span>
                  <i>${m.icon}</i>
                  <b>${escapeHtml(m.title)}</b>
                  <small>${escapeHtml(m.label)}</small>
                  <button type="button" class="h3-wish-btn ${m.canClaim ? "gold" : "ghost"}" data-claim-abundance="${m.threshold}" ${m.canClaim ? "" : "disabled"}>
                    ${m.claimed ? "✓ Claimed" : m.canClaim ? "✦ Claim Now" : `${Math.min(abundance.totalWishes, m.threshold)}/${m.threshold}`}
                  </button>
                </div>`
              )
              .join("")}
          </div>
        </div>
      </div>
    `;
  } else if (drawer === "spark") {
    const isStandardSel = activeBanner.id === "wanderers_atelier";
    const picks = isStandardSel ? pool.standardSuperRare.slice(0, 8) : pool.featuredSuperRare;
    const canClaim = isStandardSel ? selector.canClaim : crests >= sparkThreshold;
    drawerHtml = `
      <div class="h3-wish-drawer-backdrop" data-wish-drawer="none"></div>
      <div class="h3-wish-drawer" role="dialog" aria-label="Starlight Crest Spark">
        <div class="h3-wd-head">
          <h4>${isStandardSel ? "👑 300-Pull Grand Selector" : `🌟 Starlight Crest Spark (${crests}/${sparkThreshold})`}</h4>
          <button type="button" class="h3-wd-close" data-wish-drawer="none" aria-label="Close drawer">✕</button>
        </div>
        <div class="h3-wd-body">
          <p class="h3-wd-note">
            ${
              isStandardSel
                ? `Choose ANY 5★ Super Rare Ice Burner Weapon, Wing, Crown, or Hairpiece once you reach 300 Standard Wishes (${selector.progress}/300).`
                : `Redeem ${sparkThreshold} Starlight Crests to hand-pick any Featured 5★ prize below — your pity counter is NEVER reset!`
            }
          </p>
          <div class="h3-spark-grid">
            ${picks
              .map(
                (p, idx) => `
                <div class="h3-spark-card h3-holo-card">
                  <span class="h3-holo-glare" aria-hidden="true"></span>
                  <img src="${escapeHtml(p.icon)}" alt="${escapeHtml(p.name)}" />
                  <span class="h3-fc-slot">${slotIconForPrize(p)} ${escapeHtml(p.slotTag || "Super Rare")}</span>
                  <b>${escapeHtml(p.name)}</b>
                  <small>${escapeHtml(p.subtitle)}</small>
                  <button type="button" class="h3-wish-btn gold" data-spark-pick="${idx}" ${canClaim ? "" : "disabled"}>
                    ${canClaim ? "✦ Claim Now" : isStandardSel ? `${selector.progress}/300` : `${crests}/${sparkThreshold}`}
                  </button>
                </div>`
              )
              .join("")}
          </div>
        </div>
      </div>
    `;
  }

  container.innerHTML = `
    <header class="h3-wish-topbar">
      <div class="h3-wish-brand">
        <span class="h3-wish-mark">🌠</span>
        <div>
          <div class="h3-wish-kicker">HEAV3NS · CELESTIAL WISH ALTAR</div>
          <div class="h3-wish-heading">Astral Resonance</div>
        </div>
      </div>
      <div class="h3-wish-wallets">
        ${canClaimFreeDaily ? `<button type="button" class="h3-wal-free-gift" data-claim-free-daily="1" title="Daily Rule of Abundance Gift: +1 Free Starlight Voucher!">🎁 Free Daily +1 🎫</button>` : ""}
        ${crystalPouch.totalCount > 0 ? `<button type="button" class="h3-wal-pill relic is-action" data-wish-drawer="exchange" title="Collected Stars, Crystals & Stones — Tap to Break Apart for New Rolls!">💎 <b>${crystalPouch.totalCount}</b><i class="h3-wal-plus">⚒</i></button>` : ""}
        ${totalPullsReady >= 10 ? `<span class="h3-wal-ready" title="Combined Tickets + Astrals ready to wish">🌠 <b>${totalPullsReady}</b> Wishes Ready</span>` : ""}
        ${ownedTotal > 0 ? `<span class="h3-wal-pill vault" title="Unique Relics & Costumes collected in your Vault">🏛️ <b>${ownedTotal}</b></span>` : ""}
        <button type="button" class="h3-wal-pill astrals is-action" data-wish-drawer="exchange" title="Astrals (160 = 1 Wish) — Click to open Exchange & Blessings">✦ <b>${wallet.astrals.toLocaleString()}</b><i class="h3-wal-plus">+</i></button>
        <span class="h3-wal-pill limited" title="Starlight Vouchers (Limited Banners)">🎫 <b>${wallet.limitedVouchers}</b></span>
        <span class="h3-wal-pill standard" title="Wanderer's Tickets (Departure & Standard)">🎟️ <b>${wallet.standardTickets}</b></span>
        <button type="button" class="h3-wal-pill dust is-action" data-wish-drawer="exchange" title="Radiant Stardust — Click to exchange for Tickets">✨ <b>${wallet.radiantStardust}</b></button>
        <button type="button" class="h3-wish-close" data-wish-close="1" aria-label="Close Astral Wishes" title="Close (Esc)">✕</button>
      </div>
    </header>

    ${toastMsg ? `<div class="h3-wish-toast" role="status">${escapeHtml(toastMsg)}</div>` : ""}

    <div class="h3-wish-layout">
      <aside class="h3-wish-rail" aria-label="Banner Selection">
        ${railHtml}
        <div class="h3-rail-kbd-hint" aria-hidden="true">Keys <b>1–5</b> · <b>↑↓</b> Switch · <b>Esc</b> Close</div>
      </aside>

      <main class="h3-wish-stage" style="--b-accent:${activeBanner.accentHex};--b-accent2:${activeBanner.secondaryHex};">
        <div class="h3-wish-editorial${opts.animateStage ? " is-entering" : ""}">
          <div class="h3-wh-meta">
            <span class="h3-wh-tag">${escapeHtml(activeBanner.chapterTag)}</span>
            <span class="h3-wh-time">⏳ ${escapeHtml(formatCountdown(activeBanner.rotationEndsAtIso))}</span>
            ${pity.guaranteedFeaturedFiveStar ? `<span class="h3-wh-guar">✦ NEXT 5★ 100% FEATURED</span>` : ""}
            ${isSoftPityActive ? `<span class="h3-wh-soft">⚡ SOFT PITY SURGE</span>` : ""}
          </div>
          <h2 class="h3-wh-title">${escapeHtml(activeBanner.title)}</h2>
          <div class="h3-wh-rule" aria-hidden="true"><span></span><i>✦</i><span></span></div>
          <p class="h3-wh-sub">${escapeHtml(activeBanner.subtitle)}</p>
          <p class="h3-wh-lore">"${escapeHtml(activeBanner.loreHook)}"</p>

          <div class="h3-res-bar">
            <span class="h3-res-lbl">RESONANCE HERO</span>
            <div class="h3-res-list">${heroPillsHtml}</div>
          </div>

          ${
            featuredList[0]
              ? `<div class="h3-spot-bar" data-spot-bar="1">
                  <span class="h3-spot-badge">${slotIconForPrize(featuredList[0])} ${escapeHtml(featuredList[0].slotTag || "Super Rare")}</span>
                  <b class="h3-spot-name">${escapeHtml(featuredList[0].name)}</b>
                  <span class="h3-spot-lore">${escapeHtml(featuredList[0].loreEpigraph || featuredList[0].subtitle)}</span>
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
                <span>${isSoftPityActive ? "⚡ Soft Pity Active" : "5★ Super Rare Pity"}</span>
                <b>${pity.fiveStarPity} / ${activeBanner.rules.hardPity}</b>
              </div>
              <div class="h3-g-track"><i style="width:${pityPct}%"></i></div>
            </div>
            ${
              sparkThreshold > 0
                ? `<button type="button" class="h3-gauge spark${sparkReady ? " is-ready" : ""}" data-wish-drawer="spark">
                    <div class="h3-g-top">
                      <span>${sparkReady ? "🌟 Spark Ready!" : "🌟 Spark Crests"}</span>
                      <b>${crests} / ${sparkThreshold}</b>
                    </div>
                    <div class="h3-g-track"><i style="width:${sparkPct}%"></i></div>
                  </button>`
                : activeBanner.id === "wanderers_atelier"
                  ? `<button type="button" class="h3-gauge spark${selector.canClaim ? " is-ready" : ""}" data-wish-drawer="spark">
                      <div class="h3-g-top">
                        <span>${selector.canClaim ? "👑 Selector Ready!" : "👑 300 Selector"}</span>
                        <b>${selector.progress} / ${selector.threshold}</b>
                      </div>
                      <div class="h3-g-track"><i style="width:${Math.min(100, Math.round((selector.progress / selector.threshold) * 100))}%"></i></div>
                    </button>`
                  : `<div class="h3-gauge">
                      <div class="h3-g-top">
                        <span>Welcome Pulls</span>
                        <b>${pity.totalPulls} / ${activeBanner.rules.maxLifetimePulls}</b>
                      </div>
                      <div class="h3-g-track"><i style="width:${Math.min(100, Math.round((pity.totalPulls / activeBanner.rules.maxLifetimePulls) * 100))}%"></i></div>
                    </div>`
            }
            ${
              abundance.firstClaimable
                ? `<button type="button" class="h3-gauge abundance is-ready" data-claim-abundance="${abundance.firstClaimable.threshold}">
                    <div class="h3-g-top">
                      <span>🎁 CLAIM BONUS!</span>
                      <b>${escapeHtml(abundance.firstClaimable.label)}</b>
                    </div>
                    <div class="h3-g-track"><i style="width:100%"></i></div>
                  </button>`
                : abundance.nextTarget
                  ? `<button type="button" class="h3-gauge abundance" data-wish-drawer="diary">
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
              📖 Diary &amp; RP${unclaimedCount > 0 ? `<em class="h3-dot">${unclaimedCount}</em>` : ""}
            </button>
            <button type="button" class="h3-wsub-btn${drawer === "exchange" ? " is-active" : ""}" data-wish-drawer="exchange">✨ Exchange</button>
            <button type="button" class="h3-wsub-btn${drawer === "rates" ? " is-active" : ""}" data-wish-drawer="rates">📊 Rates</button>
            <button type="button" class="h3-wsub-btn${drawer === "history" ? " is-active" : ""}" data-wish-drawer="history">📜 History</button>
          </div>

          <div class="h3-wish-ctas">
            <button type="button" class="h3-pull-btn single" data-wish-pull="1" ${isDepartureDone ? "disabled" : ""}>
              <b>Wish ×1</b>
              <small>${haveTickets >= 1 ? `${ticketIcon} 1 ${ticketName}` : `✦ ${cost1.singleCostAstrals} Astrals`}${!afford1 ? " (Need ✦)" : ""}</small>
            </button>
            <button type="button" class="h3-pull-btn ten" data-wish-pull="10" ${isDepartureDone ? "disabled" : ""}>
              <i class="h3-pull-sheen" aria-hidden="true"></i>
              <span class="h3-pull-badge">4★+ GUARANTEED · +15 ✧ BONUS</span>
              <b>🌠 WISH ×10</b>
              <small>${
                haveTickets >= cost10.ticketCost
                  ? `${ticketIcon} ${cost10.ticketCost} ${ticketName}`
                  : afford10.ticketsToUse > 0
                    ? `${ticketIcon}${afford10.ticketsToUse} + ✦${afford10.astralsNeeded.toLocaleString()}`
                    : `✦ ${activeBanner.rules.tenCostAstrals.toLocaleString()} Astrals`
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
  const spotLoreEl = container.querySelector<HTMLElement>(".h3-spot-lore");
  container.querySelectorAll<HTMLButtonElement>("[data-tryon-feat]").forEach((btn) => {
    const idx = Number(btn.dataset.tryonFeat ?? 0);
    const p = featuredList[idx];
    const focusSpotlight = () => {
      if (!p) return;
      if (spotBadgeEl) spotBadgeEl.textContent = `${slotIconForPrize(p)} ${p.slotTag || "Super Rare"}`;
      if (spotNameEl) spotNameEl.textContent = p.name;
      if (spotLoreEl) spotLoreEl.textContent = p.loreEpigraph || p.subtitle;
    };
    btn.addEventListener("pointerenter", focusSpotlight);
    btn.addEventListener("focus", focusSpotlight);
    btn.addEventListener("click", () => {
      if (p) actions.onTryOnPrize(p);
    });
  });
  container.querySelectorAll<HTMLButtonElement>("[data-pool-tryon]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const p = ratesTryOnLookup[Number(btn.dataset.poolTryon ?? -1)];
      if (p && (p.productNo || p.companionKind || p.dungeonEquipItemId)) actions.onTryOnPrize(p);
    });
  });
  container.querySelectorAll<HTMLButtonElement>("[data-rates-filter]").forEach((btn) => {
    btn.addEventListener("click", () => {
      actions.onChangeRatesFilter?.((btn.dataset.ratesFilter ?? "all") as WishRatesFilter);
    });
  });
  container.querySelectorAll<HTMLElement>("[data-wish-drawer]").forEach((el) => {
    el.addEventListener("click", () => {
      const mode = (el.dataset.wishDrawer ?? "none") as WishDrawerMode;
      actions.onOpenDrawer(mode === drawer ? "none" : mode);
    });
  });
  container.querySelectorAll<HTMLButtonElement>("[data-wish-pull]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const cnt = btn.dataset.wishPull === "1" ? 1 : 10;
      actions.onWish(cnt);
    });
  });
  container.querySelector<HTMLButtonElement>("[data-claim-diary]")?.addEventListener("click", () => actions.onClaimDiary());
  container.querySelector<HTMLButtonElement>("[data-claim-free-daily]")?.addEventListener("click", () => actions.onClaimDailyFreeVoucher?.());
  container.querySelectorAll<HTMLButtonElement>("[data-claim-abundance]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const threshold = Number(btn.dataset.claimAbundance ?? 0);
      if (threshold > 0) actions.onClaimAbundanceMilestone?.(threshold);
    });
  });
  container.querySelector<HTMLButtonElement>("[data-claim-bonus]")?.addEventListener("click", () => actions.onClaimDailyBonus());
  container.querySelectorAll<HTMLButtonElement>("[data-claim-comm]").forEach((btn) => {
    btn.addEventListener("click", () => actions.onClaimCommission(btn.dataset.claimComm as DailyCommissionId));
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
