/**
 * Multi-Hero Skill Voice & SFX Timeline Audio Player (`SkillAudioPlayer`).
 *
 * Driven directly by `CharacterRuntimeProfile.voices` (produced by `CharacterFactory`):
 * - Heroes with `useElswordTimeline = true` fire exact `Elsword_SwordMan.lua` `SOUND_PLAY0..10` cues.
 * - Heroes with `useElswordTimeline = false` fire their own extracted KOM `.ogg` skill voicelines,
 *   Awakening voice, and attack shouts while strictly skipping Elsword's `voice_*` timeline keys.
 */
import type { CharacterRuntimeProfile } from "../characters/types.ts";
import type { FxManifest, KogSkillTimelineSpec } from "../scene/skillFxManager.ts";
import type { PlayerPose } from "../wasm/coreBridge.ts";

export class SkillAudioPlayer {
  private readonly urls = new Map<string, string>();
  private readonly timelines = new Map<string, KogSkillTimelineSpec>();
  private activeProfile: CharacterRuntimeProfile | null = null;
  private lastActionSeq = -1;
  private firedMask = 0;
  private heroVoiceFiredForSeq = -1;
  private attackVoiceIdx = 0;
  public muted = false;

  registerManifest(manifest: FxManifest, baseUrl = "/staging/assets"): void {
    for (const [key, meta] of Object.entries(manifest.sfx)) {
      this.urls.set(key, `${baseUrl}/${meta.path}`);
    }
    this.timelines.clear();
    if (manifest.skill_timelines) {
      for (const [clip, tl] of Object.entries(manifest.skill_timelines)) {
        this.timelines.set(clip, tl);
      }
    }
  }

  setActiveCharacterProfile(profile: CharacterRuntimeProfile): void {
    this.activeProfile = profile;
    this.lastActionSeq = -1;
    this.firedMask = 0;
    this.heroVoiceFiredForSeq = -1;
  }

  getActiveCharacterId(): string {
    return this.activeProfile?.id ?? "elsword";
  }

  /** Resolves the exact hero voice URL for a given clip using the active `CharacterRuntimeProfile`. */
  resolveVoiceUrlForClip(clipName: string, profile: CharacterRuntimeProfile | null = this.activeProfile): string | null {
    if (!profile) return null;
    if (clipName === "BoostPower") return profile.voices.awakeUrl || null;
    const skillVoice = profile.voices.skillVoiceByClip[clipName];
    if (skillVoice) return skillVoice;
    if (
      profile.voices.attackUrls.length > 0 &&
      (clipName.startsWith("Combo") ||
        clipName.startsWith("DashCombo") ||
        clipName.startsWith("DashAttack") ||
        clipName.startsWith("JumpAttack"))
    ) {
      return profile.voices.attackUrls[this.attackVoiceIdx % profile.voices.attackUrls.length];
    }
    return null;
  }

  private playUrl(url: string, volume = 0.52): void {
    if (this.muted || !url) return;
    try {
      const audio = new Audio(url);
      audio.volume = volume;
      void audio.play().catch(() => {
        // Ignore browser autoplay policy rejection before first user gesture
      });
    } catch {
      // Ignore headless audio environment limits
    }
  }

  private playKey(key: string): void {
    if (this.muted) return;
    const url = this.urls.get(key);
    if (!url) return;
    this.playUrl(url, key.startsWith("voice_") ? 0.55 : 0.42);
  }

  /** Immediate cue trigger for basic swings, Awakening, and hero skill voices. */
  playForClip(clipName: string): void {
    if (this.muted) return;
    const profile = this.activeProfile;

    if (clipName === "BoostPower") {
      this.playKey("energy");
      if (profile?.voices.awakeUrl) {
        this.playUrl(profile.voices.awakeUrl, 0.58);
      }
      return;
    }

    if (
      clipName.startsWith("Combo") ||
      clipName.startsWith("DashCombo") ||
      clipName.startsWith("DashAttack") ||
      clipName.startsWith("JumpAttack")
    ) {
      this.playKey(clipName.includes("X") || clipName.includes("4") ? "slash2" : "slash");
      const shouts = profile?.voices.attackUrls ?? [];
      if (shouts.length > 0) {
        const idx = this.attackVoiceIdx++;
        if (idx % 2 === 0 || clipName.includes("X") || clipName.includes("4")) {
          this.playUrl(shouts[idx % shouts.length], 0.46);
        }
      }
      return;
    }

    if (profile && !profile.voices.useElswordTimeline) {
      const skillVoice = profile.voices.skillVoiceByClip[clipName];
      if (skillVoice) {
        this.playKey("energy");
        this.playUrl(skillVoice, 0.58);
      }
    }
  }

  /** Advances per-frame skill audio cues cleanly according to `activeProfile.voices`. */
  update(pose: PlayerPose): void {
    if (this.muted || pose.anim_loop) return;
    if (pose.action_seq !== this.lastActionSeq) {
      this.lastActionSeq = pose.action_seq;
      this.firedMask = 0;
    }

    const useElswordTimeline = this.activeProfile?.voices.useElswordTimeline ?? true;
    if (!useElswordTimeline && this.activeProfile) {
      if (this.heroVoiceFiredForSeq !== pose.action_seq) {
        const voiceUrl = this.activeProfile.voices.skillVoiceByClip[pose.anim_clip];
        if (voiceUrl) {
          this.heroVoiceFiredForSeq = pose.action_seq;
          this.playUrl(voiceUrl, 0.58);
        }
      }
      const tl = this.timelines.get(pose.anim_clip);
      if (!tl) return;
      for (let i = 0; i < tl.sounds.length && i < 31; i++) {
        const bit = 1 << i;
        if ((this.firedMask & bit) === 0 && pose.anim_time >= tl.sounds[i].time) {
          this.firedMask |= bit;
          const key = tl.sounds[i].sfx_key;
          if (!key.startsWith("voice_")) {
            this.playKey(key);
          }
        }
      }
      return;
    }

    const tl = this.timelines.get(pose.anim_clip);
    if (!tl) return;
    for (let i = 0; i < tl.sounds.length && i < 31; i++) {
      const bit = 1 << i;
      if ((this.firedMask & bit) === 0 && pose.anim_time >= tl.sounds[i].time) {
        this.firedMask |= bit;
        this.playKey(tl.sounds[i].sfx_key);
      }
    }
  }
}
