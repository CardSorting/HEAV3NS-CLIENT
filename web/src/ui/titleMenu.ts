/**
 * Blue Archive–Inspired Initial Title Menu Controller (`titleMenu.ts`) with Mature Auth Gates.
 *
 * Presents a bright, airy, full-bleed sky-blue & white title screen cleanly
 * between first paint and the 3D Character Select Lobby:
 *   - Crisp floating white/cyan Halo emblem + slanted `HEAV3NS` display logo
 *   - Mobile-first Account Gate pill (`Sign In` / `@username` / `Local Guest`)
 *   - Wide frosted translucent `"TOUCH TO START"` bar enforcing online Auth Gate when required
 *   - Triple sunlit vista switcher with slow Ken Burns motion
 *   - Luminous sky-white flash dissolve into the Character Select Lobby
 */

export type TitleSceneId = "campus" | "horizon" | "sanctum";
export type TitleAuthGateState = "checking" | "required" | "authenticated" | "offline_guest";

export interface TitleSceneSpec {
  id: TitleSceneId;
  label: string;
  url: string;
}

export const TITLE_SCENES: readonly TitleSceneSpec[] = Object.freeze([
  { id: "campus", label: "Azure Sanctum", url: "/title/title_daylight_campus.webp" },
  { id: "horizon", label: "Cloudline Bridge", url: "/title/title_azure_horizon.webp" },
  { id: "sanctum", label: "Celestial Vista", url: "/splash/splash-keyart-sky.webp" },
]);

export interface TitleMenuCallbacks {
  onStart: () => void | Promise<void>;
  onRequireAuth?: () => void;
  onOpenAuth?: () => void;
  onOpenAccountSettings?: () => void;
  isAuthModalOpen?: () => boolean;
  onToggleMute?: () => boolean;
  onUnlockAudio?: () => void;
  isMuted?: () => boolean;
  isAwaitingGesture?: () => boolean;
  onOpenServer?: () => void;
  onOpenHelp?: () => void;
  onStartSfx?: () => void;
  onClickSfx?: () => void;
}

export interface TitleMenuSnapshot {
  visible: boolean;
  starting: boolean;
  ready: boolean;
  pendingStart: boolean;
  bootError: string | null;
  scene: TitleSceneId;
  rosterCount: number;
  serverStatus: "local" | "connecting" | "online";
  authGateState: TitleAuthGateState;
  authUsername: string | null;
}

export class TitleMenuController {
  private readonly rootEl: HTMLElement | null;
  private readonly cb: TitleMenuCallbacks;
  private visible = false;
  private starting = false;
  private ready = true;
  private pendingStart = false;
  private bootError: string | null = null;
  private activeScene: TitleSceneId = "campus";
  private rosterCount = 0;
  private serverStatus: "local" | "connecting" | "online" = "local";
  private authGateState: TitleAuthGateState;
  private authUsername: string | null = null;
  private sceneTimer: ReturnType<typeof setInterval> | null = null;
  private readonly onKeyDownBound: (e: KeyboardEvent) => void;

  constructor(rootEl: HTMLElement | null, cb: TitleMenuCallbacks) {
    this.rootEl = rootEl;
    this.cb = cb;
    // Default to checking only when an auth gate callback is wired; otherwise stay backward-compatible.
    this.authGateState = cb.onRequireAuth ? "checking" : "offline_guest";
    this.onKeyDownBound = (e: KeyboardEvent) => {
      if (!this.visible || this.starting || this.cb.isAuthModalOpen?.()) return;
      const target = e.target as HTMLElement | null;
      if (
        target?.tagName === "INPUT" ||
        target?.tagName === "TEXTAREA" ||
        target?.tagName === "SELECT"
      ) {
        return;
      }
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        void this.triggerStart();
      }
    };
    if (typeof window !== "undefined") {
      window.addEventListener("keydown", this.onKeyDownBound);
    }
    this.bindEvents();
    this.syncDom();
  }

  public isVisible(): boolean {
    return this.visible;
  }

  public getSnapshot(): TitleMenuSnapshot {
    return {
      visible: this.visible,
      starting: this.starting,
      ready: this.ready,
      pendingStart: this.pendingStart,
      bootError: this.bootError,
      scene: this.activeScene,
      rosterCount: this.rosterCount,
      serverStatus: this.serverStatus,
      authGateState: this.authGateState,
      authUsername: this.authUsername,
    };
  }

  public setReady(ready: boolean): void {
    this.ready = ready;
    if (ready) {
      this.bootError = null;
    }
    this.syncDom();
    this.tryDrainPendingStart();
  }

  public setAuthState(state: TitleAuthGateState, username?: string | null): void {
    this.authGateState = state;
    this.authUsername = state === "authenticated" ? username ?? this.authUsername : null;
    this.syncDom();
    this.tryDrainPendingStart();
  }

  private tryDrainPendingStart(): void {
    if (!this.pendingStart || !this.visible || this.starting || !this.ready) return;
    if (this.authGateState === "checking") return;
    if (this.authGateState === "required") {
      this.pendingStart = false;
      this.syncDom();
      this.cb.onRequireAuth?.();
      return;
    }
    this.pendingStart = false;
    void this.triggerStart();
  }

  public setBootError(message: string | null): void {
    this.bootError = message;
    this.pendingStart = false;
    this.syncDom();
  }

  public setRosterCount(count: number): void {
    this.rosterCount = Math.max(0, Math.floor(Number.isFinite(count) ? count : 0));
    this.syncDom();
  }

  public setServerStatus(status: "local" | "connecting" | "online"): void {
    this.serverStatus = status;
    this.syncDom();
  }

  public setScene(scene: TitleSceneId): void {
    if (!TITLE_SCENES.some((s) => s.id === scene)) return;
    this.activeScene = scene;
    this.syncDom();
  }

  public syncMuteButton(): void {
    const btn = this.rootEl?.querySelector<HTMLButtonElement>("[data-tm-mute]");
    if (!btn) return;
    const muted = this.cb.isMuted?.() ?? false;
    const waiting = !muted && (this.cb.isAwaitingGesture?.() ?? false);
    btn.textContent = muted ? "🔇" : waiting ? "🎵" : "🔊";
    btn.classList.toggle("is-waiting", waiting);
    btn.setAttribute("aria-pressed", String(!muted));
    btn.title = muted
      ? "Unmute Music"
      : waiting
        ? "Click to enable Title Music"
        : "Mute Music";
  }

  public open(): void {
    this.visible = true;
    this.starting = false;
    if (this.rootEl) {
      this.rootEl.hidden = false;
      this.rootEl.classList.remove("is-leaving");
      this.rootEl.classList.add("is-open");
      this.rootEl.setAttribute("aria-hidden", "false");
    }
    if (typeof document !== "undefined") {
      document.body.classList.add("title-menu-active");
    }
    this.syncMuteButton();
    this.syncDom();
    this.startAutoRotate();
  }

  public async triggerStart(): Promise<void> {
    if (!this.visible || this.starting || this.cb.isAuthModalOpen?.()) return;
    if (this.bootError) {
      if (typeof window !== "undefined") window.location.reload();
      return;
    }
    if (this.authGateState === "required" && this.cb.onRequireAuth) {
      this.cb.onClickSfx?.();
      this.cb.onRequireAuth();
      return;
    }
    if (!this.ready || this.authGateState === "checking") {
      this.pendingStart = true;
      this.cb.onClickSfx?.();
      this.syncDom();
      return;
    }
    this.starting = true;
    this.pendingStart = false;
    this.stopAutoRotate();
    this.cb.onStartSfx?.();

    if (this.rootEl) {
      this.rootEl.classList.add("is-leaving");
    }

    // Brief radiant sky-white flash beat inspired by Blue Archive's start transition
    await new Promise<void>((resolve) => setTimeout(resolve, 640));

    this.visible = false;
    this.starting = false;
    if (this.rootEl) {
      this.rootEl.classList.remove("is-open", "is-leaving");
      this.rootEl.hidden = true;
      this.rootEl.setAttribute("aria-hidden", "true");
    }
    if (typeof document !== "undefined") {
      document.body.classList.remove("title-menu-active");
    }
    await this.cb.onStart();
  }

  public dispose(): void {
    this.stopAutoRotate();
    if (typeof window !== "undefined") {
      window.removeEventListener("keydown", this.onKeyDownBound);
    }
  }

  private startAutoRotate(): void {
    this.stopAutoRotate();
    this.sceneTimer = setInterval(() => {
      if (!this.visible || this.starting) return;
      const idx = TITLE_SCENES.findIndex((s) => s.id === this.activeScene);
      const next = TITLE_SCENES[(idx + 1) % TITLE_SCENES.length];
      this.setScene(next.id);
    }, 9500);
    const maybeUnref = this.sceneTimer as unknown as { unref?: () => void };
    if (typeof maybeUnref.unref === "function") maybeUnref.unref();
  }

  private stopAutoRotate(): void {
    if (this.sceneTimer) {
      clearInterval(this.sceneTimer);
      this.sceneTimer = null;
    }
  }

  private bindEvents(): void {
    if (!this.rootEl) return;
    this.rootEl.addEventListener("click", (e) => {
      const target = e.target as HTMLElement | null;
      if (!target) return;

      // Ignore clicks inside the Title Auth or Account Settings modals
      if (target.closest("#el-title-auth-modal") || target.closest("#el-account-settings-modal")) {
        return;
      }

      if (target.closest("[data-tm-account-settings]")) {
        e.stopPropagation();
        this.cb.onClickSfx?.();
        this.cb.onOpenAccountSettings?.();
        return;
      }

      if (target.closest("[data-tm-account]")) {
        e.stopPropagation();
        this.cb.onClickSfx?.();
        this.cb.onOpenAuth?.();
        return;
      }

      const dot = target.closest<HTMLButtonElement>("[data-tm-scene]");
      if (dot?.dataset.tmScene) {
        e.stopPropagation();
        this.cb.onClickSfx?.();
        this.setScene(dot.dataset.tmScene as TitleSceneId);
        this.startAutoRotate();
        return;
      }
      if (target.closest("[data-tm-mute]")) {
        e.stopPropagation();
        const muted = this.cb.isMuted?.() ?? false;
        const waiting = !muted && (this.cb.isAwaitingGesture?.() ?? false);
        if (waiting && this.cb.onUnlockAudio) {
          this.cb.onUnlockAudio();
        } else {
          this.cb.onToggleMute?.();
        }
        this.syncMuteButton();
        return;
      }
      if (target.closest("[data-tm-server]")) {
        e.stopPropagation();
        this.cb.onClickSfx?.();
        this.cb.onOpenServer?.();
        return;
      }
      if (target.closest("[data-tm-help]")) {
        e.stopPropagation();
        this.cb.onClickSfx?.();
        this.cb.onOpenHelp?.();
        return;
      }
      // Iconic Blue Archive behavior: clicking/tapping anywhere on the open vista enters or opens Auth Gate!
      void this.triggerStart();
    });
  }

  private syncDom(): void {
    if (!this.rootEl) return;
    this.rootEl.setAttribute("data-scene", this.activeScene);
    this.rootEl.setAttribute("data-auth-gate", this.authGateState);
    this.rootEl.querySelectorAll<HTMLButtonElement>("[data-tm-scene]").forEach((dot) => {
      const active = dot.dataset.tmScene === this.activeScene;
      dot.classList.toggle("is-active", active);
      dot.setAttribute("aria-pressed", String(active));
    });
    const sceneLabel = this.rootEl.querySelector<HTMLElement>("[data-tm-scene-label]");
    if (sceneLabel) {
      const spec = TITLE_SCENES.find((s) => s.id === this.activeScene) ?? TITLE_SCENES[0];
      sceneLabel.textContent = spec.label.toUpperCase();
    }
    const rosterEl = this.rootEl.querySelector<HTMLElement>("[data-tm-roster]");
    if (rosterEl) {
      rosterEl.textContent =
        this.rosterCount === 1 ? "1 Hero Ready" : `${this.rosterCount} Heroes Ready`;
    }

    const accountBtn = this.rootEl.querySelector<HTMLButtonElement>("[data-tm-account]");
    if (accountBtn) {
      accountBtn.dataset.authState = this.authGateState;
      const lbl = accountBtn.querySelector<HTMLElement>("[data-tm-account-label]");
      if (lbl) {
        if (this.authGateState === "authenticated" && this.authUsername) {
          lbl.textContent = `@${this.authUsername}`;
        } else if (this.authGateState === "checking") {
          lbl.textContent = "Checking...";
        } else {
          lbl.textContent = "Sign In";
        }
      }
    }
    const settingsBtn = this.rootEl.querySelector<HTMLButtonElement>("[data-tm-account-settings]");
    if (settingsBtn) {
      settingsBtn.hidden = this.authGateState !== "authenticated";
    }

    const startBtn = this.rootEl.querySelector<HTMLButtonElement>("[data-tm-start]");
    if (startBtn) {
      startBtn.classList.toggle(
        "is-preparing",
        (!this.ready || this.authGateState === "checking") && !this.bootError
      );
      startBtn.classList.toggle("is-error", Boolean(this.bootError));
      startBtn.classList.toggle("is-auth-locked", this.authGateState === "required");
      const mainLabel = startBtn.querySelector<HTMLElement>(".h3-tm-start-text b");
      const subLabel = startBtn.querySelector<HTMLElement>(".h3-tm-start-text small");
      if (mainLabel && subLabel) {
        if (this.bootError) {
          mainLabel.textContent = "UNABLE TO ENTER · RETRY";
          subLabel.textContent = this.bootError;
        } else if (!this.ready || this.authGateState === "checking") {
          mainLabel.textContent = this.pendingStart
            ? "ENTERING SANCTUARY..."
            : "PREPARING REALM...";
          subLabel.textContent = this.pendingStart
            ? "OPENING AS SOON AS READY"
            : "SYNCHRONIZING REALM · TAP TO ENTER";
        } else if (this.authGateState === "required") {
          mainLabel.textContent = "SIGN IN TO START";
          subLabel.textContent = "TAP TO SIGN IN OR CREATE ACCOUNT";
        } else if (this.authGateState === "authenticated" && this.authUsername) {
          mainLabel.textContent = "TOUCH TO START";
          subLabel.textContent = `SIGNED IN AS @${this.authUsername.toUpperCase()} · TAP TO ENTER`;
        } else {
          mainLabel.textContent = "TOUCH TO START";
          subLabel.textContent = "LOCAL SAVE · TAP ANYWHERE OR PRESS ENTER";
        }
      }
    }
    const srvEl = this.rootEl.querySelector<HTMLElement>("[data-tm-server]");
    if (srvEl) {
      srvEl.textContent =
        this.serverStatus === "online"
          ? "● ONLINE"
          : this.serverStatus === "connecting"
            ? "◐ SYNC"
            : "○ OFFLINE";
      srvEl.dataset.status = this.serverStatus;
    }
  }
}
