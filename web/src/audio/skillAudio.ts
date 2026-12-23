/**
 * Pure Lua `SOUND_PLAY` Multi-Hero Audio Timeline Player (`SkillAudioPlayer`).
 *
 * Driven 100% by each hero's authentic KOG `ClientScript/Major/<Hero>.lua` `SOUND_PLAY0..N`
 * timelines via `CharacterRuntimeProfile.voices.timelines` — zero guessed slash SFX,
 * zero skill voicelines leaking onto standard Z/X swings, zero cross-hero voice leakage,
 * and zero double-firing.
 */
import type { CharacterAudioCue, CharacterRuntimeProfile } from "../characters/types.ts";
import type { PlayerPose } from "../wasm/coreBridge.ts";

export interface FiredAudioEvent {
  actionSeq: number;
  clip: string;
  time: number;
  ogg: string;
  url: string;
  isVoice: boolean;
}

export class SkillAudioPlayer {
  private activeProfile: CharacterRuntimeProfile | null = null;
  private lastActionSeq = -1;
  private firedMask = 0;
  private skippedMask = 0;
  private readonly recentLog: FiredAudioEvent[] = [];
  private audioCtx: AudioContext | null = null;
  private readonly bufferCache = new Map<string, AudioBuffer>();
  private readonly inflightDecodes = new Map<string, Promise<AudioBuffer | null>>();
  private readonly failedUrls = new Set<string>();
  public muted = false;

  private getOrCreateAudioContext(): AudioContext | null {
    if (this.audioCtx) return this.audioCtx;
    if (typeof window === "undefined") return null;
    const Ctor =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctor) return null;
    try {
      this.audioCtx = new Ctor();
    } catch {
      this.audioCtx = null;
    }
    return this.audioCtx;
  }

  private loadBuffer(url: string): Promise<AudioBuffer | null> {
    const cached = this.bufferCache.get(url);
    if (cached) return Promise.resolve(cached);
    if (this.failedUrls.has(url)) return Promise.resolve(null);
    const pending = this.inflightDecodes.get(url);
    if (pending) return pending;
    const ctx = this.getOrCreateAudioContext();
    if (!ctx || typeof fetch !== "function") return Promise.resolve(null);

    const task = fetch(url)
      .then((res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return res.arrayBuffer();
      })
      .then((ab) => ctx.decodeAudioData(ab))
      .then((decoded) => {
        if (this.bufferCache.size >= 120) {
          const oldest = this.bufferCache.keys().next().value;
          if (oldest) this.bufferCache.delete(oldest);
        }
        this.bufferCache.set(url, decoded);
        return decoded;
      })
      .catch(() => {
        this.failedUrls.add(url);
        return null;
      })
      .finally(() => {
        this.inflightDecodes.delete(url);
      });
    this.inflightDecodes.set(url, task);
    return task;
  }

  private playBuffer(ctx: AudioContext, buf: AudioBuffer, volume: number): void {
    try {
      const src = ctx.createBufferSource();
      const gain = ctx.createGain();
      src.buffer = buf;
      gain.gain.value = volume;
      src.connect(gain);
      gain.connect(ctx.destination);
      src.start(0);
    } catch {
      // Ignore headless audio environment limits
    }
  }

  setActiveCharacterProfile(profile: CharacterRuntimeProfile): void {
    this.activeProfile = profile;
    this.lastActionSeq = -1;
    this.firedMask = 0;
    this.skippedMask = 0;
  }

  getActiveCharacterId(): string {
    return this.activeProfile?.id ?? "";
  }

  /** Returns the exact Lua `SOUND_PLAY` cues for a clip on the active (or specified) hero. */
  getCuesForClip(
    clipName: string,
    profile: CharacterRuntimeProfile | null = this.activeProfile
  ): readonly CharacterAudioCue[] {
    if (!profile) return [];
    return profile.voices.timelines[clipName] ?? [];
  }

  /** Diagnostic log of recently triggered audio cues (for automated verification). */
  getRecentEvents(): readonly FiredAudioEvent[] {
    return this.recentLog;
  }

  clearRecentEvents(): void {
    this.recentLog.length = 0;
  }

  private playCue(cue: CharacterAudioCue): void {
    if (this.muted || !cue.url) return;
    const vol = cue.isVoice ? 0.56 : 0.42;
    const ctx = this.getOrCreateAudioContext();
    if (ctx) {
      if (ctx.state === "suspended") {
        void ctx.resume().catch(() => undefined);
      }
      const cached = this.bufferCache.get(cue.url);
      if (cached) {
        this.playBuffer(ctx, cached, vol);
        return;
      }
      void this.loadBuffer(cue.url).then((buf) => {
        if (buf && !this.muted) this.playBuffer(ctx, buf, vol);
      });
      return;
    }
    try {
      const audio = new Audio(cue.url);
      audio.volume = vol;
      void audio.play().catch(() => {
        // Ignore browser autoplay policy rejection before first user gesture
      });
    } catch {
      // Ignore headless audio environment limits
    }
  }

  /**
   * Advances exact KOG Lua `SOUND_PLAY` audio cues for the active hero every frame.
   * Each cue fires at most once per `action_seq` at its exact `anim_time`, respecting `cue.rate`.
   */
  update(pose: PlayerPose, rng: () => number = Math.random): void {
    if (pose.anim_loop || pose.in_hitstun || !this.activeProfile) return;
    if (pose.action_seq !== this.lastActionSeq) {
      this.lastActionSeq = pose.action_seq;
      this.firedMask = 0;
      this.skippedMask = 0;
    }

    const cues = this.activeProfile.voices.timelines[pose.anim_clip];
    if (!cues || cues.length === 0) return;

    for (let i = 0; i < cues.length && i < 31; i++) {
      const bit = 1 << i;
      if ((this.firedMask & bit) !== 0 || (this.skippedMask & bit) !== 0) continue;
      const cue = cues[i];
      if (pose.anim_time >= cue.time) {
        if (cue.rate < 100 && rng() * 100 > cue.rate) {
          this.skippedMask |= bit;
          continue;
        }
        this.firedMask |= bit;
        this.playCue(cue);
        this.recentLog.push({
          actionSeq: pose.action_seq,
          clip: pose.anim_clip,
          time: cue.time,
          ogg: cue.ogg,
          url: cue.url,
          isVoice: cue.isVoice,
        });
        if (this.recentLog.length > 40) {
          this.recentLog.shift();
        }
      }
    }
  }
}
