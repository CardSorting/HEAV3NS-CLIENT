/**
 * HEAV3NS Photo Mode & Celestial Camera Studio (`photoModeUi.ts`).
 *
 * Full-screen non-destructive photography overlay allowing players to frame
 * their live 3D character, pick camera presets, atmosphere/weather overrides,
 * frames (`Clean` / `Polaroid` / `SSR Card` / `Postcard` / `Cinema`), color
 * grading filters, custom captions, and export crisp PNG snapshots with an
 * optional HEAV3NS celestial watermark.
 */
import {
  ATMOSPHERE_CHOICES,
  WEATHER_CHOICES,
  ATMOSPHERE_PRESETS,
  WEATHER_SPECS,
  type AtmosphereChoice,
  type WeatherChoice,
} from "../scene/atmosphereEngine.ts";
import {
  PHOTO_CAMERA_PRESETS,
  PHOTO_FILTER_PRESETS,
  PHOTO_FRAME_PRESETS,
  PhotoModeState,
  type PhotoCameraPresetId,
  type PhotoFilterId,
  type PhotoFrameId,
} from "../photo/photoModeState.ts";

export interface PhotoModeCallbacks {
  getCanvas: () => HTMLCanvasElement | null;
  getZoneDisplayName: () => string;
  getHeroDisplayName: () => string;
  getAtmosphereChoice: () => AtmosphereChoice;
  getWeatherChoice: () => WeatherChoice;
  onSetAtmosphere: (choice: AtmosphereChoice) => void;
  onSetWeather: (choice: WeatherChoice) => void;
  onApplyCameraPreset: (preset: PhotoCameraPresetId) => void;
  onCyclePose: () => void;
  onBeforeCapture?: () => void;
  onShutterSfx?: () => void;
  onClickSfx?: () => void;
  onOpenChange?: (open: boolean) => void;
}

export class PhotoModeController {
  public readonly state = new PhotoModeState();
  private readonly root: HTMLElement;
  private readonly cb: PhotoModeCallbacks;
  private flashEl: HTMLElement | null = null;
  private frameEl: HTMLElement | null = null;
  private toastEl: HTMLElement | null = null;

  constructor(cb: PhotoModeCallbacks) {
    this.cb = cb;
    const existing = document.getElementById("el-photo-mode");
    this.root = existing ?? document.createElement("div");
    this.root.id = "el-photo-mode";
    this.root.className = "h3-photo-overlay";
    this.root.hidden = true;
    this.root.setAttribute("role", "dialog");
    this.root.setAttribute("aria-label", "HEAV3NS Celestial Camera");
    if (!existing) document.body.appendChild(this.root);

    this.root.innerHTML = `
      <div class="h3-photo-frame" data-frame="polaroid" aria-hidden="true">
        <div class="h3-photo-frame-top">
          <span class="h3-photo-frame-badge">✦ HEAV3NS</span>
          <span class="h3-photo-frame-zone"></span>
        </div>
        <div class="h3-photo-frame-bottom">
          <span class="h3-photo-frame-caption"></span>
          <span class="h3-photo-frame-mark">ASTRALYN · CELESTIAL CAMERA</span>
        </div>
      </div>
      <div class="h3-photo-flash" aria-hidden="true"></div>
      <div class="h3-photo-toast" hidden></div>
      <div class="h3-photo-topbar">
        <div class="h3-photo-title"><span>📸</span> Celestial Camera</div>
        <div class="h3-photo-top-actions">
          <button type="button" class="h3-photo-chip" data-pm-pose>🎭 Next Pose</button>
          <button type="button" class="h3-photo-btn-close" data-pm-close>✕ Exit</button>
        </div>
      </div>
      <div class="h3-photo-dock">
        <div class="h3-photo-row">
          <span class="h3-photo-lbl">Angle</span>
          <div class="h3-photo-pills" data-pm-angles></div>
          <span class="h3-photo-lbl">Frame</span>
          <div class="h3-photo-pills" data-pm-frames></div>
        </div>
        <div class="h3-photo-row">
          <span class="h3-photo-lbl">Filter</span>
          <div class="h3-photo-pills" data-pm-filters></div>
          <span class="h3-photo-lbl">Sky</span>
          <select class="h3-photo-sel" data-pm-sky aria-label="Sky Preset"></select>
          <select class="h3-photo-sel" data-pm-weather aria-label="Weather Preset"></select>
        </div>
        <div class="h3-photo-row h3-photo-row-capture">
          <input class="h3-photo-caption-inp" data-pm-caption maxlength="48" placeholder="Add a caption..." aria-label="Photo caption" />
          <label class="h3-photo-toggle"><input type="checkbox" data-pm-watermark checked /> Watermark</label>
          <button type="button" class="h3-photo-shutter" data-pm-capture><span>✦</span> Capture PNG</button>
        </div>
      </div>
    `;

    this.flashEl = this.root.querySelector(".h3-photo-flash");
    this.frameEl = this.root.querySelector(".h3-photo-frame");
    this.toastEl = this.root.querySelector(".h3-photo-toast");
    this.populateControls();
    this.bindEvents();
  }

  public isOpen(): boolean {
    return this.state.isOpen();
  }

  public open(): void {
    if (this.state.isOpen()) return;
    this.state.setOpen(true);
    this.root.hidden = false;
    document.body.classList.add("photo-mode-active");
    this.cb.onClickSfx?.();
    this.cb.onOpenChange?.(true);
    this.cb.onApplyCameraPreset(this.state.getSnapshot().cameraPreset);
    this.syncVisuals();
  }

  public close(): void {
    if (!this.state.isOpen()) return;
    this.state.setOpen(false);
    this.root.hidden = true;
    document.body.classList.remove("photo-mode-active");
    const canvas = this.cb.getCanvas();
    if (canvas) {
      canvas.style.filter = "";
      canvas.style.transform = "";
    }
    this.cb.onClickSfx?.();
    this.cb.onOpenChange?.(false);
  }

  public toggle(): void {
    if (this.state.isOpen()) this.close();
    else this.open();
  }

  private populateControls(): void {
    const angles = this.root.querySelector<HTMLElement>("[data-pm-angles]");
    if (angles) {
      angles.innerHTML = PHOTO_CAMERA_PRESETS.map(
        (p) => `<button type="button" class="h3-photo-chip" data-angle="${p.id}">${p.icon} ${p.label}</button>`
      ).join("");
    }
    const frames = this.root.querySelector<HTMLElement>("[data-pm-frames]");
    if (frames) {
      frames.innerHTML = PHOTO_FRAME_PRESETS.map(
        (f) => `<button type="button" class="h3-photo-chip" data-frame="${f.id}">${f.icon} ${f.label}</button>`
      ).join("");
    }
    const filters = this.root.querySelector<HTMLElement>("[data-pm-filters]");
    if (filters) {
      filters.innerHTML = PHOTO_FILTER_PRESETS.map(
        (f) => `<button type="button" class="h3-photo-chip" data-filter="${f.id}">${f.label}</button>`
      ).join("");
    }
    const skySel = this.root.querySelector<HTMLSelectElement>("[data-pm-sky]");
    if (skySel) {
      skySel.innerHTML = ATMOSPHERE_CHOICES.map((id) => {
        const label = id === "auto" ? "Auto Sky" : `${ATMOSPHERE_PRESETS[id].icon} ${ATMOSPHERE_PRESETS[id].label}`;
        return `<option value="${id}">${label}</option>`;
      }).join("");
    }
    const weatherSel = this.root.querySelector<HTMLSelectElement>("[data-pm-weather]");
    if (weatherSel) {
      weatherSel.innerHTML = WEATHER_CHOICES.map((id) => {
        const label = id === "auto" ? "Auto Weather" : `${WEATHER_SPECS[id].icon} ${WEATHER_SPECS[id].label}`;
        return `<option value="${id}">${label}</option>`;
      }).join("");
    }
  }

  private bindEvents(): void {
    this.root.querySelector("[data-pm-close]")?.addEventListener("click", () => this.close());
    this.root.querySelector("[data-pm-pose]")?.addEventListener("click", () => {
      this.cb.onClickSfx?.();
      this.cb.onCyclePose();
    });
    this.root.querySelector("[data-pm-capture]")?.addEventListener("click", () => void this.captureSnapshot());

    this.root.addEventListener("click", (e) => {
      const target = e.target as HTMLElement | null;
      if (!target) return;
      const angleBtn = target.closest<HTMLButtonElement>("[data-angle]");
      if (angleBtn?.dataset.angle) {
        const preset = angleBtn.dataset.angle as PhotoCameraPresetId;
        this.state.setCameraPreset(preset);
        this.cb.onClickSfx?.();
        this.cb.onApplyCameraPreset(preset);
        this.syncVisuals();
        return;
      }
      const frameBtn = target.closest<HTMLButtonElement>("[data-frame]");
      if (frameBtn?.dataset.frame) {
        this.state.setFrame(frameBtn.dataset.frame as PhotoFrameId);
        this.cb.onClickSfx?.();
        this.syncVisuals();
        return;
      }
      const filterBtn = target.closest<HTMLButtonElement>("[data-filter]");
      if (filterBtn?.dataset.filter) {
        this.state.setFilter(filterBtn.dataset.filter as PhotoFilterId);
        this.cb.onClickSfx?.();
        this.syncVisuals();
      }
    });

    this.root.querySelector<HTMLSelectElement>("[data-pm-sky]")?.addEventListener("change", (e) => {
      const val = (e.target as HTMLSelectElement).value as AtmosphereChoice;
      this.cb.onClickSfx?.();
      this.cb.onSetAtmosphere(val);
    });
    this.root.querySelector<HTMLSelectElement>("[data-pm-weather]")?.addEventListener("change", (e) => {
      const val = (e.target as HTMLSelectElement).value as WeatherChoice;
      this.cb.onClickSfx?.();
      this.cb.onSetWeather(val);
    });
    this.root.querySelector<HTMLInputElement>("[data-pm-caption]")?.addEventListener("input", (e) => {
      this.state.setCaption((e.target as HTMLInputElement).value);
      this.syncVisuals();
    });
    this.root.querySelector<HTMLInputElement>("[data-pm-watermark]")?.addEventListener("change", (e) => {
      this.state.setShowWatermark((e.target as HTMLInputElement).checked);
      this.syncVisuals();
    });
  }

  private syncVisuals(): void {
    const snap = this.state.getSnapshot();
    const canvas = this.cb.getCanvas();
    if (canvas) {
      canvas.style.filter = this.state.getCssFilter();
    }
    this.root.querySelectorAll<HTMLButtonElement>("[data-angle]").forEach((b) =>
      b.classList.toggle("is-active", b.dataset.angle === snap.cameraPreset)
    );
    this.root.querySelectorAll<HTMLButtonElement>("[data-frame]").forEach((b) =>
      b.classList.toggle("is-active", b.dataset.frame === snap.frame)
    );
    this.root.querySelectorAll<HTMLButtonElement>("[data-filter]").forEach((b) =>
      b.classList.toggle("is-active", b.dataset.filter === snap.filter)
    );
    const skySel = this.root.querySelector<HTMLSelectElement>("[data-pm-sky]");
    if (skySel) skySel.value = this.cb.getAtmosphereChoice();
    const weatherSel = this.root.querySelector<HTMLSelectElement>("[data-pm-weather]");
    if (weatherSel) weatherSel.value = this.cb.getWeatherChoice();

    if (this.frameEl) {
      this.frameEl.dataset.frame = snap.frame;
      this.frameEl.classList.toggle("no-watermark", !snap.showWatermark);
      const zoneEl = this.frameEl.querySelector<HTMLElement>(".h3-photo-frame-zone");
      if (zoneEl) zoneEl.textContent = this.cb.getZoneDisplayName();
      const capEl = this.frameEl.querySelector<HTMLElement>(".h3-photo-frame-caption");
      if (capEl) capEl.textContent = snap.caption || `${this.cb.getHeroDisplayName()} · ${this.cb.getZoneDisplayName()}`;
    }
  }

  private async captureSnapshot(): Promise<void> {
    const src = this.cb.getCanvas();
    if (!src) {
      this.showToast("Canvas unavailable for snapshot.");
      return;
    }
    this.cb.onShutterSfx?.();
    if (this.flashEl) {
      this.flashEl.classList.remove("is-flashing");
      void this.flashEl.offsetWidth;
      this.flashEl.classList.add("is-flashing");
    }

    const snap = this.state.getSnapshot();
    const w = src.width || 1280;
    const h = src.height || 720;
    const padX =
      snap.frame === "polaroid"
        ? Math.round(w * 0.035)
        : snap.frame === "gacha_ssr"
          ? Math.round(w * 0.028)
          : snap.frame === "postcard"
            ? Math.round(w * 0.03)
            : 0;
    const padTop =
      snap.frame === "polaroid"
        ? Math.round(h * 0.045)
        : snap.frame === "gacha_ssr"
          ? Math.round(h * 0.04)
          : snap.frame === "postcard"
            ? Math.round(h * 0.035)
            : snap.frame === "cinema"
              ? Math.round(h * 0.1)
              : 0;
    const padBot =
      snap.frame === "polaroid"
        ? Math.round(h * 0.12)
        : snap.frame === "gacha_ssr"
          ? Math.round(h * 0.085)
          : snap.frame === "postcard"
            ? Math.round(h * 0.095)
            : snap.frame === "cinema"
              ? Math.round(h * 0.1)
              : 0;

    const out = document.createElement("canvas");
    out.width = w + padX * 2;
    out.height = h + padTop + padBot;
    const ctx = out.getContext("2d");
    if (!ctx) return;

    if (snap.frame === "polaroid") {
      ctx.fillStyle = "#f8f7f2";
      ctx.fillRect(0, 0, out.width, out.height);
    } else if (snap.frame === "postcard") {
      ctx.fillStyle = "#fdf8ec";
      ctx.fillRect(0, 0, out.width, out.height);
      ctx.strokeStyle = "rgba(180, 130, 62, 0.55)";
      ctx.lineWidth = Math.max(3, Math.round(w * 0.003));
      ctx.strokeRect(padX * 0.45, padTop * 0.45, out.width - padX * 0.9, out.height - padTop * 0.9);
    } else if (snap.frame === "gacha_ssr") {
      const grad = ctx.createLinearGradient(0, 0, out.width, out.height);
      grad.addColorStop(0, "#10214a");
      grad.addColorStop(0.5, "#1f1542");
      grad.addColorStop(1, "#0b1a36");
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, out.width, out.height);
      ctx.strokeStyle = "#fbbf24";
      ctx.lineWidth = Math.max(4, Math.round(w * 0.005));
      ctx.strokeRect(padX * 0.5, padTop * 0.45, out.width - padX, out.height - padTop * 0.9);
    } else if (snap.frame === "cinema") {
      ctx.fillStyle = "#04070f";
      ctx.fillRect(0, 0, out.width, out.height);
    }

    // Force a fresh synchronous WebGL2 draw right before drawImage so PNG is never blank
    // even with preserveDrawingBuffer: false.
    this.cb.onBeforeCapture?.();

    ctx.save();
    ctx.filter = this.state.getCssFilter();
    ctx.drawImage(src, padX, padTop, w, h);
    ctx.restore();

    if (snap.showWatermark || snap.caption) {
      const darkText = snap.frame === "polaroid" || snap.frame === "postcard";
      const label = snap.caption || `${this.cb.getHeroDisplayName()} · ${this.cb.getZoneDisplayName()}`;
      ctx.font = `600 ${Math.max(18, Math.round(h * 0.032))}px "Segoe UI", system-ui, sans-serif`;
      ctx.fillStyle = darkText ? "#1e293b" : "rgba(248, 250, 252, 0.94)";
      ctx.textBaseline = "middle";
      if (snap.frame === "polaroid" || snap.frame === "postcard" || snap.frame === "gacha_ssr" || snap.frame === "cinema") {
        ctx.fillText(label, Math.max(24, padX + 8), h + padTop + padBot * 0.5);
        if (snap.showWatermark) {
          ctx.textAlign = "right";
          ctx.fillStyle = darkText ? "#b45309" : "#fde68a";
          ctx.fillText(
            snap.frame === "postcard" ? `✦ ${this.cb.getZoneDisplayName().toUpperCase()} · HEAV3NS` : "✦ HEAV3NS",
            out.width - Math.max(24, padX + 8),
            h + padTop + padBot * 0.5
          );
        }
      } else if (snap.showWatermark) {
        ctx.textAlign = "right";
        ctx.fillText("✦ HEAV3NS", out.width - 28, out.height - 28);
      }
    }

    try {
      const dataUrl = out.toDataURL("image/png");
      const a = document.createElement("a");
      a.href = dataUrl;
      a.download = `heav3ns_${Date.now()}.png`;
      a.click();
      this.showToast("✦ Snapshot saved as PNG!");
    } catch {
      this.showToast("Snapshot failed (canvas tainted).");
    }
  }

  private showToast(msg: string): void {
    if (!this.toastEl) return;
    this.toastEl.textContent = msg;
    this.toastEl.hidden = false;
    setTimeout(() => {
      if (this.toastEl) this.toastEl.hidden = true;
    }, 2400);
  }
}
