/**
 * Procedural Celestial Wish Audio Synthesizer (`audio/wishAudioSynth.ts`).
 *
 * Zero external audio files required — uses native Web Audio API to synthesize
 * studio-grade anime gacha ritual cues inspired by Genshin Impact & Blue Archive:
 *   - `starfall`: Ascending pentatonic celesta shimmer + airy comet tail sweep
 *   - `signStroke`: Real-time pitch-tracking crystalline chime as the player signs the Astral Seal
 *   - `miracleCrack`: Breathless hush -> electric starlight fracture -> prismatic shatter!
 *   - `reveal5`: Resonant Major-9th golden harp & bell fanfare
 *   - `reveal4`: Luminous Amethyst bell triad
 *   - `reveal3`: Crisp sapphire chime
 *   - `cardFlip`: Tactile holographic card-snap tick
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
    gain.gain.exponentialRampToValueAtTime(Math.max(0.0002, gainPeak * this.volume), t0 + 0.018);
    gain.gain.exponentialRampToValueAtTime(0.0001, t0 + duration);

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(t0);
    osc.stop(t0 + duration + 0.03);
  }

  /** Act I: Comet launch & ascending cosmic harp sweep. */
  public playStarfall(rarity: 2 | 3 | 4 | 5): void {
    const ctx = this.ensureCtx();
    if (!ctx) return;
    const scale =
      rarity === 5
        ? [523.25, 659.25, 783.99, 987.77, 1174.66, 1567.98]
        : rarity === 4
          ? [440, 523.25, 659.25, 783.99, 1046.5]
          : [392, 493.88, 587.33, 783.99];
    scale.forEach((f, idx) => {
      this.tone(ctx, f, idx * 0.09, 0.72, 0.14, "sine");
      this.tone(ctx, f * 2, idx * 0.09 + 0.015, 0.45, 0.05, "triangle", 4);
    });
  }

  /** Act II: Real-time pitch-tracked crystalline ink chime while swiping/signing the wax seal. */
  public playSignStroke(progress01: number): void {
    const now = typeof performance !== "undefined" ? performance.now() : Date.now();
    if (now - this.lastStrokeAt < 65) return;
    this.lastStrokeAt = now;
    const ctx = this.ensureCtx();
    if (!ctx) return;
    const clamped = Math.max(0, Math.min(1, progress01));
    const pentatonic = [523.25, 587.33, 659.25, 783.99, 880, 1046.5, 1174.66, 1318.51];
    const freq = pentatonic[Math.min(pentatonic.length - 1, Math.floor(clamped * pentatonic.length))];
    this.tone(ctx, freq, 0, 0.24, 0.12, "sine");
    this.tone(ctx, freq * 1.5, 0.01, 0.16, 0.04, "triangle");
  }

  /** Act II Miracle Fakeout: Electric starlight fracture -> golden supernova shatter! */
  public playMiracleUpgrade(): void {
    const ctx = this.ensureCtx();
    if (!ctx) return;
    // Brief crackle spark then soaring golden arpeggio after 180ms hush
    this.tone(ctx, 1760, 0, 0.12, 0.16, "sawtooth");
    this.tone(ctx, 2349.32, 0.05, 0.14, 0.14, "sine");
    const burst = [523.25, 659.25, 783.99, 987.77, 1174.66, 1318.51, 1567.98, 2093.0];
    burst.forEach((f, i) => {
      this.tone(ctx, f, 0.2 + i * 0.045, 1.15, 0.17, "triangle");
      this.tone(ctx, f * 0.5, 0.2 + i * 0.045, 0.9, 0.08, "sine");
    });
  }

  /** Act III: Rarity reveal chord (5★ Super Rare / 4★ IB Rare / 3★ Rare Costume / 2★ Common Equip). */
  public playReveal(rarity: 2 | 3 | 4 | 5): void {
    const ctx = this.ensureCtx();
    if (!ctx) return;
    if (rarity === 5) {
      const chord = [261.63, 392.0, 493.88, 587.33, 659.25, 783.99, 1046.5, 1318.51];
      chord.forEach((f, i) => {
        this.tone(ctx, f, i * 0.032, 1.45, 0.16, i % 2 === 0 ? "triangle" : "sine", i * 2);
      });
    } else if (rarity === 4) {
      [440, 554.37, 659.25, 880].forEach((f, i) => {
        this.tone(ctx, f, i * 0.04, 0.85, 0.14, "triangle");
      });
    } else {
      [523.25, 659.25, 783.99].forEach((f, i) => {
        this.tone(ctx, f, i * 0.035, 0.45, 0.1, "sine");
      });
    }
  }

  /** Act IV: Crisp card snap on 10-pull spread reveal. */
  public playCardFlip(rarity: 2 | 3 | 4 | 5): void {
    const ctx = this.ensureCtx();
    if (!ctx) return;
    const freq = rarity === 5 ? 1174.66 : rarity === 4 ? 880 : 659.25;
    this.tone(ctx, freq, 0, 0.14, 0.09, "sine");
  }

  public dispose(): void {
    if (this.ctx) {
      void this.ctx.close().catch(() => undefined);
      this.ctx = null;
    }
  }
}
