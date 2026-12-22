/**
 * Procedural Celestial Wish Audio Synthesizer (`audio/wishAudioSynth.ts`).
 *
 * Zero external audio files required — uses native Web Audio API to synthesize
 * studio-grade anime gacha ritual cues inspired by Genshin Impact, Honkai: Star Rail & Blue Archive:
 *   - `playBannerSwitch`: Soft glass-harp harmonic sweep when switching banners
 *   - `playDrawerToggle`: Subtle airy crystalline chime for drawer open/close
 *   - `playStarfall`: Ascending pentatonic celesta shimmer + airy comet sweep
 *   - `playSignStroke`: Real-time pitch-tracking crystalline ink chime while signing the wax seal
 *   - `playMiracleUpgrade`: Sub-bass impact + electric fracture -> golden supernova shatter!
 *   - `playStarStamp`: Escalating crystalline ping for each sequential ★ reveal in Act III
 *   - `playReveal`: Resonant Major-9th golden harp & bell fanfare (5★) / Amethyst triad (4★)
 *   - `playCardFlip`: Tactile holographic card-snap tick
 */

export class WishAudioSynth {
  private ctx: AudioContext | null = null;
  private muted = false;
  private volume = 0.55;
  private lastStrokeAt = 0;

  private ensureCtx(): AudioContext | null {
    if (this.muted || typeof window === "undefined") return null;
    if (!this.ctx) {
      const Ctor =
        window.AudioContext ??
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!Ctor) return null;
      this.ctx = new Ctor();
    }
    if (this.ctx.state === "suspended") {
      void this.ctx.resume().catch(() => undefined);
    }
    return this.ctx;
  }

  public setMuted(muted: boolean): void {
    this.muted = Boolean(muted);
  }

  public setVolume(v: number): void {
    this.volume = Math.max(0, Math.min(1, v));
  }

  private tone(
    ctx: AudioContext,
    freq: number,
    startOffset: number,
    duration: number,
    gainPeak: number,
    type: OscillatorType = "triangle",
    detuneCents = 0
  ): void {
    const t0 = ctx.currentTime + startOffset;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t0);
    if (detuneCents) osc.detune.setValueAtTime(detuneCents, t0);

    gain.gain.setValueAtTime(0.0001, t0);
    gain.gain.exponentialRampToValueAtTime(Math.max(0.0002, gainPeak * this.volume), t0 + 0.016);
    gain.gain.exponentialRampToValueAtTime(0.0001, t0 + duration);

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(t0);
    osc.stop(t0 + duration + 0.03);
  }

  /** Silky celesta triad when switching between Wish Banners. */
  public playBannerSwitch(): void {
    const ctx = this.ensureCtx();
    if (!ctx) return;
    [587.33, 880.0, 1174.66].forEach((f, idx) => {
      this.tone(ctx, f, idx * 0.032, 0.28, 0.065, "sine", idx * 3);
    });
  }

  /** Airy chime when opening or dismissing a Wish Hall drawer. */
  public playDrawerToggle(open: boolean): void {
    const ctx = this.ensureCtx();
    if (!ctx) return;
    const notes = open ? [523.25, 783.99] : [783.99, 523.25];
    notes.forEach((f, idx) => {
      this.tone(ctx, f, idx * 0.035, 0.2, 0.06, "triangle");
    });
  }

  /** Act I Mystery Starfall: Identical mystical celesta descent for ALL pulls (ZERO early rarity spoiler!). */
  public playStarfallMystery(): void {
    const ctx = this.ensureCtx();
    if (!ctx) return;
    const scale = [392.0, 493.88, 587.33, 739.99, 880.0];
    scale.forEach((f, idx) => {
      this.tone(ctx, f, idx * 0.095, 0.76, 0.13, "sine");
      this.tone(ctx, f * 2, idx * 0.095 + 0.015, 0.45, 0.045, "triangle", 3);
    });
  }

  /** Delayed Rarity Ignition Chord as the levitating mystery card reveals its destiny tier! */
  public playTierIgnition(tier: 1 | 2 | 3 | 4 | 5): void {
    const ctx = this.ensureCtx();
    if (!ctx) return;
    if (tier === 5) {
      this.tone(ctx, 130.81, 0, 0.85, 0.22, "sine");
      [523.25, 659.25, 783.99, 1046.5, 1318.51, 1567.98].forEach((f, i) => {
        this.tone(ctx, f, i * 0.032, 1.35, 0.16, "triangle", i * 2);
      });
    } else if (tier === 4) {
      this.tone(ctx, 164.81, 0, 0.55, 0.16, "sine");
      [440, 554.37, 659.25, 880, 1108.73].forEach((f, i) => {
        this.tone(ctx, f, i * 0.035, 0.82, 0.13, "triangle");
      });
    } else {
      [523.25, 659.25, 783.99].forEach((f, i) => {
        this.tone(ctx, f, i * 0.035, 0.48, 0.11, "sine");
      });
    }
  }

  /** Act I: Comet launch & ascending cosmic harp sweep. */
  public playStarfall(rarity: 1 | 2 | 3 | 4 | 5): void {
    const ctx = this.ensureCtx();
    if (!ctx) return;
    const scale =
      rarity === 5
        ? [523.25, 659.25, 783.99, 987.77, 1174.66, 1567.98]
        : rarity === 4
          ? [440, 523.25, 659.25, 783.99, 1046.5]
          : [392, 493.88, 587.33, 783.99];
    scale.forEach((f, idx) => {
      this.tone(ctx, f, idx * 0.085, 0.78, 0.14, "sine");
      this.tone(ctx, f * 2, idx * 0.085 + 0.015, 0.48, 0.05, "triangle", 4);
    });
  }

  /** Act II: Real-time pitch-tracked crystalline ink chime while swiping/signing the wax seal. */
  public playSignStroke(progress01: number): void {
    const now = typeof performance !== "undefined" ? performance.now() : Date.now();
    if (now - this.lastStrokeAt < 60) return;
    this.lastStrokeAt = now;
    const ctx = this.ensureCtx();
    if (!ctx) return;
    const clamped = Math.max(0, Math.min(1, progress01));
    const pentatonic = [523.25, 587.33, 659.25, 783.99, 880, 1046.5, 1174.66, 1318.51];
    const freq = pentatonic[Math.min(pentatonic.length - 1, Math.floor(clamped * pentatonic.length))];
    this.tone(ctx, freq, 0, 0.24, 0.12, "sine");
    this.tone(ctx, freq * 1.5, 0.01, 0.16, 0.04, "triangle");
  }

  /** Act II Suspense Hold: Rising crystalline tension shimmer leading into a breathless hush before shatter! */
  public playSuspenseRiser(rarity: 1 | 2 | 3 | 4 | 5): void {
    const ctx = this.ensureCtx();
    if (!ctx) return;
    const t0 = ctx.currentTime;
    const osc = ctx.createOscillator();
    const osc2 = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = "sine";
    osc2.type = "triangle";
    const startFreq = rarity === 5 ? 440 : 392;
    const endFreq = rarity === 5 ? 1760 : rarity === 4 ? 1318.51 : 1046.5;
    osc.frequency.setValueAtTime(startFreq, t0);
    osc.frequency.exponentialRampToValueAtTime(endFreq, t0 + 0.29);
    osc2.frequency.setValueAtTime(startFreq * 1.5, t0);
    osc2.frequency.exponentialRampToValueAtTime(endFreq * 1.5, t0 + 0.29);

    gain.gain.setValueAtTime(0.0001, t0);
    gain.gain.exponentialRampToValueAtTime(0.14 * this.volume, t0 + 0.24);
    // Breathless hush right before impact at 0.31s
    gain.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.31);

    osc.connect(gain);
    osc2.connect(gain);
    gain.connect(ctx.destination);
    osc.start(t0);
    osc2.start(t0);
    osc.stop(t0 + 0.33);
    osc2.stop(t0 + 0.33);
  }

  /** Act II Unseal: Crisp wax-seal snap + rising crystalline shimmer as the invitation flap opens! */
  public playWaxBreak(rarity: 1 | 2 | 3 | 4 | 5): void {
    const ctx = this.ensureCtx();
    if (!ctx) return;
    // Tactile snap transient + resonant low warmth
    this.tone(ctx, 1480, 0, 0.075, 0.18, "sawtooth");
    this.tone(ctx, 196.0, 0.02, 0.42, 0.16, "sine");
    const bloom =
      rarity === 5
        ? [523.25, 659.25, 783.99, 1046.5, 1318.51, 1567.98]
        : rarity === 4
          ? [440, 554.37, 659.25, 880, 1108.73]
          : [392, 493.88, 587.33, 783.99];
    bloom.forEach((f, i) => {
      this.tone(ctx, f, 0.08 + i * 0.048, 0.85, 0.13, "triangle", i * 2);
      this.tone(ctx, f * 2, 0.095 + i * 0.048, 0.5, 0.04, "sine");
    });
  }

  /** Act II Miracle Fakeout: Electric starlight fracture -> sub-bass boom -> golden supernova shatter! */
  public playMiracleUpgrade(): void {
    const ctx = this.ensureCtx();
    if (!ctx) return;
    // Electric crackle spark + sub-bass drop
    this.tone(ctx, 1760, 0, 0.12, 0.16, "sawtooth");
    this.tone(ctx, 2349.32, 0.05, 0.14, 0.14, "sine");
    this.tone(ctx, 98.0, 0.18, 0.75, 0.24, "sine");
    const burst = [523.25, 659.25, 783.99, 987.77, 1174.66, 1318.51, 1567.98, 2093.0];
    burst.forEach((f, i) => {
      this.tone(ctx, f, 0.2 + i * 0.042, 1.25, 0.17, "triangle");
      this.tone(ctx, f * 0.5, 0.2 + i * 0.042, 0.95, 0.08, "sine");
    });
  }

  /** Act III: Escalating crystalline ping for each sequential star stamp (★ ★ ★ ★ ★). */
  public playStarStamp(index: number, rarity: 1 | 2 | 3 | 4 | 5): void {
    const ctx = this.ensureCtx();
    if (!ctx) return;
    const base = rarity === 5 ? 783.99 : rarity === 4 ? 659.25 : 523.25;
    const ratio = [1, 1.122, 1.26, 1.498, 1.682][Math.min(4, Math.max(0, index))];
    this.tone(ctx, base * ratio, 0, 0.26, 0.09, "sine", index * 3);
    this.tone(ctx, base * ratio * 2, 0.01, 0.15, 0.035, "triangle");
  }

  /** Act III: Rarity reveal chord (5★ Super Rare / 4★ IB Rare / 3★ Rare Costume / 2★ Equip / 1★ Relic). */
  public playReveal(rarity: 1 | 2 | 3 | 4 | 5): void {
    const ctx = this.ensureCtx();
    if (!ctx) return;
    if (rarity === 5) {
      this.tone(ctx, 130.81, 0, 0.9, 0.16, "sine");
      const chord = [261.63, 392.0, 493.88, 587.33, 659.25, 783.99, 1046.5, 1318.51];
      chord.forEach((f, i) => {
        this.tone(ctx, f, i * 0.03, 1.5, 0.16, i % 2 === 0 ? "triangle" : "sine", i * 2);
      });
    } else if (rarity === 4) {
      [440, 554.37, 659.25, 880].forEach((f, i) => {
        this.tone(ctx, f, i * 0.038, 0.9, 0.14, "triangle");
      });
    } else {
      [523.25, 659.25, 783.99].forEach((f, i) => {
        this.tone(ctx, f, i * 0.032, 0.45, 0.1, "sine");
      });
    }
  }

  /** Act IV: Crisp holographic card snap on 10-pull spread reveal. */
  public playCardFlip(rarity: 1 | 2 | 3 | 4 | 5): void {
    const ctx = this.ensureCtx();
    if (!ctx) return;
    const freq = rarity === 5 ? 1174.66 : rarity === 4 ? 880 : rarity === 3 ? 659.25 : 523.25;
    this.tone(ctx, freq, 0, 0.14, 0.09, "sine");
  }

  /** Shattering collected Stars/Crystals/Stones into Astrals & Lumen Shards to forge new Wishes! */
  public playCrystalShatter(): void {
    const ctx = this.ensureCtx();
    if (!ctx) return;
    this.tone(ctx, 1396.91, 0, 0.09, 0.14, "sawtooth");
    [880, 1174.66, 1567.98, 2093.0].forEach((f, i) => {
      this.tone(ctx, f, 0.03 + i * 0.04, 0.36, 0.11, "triangle", i * 3);
    });
  }

  public dispose(): void {
    if (this.ctx) {
      void this.ctx.close().catch(() => undefined);
      this.ctx = null;
    }
  }
}
