/**
 * Mobile-First Open-Cosmos Four-Act Triple-AAA Celestial Summon Ritual Stage (`gacha/wishRitualCanvas.ts`).
 *
 * ZERO-SPOILER SEALED MYSTERY PSYCHOLOGY + RULE OF ABUNDANCE + GRAVITY DOCK:
 *   - Act I (Neutral Starfall): Identical mystical pearl-silver comet & astrolabe descent for EVERY pull
 *     (ZERO early rarity color or audio spoiler!).
 *   - Act II (100% Neutral 3D Painted Ceremonial Envelope):
 *       * All 5 alpha-extracted painted layers (`env_body`, `env_flap`, `env_wax_seal`, `env_ornament_ring`,
 *         `env_letter_card`) unseal in strict neutral pearl-gold ceremony (`z-index: 2` flap strictly behind
 *         the rising `? ? ?` invitation card!).
 *       * THE ENVELOPE NEVER REVEALS THE RARITY! Unsealing it deals 10 (or 1) IDENTICAL FACE-DOWN
 *         SEALED CELESTIAL CARDS onto the open-cosmos stage!
 *   - Act III (Interactive Open-Cosmos Sealed Card Table + On-Flip Surprise Debuts + Gravity Dock):
 *       * Every pulled item begins FACE-DOWN as an identical ornate Sealed Celestial Card (`✦ ? ✦`).
 *       * Players tap cards one-by-one, swipe across a row to peel them in a tactile wave, or
 *         press **`✦ Reveal All`** for an escalating cascade!
 *       * Flipping a `4★ IB Rare` ignites Royal Amethyst; flipping a **`5★ Super Rare`** freezes the
 *         stage in a heart-stopping Amethyst-to-Solar-Gold Lightning Miracle / Supernova and launches
 *         the Giant `218px` Full-Screen Spotlight Debut — then returns seamlessly to reveal
 *         any remaining face-down cards!
 *       * Live **Rule of Abundance Treasure Tally** + mobile-first **Gravity Dock** (Featured `5★` Teaser,
 *         Soft Pity & Spark proximity, 1-tap Abundance Chest, and dominant golden **`🌠 WISH ×10`** CTA!).
 */
import { resolveCdnAssetUrl } from "../net/cdnAssetUrl.ts";
import type { WishAudioSynth } from "../audio/wishAudioSynth.ts";
import { getHeroDisplayName } from "../branding/brandIdentity.ts";
import { getBannerSpec } from "./bannerCatalog.ts";
import type {
  AbundanceMilestoneStatus,
  GachaPullItemResult,
  GachaRarity,
  GachaRollOutcome,
} from "./types.ts";
import { attachHoloTilt } from "./wishRenderer.ts";

export interface WishRevealGravityContext {
  readonly pityCurrent: number;
  readonly softPityStart: number;
  readonly hardPity: number;
  readonly guaranteedFeatured: boolean;
  readonly crestsCurrent: number;
  readonly sparkThreshold: number;
  readonly claimableMilestone: AbundanceMilestoneStatus | null;
  readonly nextMilestone: AbundanceMilestoneStatus | null;
  readonly totalWishes: number;
  readonly featuredTeaser: GachaPullItemResult["prize"] | null;
  readonly cost1Label: string;
  readonly cost10Label: string;
  readonly canWish1: boolean;
  readonly canWish10: boolean;
  readonly isDepartureDone: boolean;
  readonly crystalCount: number;
  readonly crystalAstrals: number;
  readonly crystalShards: number;
  readonly crystalProjectedVouchers?: number;
  readonly shatterPityProgress?: number;
  readonly shatterPityThreshold?: number;
}

export interface WishRitualCallbacks {
  onEquipPrize: (prize: GachaPullItemResult["prize"]) => void;
  onOpenPhotoMode: () => void;
  onWishAgain: (count: 1 | 10) => void;
  onOpenExchange?: () => void;
  onShatterAllCrystals?: () => string | null;
  onClaimAbundanceMilestone?: (threshold: number) => boolean;
  getRevealContext?: () => WishRevealGravityContext | null;
  onCompleteReveal?: (outcome: GachaRollOutcome) => void;
  onClose: () => void;
}

type RitualPhase = "idle" | "starfall" | "seal" | "unsealing" | "blindbox" | "miracle" | "debut";

interface SparkParticle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  maxLife: number;
  size: number;
  color: string;
  shard?: boolean;
  star?: boolean;
  rot?: number;
  vrot?: number;
}

interface ShockRing {
  x: number;
  y: number;
  r: number;
  maxR: number;
  life: number;
  maxLife: number;
  color: string;
}

interface LightningBolt {
  points: Array<{ x: number; y: number }>;
  life: number;
  maxLife: number;
  color: string;
}

interface ImplosionStreak {
  ang: number;
  dist: number;
  maxDist: number;
  speed: number;
  color: string;
}

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

const MYSTERY_THEME = {
  primary: "#f1f5f9",
  glow: "#93c5fd",
  label: "DESTINY SEALED",
  stars: "✦ ? ✦",
} as const;

function rarityTheme(rarity: GachaRarity): {
  code: "SSR" | "SR" | "R" | "U" | "C";
  shortLabel: string;
  primary: string;
  glow: string;
  label: string;
  stars: string;
} {
  if (rarity === 5) {
    return {
      code: "SSR",
      shortLabel: "SUPER RARE",
      primary: "#fbbf24",
      glow: "#f472b6",
      label: "SSR · SUPER RARE 5★",
      stars: "★★★★★",
    };
  }
  if (rarity === 4) {
    return {
      code: "SR",
      shortLabel: "IB RARE",
      primary: "#c084fc",
      glow: "#818cf8",
      label: "SR · IB RARE 4★",
      stars: "★★★★",
    };
  }
  if (rarity === 3) {
    return {
      code: "R",
      shortLabel: "RARE",
      primary: "#38bdf8",
      glow: "#7dd3fc",
      label: "R · RARE 3★",
      stars: "★★★",
    };
  }
  if (rarity === 2) {
    return {
      code: "U",
      shortLabel: "EQUIP",
      primary: "#34d399",
      glow: "#6ee7b7",
      label: "U · EQUIP 2★",
      stars: "★★",
    };
  }
  return {
    code: "C",
    shortLabel: "RELIC",
    primary: "#94a3b8",
    glow: "#cbd5e1",
    label: "C · RELIC ★",
    stars: "★",
  };
}

function spreadKindLabel(prize: GachaPullItemResult["prize"]): string {
  if (prize.kind === "crystal_filler") return prize.slotTag ?? "Astral Relic";
  if (prize.slotTag) return prize.slotTag;
  if (prize.companionKind === "mount") return "3D Mount";
  if (prize.companionKind === "pet") return "3D Pet";
  if (prize.kind === "ib_weapon") return "IB Weapon";
  if (prize.kind === "ib_accessory_hair") return "IB Relic";
  if (prize.kind === "ib_body_piece") return "IB Piece";
  if (prize.kind === "regular_costume") return "Costume";
  return "Equipment";
}

export class WishRitualStage {
  private readonly hostEl: HTMLElement;
  private readonly audio: WishAudioSynth;
  private readonly cb: WishRitualCallbacks;

  private phase: RitualPhase = "idle";
  private outcome: GachaRollOutcome | null = null;
  private revealNotified = false;

  // Interactive Sealed Reveal Table State (Persistent DOM — ZERO Flicker on Flip!)
  private revealedIndices = new Set<number>();
  private flippingIndices = new Set<number>();
  private stageMounted = false;
  private dockCompleteRendered = false;
  private dockShatterFeedback = "";
  private autoRevealing = false;
  private swipePeeling = false;
  private activeDebutItem: GachaPullItemResult | null = null;
  private spotlightOverlayEl: HTMLElement | null = null;
  private readonly prewarmImages: HTMLImageElement[] = [];
  private readonly onGlobalPointerUp = (): void => {
    this.swipePeeling = false;
  };

  private canvas: HTMLCanvasElement | null = null;
  private ctx: CanvasRenderingContext2D | null = null;
  private starfallVideo: HTMLVideoElement | null = null;
  private overlayEl: HTMLElement | null = null;

  private rafId = 0;
  private phaseStartMs = 0;
  private particles: SparkParticle[] = [];
  private rings: ShockRing[] = [];
  private bolts: LightningBolt[] = [];
  private implosions: ImplosionStreak[] = [];
  private unsealStage: "none" | "charging" | "shattered" | "opening" | "rising" | "presented" = "none";
  private canvasRarityColor: GachaRarity | null = null;
  private flashAlpha = 0;
  private shakeAmp = 0;
  private phaseTimers: Array<ReturnType<typeof setTimeout>> = [];

  // Act II interactive signature stroke
  private signing = false;
  private signPoints: Array<{ x: number; y: number; w: number }> = [];
  private signDistance = 0;
  private signCompleted = false;

  constructor(hostEl: HTMLElement, audio: WishAudioSynth, cb: WishRitualCallbacks) {
    this.hostEl = hostEl;
    this.audio = audio;
    this.cb = cb;
  }

  public isActive(): boolean {
    return this.phase !== "idle";
  }

  public handleKeyDown(e: KeyboardEvent): boolean {
    if (!this.isActive()) return false;
    if (e.key === "Escape") {
      if (this.phase === "blindbox" && this.isAllRevealed()) this.close();
      else this.skipToAllRevealed();
      return true;
    }
    if (e.key === " " || e.key === "Enter") {
      if (this.phase === "debut") {
        e.preventDefault();
        this.dismissDebutAndReturnToTable();
        return true;
      }
      if (this.phase === "seal" && !this.signCompleted) {
        e.preventDefault();
        this.completeSealInteraction();
        return true;
      }
      if (this.phase === "blindbox" && !this.isAllRevealed()) {
        e.preventDefault();
        this.startAutoRevealCascade();
        return true;
      }
    }
    return false;
  }

  public start(outcome: GachaRollOutcome): void {
    this.stopLoop();
    this.clearPhaseTimers();
    this.outcome = outcome;
    this.revealNotified = false;
    this.revealedIndices.clear();
    this.flippingIndices.clear();
    this.stageMounted = false;
    this.dockCompleteRendered = false;
    this.dockShatterFeedback = "";
    this.autoRevealing = false;
    this.swipePeeling = false;
    this.activeDebutItem = null;
    this.spotlightOverlayEl = null;
    this.prewarmOutcomeIcons(outcome);
    this.particles = [];
    this.rings = [];
    this.bolts = [];
    this.implosions = [];
    this.unsealStage = "none";
    this.canvasRarityColor = null;
    this.flashAlpha = 0;
    this.shakeAmp = 0;
    this.signPoints = [];
    this.signDistance = 0;
    this.signCompleted = false;
    this.signing = false;

    this.hostEl.hidden = false;
    this.hostEl.classList.add("is-active");
    // Always begins in strict neutral tier-mystery — ZERO early rarity spoiler & ZERO green hue-shift!
    this.hostEl.innerHTML = `
      <div class="h3-ritual-sky" style="background-image:url('/gacha/wish_starfall_ritual.webp');"></div>
      <video class="h3-ritual-video tier-mystery" src="${resolveCdnAssetUrl("/gacha/wish_starfall_ritual.mp4")}" poster="${resolveCdnAssetUrl("/gacha/wish_starfall_ritual.webp")}" autoplay muted playsinline crossorigin="anonymous" preload="auto"></video>
      <div class="h3-ritual-grade tier-mystery" aria-hidden="true"></div>
      <canvas class="h3-ritual-canvas"></canvas>
      <div class="h3-ritual-layer"></div>
      <div class="h3-spotlight-overlay" data-spotlight-overlay="1" hidden></div>
      <button type="button" class="h3-ritual-skip" data-ritual-skip="1">Skip &raquo;</button>
    `;

    this.canvas = this.hostEl.querySelector<HTMLCanvasElement>(".h3-ritual-canvas");
    this.ctx = this.canvas?.getContext("2d") ?? null;
    this.starfallVideo = this.hostEl.querySelector<HTMLVideoElement>(".h3-ritual-video");
    void this.starfallVideo?.play().catch(() => undefined);
    this.overlayEl = this.hostEl.querySelector<HTMLElement>(".h3-ritual-layer");
    this.spotlightOverlayEl = this.hostEl.querySelector<HTMLElement>("[data-spotlight-overlay]");
    this.hostEl.querySelector<HTMLButtonElement>("[data-ritual-skip]")?.addEventListener("click", () => {
      this.skipToAllRevealed();
    });

    this.resizeCanvas();
    this.enterStarfall();
  }

  public close(): void {
    this.notifyRevealCompletedOnce();
    this.stopLoop();
    this.clearPhaseTimers();
    if (typeof window !== "undefined") {
      window.removeEventListener("pointerup", this.onGlobalPointerUp);
      window.removeEventListener("pointercancel", this.onGlobalPointerUp);
    }
    this.starfallVideo?.pause();
    this.starfallVideo = null;
    this.spotlightOverlayEl = null;
    this.stageMounted = false;
    this.dockCompleteRendered = false;
    this.dockShatterFeedback = "";
    this.prewarmImages.length = 0;
    this.phase = "idle";
    this.outcome = null;
    this.hostEl.classList.remove("is-active");
    this.hostEl.hidden = true;
    this.hostEl.innerHTML = "";
    this.cb.onClose();
  }

  /** Pre-decodes every prize icon in GPU texture memory during Act I/II so 3D card flips paint at 60 FPS with 0ms pop-in. */
  private prewarmOutcomeIcons(outcome: GachaRollOutcome): void {
    this.prewarmImages.length = 0;
    if (typeof Image === "undefined") return;
    const seen = new Set<string>();
    for (const r of outcome.results) {
      if (!r.prize.icon || seen.has(r.prize.icon)) continue;
      seen.add(r.prize.icon);
      const img = new Image();
      img.decoding = "async";
      img.src = r.prize.icon;
      void img.decode?.().catch(() => undefined);
      this.prewarmImages.push(img);
    }
  }

  private notifyRevealCompletedOnce(): void {
    if (this.revealNotified || !this.outcome) return;
    this.revealNotified = true;
    this.cb.onCompleteReveal?.(this.outcome);
  }

  private isAllRevealed(): boolean {
    return Boolean(this.outcome && this.revealedIndices.size >= this.outcome.results.length);
  }

  private clearPhaseTimers(): void {
    for (const t of this.phaseTimers) clearTimeout(t);
    this.phaseTimers = [];
  }

  private schedulePhaseTimer(fn: () => void, ms: number): void {
    const t = setTimeout(fn, ms);
    this.phaseTimers.push(t);
  }

  private stopLoop(): void {
    if (this.rafId) {
      cancelAnimationFrame(this.rafId);
      this.rafId = 0;
    }
  }

  private resizeCanvas(): void {
    if (!this.canvas) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = Math.max(320, this.hostEl.clientWidth || window.innerWidth);
    const h = Math.max(240, this.hostEl.clientHeight || window.innerHeight);
    this.canvas.width = Math.floor(w * dpr);
    this.canvas.height = Math.floor(h * dpr);
    this.ctx?.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  // ── Act I: Universal Mystery Starfall (ZERO Early Rarity Spoiler!) ────────

  private enterStarfall(): void {
    this.phase = "starfall";
    this.phaseStartMs = performance.now();
    this.canvasRarityColor = null;
    this.audio.playStarfallMystery();
    if (this.overlayEl) {
      this.overlayEl.innerHTML = `
        <div class="h3-ritual-banner-hint" style="--r-col:${MYSTERY_THEME.primary};">
          <span>✦ CELESTIAL INVITATION DESCENDING ✦</span>
        </div>
      `;
    }
    this.startLoop();
  }

  // ── Act II: 100% Blind 3D Painted Ceremonial Envelope (ZERO Rarity Spoiler!) ─

  private spawnImplosionStreaks(color: string, count: number): void {
    const w = this.hostEl.clientWidth || window.innerWidth;
    const h = this.hostEl.clientHeight || window.innerHeight;
    const maxR = Math.min(w, h) * 0.42;
    for (let i = 0; i < count; i++) {
      const dist = maxR * (0.55 + Math.random() * 0.55);
      this.implosions.push({
        ang: (i / count) * Math.PI * 2 + (Math.random() - 0.5) * 0.2,
        dist,
        maxDist: dist,
        speed: dist / 0.34,
        color: i % 3 === 0 ? "#ffffff" : color,
      });
    }
  }

  private completeSealInteraction(): void {
    if (this.signCompleted || this.phase !== "seal") return;
    this.signCompleted = true;
    this.signing = false;
    this.phase = "unsealing";
    this.unsealStage = "charging";
    this.phaseStartMs = performance.now();

    const envEl = this.overlayEl?.querySelector<HTMLElement>(".h3-seal-envelope");
    const waxEl = this.overlayEl?.querySelector<HTMLElement>(".h3-env-wax");
    const meterFill = this.overlayEl?.querySelector<HTMLElement>(".h3-seal-meter-fill");
    if (meterFill) meterFill.style.width = "100%";
    if (envEl) envEl.style.setProperty("--seal-charge", "1");

    const w = this.hostEl.clientWidth || window.innerWidth;
    const h = this.hostEl.clientHeight || window.innerHeight;
    const cx = w * 0.5;
    const cy = h * 0.5;

    // Beat 1 (0ms — Breathless Neutral Mystery Hold & Inward Pearl-White Energy Implosion — ZERO SPOILER!):
    envEl?.classList.add("is-charging");
    this.audio.playSuspenseRiser(3);
    this.shakeAmp = 4.2;
    this.spawnImplosionStreaks(MYSTERY_THEME.primary, 28);
    this.spawnBurst(cx, cy + 20, "#ffffff", 18, false, true);

    // Beat 2 (380ms — Neutral Sculpted Wax Seal Shatters Into 2 Tumbling 3D Halves — STILL 100% BLIND!):
    this.schedulePhaseTimer(() => {
      if (this.phase !== "unsealing") return;
      this.unsealStage = "shattered";
      envEl?.classList.remove("is-charging");
      envEl?.classList.add("is-cracked");
      waxEl?.classList.add("is-broken");
      this.audio.playWaxBreak(3);
      this.flashAlpha = 0.52;
      this.shakeAmp = 7.5;
      this.spawnRing(cx, cy + 16, Math.min(w, h) * 0.6, MYSTERY_THEME.primary);
      this.spawnRing(cx, cy + 16, Math.min(w, h) * 0.38, MYSTERY_THEME.glow);
      this.spawnBurst(cx, cy + 16, "#fffbeb", 58, true);
      this.spawnBurst(cx, cy + 16, MYSTERY_THEME.glow, 32, false, true);
    }, 380);

    // Beat 3 (580ms — Majestic 3D Golden-Lace Flap Unhinges Wide Open in Pure Pearl-White Light!):
    this.schedulePhaseTimer(() => {
      if (this.phase !== "unsealing") return;
      this.unsealStage = "opening";
      envEl?.classList.add("is-unsealing");
      this.spawnRing(cx, cy - 22, Math.min(w, h) * 0.72, MYSTERY_THEME.glow);
      this.spawnBurst(cx, cy - 12, "#ffffff", 36, false, true);
    }, 580);

    // Beat 3B (820ms — Flap Crosses 90° Edge-On -> Strictly Drops Behind Envelope Body & Rising Card!):
    this.schedulePhaseTimer(() => {
      if (this.phase !== "unsealing") return;
      envEl?.classList.add("is-flap-behind");
    }, 820);

    // Beat 4 (940ms — Uncolored Blind Mystery Card Pack Rises Cleanly Out of the Pocket!):
    this.schedulePhaseTimer(() => {
      if (this.phase !== "unsealing") return;
      this.unsealStage = "rising";
      envEl?.classList.add("is-rising");
      this.spawnRing(cx, cy - 70, Math.min(w, h) * 0.52, MYSTERY_THEME.primary);
      this.spawnBurst(cx, cy - 76, "#ffffff", 34, false, true);
    }, 940);

    // Beat 4B (1260ms — Envelope Recedes, Blind Pack Levitates Center Stage — STILL ZERO RARITY SPOILER!):
    this.schedulePhaseTimer(() => {
      if (this.phase !== "unsealing") return;
      this.unsealStage = "presented";
      envEl?.classList.add("is-presented");
    }, 1260);

    // Beat 5 (1620ms — Pure Pearl-Gold Bloom Deals ALL Face-Down Sealed Blind Cards Onto the Table!):
    this.schedulePhaseTimer(() => {
      if (this.phase !== "unsealing") return;
      this.flashAlpha = 0.86;
      this.spawnRing(cx, cy, Math.max(w, h) * 0.7, MYSTERY_THEME.primary);
      this.enterBlindBoxTable();
    }, 1620);
  }

  private setBackdropTier(tier: "mystery" | GachaRarity, miracle = false): void {
    const cls = tier === "mystery" ? "tier-mystery" : `tier-${tier}`;
    for (const el of [
      this.starfallVideo,
      this.hostEl.querySelector<HTMLElement>(".h3-ritual-grade"),
    ]) {
      if (!el) continue;
      el.classList.remove("tier-mystery", "tier-1", "tier-2", "tier-3", "tier-4", "tier-5", "is-miracle");
      el.classList.add(cls);
      if (miracle) el.classList.add("is-miracle");
    }
  }

  private enterSeal(): void {
    this.phase = "seal";
    this.phaseStartMs = performance.now();
    this.signPoints = [];
    this.signDistance = 0;
    this.signCompleted = false;
    this.canvasRarityColor = null;
    if (!this.overlayEl) return;

    const bannerTitle = this.outcome ? getBannerSpec(this.outcome.bannerId).title : "Astral Resonance";
    const cardLabel = this.outcome?.count === 10 ? "10 SEALED CELESTIAL CARDS" : "CELESTIAL INVITATION";
    this.overlayEl.innerHTML = `
      <div class="h3-seal-stage tier-mystery" style="--r-col:${MYSTERY_THEME.primary};--r-glow:${MYSTERY_THEME.glow};">
        <div class="h3-seal-envelope h3-holo-card" data-seal-pad="1" style="--seal-charge:0;">
          <div class="h3-env-aura" aria-hidden="true"></div>
          <div class="h3-env-godrays" aria-hidden="true"></div>
          <div class="h3-env-beam" aria-hidden="true"></div>

          <div class="h3-env-body-plane" aria-hidden="true">
            <img class="h3-env-body-img" src="${resolveCdnAssetUrl("/gacha/envelope/env_body.webp")}" alt="" draggable="false" />
            <span class="h3-holo-glare"></span>
          </div>

          <div class="h3-env-letter" aria-hidden="true">
            <img class="h3-env-letter-img" src="${resolveCdnAssetUrl("/gacha/envelope/env_letter_card.webp")}" alt="" draggable="false" />
            <div class="h3-env-letter-copy">
              <span class="h3-env-letter-kicker">✦ ${cardLabel} ✦</span>
              <strong class="h3-env-letter-title">${escapeHtml(bannerTitle)}</strong>
              <span class="h3-env-letter-stars">? &nbsp; ? &nbsp; ?</span>
            </div>
          </div>

          <div class="h3-env-pocket" aria-hidden="true">
            <img class="h3-env-pocket-img" src="${resolveCdnAssetUrl("/gacha/envelope/env_body.webp")}" alt="" draggable="false" />
          </div>

          <div class="h3-env-flap" aria-hidden="true">
            <img class="h3-env-flap-img" src="${resolveCdnAssetUrl("/gacha/envelope/env_flap.webp")}" alt="" draggable="false" />
          </div>

          <div class="h3-env-wreath-plane" aria-hidden="true">
            <img class="h3-env-wreath-img outer" src="${resolveCdnAssetUrl("/gacha/envelope/env_ornament_ring.webp")}" alt="" draggable="false" />
            <img class="h3-env-wreath-img inner" src="${resolveCdnAssetUrl("/gacha/envelope/env_ornament_ring.webp")}" alt="" draggable="false" />
          </div>

          <div class="h3-env-wax-plane" aria-hidden="true">
            <div class="h3-env-wax">
              <div class="h3-wax-half left">
                <img src="${resolveCdnAssetUrl("/gacha/envelope/env_wax_seal.webp")}" alt="" draggable="false" />
              </div>
              <div class="h3-wax-half right">
                <img src="${resolveCdnAssetUrl("/gacha/envelope/env_wax_seal.webp")}" alt="" draggable="false" />
              </div>
              <div class="h3-wax-crack"></div>
            </div>
          </div>

          <div class="h3-env-hud">
            <div class="h3-seal-crest">✦ HEAV3NS ASTRAL INVITATION ✦</div>
            <div class="h3-seal-prompt">⟶ Swipe across the wax seal to unseal — or tap ⟶</div>
            <div class="h3-seal-meter"><i class="h3-seal-meter-fill" style="width:0%"></i></div>
          </div>
        </div>
      </div>
    `;

    const pad = this.overlayEl.querySelector<HTMLElement>("[data-seal-pad]");
    const meterFill = this.overlayEl.querySelector<HTMLElement>(".h3-seal-meter-fill");
    if (!pad) return;
    attachHoloTilt(pad, 9);

    const recordPt = (clientX: number, clientY: number) => {
      const rect = this.hostEl.getBoundingClientRect();
      const x = clientX - rect.left;
      const y = clientY - rect.top;
      const prev = this.signPoints[this.signPoints.length - 1];
      let stepDist = 0;
      if (prev) {
        stepDist = Math.hypot(x - prev.x, y - prev.y);
        this.signDistance += stepDist;
      }
      const strokeWidth = Math.max(3, Math.min(8.5, 7.6 - stepDist * 0.08));
      this.signPoints.push({ x, y, w: strokeWidth });
      const pct = Math.min(1, this.signDistance / 145);
      if (meterFill) meterFill.style.width = `${Math.round(pct * 100)}%`;
      pad.style.setProperty("--seal-charge", pct.toFixed(2));
      this.audio.playSignStroke(pct);
      this.spawnBurst(x, y, MYSTERY_THEME.primary, 3);
      if (pct >= 1) this.completeSealInteraction();
    };

    pad.addEventListener("pointerdown", (e) => {
      if (this.signCompleted) return;
      this.signing = true;
      this.signPoints = [];
      recordPt(e.clientX, e.clientY);
      pad.setPointerCapture?.(e.pointerId);
    });
    pad.addEventListener("pointermove", (e) => {
      if (!this.signing || this.signCompleted) return;
      recordPt(e.clientX, e.clientY);
    });
    pad.addEventListener("pointerup", () => {
      if (!this.signCompleted && this.signDistance < 18) {
        this.completeSealInteraction();
      }
      this.signing = false;
    });
  }

  // ── Act III: Zero-Destroy Persistent 3D Card-Flip Stage (60 FPS, ZERO Flicker!) ──

  private enterBlindBoxTable(preserveRevealed = false): void {
    if (!this.outcome || !this.overlayEl) return;
    this.phase = "blindbox";
    this.unsealStage = "none";
    this.activeDebutItem = null;

    if (!preserveRevealed) {
      this.revealedIndices.clear();
      this.flippingIndices.clear();
    }
    if (!this.stageMounted) {
      this.mountRevealStageOnce();
    } else {
      this.hideSpotlightOverlay();
      this.patchRevealHudInPlace();
    }
  }

  /** Mounts `.h3-open-reveal` and all persistent 3D `.h3-card-slot` nodes ONCE — never nuked on flip! */
  private mountRevealStageOnce(): void {
    if (!this.outcome || !this.overlayEl) return;
    this.stageMounted = true;
    this.dockCompleteRendered = false;
    const isSingle = this.outcome.count === 1;

    const slotsHtml = this.outcome.results
      .map((_, idx) => {
        return `
          <div class="h3-card-slot${isSingle ? " is-single" : ""}" data-slot-idx="${idx}" style="--deal-delay:${idx * 34}ms;">
            <div class="h3-card-flipper">
              <div class="h3-card-face is-back">
                <button type="button" class="h3-sealed-card h3-holo-card${isSingle ? " is-single" : ""}" data-sealed-idx="${idx}" aria-label="Tap to reveal relic ${idx + 1}">
                  <span class="h3-holo-glare" aria-hidden="true"></span>
                  <img class="h3-sealed-bg" src="${resolveCdnAssetUrl("/gacha/envelope/env_letter_card.webp")}" alt="" draggable="false" />
                  <div class="h3-sealed-inner">
                    <span class="h3-sealed-num">#${idx + 1}</span>
                    <div class="h3-sealed-crest">
                      <img src="${resolveCdnAssetUrl("/gacha/envelope/env_wax_seal.webp")}" alt="" draggable="false" />
                    </div>
                    <span class="h3-sealed-q">✦ ? ✦</span>
                    <small class="h3-sealed-cta">TAP TO REVEAL</small>
                  </div>
                </button>
              </div>
              <div class="h3-card-face is-front" data-front-face="${idx}" aria-hidden="true"></div>
            </div>
          </div>
        `;
      })
      .join("");

    this.overlayEl.innerHTML = `
      <div class="h3-open-reveal" data-open-reveal="1">
        <div class="h3-single-aura" data-single-aura="1" aria-hidden="true"></div>
        <header class="h3-rev-topbar">
          <div class="h3-rev-left">
            <button type="button" class="h3-rev-back" data-spread-close="1" aria-label="Return to Banner Hall">‹</button>
            <div class="h3-rev-title-wrap">
              <span class="h3-rev-kicker" data-rev-kicker="1">0 / ${this.outcome.results.length} REVEALED</span>
              <h3 data-rev-heading="1">Tap or Swipe to Reveal</h3>
            </div>
          </div>
          <div class="h3-rev-tally" data-rev-tally="1"></div>
        </header>

        <section class="h3-rev-stage">
          <div class="h3-spread-grid count-${this.outcome.count}" data-sealed-grid="1">${slotsHtml}</div>
        </section>

        <footer class="h3-reveal-dock" data-rev-dock="1"></footer>
      </div>
    `;

    // Wire persistent back button once
    this.overlayEl.querySelector<HTMLButtonElement>("[data-spread-close]")?.addEventListener("click", () => {
      this.close();
    });

    // Wire tactile tap + touch/mouse drag swipe-peel across all persistent card slots (ZERO flicker!)
    const grid = this.overlayEl.querySelector<HTMLElement>("[data-sealed-grid]");
    if (grid) {
      grid.addEventListener("pointerdown", () => {
        if (!this.isAllRevealed()) this.swipePeeling = true;
      });
      grid.addEventListener("pointermove", (e) => {
        if (!this.swipePeeling || this.phase !== "blindbox") return;
        const hit = document.elementFromPoint(e.clientX, e.clientY)?.closest<HTMLElement>("[data-slot-idx]");
        if (!hit) return;
        const slotIdx = Number(hit.dataset.slotIdx ?? -1);
        if (slotIdx >= 0 && !this.revealedIndices.has(slotIdx) && !this.flippingIndices.has(slotIdx)) {
          this.flipBlindCard(slotIdx);
        }
      });
    }
    if (typeof window !== "undefined") {
      window.removeEventListener("pointerup", this.onGlobalPointerUp);
      window.removeEventListener("pointercancel", this.onGlobalPointerUp);
      window.addEventListener("pointerup", this.onGlobalPointerUp);
      window.addEventListener("pointercancel", this.onGlobalPointerUp);
    }

    this.overlayEl.querySelectorAll<HTMLButtonElement>("[data-sealed-idx]").forEach((btn) => {
      attachHoloTilt(btn, 10);
      const idx = Number(btn.dataset.sealedIdx ?? -1);
      btn.addEventListener("click", () => {
        this.flipBlindCard(idx);
      });
    });

    // Hydrate any cards that were already marked revealed before mount (e.g., Skip during Act I/II)
    for (const idx of this.revealedIndices) {
      const item = this.outcome.results[idx];
      if (item) this.commitCardFlipInPlace(idx, item, true);
    }

    this.renderDockContent(false);
    this.patchRevealHudInPlace();
  }

  /** Builds sculpted 4-tier Pull Center Frame markup for ONE revealed card face (zero sibling touch!). */
  private buildRevealedFrontFaceHtml(r: GachaPullItemResult, idx: number, isSingle: boolean): string {
    const th = rarityTheme(r.rarity);
    const refundTag =
      r.prize.kind === "crystal_filler"
        ? `<span class="h3-sp-refund crystal">⚒ +${r.prize.shatterAstrals ?? 4} ✦</span>`
        : r.stardustAwarded > 0
          ? `<span class="h3-sp-refund dust">+${r.stardustAwarded} ✨</span>`
          : r.lumenShardsAwarded > 0
            ? `<span class="h3-sp-refund shard">+${r.lumenShardsAwarded} ✧</span>`
            : "";
    const equipWord =
      r.prize.kind === "crystal_filler"
        ? "⚒ Break Relic for New Rolls"
        : r.prize.companionKind === "mount"
          ? "🐎 Ride Live in 3D"
          : r.prize.companionKind === "pet"
            ? "🐾 Summon Live in 3D"
            : r.prize.kind === "ib_weapon"
              ? "⚔ Wield Live in 3D"
              : "✦ Wear Live in 3D";

    return `
      <button type="button" class="h3-spread-card h3-holo-card tier-${r.rarity}${isSingle ? " is-single" : ""} is-revealed" data-spread-idx="${idx}" data-rarity="${r.rarity}" style="--r-col:${th.primary};--r-glow:${th.glow};">
        <span class="h3-holo-glare" aria-hidden="true"></span>
        ${r.rarity === 5 ? `<span class="h3-cf-prismatic-edge" aria-hidden="true"></span>` : ""}
        ${r.rarity >= 4 ? `<span class="h3-sp-beam" aria-hidden="true"></span>` : ""}
        <div class="h3-cf-banner">
          <span class="h3-cf-code">${th.code}</span>
          <span class="h3-cf-tiername">${th.shortLabel}</span>
          ${r.prize.kind === "crystal_filler" ? `<span class="h3-cf-dup-pip">SHATTER</span>` : r.isNew ? `<span class="h3-sp-new">NEW</span>` : `<span class="h3-cf-dup-pip">DUP</span>`}
        </div>
        <div class="h3-cf-stage">
          <div class="h3-sp-img-wrap">
            ${r.rarity === 5 ? `<span class="h3-cf-rays" aria-hidden="true"></span>` : ""}
            <span class="h3-cf-halo" aria-hidden="true"></span>
            <span class="h3-cf-corner tl" aria-hidden="true"></span>
            <span class="h3-cf-corner tr" aria-hidden="true"></span>
            <span class="h3-cf-corner bl" aria-hidden="true"></span>
            <span class="h3-cf-corner br" aria-hidden="true"></span>
            <img src="${escapeHtml(r.prize.icon)}" alt="${escapeHtml(r.prize.name)}" loading="eager" decoding="async" />
            ${r.rarity >= 4 ? `<span class="h3-cf-sheen" aria-hidden="true"></span>` : ""}
          </div>
          <div class="h3-cf-stars" aria-label="${r.rarity} stars">${th.stars}</div>
        </div>
        <div class="h3-cf-meta">
          <div class="h3-sp-name">${escapeHtml(r.prize.name)}</div>
          <div class="h3-sp-foot">
            <span class="h3-sp-kind">${escapeHtml(spreadKindLabel(r.prize))}</span>
            ${refundTag}
          </div>
        </div>
        ${isSingle ? `<span class="h3-sp-single-cta">${equipWord}</span>` : ""}
      </button>
    `;
  }

  /** Hydrates ONE card's front face and flips ONLY that slot via GPU rotateY(180deg) — ZERO sibling flicker! */
  private commitCardFlipInPlace(idx: number, item: GachaPullItemResult, instant = false): void {
    if (!this.outcome || !this.overlayEl) return;
    const slotEl = this.overlayEl.querySelector<HTMLElement>(`[data-slot-idx="${idx}"]`);
    if (!slotEl || slotEl.classList.contains("is-flipped")) return;

    const frontFace = slotEl.querySelector<HTMLElement>(`[data-front-face="${idx}"]`);
    const backBtn = slotEl.querySelector<HTMLButtonElement>(`[data-sealed-idx="${idx}"]`);
    const isSingle = this.outcome.count === 1;

    if (frontFace) {
      frontFace.innerHTML = this.buildRevealedFrontFaceHtml(item, idx, isSingle);
      frontFace.removeAttribute("aria-hidden");
      const frontBtn = frontFace.querySelector<HTMLButtonElement>(`[data-spread-idx="${idx}"]`);
      if (frontBtn) {
        attachHoloTilt(frontBtn, 10);
        frontBtn.addEventListener("click", () => {
          if (item.prize.kind === "crystal_filler") {
            if (this.cb.onOpenExchange) {
              this.close();
              this.cb.onOpenExchange();
            }
            return;
          }
          this.cb.onEquipPrize(item.prize);
          this.close();
        });
      }
    }
    if (backBtn) {
      backBtn.tabIndex = -1;
      backBtn.setAttribute("aria-hidden", "true");
    }

    slotEl.classList.remove("is-charging-flip");
    slotEl.classList.add(`tier-${item.rarity}`);
    if (instant) {
      slotEl.classList.add("is-flipped");
    } else {
      // Double-rAF guarantees front-face DOM paint is committed before GPU 3D flip starts (0 dropped frames!)
      requestAnimationFrame(() => {
        slotEl.classList.add("is-flipped");
      });
    }
  }

  /** Surgically patches ONLY topbar counters, x1 aura, and dock state — NEVER touches `[data-sealed-grid]`! */
  private patchRevealHudInPlace(): void {
    if (!this.outcome || !this.overlayEl) return;
    const allDone = this.isAllRevealed();
    if (allDone) this.notifyRevealCompletedOnce();

    const skipBtn = this.hostEl.querySelector<HTMLElement>("[data-ritual-skip]");
    if (skipBtn) skipBtn.hidden = allDone;

    const openRevealEl = this.overlayEl.querySelector<HTMLElement>("[data-open-reveal]");
    if (openRevealEl) openRevealEl.classList.toggle("is-complete", allDone);

    const revealedList = this.outcome.results.filter((_, idx) => this.revealedIndices.has(idx));
    const revNew = revealedList.filter((r) => r.isNew).length;
    const revDust = revealedList.reduce((acc, r) => acc + r.stardustAwarded, 0);
    const revShards =
      revealedList.reduce((acc, r) => acc + r.lumenShardsAwarded, 0) +
      (allDone && this.outcome.count === 10 ? 15 : 0);
    const rev5 = revealedList.filter((r) => r.rarity === 5).length;
    const rev4 = revealedList.filter((r) => r.rarity === 4).length;
    const rev3 = revealedList.filter((r) => r.rarity === 3).length;
    const rev2 = revealedList.filter((r) => r.rarity === 2).length;
    const rev1 = revealedList.filter((r) => r.rarity === 1).length;
    const remainingCount = this.outcome.results.length - this.revealedIndices.size;

    const banner = getBannerSpec(this.outcome.bannerId);
    const crestLabel = this.outcome.crestsEarned === 1 ? "Crest" : "Crests";

    const kickerEl = this.overlayEl.querySelector<HTMLElement>("[data-rev-kicker]");
    if (kickerEl) {
      kickerEl.textContent = allDone
        ? banner.title
        : `${this.revealedIndices.size} / ${this.outcome.results.length} REVEALED`;
    }
    const headingEl = this.overlayEl.querySelector<HTMLElement>("[data-rev-heading]");
    if (headingEl) {
      headingEl.textContent = allDone ? "Astral Resonance" : "Tap or Swipe to Reveal";
    }

    // Smooth single-pull open-cosmos tier aura fade-in
    const auraEl = this.overlayEl.querySelector<HTMLElement>("[data-single-aura]");
    if (auraEl && this.outcome.count === 1 && revealedList.length > 0) {
      const r = revealedList[0].rarity;
      auraEl.classList.remove("tier-1", "tier-2", "tier-3", "tier-4", "tier-5");
      auraEl.classList.add(`tier-${r}`, "is-lit");
    }

    const tallyEl = this.overlayEl.querySelector<HTMLElement>("[data-rev-tally]");
    if (tallyEl) {
      const pills = [
        rev5 > 0 ? `<span class="h3-pill tier-5">SSR ×${rev5}</span>` : "",
        rev4 > 0 ? `<span class="h3-pill tier-4">SR ×${rev4}</span>` : "",
        rev3 > 0 ? `<span class="h3-pill tier-3">R ×${rev3}</span>` : "",
        rev2 > 0 ? `<span class="h3-pill tier-2">U ×${rev2}</span>` : "",
        rev1 > 0 ? `<span class="h3-pill tier-1">C ×${rev1}</span>` : "",
        revNew > 0 ? `<span class="h3-pill new">✦ +${revNew} NEW</span>` : "",
        allDone && this.outcome.celebrationAstralsAwarded > 0
          ? `<span class="h3-pill celebration">🎉 +${this.outcome.celebrationAstralsAwarded} ✦ Rebate</span>`
          : "",
        this.outcome.crestsEarned > 0
          ? `<span class="h3-pill crest">+${this.outcome.crestsEarned} ${crestLabel}</span>`
          : "",
        revDust > 0 ? `<span class="h3-pill dust">+${revDust} ✨</span>` : "",
        revShards > 0 ? `<span class="h3-pill shard">+${revShards} ✧</span>` : "",
        allDone
          ? `<button type="button" class="h3-rev-ico-btn" data-spread-png="1" title="Save Pull Card PNG" aria-label="Save Pull Card PNG">📸</button>`
          : "",
      ]
        .filter(Boolean)
        .join("");
      tallyEl.innerHTML = pills;
      tallyEl.querySelector<HTMLButtonElement>("[data-spread-png]")?.addEventListener("click", (ev) => {
        void this.exportPullCardPng(ev.currentTarget as HTMLButtonElement);
      });
    }

    if (!allDone) {
      const revAllCount = this.overlayEl.querySelector<HTMLElement>("[data-reveal-all-count]");
      if (revAllCount) revAllCount.textContent = String(remainingCount);
    } else if (!this.dockCompleteRendered) {
      this.renderDockContent(true);
    }
  }

  /** Renders or smoothly upgrades ONLY the bottom Gravity Dock — cards above stay 100% untouched! */
  private renderDockContent(isComplete: boolean): void {
    if (!this.outcome || !this.overlayEl) return;
    const dockEl = this.overlayEl.querySelector<HTMLElement>("[data-rev-dock]");
    if (!dockEl) return;

    if (!isComplete) {
      const remainingCount = this.outcome.results.length - this.revealedIndices.size;
      dockEl.innerHTML = `
        <div class="h3-gravity-ctas">
          <button type="button" class="h3-grav-btn hero-gold full" data-reveal-all="1">
            <i class="h3-pull-sheen" aria-hidden="true"></i>
            <b>✦ Reveal All (<span data-reveal-all-count="1">${remainingCount}</span>)</b>
            <small>Tap or drag across any card above</small>
          </button>
        </div>
      `;
      dockEl.querySelector<HTMLButtonElement>("[data-reveal-all]")?.addEventListener("click", () => {
        this.startAutoRevealCascade();
      });
      return;
    }

    this.dockCompleteRendered = true;
    const revealedList = this.outcome.results.filter((_, idx) => this.revealedIndices.has(idx));
    const rev5 = revealedList.filter((r) => r.rarity === 5).length;
    const bestEquipable = [...revealedList]
      .filter((r) => r.prize.kind !== "crystal_filler")
      .sort((a, b) => b.rarity - a.rarity)[0];
    const gravity = this.cb.getRevealContext?.() ?? null;
    const claimableMilestone = gravity?.claimableMilestone ?? null;
    const nextMilestone = gravity?.nextMilestone ?? null;

    let proximityHtml = "";
    if (gravity) {
      const pullsToSoft = Math.max(0, gravity.softPityStart - gravity.pityCurrent);
      const inSoft = gravity.pityCurrent >= gravity.softPityStart;
      const pityPct = Math.min(100, Math.round((gravity.pityCurrent / Math.max(1, gravity.hardPity)) * 100));
      const pityText = gravity.guaranteedFeatured
        ? inSoft
          ? `👑 100% FEATURED · SOFT PITY SURGING (${gravity.pityCurrent}/${gravity.hardPity})`
          : `👑 NEXT 5★ GUARANTEED FEATURED · ${pullsToSoft} to Soft Pity`
        : inSoft
          ? `⚡ SOFT PITY ACTIVE! Rate Surging (${gravity.pityCurrent}/${gravity.hardPity})`
          : `✦ ${pullsToSoft} Pulls to Soft Pity (${gravity.pityCurrent}/${gravity.hardPity})`;

      const showTeaser = rev5 === 0 && gravity.featuredTeaser;
      const chestBlock = claimableMilestone
        ? `<button type="button" class="h3-grav-chest is-ready" data-spread-claim-ab="${claimableMilestone.threshold}">
            <span>🎁 FREE BONUS READY!</span>
            <b>Claim ${escapeHtml(claimableMilestone.label)}</b>
          </button>`
        : nextMilestone
          ? `<div class="h3-grav-chest">
              <span>🎁 ${Math.max(1, nextMilestone.threshold - gravity.totalWishes)} Wishes to FREE ${escapeHtml(nextMilestone.label)}</span>
              <div class="h3-grav-bar"><i style="width:${Math.min(100, Math.round((gravity.totalWishes / nextMilestone.threshold) * 100))}%"></i></div>
            </div>`
          : "";

      proximityHtml = `
        <div class="h3-gravity-strip">
          ${
            showTeaser && gravity.featuredTeaser
              ? `<div class="h3-grav-teaser">
                  <img src="${escapeHtml(gravity.featuredTeaser.icon)}" alt="" />
                  <div>
                    <span class="h3-gt-tag">★★★★★ AWAITING YOUR CALL</span>
                    <b>${escapeHtml(gravity.featuredTeaser.name)}</b>
                  </div>
                </div>`
              : ""
          }
          <div class="h3-grav-pity${inSoft || gravity.guaranteedFeatured ? " is-hot" : ""}">
            <div class="h3-gp-row">
              <span>${pityText}</span>
              ${gravity.sparkThreshold > 0 ? `<em>🌟 ${gravity.crestsCurrent}/${gravity.sparkThreshold}</em>` : ""}
            </div>
            <div class="h3-grav-bar"><i style="width:${pityPct}%"></i></div>
          </div>
          ${chestBlock}
        </div>
      `;
    }

    const canTen = gravity ? gravity.canWish10 && !gravity.isDepartureDone : true;
    const canOne = gravity ? gravity.canWish1 && !gravity.isDepartureDone : true;
    const tenSub = gravity ? gravity.cost10Label : "Wish ×10";
    const oneSub = gravity ? gravity.cost1Label : "Wish ×1";

    const hasCrystals = Boolean(gravity && gravity.crystalCount > 0);
    const vBonus = gravity?.crystalProjectedVouchers ? ` · +${gravity.crystalProjectedVouchers} 🎫` : "";
    const secActionHtml = bestEquipable
      ? `<button type="button" class="h3-grav-btn glass" data-spread-equip-best="1">✦ Equip ${escapeHtml(bestEquipable.prize.name.slice(0, 16))}</button>`
      : hasCrystals && gravity
        ? `<button type="button" class="h3-grav-btn glass-crystal" data-spread-shatter="1"><b>⚒ Break ${gravity.crystalCount} Relics</b><small>+${gravity.crystalAstrals} ✦ · +${gravity.crystalShards} ✧${vBonus}</small></button>`
        : "";

    dockEl.classList.add("is-dock-entering");
    dockEl.innerHTML = `
      ${this.dockShatterFeedback ? `<div class="h3-dock-shatter-toast">${escapeHtml(this.dockShatterFeedback)}</div>` : ""}
      ${proximityHtml}
      <div class="h3-gravity-ctas">
        <div class="h3-grav-sec-row">
          ${secActionHtml}
          ${bestEquipable && hasCrystals && gravity ? `<button type="button" class="h3-grav-btn glass-crystal compact" data-spread-shatter="1" title="Break all unlocked crystals apart for new rolls"><b>⚒ ${gravity.crystalCount}</b><small>+${gravity.crystalAstrals} ✦${vBonus}</small></button>` : ""}
          <button type="button" class="h3-grav-btn glass-wish" data-spread-again-1="1" ${gravity?.isDepartureDone ? "disabled" : ""}>
            <b>Wish ×1</b>
            <small>${escapeHtml(oneSub)}${!canOne ? " · Get ✦" : ""}</small>
          </button>
        </div>
        <button type="button" class="h3-grav-btn hero-gold" data-spread-again-10="1" ${gravity?.isDepartureDone ? "disabled" : ""}>
          <i class="h3-pull-sheen" aria-hidden="true"></i>
          <span class="h3-pull-badge">4★+ GUARANTEED · +15 ✧ BONUS</span>
          <b>🌠 WISH ×10</b>
          <small>${escapeHtml(tenSub)}${!canTen ? " · Tap for Bonus ✦" : ""}</small>
        </button>
      </div>
    `;

    dockEl.querySelector<HTMLButtonElement>("[data-spread-claim-ab]")?.addEventListener("click", (ev) => {
      const b = ev.currentTarget as HTMLButtonElement;
      const th = Number(b.dataset.spreadClaimAb ?? 0);
      if (th > 0 && this.cb.onClaimAbundanceMilestone?.(th)) {
        this.audio.playReveal(5);
        this.renderDockContent(true);
      }
    });
    dockEl.querySelector<HTMLButtonElement>("[data-spread-shatter]")?.addEventListener("click", () => {
      const msg = this.cb.onShatterAllCrystals?.() ?? null;
      if (msg) {
        this.dockShatterFeedback = msg;
        this.audio.playCrystalShatter();
        this.renderDockContent(true);
      }
    });
    dockEl.querySelector<HTMLButtonElement>("[data-spread-equip-best]")?.addEventListener("click", () => {
      if (bestEquipable) this.cb.onEquipPrize(bestEquipable.prize);
      this.close();
    });
    dockEl.querySelector<HTMLButtonElement>("[data-spread-again-1]")?.addEventListener("click", () => {
      if (!canOne && this.cb.onOpenExchange) {
        this.close();
        this.cb.onOpenExchange();
        return;
      }
      this.close();
      this.cb.onWishAgain(1);
    });
    dockEl.querySelector<HTMLButtonElement>("[data-spread-again-10]")?.addEventListener("click", () => {
      if (!canTen && this.cb.onOpenExchange) {
        this.close();
        this.cb.onOpenExchange();
        return;
      }
      this.close();
      this.cb.onWishAgain(10);
    });
  }

  /** Smooth in-place 3D card flip: charges neutral pearl-gold, then rotates ONLY that slot 180° on the GPU! */
  private flipBlindCard(idx: number): void {
    if (!this.outcome || this.phase !== "blindbox") return;
    if (this.revealedIndices.has(idx) || this.flippingIndices.has(idx)) return;
    const item = this.outcome.results[idx];
    if (!item) return;

    this.flippingIndices.add(idx);
    const slotEl = this.overlayEl?.querySelector<HTMLElement>(`[data-slot-idx="${idx}"]`);
    const rect = slotEl?.getBoundingClientRect();
    const hostRect = this.hostEl.getBoundingClientRect();
    const cx = rect ? rect.left - hostRect.left + rect.width * 0.5 : (this.hostEl.clientWidth || window.innerWidth) * 0.5;
    const cy = rect ? rect.top - hostRect.top + rect.height * 0.5 : (this.hostEl.clientHeight || window.innerHeight) * 0.5;

    // Smooth GPU lift + neutral pearl-gold charge ONLY on this single slot (siblings stay 100% motionless!)
    slotEl?.classList.add("is-charging-flip");
    this.audio.playCardFlip(3);
    this.spawnBurst(cx, cy, MYSTERY_THEME.primary, 12, false, true);

    const delayMs = item.rarity === 5 ? 270 : item.rarity === 4 ? 190 : 110;
    this.schedulePhaseTimer(() => {
      if (this.phase !== "blindbox" || !this.outcome) return;
      this.flippingIndices.delete(idx);
      this.revealedIndices.add(idx);

      const th = rarityTheme(item.rarity);
      // Dynamically elevate open-cosmos color grading to match highest ALREADY-REVEALED tier (ZERO future spoiler!)
      const highestRev = this.outcome.results
        .filter((_, i) => this.revealedIndices.has(i))
        .reduce<GachaRarity>((m, r) => (r.rarity > m ? r.rarity : m), 1);
      this.setBackdropTier(highestRev, Boolean(item.miracleFakeout && item.rarity === 5));

      // Commit the smooth 180° GPU 3D flip in place BEFORE any spotlight overlay so the grid stays seamlessly synced!
      this.commitCardFlipInPlace(idx, item, false);
      this.patchRevealHudInPlace();

      if (item.rarity === 5) {
        this.canvasRarityColor = 5;
        this.setBackdropTier(5, Boolean(item.miracleFakeout));
        if (item.miracleFakeout) {
          this.audio.playTierIgnition(4);
          this.spawnRing(cx, cy, 180, "#c084fc");
          this.spawnBurst(cx, cy, "#c084fc", 28, false, true);
          this.schedulePhaseTimer(() => {
            if (this.phase === "blindbox") this.enterMiracleForItem(item);
          }, 340);
        } else {
          this.audio.playTierIgnition(5);
          this.flashAlpha = 0.72;
          this.shakeAmp = 10;
          this.spawnRing(cx, cy, 260, th.primary);
          this.spawnBurst(cx, cy, th.primary, 60, true, true);
          this.enterSpotlightDebut(item);
        }
        return;
      }

      if (item.rarity === 4) {
        this.audio.playTierIgnition(4);
        this.shakeAmp = 4.5;
        this.spawnRing(cx, cy, 175, th.primary);
        this.spawnBurst(cx, cy, th.primary, 34, false, true);
      } else {
        this.audio.playCardFlip(item.rarity);
        this.spawnBurst(cx, cy, th.primary, 14, false, false);
      }

      if (this.isAllRevealed()) {
        this.autoRevealing = false;
      }
    }, delayMs);
  }

  /** Silky overlapping silk-wave auto-reveal (105ms stagger, pauses seamlessly on any 5★ SSR Debut!). */
  private startAutoRevealCascade(): void {
    if (!this.outcome || this.phase !== "blindbox" || this.isAllRevealed()) return;
    if (this.autoRevealing) return;
    this.autoRevealing = true;
    this.dispatchNextSilkWaveCard();
  }

  private dispatchNextSilkWaveCard(): void {
    if (!this.outcome || !this.autoRevealing || this.phase !== "blindbox") return;
    const nextIdx = this.outcome.results.findIndex(
      (_, i) => !this.revealedIndices.has(i) && !this.flippingIndices.has(i)
    );
    if (nextIdx === -1) {
      this.autoRevealing = false;
      return;
    }
    const nextItem = this.outcome.results[nextIdx];
    this.flipBlindCard(nextIdx);
    // Pause silk-wave dispatch on a 5★ hit so the Miracle/Spotlight Debut plays cleanly before continuing
    if (nextItem && nextItem.rarity === 5) return;
    this.schedulePhaseTimer(() => {
      if (this.autoRevealing && this.phase === "blindbox") {
        this.dispatchNextSilkWaveCard();
      }
    }, 105);
  }

  private skipToAllRevealed(): void {
    if (!this.outcome) return;
    this.clearPhaseTimers();
    this.autoRevealing = false;
    this.flippingIndices.clear();
    this.phase = "blindbox";
    if (!this.stageMounted) {
      this.mountRevealStageOnce();
    } else {
      this.hideSpotlightOverlay();
    }

    const unflipped: number[] = [];
    for (let i = 0; i < this.outcome.results.length; i++) {
      if (!this.revealedIndices.has(i)) {
        this.revealedIndices.add(i);
        unflipped.push(i);
      }
    }

    this.canvasRarityColor = this.outcome.highestRarity;
    this.setBackdropTier(this.outcome.highestRarity);
    this.audio.playCardFlip(this.outcome.highestRarity);

    // Smooth 24ms ripple flip across all remaining cards (zero jarring DOM flash!)
    unflipped.forEach((idx, order) => {
      const item = this.outcome?.results[idx];
      if (!item) return;
      this.schedulePhaseTimer(() => {
        this.commitCardFlipInPlace(idx, item, false);
      }, order * 24);
    });
    this.patchRevealHudInPlace();
  }

  // ── Act III-B & III-C: Non-Destructive Spotlight Overlay (Never Unmounts the 10-Card Grid!) ──

  private showSpotlightOverlay(html: string): void {
    if (!this.spotlightOverlayEl) return;
    this.spotlightOverlayEl.classList.remove("is-fading-out");
    this.spotlightOverlayEl.innerHTML = html;
    this.spotlightOverlayEl.hidden = false;
  }

  private hideSpotlightOverlay(): void {
    if (!this.spotlightOverlayEl) return;
    this.spotlightOverlayEl.hidden = true;
    this.spotlightOverlayEl.classList.remove("is-fading-out");
    this.spotlightOverlayEl.innerHTML = "";
  }

  private spawnLightningBolt(x1: number, y1: number, x2: number, y2: number, color: string): void {
    const pts: Array<{ x: number; y: number }> = [{ x: x1, y: y1 }];
    const segs = 7;
    for (let i = 1; i < segs; i++) {
      const t = i / segs;
      const jitter = (1 - Math.abs(t - 0.5) * 1.4) * 58;
      pts.push({
        x: x1 + (x2 - x1) * t + (Math.random() - 0.5) * jitter,
        y: y1 + (y2 - y1) * t + (Math.random() - 0.5) * jitter,
      });
    }
    pts.push({ x: x2, y: y2 });
    this.bolts.push({ points: pts, life: 0, maxLife: 0.45 + Math.random() * 0.25, color });
  }

  private enterMiracleForItem(item: GachaPullItemResult): void {
    this.phase = "miracle";
    this.phaseStartMs = performance.now();
    this.canvasRarityColor = 5;
    this.flashAlpha = 0.94;
    this.shakeAmp = 13;
    this.setBackdropTier(5, true);
    this.audio.playMiracleUpgrade();

    const w = this.hostEl.clientWidth || window.innerWidth;
    const h = this.hostEl.clientHeight || window.innerHeight;
    const cx = w * 0.5;
    const cy = h * 0.5;

    this.spawnRing(cx, cy, Math.max(w, h) * 0.68, "#fbbf24");
    this.spawnRing(cx, cy, Math.max(w, h) * 0.48, "#f472b6");
    this.spawnBurst(cx, cy, "#fbbf24", 76, true);
    this.spawnBurst(cx, cy, "#f472b6", 40, true, true);
    for (let i = 0; i < 12; i++) {
      const ang = (i / 12) * Math.PI * 2 + (Math.random() - 0.5) * 0.3;
      const len = Math.min(w, h) * (0.36 + Math.random() * 0.26);
      this.spawnLightningBolt(
        cx,
        cy,
        cx + Math.cos(ang) * len,
        cy + Math.sin(ang) * len,
        i % 2 === 0 ? "#fef08a" : "#f472b6"
      );
    }

    this.showSpotlightOverlay(`
      <div class="h3-miracle-flash">
        <div class="h3-miracle-kicker">✦ CELESTIAL RESONANCE SURGE ✦</div>
        <div class="h3-miracle-title">CELESTIAL MIRACLE!</div>
        <div class="h3-miracle-sub">Amethyst shatters into Prismatic Solar Gold!</div>
      </div>
    `);

    this.schedulePhaseTimer(() => {
      if (this.phase === "miracle") {
        this.enterSpotlightDebut(item);
      }
    }, 1020);
  }

  private enterSpotlightDebut(item: GachaPullItemResult): void {
    if (!this.outcome) return;
    this.phase = "debut";
    this.activeDebutItem = item;
    this.phaseStartMs = performance.now();
    this.canvasRarityColor = item.rarity;
    this.audio.playReveal(item.rarity);

    const th = rarityTheme(item.rarity);
    const w = this.hostEl.clientWidth || window.innerWidth;
    const h = this.hostEl.clientHeight || window.innerHeight;
    const cx = w * 0.5;
    const cy = h * 0.45;
    this.flashAlpha = 0.58;
    this.shakeAmp = 6.5;
    this.spawnRing(cx, cy, Math.min(w, h) * 0.54, th.primary);
    this.spawnBurst(cx, cy, th.primary, 72, false, true);

    const equipLabel =
      item.prize.companionKind === "mount"
        ? "🐎 Mount Now"
        : item.prize.companionKind === "pet"
          ? "🐾 Summon Pet"
          : item.prize.kind === "dungeon_equipment"
            ? "⚔ Equip Gear"
            : item.prize.kind === "ib_weapon"
              ? "⚔ Wield Now"
              : "✦ Wear Now";

    const starStampsHtml = Array.from({ length: item.rarity })
      .map((_, i) => `<i class="h3-star-stamp" style="animation-delay:${90 + i * 72}ms;">★</i>`)
      .join("");

    for (let i = 0; i < item.rarity; i++) {
      const idx = i;
      this.schedulePhaseTimer(() => {
        if (this.phase === "debut") this.audio.playStarStamp(idx, item.rarity);
      }, 95 + idx * 72);
    }

    const remaining = this.outcome.results.length - this.revealedIndices.size;
    const slotBadge = spreadKindLabel(item.prize);
    this.showSpotlightOverlay(`
      <div class="h3-debut-pillar tier-${item.rarity}" style="--r-col:${th.primary};--r-glow:${th.glow};" aria-hidden="true"></div>
      <div class="h3-debut-card h3-holo-card tier-${item.rarity}" style="--r-col:${th.primary};--r-glow:${th.glow};">
        <span class="h3-holo-glare" aria-hidden="true"></span>
        <div class="h3-debut-halo"></div>
        <div class="h3-debut-halo secondary"></div>
        <div class="h3-debut-badges">
          <span class="h3-debut-tier">${escapeHtml(th.label)} · ${escapeHtml(slotBadge)}</span>
          ${item.isNew ? `<span class="h3-debut-new">NEW</span>` : `<span class="h3-debut-dup">✦ +${item.stardustAwarded} Radiant Stardust</span>`}
          ${item.miracleFakeout ? `<span class="h3-debut-miracle">✦ MIRACLE</span>` : ""}
        </div>
        <div class="h3-debut-stars" aria-label="${item.rarity} stars">${starStampsHtml}</div>
        <div class="h3-debut-art-wrap">
          <span class="h3-cf-rays" aria-hidden="true"></span>
          <span class="h3-cf-corner tl" aria-hidden="true"></span>
          <span class="h3-cf-corner tr" aria-hidden="true"></span>
          <span class="h3-cf-corner bl" aria-hidden="true"></span>
          <span class="h3-cf-corner br" aria-hidden="true"></span>
          <img class="h3-debut-art" src="${escapeHtml(item.prize.icon)}" alt="${escapeHtml(item.prize.name)}" />
          <span class="h3-cf-sheen" aria-hidden="true"></span>
        </div>
        <h2 class="h3-debut-name">${escapeHtml(item.prize.name)}</h2>
        <div class="h3-debut-sub">${escapeHtml(item.prize.subtitle)}</div>
        ${item.prize.loreEpigraph ? `<p class="h3-debut-lore">"${escapeHtml(item.prize.loreEpigraph)}"</p>` : ""}
        ${
          item.prize.storyVignetteTitle
            ? `<div class="h3-debut-story">📖 Chronicle Unlocked: <b>${escapeHtml(item.prize.storyVignetteTitle)}</b></div>`
            : ""
        }
        <div class="h3-debut-actions">
          <button type="button" class="h3-wish-btn gold" data-debut-equip="1">${equipLabel}</button>
          <button type="button" class="h3-wish-btn ghost" data-debut-photo="1">📸 Photo Mode</button>
          <button type="button" class="h3-wish-btn primary" data-debut-next="1">
            ${remaining > 0 ? `Continue Revealing (${remaining} Left) ›` : "View Full Harvest ›"}
          </button>
        </div>
      </div>
    `);

    const host = this.spotlightOverlayEl;
    if (!host) return;
    const cardEl = host.querySelector<HTMLElement>(".h3-debut-card");
    if (cardEl) attachHoloTilt(cardEl, 8);

    host.querySelector<HTMLButtonElement>("[data-debut-equip]")?.addEventListener("click", () => {
      this.cb.onEquipPrize(item.prize);
      this.close();
    });
    host.querySelector<HTMLButtonElement>("[data-debut-photo]")?.addEventListener("click", () => {
      this.cb.onEquipPrize(item.prize);
      this.close();
      this.cb.onOpenPhotoMode();
    });
    host.querySelector<HTMLButtonElement>("[data-debut-next]")?.addEventListener("click", () => {
      this.dismissDebutAndReturnToTable();
    });
  }

  private dismissDebutAndReturnToTable(): void {
    if (this.phase !== "debut") return;
    this.clearPhaseTimers();
    this.phase = "blindbox";
    this.activeDebutItem = null;
    if (this.spotlightOverlayEl) {
      this.spotlightOverlayEl.classList.add("is-fading-out");
      this.schedulePhaseTimer(() => {
        this.hideSpotlightOverlay();
        this.patchRevealHudInPlace();
        if (this.autoRevealing && !this.isAllRevealed()) {
          this.dispatchNextSilkWaveCard();
        }
      }, 190);
    } else {
      this.patchRevealHudInPlace();
      if (this.autoRevealing && !this.isAllRevealed()) {
        this.dispatchNextSilkWaveCard();
      }
    }
  }

  /** Renders a studio-grade 1280×720 collector PNG of the current wish results and triggers download. */
  private async exportPullCardPng(btn: HTMLButtonElement): Promise<void> {
    if (!this.outcome) return;
    const prevText = btn.textContent ?? "📸 Save Pull Card PNG";
    btn.disabled = true;
    btn.textContent = "⏳ Rendering Card...";
    try {
      const W = 1280;
      const H = 720;
      const off = document.createElement("canvas");
      off.width = W;
      off.height = H;
      const ctx = off.getContext("2d");
      if (!ctx) return;

      const banner = getBannerSpec(this.outcome.bannerId);
      const bgGrad = ctx.createLinearGradient(0, 0, W, H);
      bgGrad.addColorStop(0, "#050a18");
      bgGrad.addColorStop(0.5, "#0f1734");
      bgGrad.addColorStop(1, "#070b1a");
      ctx.fillStyle = bgGrad;
      ctx.fillRect(0, 0, W, H);

      const glow = ctx.createRadialGradient(W * 0.5, H * 0.35, 20, W * 0.5, H * 0.35, 580);
      glow.addColorStop(0, `${banner.accentHex}33`);
      glow.addColorStop(1, "rgba(0,0,0,0)");
      ctx.fillStyle = glow;
      ctx.fillRect(0, 0, W, H);

      ctx.fillStyle = "#fde68a";
      ctx.font = "800 15px system-ui, sans-serif";
      ctx.fillText(`HEAV3NS · ASTRAL RESONANCE`, 44, 48);
      ctx.fillStyle = "#ffffff";
      ctx.font = "900 30px system-ui, sans-serif";
      ctx.fillText(`${banner.title} (${getHeroDisplayName(this.outcome.heroId, this.outcome.heroId)})`, 44, 86);

      const loaded = await Promise.all(
        this.outcome.results.map(
          (r) =>
            new Promise<HTMLImageElement | null>((resolve) => {
              const img = new Image();
              img.crossOrigin = "anonymous";
              img.onload = () => resolve(img);
              img.onerror = () => resolve(null);
              img.src = r.prize.icon;
            })
        )
      );

      const cols = this.outcome.results.length === 1 ? 1 : 5;
      const cardW = cols === 1 ? 340 : 220;
      const cardH = cols === 1 ? 380 : 258;
      const gap = 22;
      const totalGridW = cols * cardW + (cols - 1) * gap;
      const startX = (W - totalGridW) * 0.5;
      const startY = 122;

      this.outcome.results.forEach((r, idx) => {
        const col = idx % cols;
        const row = Math.floor(idx / cols);
        const x = startX + col * (cardW + gap);
        const y = startY + row * (cardH + gap);
        const th = rarityTheme(r.rarity);

        ctx.save();
        ctx.fillStyle =
          r.rarity === 5
            ? "rgba(69, 26, 3, 0.94)"
            : r.rarity === 4
              ? "rgba(46, 16, 101, 0.92)"
              : r.rarity === 3
                ? "rgba(12, 45, 87, 0.92)"
                : "rgba(23, 32, 51, 0.92)";
        ctx.strokeStyle = th.primary;
        ctx.lineWidth = r.rarity === 5 ? 3.5 : r.rarity === 4 ? 2.5 : 1.75;
        ctx.beginPath();
        ctx.roundRect(x, y, cardW, cardH, 16);
        ctx.fill();
        ctx.stroke();

        // Color-coded top rarity header bar (SSR / SR / R / N)
        ctx.fillStyle = `${th.primary}38`;
        ctx.beginPath();
        ctx.roundRect(x + 2, y + 2, cardW - 4, 30, [14, 14, 4, 4]);
        ctx.fill();

        ctx.fillStyle = th.primary;
        ctx.font = "900 13px system-ui, sans-serif";
        ctx.fillText(`${th.code} · ${th.shortLabel}`, x + 12, y + 22);

        if (r.isNew) {
          ctx.fillStyle = "#10b981";
          ctx.beginPath();
          ctx.roundRect(x + cardW - 50, y + 8, 40, 18, 9);
          ctx.fill();
          ctx.fillStyle = "#ffffff";
          ctx.font = "900 10px system-ui, sans-serif";
          ctx.fillText("NEW", x + cardW - 42, y + 21);
        }

        const iconSize = cols === 1 ? 176 : 114;
        const ix = x + (cardW - iconSize) * 0.5;
        const iy = y + 42;
        const frameGlow = ctx.createRadialGradient(
          ix + iconSize * 0.5,
          iy + iconSize * 0.5,
          8,
          ix + iconSize * 0.5,
          iy + iconSize * 0.5,
          iconSize * 0.62
        );
        frameGlow.addColorStop(0, `${th.primary}aa`);
        frameGlow.addColorStop(1, `${th.primary}14`);
        ctx.fillStyle = frameGlow;
        ctx.beginPath();
        ctx.roundRect(ix - 6, iy - 6, iconSize + 12, iconSize + 12, 16);
        ctx.fill();
        ctx.strokeStyle = th.primary;
        ctx.lineWidth = r.rarity >= 4 ? 2.2 : 1.4;
        ctx.stroke();

        const img = loaded[idx];
        if (img) ctx.drawImage(img, ix, iy, iconSize, iconSize);

        ctx.textAlign = "center";
        ctx.fillStyle = th.primary;
        ctx.font = "900 15px system-ui, sans-serif";
        ctx.fillText(th.stars, x + cardW * 0.5, iy + iconSize + 20);

        ctx.fillStyle = "#f8fafc";
        ctx.font = "800 13px system-ui, sans-serif";
        const label = r.prize.name.length > 24 ? `${r.prize.name.slice(0, 22)}…` : r.prize.name;
        ctx.fillText(label, x + cardW * 0.5, iy + iconSize + 40);
        ctx.fillStyle = "#cbd5e1";
        ctx.font = "700 11px system-ui, sans-serif";
        ctx.fillText(spreadKindLabel(r.prize), x + cardW * 0.5, iy + iconSize + 58);
        ctx.restore();
      });

      const url = off.toDataURL("image/png");
      const a = document.createElement("a");
      a.href = url;
      a.download = `heav3ns-wish-${this.outcome.receiptId.toLowerCase()}.png`;
      a.click();
      btn.textContent = "✓ Saved Pull Card PNG!";
      setTimeout(() => {
        btn.disabled = false;
        btn.textContent = prevText;
      }, 1800);
    } catch {
      btn.disabled = false;
      btn.textContent = prevText;
    }
  }

  // ── 60 FPS Canvas2D Astrolabe, Comet, Implosion, Fountain & Lightning VFX ──

  private spawnRing(x: number, y: number, maxR: number, color: string): void {
    this.rings.push({ x, y, r: 10, maxR, life: 0, maxLife: 0.65, color });
  }

  private spawnBurst(x: number, y: number, color: string, count: number, shard = false, star = false): void {
    for (let i = 0; i < count; i++) {
      const ang = Math.random() * Math.PI * 2;
      const spd = (shard ? 105 : 45) + Math.random() * (shard ? 340 : 250);
      this.particles.push({
        x,
        y,
        vx: Math.cos(ang) * spd,
        vy: Math.sin(ang) * spd,
        life: 0,
        maxLife: 0.52 + Math.random() * 0.72,
        size: shard ? 3.8 + Math.random() * 6 : star ? 4 + Math.random() * 4.5 : 1.6 + Math.random() * 3.5,
        color,
        shard,
        star,
        rot: Math.random() * Math.PI * 2,
        vrot: (Math.random() - 0.5) * 11,
      });
    }
  }

  private startLoop(): void {
    this.stopLoop();
    let lastMs = performance.now();
    const tick = (now: number) => {
      if (this.phase === "idle") return;
      const dt = Math.min(0.05, (now - lastMs) / 1000);
      lastMs = now;
      this.renderCanvas(now, dt);
      this.rafId = requestAnimationFrame(tick);
    };
    this.rafId = requestAnimationFrame(tick);
  }

  private renderCanvas(now: number, dt: number): void {
    const ctx = this.ctx;
    const canvas = this.canvas;
    if (!ctx || !canvas) return;
    const w = this.hostEl.clientWidth || window.innerWidth;
    const h = this.hostEl.clientHeight || window.innerHeight;
    ctx.clearRect(0, 0, w, h);

    const elapsed = (now - this.phaseStartMs) / 1000;
    // Strictly neutral MYSTERY_THEME throughout Act I & Act II — ZERO rarity spoiler in envelope!
    const th =
      this.canvasRarityColor === null ? MYSTERY_THEME : rarityTheme(this.canvasRarityColor);

    ctx.save();
    if (this.shakeAmp > 0.25) {
      ctx.translate((Math.random() - 0.5) * this.shakeAmp, (Math.random() - 0.5) * this.shakeAmp);
      this.shakeAmp *= 0.86;
    }

    // Act I: Neutral Celestial Starfall
    if (this.phase === "starfall") {
      const dur = 1.24;
      const t = Math.min(1, elapsed / dur);
      const ease = 1 - Math.pow(1 - t, 2.4);

      const cx = w * 0.5;
      const cy = h * 0.5;
      const radAstro = Math.min(w, h) * (0.42 - 0.16 * ease);
      ctx.save();
      ctx.translate(cx, cy);
      ctx.globalAlpha = 0.25 + 0.45 * Math.sin(t * Math.PI);
      ctx.strokeStyle = th.primary;
      ctx.lineWidth = 1.5;
      ctx.rotate(elapsed * 0.65);
      ctx.beginPath();
      ctx.arc(0, 0, radAstro, 0, Math.PI * 2);
      ctx.stroke();
      ctx.rotate(-elapsed * 1.45);
      ctx.setLineDash([7, 10]);
      ctx.beginPath();
      ctx.arc(0, 0, radAstro * 0.72, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();

      const drawMeteor = (ox: number, oy: number, scale: number, delay: number) => {
        const lt = Math.max(0, Math.min(1, (t - delay) / Math.max(0.2, 1 - delay)));
        if (lt <= 0) return;
        const le = 1 - Math.pow(1 - lt, 2.3);
        const mx = w * (0.08 + 0.8 * le) + ox;
        const my = h * (0.14 + 0.42 * le + Math.sin(le * Math.PI) * -0.09) + oy;
        const tailLen = 280 * scale;
        const grad = ctx.createLinearGradient(mx - tailLen, my - tailLen * 0.34, mx, my);
        grad.addColorStop(0, "rgba(255,255,255,0)");
        grad.addColorStop(0.55, `${th.glow}99`);
        grad.addColorStop(1, "#ffffff");
        ctx.save();
        ctx.strokeStyle = grad;
        ctx.lineWidth = 7.5 * scale;
        ctx.lineCap = "round";
        ctx.beginPath();
        ctx.moveTo(mx - tailLen, my - tailLen * 0.34);
        ctx.lineTo(mx, my);
        ctx.stroke();

        const flareR = 58 * scale;
        const rad = ctx.createRadialGradient(mx, my, 2, mx, my, flareR);
        rad.addColorStop(0, "#ffffff");
        rad.addColorStop(0.32, th.primary);
        rad.addColorStop(1, "rgba(255,255,255,0)");
        ctx.fillStyle = rad;
        ctx.beginPath();
        ctx.arc(mx, my, flareR, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();

        if (scale >= 0.9 && Math.random() < 0.8) {
          this.spawnBurst(mx, my, th.primary, 2);
        }
      };

      drawMeteor(-44, 34, 0.45, 0.08);
      drawMeteor(38, -28, 0.4, 0.14);
      drawMeteor(0, 0, 1.0, 0);

      if (t >= 1) {
        const ix = w * 0.88;
        const iy = h * 0.56;
        this.flashAlpha = 0.62;
        this.shakeAmp = 5;
        this.spawnRing(ix, iy, Math.min(w, h) * 0.55, th.primary);
        this.spawnBurst(ix, iy, th.primary, 42);
        this.enterSeal();
      }
    }

    // Act II: Neutral Runic Astrolabe, Inward Implosion & Upward Pearl-White Stardust Fountain
    if (this.phase === "seal" || this.phase === "unsealing") {
      const cx = w * 0.5;
      const cy = h * 0.5;
      const ringAlpha = this.phase === "seal" ? 0.22 : this.unsealStage === "charging" ? 0.58 : 0.44;
      const ringR =
        Math.min(w, h) *
        (this.unsealStage === "charging"
          ? 0.34 - Math.min(0.12, elapsed * 0.3)
          : this.unsealStage === "presented"
            ? 0.44
            : 0.39);

      ctx.save();
      ctx.translate(cx, cy);
      ctx.globalAlpha = ringAlpha;
      ctx.strokeStyle = th.primary;
      ctx.lineWidth = 1.6;
      ctx.rotate(now * 0.00035 * (this.unsealStage === "charging" ? 4.5 : 1));
      ctx.beginPath();
      ctx.arc(0, 0, ringR, 0, Math.PI * 2);
      ctx.stroke();
      for (let i = 0; i < 16; i++) {
        const a = (i / 16) * Math.PI * 2;
        const len = i % 4 === 0 ? 12 : 6;
        ctx.beginPath();
        ctx.moveTo(Math.cos(a) * (ringR - len), Math.sin(a) * (ringR - len));
        ctx.lineTo(Math.cos(a) * (ringR + len), Math.sin(a) * (ringR + len));
        ctx.stroke();
      }
      ctx.rotate(-now * 0.00072);
      ctx.setLineDash([6, 12]);
      ctx.strokeStyle = th.glow;
      ctx.beginPath();
      ctx.arc(0, 0, ringR * 0.78, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();

      if (
        this.phase === "unsealing" &&
        (this.unsealStage === "opening" || this.unsealStage === "rising" || this.unsealStage === "presented")
      ) {
        for (let k = 0; k < 2; k++) {
          this.particles.push({
            x: cx + (Math.random() - 0.5) * Math.min(w * 0.42, 340),
            y: cy + 16 + (Math.random() - 0.5) * 28,
            vx: (Math.random() - 0.5) * 48,
            vy: -(110 + Math.random() * 190),
            life: 0,
            maxLife: 0.65 + Math.random() * 0.55,
            size: 2.2 + Math.random() * 3.8,
            color: k === 0 ? MYSTERY_THEME.primary : MYSTERY_THEME.glow,
            star: Math.random() < 0.45,
          });
        }
      }

      for (let i = this.implosions.length - 1; i >= 0; i--) {
        const st = this.implosions[i];
        st.dist -= st.speed * dt;
        if (st.dist <= 6) {
          this.implosions.splice(i, 1);
          continue;
        }
        const tailDist = Math.min(st.maxDist, st.dist + 56);
        const x1 = cx + Math.cos(st.ang) * st.dist;
        const y1 = cy + 16 + Math.sin(st.ang) * st.dist;
        const x2 = cx + Math.cos(st.ang) * tailDist;
        const y2 = cy + 16 + Math.sin(st.ang) * tailDist;
        ctx.save();
        ctx.strokeStyle = st.color;
        ctx.shadowColor = st.color;
        ctx.shadowBlur = 12;
        ctx.lineWidth = 2.4;
        ctx.globalAlpha = Math.min(1, (1 - st.dist / st.maxDist) * 1.4);
        ctx.beginPath();
        ctx.moveTo(x2, y2);
        ctx.lineTo(x1, y1);
        ctx.stroke();
        ctx.restore();
      }
    }

    // Act II: Variable-Width Glowing Calligraphic Ink Ribbon
    if (this.phase === "seal" && this.signPoints.length > 1) {
      ctx.save();
      ctx.lineCap = "round";
      ctx.lineJoin = "round";
      ctx.shadowColor = MYSTERY_THEME.glow;
      ctx.shadowBlur = 22;
      for (let i = 1; i < this.signPoints.length; i++) {
        const a = this.signPoints[i - 1];
        const b = this.signPoints[i];
        ctx.strokeStyle = i % 3 === 0 ? "#fde68a" : "#ffffff";
        ctx.lineWidth = b.w;
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
        ctx.stroke();
      }
      ctx.restore();
    }

    // Shockwave Rings
    for (let i = this.rings.length - 1; i >= 0; i--) {
      const r = this.rings[i];
      r.life += dt;
      if (r.life >= r.maxLife) {
        this.rings.splice(i, 1);
        continue;
      }
      const p = r.life / r.maxLife;
      const curR = r.r + (r.maxR - r.r) * (1 - Math.pow(1 - p, 2.5));
      ctx.save();
      ctx.globalAlpha = (1 - p) * 0.85;
      ctx.strokeStyle = r.color;
      ctx.lineWidth = 4 * (1 - p) + 1;
      ctx.beginPath();
      ctx.arc(r.x, r.y, curR, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    // Jagged Celestial Lightning Bolts
    for (let i = this.bolts.length - 1; i >= 0; i--) {
      const b = this.bolts[i];
      b.life += dt;
      if (b.life >= b.maxLife) {
        this.bolts.splice(i, 1);
        continue;
      }
      const alpha = 1 - b.life / b.maxLife;
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.strokeStyle = b.color;
      ctx.shadowColor = b.color;
      ctx.shadowBlur = 18;
      ctx.lineWidth = 2.8 * alpha + 1;
      ctx.beginPath();
      ctx.moveTo(b.points[0].x, b.points[0].y);
      for (let j = 1; j < b.points.length; j++) {
        ctx.lineTo(b.points[j].x, b.points[j].y);
      }
      ctx.stroke();
      ctx.restore();
    }

    // Stardust Sparks, 4-Point Diamond Flares & Shattering Prism Shards
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.life += dt;
      if (p.life >= p.maxLife) {
        this.particles.splice(i, 1);
        continue;
      }
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.vx *= 0.96;
      p.vy *= 0.96;
      const alpha = 1 - p.life / p.maxLife;
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.fillStyle = p.color;
      if (p.shard) {
        p.rot = (p.rot ?? 0) + (p.vrot ?? 0) * dt;
        ctx.translate(p.x, p.y);
        ctx.rotate(p.rot);
        ctx.beginPath();
        ctx.moveTo(0, -p.size * 1.4);
        ctx.lineTo(p.size * 0.75, 0);
        ctx.lineTo(0, p.size * 1.4);
        ctx.lineTo(-p.size * 0.75, 0);
        ctx.closePath();
        ctx.fill();
      } else if (p.star) {
        ctx.translate(p.x, p.y);
        ctx.shadowColor = p.color;
        ctx.shadowBlur = 10;
        const s = p.size * (0.6 + 0.5 * alpha);
        ctx.beginPath();
        ctx.moveTo(0, -s * 1.6);
        ctx.lineTo(s * 0.3, -s * 0.3);
        ctx.lineTo(s * 1.6, 0);
        ctx.lineTo(s * 0.3, s * 0.3);
        ctx.lineTo(0, s * 1.6);
        ctx.lineTo(-s * 0.3, s * 0.3);
        ctx.lineTo(-s * 1.6, 0);
        ctx.lineTo(-s * 0.3, -s * 0.3);
        ctx.closePath();
        ctx.fill();
      } else {
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.size * alpha, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }

    if (this.flashAlpha > 0.01) {
      ctx.fillStyle = `rgba(255, 251, 235, ${this.flashAlpha.toFixed(3)})`;
      ctx.fillRect(0, 0, w, h);
      this.flashAlpha *= 0.86;
    }

    ctx.restore();
  }
}
