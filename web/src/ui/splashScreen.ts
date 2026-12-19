/**
 * Boot Splash Screen Controller (`SplashScreenController`).
 *
 * Drives the zero-FOUC `#el-splash` overlay embedded in `index.html`, updating
 * weighted stage progress, status detail, and error recovery before fading out
 * smoothly once the critical boot path (WASM + Lobby + 3D Stage) is ready.
 */

export type SplashStageStatus = "pending" | "active" | "done" | "error";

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
  stages: ReadonlyArray<SplashStage>;
}

export interface SplashStageInput {
  id: string;
  label: string;
  weight: number;
}

const DEFAULT_STAGES: SplashStageInput[] = [
  { id: "wasm", label: "WASM Core", weight: 25 },
  { id: "manifests", label: "Asset Manifests", weight: 25 },
  { id: "lobby", label: "Character Lobby", weight: 25 },
  { id: "stage", label: "3D Hero Stage", weight: 25 },
];

export class SplashScreenController {
  private readonly rootEl: HTMLElement | null;
  private readonly barFillEl: HTMLElement | null;
  private readonly pctEl: HTMLElement | null;
  private readonly statusEl: HTMLElement | null;
  private readonly detailEl: HTMLElement | null;
  private readonly stagesEl: HTMLElement | null;
  private readonly errorBoxEl: HTMLElement | null;
  private readonly errorTextEl: HTMLElement | null;
  private readonly retryBtnEl: HTMLButtonElement | null;

  private readonly startTimeMs: number;
  private readonly stages: SplashStage[];
  private visible = true;
  private dismissed = false;
  private progress = 4;
  private statusLabel = "Initializing HEAV3NS-CLIENT...";
  private detail = "Booting browser-native WebGL2 + WebAssembly runtime";
  private error: string | null = null;
  private hideTimer: ReturnType<typeof setTimeout> | null = null;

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
    this.syncDom();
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
    this.statusLabel = `Loading ${stage.label}...`;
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
      this.statusLabel = `Loading ${nextActive.label}...`;
    } else if (this.stages.every((s) => s.status === "done")) {
      this.statusLabel = "Ready";
    }
    this.recomputeProgress();
    this.syncDom();
  }

  public setError(message: string, stageId?: string): void {
    this.error = message;
    this.statusLabel = "Startup Failed";
    this.detail = "Unable to initialize HEAV3NS-CLIENT";
    if (stageId) {
      const st = this.stages.find((s) => s.id === stageId);
      if (st) st.status = "error";
    } else {
      const active = this.stages.find((s) => s.status === "active");
      if (active) active.status = "error";
    }
    this.syncDom();
  }

  public dismiss(fadeMs = 360): void {
    if (this.dismissed) return;
    this.dismissed = true;
    this.progress = 100;
    this.statusLabel = "Ready";
    for (const s of this.stages) {
      if (s.status !== "error") s.status = "done";
    }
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

  public getSnapshot(nowMs = typeof performance !== "undefined" ? performance.now() : Date.now()): SplashSnapshot {
    return {
      visible: this.visible,
      dismissed: this.dismissed,
      progress: this.progress,
      statusLabel: this.statusLabel,
      detail: this.detail,
      error: this.error,
      elapsedMs: Math.max(0, Math.round(nowMs - this.startTimeMs)),
      stages: this.stages.map((s) => ({ ...s })),
    };
  }

  public dispose(): void {
    if (this.hideTimer !== null) {
      clearTimeout(this.hideTimer);
      this.hideTimer = null;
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

  private syncDom(): void {
    if (!this.rootEl) return;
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
    if (this.stagesEl) {
      this.stagesEl.innerHTML = this.stages
        .map((s) => {
          const icon =
            s.status === "done"
              ? "✓"
              : s.status === "error"
                ? "✕"
                : s.status === "active"
                  ? "◆"
                  : "○";
          return `<span class="el-splash-chip is-${s.status}" data-stage="${s.id}"><span class="el-splash-chip-ico" aria-hidden="true">${icon}</span>${s.label}</span>`;
        })
        .join("");
    }
    if (this.errorBoxEl && this.errorTextEl) {
      if (this.error) {
        this.errorBoxEl.hidden = false;
        this.errorTextEl.textContent = this.error;
      } else {
        this.errorBoxEl.hidden = true;
      }
    }
  }
}
