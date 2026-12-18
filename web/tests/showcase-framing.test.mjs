/**
 * Mathematical Pinhole & Off-Center Frustum Framing Invariant Tests (`showcase-framing.test.mjs`).
 *
 * Guarantees that across narrow phones (360x740), mobile portrait (390x844), mobile landscape (844x390),
 * tablet (1024x768), and desktop (1440x860):
 *   1. Both Lobby (Select & Create) and Cash Shop Boutique 3D heroes project 100% inside their
 *      unobstructed safe rectangles (ZERO head clipping, ZERO shoe clipping, ZERO drawer overlap).
 *   2. Three.js `setViewOffset` coordinates reconstruct `targetCx`/`targetCy` to sub-pixel precision.
 *   3. Lobby & Cash Shop CSS enforce full-bleed 3D canvas, side-by-side mobile landscape split,
 *      and zero overlapping empty-state banners.
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import {
  classifyShowcaseViewport,
  computeBoutiqueFallbackSafeRect,
  computeLobbySafeRect,
  computeShowcaseCameraFraming,
} from "../src/scene/showcaseFraming.ts";
import {
  DRAG_THRESHOLD_PX,
  evaluateDragScrollStep,
  stepScrollInertia,
} from "../src/ui/touchDragScroll.ts";

const VIEWPORTS = [
  { name: "Narrow Portrait 360x740", w: 360, h: 740, expectClass: "mobile-portrait" },
  { name: "Mobile Portrait 390x844", w: 390, h: 844, expectClass: "mobile-portrait" },
  { name: "Mobile Landscape 844x390", w: 844, h: 390, expectClass: "mobile-landscape" },
  { name: "Tablet 1024x768", w: 1024, h: 768, expectClass: "desktop" },
  { name: "Desktop 1440x860", w: 1440, h: 860, expectClass: "desktop" },
];

test("Lobby 3D frustum framing contains full hero strictly inside safeRect on all 5 viewports (Select & Create)", () => {
  for (const vp of VIEWPORTS) {
    assert.equal(classifyShowcaseViewport(vp.w, vp.h), vp.expectClass, vp.name);
    for (const mode of ["select", "create"]) {
      const safeRect = computeLobbySafeRect(vp.w, vp.h, mode);
      const res = computeShowcaseCameraFraming({
        viewportW: vp.w,
        viewportH: vp.h,
        safeRect,
        fovDeg: 34,
        worldHeight: 2.15,
        worldWidth: 1.55,
        heightFillRatio: 0.78,
        widthFillRatio: 0.78,
        verticalCenterBias: 0.53,
        minDist: 3.6,
        maxDist: 9.8,
      });

      // Exact Three.js setViewOffset pixel center roundtrip
      assert.ok(Math.abs(vp.w * 0.5 - res.offsetX - res.targetCx) < 1e-9);
      assert.ok(Math.abs(vp.h * 0.5 - res.offsetY - res.targetCy) < 1e-9);

      // Zero clipping on all 4 sides of safeRect
      assert.ok(
        res.projectedBounds.top >= safeRect.y,
        `${vp.name} [${mode}]: head top ${res.projectedBounds.top.toFixed(1)} clipped above safeRect.y ${safeRect.y}`
      );
      assert.ok(
        res.projectedBounds.bottom <= safeRect.y + safeRect.height,
        `${vp.name} [${mode}]: feet bottom ${res.projectedBounds.bottom.toFixed(1)} clipped below ${safeRect.y + safeRect.height}`
      );
      assert.ok(
        res.projectedBounds.left >= safeRect.x,
        `${vp.name} [${mode}]: left ${res.projectedBounds.left.toFixed(1)} clipped past ${safeRect.x}`
      );
      assert.ok(
        res.projectedBounds.right <= safeRect.x + safeRect.width,
        `${vp.name} [${mode}]: right ${res.projectedBounds.right.toFixed(1)} clipped past ${safeRect.x + safeRect.width}`
      );
    }
  }
});

test("Cash Shop Boutique 3D frustum framing prevents head/foot/drawer overlap across all 5 viewports", () => {
  for (const vp of VIEWPORTS) {
    const safeRect = computeBoutiqueFallbackSafeRect(vp.w, vp.h);
    const fovDeg = vp.w <= 1024 || vp.h <= 540 ? 48 : 45;
    for (const zoom of ["full", "closeup"]) {
      const close = zoom === "closeup";
      const res = computeShowcaseCameraFraming({
        viewportW: vp.w,
        viewportH: vp.h,
        safeRect,
        fovDeg,
        worldHeight: close ? 1.08 : 2.08,
        worldWidth: close ? 0.95 : 1.55,
        heightFillRatio: close ? 0.84 : 0.82,
        widthFillRatio: 0.78,
        verticalCenterBias: close ? 0.52 : 0.51,
        minDist: close ? 2.1 : 3.2,
        maxDist: 10.5,
      });

      assert.ok(
        res.projectedBounds.top >= safeRect.y,
        `${vp.name} [${zoom}]: top ${res.projectedBounds.top.toFixed(1)} < safeRect.y ${safeRect.y}`
      );
      assert.ok(
        res.projectedBounds.bottom <= safeRect.y + safeRect.height,
        `${vp.name} [${zoom}]: bottom ${res.projectedBounds.bottom.toFixed(1)} > ${safeRect.y + safeRect.height}`
      );
      assert.ok(
        res.projectedBounds.left >= safeRect.x,
        `${vp.name} [${zoom}]: left ${res.projectedBounds.left.toFixed(1)} < ${safeRect.x}`
      );
      assert.ok(
        res.projectedBounds.right <= safeRect.x + safeRect.width,
        `${vp.name} [${zoom}]: right ${res.projectedBounds.right.toFixed(1)} > ${safeRect.x + safeRect.width}`
      );
    }
  }
});

test("Modern Mobile Lobby & Cash Shop CSS invariants prevent portrait stacking on landscape and empty-banner overlap", () => {
  const hudCss = fs.readFileSync(
    path.resolve(import.meta.dirname, "../src/ui/elswordHud.css"),
    "utf8"
  );

  // Full-bleed lobby canvas — never clipped to legacy 44vh box
  assert.ok(
    !hudCss.includes("height: 44vh;"),
    "Legacy clipped 44vh .lob-canvas-layer must remain removed"
  );

  // Mobile landscape lobby must use side-by-side CSS grid, never vertical portrait stacking
  const landscapeIdx = hudCss.indexOf("MOBILE LANDSCAPE LOBBY");
  assert.ok(landscapeIdx !== -1, "Mobile Landscape Lobby media block must exist");
  const landscapeSection = hudCss.slice(landscapeIdx, landscapeIdx + 1200);
  assert.ok(
    landscapeSection.includes("grid-template-columns: minmax(0, 1fr)"),
    "Mobile Landscape Lobby must render side-by-side 3D stage + roster grid"
  );

  // Cash Shop fitting-empty overlay banner must remain hidden so feet are never covered
  assert.match(hudCss, /\.cs-fitting-empty\s*\{\s*display:\s*none;\s*\}/);

  // Every Cash Shop menu, popover, and shelf must be explicitly scrollable with touch-action & max-height clamping
  for (const selector of [
    ".cs-hero-pop-grid",
    ".cs-detail-scroll",
    ".cs-tools-body",
    ".cs-studio-body",
    ".cs-paperdoll-rail",
  ]) {
    const idx = hudCss.indexOf(`${selector} {`);
    assert.ok(idx !== -1, `Missing CSS rule for ${selector}`);
    const block = hudCss.slice(idx, hudCss.indexOf("}", idx));
    assert.ok(block.includes("overflow-y: auto"), `${selector} must enable overflow-y: auto`);
    assert.ok(block.includes("touch-action: pan-y"), `${selector} must enable touch-action: pan-y`);
  }
  for (const sheetSel of [".cs-hero-popover", ".cs-tools-popover", ".cs-detail-sheet", ".cs-studio-popover"]) {
    const idx = hudCss.indexOf(`${sheetSel} {`);
    assert.ok(idx !== -1, `Missing CSS rule for ${sheetSel}`);
    const block = hudCss.slice(idx, hudCss.indexOf("}", idx));
    assert.ok(block.includes("position: fixed"), `${sheetSel} must use position: fixed to prevent window/drawer clipping`);
    assert.ok(block.includes("max-height:"), `${sheetSel} must clamp max-height to viewport`);
  }
  const shelfIdx = hudCss.indexOf(".cs-shelf-rail {");
  assert.ok(shelfIdx !== -1);
  const shelfBlock = hudCss.slice(shelfIdx, hudCss.indexOf("}", shelfIdx));
  assert.ok(shelfBlock.includes("overflow-x: auto"), ".cs-shelf-rail must enable horizontal scrolling");
  assert.ok(shelfBlock.includes("touch-action: pan-x"), ".cs-shelf-rail must enable touch-action: pan-x");
});

test("Touch/Pointer drag-to-scroll math enforces natural drag direction, tap threshold, and smooth kinetic inertia", () => {
  // Small finger jitter (< 7px) does NOT trigger drag -> preserves clean tap
  const tap = evaluateDragScrollStep("y", 100, 200, 102, 203, 100, 200);
  assert.equal(tap.exceededThreshold, false);
  assert.ok(tap.movedPx < DRAG_THRESHOLD_PX);

  // Dragging finger UP (-40px) scrolls content DOWN (+40px scrollTop)
  const dragUp = evaluateDragScrollStep("y", 100, 200, 100, 160, 100, 180);
  assert.equal(dragUp.exceededThreshold, true);
  assert.equal(dragUp.scrollDelta, 20);

  // Dragging finger LEFT (-30px) on horizontal shelf scrolls content RIGHT (+30px scrollLeft)
  const dragLeft = evaluateDragScrollStep("x", 200, 50, 150, 50, 180, 50);
  assert.equal(dragLeft.exceededThreshold, true);
  assert.equal(dragLeft.scrollDelta, 30);

  // Exponential kinetic inertia glides smoothly and terminates cleanly
  let v = 1.6; // px/ms
  let totalGlide = 0;
  let steps = 0;
  while (steps < 200) {
    const res = stepScrollInertia(v, 16);
    totalGlide += res.deltaPx;
    v = res.nextVelocity;
    steps++;
    if (res.done) break;
  }
  assert.ok(totalGlide > 120 && totalGlide < 400, `Expected smooth glide distance, got ${totalGlide}`);
  assert.equal(v, 0);
  assert.ok(steps < 120, "Inertia must converge cleanly to zero");
});
