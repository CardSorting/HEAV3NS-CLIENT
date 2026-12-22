/**
 * Boot Splash Screen Controller (`SplashScreenController`).
 *
 * Drives the full-bleed `#el-splash` cinematic overlay embedded in `index.html`,
 * updating weighted stage progress, player-facing realm copy, dual key-art
 * vista crossfade, curated world tips, and sanitized error recovery before
 * dissolving smoothly once the initial sanctuary stage is ready.
 */

export type SplashStageStatus = "pending" | "active" | "done" | "error";

export type SplashSceneId = "sky" | "portal";

export interface SplashStage {
  id: string;
  label: string;
  weight: number;
  status: SplashStageStatus;
  detail?: string;
}

export interface SplashSnapshot {
  visible: boolean;
  dismissed: boolean;
  progress: number;
  statusLabel: string;
  detail: string;
  error: string | null;
  elapsedMs: number;
  scene: SplashSceneId;
  stages: ReadonlyArray<SplashStage>;
}

export interface SplashStageInput {
  id: string;
  label: string;
  weight: number;
}

const DEFAULT_STAGES: SplashStageInput[] = [
  { id: "wasm", label: "Realm", weight: 25 },
  { id: "manifests", label: "World", weight: 25 },
  { id: "lobby", label: "Heroes", weight: 25 },
  { id: "stage", label: "Sanctuary", weight: 25 },
];

const SPLASH_SCENE_LABELS: Record<SplashSceneId, string> = {
  sky: "CELESTIAL SANCTUM",
  portal: "STARLIGHT GATE",
};

const SPLASH_TIPS: ReadonlyArray<string> = [
  "Beneath ancient sylphwood boughs, every breeze carries echoes of silver wind chimes",
  "Press N in town to travel across floating realms and villages",
  "The gilded lanterns of Oakhaven never extinguish; windkeepers relight them each dusk",
  "Press M to try on outfits and accessories in the Celestial Atelier",
  "Press F9 anytime to capture framed snapshots with Celestial Camera",
  "Every Astrolabe Gate turns in harmony with the horizon chimes of Astralyn",
  "Press I anytime to swap outfits, accessories, and gear in your Item Bag",
  "Press W to open Astral Wishes for Celestial Couture, Animated Wings, Mounts, and Spirit Pets",
  "Press Ctrl+K anytime to open the Celestial Quick Command Palette",
];

const INTERNAL_ERROR_LEAK_RE =
  /(?:elsword|elrios|wasm|webassembly|webgl|manifest|\.json|\.glb|\.kom|staging\/|http:\/\/|https:\/\/|127\.0\.0\.1|localhost|x2\.exe|ec-client|frame-data|typeerror|referenceerror|syntaxerror|error:|stack|\b404\b|\b500\b|\b503\b)/i;

const GENERIC_SAFE_ERROR =
  "Unable to enter HEAV3NS right now. Please check your connection and try again.";

export function sanitizeSplashErrorForDisplay(rawMessage: string): string {
  const trimmed = rawMessage.trim();
  if (!trimmed || INTERNAL_ERROR_LEAK_RE.test(trimmed)) {
    return GENERIC_SAFE_ERROR;
  }
  return trimmed;
}

export class SplashScreenController {
  private readonly rootEl: HTMLElement | null;
  private readonly barFillEl: HTMLElement | null;
  private readonly pctEl: HTMLElement | null;
  private readonly statusEl: HTMLElement | null;
  private readonly detailEl: HTMLElement | null;
  private readonly tipEl: HTMLElement | null;
  private readonly sceneNameEl: HTMLElement | null;
  private readonly sceneDotEls: HTMLButtonElement[];
  private readonly stagesEl: HTMLElement | null;
  private readonly errorBoxEl: HTMLElement | null;
  private readonly errorTextEl: HTMLElement | null;
  private readonly retryBtnEl: HTMLButtonElement | null;

  private readonly startTimeMs: number;
  private readonly stages: SplashStage[];
  private visible = true;
  private dismissed = false;
  private progress = 4;
  private statusLabel = "Awakening the Realm...";
  private detail = "Opening the gates to the Celestial Sanctum...";
  private error: string | null = null;
  private activeScene: SplashSceneId = "sky";
  private tipIndex = 0;
  private hideTimer: ReturnType<typeof setTimeout> | null = null;
  private tipTimer: ReturnType<typeof setInterval> | null = null;
  private sceneTimer: ReturnType<typeof setInterval> | null = null;

  constructor(
    rootEl: HTMLElement | null,
    stages: SplashStageInput[] = DEFAULT_STAGES,
    nowMs = typeof performance !== "undefined" ? performance.now() : Date.now()
  ) {
    this.rootEl = rootEl;
    this.startTimeMs = nowMs;
    this.stages = stages.map((s) => ({
      id: s.id,
      label: s.label,
      weight: Math.max(1, s.weight),
      status: "pending",
    }));

    this.barFillEl = rootEl?.querySelector<HTMLElement>("#el-splash-bar-fill") ?? null;
    this.pctEl = rootEl?.querySelector<HTMLElement>("#el-splash-pct") ?? null;
    this.statusEl = rootEl?.querySelector<HTMLElement>("#el-splash-status") ?? null;
    this.detailEl = rootEl?.querySelector<HTMLElement>("#el-splash-detail") ?? null;
    this.tipEl = rootEl?.querySelector<HTMLElement>("#el-splash-tip") ?? null;
    this.sceneNameEl = rootEl?.querySelector<HTMLElement>("#el-splash-scene-name") ?? null;
    this.sceneDotEls = rootEl
      ? Array.from(rootEl.querySelectorAll<HTMLButtonElement>(".el-splash-scene-dot"))
      : [];
    this.stagesEl = rootEl?.querySelector<HTMLElement>("#el-splash-stages") ?? null;
    this.errorBoxEl = rootEl?.querySelector<HTMLElement>("#el-splash-error") ?? null;
    this.errorTextEl = rootEl?.querySelector<HTMLElement>("#el-splash-error-text") ?? null;
    this.retryBtnEl = rootEl?.querySelector<HTMLButtonElement>("#el-splash-retry") ?? null;

    if (typeof document !== "undefined" && document.body && rootEl) {
      document.body.classList.add("splash-active");
    }
    this.retryBtnEl?.addEventListener("click", () => {
      if (typeof window !== "undefined") {
        window.location.reload();
      }
    });
    for (const btn of this.sceneDotEls) {
      btn.addEventListener("click", () => {
        const nextScene = btn.dataset.scene === "portal" ? "portal" : "sky";
        this.setScene(nextScene);
        this.resetSceneCycle();
      });
    }

    if (rootEl && typeof window !== "undefined") {
      this.startAmbientCycles();
    }
    this.syncDom();
  }

  public setScene(scene: SplashSceneId): void {
    if (this.dismissed) return;
    this.activeScene = scene;
    this.syncSceneDom();
  }

  public setStageActive(id: string, detail?: string): void {
    if (this.dismissed) return;
    const stage = this.stages.find((s) => s.id === id);
    if (!stage) return;
    if (stage.status !== "done") {
      stage.status = "active";
    }
    if (detail !== undefined) {
      stage.detail = detail;
      this.detail = detail;
    }
    this.statusLabel = `Preparing ${stage.label}...`;
    this.recomputeProgress();
    this.syncDom();
  }

  public setStageDone(id: string, detail?: string): void {
    if (this.dismissed) return;
    const stage = this.stages.find((s) => s.id === id);
    if (!stage) return;
    stage.status = "done";
    if (detail !== undefined) {
      stage.detail = detail;
      this.detail = detail;
    }
    const nextActive = this.stages.find((s) => s.status === "active");
    if (nextActive) {
      this.statusLabel = `Preparing ${nextActive.label}...`;
    } else if (this.stages.every((s) => s.status === "done")) {
      this.statusLabel = "Ready";
    }
    this.recomputeProgress();
    this.syncDom();
  }

  public setError(message: string, stageId?: string): void {
    this.error = message;
    this.statusLabel = "Startup Failed";
    this.detail = "Connection to HEAV3NS was interrupted";
    if (stageId) {
      const st = this.stages.find((s) => s.id === stageId);
      if (st) st.status = "error";
    } else {
      const active = this.stages.find((s) => s.status === "active");
      if (active) active.status = "error";
    }
    this.stopAmbientCycles();
    this.syncDom();
  }

  public dismiss(fadeMs = 980): void {
    if (this.dismissed) return;
    this.dismissed = true;
    this.progress = 100;
    this.statusLabel = "Ready";
    for (const s of this.stages) {
      if (s.status !== "error") s.status = "done";
    }
    this.stopAmbientCycles();
    this.syncDom();

    if (this.rootEl) {
      this.rootEl.classList.add("is-fading");
      this.rootEl.setAttribute("aria-hidden", "true");
    }
    if (typeof document !== "undefined" && document.body) {
      document.body.classList.remove("splash-active");
    }

    const finalize = () => {
      this.visible = false;
      this.hideTimer = null;
      if (this.rootEl) {
        this.rootEl.classList.add("is-hidden");
      }
    };

    if (fadeMs <= 0) {
      finalize();
    } else {
      this.hideTimer = setTimeout(finalize, fadeMs);
    }
  }

  /**
   * Gracefully buffers splash dismissal so fast/cached loads never snap or flash:
   * locks progress to 100%, waits for `minVisibleMs` total display time + `readyHoldMs`
   * settled beat + `settleFrames` painted frames, then slowly dissolves over `fadeMs`.
   */
  public async dismissBuffered(opts?: {
    minVisibleMs?: number;
    readyHoldMs?: number;
    fadeMs?: number;
    settleFrames?: number;
    nowMs?: () => number;
    sleep?: (ms: number) => Promise<void>;
  }): Promise<void> {
    if (this.dismissed || this.error) return;
    const minVisibleMs = opts?.minVisibleMs ?? 1250;
    const readyHoldMs = opts?.readyHoldMs ?? 360;
    const fadeMs = opts?.fadeMs ?? 980;
    const settleFrames = Math.max(0, opts?.settleFrames ?? 2);
    const getNow =
      opts?.nowMs ??
      (() => (typeof performance !== "undefined" ? performance.now() : Date.now()));
    const sleep =
      opts?.sleep ??
      ((ms: number) =>
        ms <= 0 ? Promise.resolve() : new Promise<void>((r) => setTimeout(r, ms)));

    this.progress = 100;
    this.statusLabel = "Ready";
    for (const s of this.stages) {
      if (s.status !== "error") s.status = "done";
    }
    this.syncDom();

    const elapsed = Math.max(0, getNow() - this.startTimeMs);
    const minRemaining = Math.max(0, minVisibleMs - elapsed);
    const waitMs = Math.max(readyHoldMs, minRemaining);
    if (waitMs > 0) {
      await sleep(waitMs);
    }
    if (this.dismissed || this.error) return;

    if (typeof requestAnimationFrame === "function") {
      for (let i = 0; i < settleFrames; i += 1) {
        await new Promise<void>((r) => requestAnimationFrame(() => r()));
        if (this.dismissed || this.error) return;
      }
    }

    this.dismiss(fadeMs);
  }

  public getSnapshot(nowMs = typeof performance !== "undefined" ? performance.now() : Date.now()): SplashSnapshot {
    return {
      visible: this.visible,
      dismissed: this.dismissed,
      progress: this.progress,
      statusLabel: this.statusLabel,
      detail: this.detail,
      error: this.error,
      elapsedMs: Math.max(0, Math.round(nowMs - this.startTimeMs)),
      scene: this.activeScene,
      stages: this.stages.map((s) => ({ ...s })),
    };
  }

  public dispose(): void {
    this.stopAmbientCycles();
    if (this.hideTimer !== null) {
      clearTimeout(this.hideTimer);
      this.hideTimer = null;
    }
  }

  private startAmbientCycles(): void {
    this.stopAmbientCycles();
    if (this.tipEl) {
      this.tipTimer = setInterval(() => {
        if (this.dismissed) return;
        this.tipIndex = (this.tipIndex + 1) % SPLASH_TIPS.length;
        if (this.tipEl) {
          this.tipEl.textContent = SPLASH_TIPS[this.tipIndex];
        }
      }, 4800);
    }
    this.resetSceneCycle();
  }

  private resetSceneCycle(): void {
    if (this.sceneTimer !== null) {
      clearInterval(this.sceneTimer);
      this.sceneTimer = null;
    }
    if (!this.rootEl || this.dismissed) return;
    this.sceneTimer = setInterval(() => {
      if (this.dismissed) return;
      this.activeScene = this.activeScene === "sky" ? "portal" : "sky";
      this.syncSceneDom();
    }, 8200);
  }

  private stopAmbientCycles(): void {
    if (this.tipTimer !== null) {
      clearInterval(this.tipTimer);
      this.tipTimer = null;
    }
    if (this.sceneTimer !== null) {
      clearInterval(this.sceneTimer);
      this.sceneTimer = null;
    }
  }

  private recomputeProgress(): void {
    const totalWeight = this.stages.reduce((acc, s) => acc + s.weight, 0);
    if (totalWeight <= 0) return;
    let earned = 0;
    for (const s of this.stages) {
      if (s.status === "done") {
        earned += s.weight;
      } else if (s.status === "active") {
        earned += s.weight * 0.42;
      }
    }
    const rawPct = Math.round((earned / totalWeight) * 100);
    // Monotonic progress bar (never jumps backwards)
    this.progress = Math.max(this.progress, Math.min(100, Math.max(4, rawPct)));
  }

  private syncSceneDom(): void {
    if (!this.rootEl) return;
    this.rootEl.dataset.scene = this.activeScene;
    if (this.sceneNameEl) {
      this.sceneNameEl.textContent = SPLASH_SCENE_LABELS[this.activeScene];
    }
    for (const btn of this.sceneDotEls) {
      const active = btn.dataset.scene === this.activeScene;
      btn.classList.toggle("is-active", active);
      btn.setAttribute("aria-pressed", active ? "true" : "false");
    }
  }

  private syncDom(): void {
    if (!this.rootEl) return;
    this.rootEl.dataset.progressTier =
      this.progress >= 95 ? "ready" : this.progress >= 50 ? "high" : "boot";
    this.syncSceneDom();

    if (this.barFillEl) {
      this.barFillEl.style.width = `${this.progress}%`;
    }
    if (this.pctEl) {
      this.pctEl.textContent = `${this.progress}%`;
    }
    if (this.statusEl) {
      this.statusEl.textContent = this.statusLabel;
    }
    if (this.detailEl) {
      this.detailEl.textContent = this.detail;
    }
    if (this.tipEl && !this.tipEl.textContent) {
      this.tipEl.textContent = SPLASH_TIPS[this.tipIndex];
    }
    if (this.stagesEl) {
      if (typeof document !== "undefined" && typeof document.createElement === "function") {
        this.stagesEl.replaceChildren();
        for (let i = 0; i < this.stages.length; i += 1) {
          const s = this.stages[i];
          const icon =
            s.status === "done"
              ? "✦"
              : s.status === "error"
                ? "✕"
                : s.status === "active"
                  ? "◆"
                  : "✧";
          const chip = document.createElement("span");
          chip.className = `el-splash-chip is-${s.status}`;
          chip.dataset.step = String(i + 1);

          const icoEl = document.createElement("span");
          icoEl.className = "el-splash-chip-ico";
          icoEl.setAttribute("aria-hidden", "true");
          icoEl.textContent = icon;

          const labelEl = document.createElement("span");
          labelEl.className = "el-splash-chip-label";
          labelEl.textContent = s.label;

          chip.append(icoEl, labelEl);
          this.stagesEl.appendChild(chip);
        }
      }
    }
    if (this.errorBoxEl && this.errorTextEl) {
      if (this.error) {
        this.errorBoxEl.hidden = false;
        this.errorTextEl.textContent = sanitizeSplashErrorForDisplay(this.error);
      } else {
        this.errorBoxEl.hidden = true;
      }
    }
  }
}
