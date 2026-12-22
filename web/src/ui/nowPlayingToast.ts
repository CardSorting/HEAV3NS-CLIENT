/**
 * "♪ Now Playing" Music & Biome Ambience Toast Controller (`nowPlayingToast.ts`).
 *
 * Surfaces a sleek, non-blocking floating pill showing the active Lyria 4 BGM
 * track title, paired biome ambience label, and animated equalizer bars on zone
 * transitions — automatically fading out after ~4.5 seconds without stealing
 * focus or pointer clicks.
 */

export class NowPlayingToast {
  private readonly root: HTMLElement | null;
  private readonly trackEl: HTMLElement | null;
  private readonly ambEl: HTMLElement | null;
  private hideTimer: ReturnType<typeof setTimeout> | null = null;
  private lastShownKey = "";

  constructor(root: HTMLElement | null = typeof document !== "undefined" ? document.getElementById("el-now-playing") : null) {
    this.root = root;
    this.trackEl = root?.querySelector<HTMLElement>("#el-np-track") ?? null;
    this.ambEl = root?.querySelector<HTMLElement>("#el-np-amb") ?? null;
  }

  public show(trackTitle: string, ambienceLabel: string, durationMs = 4500): void {
    const cleanTrack = String(trackTitle || "").trim();
    const cleanAmb = String(ambienceLabel || "").trim();
    if (!cleanTrack) return;
    const key = `${cleanTrack}|${cleanAmb}`;
    if (key === this.lastShownKey) return;
    this.lastShownKey = key;

    if (!this.root) return;
    if (this.trackEl) this.trackEl.textContent = cleanTrack;
    if (this.ambEl) this.ambEl.textContent = cleanAmb || "Celestial Ambience";
    this.root.hidden = false;
    this.root.classList.remove("is-leaving");
    this.root.classList.add("is-visible");

    if (this.hideTimer) clearTimeout(this.hideTimer);
    this.hideTimer = setTimeout(() => {
      this.hide();
    }, Math.max(1200, durationMs));
  }

  public hide(): void {
    if (!this.root) return;
    this.root.classList.remove("is-visible");
    this.root.classList.add("is-leaving");
    setTimeout(() => {
      if (this.root && !this.root.classList.contains("is-visible")) {
        this.root.hidden = true;
        this.root.classList.remove("is-leaving");
      }
    }, 520);
  }

  public resetDedup(): void {
    this.lastShownKey = "";
  }

  public dispose(): void {
    if (this.hideTimer) {
      clearTimeout(this.hideTimer);
      this.hideTimer = null;
    }
  }
}
