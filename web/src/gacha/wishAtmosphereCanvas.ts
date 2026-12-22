/**
 * Living Per-Banner Atmospheric Particle & Celestial Astrolabe Engine (`gacha/wishAtmosphereCanvas.ts`).
 *
 * Layers crisp 60 FPS GPU-lightweight Canvas2D ambient effects above each banner's
 * seamless looping Google Flow Veo 3.1 video backdrop:
 *   - `feathers` (Ice Burner Starlight Choir): Drifting golden-ivory feathers, bokeh orbs & astrolabe rings
 *   - `blossoms` (Dedicated Pets Banner): Floating sakura petals & rising warm lantern embers
 *   - `plasma`   (Dedicated Mounts Banner): Swirling cyan/violet energy orbs & dual counter-rotating astrolabe rings
 *   - `sunbeams` (Departure & Wanderer's Atelier): Sky-blue petals, light bokeh & champagne-gold dust motes
 *
 * Interactive pointer wake gently swirls nearby particles as the user moves across the Wish Hall.
 * Respects `prefers-reduced-motion` and cleanly suspends whenever the Hall closes or the Ritual runs.
 */
import type { BannerAtmosphereTheme } from "./types.ts";

interface AmbientMote {
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  rot: number;
  vrot: number;
  alpha: number;
  phase: number;
  tint: string;
  shape: "feather" | "petal" | "spark" | "ember" | "bokeh";
}

interface CursorSpark {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  maxLife: number;
  size: number;
  tint: string;
}

const THEME_PALETTES: Record<BannerAtmosphereTheme, readonly string[]> = {
  feathers: ["#fffbeb", "#fde68a", "#fbbf24", "#bae6fd"],
  blossoms: ["#fbcfe8", "#f9a8d4", "#fde68a", "#5eead4"],
  plasma: ["#38bdf8", "#c084fc", "#f0abfc", "#fde047"],
  sunbeams: ["#e0f2fe", "#7dd3fc", "#fef3c7", "#fbbf24"],
};

export class WishAtmosphereCanvas {
  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D | null;
  private theme: BannerAtmosphereTheme = "feathers";
  private motes: AmbientMote[] = [];
  private running = false;
  private rafId = 0;
  private elapsed = 0;
  private pointerX = 0;
  private pointerY = 0;
  private pointerPxX = -999;
  private pointerPxY = -999;
  private pointerVelX = 0;
  private pointerVelY = 0;
  private trailSparks: CursorSpark[] = [];
  private lastTrailSpawnMs = 0;

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    this.ctx = canvas.getContext("2d");
  }

  public setTheme(theme: BannerAtmosphereTheme): void {
    if (this.theme === theme && this.motes.length > 0) return;
    this.theme = theme;
    this.seedMotes();
  }

  public setPointerNormalized(nx: number, ny: number, clientX?: number, clientY?: number): void {
    this.pointerX = Math.max(-1, Math.min(1, nx));
    this.pointerY = Math.max(-1, Math.min(1, ny));
    if (typeof clientX === "number" && typeof clientY === "number") {
      if (this.pointerPxX > -500) {
        this.pointerVelX = Math.max(-45, Math.min(45, (clientX - this.pointerPxX) * 0.45));
        this.pointerVelY = Math.max(-45, Math.min(45, (clientY - this.pointerPxY) * 0.45));
        const now = typeof performance !== "undefined" ? performance.now() : Date.now();
        if (now - this.lastTrailSpawnMs > 36 && Math.hypot(this.pointerVelX, this.pointerVelY) > 2.2) {
          this.lastTrailSpawnMs = now;
          const pal = THEME_PALETTES[this.theme];
          if (this.trailSparks.length < 22) {
            this.trailSparks.push({
              x: clientX,
              y: clientY,
              vx: (Math.random() - 0.5) * 26 - this.pointerVelX * 0.6,
              vy: (Math.random() - 0.5) * 26 - this.pointerVelY * 0.6,
              life: 0,
              maxLife: 0.45 + Math.random() * 0.3,
              size: 2.2 + Math.random() * 2.2,
              tint: pal[Math.floor(Math.random() * pal.length)],
            });
          }
        }
      }
      this.pointerPxX = clientX;
      this.pointerPxY = clientY;
    }
  }

  public resize(): void {
    const parent = this.canvas.parentElement;
    const w = Math.max(320, parent?.clientWidth || window.innerWidth);
    const h = Math.max(200, parent?.clientHeight || window.innerHeight);
    const dpr = Math.min(window.devicePixelRatio || 1, 1.75);
    this.canvas.width = Math.floor(w * dpr);
    this.canvas.height = Math.floor(h * dpr);
    this.ctx?.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  public start(): void {
    if (this.running) return;
    this.running = true;
    this.resize();
    if (this.motes.length === 0) this.seedMotes();
    let lastMs = performance.now();
    const tick = (now: number) => {
      if (!this.running) return;
      const dt = Math.min(0.05, (now - lastMs) / 1000);
      lastMs = now;
      this.elapsed += dt;
      this.stepAndRender(dt);
      this.rafId = requestAnimationFrame(tick);
    };
    this.rafId = requestAnimationFrame(tick);
  }

  public stop(): void {
    this.running = false;
    if (this.rafId) {
      cancelAnimationFrame(this.rafId);
      this.rafId = 0;
    }
  }

  private seedMotes(): void {
    const w = Math.max(320, this.canvas.parentElement?.clientWidth || window.innerWidth);
    const h = Math.max(200, this.canvas.parentElement?.clientHeight || window.innerHeight);
    const palette = THEME_PALETTES[this.theme];
    const count = 42;
    this.motes = [];
    for (let i = 0; i < count; i++) {
      const tint = palette[i % palette.length];
      let shape: AmbientMote["shape"] = "spark";
      let vy = 10 + Math.random() * 18;
      let vx = -8 + Math.random() * 22;
      if (i < 7) {
        shape = "bokeh";
        vy = -(4 + Math.random() * 8);
        vx = -4 + Math.random() * 8;
      } else if (this.theme === "feathers") {
        shape = i % 3 === 0 ? "feather" : "spark";
        vy = 8 + Math.random() * 16;
        vx = 10 + Math.random() * 18;
      } else if (this.theme === "blossoms") {
        shape = i % 2 === 0 ? "petal" : "ember";
        vy = shape === "ember" ? -(12 + Math.random() * 22) : 14 + Math.random() * 20;
        vx = shape === "ember" ? -6 + Math.random() * 12 : 12 + Math.random() * 24;
      } else if (this.theme === "plasma") {
        shape = i % 3 === 0 ? "spark" : "ember";
        vy = -(8 + Math.random() * 20);
        vx = -12 + Math.random() * 24;
      } else {
        shape = i % 3 === 0 ? "petal" : "spark";
        vy = 9 + Math.random() * 15;
        vx = 8 + Math.random() * 16;
      }
      this.motes.push({
        x: Math.random() * w,
        y: Math.random() * h,
        vx,
        vy,
        size:
          shape === "bokeh"
            ? 14 + Math.random() * 22
            : shape === "feather"
              ? 6 + Math.random() * 6
              : shape === "petal"
                ? 4.5 + Math.random() * 4
                : 2 + Math.random() * 3,
        rot: Math.random() * Math.PI * 2,
        vrot: (Math.random() - 0.5) * 1.4,
        alpha: shape === "bokeh" ? 0.09 + Math.random() * 0.1 : 0.36 + Math.random() * 0.54,
        phase: Math.random() * Math.PI * 2,
        tint,
        shape,
      });
    }
  }

  private drawAstrolabe(ctx: CanvasRenderingContext2D, w: number, h: number): void {
    const ringCol =
      this.theme === "plasma"
        ? "rgba(192,132,252,0.18)"
        : this.theme === "blossoms"
          ? "rgba(45,212,191,0.15)"
          : this.theme === "sunbeams"
            ? "rgba(125,211,252,0.16)"
            : "rgba(253,224,71,0.17)";
    const cx = w * 0.34 + this.pointerX * 14;
    const cy = h * 0.46 + this.pointerY * 10;
    const r = Math.min(w, h) * 0.34;

    ctx.save();
    ctx.translate(cx, cy);
    ctx.strokeStyle = ringCol;
    ctx.lineWidth = 1.25;

    // Outer rotating celestial compass ring
    ctx.save();
    ctx.rotate(this.elapsed * 0.05);
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, Math.PI * 2);
    ctx.stroke();
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2;
      ctx.beginPath();
      ctx.moveTo(Math.cos(a) * (r - 6), Math.sin(a) * (r - 6));
      ctx.lineTo(Math.cos(a) * (r + 6), Math.sin(a) * (r + 6));
      ctx.stroke();
    }
    ctx.restore();

    // Inner counter-rotating dashed astrolabe ring + cardinal star nodes
    ctx.save();
    ctx.rotate(-this.elapsed * 0.085);
    ctx.setLineDash([5, 9]);
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.78, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = ringCol;
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2;
      ctx.beginPath();
      ctx.arc(Math.cos(a) * r * 0.78, Math.sin(a) * r * 0.78, 3, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();

    ctx.restore();
  }

  private stepAndRender(dt: number): void {
    const ctx = this.ctx;
    if (!ctx) return;
    const w = Math.max(320, this.canvas.parentElement?.clientWidth || window.innerWidth);
    const h = Math.max(200, this.canvas.parentElement?.clientHeight || window.innerHeight);
    ctx.clearRect(0, 0, w, h);

    this.drawAstrolabe(ctx, w, h);

    // Gossamer constellation filaments linking nearby star sparks
    ctx.save();
    ctx.lineWidth = 0.75;
    for (let i = 0; i < this.motes.length; i++) {
      const a = this.motes[i];
      if (a.shape !== "spark") continue;
      for (let j = i + 1; j < this.motes.length; j++) {
        const b = this.motes[j];
        if (b.shape !== "spark") continue;
        const dx = a.x - b.x;
        const dy = a.y - b.y;
        const d2 = dx * dx + dy * dy;
        if (d2 < 13_200) {
          const al = (1 - Math.sqrt(d2) / 115) * 0.16;
          ctx.strokeStyle = a.tint;
          ctx.globalAlpha = al;
          ctx.beginPath();
          ctx.moveTo(a.x, a.y);
          ctx.lineTo(b.x, b.y);
          ctx.stroke();
        }
      }
    }
    ctx.restore();

    // Decay pointer wake velocity smoothly
    this.pointerVelX *= 0.9;
    this.pointerVelY *= 0.9;

    for (const m of this.motes) {
      const sway = Math.sin(this.elapsed * 1.4 + m.phase) * 14;
      let wakeX = 0;
      let wakeY = 0;
      if (this.pointerPxX > -500 && m.shape !== "bokeh") {
        const dx = m.x - this.pointerPxX;
        const dy = m.y - this.pointerPxY;
        const d2 = dx * dx + dy * dy;
        if (d2 < 22_000 && d2 > 1) {
          const infl = 1 - Math.sqrt(d2) / 148;
          wakeX = this.pointerVelX * infl * 2.4 + (dx / Math.sqrt(d2)) * infl * 18;
          wakeY = this.pointerVelY * infl * 2.4 + (dy / Math.sqrt(d2)) * infl * 18;
        }
      }

      m.x += (m.vx + sway * 0.35 + this.pointerX * 8 + wakeX) * dt;
      m.y += (m.vy + this.pointerY * 4 + wakeY) * dt;
      m.rot += m.vrot * dt;

      if (m.x > w + 40) m.x = -34;
      if (m.x < -40) m.x = w + 34;
      if (m.y > h + 40) m.y = -34;
      if (m.y < -40) m.y = h + 34;

      const twinkle = 0.65 + 0.35 * Math.sin(this.elapsed * 2.4 + m.phase);
      ctx.save();
      ctx.translate(m.x, m.y);
      ctx.rotate(m.rot);
      ctx.globalAlpha = m.alpha * twinkle;

      if (m.shape === "bokeh") {
        const rad = ctx.createRadialGradient(0, 0, 1, 0, 0, m.size);
        rad.addColorStop(0, m.tint);
        rad.addColorStop(1, "rgba(255,255,255,0)");
        ctx.fillStyle = rad;
        ctx.beginPath();
        ctx.arc(0, 0, m.size, 0, Math.PI * 2);
        ctx.fill();
      } else if (m.shape === "feather") {
        ctx.fillStyle = m.tint;
        ctx.shadowColor = m.tint;
        ctx.shadowBlur = 10;
        ctx.beginPath();
        ctx.ellipse(0, 0, m.size * 1.45, m.size * 0.42, 0, 0, Math.PI * 2);
        ctx.fill();
      } else if (m.shape === "petal") {
        ctx.fillStyle = m.tint;
        ctx.beginPath();
        ctx.moveTo(0, -m.size);
        ctx.quadraticCurveTo(m.size * 0.9, 0, 0, m.size);
        ctx.quadraticCurveTo(-m.size * 0.9, 0, 0, -m.size);
        ctx.fill();
      } else if (m.shape === "spark") {
        ctx.fillStyle = m.tint;
        ctx.shadowColor = m.tint;
        ctx.shadowBlur = 8;
        const s = m.size * 1.35;
        ctx.beginPath();
        ctx.moveTo(0, -s);
        ctx.lineTo(s * 0.28, -s * 0.28);
        ctx.lineTo(s, 0);
        ctx.lineTo(s * 0.28, s * 0.28);
        ctx.lineTo(0, s);
        ctx.lineTo(-s * 0.28, s * 0.28);
        ctx.lineTo(-s, 0);
        ctx.lineTo(-s * 0.28, -s * 0.28);
        ctx.closePath();
        ctx.fill();
      } else {
        ctx.fillStyle = m.tint;
        ctx.shadowColor = m.tint;
        ctx.shadowBlur = 12;
        ctx.beginPath();
        ctx.arc(0, 0, m.size, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }

    // Subtle pointer stardust trail sparkles
    for (let i = this.trailSparks.length - 1; i >= 0; i--) {
      const sp = this.trailSparks[i];
      sp.life += dt;
      if (sp.life >= sp.maxLife) {
        this.trailSparks.splice(i, 1);
        continue;
      }
      sp.x += sp.vx * dt;
      sp.y += sp.vy * dt;
      const a = 1 - sp.life / sp.maxLife;
      const s = sp.size * a * 1.4;
      ctx.save();
      ctx.translate(sp.x, sp.y);
      ctx.globalAlpha = a * 0.78;
      ctx.fillStyle = sp.tint;
      ctx.shadowColor = sp.tint;
      ctx.shadowBlur = 8;
      ctx.beginPath();
      ctx.moveTo(0, -s);
      ctx.lineTo(s * 0.25, -s * 0.25);
      ctx.lineTo(s, 0);
      ctx.lineTo(s * 0.25, s * 0.25);
      ctx.lineTo(0, s);
      ctx.lineTo(-s * 0.25, s * 0.25);
      ctx.lineTo(-s, 0);
      ctx.lineTo(-s * 0.25, -s * 0.25);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }
  }
}
