/**
 * Crossfading Town, Zone & Sanctuary Background Music Engine (`WorldBgmPlayer`).
 *
 * Powers original Lyria 4 instrumental BGM tracks (`/audio/bgm/*.mp3`) across
 * all 17 restored worlds, Character Sanctuary Lobby, and Story Room stages:
 *   - Deterministic zone -> track resolution (town + paired rest area share one
 *     seamless track so walking across gates never restarts the melody).
 *   - Smooth dual-deck crossfading (`1400ms`) with zero leaked Audio elements.
 *   - Automatic first-gesture browser autoplay unlock (`pointerdown`/`keydown`/`touchstart`).
 *   - Tab visibility auto-pause/resume and persisted mute/volume preferences.
 */

import { resolveCdnAssetUrl } from "../net/cdnAssetUrl.ts";

export type BgmTrackId =
  | "ruben_village"
  | "elder_village"
  | "besma_village"
  | "altera_village"
  | "feita_village"
  | "velder_village"
  | "velder_ship_to_hamel"
  | "hamel_village"
  | "sander_village"
  | "guild_hall"
  | "lobby_sanctuary"
  | "title_theme";

export interface BgmTrackSpec {
  id: BgmTrackId;
  title: string;
  url: string;
  /** Subtle per-track loudness trim (`0.7..1.0`) for balanced perceived volume across biomes. */
  gainTrim: number;
}

export interface BgmSnapshot {
  trackId: BgmTrackId | null;
  trackTitle: string;
  zoneKey: string;
  customUrl?: string | null;
  playing: boolean;
  muted: boolean;
  volume: number;
  awaitingGesture: boolean;
  locked?: boolean;
  error?: string | null;
}

export interface BgmAudioDeck {
  src: string;
  loop: boolean;
  preload: string;
  volume: number;
  paused: boolean;
  play(): Promise<void>;
  pause(): void;
}

const PREFS_STORAGE_KEY = "heav3ns_bgm_prefs_v1";
const DEFAULT_VOLUME = 0.42;
const DEFAULT_CROSSFADE_MS = 2400;
const RESUME_FADE_MS = 420;
const READY_GATE_MAX_WAIT_MS = 600;

/**
 * Equal-power quarter-wave trigonometric crossfade gains (`outGain² + inGain² === 1`).
 * Eliminates the -3 dB loudness dip common to linear/smoothstep amplitude fades.
 */
export function computeEqualPowerGains(progress01: number): { outGain: number; inGain: number } {
  const t = Math.max(0, Math.min(1, Number.isFinite(progress01) ? progress01 : 0));
  const angle = t * Math.PI * 0.5;
  return {
    outGain: Math.cos(angle),
    inGain: Math.sin(angle),
  };
}

export const WORLD_BGM_TRACKS: Readonly<Record<BgmTrackId, BgmTrackSpec>> = Object.freeze({
  ruben_village: {
    id: "ruben_village",
    title: "Ruben Village",
    url: "/audio/bgm/ruben_village.mp3",
    gainTrim: 0.96,
  },
  elder_village: {
    id: "elder_village",
    title: "Elder Village",
    url: "/audio/bgm/elder_village.mp3",
    gainTrim: 0.96,
  },
  besma_village: {
    id: "besma_village",
    title: "Bethma Canyon",
    url: "/audio/bgm/besma_village.mp3",
    gainTrim: 0.94,
  },
  altera_village: {
    id: "altera_village",
    title: "Altera Sky Citadel",
    url: "/audio/bgm/altera_village.mp3",
    gainTrim: 0.94,
  },
  feita_village: {
    id: "feita_village",
    title: "Feita Highlands",
    url: "/audio/bgm/feita_village.mp3",
    gainTrim: 0.95,
  },
  velder_village: {
    id: "velder_village",
    title: "Velder Capital",
    url: "/audio/bgm/velder_village.mp3",
    gainTrim: 0.92,
  },
  velder_ship_to_hamel: {
    id: "velder_ship_to_hamel",
    title: "Skyward Voyage",
    url: "/audio/bgm/velder_ship_to_hamel.mp3",
    gainTrim: 0.9,
  },
  hamel_village: {
    id: "hamel_village",
    title: "Hamel Water Capital",
    url: "/audio/bgm/hamel_village.mp3",
    gainTrim: 0.96,
  },
  sander_village: {
    id: "sander_village",
    title: "Sander Oasis",
    url: "/audio/bgm/sander_village.mp3",
    gainTrim: 0.94,
  },
  guild_hall: {
    id: "guild_hall",
    title: "Guild Sanctuary",
    url: "/audio/bgm/guild_hall.mp3",
    gainTrim: 0.94,
  },
  lobby_sanctuary: {
    id: "lobby_sanctuary",
    title: "Celestial Sanctuary",
    url: "/audio/bgm/lobby_sanctuary.mp3",
    gainTrim: 0.96,
  },
  title_theme: {
    id: "title_theme",
    title: "Daylight Over Astralyn",
    url: "/audio/bgm/title_theme.mp3",
    gainTrim: 0.94,
  },
});

const DIRECT_ZONE_MAP: Readonly<Record<string, BgmTrackId>> = Object.freeze({
  ruben_village: "ruben_village",
  elder_village: "elder_village",
  elder_rest: "elder_village",
  besma_village: "besma_village",
  besma_rest: "besma_village",
  altera_village: "altera_village",
  altera_rest: "altera_village",
  feita_village: "feita_village",
  velder_village: "velder_village",
  velder_rest: "velder_village",
  velder_ship_to_hamel: "velder_ship_to_hamel",
  hamel_village: "hamel_village",
  hamel_rest: "hamel_village",
  sander_village: "sander_village",
  sander_rest: "sander_village",
  guild_hall: "guild_hall",
  lobby: "lobby_sanctuary",
  lobby_sanctuary: "lobby_sanctuary",
  splash: "title_theme",
  title: "title_theme",
  title_menu: "title_theme",
});

/**
 * Resolves any world slug, lobby mode, or Story Room stage key to its canonical BGM track.
 */
export function resolveBgmTrackForZone(zoneKey: string): BgmTrackSpec {
  const norm = zoneKey.trim().toLowerCase();
  const direct = DIRECT_ZONE_MAP[norm];
  if (direct) return WORLD_BGM_TRACKS[direct];

  // Match Story Room / Arena stages cleanly to their regional biome theme
  if (norm.includes("sander") || norm.includes("oasis")) return WORLD_BGM_TRACKS.sander_village;
  if (norm.includes("hamel") || norm.includes("water") || norm.includes("sunken")) {
    return WORLD_BGM_TRACKS.hamel_village;
  }
  if (norm.includes("ship")) return WORLD_BGM_TRACKS.velder_ship_to_hamel;
  if (norm.includes("velder") || norm.includes("belder") || norm.includes("bridge")) {
    return WORLD_BGM_TRACKS.velder_village;
  }
  if (norm.includes("feita") || norm.includes("peita") || norm.includes("cathedral") || norm.includes("altar")) {
    return WORLD_BGM_TRACKS.feita_village;
  }
  if (norm.includes("altera") || norm.includes("nasod") || norm.includes("core")) {
    return WORLD_BGM_TRACKS.altera_village;
  }
  if (norm.includes("besma") || norm.includes("bethma") || norm.includes("garpai") || norm.includes("dragon")) {
    return WORLD_BGM_TRACKS.besma_village;
  }
  if (norm.includes("elder") || norm.includes("wally")) return WORLD_BGM_TRACKS.elder_village;
  if (norm.includes("ruben") || norm.includes("druid") || norm.includes("forest")) {
    return WORLD_BGM_TRACKS.ruben_village;
  }
  if (norm.includes("title") || norm.includes("splash")) return WORLD_BGM_TRACKS.title_theme;
  if (norm.includes("lobby") || norm.includes("sanctuary")) return WORLD_BGM_TRACKS.lobby_sanctuary;
  return WORLD_BGM_TRACKS.guild_hall;
}

function clamp01(v: number): number {
  if (!Number.isFinite(v)) return DEFAULT_VOLUME;
  return Math.max(0, Math.min(1, v));
}

export class WorldBgmPlayer {
  private readonly createDeck: (url: string) => BgmAudioDeck | null;
  private readonly crossfadeMs: number;
  private readonly listeners = new Set<(snap: BgmSnapshot) => void>();

  private activeTrack: BgmTrackSpec | null = null;
  private activeCustomTrack: { url: string; title: string; gainTrim: number } | null = null;
  private activeDeck: BgmAudioDeck | null = null;
  private fadingOutDeck: BgmAudioDeck | null = null;
  private activeZoneKey = "";
  private muted = false;
  private volume = DEFAULT_VOLUME;
  private lockedTrackId: BgmTrackId | null = null;
  private awaitingGesture = false;
  private hiddenPaused = false;
  private lastError: string | null = null;
  private disposed = false;

  private fadeTimer: ReturnType<typeof setTimeout> | null = null;
  private fadeRafId: number | null = null;
  private readyGateTimer: ReturnType<typeof setTimeout> | null = null;
  private fadeSeq = 0;

  private readonly onGestureBound: () => void;
  private readonly onVisibilityBound: () => void;

  constructor(opts?: {
    createDeck?: (url: string) => BgmAudioDeck | null;
    crossfadeMs?: number;
    persistPrefs?: boolean;
  }) {
    this.crossfadeMs = Math.max(0, opts?.crossfadeMs ?? DEFAULT_CROSSFADE_MS);
    this.createDeck =
      opts?.createDeck ??
      ((url: string) => {
        if (typeof Audio === "undefined") return null;
        const resolvedUrl = resolveCdnAssetUrl(url);
        const el = new Audio(resolvedUrl);
        if (/^https?:\/\//i.test(resolvedUrl)) {
          el.crossOrigin = "anonymous";
        }
        el.loop = true;
        el.preload = "auto";
        el.volume = 0;
        el.addEventListener("error", () => {
          const code = el.error?.code;
          const msg = `[BGM] Failed to load '${url}' (code=${code ?? "unknown"})`;
          this.lastError = msg;
          console.warn(msg);
          this.emit();
        });
        return el as unknown as BgmAudioDeck;
      });

    if (opts?.persistPrefs !== false) {
      this.hydratePrefs();
    }

    this.onGestureBound = () => this.handleFirstUserGesture();
    this.onVisibilityBound = () => this.handleVisibilityChange();

    if (typeof window !== "undefined") {
      window.addEventListener("pointerdown", this.onGestureBound, { passive: true });
      window.addEventListener("keydown", this.onGestureBound, { passive: true });
      window.addEventListener("touchstart", this.onGestureBound, { passive: true });
    }
    if (typeof document !== "undefined") {
      document.addEventListener("visibilitychange", this.onVisibilityBound);
    }
  }

  public subscribe(fn: (snap: BgmSnapshot) => void): () => void {
    this.listeners.add(fn);
    fn(this.getSnapshot());
    return () => {
      this.listeners.delete(fn);
    };
  }

  public getSnapshot(): BgmSnapshot {
    return {
      trackId: this.activeCustomTrack ? null : this.activeTrack?.id ?? null,
      trackTitle: this.activeCustomTrack?.title ?? this.activeTrack?.title ?? "Silent",
      zoneKey: this.activeZoneKey,
      customUrl: this.activeCustomTrack?.url ?? null,
      playing: Boolean(this.activeDeck && !this.activeDeck.paused && !this.muted),
      muted: this.muted,
      volume: this.volume,
      awaitingGesture: this.awaitingGesture,
      locked: this.lockedTrackId !== null,
      error: this.lastError,
    };
  }

  /** Explicitly attempts to unlock & resume playback on the active deck (used by audio pills / Enter key). */
  public unlockPlayback(): boolean {
    if (this.disposed || this.muted || this.hiddenPaused || !this.activeDeck) return false;
    this.stopFadeTimer();
    this.releaseDeck(this.fadingOutDeck);
    this.fadingOutDeck = null;
    this.awaitingGesture = false;
    this.startDeckPlayback(this.activeDeck, this.getTargetDeckVolume(this.activeTrack));
    this.emit();
    return true;
  }

  public isTrackLocked(): boolean {
    return this.lockedTrackId !== null;
  }

  public getLockedTrackId(): BgmTrackId | null {
    return this.lockedTrackId;
  }

  /** Manually selects and locks a track in the Astral Jukebox so zone warps don't override it. */
  public playTrack(trackId: BgmTrackId, fadeMs?: number): BgmTrackSpec {
    const nextTrack = WORLD_BGM_TRACKS[trackId] ?? WORLD_BGM_TRACKS.lobby_sanctuary;
    this.lockedTrackId = nextTrack.id;
    return this.transitionToTrack(nextTrack, fadeMs);
  }

  /** Releases any manual Jukebox lock and resumes following the current zone's soundtrack. */
  public clearTrackLock(fadeMs?: number): BgmTrackSpec {
    this.lockedTrackId = null;
    const zoneTrack = resolveBgmTrackForZone(this.activeZoneKey || "lobby_sanctuary");
    return this.transitionToTrack(zoneTrack, fadeMs);
  }

  public isMuted(): boolean {
    return this.muted;
  }

  public getVolume(): number {
    return this.volume;
  }

  public setMuted(muted: boolean): void {
    if (this.muted === muted) return;
    this.muted = muted;
    this.persistPrefs();
    this.stopFadeTimer();

    if (this.activeDeck) {
      if (this.muted) {
        this.activeDeck.volume = 0;
        this.activeDeck.pause();
        this.awaitingGesture = false;
      } else if (!this.hiddenPaused) {
        const targetVol = this.getTargetDeckVolume(this.activeTrack);
        if (this.crossfadeMs > 0) {
          this.startDeckPlayback(this.activeDeck, 0);
          this.rampDeckVolume(this.activeDeck, 0, targetVol, Math.min(RESUME_FADE_MS, this.crossfadeMs));
        } else {
          this.startDeckPlayback(this.activeDeck, targetVol);
        }
      }
    }
    this.emit();
  }

  public toggleMute(): boolean {
    this.setMuted(!this.muted);
    return this.muted;
  }

  public setVolume(vol: number): void {
    this.volume = clamp01(vol);
    if (this.volume > 0 && this.muted) {
      this.muted = false;
    }
    this.persistPrefs();
    if (this.activeDeck && !this.muted && !this.fadeTimer) {
      this.activeDeck.volume = this.getTargetDeckVolume(this.activeTrack);
      if (this.activeDeck.paused && !this.hiddenPaused) {
        this.startDeckPlayback(this.activeDeck, this.getTargetDeckVolume(this.activeTrack));
      }
    }
    this.emit();
  }

  /**
   * Transitions background music smoothly to an authentic external/custom soundtrack URL
   * (e.g. extracted KOG dungeon stage & boss `.ogg` tracks under `/staging/assets/dungeons/bgm/`).
   * Deduplicates by URL so consecutive dungeon stages sharing one BGM never restart mid-melody.
   */
  public playCustomTrack(
    url: string,
    title: string,
    zoneKey: string,
    opts?: { gainTrim?: number; fadeMs?: number }
  ): void {
    this.activeZoneKey = zoneKey;
    const normUrl = url.trim();
    if (!normUrl) return;
    if (this.lockedTrackId && WORLD_BGM_TRACKS[this.lockedTrackId]) {
      this.emit();
      return;
    }

    const gainTrim = clamp01(opts?.gainTrim ?? 0.9);
    if (this.activeCustomTrack?.url === normUrl && this.activeDeck) {
      this.activeCustomTrack = { url: normUrl, title, gainTrim };
      if (!this.muted && !this.hiddenPaused && this.activeDeck.paused) {
        this.startDeckPlayback(this.activeDeck, this.getTargetDeckVolume(null));
      }
      this.emit();
      return;
    }

    this.activeCustomTrack = { url: normUrl, title, gainTrim };
    this.activeTrack = null;
    this.crossfadeToUrl(normUrl, this.getTargetDeckVolume(null), opts?.fadeMs);
  }

  /**
   * Transitions background music smoothly to the track registered for `zoneKey`.
   * If the resolved track is already active (e.g., Town <-> paired Rest Area),
   * playback continues uninterrupted with zero restart or fade dip.
   */
  public playForZone(zoneKey: string, fadeMs?: number): BgmTrackSpec {
    this.activeZoneKey = zoneKey;
    if (this.lockedTrackId && WORLD_BGM_TRACKS[this.lockedTrackId]) {
      const locked = WORLD_BGM_TRACKS[this.lockedTrackId];
      this.emit();
      return locked;
    }
    const nextTrack = resolveBgmTrackForZone(zoneKey);
    return this.transitionToTrack(nextTrack, fadeMs);
  }

  private transitionToTrack(nextTrack: BgmTrackSpec, fadeMsOverride?: number): BgmTrackSpec {
    if (!this.activeCustomTrack && this.activeTrack?.id === nextTrack.id && this.activeDeck) {
      if (!this.muted && !this.hiddenPaused && this.activeDeck.paused) {
        this.startDeckPlayback(this.activeDeck, this.getTargetDeckVolume(nextTrack));
      }
      this.emit();
      return nextTrack;
    }

    this.activeCustomTrack = null;
    this.activeTrack = nextTrack;
    this.crossfadeToUrl(nextTrack.url, this.getTargetDeckVolume(nextTrack), fadeMsOverride);
    return nextTrack;
  }

  private crossfadeToUrl(url: string, targetVol: number, fadeMsOverride?: number): void {
    // Re-entrant mid-fade safety: preserve whichever deck is currently loudest as outgoing
    // and release the quieter ghost deck immediately so there are zero jumps or 3-deck pileups.
    const prevActive = this.activeDeck;
    const prevFading = this.fadingOutDeck;
    this.stopFadeTimer();
    let outgoingDeck: BgmAudioDeck | null = prevActive;
    if (prevFading && (!prevActive || prevFading.volume > prevActive.volume)) {
      this.releaseDeck(prevActive);
      outgoingDeck = prevFading;
    } else {
      this.releaseDeck(prevFading);
    }
    this.fadingOutDeck = outgoingDeck;

    const nextDeck = this.createDeck(url);
    this.activeDeck = nextDeck;

    if (!nextDeck) {
      this.releaseDeck(this.fadingOutDeck);
      this.fadingOutDeck = null;
      this.emit();
      return;
    }

    this.lastError = null;
    nextDeck.loop = true;
    nextDeck.volume = 0;

    if (this.muted || this.hiddenPaused) {
      this.releaseDeck(this.fadingOutDeck);
      this.fadingOutDeck = null;
      this.emit();
      return;
    }

    const fadeMs = Math.max(0, fadeMsOverride ?? this.crossfadeMs);
    // If previous deck wasn't actually playing (e.g. blocked before first gesture), skip crossfade
    // so the new track starts cleanly at full target volume as soon as playback is unlocked.
    if (fadeMs <= 0 || !outgoingDeck || outgoingDeck.paused || this.awaitingGesture) {
      this.releaseDeck(this.fadingOutDeck);
      this.fadingOutDeck = null;
      this.startDeckPlayback(nextDeck, targetVol);
      this.emit();
      return;
    }

    const startPrevVol = clamp01(outgoingDeck.volume);
    const seq = ++this.fadeSeq;
    let fadeStarted = false;

    const beginEqualPowerFade = () => {
      if (fadeStarted || this.disposed || seq !== this.fadeSeq) return;
      fadeStarted = true;
      if (this.readyGateTimer !== null) {
        clearTimeout(this.readyGateTimer);
        this.readyGateTimer = null;
      }
      const startTime = typeof performance !== "undefined" ? performance.now() : Date.now();
      const tick = () => {
        if (this.disposed || seq !== this.fadeSeq) return;
        const now = typeof performance !== "undefined" ? performance.now() : Date.now();
        const t = Math.min(1, Math.max(0, (now - startTime) / Math.max(1, fadeMs)));
        const { outGain, inGain } = computeEqualPowerGains(t);
        if (this.fadingOutDeck) {
          this.fadingOutDeck.volume = Math.max(0, startPrevVol * outGain);
        }
        if (this.activeDeck === nextDeck && !this.muted) {
          nextDeck.volume = Math.min(1, targetVol * inGain);
        }
        if (t >= 1) {
          this.stopFadeTimer();
          this.releaseDeck(this.fadingOutDeck);
          this.fadingOutDeck = null;
          if (this.activeDeck === nextDeck && !this.muted) {
            nextDeck.volume = targetVol;
          }
          this.emit();
          return;
        }
        this.scheduleFadeTick(tick);
      };
      this.scheduleFadeTick(tick);
    };

    // Start incoming deck at 0 and hold outgoing deck steady until incoming playback resolves
    // (capped at READY_GATE_MAX_WAIT_MS so slow networks never freeze the transition).
    this.startDeckPlayback(nextDeck, 0, () => {
      beginEqualPowerFade();
    });
    this.readyGateTimer = setTimeout(() => {
      beginEqualPowerFade();
    }, Math.min(fadeMs, READY_GATE_MAX_WAIT_MS));

    this.emit();
  }

  private scheduleFadeTick(fn: () => void): void {
    if (typeof requestAnimationFrame === "function") {
      this.fadeRafId = requestAnimationFrame(fn);
    } else {
      this.fadeTimer = setTimeout(fn, 16);
    }
  }

  private rampDeckVolume(
    deck: BgmAudioDeck,
    fromVol: number,
    toVol: number,
    durationMs: number
  ): void {
    this.stopFadeTimer();
    const seq = ++this.fadeSeq;
    const startTime = typeof performance !== "undefined" ? performance.now() : Date.now();
    const tick = () => {
      if (this.disposed || seq !== this.fadeSeq || this.activeDeck !== deck || this.muted) return;
      const now = typeof performance !== "undefined" ? performance.now() : Date.now();
      const t = Math.min(1, Math.max(0, (now - startTime) / Math.max(1, durationMs)));
      const { inGain } = computeEqualPowerGains(t);
      deck.volume = clamp01(fromVol + (toVol - fromVol) * inGain);
      if (t >= 1) {
        this.stopFadeTimer();
        deck.volume = clamp01(toVol);
        return;
      }
      this.scheduleFadeTick(tick);
    };
    this.scheduleFadeTick(tick);
  }

  public dispose(): void {
    this.disposed = true;
    this.stopFadeTimer();
    this.releaseDeck(this.fadingOutDeck);
    this.fadingOutDeck = null;
    this.releaseDeck(this.activeDeck);
    this.activeDeck = null;
    this.listeners.clear();
    if (typeof window !== "undefined") {
      window.removeEventListener("pointerdown", this.onGestureBound);
      window.removeEventListener("keydown", this.onGestureBound);
      window.removeEventListener("touchstart", this.onGestureBound);
    }
    if (typeof document !== "undefined") {
      document.removeEventListener("visibilitychange", this.onVisibilityBound);
    }
  }

  private getTargetDeckVolume(track: BgmTrackSpec | null): number {
    if (this.muted) return 0;
    const trim = this.activeCustomTrack?.gainTrim ?? track?.gainTrim ?? 1;
    return clamp01(this.volume * trim);
  }

  private startDeckPlayback(
    deck: BgmAudioDeck,
    initialVol: number,
    onStarted?: () => void
  ): void {
    deck.volume = clamp01(initialVol);
    try {
      const p = deck.play();
      if (p && typeof p.then === "function") {
        p.then(() => {
          if (this.disposed || this.activeDeck !== deck) return;
          this.lastError = null;
          if (this.awaitingGesture) {
            this.awaitingGesture = false;
            this.emit();
          }
          onStarted?.();
        }).catch((err: unknown) => {
          if (this.disposed || this.activeDeck !== deck) return;
          const name = (err as { name?: string } | null)?.name ?? "";
          // Only mark awaitingGesture for autoplay blocks; surface real decode/load failures cleanly.
          if (name === "NotAllowedError" || name === "AbortError" || !name) {
            this.awaitingGesture = true;
          } else {
            this.lastError = `[BGM] Playback failed (${name}): ${this.activeTrack?.url ?? ""}`;
            console.warn(this.lastError, err);
          }
          // If a crossfade was blocked at volume 0, abort the stalled fade and park at target volume
          if (this.fadeTimer !== null) {
            this.stopFadeTimer();
            this.releaseDeck(this.fadingOutDeck);
            this.fadingOutDeck = null;
            deck.volume = this.getTargetDeckVolume(this.activeTrack);
          }
          this.emit();
        });
      }
    } catch (err) {
      this.awaitingGesture = true;
      console.warn("[BGM] play() threw synchronously", err);
      this.emit();
    }
  }

  private handleFirstUserGesture(): void {
    if (this.disposed || this.muted || this.hiddenPaused) return;
    if (this.activeDeck && (this.awaitingGesture || this.activeDeck.paused)) {
      this.awaitingGesture = false;
      this.stopFadeTimer();
      this.releaseDeck(this.fadingOutDeck);
      this.fadingOutDeck = null;
      this.startDeckPlayback(this.activeDeck, this.getTargetDeckVolume(this.activeTrack));
      this.emit();
    }
  }

  private handleVisibilityChange(): void {
    if (this.disposed || typeof document === "undefined") return;
    if (document.visibilityState === "hidden") {
      this.hiddenPaused = true;
      this.stopFadeTimer();
      this.releaseDeck(this.fadingOutDeck);
      this.fadingOutDeck = null;
      this.activeDeck?.pause();
      this.emit();
    } else if (this.hiddenPaused) {
      this.hiddenPaused = false;
      if (this.activeDeck && !this.muted) {
        this.startDeckPlayback(this.activeDeck, this.getTargetDeckVolume(this.activeTrack));
      }
      this.emit();
    }
  }

  private stopFadeTimer(): void {
    if (this.fadeTimer !== null) {
      clearTimeout(this.fadeTimer);
      this.fadeTimer = null;
    }
    if (this.fadeRafId !== null && typeof cancelAnimationFrame === "function") {
      cancelAnimationFrame(this.fadeRafId);
      this.fadeRafId = null;
    }
    if (this.readyGateTimer !== null) {
      clearTimeout(this.readyGateTimer);
      this.readyGateTimer = null;
    }
  }

  private releaseDeck(deck: BgmAudioDeck | null): void {
    if (!deck) return;
    try {
      deck.pause();
      deck.volume = 0;
      deck.src = "";
    } catch {
      // Ignore headless audio cleanup errors
    }
  }

  private emit(): void {
    const snap = this.getSnapshot();
    for (const fn of this.listeners) {
      fn(snap);
    }
  }

  private hydratePrefs(): void {
    try {
      if (typeof localStorage === "undefined") return;
      const raw = localStorage.getItem(PREFS_STORAGE_KEY);
      if (!raw) return;
      const parsed = JSON.parse(raw) as { muted?: unknown; volume?: unknown };
      if (typeof parsed.muted === "boolean") this.muted = parsed.muted;
      if (typeof parsed.volume === "number" && Number.isFinite(parsed.volume)) {
        this.volume = clamp01(parsed.volume);
      }
    } catch {
      // Ignore storage access errors
    }
  }

  private persistPrefs(): void {
    try {
      if (typeof localStorage === "undefined") return;
      localStorage.setItem(
        PREFS_STORAGE_KEY,
        JSON.stringify({ muted: this.muted, volume: Number(this.volume.toFixed(2)) })
      );
    } catch {
      // Ignore storage quota errors
    }
  }
}
