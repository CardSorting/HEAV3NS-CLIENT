/**
 * Interactive Astral Jukebox Popover (`jukeboxPopover.ts`).
 *
 * Lets players browse all 11 original Lyria 4 instrumental tracks anywhere in
 * Astralyn, jump prev/next, lock a favorite sanctuary theme across zone warps,
 * or return cleanly to `Auto (Follow Zone)`.
 */
import {
  WORLD_BGM_TRACKS,
  type BgmTrackId,
  type WorldBgmPlayer,
} from "../audio/worldBgm.ts";

export interface JukeboxTrackDisplay {
  id: BgmTrackId;
  title: string;
  region: string;
}

export const JUKEBOX_TRACKS: readonly JukeboxTrackDisplay[] = Object.freeze([
  { id: "title_theme", title: "Daylight Over Astralyn", region: "Title & Loading" },
  { id: "lobby_sanctuary", title: "Celestial Sanctuary", region: "Character Lobby" },
  { id: "ruben_village", title: "Sylphwood Haven", region: "Verdant Reach" },
  { id: "elder_village", title: "Oakhaven Crossing", region: "Westmarch" },
  { id: "besma_village", title: "Cinder Gorge", region: "Sunstone Canyon" },
  { id: "altera_village", title: "Aetheria Citadel", region: "Sky Spires" },
  { id: "feita_village", title: "Starfall Terrace", region: "Highlands" },
  { id: "velder_village", title: "Solstice Capital", region: "Royal Crown" },
  { id: "velder_ship_to_hamel", title: "Skyward Voyage", region: "Celestia Galleon" },
  { id: "hamel_village", title: "Azure Tidewater", region: "Sunken Palace" },
  { id: "sander_village", title: "Mirage Oasis", region: "Amber Dunes" },
  { id: "guild_hall", title: "Astral Sanctuary", region: "Hall of Oaths" },
]);

export function getJukeboxTrackTitle(trackId: BgmTrackId | null): string {
  if (!trackId) return "Celestial Sanctuary";
  return JUKEBOX_TRACKS.find((t) => t.id === trackId)?.title ?? WORLD_BGM_TRACKS[trackId]?.title ?? "Celestial Sanctuary";
}

export class JukeboxPopoverController {
  private readonly root: HTMLElement | null;
  private readonly bgm: WorldBgmPlayer;
  private readonly onClickSfx?: () => void;
  private unsub: (() => void) | null = null;

  constructor(
    root: HTMLElement | null,
    bgm: WorldBgmPlayer,
    onClickSfx?: () => void
  ) {
    this.root = root;
    this.bgm = bgm;
    this.onClickSfx = onClickSfx;
    if (this.root) {
      this.unsub = this.bgm.subscribe(() => {
        if (this.root && !this.root.hidden) this.render();
      });
    }
  }

  public isOpen(): boolean {
    return Boolean(this.root && !this.root.hidden);
  }

  public open(): void {
    if (!this.root) return;
    this.root.hidden = false;
    this.render();
  }

  public close(): void {
    if (!this.root) return;
    this.root.hidden = true;
  }

  public toggle(): void {
    if (this.isOpen()) this.close();
    else this.open();
  }

  public stepTrack(delta: 1 | -1): BgmTrackId {
    const cur = this.bgm.getSnapshot().trackId;
    const idx = Math.max(0, JUKEBOX_TRACKS.findIndex((t) => t.id === cur));
    const next = JUKEBOX_TRACKS[(idx + delta + JUKEBOX_TRACKS.length) % JUKEBOX_TRACKS.length];
    this.bgm.playTrack(next.id, 1800);
    return next.id;
  }

  public render(): void {
    if (!this.root) return;
    const snap = this.bgm.getSnapshot();
    const locked = Boolean(snap.locked);
    const activeLabel = getJukeboxTrackTitle(snap.trackId);

    this.root.innerHTML = `
      <div class="h3-atmo-head">
        <span>🎵 Astral Jukebox</span>
        <button type="button" class="h3-atmo-close" data-jb-close aria-label="Close Jukebox">×</button>
      </div>
      <div class="h3-jb-now">
        <div class="h3-jb-now-title">${activeLabel}</div>
        <div class="h3-jb-now-mode">${locked ? "📌 Locked Track" : "✦ Following Zone"}</div>
      </div>
      <div class="h3-jb-controls">
        <button type="button" class="h3-atmo-chip" data-jb-prev>⏮ Prev</button>
        <button type="button" class="h3-atmo-chip" data-jb-mute>${snap.muted ? "🔇 Unmute" : "🔊 Mute"}</button>
        <button type="button" class="h3-atmo-chip" data-jb-next>Next ⏭</button>
      </div>
      <button type="button" class="h3-jb-auto ${locked ? "" : "is-active"}" data-jb-auto>
        ${locked ? "↺ Return to Auto (Follow Zone)" : "✦ Auto: Following Current Zone"}
      </button>
      <div class="h3-jb-list">
        ${JUKEBOX_TRACKS.map(
          (t) => `<button type="button" class="h3-jb-item ${snap.trackId === t.id ? "is-playing" : ""}" data-jb-track="${t.id}">
            <span class="h3-jb-item-dot" aria-hidden="true">${snap.trackId === t.id ? "♪" : "•"}</span>
            <span class="h3-jb-item-copy">
              <b>${t.title}</b>
              <small>${t.region}</small>
            </span>
          </button>`
        ).join("")}
      </div>
    `;

    this.root.querySelector("[data-jb-close]")?.addEventListener("click", () => {
      this.onClickSfx?.();
      this.close();
    });
    this.root.querySelector("[data-jb-prev]")?.addEventListener("click", () => {
      this.onClickSfx?.();
      this.stepTrack(-1);
    });
    this.root.querySelector("[data-jb-next]")?.addEventListener("click", () => {
      this.onClickSfx?.();
      this.stepTrack(1);
    });
    this.root.querySelector("[data-jb-mute]")?.addEventListener("click", () => {
      this.onClickSfx?.();
      this.bgm.toggleMute();
    });
    this.root.querySelector("[data-jb-auto]")?.addEventListener("click", () => {
      this.onClickSfx?.();
      this.bgm.clearTrackLock(2000);
      this.render();
    });
    this.root.querySelectorAll<HTMLButtonElement>("[data-jb-track]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const id = btn.dataset.jbTrack as BgmTrackId | undefined;
        if (!id) return;
        this.onClickSfx?.();
        this.bgm.playTrack(id, 1800);
        this.render();
      });
    });
  }

  public dispose(): void {
    this.unsub?.();
    this.unsub = null;
  }
}
