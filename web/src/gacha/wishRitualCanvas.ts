/**
 * Two-Act Celestial Summon Ritual Stage (`gacha/wishRitualCanvas.ts`).
 *
 * Delivers Genshin Impact's cosmic starfall gravity fused with Blue Archive's
 * tactile Arona envelope signature swipe & 12% Celestial Miracle fakeout upgrade:
 *   - Act I (0.0s–1.35s): 60 FPS Canvas2D comet streak & stardust bloom over `/sky/sky_starlight.webp`
 *   - Act II (Interactive): Frosted Astral Wax-Seal Envelope where dragging/swiping traces a
 *     luminous golden Bézier calligraphic stroke with real-time pitch-tracked chimes!
 *     On 12% of 5★ rolls, an Amethyst/Azure seal fractures with golden lightning and erupts
 *     into Prismatic Solar Gold ("CELESTIAL MIRACLE!")
 *   - Act III: Full-screen Spotlight Debut for every 5★ SSR (and new 4★ SR) with
 *     "✦ Wear / Summon Now" and "📸 Celestial Camera (F9)" quick actions
 *   - Act IV: Crisp 2×5 Holographic Spread with NEW ribbons, Stardust Alchemy refunds,
 *     "✦ Equip Best", "📸 Save Pull Card PNG", and "Wish Again"
 */
import type { WishAudioSynth } from "../audio/wishAudioSynth.ts";
import type { GachaPullItemResult, GachaRarity, GachaRollOutcome } from "./types.ts";

export interface WishRitualCallbacks {
  onEquipPrize: (prize: GachaPullItemResult["prize"]) => void;
  onOpenPhotoMode: () => void;
  onWishAgain: (count: 1 | 10) => void;
  onClose: () => void;
}

type RitualPhase = "idle" | "starfall" | "seal" | "miracle" | "debut" | "spread";

interface SparkParticle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  maxLife: number;
  size: number;
  color: string;
}

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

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

  // Act II interactive signature stroke
  private signing = false;
  private signPoints: Array<{ x: number; y: number }> = [];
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

  public start(outcome: GachaRollOutcome): void {
    this.stopLoop();
    this.outcome = outcome;
    // On 12% Miracle Fakeout, Act I & Act II begin disguised as 4★ Amethyst before shattering to 5★ Gold!
    this.displayedRarity = outcome.hasMiracleFakeout ? 4 : outcome.highestRarity;
    this.particles = [];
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
      <video class="h3-ritual-video tier-${this.displayedRarity}" src="/gacha/wish_starfall_ritual.mp4" poster="/gacha/wish_starfall_ritual.webp" autoplay muted playsinline preload="auto"></video>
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
    this.starfallVideo?.pause();
    this.starfallVideo = null;
    this.phase = "idle";
    this.outcome = null;
    this.hostEl.classList.remove("is-active");
    this.hostEl.hidden = true;
    this.hostEl.innerHTML = "";
    this.cb.onClose();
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

  // ── Act I: Cosmic Starfall ────────────────────────────────────────────────

  private enterStarfall(): void {
    this.phase = "starfall";
    this.phaseStartMs = performance.now();
    this.audio.playStarfall(this.displayedRarity);
    if (this.overlayEl) {
      const th = rarityTheme(this.displayedRarity);
      this.overlayEl.innerHTML = `
        <div class="h3-ritual-banner-hint" style="--r-col:${th.primary};">
          <span>✦ CELESTIAL RESONANCE CALLING ✦</span>
        </div>
      `;
    }
    this.startLoop();
  }

  // ── Act II: Interactive Blue Archive–Inspired Swipe-to-Sign Astral Seal ───

  private enterSeal(): void {
    this.phase = "seal";
    this.phaseStartMs = performance.now();
    this.signPoints = [];
    this.signDistance = 0;
    this.signCompleted = false;
    if (!this.overlayEl) return;

    const th = rarityTheme(this.displayedRarity);
    const tierCls = this.displayedRarity === 5 ? "tier-5" : this.displayedRarity === 4 ? "tier-4" : "tier-3";
    this.overlayEl.innerHTML = `
      <div class="h3-seal-stage ${tierCls}" style="--r-col:${th.primary};--r-glow:${th.glow};">
        <div class="h3-seal-envelope" data-seal-pad="1">
          <div class="h3-seal-crest">✦ HEAV3NS ASTRAL INVITATION ✦</div>
          <div class="h3-seal-wax" aria-hidden="true"><span>✦</span></div>
          <div class="h3-seal-prompt">Swipe across the seal to sign — or tap to open</div>
          <div class="h3-seal-meter"><i class="h3-seal-meter-fill" style="width:0%"></i></div>
        </div>
      </div>
    `;

    const pad = this.overlayEl.querySelector<HTMLElement>("[data-seal-pad]");
    const meterFill = this.overlayEl.querySelector<HTMLElement>(".h3-seal-meter-fill");
    if (!pad) return;

    const finishSeal = () => {
      if (this.signCompleted || this.phase !== "seal") return;
      this.signCompleted = true;
      this.signing = false;
      if (meterFill) meterFill.style.width = "100%";
      if (this.outcome?.hasMiracleFakeout) {
        this.enterMiracleUpgrade();
      } else {
        this.spawnBurst(this.hostEl.clientWidth * 0.5, this.hostEl.clientHeight * 0.5, rarityTheme(this.outcome?.highestRarity ?? 3).primary, 48);
        this.enterNextDebutOrSpread();
      }
    };

    const recordPt = (clientX: number, clientY: number) => {
      const rect = this.hostEl.getBoundingClientRect();
      const x = clientX - rect.left;
      const y = clientY - rect.top;
      const prev = this.signPoints[this.signPoints.length - 1];
      if (prev) {
        this.signDistance += Math.hypot(x - prev.x, y - prev.y);
      }
      this.signPoints.push({ x, y });
      const pct = Math.min(1, this.signDistance / 150);
      if (meterFill) meterFill.style.width = `${Math.round(pct * 100)}%`;
      this.audio.playSignStroke(pct);
      this.spawnBurst(x, y, rarityTheme(this.displayedRarity).primary, 2);
      if (pct >= 1) finishSeal();
    };

    pad.addEventListener("pointerdown", (e) => {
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
        // Quick tap opens cleanly too (accessible on touch & desktop)
        finishSeal();
      }
      this.signing = false;
    });
  }

  // ── Act II-B: 12% "Celestial Miracle" Fakeout Upgrade (Violet -> Solar Gold!) ──

  private enterMiracleUpgrade(): void {
    this.phase = "miracle";
    this.phaseStartMs = performance.now();
    this.displayedRarity = 5;
    if (this.starfallVideo) {
      this.starfallVideo.classList.remove("tier-3", "tier-4");
      this.starfallVideo.classList.add("tier-5", "is-miracle");
    }
    this.audio.playMiracleUpgrade();

    const cx = (this.hostEl.clientWidth || window.innerWidth) * 0.5;
    const cy = (this.hostEl.clientHeight || window.innerHeight) * 0.5;
    this.spawnBurst(cx, cy, "#fbbf24", 70);
    this.spawnBurst(cx, cy, "#f472b6", 35);

    if (this.overlayEl) {
      this.overlayEl.innerHTML = `
        <div class="h3-miracle-flash">
          <div class="h3-miracle-kicker">✦ RESONANCE SURGE ✦</div>
          <div class="h3-miracle-title">CELESTIAL MIRACLE!</div>
          <div class="h3-miracle-sub">The Astral Seal shatters into Solar Gold</div>
        </div>
      `;
    }

    setTimeout(() => {
      if (this.phase === "miracle") {
        this.enterNextDebutOrSpread();
      }
    }, 1050);
  }

  // ── Act III: 5★ / New 4★ Dramatic Spotlight Debut ────────────────────────

  private enterNextDebutOrSpread(): void {
    if (!this.outcome) return;
    if (this.debutIndex >= this.debutQueue.length) {
      this.enterSpread();
      return;
    }
    const item = this.debutQueue[this.debutIndex++];
    this.phase = "debut";
    this.phaseStartMs = performance.now();
    this.audio.playReveal(item.rarity);

    const th = rarityTheme(item.rarity);
    const cx = (this.hostEl.clientWidth || window.innerWidth) * 0.5;
    const cy = (this.hostEl.clientHeight || window.innerHeight) * 0.45;
    this.spawnBurst(cx, cy, th.primary, item.rarity === 5 ? 64 : 32);

    if (!this.overlayEl) return;
    const equipLabel =
      item.prize.companionKind === "mount"
        ? "🐎 Mount Now"
        : item.prize.companionKind === "pet"
          ? "🐾 Summon Pet"
          : item.prize.kind === "dungeon_equipment"
            ? "⚔ Equip Gear"
            : "✦ Wear Now";

    this.overlayEl.innerHTML = `
      <div class="h3-debut-card tier-${item.rarity}" style="--r-col:${th.primary};--r-glow:${th.glow};">
        <div class="h3-debut-halo"></div>
        <div class="h3-debut-badges">
          <span class="h3-debut-tier">${th.stars} · ${th.label}</span>
          ${item.isNew ? `<span class="h3-debut-new">NEW</span>` : `<span class="h3-debut-dup">✦ +${item.stardustAwarded} Radiant Stardust</span>`}
          ${item.miracleFakeout ? `<span class="h3-debut-miracle">✦ MIRACLE</span>` : ""}
        </div>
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

  // ── Act IV: 2×5 Holographic Spread ────────────────────────────────────────

  private skipToSpread(): void {
    if (!this.outcome) return;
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
          <button type="button" class="h3-spread-card tier-${r.rarity}" data-spread-idx="${idx}" style="--r-col:${th.primary};--r-glow:${th.glow};animation-delay:${idx * 38}ms;">
            <div class="h3-sp-top">
              <span class="h3-sp-stars">${th.stars}</span>
              ${r.isNew ? `<span class="h3-sp-new">NEW</span>` : ""}
            </div>
            <div class="h3-sp-img-wrap">
              <img src="${escapeHtml(r.prize.icon)}" alt="${escapeHtml(r.prize.name)}" loading="eager" />
            </div>
            <div class="h3-sp-name">${escapeHtml(r.prize.name)}</div>
            <div class="h3-sp-foot">
              <span class="h3-sp-kind">${
                r.prize.companionKind === "mount"
                  ? "Mount"
                  : r.prize.companionKind === "pet"
                    ? "Pet"
                    : r.prize.kind === "ib_accessory_hair"
                      ? "IB Crown/Wing"
                      : r.prize.kind === "ib_body_piece"
                        ? "IB Piece"
                        : r.prize.kind === "regular_costume"
                          ? "Costume"
                          : "Equipment"
              }</span>
              ${refundTag}
            </div>
          </button>
        `;
      })
      .join("");

    this.overlayEl.innerHTML = `
      <div class="h3-spread-wrap">
        <div class="h3-spread-head">
          <div>
            <span class="h3-spread-kicker">CELESTIAL CHRONICLE SUMMARY · ${escapeHtml(this.outcome.receiptId)}</span>
            <h3>${this.outcome.count === 10 ? "10× Astral Resonance Results" : "Astral Resonance Result"}</h3>
          </div>
          <div class="h3-spread-totals">
            ${this.outcome.crestsEarned > 0 ? `<span class="h3-pill crest">+${this.outcome.crestsEarned} Spark Crests</span>` : ""}
            ${this.outcome.totalStardustAwarded > 0 ? `<span class="h3-pill dust">+${this.outcome.totalStardustAwarded} ✨ Stardust</span>` : ""}
            ${this.outcome.totalLumenShardsAwarded > 0 ? `<span class="h3-pill shard">+${this.outcome.totalLumenShardsAwarded} ✧ Shards</span>` : ""}
          </div>
        </div>
        <div class="h3-spread-grid count-${this.outcome.count}">${cardsHtml}</div>
        <div class="h3-spread-actions">
          ${best ? `<button type="button" class="h3-wish-btn gold" data-spread-equip-best="1">✦ Equip Best (${escapeHtml(best.prize.name.slice(0, 24))})</button>` : ""}
          <button type="button" class="h3-wish-btn primary" data-spread-again="1">🌠 Wish ×${this.outcome.count} Again</button>
          <button type="button" class="h3-wish-btn ghost" data-spread-close="1">Return to Banner Hall</button>
        </div>
      </div>
    `;

    this.overlayEl.querySelectorAll<HTMLButtonElement>("[data-spread-idx]").forEach((btn) => {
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
    this.overlayEl.querySelector<HTMLButtonElement>("[data-spread-close]")?.addEventListener("click", () => {
      this.close();
    });
  }

  // ── 60 FPS Canvas2D Starfall & Golden Calligraphic Ribbon Renderer ───────

  private spawnBurst(x: number, y: number, color: string, count: number): void {
    for (let i = 0; i < count; i++) {
      const ang = Math.random() * Math.PI * 2;
      const spd = 40 + Math.random() * 240;
      this.particles.push({
        x,
        y,
        vx: Math.cos(ang) * spd,
        vy: Math.sin(ang) * spd,
        life: 0,
        maxLife: 0.45 + Math.random() * 0.65,
        size: 1.5 + Math.random() * 3.5,
        color,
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
    const th = rarityTheme(this.displayedRarity);

    // Act I: Sweeping Cosmic Meteor across the floating sky
    if (this.phase === "starfall") {
      const dur = 1.28;
      const t = Math.min(1, elapsed / dur);
      const ease = 1 - Math.pow(1 - t, 2.4);
      const mx = w * (0.1 + 0.78 * ease);
      const my = h * (0.14 + 0.42 * ease + Math.sin(ease * Math.PI) * -0.09);

      // Luminous comet tail
      const grad = ctx.createLinearGradient(mx - 260, my - 90, mx, my);
      grad.addColorStop(0, "rgba(255,255,255,0)");
      grad.addColorStop(0.6, `${th.glow}99`);
      grad.addColorStop(1, "#ffffff");
      ctx.save();
      ctx.strokeStyle = grad;
      ctx.lineWidth = this.displayedRarity === 5 ? 9 : 6;
      ctx.lineCap = "round";
      ctx.beginPath();
      ctx.moveTo(mx - 260, my - 90);
      ctx.lineTo(mx, my);
      ctx.stroke();

      // Core star flare
      const rad = ctx.createRadialGradient(mx, my, 2, mx, my, this.displayedRarity === 5 ? 74 : 48);
      rad.addColorStop(0, "#ffffff");
      rad.addColorStop(0.32, th.primary);
      rad.addColorStop(1, "rgba(255,255,255,0)");
      ctx.fillStyle = rad;
      ctx.beginPath();
      ctx.arc(mx, my, this.displayedRarity === 5 ? 74 : 48, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();

      if (Math.random() < 0.75) {
        this.spawnBurst(mx, my, th.primary, this.displayedRarity === 5 ? 3 : 2);
      }

      if (t >= 1) {
        this.spawnBurst(mx, my, th.primary, 36);
        this.enterSeal();
      }
    }

    // Act II: Glowing calligraphic ink ribbon as player signs the Astral Envelope
    if (this.phase === "seal" && this.signPoints.length > 1) {
      ctx.save();
      ctx.lineCap = "round";
      ctx.lineJoin = "round";
      ctx.shadowColor = th.primary;
      ctx.shadowBlur = 18;
      ctx.strokeStyle = "#fffbeb";
      ctx.lineWidth = 4.5;
      ctx.beginPath();
      ctx.moveTo(this.signPoints[0].x, this.signPoints[0].y);
      for (let i = 1; i < this.signPoints.length; i++) {
        ctx.lineTo(this.signPoints[i].x, this.signPoints[i].y);
      }
      ctx.stroke();
      ctx.restore();
    }

    // Update & render stardust sparks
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
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.size * alpha, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  }
}
