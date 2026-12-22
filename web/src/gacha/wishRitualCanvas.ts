/**
 * Four-Act Triple-AAA Celestial Summon Ritual Stage (`gacha/wishRitualCanvas.ts`).
 *
 * Delivers Genshin Impact & Honkai: Star Rail's cosmic starfall gravity fused with
 * Blue Archive's tactile interactive Arona wax-seal swipe & 12% Celestial Miracle fakeout:
 *   - Act I (0.0s–1.35s): Dual counter-rotating Celestial Astrolabe rings + primary comet &
 *     twin satellite meteors + expanding shockwave rings + impact flash over Veo 3.1 Starfall
 *   - Act II (Interactive): 3D-tilting ornate Celestial Envelope where swiping traces a
 *     velocity-sensitive golden calligraphic ribbon with pitch-tracked chimes & wax fracture lines.
 *     On 12% of 5★ rolls, jagged Canvas2D lightning bolts shatter the Amethyst seal into Solar Gold!
 *   - Act III: Full-screen 3D-tilting Spotlight Debut with dual astrolabe halos, vertical rarity
 *     light pillar, sequential star-stamp pop-ins with harmonic audio chimes, and 1-click Equip/Photo
 *   - Act IV: Staggered 3D-flip 2×5 Holographic Spread with pointer-tracked foil tilt,
 *     "✦ Equip Best", real Canvas2D "📸 Save Pull Card PNG" exporter, and "Wish Again"
 */
import type { WishAudioSynth } from "../audio/wishAudioSynth.ts";
import { getHeroDisplayName } from "../branding/brandIdentity.ts";
import { getBannerSpec } from "./bannerCatalog.ts";
import type { GachaPullItemResult, GachaRarity, GachaRollOutcome } from "./types.ts";
import { attachHoloTilt } from "./wishRenderer.ts";

export interface WishRitualCallbacks {
  onEquipPrize: (prize: GachaPullItemResult["prize"]) => void;
  onOpenPhotoMode: () => void;
  onWishAgain: (count: 1 | 10) => void;
  onClose: () => void;
}

type RitualPhase = "idle" | "starfall" | "seal" | "unsealing" | "miracle" | "debut" | "spread";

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

interface ImplosionStreak {
  ang: number;
  dist: number;
  maxDist: number;
  speed: number;
  color: string;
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

function rarityTheme(rarity: GachaRarity): { primary: string; glow: string; label: string; stars: string } {
  if (rarity === 5) {
    return { primary: "#fbbf24", glow: "#f472b6", label: "SUPER RARE 5★", stars: "★★★★★" };
  }
  if (rarity === 4) {
    return { primary: "#c084fc", glow: "#818cf8", label: "IB RARE 4★", stars: "★★★★" };
  }
  if (rarity === 3) {
    return { primary: "#38bdf8", glow: "#7dd3fc", label: "RARE COSTUME 3★", stars: "★★★" };
  }
  return { primary: "#94a3b8", glow: "#60a5fa", label: "COMMON EQUIP 2★", stars: "★★" };
}

function spreadKindLabel(prize: GachaPullItemResult["prize"]): string {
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
  private displayedRarity: GachaRarity = 3;
  private debutQueue: GachaPullItemResult[] = [];
  private debutIndex = 0;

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
  private unsealStage: "none" | "charging" | "shattered" | "opening" | "rising" | "presented" | "ignited" = "none";
  /** Current visual color theme on canvas/envelope — stays neutral MYSTERY until Beat 5 delayed ignition! */
  private revealedVisualRarity: GachaRarity | null = null;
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
      if (this.phase === "spread") this.close();
      else this.skipToSpread();
      return true;
    }
    if (e.key === " " || e.key === "Enter") {
      if (this.phase === "debut") {
        e.preventDefault();
        this.enterNextDebutOrSpread();
        return true;
      }
      if (this.phase === "seal" && !this.signCompleted) {
        e.preventDefault();
        this.completeSealInteraction();
        return true;
      }
    }
    return false;
  }

  public start(outcome: GachaRollOutcome): void {
    this.stopLoop();
    this.clearPhaseTimers();
    this.outcome = outcome;
    // On 12% Miracle Fakeout, Act I & Act II begin disguised as 4★ Amethyst before shattering to 5★ Gold!
    this.displayedRarity = outcome.hasMiracleFakeout ? 4 : outcome.highestRarity;
    this.particles = [];
    this.rings = [];
    this.bolts = [];
    this.implosions = [];
    this.unsealStage = "none";
    this.revealedVisualRarity = null;
    this.flashAlpha = 0;
    this.shakeAmp = 0;
    this.signPoints = [];
    this.signDistance = 0;
    this.signCompleted = false;
    this.signing = false;

    // Queue all 5★ drops (and first new 4★ if no 5★) for Act III spotlight debut
    const fives = outcome.results.filter((r) => r.rarity === 5);
    const fours = outcome.results.filter((r) => r.rarity === 4 && r.isNew);
    this.debutQueue = fives.length > 0 ? fives : fours.slice(0, 1);
    this.debutIndex = 0;

    this.hostEl.hidden = false;
    this.hostEl.classList.add("is-active");
    this.hostEl.innerHTML = `
      <div class="h3-ritual-sky" style="background-image:url('/gacha/wish_starfall_ritual.webp');"></div>
      <video class="h3-ritual-video tier-mystery" src="/gacha/wish_starfall_ritual.mp4" poster="/gacha/wish_starfall_ritual.webp" autoplay muted playsinline preload="auto"></video>
      <canvas class="h3-ritual-canvas"></canvas>
      <div class="h3-ritual-layer"></div>
      <button type="button" class="h3-ritual-skip" data-ritual-skip="1">Skip &raquo;</button>
    `;

    this.canvas = this.hostEl.querySelector<HTMLCanvasElement>(".h3-ritual-canvas");
    this.ctx = this.canvas?.getContext("2d") ?? null;
    this.starfallVideo = this.hostEl.querySelector<HTMLVideoElement>(".h3-ritual-video");
    void this.starfallVideo?.play().catch(() => undefined);
    this.overlayEl = this.hostEl.querySelector<HTMLElement>(".h3-ritual-layer");
    this.hostEl.querySelector<HTMLButtonElement>("[data-ritual-skip]")?.addEventListener("click", () => {
      this.skipToSpread();
    });

    this.resizeCanvas();
    this.enterStarfall();
  }

  public close(): void {
    this.stopLoop();
    this.clearPhaseTimers();
    this.starfallVideo?.pause();
    this.starfallVideo = null;
    this.phase = "idle";
    this.outcome = null;
    this.hostEl.classList.remove("is-active");
    this.hostEl.hidden = true;
    this.hostEl.innerHTML = "";
    this.cb.onClose();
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
    this.revealedVisualRarity = null;
    this.audio.playStarfallMystery();
    if (this.overlayEl) {
      this.overlayEl.innerHTML = `
        <div class="h3-ritual-banner-hint" style="--r-col:${MYSTERY_THEME.primary};">
          <span>✦ CELESTIAL RESONANCE DESCENDING ✦</span>
        </div>
      `;
    }
    this.startLoop();
  }

  // ── Act II: 5-Beat High-Suspense Ceremonial Unsealing Choreography ───────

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

  /** Visually ignites the levitating mystery invitation card to a destiny tier (Sapphire -> Amethyst -> Solar Gold!). */
  private igniteMysteryCardToTier(tier: GachaRarity): void {
    this.revealedVisualRarity = tier;
    this.unsealStage = "ignited";
    const th = rarityTheme(tier);
    const stageEl = this.overlayEl?.querySelector<HTMLElement>(".h3-seal-stage");
    const envEl = this.overlayEl?.querySelector<HTMLElement>(".h3-seal-envelope");
    const starsEl = this.overlayEl?.querySelector<HTMLElement>(".h3-env-letter-stars");
    const kickerEl = this.overlayEl?.querySelector<HTMLElement>(".h3-env-letter-kicker");

    if (stageEl) {
      stageEl.style.setProperty("--r-col", th.primary);
      stageEl.style.setProperty("--r-glow", th.glow);
    }
    if (envEl) {
      envEl.classList.remove("is-ignited");
      void envEl.offsetWidth;
      envEl.classList.add("is-ignited");
    }
    if (starsEl) starsEl.textContent = th.stars;
    if (kickerEl) kickerEl.textContent = `✦ ${th.label} ✦`;
    if (this.starfallVideo) {
      this.starfallVideo.classList.remove("tier-mystery", "tier-2", "tier-3", "tier-4", "tier-5");
      this.starfallVideo.classList.add(`tier-${tier}`);
    }

    const w = this.hostEl.clientWidth || window.innerWidth;
    const h = this.hostEl.clientHeight || window.innerHeight;
    const cx = w * 0.5;
    const cy = h * 0.48;
    this.audio.playTierIgnition(tier);
    this.flashAlpha = tier === 5 ? 0.8 : tier === 4 ? 0.52 : 0.34;
    this.shakeAmp = tier === 5 ? 11 : tier === 4 ? 6 : 3;
    this.spawnRing(cx, cy, Math.min(w, h) * (tier === 5 ? 0.72 : 0.52), th.primary);
    if (tier === 5) this.spawnRing(cx, cy, Math.min(w, h) * 0.48, th.glow);
    this.spawnBurst(cx, cy, th.primary, tier === 5 ? 72 : tier === 4 ? 44 : 26, tier >= 4, true);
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

    // Beat 2 (380ms — Neutral Wax Seal Shatters Into 2 Tumbling 3D Halves — STILL MYSTERY!):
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

    // Beat 3B (820ms — Flap Crosses 90° Edge-On -> Strictly Drops Behind Envelope Body & Rising Letter!):
    this.schedulePhaseTimer(() => {
      if (this.phase !== "unsealing") return;
      envEl?.classList.add("is-flap-behind");
    }, 820);

    // Beat 4 (940ms — Uncolored "? ? ?" Mystery Invitation Card Glides Out From Inside the Ivory Pocket!):
    this.schedulePhaseTimer(() => {
      if (this.phase !== "unsealing") return;
      this.unsealStage = "rising";
      envEl?.classList.add("is-rising");
      this.spawnRing(cx, cy - 70, Math.min(w, h) * 0.52, MYSTERY_THEME.primary);
      this.spawnBurst(cx, cy - 76, "#ffffff", 34, false, true);
    }, 940);

    // Beat 4B (1280ms — Envelope Recedes, Uncolored Mystery Card Levitates Center Stage — PEAK SUSPENSE!):
    this.schedulePhaseTimer(() => {
      if (this.phase !== "unsealing") return;
      this.unsealStage = "presented";
      envEl?.classList.add("is-presented");
    }, 1280);

    // Beat 5 (1460ms — DELAYED MULTI-TIER RARITY IGNITION! The moment the player finally discovers destiny!):
    const target = this.displayedRarity;
    const isMiracle = Boolean(this.outcome?.hasMiracleFakeout);

    // Step 5A (1460ms): Initial Sapphire Ignition (or final reveal for 2★/3★)
    this.schedulePhaseTimer(() => {
      if (this.phase !== "unsealing") return;
      this.igniteMysteryCardToTier(target <= 3 ? target : 3);
    }, 1460);

    if (target <= 3) {
      this.schedulePhaseTimer(() => {
        if (this.phase !== "unsealing") return;
        this.flashAlpha = 0.85;
        this.enterNextDebutOrSpread();
      }, 1980);
    } else if (target === 4) {
      // Step 5B (1720ms): Escalates from Sapphire -> ROYAL AMETHYST 4★!
      this.schedulePhaseTimer(() => {
        if (this.phase !== "unsealing") return;
        this.igniteMysteryCardToTier(4);
      }, 1720);

      if (isMiracle) {
        // Step 5C (2260ms): Heart-stopping 540ms pause on Amethyst -> CELESTIAL MIRACLE LIGHTNING SHATTER!
        this.schedulePhaseTimer(() => {
          if (this.phase === "unsealing") this.enterMiracleUpgrade();
        }, 2260);
      } else {
        this.schedulePhaseTimer(() => {
          if (this.phase !== "unsealing") return;
          this.flashAlpha = 0.88;
          this.enterNextDebutOrSpread();
        }, 2260);
      }
    } else {
      // Standard 5★ Super Rare: Sapphire (1460ms) -> Amethyst (1700ms) -> PRISMATIC SOLAR GOLD (1980ms)!
      this.schedulePhaseTimer(() => {
        if (this.phase !== "unsealing") return;
        this.igniteMysteryCardToTier(4);
      }, 1700);
      this.schedulePhaseTimer(() => {
        if (this.phase !== "unsealing") return;
        this.igniteMysteryCardToTier(5);
      }, 1980);
      this.schedulePhaseTimer(() => {
        if (this.phase !== "unsealing") return;
        this.flashAlpha = 0.94;
        this.enterNextDebutOrSpread();
      }, 2560);
    }
  }

  private enterSeal(): void {
    this.phase = "seal";
    this.phaseStartMs = performance.now();
    this.signPoints = [];
    this.signDistance = 0;
    this.signCompleted = false;
    this.revealedVisualRarity = null;
    if (!this.overlayEl) return;

    const bannerTitle = this.outcome ? getBannerSpec(this.outcome.bannerId).title : "Astral Resonance";
    this.overlayEl.innerHTML = `
      <div class="h3-seal-stage tier-mystery" style="--r-col:${MYSTERY_THEME.primary};--r-glow:${MYSTERY_THEME.glow};">
        <div class="h3-seal-envelope h3-holo-card" data-seal-pad="1" style="--seal-charge:0;">
          <div class="h3-env-aura" aria-hidden="true"></div>
          <div class="h3-env-godrays" aria-hidden="true"></div>
          <div class="h3-env-beam" aria-hidden="true"></div>

          <!-- Plane 1 (Z=0): Real Alpha-Extracted Painted Ivory & Gold Filigree Envelope Body -->
          <div class="h3-env-body-plane" aria-hidden="true">
            <img class="h3-env-body-img" src="/gacha/envelope/env_body.webp" alt="" draggable="false" />
            <span class="h3-holo-glare"></span>
          </div>

          <!-- Plane 3 (Z=14px): Real Alpha-Extracted Midnight & Gold Illuminated Invitation Card (Uncolored Mystery!) -->
          <div class="h3-env-letter" aria-hidden="true">
            <img class="h3-env-letter-img" src="/gacha/envelope/env_letter_card.webp" alt="" draggable="false" />
            <div class="h3-env-letter-copy">
              <span class="h3-env-letter-kicker">✦ UNSEALING DESTINY ✦</span>
              <strong class="h3-env-letter-title">${escapeHtml(bannerTitle)}</strong>
              <span class="h3-env-letter-stars">? &nbsp; ? &nbsp; ?</span>
            </div>
          </div>

          <!-- Plane 4 (Z=22px): Lower V-Fold Envelope Pocket (Masks Rising Letter Until It Emerges!) -->
          <div class="h3-env-pocket" aria-hidden="true">
            <img class="h3-env-pocket-img" src="/gacha/envelope/env_body.webp" alt="" draggable="false" />
          </div>

          <!-- Plane 5 (Z=30px): Real Alpha-Extracted 3D Hinged Embossed Golden-Lace Top Flap -->
          <div class="h3-env-flap" aria-hidden="true">
            <img class="h3-env-flap-img" src="/gacha/envelope/env_flap.webp" alt="" draggable="false" />
          </div>

          <!-- Plane 6 (Z=44px): Real Alpha-Extracted Floating Gold Astrolabe Filigree Wreath -->
          <div class="h3-env-wreath-plane" aria-hidden="true">
            <img class="h3-env-wreath-img outer" src="/gacha/envelope/env_ornament_ring.webp" alt="" draggable="false" />
            <img class="h3-env-wreath-img inner" src="/gacha/envelope/env_ornament_ring.webp" alt="" draggable="false" />
          </div>

          <!-- Plane 7 (Z=58px): Real Alpha-Extracted Sculpted Wax Seal (Splits Cleanly Along Fracture Line!) -->
          <div class="h3-env-wax-plane" aria-hidden="true">
            <div class="h3-env-wax">
              <div class="h3-wax-half left">
                <img src="/gacha/envelope/env_wax_seal.webp" alt="" draggable="false" />
              </div>
              <div class="h3-wax-half right">
                <img src="/gacha/envelope/env_wax_seal.webp" alt="" draggable="false" />
              </div>
              <div class="h3-wax-crack"></div>
            </div>
          </div>

          <!-- Plane 8 (Z=66px): Ceremonial Invitation Prompt & Swipe Meter -->
          <div class="h3-env-hud">
            <div class="h3-seal-crest">✦ HEAV3NS ASTRAL INVITATION ✦</div>
            <div class="h3-seal-prompt">⟶ Swipe across the wax seal to reveal destiny — or tap ⟶</div>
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

  // ── Act II-B: 12% "Celestial Miracle" Lightning & Glass-Shatter Upgrade ──

  private spawnLightningBolt(x1: number, y1: number, x2: number, y2: number, color: string): void {
    const pts: Array<{ x: number; y: number }> = [{ x: x1, y: y1 }];
    const segs = 7;
    for (let i = 1; i < segs; i++) {
      const t = i / segs;
      const jitter = (1 - Math.abs(t - 0.5) * 1.4) * 54;
      pts.push({
        x: x1 + (x2 - x1) * t + (Math.random() - 0.5) * jitter,
        y: y1 + (y2 - y1) * t + (Math.random() - 0.5) * jitter,
      });
    }
    pts.push({ x: x2, y: y2 });
    this.bolts.push({ points: pts, life: 0, maxLife: 0.42 + Math.random() * 0.25, color });
  }

  private enterMiracleUpgrade(): void {
    this.phase = "miracle";
    this.phaseStartMs = performance.now();
    this.displayedRarity = 5;
    this.flashAlpha = 0.92;
    this.shakeAmp = 12;
    if (this.starfallVideo) {
      this.starfallVideo.classList.remove("tier-3", "tier-4");
      this.starfallVideo.classList.add("tier-5", "is-miracle");
    }
    this.audio.playMiracleUpgrade();

    const w = this.hostEl.clientWidth || window.innerWidth;
    const h = this.hostEl.clientHeight || window.innerHeight;
    const cx = w * 0.5;
    const cy = h * 0.5;

    this.spawnRing(cx, cy, Math.max(w, h) * 0.65, "#fbbf24");
    this.spawnRing(cx, cy, Math.max(w, h) * 0.48, "#f472b6");
    this.spawnBurst(cx, cy, "#fbbf24", 72, true);
    this.spawnBurst(cx, cy, "#f472b6", 36, true);
    for (let i = 0; i < 8; i++) {
      const ang = (i / 8) * Math.PI * 2 + (Math.random() - 0.5) * 0.35;
      const len = Math.min(w, h) * (0.35 + Math.random() * 0.25);
      this.spawnLightningBolt(
        cx,
        cy,
        cx + Math.cos(ang) * len,
        cy + Math.sin(ang) * len,
        i % 2 === 0 ? "#fef08a" : "#f472b6"
      );
    }

    if (this.overlayEl) {
      this.overlayEl.innerHTML = `
        <div class="h3-miracle-flash">
          <div class="h3-miracle-kicker">✦ RESONANCE SURGE ✦</div>
          <div class="h3-miracle-title">CELESTIAL MIRACLE!</div>
          <div class="h3-miracle-sub">The Astral Seal shatters into Prismatic Solar Gold</div>
        </div>
      `;
    }

    this.schedulePhaseTimer(() => {
      if (this.phase === "miracle") {
        this.enterNextDebutOrSpread();
      }
    }, 1100);
  }

  // ── Act III: 5★ / New 4★ Dramatic AAA Spotlight Debut ────────────────────

  private enterNextDebutOrSpread(): void {
    if (!this.outcome) return;
    this.clearPhaseTimers();
    if (this.debutIndex >= this.debutQueue.length) {
      this.enterSpread();
      return;
    }
    const item = this.debutQueue[this.debutIndex++];
    this.phase = "debut";
    this.phaseStartMs = performance.now();
    this.audio.playReveal(item.rarity);

    const th = rarityTheme(item.rarity);
    const w = this.hostEl.clientWidth || window.innerWidth;
    const h = this.hostEl.clientHeight || window.innerHeight;
    const cx = w * 0.5;
    const cy = h * 0.45;
    this.flashAlpha = item.rarity === 5 ? 0.55 : 0.3;
    this.shakeAmp = item.rarity === 5 ? 6 : 2.5;
    this.spawnRing(cx, cy, Math.min(w, h) * 0.52, th.primary);
    this.spawnBurst(cx, cy, th.primary, item.rarity === 5 ? 68 : 34);

    if (!this.overlayEl) return;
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
      .map(
        (_, i) =>
          `<i class="h3-star-stamp" style="animation-delay:${90 + i * 72}ms;">★</i>`
      )
      .join("");

    // Schedule synchronized harmonic chimes for each sequential star stamp
    for (let i = 0; i < item.rarity; i++) {
      const idx = i;
      this.schedulePhaseTimer(() => {
        if (this.phase === "debut") this.audio.playStarStamp(idx, item.rarity);
      }, 95 + idx * 72);
    }

    const slotBadge = spreadKindLabel(item.prize);
    this.overlayEl.innerHTML = `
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
          <img class="h3-debut-art" src="${escapeHtml(item.prize.icon)}" alt="${escapeHtml(item.prize.name)}" />
        </div>
        <h2 class="h3-debut-name">${escapeHtml(item.prize.name)}</h2>
        <div class="h3-debut-sub">${escapeHtml(item.prize.subtitle)}</div>
        ${
          item.prize.loreEpigraph
            ? `<p class="h3-debut-lore">"${escapeHtml(item.prize.loreEpigraph)}"</p>`
            : ""
        }
        ${
          item.prize.storyVignetteTitle
            ? `<div class="h3-debut-story">📖 Chronicle Unlocked: <b>${escapeHtml(item.prize.storyVignetteTitle)}</b></div>`
            : ""
        }
        <div class="h3-debut-actions">
          <button type="button" class="h3-wish-btn gold" data-debut-equip="1">${equipLabel}</button>
          <button type="button" class="h3-wish-btn ghost" data-debut-photo="1">📸 Photo Mode</button>
          <button type="button" class="h3-wish-btn primary" data-debut-next="1">
            ${this.debutIndex < this.debutQueue.length ? "Next Reveal ›" : this.outcome.count === 10 ? "View 10-Pull Spread ›" : "Continue ›"}
          </button>
        </div>
      </div>
    `;

    const cardEl = this.overlayEl.querySelector<HTMLElement>(".h3-debut-card");
    if (cardEl) attachHoloTilt(cardEl, 8);

    this.overlayEl.querySelector<HTMLButtonElement>("[data-debut-equip]")?.addEventListener("click", () => {
      this.cb.onEquipPrize(item.prize);
      this.close();
    });
    this.overlayEl.querySelector<HTMLButtonElement>("[data-debut-photo]")?.addEventListener("click", () => {
      this.cb.onEquipPrize(item.prize);
      this.close();
      this.cb.onOpenPhotoMode();
    });
    this.overlayEl.querySelector<HTMLButtonElement>("[data-debut-next]")?.addEventListener("click", () => {
      this.enterNextDebutOrSpread();
    });
  }

  // ── Act IV: Staggered 3D-Flip Holographic Spread + Pull Card PNG Exporter ──

  private skipToSpread(): void {
    if (!this.outcome) return;
    this.clearPhaseTimers();
    this.enterSpread();
  }

  private enterSpread(): void {
    if (!this.outcome || !this.overlayEl) return;
    this.phase = "spread";
    this.audio.playCardFlip(this.outcome.highestRarity);

    const skipBtn = this.hostEl.querySelector<HTMLElement>("[data-ritual-skip]");
    if (skipBtn) skipBtn.hidden = true;

    const best = [...this.outcome.results].sort((a, b) => b.rarity - a.rarity)[0];
    const cardsHtml = this.outcome.results
      .map((r, idx) => {
        const th = rarityTheme(r.rarity);
        const refundTag =
          r.stardustAwarded > 0
            ? `<span class="h3-sp-refund dust">+${r.stardustAwarded} ✨</span>`
            : r.lumenShardsAwarded > 0
              ? `<span class="h3-sp-refund shard">+${r.lumenShardsAwarded} ✧</span>`
              : "";
        return `
          <button type="button" class="h3-spread-card h3-holo-card tier-${r.rarity}" data-spread-idx="${idx}" style="--r-col:${th.primary};--r-glow:${th.glow};animation-delay:${idx * 48}ms;">
            <span class="h3-holo-glare" aria-hidden="true"></span>
            ${r.rarity === 5 ? `<span class="h3-sp-beam" aria-hidden="true"></span>` : ""}
            <div class="h3-sp-top">
              <span class="h3-sp-stars">${th.stars}</span>
              ${r.isNew ? `<span class="h3-sp-new">NEW</span>` : ""}
            </div>
            <div class="h3-sp-img-wrap">
              <img src="${escapeHtml(r.prize.icon)}" alt="${escapeHtml(r.prize.name)}" loading="eager" />
            </div>
            <div class="h3-sp-name">${escapeHtml(r.prize.name)}</div>
            <div class="h3-sp-foot">
              <span class="h3-sp-kind">${escapeHtml(spreadKindLabel(r.prize))}</span>
              ${refundTag}
            </div>
          </button>
        `;
      })
      .join("");

    const cnt5 = this.outcome.results.filter((r) => r.rarity === 5).length;
    const cnt4 = this.outcome.results.filter((r) => r.rarity === 4).length;
    const cnt3 = this.outcome.results.filter((r) => r.rarity === 3).length;
    const cnt2 = this.outcome.results.filter((r) => r.rarity === 2).length;
    const tierSummaryHtml = [
      cnt5 > 0 ? `<span class="h3-sp-sum t5">★★★★★ ${cnt5} Super Rare</span>` : "",
      cnt4 > 0 ? `<span class="h3-sp-sum t4">★★★★ ${cnt4} IB Rare</span>` : "",
      cnt3 > 0 ? `<span class="h3-sp-sum t3">★★★ ${cnt3} Rare</span>` : "",
      cnt2 > 0 ? `<span class="h3-sp-sum t2">★★ ${cnt2} Common Equip</span>` : "",
    ]
      .filter(Boolean)
      .join("");

    const newCount = this.outcome.results.filter((r) => r.isNew).length;
    this.overlayEl.innerHTML = `
      <div class="h3-spread-wrap">
        <div class="h3-spread-head">
          <div>
            <span class="h3-spread-kicker">CELESTIAL CHRONICLE SUMMARY · ${escapeHtml(this.outcome.receiptId)}</span>
            <h3>${this.outcome.count === 10 ? "10× Astral Resonance Harvest" : "Astral Resonance Harvest"}</h3>
          </div>
          <div class="h3-spread-totals">
            ${newCount > 0 ? `<span class="h3-pill new">✦ +${newCount} NEW Relics</span>` : ""}
            ${this.outcome.crestsEarned > 0 ? `<span class="h3-pill crest">+${this.outcome.crestsEarned} Spark Crests</span>` : ""}
            ${this.outcome.totalStardustAwarded > 0 ? `<span class="h3-pill dust">+${this.outcome.totalStardustAwarded} ✨ Stardust</span>` : ""}
            ${this.outcome.totalLumenShardsAwarded > 0 ? `<span class="h3-pill shard">+${this.outcome.totalLumenShardsAwarded} ✧ Shards${this.outcome.count === 10 ? " (incl. +15 Cascade)" : ""}</span>` : ""}
          </div>
        </div>
        <div class="h3-spread-tierbar">
          <div class="h3-spread-tiers">${tierSummaryHtml}</div>
          <span class="h3-spread-tip">✦ Click any card to equip live in 3D</span>
        </div>
        <div class="h3-spread-grid count-${this.outcome.count}">${cardsHtml}</div>
        <div class="h3-spread-actions">
          ${best ? `<button type="button" class="h3-wish-btn gold" data-spread-equip-best="1">✦ Equip Best (${escapeHtml(best.prize.name.slice(0, 24))})</button>` : ""}
          <button type="button" class="h3-wish-btn primary" data-spread-again="1">🌠 Wish ×${this.outcome.count} Again</button>
          <button type="button" class="h3-wish-btn ghost" data-spread-png="1">📸 Save Pull Card PNG</button>
          <button type="button" class="h3-wish-btn ghost" data-spread-close="1">Return to Banner Hall</button>
        </div>
      </div>
    `;

    this.overlayEl.querySelectorAll<HTMLButtonElement>("[data-spread-idx]").forEach((btn) => {
      attachHoloTilt(btn, 10);
      btn.addEventListener("click", () => {
        const i = Number(btn.dataset.spreadIdx ?? -1);
        const hit = this.outcome?.results[i];
        if (!hit) return;
        this.cb.onEquipPrize(hit.prize);
        this.close();
      });
    });
    this.overlayEl.querySelector<HTMLButtonElement>("[data-spread-equip-best]")?.addEventListener("click", () => {
      if (best) this.cb.onEquipPrize(best.prize);
      this.close();
    });
    this.overlayEl.querySelector<HTMLButtonElement>("[data-spread-again]")?.addEventListener("click", () => {
      const cnt = this.outcome?.count ?? 10;
      this.close();
      this.cb.onWishAgain(cnt);
    });
    this.overlayEl.querySelector<HTMLButtonElement>("[data-spread-png]")?.addEventListener("click", (ev) => {
      const btn = ev.currentTarget as HTMLButtonElement;
      void this.exportPullCardPng(btn);
    });
    this.overlayEl.querySelector<HTMLButtonElement>("[data-spread-close]")?.addEventListener("click", () => {
      this.close();
    });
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

      // Decorative celestial glow
      const glow = ctx.createRadialGradient(W * 0.5, H * 0.35, 20, W * 0.5, H * 0.35, 580);
      glow.addColorStop(0, `${banner.accentHex}33`);
      glow.addColorStop(1, "rgba(0,0,0,0)");
      ctx.fillStyle = glow;
      ctx.fillRect(0, 0, W, H);

      // Header
      ctx.fillStyle = "#fde68a";
      ctx.font = "800 15px system-ui, sans-serif";
      ctx.fillText(`HEAV3NS · ASTRAL RESONANCE · ${this.outcome.receiptId}`, 44, 48);
      ctx.fillStyle = "#ffffff";
      ctx.font = "900 30px system-ui, sans-serif";
      ctx.fillText(`${banner.title} (${getHeroDisplayName(this.outcome.heroId, this.outcome.heroId)})`, 44, 86);

      // Load all item icons concurrently (tolerates missing/CORS cleanly)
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
        ctx.fillStyle = r.rarity === 5 ? "rgba(66, 32, 6, 0.9)" : "rgba(15, 23, 42, 0.92)";
        ctx.strokeStyle = th.primary;
        ctx.lineWidth = r.rarity >= 4 ? 3 : 1.5;
        ctx.beginPath();
        ctx.roundRect(x, y, cardW, cardH, 16);
        ctx.fill();
        ctx.stroke();

        ctx.fillStyle = th.primary;
        ctx.font = "800 13px system-ui, sans-serif";
        ctx.fillText(th.stars, x + 14, y + 26);

        if (r.isNew) {
          ctx.fillStyle = "#10b981";
          ctx.beginPath();
          ctx.roundRect(x + cardW - 54, y + 12, 42, 18, 9);
          ctx.fill();
          ctx.fillStyle = "#ffffff";
          ctx.font = "900 10px system-ui, sans-serif";
          ctx.fillText("NEW", x + cardW - 44, y + 25);
        }

        const iconSize = cols === 1 ? 168 : 112;
        const ix = x + (cardW - iconSize) * 0.5;
        const iy = y + 42;
        const img = loaded[idx];
        if (img) {
          ctx.drawImage(img, ix, iy, iconSize, iconSize);
        }

        ctx.fillStyle = "#f8fafc";
        ctx.font = "800 13px system-ui, sans-serif";
        const label = r.prize.name.length > 24 ? `${r.prize.name.slice(0, 22)}…` : r.prize.name;
        ctx.textAlign = "center";
        ctx.fillText(label, x + cardW * 0.5, iy + iconSize + 28);
        ctx.fillStyle = "#94a3b8";
        ctx.font = "700 11px system-ui, sans-serif";
        ctx.fillText(spreadKindLabel(r.prize), x + cardW * 0.5, iy + iconSize + 48);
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

  // ── 60 FPS Canvas2D Astrolabe, Comet, Lightning & Calligraphic Renderer ──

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
    // Stay strictly neutral MYSTERY_THEME during Act I & pre-ignition Act II so rarity is NEVER spoiled early!
    const th =
      this.phase === "starfall" ||
      this.phase === "seal" ||
      (this.phase === "unsealing" && this.revealedVisualRarity === null)
        ? MYSTERY_THEME
        : rarityTheme(this.revealedVisualRarity ?? this.displayedRarity);

    ctx.save();
    if (this.shakeAmp > 0.25) {
      ctx.translate((Math.random() - 0.5) * this.shakeAmp, (Math.random() - 0.5) * this.shakeAmp);
      this.shakeAmp *= 0.86;
    }

    // Act I: Dual Celestial Astrolabe Alignment + Primary & Satellite Comets
    if (this.phase === "starfall") {
      const dur = 1.28;
      const t = Math.min(1, elapsed / dur);
      const ease = 1 - Math.pow(1 - t, 2.4);

      // Converging Astrolabe Runic Circles at Screen Center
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
        this.flashAlpha = 0.65;
        this.shakeAmp = 5;
        this.spawnRing(ix, iy, Math.min(w, h) * 0.55, th.primary);
        this.spawnBurst(ix, iy, th.primary, 42);
        this.enterSeal();
      }
    }

    // Act II Ambient Orbiting Stardust & Unsealing Volumetric Fountain / Runic Astrolabe VFX
    if (this.phase === "seal" || this.phase === "unsealing") {
      const cx = w * 0.5;
      const cy = h * 0.5;

      // Subtle golden/rarity astrolabe runic halo behind the envelope that flares bright during unsealing
      const ringAlpha =
        this.phase === "seal"
          ? 0.22
          : this.unsealStage === "charging"
            ? 0.58
            : 0.44;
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

      // Continuous rising volumetric stardust fountain pouring out of the opened envelope throat!
      if (
        this.phase === "unsealing" &&
        (this.unsealStage === "opening" ||
          this.unsealStage === "rising" ||
          this.unsealStage === "presented" ||
          this.unsealStage === "ignited")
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
            color: k === 0 ? th.primary : "#fffbeb",
            star: Math.random() < 0.45,
          });
        }
      }

      // Beat 1 Inward Implosion Energy Streams converging into the wax seal!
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
      ctx.shadowColor = th.primary;
      ctx.shadowBlur = 22;
      for (let i = 1; i < this.signPoints.length; i++) {
        const a = this.signPoints[i - 1];
        const b = this.signPoints[i];
        ctx.strokeStyle = i % 3 === 0 ? th.primary : "#fffbeb";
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

    // Jagged Celestial Lightning Bolts (Act II-B Miracle Upgrade)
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

    // Stardust Sparks & Shattering Prism Shards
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

    // Brief Impact Whiteout Flash Veil
    if (this.flashAlpha > 0.01) {
      ctx.fillStyle = `rgba(255, 251, 235, ${this.flashAlpha.toFixed(3)})`;
      ctx.fillRect(0, 0, w, h);
      this.flashAlpha *= 0.86;
    }

    ctx.restore();
  }
}
