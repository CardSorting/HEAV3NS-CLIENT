/**
 * Bespoke Procedural Web Audio UI Foley Engine (`uiSfx.ts`).
 *
 * Gives HEAV3NS an unmistakable tactile, crystalline audio identity on every
 * click, window open/close, wardrobe swap, purchase/unlock, zone warp,
 * chat pop, dice roll, favorite ping, and photo shutter — with ZERO external
 * audio assets, instant offline playback, persisted mute/volume preferences,
 * and safe headless/Node no-op behavior.
 */

export type UiSfxCue =
  | "hover"
  | "click"
  | "open"
  | "close"
  | "equip"
  | "unequip"
  | "purchase"
  | "unlock"
  | "warp"
  | "chatPop"
  | "diceRoll"
  | "favorite"
  | "shutter";

export interface UiSfxPrefs {
  muted: boolean;
  volume: number;
}

const STORAGE_KEY = "heav3ns_sfx_prefs_v1";
const DEFAULT_VOLUME = 0.55;

function clamp01(v: number): number {
  if (!Number.isFinite(v)) return DEFAULT_VOLUME;
  return Math.max(0, Math.min(1, v));
}

export type FootstepSurface = "grass" | "stone" | "wood" | "sand" | "water";

export function getFootstepSurfaceForZone(zoneSlug: string): FootstepSurface {
  const norm = String(zoneSlug || "").toLowerCase().trim();
  if (norm.includes("ship") || (norm.includes("rest") && norm.startsWith("elder_"))) return "wood";
  if (norm.includes("hamel")) return "water";
  if (norm.includes("sander") || norm.includes("besma")) return "sand";
  if (norm.includes("ruben") || norm.startsWith("elder_")) return "grass";
  return "stone";
}

export class UiSfxPlayer {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private portalOsc: OscillatorNode | null = null;
  private portalSubOsc: OscillatorNode | null = null;
  private portalGain: GainNode | null = null;
  private lastStepAt = 0;
  private muted = false;
  private volume = DEFAULT_VOLUME;
  private lastHoverAt = 0;
  private unlocked = false;
  private disposed = false;

  constructor(loadPrefs = true) {
    if (loadPrefs) this.hydratePrefs();
  }

  public isMuted(): boolean {
    return this.muted;
  }

  public getVolume(): number {
    return this.volume;
  }

  public getPrefs(): UiSfxPrefs {
    return { muted: this.muted, volume: this.volume };
  }

  public setMuted(muted: boolean): void {
    this.muted = Boolean(muted);
    this.syncMasterGain();
    this.persistPrefs();
  }

  public toggleMute(): boolean {
    this.setMuted(!this.muted);
    return this.muted;
  }

  public setVolume(volume: number): void {
    this.volume = clamp01(volume);
    this.syncMasterGain();
    this.persistPrefs();
  }

  public unlock(): boolean {
    if (this.disposed) return false;
    const ctx = this.ensureContext();
    if (!ctx) return false;
    if (ctx.state === "suspended") {
      void ctx.resume().catch(() => {});
    }
    this.unlocked = true;
    return true;
  }

  public attachAutoUnlock(target: EventTarget = typeof window !== "undefined" ? window : ({} as EventTarget)): () => void {
    if (typeof target.addEventListener !== "function") return () => {};
    const onGesture = () => {
      this.unlock();
      target.removeEventListener("pointerdown", onGesture);
      target.removeEventListener("keydown", onGesture);
      target.removeEventListener("touchstart", onGesture);
    };
    target.addEventListener("pointerdown", onGesture, { passive: true });
    target.addEventListener("keydown", onGesture, { passive: true });
    target.addEventListener("touchstart", onGesture, { passive: true });
    return () => {
      target.removeEventListener("pointerdown", onGesture);
      target.removeEventListener("keydown", onGesture);
      target.removeEventListener("touchstart", onGesture);
    };
  }

  /** Plays a signature HEAV3NS celestial UI cue; returns `true` if scheduled on Web Audio. */
  public play(cue: UiSfxCue): boolean {
    if (this.disposed || this.muted || this.volume <= 0.001) return false;
    const ctx = this.ensureContext();
    const out = this.masterGain;
    if (!ctx || !out) return false;
    if (ctx.state === "suspended") {
      if (!this.unlocked) return false;
      void ctx.resume().catch(() => {});
    }

    const now = ctx.currentTime;
    if (cue === "hover") {
      if (now - this.lastHoverAt < 0.065) return false;
      this.lastHoverAt = now;
    }

    switch (cue) {
      case "hover":
        this.tone(ctx, out, now, 880, 1046.5, 0.045, "sine", 0.055);
        break;
      case "click":
        this.tone(ctx, out, now, 659.25, 987.77, 0.075, "triangle", 0.14);
        this.tone(ctx, out, now + 0.015, 1318.5, 1318.5, 0.06, "sine", 0.06);
        break;
      case "open":
        this.tone(ctx, out, now, 392.0, 523.25, 0.16, "triangle", 0.12);
        this.tone(ctx, out, now + 0.055, 587.33, 783.99, 0.22, "sine", 0.1);
        break;
      case "close":
        this.tone(ctx, out, now, 587.33, 392.0, 0.15, "triangle", 0.11);
        this.tone(ctx, out, now + 0.04, 440.0, 329.63, 0.16, "sine", 0.07);
        break;
      case "equip":
        this.tone(ctx, out, now, 523.25, 659.25, 0.11, "sine", 0.12);
        this.tone(ctx, out, now + 0.05, 783.99, 1046.5, 0.22, "triangle", 0.11);
        this.tone(ctx, out, now + 0.1, 1567.98, 2093.0, 0.24, "sine", 0.05);
        break;
      case "unequip":
        this.tone(ctx, out, now, 659.25, 440.0, 0.12, "sine", 0.09);
        break;
      case "purchase":
      case "unlock": {
        const arp = cue === "unlock" ? [523.25, 659.25, 783.99, 1046.5, 1318.5] : [587.33, 739.99, 880.0, 1174.66];
        arp.forEach((freq, i) => {
          this.tone(ctx, out, now + i * 0.055, freq, freq * 1.005, 0.34, "triangle", 0.11);
          this.tone(ctx, out, now + i * 0.055 + 0.01, freq * 2, freq * 2, 0.24, "sine", 0.04);
        });
        break;
      }
      case "warp":
        this.tone(ctx, out, now, 220, 659.25, 0.42, "sine", 0.14);
        this.tone(ctx, out, now + 0.06, 329.63, 987.77, 0.48, "triangle", 0.09);
        this.noiseSweep(ctx, out, now, 320, 2600, 0.46, 0.08);
        break;
      case "chatPop":
        this.tone(ctx, out, now, 520, 820, 0.065, "sine", 0.095);
        break;
      case "diceRoll":
        for (let i = 0; i < 4; i++) {
          const base = 360 + i * 95;
          this.tone(ctx, out, now + i * 0.045, base, base * 0.72, 0.042, "square", 0.055);
        }
        this.tone(ctx, out, now + 0.22, 783.99, 1174.66, 0.28, "sine", 0.11);
        break;
      case "favorite":
        this.tone(ctx, out, now, 698.46, 1046.5, 0.12, "sine", 0.12);
        this.tone(ctx, out, now + 0.07, 1046.5, 1396.91, 0.2, "triangle", 0.09);
        break;
      case "shutter":
        this.noiseSweep(ctx, out, now, 4200, 900, 0.06, 0.16);
        this.tone(ctx, out, now + 0.01, 1480, 720, 0.055, "triangle", 0.08);
        this.tone(ctx, out, now + 0.085, 1046.5, 1567.98, 0.16, "sine", 0.05);
        break;
    }
    return true;
  }

  /** Velocity-gated subtle procedural surface footstep cue (grass/stone/wood/sand/water). */
  public playFootstep(surface: FootstepSurface, running = false): boolean {
    if (this.disposed || this.muted || this.volume <= 0.001) return false;
    const ctx = this.ensureContext();
    const out = this.masterGain;
    if (!ctx || !out || ctx.state !== "running") return false;
    const cadence = running ? 0.24 : 0.38;
    const now = ctx.currentTime;
    if (now - this.lastStepAt < cadence) return false;
    this.lastStepAt = now;

    const jitter = 0.92 + Math.random() * 0.16;
    const amp = (running ? 0.045 : 0.03) * jitter;
    switch (surface) {
      case "grass":
        this.noiseSweep(ctx, out, now, 1800 * jitter, 900, 0.055, amp);
        break;
      case "sand":
        this.noiseSweep(ctx, out, now, 1200 * jitter, 520, 0.075, amp * 1.15);
        break;
      case "wood":
        this.tone(ctx, out, now, 165 * jitter, 88, 0.06, "triangle", amp * 1.6);
        break;
      case "water":
        this.noiseSweep(ctx, out, now, 2400 * jitter, 760, 0.08, amp * 1.05);
        this.tone(ctx, out, now + 0.01, 520 * jitter, 340, 0.05, "sine", amp * 0.45);
        break;
      case "stone":
      default:
        this.tone(ctx, out, now, 230 * jitter, 110, 0.045, "triangle", amp * 1.25);
        this.noiseSweep(ctx, out, now, 2600, 1200, 0.03, amp * 0.55);
        break;
    }
    return true;
  }

  /** Smoothly modulates a whisper-soft harmonic hum as the player approaches a Celestial Astrolabe gate. */
  public setPortalProximity(progress01: number): void {
    if (this.disposed || this.muted || this.volume <= 0.001 || !Number.isFinite(progress01)) {
      if (this.portalGain && this.ctx) {
        try {
          this.portalGain.gain.setTargetAtTime(0.0001, this.ctx.currentTime, 0.08);
        } catch {
          // Ignore ramp errors
        }
      }
      return;
    }
    const clamped = Math.max(0, Math.min(1, progress01));
    if (clamped <= 0.02 && !this.portalGain) return;
    const ctx = this.ensureContext();
    const out = this.masterGain;
    if (!ctx || !out || ctx.state !== "running") return;

    if (!this.portalGain || !this.portalOsc || !this.portalSubOsc) {
      const gain = ctx.createGain();
      gain.gain.value = 0.0001;
      const osc = ctx.createOscillator();
      osc.type = "sine";
      osc.frequency.value = 432;
      const sub = ctx.createOscillator();
      sub.type = "triangle";
      sub.frequency.value = 648;
      osc.connect(gain);
      sub.connect(gain);
      gain.connect(out);
      osc.start();
      sub.start();
      this.portalGain = gain;
      this.portalOsc = osc;
      this.portalSubOsc = sub;
    }

    const now = ctx.currentTime;
    const targetGain = clamped > 0.02 ? 0.008 + clamped * 0.032 : 0.0001;
    try {
      this.portalGain.gain.setTargetAtTime(targetGain, now, 0.09);
      this.portalOsc.frequency.setTargetAtTime(432 + clamped * 54, now, 0.12);
      this.portalSubOsc.frequency.setTargetAtTime(648 + clamped * 81, now, 0.12);
    } catch {
      // Ignore ramp errors
    }
  }

  public dispose(): void {
    this.disposed = true;
    try {
      this.portalOsc?.stop();
      this.portalSubOsc?.stop();
      this.portalGain?.disconnect();
      this.masterGain?.disconnect();
      if (this.ctx && this.ctx.state !== "closed") {
        void this.ctx.close().catch(() => {});
      }
    } catch {
      // Ignore teardown errors across browsers
    }
    this.portalOsc = null;
    this.portalSubOsc = null;
    this.portalGain = null;
    this.masterGain = null;
    this.ctx = null;
  }

  private ensureContext(): AudioContext | null {
    if (this.ctx) return this.ctx;
    if (typeof window === "undefined") return null;
    const AudioCtor =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtor) return null;
    try {
      this.ctx = new AudioCtor();
      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = this.muted ? 0 : this.volume;
      this.masterGain.connect(this.ctx.destination);
      return this.ctx;
    } catch {
      return null;
    }
  }

  private syncMasterGain(): void {
    if (!this.masterGain || !this.ctx) return;
    const target = this.muted ? 0 : this.volume;
    try {
      this.masterGain.gain.setTargetAtTime(target, this.ctx.currentTime, 0.015);
    } catch {
      this.masterGain.gain.value = target;
    }
  }

  private tone(
    ctx: AudioContext,
    out: GainNode,
    startTime: number,
    freqStart: number,
    freqEnd: number,
    duration: number,
    type: OscillatorType,
    peak: number
  ): void {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(Math.max(40, freqStart), startTime);
    osc.frequency.exponentialRampToValueAtTime(Math.max(40, freqEnd), startTime + duration);

    gain.gain.setValueAtTime(0.0001, startTime);
    gain.gain.linearRampToValueAtTime(peak, startTime + Math.min(0.012, duration * 0.25));
    gain.gain.exponentialRampToValueAtTime(0.0001, startTime + duration);

    osc.connect(gain);
    gain.connect(out);
    osc.start(startTime);
    osc.stop(startTime + duration + 0.02);
  }

  private noiseSweep(
    ctx: AudioContext,
    out: GainNode,
    startTime: number,
    filterStart: number,
    filterEnd: number,
    duration: number,
    peak: number
  ): void {
    const len = Math.max(128, Math.floor(ctx.sampleRate * duration));
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    const src = ctx.createBufferSource();
    src.buffer = buf;

    const filter = ctx.createBiquadFilter();
    filter.type = "bandpass";
    filter.Q.value = 1.6;
    filter.frequency.setValueAtTime(Math.max(80, filterStart), startTime);
    filter.frequency.exponentialRampToValueAtTime(Math.max(80, filterEnd), startTime + duration);

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, startTime);
    gain.gain.linearRampToValueAtTime(peak, startTime + duration * 0.18);
    gain.gain.exponentialRampToValueAtTime(0.0001, startTime + duration);

    src.connect(filter);
    filter.connect(gain);
    gain.connect(out);
    src.start(startTime);
    src.stop(startTime + duration + 0.02);
  }

  private hydratePrefs(): void {
    if (typeof localStorage === "undefined") return;
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return;
      const parsed = JSON.parse(raw) as Partial<UiSfxPrefs>;
      if (typeof parsed.muted === "boolean") this.muted = parsed.muted;
      if (typeof parsed.volume === "number") this.volume = clamp01(parsed.volume);
    } catch {
      // Ignore corrupt localStorage
    }
  }

  private persistPrefs(): void {
    if (typeof localStorage === "undefined") return;
    try {
      localStorage.setItem(
        STORAGE_KEY,
        JSON.stringify({ muted: this.muted, volume: Number(this.volume.toFixed(3)) })
      );
    } catch {
      // Ignore quota errors
    }
  }
}

export const ALL_UI_SFX_CUES: readonly UiSfxCue[] = Object.freeze([
  "hover",
  "click",
  "open",
  "close",
  "equip",
  "unequip",
  "purchase",
  "unlock",
  "warp",
  "chatPop",
  "diceRoll",
  "favorite",
  "shutter",
]);
