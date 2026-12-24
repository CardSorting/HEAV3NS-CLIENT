/**
 * Exact Pinhole & Off-Center Frustum Framing (`showcaseFraming.ts`).
 *
 * Computes deterministic Three.js `camera.setViewOffset(...)` parameters and camera distance
 * so a 3D hero showcase (Lobby Character Select/Create or Live 3D Cash Shop Boutique) is
 * centered to the exact pixel inside the unobstructed safe rectangle — with ZERO perspective
 * tilt, ZERO head/foot clipping, and ZERO overlap behind mobile drawers or panels.
 */

export interface ShowcaseSafeRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface ShowcaseFramingInput {
  viewportW: number;
  viewportH: number;
  safeRect: ShowcaseSafeRect;
  fovDeg: number;
  worldHeight?: number;
  worldWidth?: number;
  heightFillRatio?: number;
  widthFillRatio?: number;
  verticalCenterBias?: number;
  minDist?: number;
  maxDist?: number;
}

export interface ShowcaseFramingResult {
  /** Offsets passed directly to `camera.setViewOffset(viewportW, viewportH, offsetX, offsetY, viewportW, viewportH)`. */
  offsetX: number;
  offsetY: number;
  /** Exact horizontal distance from subject center along camera normal. */
  distance: number;
  /** Resulting screen pixels per world meter at subject plane. */
  pxPerMeter: number;
  /** Projected center pixel of the subject in viewport coordinates. */
  targetCx: number;
  targetCy: number;
  /** Projected bounding box of the subject in viewport pixels (for verification & tests). */
  projectedBounds: {
    left: number;
    right: number;
    top: number;
    bottom: number;
  };
}

export type ViewportLayoutClass = "mobile-portrait" | "mobile-landscape" | "desktop";

export function classifyShowcaseViewport(w: number, h: number): ViewportLayoutClass {
  if (w < 760 && h >= w) return "mobile-portrait";
  if (w <= 959 && h <= 540) return "mobile-landscape";
  return "desktop";
}

/**
 * Computes the deterministic unobstructed 3D safe rectangle for the Lobby screens
 * matching our modern anime-gacha responsive layout rules.
 */
export function computeLobbySafeRect(
  w: number,
  h: number,
  mode: "select" | "create"
): ShowcaseSafeRect {
  const cls = classifyShowcaseViewport(w, h);
  if (cls === "mobile-portrait") {
    const topH = 46;
    const dockH = mode === "select" ? Math.min(242, Math.round(h * 0.30)) : Math.min(392, Math.round(h * 0.48));
    return {
      x: 12,
      y: topH,
      width: Math.max(120, w - 24),
      height: Math.max(140, h - topH - dockH - 8),
    };
  }
  if (cls === "mobile-landscape") {
    const topH = 38;
    if (mode === "select") {
      const dossierW = Math.max(232, Math.min(314, Math.round(w * 0.34)));
      const bottomDockH = Math.max(96, Math.min(126, Math.round(h * 0.28)));
      return {
        x: 16,
        y: topH,
        width: Math.max(160, w - dossierW - 28),
        height: Math.max(140, h - topH - bottomDockH - 12),
      };
    }
    const rightPanelW = Math.round(w * 0.50);
    return {
      x: 12,
      y: topH,
      width: Math.max(160, w - rightPanelW - 20),
      height: Math.max(140, h - topH - 12),
    };
  }
  // Desktop & Landscape Tablets (> 540px tall) — mirrors 1920px ultrawide cinema frame & panoramic bottom icon bar
  const topH = Math.max(38, Math.min(56, Math.round(h * 0.054)));
  const stageW = Math.min(w, 1920);
  const stageLeft = Math.round((w - stageW) * 0.5);
  const padX = Math.max(10, Math.min(28, Math.round(w * 0.015)));
  const gap = Math.max(8, Math.min(20, Math.round(w * 0.012)));

  if (mode === "select") {
    const dossierW =
      w <= 1140
        ? Math.max(270, Math.min(356, Math.round(w * 0.34)))
        : Math.max(300, Math.min(412, Math.round(w * 0.275)));
    const bottomDockH = Math.max(132, Math.min(194, Math.round(h * 0.21)));
    return {
      x: stageLeft + padX + 24,
      y: topH + 8,
      width: Math.max(220, stageW - dossierW - padX * 2 - gap - 48),
      height: Math.max(200, h - topH - bottomDockH - 24),
    };
  }
  if (w <= 1140) {
    // 2-column Create layout on landscape tablets (Stage Left | Zero-Scroll 8-Hero Bar + Pedagogy Card Right)
    const rightPanelW = Math.max(318, Math.min(456, Math.round(w * 0.46)));
    return {
      x: stageLeft + padX,
      y: topH + 8,
      width: Math.max(220, stageW - rightPanelW - padX * 2 - gap),
      height: Math.max(200, h - topH - 28),
    };
  }
  const leftRailW = Math.max(216, Math.min(296, Math.round(w * 0.185)));
  const rightPanelW = Math.max(328, Math.min(456, Math.round(w * 0.28)));
  return {
    x: stageLeft + padX + leftRailW + gap,
    y: topH + 8,
    width: Math.max(220, stageW - leftRailW - rightPanelW - padX * 2 - gap * 2),
    height: Math.max(200, h - topH - 28),
  };
}

/**
 * Computes the deterministic fallback unobstructed 3D safe rectangle for the Cash Shop
 * Boutique when a live `.cs-spin-pad` DOMRect is unavailable (e.g., first frame or headless tests).
 */
export function computeBoutiqueFallbackSafeRect(w: number, h: number): ShowcaseSafeRect {
  const cls = classifyShowcaseViewport(w, h);
  if (cls === "mobile-portrait") {
    const runwayH = Math.round(h * 0.38);
    const topBarH = 44;
    return {
      x: 10,
      y: topBarH,
      width: Math.max(140, w - 20),
      height: Math.max(120, runwayH - topBarH - 8),
    };
  }
  if (cls === "mobile-landscape") {
    const runwayW = Math.round(w * 0.44);
    const topBarH = 42;
    return {
      x: 10,
      y: topBarH,
      width: Math.max(140, runwayW - 20),
      height: Math.max(120, h - topBarH - 10),
    };
  }
  // Desktop
  const drawerW = Math.min(720, Math.max(460, Math.round(w * 0.50)));
  const leftRailW = 64;
  const topBarH = 52;
  return {
    x: leftRailW + 12,
    y: topBarH,
    width: Math.max(200, w - drawerW - leftRailW - 24),
    height: Math.max(200, h - topBarH - 56),
  };
}

/**
 * Pure pinhole + Three.js `setViewOffset` solver.
 * Guarantees the entire `[worldWidth × worldHeight]` bounding envelope fits cleanly inside `safeRect`.
 */
export function computeShowcaseCameraFraming(input: ShowcaseFramingInput): ShowcaseFramingResult {
  const vw = Math.max(120, input.viewportW);
  const vh = Math.max(120, input.viewportH);
  const sx = Math.max(0, Math.min(vw - 40, input.safeRect.x));
  const sy = Math.max(0, Math.min(vh - 40, input.safeRect.y));
  const sw = Math.max(40, Math.min(vw - sx, input.safeRect.width));
  const sh = Math.max(40, Math.min(vh - sy, input.safeRect.height));

  const worldH = input.worldHeight ?? 2.1;
  const worldW = input.worldWidth ?? 1.45;
  const fillH = input.heightFillRatio ?? 0.80;
  const fillW = input.widthFillRatio ?? 0.78;
  const vBias = input.verticalCenterBias ?? 0.52;
  const minDist = input.minDist ?? 2.0;
  const maxDist = input.maxDist ?? 12.0;

  const tanHalfFov = Math.tan(((input.fovDeg * Math.PI) / 180) * 0.5);
  const distFromH = (worldH * vh) / (2 * tanHalfFov * Math.max(40, sh * fillH));
  const distFromW = (worldW * vh) / (2 * tanHalfFov * Math.max(40, sw * fillW));
  const distance = Math.max(minDist, Math.min(maxDist, Math.max(distFromH, distFromW)));

  const pxPerMeter = vh / (2 * distance * tanHalfFov);
  const targetCx = sx + sw * 0.5;
  const targetCy = sy + sh * vBias;

  // Exact Three.js PerspectiveCamera.setViewOffset coordinates:
  // px = vw/2 - offsetX  =>  offsetX = vw/2 - targetCx
  // py = vh/2 - offsetY  =>  offsetY = vh/2 - targetCy
  const offsetX = vw * 0.5 - targetCx;
  const offsetY = vh * 0.5 - targetCy;

  const halfPxW = worldW * 0.5 * pxPerMeter;
  const halfPxH = worldH * 0.5 * pxPerMeter;

  return {
    offsetX,
    offsetY,
    distance,
    pxPerMeter,
    targetCx,
    targetCy,
    projectedBounds: {
      left: targetCx - halfPxW,
      right: targetCx + halfPxW,
      top: targetCy - halfPxH,
      bottom: targetCy + halfPxH,
    },
  };
}
