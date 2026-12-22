/**
 * Full-Bleed Narrative Social Roleplay Astral Wishes Banner Hall Renderer (`gacha/wishRenderer.ts`).
 *
 * Designed after Genshin Impact, Blue Archive & Infinity Nikki for both Desktop & Mobile Landscape:
 *   - Clean Left Banner Rail (5 curated Narrative RP Banners with custom painted art thumbnails)
 *   - Luminous Center Stage with Hero Resonance Selector (all 8 heroes), Live 3D Try-On trigger,
 *     featured prize showcase strip, transparent Pity & Starlight Crest Spark gauges, and `×1` / `×10` CTA
 *   - Slide-over / Tabbed Drawers:
 *       * `rates`    — Exact base, soft-pity, and Markov consolidated probabilities + full prize pool
 *       * `history`  — 200-entry paginated Pull History ledger
 *       * `exchange` — Radiant Stardust & Monthly Lumen Shard Ticket Exchange + Blessing Pass / Giftable Bouquets
 *       * `diary`    — 7-Day Starlight Login Diary + 3 Pure-RP Daily Commissions + Realm/Story Discovery tracker
 */
import { getHeroDisplayName, getHeroPortraitUrl } from "../branding/brandIdentity.ts";
import { CASHSHOP_HERO_ORDER } from "../cashshop/cashShopState.ts";
import { analyzeBannerMarkovRates } from "./gachaMath.ts";
import type { GachaEngine } from "./gachaEngine.ts";
import type {
  DailyCommissionId,
  GachaBannerId,
  GachaBannerPool,
  GachaBannerSpec,
  GachaPrizeSpec,
} from "./types.ts";

export type WishDrawerMode = "none" | "rates" | "history" | "exchange" | "diary" | "spark";

export interface WishDomActions {
  onSelectBanner: (id: GachaBannerId) => void;
  onSelectResonanceHero: (heroId: string) => void;
  onWish: (count: 1 | 10) => void;
  onTryOnPrize: (prize: GachaPrizeSpec) => void;
  onOpenDrawer: (mode: WishDrawerMode) => void;
  onClaimDiary: () => void;
  onClaimCommission: (id: DailyCommissionId) => void;
  onClaimDailyBonus: () => void;
  onRedeemExchange: (offerId: string) => void;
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

export function renderWishHallDom(
  container: HTMLElement,
  engine: GachaEngine,
  activeBanner: GachaBannerSpec,
  activeHeroId: string,
  pool: GachaBannerPool,
  drawer: WishDrawerMode,
  toastMsg: string,
  actions: WishDomActions
): void {
  const wallet = engine.economy.getWallet();
  const pity = engine.getLanePity(activeBanner.lane);
  const crests = engine.getBannerCrests(activeBanner.id);
  const markov = analyzeBannerMarkovRates(activeBanner.rules);
  const selector = engine.getStandardSelectorState();
  const unclaimedCount = engine.economy.getUnclaimedRewardBadgeCount();
  const isDepartureDone = activeBanner.id === "departure_skies" && engine.isDepartureCompleted();

  const cost1 = engine.getPullCost(activeBanner.id, 1);
  const cost10 = engine.getPullCost(activeBanner.id, 10);
  const afford1 = engine.economy.canAffordPull(cost1.currencyKind, cost1.ticketCost, cost1.singleCostAstrals);
  const afford10 = engine.economy.canAffordPull(cost10.currencyKind, cost10.ticketCost, cost10.singleCostAstrals);

  const ticketIcon = activeBanner.currencyKind === "limited" ? "🎫" : "🎟️";
  const ticketName = activeBanner.currencyKind === "limited" ? "Vouchers" : "Tickets";
  const haveTickets =
    activeBanner.currencyKind === "limited" ? wallet.limitedVouchers : wallet.standardTickets;

  const railHtml = engine
    .getAllBanners()
    .map((b) => {
      const active = b.id === activeBanner.id;
      const doneTag = b.id === "departure_skies" && engine.isDepartureCompleted() ? " · DONE" : "";
      return `
        <button type="button" class="h3-wish-tab${active ? " is-active" : ""}" data-wish-banner="${b.id}" style="--b-accent:${b.accentHex};">
          <img class="h3-wt-thumb" src="${escapeHtml(b.bannerArtUrl)}" alt="" loading="lazy" />
          <div class="h3-wt-copy">
            <span class="h3-wt-tag">${escapeHtml(b.currencyKind === "limited" ? "LIMITED" : b.id === "departure_skies" ? "20% OFF" : "STANDARD")}${doneTag}</span>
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
      <button type="button" class="h3-res-hero${active ? " is-active" : ""}" data-res-hero="${hid}" title="Attune Couture & Prop drops to ${escapeHtml(name)}">
        <img src="${escapeHtml(getHeroPortraitUrl(hid))}" alt="${escapeHtml(name)}" />
        <span>${escapeHtml(name)}</span>
      </button>
    `;
  }).join("");

  const featuredStripHtml = pool.featuredSuperRare
    .slice(0, 4)
    .map(
      (p, idx) => `
      <button type="button" class="h3-feat-chip" data-tryon-feat="${idx}" title="Click to preview ${escapeHtml(p.name)} live in 3D">
        <img src="${escapeHtml(p.icon)}" alt="${escapeHtml(p.name)}" />
        <div class="h3-fc-meta">
          <span class="h3-fc-stars">★★★★★ SUPER RARE</span>
          <b>${escapeHtml(p.name)}</b>
          <small>${escapeHtml(p.subtitle)}</small>
        </div>
        <span class="h3-fc-eye">👁 3D</span>
      </button>
    `
    )
    .join("");

  const pityPct = Math.min(100, Math.round((pity.fiveStarPity / activeBanner.rules.hardPity) * 100));
  const sparkThreshold = activeBanner.rules.sparkThreshold;
  const sparkPct = sparkThreshold > 0 ? Math.min(100, Math.round((crests / sparkThreshold) * 100)) : 0;

  let drawerHtml = "";
  if (drawer === "rates") {
    drawerHtml = `
      <div class="h3-wish-drawer">
        <div class="h3-wd-head">
          <h4>📊 Transparent Rates &amp; Attuned Pool — ${escapeHtml(activeBanner.title)}</h4>
          <button type="button" class="h3-wd-close" data-wish-drawer="none">✕</button>
        </div>
        <div class="h3-wd-body">
          <div class="h3-rate-grid">
            <div class="h3-rate-box gold"><b>${markov.consolidatedFiveStarPct}%</b><span>Super Rare 5★ (${escapeHtml(activeBanner.superRareLabel)})</span></div>
            <div class="h3-rate-box violet"><b>${markov.consolidatedFourStarPct}%</b><span>IB Rare 4★ (IB Top/Bot/Glove/Shoe)</span></div>
            <div class="h3-rate-box"><b>${markov.baseThreeStarPct}%</b><span>Rare 3★ (Non-IB Costumes)</span></div>
            <div class="h3-rate-box"><b>${markov.baseCommonPct}%</b><span>Common 2★ (Dungeon/NPC Equip)</span></div>
          </div>
          <p class="h3-wd-note">
            <b>4-Tier Factory Separation (${escapeHtml(getHeroDisplayName(activeHeroId, activeHeroId))}):</b>
            Common = original Dungeon &amp; NPC Equipment (Weapon, Top, Bottom, Gloves, Shoes);
            Rare = Non-Ice-Burner Costumes;
            IB Rare = Ice Burner Body Pieces (Top, Bottom, Gloves, Shoes);
            Super Rare = ${escapeHtml(activeBanner.superRareLabel)}.
            Soft pity starts at Pull ${activeBanner.rules.softPityStart}, hard pity at Pull ${activeBanner.rules.hardPity}.
            ${activeBanner.rules.hasCarryOverGuarantee ? " Losing a 50/50 carries over permanently across this lane." : ""}
            ${sparkThreshold > 0 ? ` Redeem ${sparkThreshold} Starlight Crests to Spark without resetting pity.` : ""}
          </p>
          <h5>★★★★★ Super Rare — ${escapeHtml(activeBanner.superRareLabel)} (${pool.featuredSuperRare.length} Featured · ${pool.standardSuperRare.length} Pool)</h5>
          <div class="h3-pool-pills">${pool.featuredSuperRare.map((p) => `<span class="h3-pp-chip t5">${escapeHtml(p.name)}</span>`).join("")}</div>
          <h5>★★★★ IB Rare — Ice Burner Body Pieces (${pool.featuredIbRare.length} Featured · ${pool.standardIbRare.length} Pool)</h5>
          <div class="h3-pool-pills">${pool.featuredIbRare.map((p) => `<span class="h3-pp-chip t4">${escapeHtml(p.name)}</span>`).join("")}</div>
          <h5>★★★ Rare — Non-IB Costumes (${pool.rareCostumes.length})</h5>
          <div class="h3-pool-pills">${pool.rareCostumes.slice(0, 12).map((p) => `<span class="h3-pp-chip t3">${escapeHtml(p.name)}</span>`).join("")}${pool.rareCostumes.length > 12 ? `<span class="h3-pp-chip t3">+${pool.rareCostumes.length - 12} more costumes</span>` : ""}</div>
          <h5>★★ Common — Dungeon &amp; NPC Equipment (${pool.commonEquipment.length})</h5>
          <div class="h3-pool-pills">${pool.commonEquipment.slice(0, 12).map((p) => `<span class="h3-pp-chip t2">${escapeHtml(p.name)}</span>`).join("")}${pool.commonEquipment.length > 12 ? `<span class="h3-pp-chip t2">+${pool.commonEquipment.length - 12} more equipment</span>` : ""}</div>
        </div>
      </div>
    `;
  } else if (drawer === "history") {
    const entries = engine.getLaneHistory(activeBanner.lane);
    drawerHtml = `
      <div class="h3-wish-drawer">
        <div class="h3-wd-head">
          <h4>📜 Wish History Ledger (${entries.length} / 200 · ${escapeHtml(activeBanner.title)})</h4>
          <button type="button" class="h3-wd-close" data-wish-drawer="none">✕</button>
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
      <div class="h3-wish-drawer">
        <div class="h3-wd-head">
          <h4>✨ Starlight Exchange &amp; Astral Blessings</h4>
          <button type="button" class="h3-wd-close" data-wish-drawer="none">✕</button>
        </div>
        <div class="h3-wd-body">
          <div class="h3-ex-balances">
            <span>✨ Radiant Stardust: <b>${wallet.radiantStardust.toLocaleString()}</b></span>
            <span>✧ Lumen Shards: <b>${wallet.lumenShards.toLocaleString()}</b></span>
            <span>✦ Astrals: <b>${wallet.astrals.toLocaleString()}</b></span>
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
      <div class="h3-wish-drawer">
        <div class="h3-wd-head">
          <h4>📖 Starlight Diary &amp; Narrative RP Commissions</h4>
          <button type="button" class="h3-wd-close" data-wish-drawer="none">✕</button>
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
        </div>
      </div>
    `;
  } else if (drawer === "spark") {
    const isStandardSel = activeBanner.id === "wanderers_atelier";
    const picks = isStandardSel ? pool.standardSuperRare.slice(0, 8) : pool.featuredSuperRare;
    const canClaim = isStandardSel ? selector.canClaim : crests >= sparkThreshold;
    drawerHtml = `
      <div class="h3-wish-drawer">
        <div class="h3-wd-head">
          <h4>${isStandardSel ? "👑 300-Pull Grand Selector" : `🌟 Starlight Crest Spark (${crests}/${sparkThreshold})`}</h4>
          <button type="button" class="h3-wd-close" data-wish-drawer="none">✕</button>
        </div>
        <div class="h3-wd-body">
          <p class="h3-wd-note">
            ${
              isStandardSel
                ? `Choose ANY 5★ Riding Mount, Mythic Spirit, or Complete Couture Set once you reach 300 Standard Wishes (${selector.progress}/300).`
                : `Redeem ${sparkThreshold} Starlight Crests to hand-pick any Featured 5★ prize below — your pity counter is NEVER reset!`
            }
          </p>
          <div class="h3-spark-grid">
            ${picks
              .map(
                (p, idx) => `
                <div class="h3-spark-card">
                  <img src="${escapeHtml(p.icon)}" alt="${escapeHtml(p.name)}" />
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
        <span class="h3-wal-pill astrals" title="Astrals (160 = 1 Wish)">✦ <b>${wallet.astrals.toLocaleString()}</b></span>
        <span class="h3-wal-pill limited" title="Starlight Vouchers (Limited Banners)">🎫 <b>${wallet.limitedVouchers}</b></span>
        <span class="h3-wal-pill standard" title="Wanderer's Tickets (Departure & Standard)">🎟️ <b>${wallet.standardTickets}</b></span>
        <span class="h3-wal-pill dust" title="Radiant Stardust">✨ <b>${wallet.radiantStardust}</b></span>
        <button type="button" class="h3-wish-close" data-wish-close="1" aria-label="Close Astral Wishes">✕</button>
      </div>
    </header>

    ${toastMsg ? `<div class="h3-wish-toast" role="status">${escapeHtml(toastMsg)}</div>` : ""}

    <div class="h3-wish-layout">
      <aside class="h3-wish-rail" aria-label="Banner Selection">
        ${railHtml}
      </aside>

      <main class="h3-wish-stage" style="--b-accent:${activeBanner.accentHex};--b-accent2:${activeBanner.secondaryHex};">
        <div class="h3-wish-editorial">
          <div class="h3-wh-meta">
            <span class="h3-wh-tag">${escapeHtml(activeBanner.chapterTag)}</span>
            <span class="h3-wh-time">⏳ ${escapeHtml(formatCountdown(activeBanner.rotationEndsAtIso))}</span>
            ${pity.guaranteedFeaturedFiveStar ? `<span class="h3-wh-guar">✦ NEXT 5★ 100% FEATURED</span>` : ""}
          </div>
          <h2 class="h3-wh-title">${escapeHtml(activeBanner.title)}</h2>
          <div class="h3-wh-rule" aria-hidden="true"><span></span><i>✦</i><span></span></div>
          <p class="h3-wh-sub">${escapeHtml(activeBanner.subtitle)}</p>
          <p class="h3-wh-lore">"${escapeHtml(activeBanner.loreHook)}"</p>

          <div class="h3-res-bar">
            <span class="h3-res-lbl">RESONANCE HERO</span>
            <div class="h3-res-list">${heroPillsHtml}</div>
          </div>

          <div class="h3-feat-strip">
            ${featuredStripHtml}
          </div>
        </div>

        <footer class="h3-wish-dock">
          <div class="h3-wish-gauges">
            <div class="h3-gauge">
              <div class="h3-g-top">
                <span>5★ Pity</span>
                <b>${pity.fiveStarPity} / ${activeBanner.rules.hardPity}</b>
              </div>
              <div class="h3-g-track"><i style="width:${pityPct}%"></i></div>
            </div>
            ${
              sparkThreshold > 0
                ? `<button type="button" class="h3-gauge spark" data-wish-drawer="spark">
                    <div class="h3-g-top">
                      <span>🌟 Spark Crests</span>
                      <b>${crests} / ${sparkThreshold}</b>
                    </div>
                    <div class="h3-g-track"><i style="width:${sparkPct}%"></i></div>
                  </button>`
                : activeBanner.id === "wanderers_atelier"
                  ? `<button type="button" class="h3-gauge spark" data-wish-drawer="spark">
                      <div class="h3-g-top">
                        <span>👑 300 Selector</span>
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
          </div>

          <div class="h3-wish-subnav">
            <button type="button" class="h3-wsub-btn" data-wish-drawer="diary">
              📖 Diary &amp; RP Tasks${unclaimedCount > 0 ? `<em class="h3-dot">${unclaimedCount}</em>` : ""}
            </button>
            <button type="button" class="h3-wsub-btn" data-wish-drawer="exchange">✨ Exchange</button>
            <button type="button" class="h3-wsub-btn" data-wish-drawer="rates">📊 Rates</button>
            <button type="button" class="h3-wsub-btn" data-wish-drawer="history">📜 History</button>
          </div>

          <div class="h3-wish-ctas">
            <button type="button" class="h3-pull-btn single" data-wish-pull="1" ${isDepartureDone ? "disabled" : ""}>
              <b>Wish ×1</b>
              <small>${haveTickets >= 1 ? `${ticketIcon} 1 ${ticketName}` : `✦ ${cost1.singleCostAstrals} Astrals`}${!afford1 ? " (Need ✦)" : ""}</small>
            </button>
            <button type="button" class="h3-pull-btn ten" data-wish-pull="10" ${isDepartureDone ? "disabled" : ""}>
              <i class="h3-pull-sheen" aria-hidden="true"></i>
              <span class="h3-pull-badge">4★+ GUARANTEED</span>
              <b>🌠 Wish ×10</b>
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

  // Wire declarative DOM interactions cleanly
  container.querySelector<HTMLButtonElement>("[data-wish-close]")?.addEventListener("click", () => actions.onClose());
  container.querySelectorAll<HTMLButtonElement>("[data-wish-banner]").forEach((btn) => {
    btn.addEventListener("click", () => actions.onSelectBanner(btn.dataset.wishBanner as GachaBannerId));
  });
  container.querySelectorAll<HTMLButtonElement>("[data-res-hero]").forEach((btn) => {
    btn.addEventListener("click", () => actions.onSelectResonanceHero(btn.dataset.resHero ?? "elsword"));
  });
  container.querySelectorAll<HTMLButtonElement>("[data-tryon-feat]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const p = pool.featuredSuperRare[Number(btn.dataset.tryonFeat ?? 0)];
      if (p) actions.onTryOnPrize(p);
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
  container.querySelector<HTMLButtonElement>("[data-claim-bonus]")?.addEventListener("click", () => actions.onClaimDailyBonus());
  container.querySelectorAll<HTMLButtonElement>("[data-claim-comm]").forEach((btn) => {
    btn.addEventListener("click", () => actions.onClaimCommission(btn.dataset.claimComm as DailyCommissionId));
  });
  container.querySelectorAll<HTMLButtonElement>("[data-redeem-offer]").forEach((btn) => {
    btn.addEventListener("click", () => actions.onRedeemExchange(btn.dataset.redeemOffer ?? ""));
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
