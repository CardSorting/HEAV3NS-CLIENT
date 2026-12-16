/**
 * Authentic Elsword Skill Voice & SFX Audio Player (extracted `.ogg` clips from KOMs).
 * Safely unlocks on first user gesture and never throws if audio playback is blocked.
 */
import type { FxManifest } from "../scene/skillFxManager";

const CLIP_TO_SFX_KEYS: Record<string, string[]> = {
  SP1a_MegaSlash: ["voice_mega_slash"],
  SP1a_AssaultSlash: ["voice_assault_slash", "sfx_assault_slash"],
  SP2a_FlameGeyser: ["voice_flame_geyser", "sfx_flame_geyser"],
  SP3a_UnlimitedBlade: ["voice_unlimited_blade"],
  SP2a_FatalFury: ["voice_fatal_fury"],
  SP3a_ArmageddonBlade: ["voice_armageddon_blade", "sfx_armageddon_blade"],
  SP2a_RisingSlash: ["voice_rising_slash", "sfx_rising_slash"],
};

export class SkillAudioPlayer {
  private readonly urls = new Map<string, string>();
  public muted = false;

  registerManifest(manifest: FxManifest, baseUrl = "/staging/assets"): void {
    for (const [key, meta] of Object.entries(manifest.sfx)) {
      this.urls.set(key, `${baseUrl}/${meta.path}`);
    }
  }

  playForClip(clipName: string): void {
    if (this.muted) return;
    const keys = CLIP_TO_SFX_KEYS[clipName];
    if (!keys) return;
    for (const key of keys) {
      const url = this.urls.get(key);
      if (!url) continue;
      try {
        const audio = new Audio(url);
        audio.volume = key.startsWith("voice_") ? 0.55 : 0.45;
        void audio.play().catch(() => {
          // Ignore browser autoplay policy rejection before first gesture
        });
      } catch {
        // Ignore headless audio environment limits
      }
    }
  }
}
