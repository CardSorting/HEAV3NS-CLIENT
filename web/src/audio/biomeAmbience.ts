/**
 * Per-Biome Procedural Ambient Soundscape Engine (`biomeAmbience.ts`).
 *
 * Layers gentle, non-fatiguing Web Audio environmental beds underneath the
 * Lyria 4 BGM across all 17 restored worlds, Sanctuary Lobby, and Story Rooms:
 *   - Zero external MP3 bloat, instant offline synthesis, smooth transitions.
 *   - Graceful headless/Node no-op when `AudioContext` is unavailable.
 *   - Persisted prefs (`heav3ns_ambience_prefs_v1`), visibility pause/resume,
 *     and leak-free `dispose()`.
 */
import { getWorldDisplayIdentity } from "../branding/brandIdentity.ts";

export type AmbienceBiomeId =
  | "forest_breeze"
  | "canyon_wind"
  | "sky_citadel"
  | "highland_mist"
  | "capital_plaza"
  | "ocean_voyage"
  | "water_capital"
  | "desert_oasis"
  | "hearth_sanctuary";

export interface AmbienceBiomeSpec {
  id: AmbienceBiomeId;
  label: string;
  noiseCutoffHz: number;
  noiseQ: number;
  noiseGain: number;
  lfoHz: number;
  lfoDepthHz: number;
  shimmerHz: number | null;
  shimmerGain: number;
  chimeNotesHz: readonly number[];
  chimeIntervalMs: number;
}

export const BIOME_AMBIENCE_SPECS: Readonly<Record<AmbienceBiomeId, AmbienceBiomeSpec>> = Object.freeze({
  forest_breeze: {
    id: "forest_breeze",
    label: "Forest Breeze & Chimes",
    noiseCutoffHz: 520,
    noiseQ: 0.7,
    noiseGain: 0.055,
    lfoHz: 0.11,
    lfoDepthHz: 180,
    shimmerHz: null,
    shimmerGain: 0,
    chimeNotesHz: [1046.5, 1318.5, 1567.98],
    chimeIntervalMs: 5200,
  },
  canyon_wind: {
    id: "canyon_wind",
    label: "Warm Canyon Draft",
    noiseCutoffHz: 340,
    noiseQ: 1.4,
    noiseGain: 0.068,
    lfoHz: 0.085,
    lfoDepthHz: 140,
    shimmerHz: 146.83,
    shimmerGain: 0.008,
    chimeNotesHz: [587.33, 880.0],
    chimeIntervalMs: 7400,
  },
  sky_citadel: {
    id: "sky_citadel",
    label: "Skyward Crystal Air",
    noiseCutoffHz: 820,
    noiseQ: 1.2,
    noiseGain: 0.042,
    lfoHz: 0.14,
    lfoDepthHz: 260,
    shimmerHz: 261.63,
    shimmerGain: 0.012,
    chimeNotesHz: [1174.66, 1567.98, 2093.0],
    chimeIntervalMs: 4600,
  },
  highland_mist: {
    id: "highland_mist",
    label: "Highland Mist & Bells",
    noiseCutoffHz: 460,
    noiseQ: 1.6,
    noiseGain: 0.052,
    lfoHz: 0.09,
    lfoDepthHz: 190,
    shimmerHz: 196.0,
    shimmerGain: 0.009,
    chimeNotesHz: [783.99, 1046.5, 1396.91],
    chimeIntervalMs: 6200,
  },
  capital_plaza: {
    id: "capital_plaza",
    label: "Golden Plaza Breeze",
    noiseCutoffHz: 600,
    noiseQ: 0.8,
    noiseGain: 0.045,
    lfoHz: 0.12,
    lfoDepthHz: 160,
    shimmerHz: null,
    shimmerGain: 0,
    chimeNotesHz: [880.0, 1108.73, 1318.5],
    chimeIntervalMs: 6800,
  },
  ocean_voyage: {
    id: "ocean_voyage",
    label: "Ocean Waves & Wind",
    noiseCutoffHz: 680,
    noiseQ: 0.65,
    noiseGain: 0.095,
    lfoHz: 0.16,
    lfoDepthHz: 320,
    shimmerHz: null,
    shimmerGain: 0,
    chimeNotesHz: [523.25, 783.99],
    chimeIntervalMs: 8800,
  },
  water_capital: {
    id: "water_capital",
    label: "Crystal Fountains",
    noiseCutoffHz: 1180,
    noiseQ: 0.9,
    noiseGain: 0.068,
    lfoHz: 0.22,
    lfoDepthHz: 280,
    shimmerHz: 220.0,
    shimmerGain: 0.008,
    chimeNotesHz: [1318.5, 1567.98, 1975.53],
    chimeIntervalMs: 5600,
  },
  desert_oasis: {
    id: "desert_oasis",
    label: "Oasis Wind & Shimmer",
    noiseCutoffHz: 420,
    noiseQ: 1.5,
    noiseGain: 0.058,
    lfoHz: 0.075,
    lfoDepthHz: 150,
    shimmerHz: 164.81,
    shimmerGain: 0.007,
    chimeNotesHz: [659.25, 987.77],
    chimeIntervalMs: 7600,
  },
  hearth_sanctuary: {
    id: "hearth_sanctuary",
    label: "Sanctuary Air & Warmth",
    noiseCutoffHz: 290,
    noiseQ: 1.1,
    noiseGain: 0.044,
    lfoHz: 0.08,
    lfoDepthHz: 95,
    shimmerHz: 174.61,
    shimmerGain: 0.011,
    chimeNotesHz: [698.46, 1046.5, 1318.5],
    chimeIntervalMs: 6500,
  },
});

export function resolveAmbienceForZone(zoneKey: string): AmbienceBiomeId {
  const norm = String(zoneKey || "").toLowerCase().trim();
  if (!norm || norm === "lobby" || norm === "sanctuary" || norm === "guild_hall") {
    return "hearth_sanctuary";
  }
  const identity = getWorldDisplayIdentity(norm);
  if (identity) return identity.ambienceId;
  if (norm.includes("ship") || norm.includes("ocean") || norm.includes("voyage")) return "ocean_voyage";
  if (norm.includes("hamel") || norm.includes("water") || norm.includes("tide")) return "water_capital";
  if (norm.includes("sander") || norm.includes("oasis") || norm.includes("desert")) return "desert_oasis";
  if (norm.includes("altera") || norm.includes("citadel") || norm.includes("sky")) return "sky_citadel";
  if (norm.includes("besma") || norm.includes("bethma") || norm.includes("canyon")) return "canyon_wind";
  if (norm.includes("feita") || norm.includes("highland") || norm.includes("starfall")) return "highland_mist";
  if (norm.includes("velder") || norm.includes("capital") || norm.includes("solstice")) return "capital_plaza";
  return "forest_breeze";
}

const STORAGE_KEY = "heav3ns_ambience_prefs_v1";
const DEFAULT_VOLUME = 0.55;

function clamp01(v: number): number {
  if (!Number.isFinite(v)) return DEFAULT_VOLUME;
  return Math.max(0, Math.min(1, v));
}

export class BiomeAmbiencePlayer {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private bedGain: GainNode | null = null;
  private noiseNode: AudioBufferSourceNode | null = null;
  private filterNode: BiquadFilterNode | null = null;
  private lfoNode: OscillatorNode | null = null;
  private lfoGain: GainNode | null = null;
  private shimmerOsc: OscillatorNode | null = null;
  private shimmerGainNode: GainNode | null = null;
  private chimeTimer: ReturnType<typeof setInterval> | null = null;

  private activeBiome: AmbienceBiomeId = "hearth_sanctuary";
  private muted = false;
  private volume = DEFAULT_VOLUME;
  private pausedByVisibility = false;
  private disposed = false;

  constructor(loadPrefs = true) {
    if (loadPrefs) this.hydratePrefs();
  }

  public getActiveBiome(): AmbienceBiomeId {
    return this.activeBiome;
  }

  public isMuted(): boolean {
    return this.muted;
  }

  public getVolume(): number {
    return this.volume;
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

  public setZone(zoneKey: string): AmbienceBiomeId {
    const biome = resolveAmbienceForZone(zoneKey);
    this.setBiome(biome);
    return biome;
  }

  public setBiome(biome: AmbienceBiomeId): void {
    if (this.disposed) return;
    this.activeBiome = biome;
    if (!this.ctx || !this.filterNode || !this.bedGain || !this.lfoNode || !this.lfoGain) return;
    this.applyBiomeSpec(BIOME_AMBIENCE_SPECS[biome]);
  }

  public unlockAndStart(zoneKey?: string): boolean {
    if (this.disposed) return false;
    if (zoneKey) this.activeBiome = resolveAmbienceForZone(zoneKey);
    const ctx = this.ensureGraph();
    if (!ctx) return false;
    if (ctx.state === "suspended" && !this.pausedByVisibility) {
      void ctx.resume().catch(() => {});
    }
    this.applyBiomeSpec(BIOME_AMBIENCE_SPECS[this.activeBiome]);
    return true;
  }

  public attachVisibilityHandler(): () => void {
    if (typeof document === "undefined") return () => {};
    const onVis = () => {
      this.pausedByVisibility = document.hidden;
      this.syncMasterGain();
    };
    document.addEventListener("visibilitychange", onVis);
    return () => document.removeEventListener("visibilitychange", onVis);
  }

  public dispose(): void {
    this.disposed = true;
    if (this.chimeTimer) {
      clearInterval(this.chimeTimer);
      this.chimeTimer = null;
    }
    try {
      this.noiseNode?.stop();
      this.lfoNode?.stop();
      this.shimmerOsc?.stop();
      this.masterGain?.disconnect();
      if (this.ctx && this.ctx.state !== "closed") {
        void this.ctx.close().catch(() => {});
      }
    } catch {
      // Ignore teardown errors
    }
    this.ctx = null;
    this.masterGain = null;
    this.bedGain = null;
    this.noiseNode = null;
    this.filterNode = null;
    this.lfoNode = null;
    this.lfoGain = null;
    this.shimmerOsc = null;
    this.shimmerGainNode = null;
  }

  private ensureGraph(): AudioContext | null {
    if (this.ctx) return this.ctx;
    if (typeof window === "undefined") return null;
    const AudioCtor =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtor) return null;
    try {
      const ctx = new AudioCtor();
      const master = ctx.createGain();
      master.gain.value = this.muted || this.pausedByVisibility ? 0 : this.volume;
      master.connect(ctx.destination);

      // Build seamless 4-second looping pink-ish noise buffer for soft wind/water/hearth
      const sampleCount = Math.floor(ctx.sampleRate * 4);
      const buf = ctx.createBuffer(1, sampleCount, ctx.sampleRate);
      const out = buf.getChannelData(0);
      let b0 = 0, b1 = 0, b2 = 0;
      for (let i = 0; i < sampleCount; i++) {
        const w = Math.random() * 2 - 1;
        b0 = 0.997 * b0 + w * 0.029;
        b1 = 0.985 * b1 + w * 0.032;
        b2 = 0.950 * b2 + w * 0.048;
        out[i] = Math.max(-1, Math.min(1, (b0 + b1 + b2 + w * 0.1) * 0.9));
      }

      const noise = ctx.createBufferSource();
      noise.buffer = buf;
      noise.loop = true;

      const filter = ctx.createBiquadFilter();
      filter.type = "lowpass";
      filter.frequency.value = 500;
      filter.Q.value = 0.8;

      const lfo = ctx.createOscillator();
      lfo.type = "sine";
      lfo.frequency.value = 0.1;
      const lfoGain = ctx.createGain();
      lfoGain.gain.value = 150;
      lfo.connect(lfoGain);
      lfoGain.connect(filter.frequency);

      const bedGain = ctx.createGain();
      bedGain.gain.value = 0.0001;

      const shimmerOsc = ctx.createOscillator();
      shimmerOsc.type = "sine";
      shimmerOsc.frequency.value = 174.61;
      const shimmerGain = ctx.createGain();
      shimmerGain.gain.value = 0.0001;

      noise.connect(filter);
      filter.connect(bedGain);
      bedGain.connect(master);

      shimmerOsc.connect(shimmerGain);
      shimmerGain.connect(master);

      noise.start();
      lfo.start();
      shimmerOsc.start();

      this.ctx = ctx;
      this.masterGain = master;
      this.noiseNode = noise;
      this.filterNode = filter;
      this.lfoNode = lfo;
      this.lfoGain = lfoGain;
      this.bedGain = bedGain;
      this.shimmerOsc = shimmerOsc;
      this.shimmerGainNode = shimmerGain;
      return ctx;
    } catch {
      return null;
    }
  }

  private applyBiomeSpec(spec: AmbienceBiomeSpec): void {
    const ctx = this.ctx;
    if (!ctx || !this.filterNode || !this.bedGain || !this.lfoNode || !this.lfoGain || !this.shimmerOsc || !this.shimmerGainNode) return;
    const now = ctx.currentTime;
    try {
      this.filterNode.frequency.setTargetAtTime(spec.noiseCutoffHz, now, 0.55);
      this.filterNode.Q.setTargetAtTime(spec.noiseQ, now, 0.45);
      this.bedGain.gain.setTargetAtTime(spec.noiseGain, now, 0.65);
      this.lfoNode.frequency.setTargetAtTime(spec.lfoHz, now, 0.45);
      this.lfoGain.gain.setTargetAtTime(spec.lfoDepthHz, now, 0.45);
      if (spec.shimmerHz) {
        this.shimmerOsc.frequency.setTargetAtTime(spec.shimmerHz, now, 0.5);
        this.shimmerGainNode.gain.setTargetAtTime(spec.shimmerGain, now, 0.7);
      } else {
        this.shimmerGainNode.gain.setTargetAtTime(0.0001, now, 0.5);
      }
    } catch {
      // Ignore Web Audio scheduling errors
    }

    if (this.chimeTimer) clearInterval(this.chimeTimer);
    this.chimeTimer = setInterval(() => this.triggerAmbientChime(), spec.chimeIntervalMs);
  }

  private triggerAmbientChime(): void {
    if (this.disposed || this.muted || this.pausedByVisibility || !this.ctx || !this.masterGain) return;
    if (this.ctx.state !== "running") return;
    const spec = BIOME_AMBIENCE_SPECS[this.activeBiome];
    if (!spec.chimeNotesHz.length) return;
    const freq = spec.chimeNotesHz[Math.floor(Math.random() * spec.chimeNotesHz.length)];
    const now = this.ctx.currentTime;
    try {
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = "sine";
      osc.frequency.setValueAtTime(freq, now);
      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.linearRampToValueAtTime(0.018, now + 0.08);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 2.2);
      osc.connect(gain);
      gain.connect(this.masterGain);
      osc.start(now);
      osc.stop(now + 2.3);
    } catch {
      // Ignore transient scheduling error
    }
  }

  private syncMasterGain(): void {
    if (!this.masterGain || !this.ctx) return;
    const target = this.muted || this.pausedByVisibility ? 0 : this.volume;
    try {
      this.masterGain.gain.setTargetAtTime(target, this.ctx.currentTime, 0.12);
    } catch {
      this.masterGain.gain.value = target;
    }
  }

  private hydratePrefs(): void {
    if (typeof localStorage === "undefined") return;
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return;
      const parsed = JSON.parse(raw) as { muted?: boolean; volume?: number };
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
