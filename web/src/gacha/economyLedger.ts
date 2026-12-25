/**
 * Unified HEAV3NS Sovereign Economy Ledger (`gacha/economyLedger.ts`).
 *
 * Single source of truth for:
 *   - Astrals (`✦`, primary premium/wish currency), Starlight Vouchers (`🎫`),
 *     Wanderer's Tickets (`🎟️`), Radiant Stardust (`✨`), and Lumen Shards (`✧`)
 *   - Pure Narrative Roleplay Free Income Loop:
 *       * 3 Daily Narrative Commissions (`240 ✦/day` = 1.5 free wishes/day)
 *       * 7-Day Starlight Login Diary (`800 ✦` + `2 🎟️` + `5 🎫`)
 *       * First-Visit Realm Discovery (`160 ✦` × 16 realms = `2,560 ✦`)
 *       * Story Room Chronicle Milestones (`160 ✦` × 8 templates = `1,280 ✦`)
 *       * Companion Bond Intimacy Milestones (`+60 / +100 / +160 ✦`)
 *   - Monthly Lumen Shard Exchange (`5 🎫` + `5 🎟️` / month) & Unlimited Radiant Stardust Exchange
 *   - Blessing of the Astral Sky (30-day pass) & Newcomer First-Chapter Welcome Gift (`10 🎟️` + `1,600 ✦`)
 */
import type {
  DailyCommissionId,
  DailyCommissionProgress,
  EconomyWallet,
  MonthlyExchangeOffer,
  StarlightDiaryDay,
} from "./types.ts";

const STORAGE_KEY = "heav3ns_economy_ledger_v1";

export const STARLIGHT_DIARY_REWARDS: readonly StarlightDiaryDay[] = Object.freeze([
  { day: 1, label: "320 Astrals", icon: "✦", astrals: 320 },
  { day: 2, label: "1 Wanderer Ticket", icon: "🎟️", standardTickets: 1 },
  { day: 3, label: "160 Astrals", icon: "✦", astrals: 160 },
  { day: 4, label: "1 Wanderer Ticket", icon: "🎟️", standardTickets: 1 },
  { day: 5, label: "320 Astrals", icon: "✦", astrals: 320 },
  { day: 6, label: "2 Starlight Vouchers", icon: "🎫", limitedVouchers: 2 },
  { day: 7, label: "3 Starlight Vouchers", icon: "🌠", limitedVouchers: 3 },
]);

export const MONTHLY_EXCHANGE_OFFERS: readonly MonthlyExchangeOffer[] = Object.freeze([
  {
    id: "stardust_limited_voucher",
    title: "Starlight Voucher",
    desc: "1× Limited Banner Wish (Unlimited)",
    icon: "🎫",
    costCurrency: "radiantStardust",
    costAmount: 5,
    grantCurrency: "limitedVouchers",
    grantAmount: 1,
    monthlyLimit: 0,
  },
  {
    id: "stardust_standard_ticket",
    title: "Wanderer's Ticket",
    desc: "1× Departure / Atelier Wish (Unlimited)",
    icon: "🎟️",
    costCurrency: "radiantStardust",
    costAmount: 5,
    grantCurrency: "standardTickets",
    grantAmount: 1,
    monthlyLimit: 0,
  },
  {
    id: "shards_monthly_limited",
    title: "Monthly Starlight Voucher",
    desc: "Discounted Limited Wish from 3★ Shards",
    icon: "🎫",
    costCurrency: "lumenShards",
    costAmount: 75,
    grantCurrency: "limitedVouchers",
    grantAmount: 1,
    monthlyLimit: 5,
  },
  {
    id: "shards_monthly_standard",
    title: "Monthly Wanderer's Ticket",
    desc: "Discounted Standard Wish from Shards",
    icon: "🎟️",
    costCurrency: "lumenShards",
    costAmount: 75,
    grantCurrency: "standardTickets",
    grantAmount: 1,
    monthlyLimit: 5,
  },
  {
    id: "shards_unlimited_limited",
    title: "Forged Starlight Voucher",
    desc: "Scarce Unlimited Relic Shard Forge",
    icon: "🎫",
    costCurrency: "lumenShards",
    costAmount: 150,
    grantCurrency: "limitedVouchers",
    grantAmount: 1,
    monthlyLimit: 0,
  },
  {
    id: "shards_unlimited_standard",
    title: "Forged Wanderer's Ticket",
    desc: "Scarce Unlimited Relic Shard Forge",
    icon: "🎟️",
    costCurrency: "lumenShards",
    costAmount: 120,
    grantCurrency: "standardTickets",
    grantAmount: 1,
    monthlyLimit: 0,
  },
]);

interface CommissionDef {
  id: DailyCommissionId;
  title: string;
  desc: string;
  icon: string;
  rewardAstrals: number;
}

const DAILY_COMMISSION_DEFS: readonly CommissionDef[] = Object.freeze([
  {
    id: "visit_realm",
    title: "Skyward Stroll",
    desc: "Travel to any Astralyn realm via Astrolabe Gate or World Map (N).",
    icon: "🗺️",
    rewardAstrals: 60,
  },
  {
    id: "pose_or_photo",
    title: "Starlight Snapshot",
    desc: "Strike a Pose (B) or capture a Celestial Camera photo (F9).",
    icon: "📸",
    rewardAstrals: 60,
  },
  {
    id: "companion_or_story",
    title: "Chronicle Heartbeat",
    desc: "Emote/feed a Companion (U) or share a Story Room scene (T).",
    icon: "🎭",
    rewardAstrals: 60,
  },
]);

export const DAILY_ALL_CLEAR_BONUS_ASTRALS = 60;
export const REALM_DISCOVERY_REWARD_ASTRALS = 160;
export const STORY_TEMPLATE_REWARD_ASTRALS = 160;

function todayUtcKey(date = new Date()): string {
  return date.toISOString().slice(0, 10);
}

function monthUtcKey(date = new Date()): string {
  return date.toISOString().slice(0, 7);
}

interface PersistedEconomy {
  wallet: EconomyWallet;
  diaryDayIndex: number;
  diaryLastClaimKey: string | null;
  dailyFreeVoucherClaimKey?: string | null;
  commissionsDateKey: string;
  completedCommissions: DailyCommissionId[];
  claimedCommissions: DailyCommissionId[];
  dailyBonusClaimed: boolean;
  discoveredRealms: string[];
  completedStoryTemplates: string[];
  monthlyPurchaseMonthKey: string;
  monthlyPurchaseCounts: Record<string, number>;
}

export class EconomyLedger {
  private readonly persistEnabled: boolean;
  private readonly listeners = new Set<() => void>();

  private wallet: EconomyWallet = {
    // Generous Day-1 First-Chapter Welcome Pack (enough for immediate 20+ pulls + Atelier styling!)
    astrals: 3_200,
    limitedVouchers: 5,
    standardTickets: 10,
    radiantStardust: 0,
    lumenShards: 0,
    blessingDaysRemaining: 0,
    blessingClaimedTodayKey: null,
  };

  private diaryDayIndex = 0; // 0..6 next day to claim
  private diaryLastClaimKey: string | null = null;
  private dailyFreeVoucherClaimKey: string | null = null;

  private commissionsDateKey = todayUtcKey();
  private readonly completedCommissions = new Set<DailyCommissionId>();
  private readonly claimedCommissions = new Set<DailyCommissionId>();
  private dailyBonusClaimed = false;

  private readonly discoveredRealms = new Set<string>();
  private readonly completedStoryTemplates = new Set<string>();

  private monthlyPurchaseMonthKey = monthUtcKey();
  private monthlyPurchaseCounts: Record<string, number> = {};

  constructor(persistEnabled = typeof window !== "undefined") {
    this.persistEnabled = persistEnabled;
    this.restore();
  }

  public onChange(cb: () => void): () => void {
    this.listeners.add(cb);
    return () => this.listeners.delete(cb);
  }

  private emit(): void {
    this.save();
    for (const cb of this.listeners) cb();
  }

  public getWallet(): EconomyWallet {
    return { ...this.wallet };
  }

  /** Direct adjustment helper (used by GachaEngine atomic commits & sandbox/testing). */
  public applyDelta(delta: Partial<EconomyWallet>): EconomyWallet {
    if (delta.astrals) this.wallet.astrals = Math.max(0, Math.floor(this.wallet.astrals + delta.astrals));
    if (delta.limitedVouchers) {
      this.wallet.limitedVouchers = Math.max(0, Math.floor(this.wallet.limitedVouchers + delta.limitedVouchers));
    }
    if (delta.standardTickets) {
      this.wallet.standardTickets = Math.max(0, Math.floor(this.wallet.standardTickets + delta.standardTickets));
    }
    if (delta.radiantStardust) {
      this.wallet.radiantStardust = Math.max(0, Math.floor(this.wallet.radiantStardust + delta.radiantStardust));
    }
    if (delta.lumenShards) {
      this.wallet.lumenShards = Math.max(0, Math.floor(this.wallet.lumenShards + delta.lumenShards));
    }
    this.emit();
    return this.getWallet();
  }

  /** Synchronizes external Astral balance updates (e.g. from Celestial Atelier spend/top-up). */
  public setAstrals(nextAstrals: number): void {
    const clean = Math.max(0, Math.floor(nextAstrals));
    if (clean === this.wallet.astrals) return;
    this.wallet.astrals = clean;
    this.emit();
  }

  /** Reconciles server-authoritative wallet balances returned by `POST /v1/economy/wish`, `convert-kc`, or `promo`. */
  public reconcileAuthoritativeWallet(serverWallet: {
    astrals?: number;
    limitedVouchers?: number;
    standardTickets?: number;
    radiantStardust?: number;
    lumenShards?: number;
  }): void {
    let changed = false;
    if (typeof serverWallet.astrals === "number" && Number.isFinite(serverWallet.astrals)) {
      const next = Math.max(0, Math.floor(serverWallet.astrals));
      if (this.wallet.astrals !== next) {
        this.wallet.astrals = next;
        changed = true;
      }
    }
    if (typeof serverWallet.limitedVouchers === "number" && Number.isFinite(serverWallet.limitedVouchers)) {
      const next = Math.max(0, Math.floor(serverWallet.limitedVouchers));
      if (this.wallet.limitedVouchers !== next) {
        this.wallet.limitedVouchers = next;
        changed = true;
      }
    }
    if (typeof serverWallet.standardTickets === "number" && Number.isFinite(serverWallet.standardTickets)) {
      const next = Math.max(0, Math.floor(serverWallet.standardTickets));
      if (this.wallet.standardTickets !== next) {
        this.wallet.standardTickets = next;
        changed = true;
      }
    }
    if (typeof serverWallet.radiantStardust === "number" && Number.isFinite(serverWallet.radiantStardust)) {
      const next = Math.max(0, Math.floor(serverWallet.radiantStardust));
      if (this.wallet.radiantStardust !== next) {
        this.wallet.radiantStardust = next;
        changed = true;
      }
    }
    if (typeof serverWallet.lumenShards === "number" && Number.isFinite(serverWallet.lumenShards)) {
      const next = Math.max(0, Math.floor(serverWallet.lumenShards));
      if (this.wallet.lumenShards !== next) {
        this.wallet.lumenShards = next;
        changed = true;
      }
    }
    if (changed) {
      this.emit();
    }
  }

  /** Exports a compact cloud snapshot for `profile.economy_json`. */
  public exportCloudSnapshot(): Record<string, unknown> {
    this.ensureTodayCommissions();
    this.ensureCurrentMonth();
    return {
      version: 2,
      wallet: this.getWallet(),
      diaryDayIndex: this.diaryDayIndex,
      diaryLastClaimKey: this.diaryLastClaimKey,
      dailyFreeVoucherClaimKey: this.dailyFreeVoucherClaimKey,
      commissionsDateKey: this.commissionsDateKey,
      completedCommissions: Array.from(this.completedCommissions),
      claimedCommissions: Array.from(this.claimedCommissions),
      dailyBonusClaimed: this.dailyBonusClaimed,
      discoveredRealms: Array.from(this.discoveredRealms).slice(0, 64),
      completedStoryTemplates: Array.from(this.completedStoryTemplates).slice(0, 64),
      monthlyPurchaseMonthKey: this.monthlyPurchaseMonthKey,
      monthlyPurchaseCounts: { ...this.monthlyPurchaseCounts },
    };
  }

  /** Hydrates full wallet & RP economy progression from authoritative cloud `profile.economy_json`. */
  public hydrateFromCloudSnapshot(raw: Record<string, unknown> | null | undefined): boolean {
    if (!raw || typeof raw !== "object") return false;
    let changed = false;

    const w = raw.wallet && typeof raw.wallet === "object"
      ? (raw.wallet as Record<string, unknown>)
      : null;
    if (w) {
      if (typeof w.astrals === "number" && Number.isFinite(w.astrals)) {
        this.wallet.astrals = Math.max(0, Math.floor(w.astrals));
        changed = true;
      }
      if (typeof w.limitedVouchers === "number" && Number.isFinite(w.limitedVouchers)) {
        this.wallet.limitedVouchers = Math.max(0, Math.floor(w.limitedVouchers));
        changed = true;
      }
      if (typeof w.standardTickets === "number" && Number.isFinite(w.standardTickets)) {
        this.wallet.standardTickets = Math.max(0, Math.floor(w.standardTickets));
        changed = true;
      }
      if (typeof w.radiantStardust === "number" && Number.isFinite(w.radiantStardust)) {
        this.wallet.radiantStardust = Math.max(0, Math.floor(w.radiantStardust));
        changed = true;
      }
      if (typeof w.lumenShards === "number" && Number.isFinite(w.lumenShards)) {
        this.wallet.lumenShards = Math.max(0, Math.floor(w.lumenShards));
        changed = true;
      }
      if (typeof w.blessingDaysRemaining === "number" && Number.isFinite(w.blessingDaysRemaining)) {
        this.wallet.blessingDaysRemaining = Math.max(0, Math.floor(w.blessingDaysRemaining));
        changed = true;
      }
      if (typeof w.blessingClaimedTodayKey === "string" || w.blessingClaimedTodayKey === null) {
        this.wallet.blessingClaimedTodayKey = w.blessingClaimedTodayKey as string | null;
        changed = true;
      }
    }

    if (raw.version === 2) {
      if (typeof raw.diaryDayIndex === "number" && Number.isFinite(raw.diaryDayIndex)) {
        this.diaryDayIndex = Math.max(0, Math.floor(raw.diaryDayIndex));
      }
      if (typeof raw.diaryLastClaimKey === "string" || raw.diaryLastClaimKey === null) {
        this.diaryLastClaimKey = raw.diaryLastClaimKey as string | null;
      }
      if (typeof raw.dailyFreeVoucherClaimKey === "string" || raw.dailyFreeVoucherClaimKey === null) {
        this.dailyFreeVoucherClaimKey = raw.dailyFreeVoucherClaimKey as string | null;
      }
      if (typeof raw.commissionsDateKey === "string") {
        this.commissionsDateKey = raw.commissionsDateKey;
      }
      if (Array.isArray(raw.completedCommissions)) {
        this.completedCommissions.clear();
        for (const id of raw.completedCommissions) {
          if (typeof id === "string") this.completedCommissions.add(id as DailyCommissionId);
        }
      }
      if (Array.isArray(raw.claimedCommissions)) {
        this.claimedCommissions.clear();
        for (const id of raw.claimedCommissions) {
          if (typeof id === "string") this.claimedCommissions.add(id as DailyCommissionId);
        }
      }
      if (typeof raw.dailyBonusClaimed === "boolean") {
        this.dailyBonusClaimed = raw.dailyBonusClaimed;
      }
      if (Array.isArray(raw.discoveredRealms)) {
        this.discoveredRealms.clear();
        for (const r of raw.discoveredRealms) {
          if (typeof r === "string" && r) this.discoveredRealms.add(r);
        }
      }
      if (Array.isArray(raw.completedStoryTemplates)) {
        this.completedStoryTemplates.clear();
        for (const s of raw.completedStoryTemplates) {
          if (typeof s === "string" && s) this.completedStoryTemplates.add(s);
        }
      }
      if (typeof raw.monthlyPurchaseMonthKey === "string") {
        this.monthlyPurchaseMonthKey = raw.monthlyPurchaseMonthKey;
      }
      if (raw.monthlyPurchaseCounts && typeof raw.monthlyPurchaseCounts === "object") {
        this.monthlyPurchaseCounts = { ...(raw.monthlyPurchaseCounts as Record<string, number>) };
      }
      changed = true;
    }

    if (changed) {
      this.emit();
    }
    return changed;
  }

  public canAffordPull(
    currencyKind: "limited" | "standard",
    ticketCost: number,
    singleCostAstrals: number
  ): {
    ok: boolean;
    ticketsToUse: number;
    astralsNeeded: number;
    shortfallAstrals: number;
  } {
    const haveTickets =
      currencyKind === "limited" ? this.wallet.limitedVouchers : this.wallet.standardTickets;
    const ticketsToUse = Math.min(haveTickets, ticketCost);
    const missingTickets = ticketCost - ticketsToUse;
    const astralsNeeded = missingTickets * singleCostAstrals;
    const shortfallAstrals = Math.max(0, astralsNeeded - this.wallet.astrals);
    return {
      ok: shortfallAstrals === 0,
      ticketsToUse,
      astralsNeeded,
      shortfallAstrals,
    };
  }

  /** Atomic currency deduction for a wish commit. */
  public deductForPull(
    currencyKind: "limited" | "standard",
    ticketCost: number,
    singleCostAstrals: number
  ): { ok: boolean; ticketsSpent: number; astralsSpent: number; error?: string } {
    const check = this.canAffordPull(currencyKind, ticketCost, singleCostAstrals);
    if (!check.ok) {
      return {
        ok: false,
        ticketsSpent: 0,
        astralsSpent: 0,
        error: `Need ${check.shortfallAstrals.toLocaleString()} more Astrals.`,
      };
    }
    if (currencyKind === "limited") {
      this.wallet.limitedVouchers -= check.ticketsToUse;
    } else {
      this.wallet.standardTickets -= check.ticketsToUse;
    }
    this.wallet.astrals -= check.astralsNeeded;
    this.emit();
    return {
      ok: true,
      ticketsSpent: check.ticketsToUse,
      astralsSpent: check.astralsNeeded,
    };
  }

  // ── Rule of Abundance: Daily Free Starlight Voucher ─────────────────────

  public canClaimDailyFreeVoucher(now = new Date()): boolean {
    return this.dailyFreeVoucherClaimKey !== todayUtcKey(now);
  }

  public claimDailyFreeVoucher(now = new Date()): { ok: boolean; error?: string; vouchers: number } {
    const key = todayUtcKey(now);
    if (this.dailyFreeVoucherClaimKey === key) {
      return { ok: false, error: "Today's Free Starlight Voucher was already claimed.", vouchers: 0 };
    }
    this.dailyFreeVoucherClaimKey = key;
    this.wallet.limitedVouchers += 1;
    this.emit();
    return { ok: true, vouchers: 1 };
  }

  // ── 7-Day Starlight Login Diary ──────────────────────────────────────────

  public getDiaryStatus(now = new Date()): {
    currentDayNumber: number;
    claimedToday: boolean;
    days: readonly StarlightDiaryDay[];
  } {
    const key = todayUtcKey(now);
    return {
      currentDayNumber: (this.diaryDayIndex % STARLIGHT_DIARY_REWARDS.length) + 1,
      claimedToday: this.diaryLastClaimKey === key,
      days: STARLIGHT_DIARY_REWARDS,
    };
  }

  public claimDailyDiary(now = new Date()): { ok: boolean; reward?: StarlightDiaryDay; error?: string } {
    const key = todayUtcKey(now);
    if (this.diaryLastClaimKey === key) {
      return { ok: false, error: "Today's Starlight Diary stamp is already claimed." };
    }
    const idx = this.diaryDayIndex % STARLIGHT_DIARY_REWARDS.length;
    const reward = STARLIGHT_DIARY_REWARDS[idx];
    this.diaryLastClaimKey = key;
    this.diaryDayIndex = (idx + 1) % STARLIGHT_DIARY_REWARDS.length;
    this.wallet.astrals += reward.astrals ?? 0;
    this.wallet.limitedVouchers += reward.limitedVouchers ?? 0;
    this.wallet.standardTickets += reward.standardTickets ?? 0;
    this.emit();
    return { ok: true, reward };
  }

  // ── Daily Narrative Roleplay Commissions ─────────────────────────────────

  private ensureTodayCommissions(now = new Date()): void {
    const key = todayUtcKey(now);
    if (this.commissionsDateKey !== key) {
      this.commissionsDateKey = key;
      this.completedCommissions.clear();
      this.claimedCommissions.clear();
      this.dailyBonusClaimed = false;
    }
  }

  public getDailyCommissions(now = new Date()): {
    items: DailyCommissionProgress[];
    completedCount: number;
    allCleared: boolean;
    bonusClaimed: boolean;
    bonusAstrals: number;
  } {
    this.ensureTodayCommissions(now);
    const items = DAILY_COMMISSION_DEFS.map((d) => ({
      ...d,
      completed: this.completedCommissions.has(d.id),
      claimed: this.claimedCommissions.has(d.id),
    }));
    const completedCount = items.filter((i) => i.completed).length;
    return {
      items,
      completedCount,
      allCleared: completedCount === DAILY_COMMISSION_DEFS.length,
      bonusClaimed: this.dailyBonusClaimed,
      bonusAstrals: DAILY_ALL_CLEAR_BONUS_ASTRALS,
    };
  }

  /** Marks a pure-RP Daily Commission complete (idempotent per UTC day). */
  public recordCommissionActivity(id: DailyCommissionId, now = new Date()): boolean {
    this.ensureTodayCommissions(now);
    if (this.completedCommissions.has(id)) return false;
    this.completedCommissions.add(id);
    this.emit();
    return true;
  }

  public claimCommission(id: DailyCommissionId, now = new Date()): { ok: boolean; astrals: number } {
    this.ensureTodayCommissions(now);
    const def = DAILY_COMMISSION_DEFS.find((d) => d.id === id);
    if (!def || !this.completedCommissions.has(id) || this.claimedCommissions.has(id)) {
      return { ok: false, astrals: 0 };
    }
    this.claimedCommissions.add(id);
    this.wallet.astrals += def.rewardAstrals;
    this.emit();
    return { ok: true, astrals: def.rewardAstrals };
  }

  public claimDailyAllClearBonus(now = new Date()): { ok: boolean; astrals: number } {
    this.ensureTodayCommissions(now);
    if (this.dailyBonusClaimed || this.completedCommissions.size < DAILY_COMMISSION_DEFS.length) {
      return { ok: false, astrals: 0 };
    }
    this.dailyBonusClaimed = true;
    this.wallet.astrals += DAILY_ALL_CLEAR_BONUS_ASTRALS;
    this.emit();
    return { ok: true, astrals: DAILY_ALL_CLEAR_BONUS_ASTRALS };
  }

  // ── Realm Discovery & Story Room Chronicle Rewards ───────────────────────

  public recordRealmDiscovery(worldSlug: string): { isNew: boolean; astralsAwarded: number } {
    const slug = worldSlug.trim().toLowerCase();
    if (!slug || this.discoveredRealms.has(slug)) {
      return { isNew: false, astralsAwarded: 0 };
    }
    this.discoveredRealms.add(slug);
    this.wallet.astrals += REALM_DISCOVERY_REWARD_ASTRALS;
    this.emit();
    return { isNew: true, astralsAwarded: REALM_DISCOVERY_REWARD_ASTRALS };
  }

  public recordStoryTemplateCompleted(templateId: string): { isNew: boolean; astralsAwarded: number } {
    const id = templateId.trim();
    if (!id || this.completedStoryTemplates.has(id)) {
      return { isNew: false, astralsAwarded: 0 };
    }
    this.completedStoryTemplates.add(id);
    this.wallet.astrals += STORY_TEMPLATE_REWARD_ASTRALS;
    this.emit();
    return { isNew: true, astralsAwarded: STORY_TEMPLATE_REWARD_ASTRALS };
  }

  public getDiscoverySummary(): { realmsFound: number; storiesCompleted: number } {
    return {
      realmsFound: this.discoveredRealms.size,
      storiesCompleted: this.completedStoryTemplates.size,
    };
  }

  // ── Starlight Exchange & Monthly Shard Shop ──────────────────────────────

  private ensureCurrentMonth(now = new Date()): void {
    const mk = monthUtcKey(now);
    if (this.monthlyPurchaseMonthKey !== mk) {
      this.monthlyPurchaseMonthKey = mk;
      this.monthlyPurchaseCounts = {};
    }
  }

  public getExchangeOffers(now = new Date()): Array<
    MonthlyExchangeOffer & { purchasedThisMonth: number; remaining: number | null }
  > {
    this.ensureCurrentMonth(now);
    return MONTHLY_EXCHANGE_OFFERS.map((offer) => {
      const bought = this.monthlyPurchaseCounts[offer.id] ?? 0;
      return {
        ...offer,
        purchasedThisMonth: bought,
        remaining: offer.monthlyLimit > 0 ? Math.max(0, offer.monthlyLimit - bought) : null,
      };
    });
  }

  public redeemExchangeOffer(
    offerId: string,
    qty = 1,
    now = new Date()
  ): { ok: boolean; error?: string; granted?: number } {
    this.ensureCurrentMonth(now);
    const offer = MONTHLY_EXCHANGE_OFFERS.find((o) => o.id === offerId);
    if (!offer) return { ok: false, error: "Unknown exchange offer." };
    const cleanQty = Math.max(1, Math.floor(qty));
    const bought = this.monthlyPurchaseCounts[offer.id] ?? 0;
    if (offer.monthlyLimit > 0 && bought + cleanQty > offer.monthlyLimit) {
      return { ok: false, error: "Monthly exchange limit reached." };
    }
    const totalCost = offer.costAmount * cleanQty;
    if (this.wallet[offer.costCurrency] < totalCost) {
      return { ok: false, error: "Insufficient balance for exchange." };
    }
    this.wallet[offer.costCurrency] -= totalCost;
    this.wallet[offer.grantCurrency] += offer.grantAmount * cleanQty;
    if (offer.monthlyLimit > 0) {
      this.monthlyPurchaseCounts[offer.id] = bought + cleanQty;
    }
    this.emit();
    return { ok: true, granted: offer.grantAmount * cleanQty };
  }

  // ── Blessing of the Astral Sky (30-Day Monthly Pass) ─────────────────────

  public activateBlessingPass(days = 30, now = new Date()): { instantAstrals: number; dailyAstrals: number } {
    this.wallet.blessingDaysRemaining = Math.min(180, this.wallet.blessingDaysRemaining + days);
    this.wallet.astrals += 300;
    let dailyAstrals = 0;
    const key = todayUtcKey(now);
    if (this.wallet.blessingClaimedTodayKey !== key) {
      this.wallet.blessingClaimedTodayKey = key;
      this.wallet.blessingDaysRemaining = Math.max(0, this.wallet.blessingDaysRemaining - 1);
      this.wallet.astrals += 90;
      dailyAstrals = 90;
    }
    this.emit();
    return { instantAstrals: 300, dailyAstrals };
  }

  public claimDailyBlessing(now = new Date()): { ok: boolean; astrals: number } {
    const key = todayUtcKey(now);
    if (this.wallet.blessingDaysRemaining <= 0 || this.wallet.blessingClaimedTodayKey === key) {
      return { ok: false, astrals: 0 };
    }
    this.wallet.blessingClaimedTodayKey = key;
    this.wallet.blessingDaysRemaining -= 1;
    this.wallet.astrals += 90;
    this.emit();
    return { ok: true, astrals: 90 };
  }

  public getUnclaimedRewardBadgeCount(now = new Date()): number {
    let count = 0;
    if (this.canClaimDailyFreeVoucher(now)) count += 1;
    if (!this.getDiaryStatus(now).claimedToday) count += 1;
    const comms = this.getDailyCommissions(now);
    for (const item of comms.items) {
      if (item.completed && !item.claimed) count += 1;
    }
    if (comms.allCleared && !comms.bonusClaimed) count += 1;
    if (this.wallet.blessingDaysRemaining > 0 && this.wallet.blessingClaimedTodayKey !== todayUtcKey(now)) {
      count += 1;
    }
    return count;
  }

  // ── Persistence ──────────────────────────────────────────────────────────

  private save(): void {
    if (!this.persistEnabled || typeof localStorage === "undefined") return;
    try {
      const payload: PersistedEconomy = {
        wallet: this.wallet,
        diaryDayIndex: this.diaryDayIndex,
        diaryLastClaimKey: this.diaryLastClaimKey,
        dailyFreeVoucherClaimKey: this.dailyFreeVoucherClaimKey,
        commissionsDateKey: this.commissionsDateKey,
        completedCommissions: Array.from(this.completedCommissions),
        claimedCommissions: Array.from(this.claimedCommissions),
        dailyBonusClaimed: this.dailyBonusClaimed,
        discoveredRealms: Array.from(this.discoveredRealms),
        completedStoryTemplates: Array.from(this.completedStoryTemplates),
        monthlyPurchaseMonthKey: this.monthlyPurchaseMonthKey,
        monthlyPurchaseCounts: this.monthlyPurchaseCounts,
      };
      localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
    } catch {
      /* ignore quota errors */
    }
  }

  private restore(): void {
    if (!this.persistEnabled || typeof localStorage === "undefined") return;
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return;
      const parsed = JSON.parse(raw) as Partial<PersistedEconomy>;
      if (parsed.wallet) {
        this.wallet = {
          astrals: Math.max(0, Math.floor(Number(parsed.wallet.astrals ?? this.wallet.astrals))),
          limitedVouchers: Math.max(0, Math.floor(Number(parsed.wallet.limitedVouchers ?? 0))),
          standardTickets: Math.max(0, Math.floor(Number(parsed.wallet.standardTickets ?? 0))),
          radiantStardust: Math.max(0, Math.floor(Number(parsed.wallet.radiantStardust ?? 0))),
          lumenShards: Math.max(0, Math.floor(Number(parsed.wallet.lumenShards ?? 0))),
          blessingDaysRemaining: Math.max(0, Math.floor(Number(parsed.wallet.blessingDaysRemaining ?? 0))),
          blessingClaimedTodayKey: parsed.wallet.blessingClaimedTodayKey ?? null,
        };
      }
      if (typeof parsed.diaryDayIndex === "number") this.diaryDayIndex = parsed.diaryDayIndex;
      if (typeof parsed.diaryLastClaimKey === "string") this.diaryLastClaimKey = parsed.diaryLastClaimKey;
      if (typeof parsed.dailyFreeVoucherClaimKey === "string") {
        this.dailyFreeVoucherClaimKey = parsed.dailyFreeVoucherClaimKey;
      }
      if (typeof parsed.commissionsDateKey === "string") this.commissionsDateKey = parsed.commissionsDateKey;
      for (const id of parsed.completedCommissions ?? []) this.completedCommissions.add(id);
      for (const id of parsed.claimedCommissions ?? []) this.claimedCommissions.add(id);
      this.dailyBonusClaimed = Boolean(parsed.dailyBonusClaimed);
      for (const r of parsed.discoveredRealms ?? []) this.discoveredRealms.add(r);
      for (const s of parsed.completedStoryTemplates ?? []) this.completedStoryTemplates.add(s);
      if (typeof parsed.monthlyPurchaseMonthKey === "string") {
        this.monthlyPurchaseMonthKey = parsed.monthlyPurchaseMonthKey;
      }
      if (parsed.monthlyPurchaseCounts && typeof parsed.monthlyPurchaseCounts === "object") {
        this.monthlyPurchaseCounts = { ...parsed.monthlyPurchaseCounts };
      }
    } catch {
      /* ignore corrupt storage */
    }
  }
}
