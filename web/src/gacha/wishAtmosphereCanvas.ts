/**
 * Living Per-Banner Atmospheric Particle Engine (`gacha/wishAtmosphereCanvas.ts`).
 *
 * Layers crisp 60 FPS GPU-lightweight Canvas2D ambient effects above each banner's
 * seamless looping Google Flow Veo 3.1 video backdrop:
 *   - `feathers` (Starlight Choir): Drifting luminous golden-ivory feathers & starlight diamond glints
 *   - `blossoms` (Astral Menagerie): Floating cherry blossom petals & rising warm lantern embers
 *   - `plasma`   (Aether Props): Swirling cyan/violet energy orbs & delicate rotating astrolabe arcs
 *   - `sunbeams` (Departure & Wanderer's Atelier): Sky-blue petals & floating champagne-gold dust motes
 *
 * Cleanly suspends its rAF loop whenever the Wish Hall closes or the Summon Ritual takes over.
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
  shape: "feather" | "petal" | "spark" | "ember";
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

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    this.ctx = canvas.getContext("2d");
  }

  public setTheme(theme: BannerAtmosphereTheme): void {
    if (this.theme === theme && this.motes.length > 0) return;
    this.theme = theme;
    this.seedMotes();
  }

  public setPointerNormalized(nx: number, ny: number): void {
    this.pointerX = Math.max(-1, Math.min(1, nx));
    this.pointerY = Math.max(-1, Math.min(1, ny));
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
    const count = 34;
    this.motes = [];
    for (let i = 0; i < count; i++) {
      const tint = palette[i % palette.length];
      let shape: AmbientMote["shape"] = "spark";
      let vy = 10 + Math.random() * 18;
      let vx = -8 + Math.random() * 22;
      if (this.theme === "feathers") {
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
        size: shape === "feather" ? 6 + Math.random() * 6 : shape === "petal" ? 4.5 + Math.random() * 4 : 2 + Math.random() * 3,
        rot: Math.random() * Math.PI * 2,
        vrot: (Math.random() - 0.5) * 1.4,
        alpha: 0.35 + Math.random() * 0.55,
        phase: Math.random() * Math.PI * 2,
        tint,
        shape,
      });
    }
  }

  private stepAndRender(dt: number): void {
    const ctx = this.ctx;
    if (!ctx) return;
    const w = Math.max(320, this.canvas.parentElement?.clientWidth || window.innerWidth);
    const h = Math.max(200, this.canvas.parentElement?.clientHeight || window.innerHeight);
    ctx.clearRect(0, 0, w, h);

    // Subtle astrolabe celestial ring watermark on the `plasma` and `feathers` banners
    if (this.theme === "plasma" || this.theme === "feathers") {
      ctx.save();
      const cx = w * 0.68 + this.pointerX * 10;
      const cy = h * 0.44 + this.pointerY * 8;
      const r = Math.min(w, h) * 0.36;
      ctx.translate(cx, cy);
      ctx.rotate(this.elapsed * 0.06);
      ctx.strokeStyle = this.theme === "plasma" ? "rgba(192,132,252,0.14)" : "rgba(253,224,71,0.14)";
      ctx.lineWidth = 1.25;
      ctx.beginPath();
      ctx.arc(0, 0, r, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([6, 10]);
      ctx.beginPath();
      ctx.arc(0, 0, r * 0.82, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    for (const m of this.motes) {
      const sway = Math.sin(this.elapsed * 1.4 + m.phase) * 14;
      m.x += (m.vx + sway * 0.35 + this.pointerX * 8) * dt;
      m.y += (m.vy + this.pointerY * 4) * dt;
      m.rot += m.vrot * dt;

      if (m.x > w + 24) m.x = -20;
      if (m.x < -24) m.x = w + 20;
      if (m.y > h + 24) m.y = -20;
      if (m.y < -24) m.y = h + 20;

      const twinkle = 0.65 + 0.35 * Math.sin(this.elapsed * 2.6 + m.phase);
      ctx.save();
      ctx.translate(m.x, m.y);
      ctx.rotate(m.rot);
      ctx.globalAlpha = m.alpha * twinkle;
      ctx.fillStyle = m.tint;

      if (m.shape === "feather") {
        ctx.shadowColor = m.tint;
        ctx.shadowBlur = 10;
        ctx.beginPath();
        ctx.ellipse(0, 0, m.size * 1.45, m.size * 0.42, 0, 0, Math.PI * 2);
        ctx.fill();
      } else if (m.shape === "petal") {
        ctx.beginPath();
        ctx.moveTo(0, -m.size);
        ctx.quadraticCurveTo(m.size * 0.9, 0, 0, m.size);
        ctx.quadraticCurveTo(-m.size * 0.9, 0, 0, -m.size);
        ctx.fill();
      } else if (m.shape === "spark") {
        ctx.shadowColor = m.tint;
        ctx.shadowBlur = 8;
        const s = m.size * 1.3;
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
        ctx.shadowColor = m.tint;
        ctx.shadowBlur = 12;
        ctx.beginPath();
        ctx.arc(0, 0, m.size, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }
  }
}
