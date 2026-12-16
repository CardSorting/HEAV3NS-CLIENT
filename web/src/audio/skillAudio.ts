/**
 * Authentic Elsword Skill Voice & SFX Timeline Audio Player (all 25 extracted KOM `.ogg` clips).
 *
 * Fires every `SOUND_PLAY0..10` cue at its exact `Elsword_SwordMan.lua` `anim_time` timestamp
 * (e.g., `SP3a_ArmageddonBlade`: 0.004s Energy -> 0.01s Voice -> 0.31s Blade1 -> 0.975s Blade2
 * -> 1.68s Slash -> 1.779s Blade3 -> 1.80s BladeOut). Never throws if autoplay is blocked.
 */
import type { FxManifest, KogSkillTimelineSpec } from "../scene/skillFxManager";
import type { PlayerPose } from "../wasm/coreBridge";

export class SkillAudioPlayer {
  private readonly urls = new Map<string, string>();
  private readonly timelines = new Map<string, KogSkillTimelineSpec>();
  private lastActionSeq = -1;
  private firedMask = 0;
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

  private playKey(key: string): void {
    if (this.muted) return;
    const url = this.urls.get(key);
    if (!url) return;
    try {
      const audio = new Audio(url);
      audio.volume = key.startsWith("voice_") ? 0.55 : 0.42;
      void audio.play().catch(() => {
        // Ignore browser autoplay policy rejection before first user gesture
      });
    } catch {
      // Ignore headless audio environment limits
    }
  }

  /** Legacy immediate cue trigger for basic swings & Awakening. */
  playForClip(clipName: string): void {
    if (this.muted) return;
    if (clipName === "BoostPower") {
      this.playKey("energy");
      return;
    }
    if (
      clipName.startsWith("Combo") ||
      clipName.startsWith("DashCombo") ||
      clipName.startsWith("DashAttack") ||
      clipName.startsWith("JumpAttack")
    ) {
      this.playKey(clipName.includes("X") || clipName.includes("4") ? "slash2" : "slash");
    }
  }

  /** Advances exact `Elsword_SwordMan.lua` `SOUND_PLAY0..10` audio cues every frame. */
  update(pose: PlayerPose): void {
    if (this.muted || pose.anim_loop) return;
    if (pose.action_seq !== this.lastActionSeq) {
      this.lastActionSeq = pose.action_seq;
      this.firedMask = 0;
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
