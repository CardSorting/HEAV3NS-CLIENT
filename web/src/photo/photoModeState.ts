/**
 * Pure State & Preset Catalog for the HEAV3NS Photo Mode & Celestial Camera Studio (`photoModeState.ts`).
 *
 * Allows players to capture stylized, shareable snapshots of their styled avatar,
 * companions, and towns with custom frames, color grades, camera angles, captions,
 * and optional HEAV3NS celestial watermark — zero server round-trips.
 */

export type PhotoCameraPresetId =
  | "full_runway"
  | "hero_bust"
  | "low_dramatic"
  | "wide_scenic"
  | "side_profile";

export type PhotoFrameId = "clean" | "polaroid" | "gacha_ssr" | "postcard" | "cinema";

export type PhotoFilterId =
  | "natural"
  | "warm_film"
  | "anime_vivid"
  | "starlight"
  | "pastel_dream"
  | "noir_gold";

export interface PhotoCameraPreset {
  id: PhotoCameraPresetId;
  label: string;
  icon: string;
  zoom: number;
  pitchOffset: number;
}

export interface PhotoFramePreset {
  id: PhotoFrameId;
  label: string;
  icon: string;
}

export interface PhotoFilterPreset {
  id: PhotoFilterId;
  label: string;
  cssFilter: string;
}

export const PHOTO_CAMERA_PRESETS: readonly PhotoCameraPreset[] = Object.freeze([
  { id: "full_runway", label: "Full Look", icon: "🧍", zoom: 1.15, pitchOffset: 0 },
  { id: "hero_bust", label: "Portrait", icon: "📸", zoom: 1.95, pitchOffset: 0.08 },
  { id: "low_dramatic", label: "Heroic", icon: "✨", zoom: 1.4, pitchOffset: -0.18 },
  { id: "wide_scenic", label: "Scenic", icon: "🌄", zoom: 0.78, pitchOffset: 0.05 },
  { id: "side_profile", label: "Profile", icon: "🌙", zoom: 1.5, pitchOffset: 0.02 },
]);

export const PHOTO_FRAME_PRESETS: readonly PhotoFramePreset[] = Object.freeze([
  { id: "clean", label: "Clean", icon: "◻️" },
  { id: "polaroid", label: "Polaroid", icon: "🖼️" },
  { id: "gacha_ssr", label: "SSR Card", icon: "💎" },
  { id: "postcard", label: "Postcard", icon: "✉️" },
  { id: "cinema", label: "Cinema", icon: "🎬" },
]);

export const PHOTO_FILTER_PRESETS: readonly PhotoFilterPreset[] = Object.freeze([
  { id: "natural", label: "Natural", cssFilter: "none" },
  { id: "warm_film", label: "Warm Film", cssFilter: "sepia(0.18) saturate(1.18) contrast(1.04) brightness(1.03)" },
  { id: "anime_vivid", label: "Anime Vivid", cssFilter: "saturate(1.28) contrast(1.08) brightness(1.04)" },
  { id: "starlight", label: "Starlight", cssFilter: "hue-rotate(-8deg) saturate(1.12) contrast(1.06) brightness(0.98)" },
  { id: "pastel_dream", label: "Pastel", cssFilter: "saturate(0.92) contrast(0.95) brightness(1.08)" },
  { id: "noir_gold", label: "Noir Gold", cssFilter: "grayscale(0.75) sepia(0.28) contrast(1.18) brightness(0.98)" },
]);

export interface PhotoModeSnapshot {
  open: boolean;
  cameraPreset: PhotoCameraPresetId;
  frame: PhotoFrameId;
  filter: PhotoFilterId;
  caption: string;
  showWatermark: boolean;
  tiltDeg: number;
  exposure: number;
}

export class PhotoModeState {
  private open = false;
  private cameraPreset: PhotoCameraPresetId = "full_runway";
  private frame: PhotoFrameId = "polaroid";
  private filter: PhotoFilterId = "anime_vivid";
  private caption = "";
  private showWatermark = true;
  private tiltDeg = 0;
  private exposure = 1.0;

  public isOpen(): boolean {
    return this.open;
  }

  public setOpen(open: boolean): void {
    this.open = Boolean(open);
  }

  public toggle(): boolean {
    this.open = !this.open;
    return this.open;
  }

  public setCameraPreset(preset: PhotoCameraPresetId): void {
    if (PHOTO_CAMERA_PRESETS.some((p) => p.id === preset)) this.cameraPreset = preset;
  }

  public setFrame(frame: PhotoFrameId): void {
    if (PHOTO_FRAME_PRESETS.some((f) => f.id === frame)) this.frame = frame;
  }

  public setFilter(filter: PhotoFilterId): void {
    if (PHOTO_FILTER_PRESETS.some((f) => f.id === filter)) this.filter = filter;
  }

  public setCaption(caption: string): void {
    this.caption = String(caption || "").replace(/[\r\n\t]+/g, " ").trim().slice(0, 48);
  }

  public setShowWatermark(show: boolean): void {
    this.showWatermark = Boolean(show);
  }

  public setTiltDeg(deg: number): void {
    if (!Number.isFinite(deg)) return;
    this.tiltDeg = Math.max(-12, Math.min(12, Math.round(deg)));
  }

  public setExposure(exp: number): void {
    if (!Number.isFinite(exp)) return;
    this.exposure = Math.max(0.75, Math.min(1.3, Number(exp.toFixed(2))));
  }

  public getCssFilter(): string {
    const base = PHOTO_FILTER_PRESETS.find((f) => f.id === this.filter)?.cssFilter ?? "none";
    if (Math.abs(this.exposure - 1.0) < 0.01) return base;
    return base === "none"
      ? `brightness(${this.exposure})`
      : `${base} brightness(${this.exposure})`;
  }

  public getSnapshot(): PhotoModeSnapshot {
    return {
      open: this.open,
      cameraPreset: this.cameraPreset,
      frame: this.frame,
      filter: this.filter,
      caption: this.caption,
      showWatermark: this.showWatermark,
      tiltDeg: this.tiltDeg,
      exposure: this.exposure,
    };
  }
}
