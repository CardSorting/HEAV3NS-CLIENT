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
  public muted = false;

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
    try {
      const audio = new Audio(cue.url);
      audio.volume = cue.isVoice ? 0.56 : 0.42;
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
