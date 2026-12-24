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
import { isMobilePortraitLocked } from "../src/input/touchControls.ts";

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

  // Strict Desktop vs Mobile Skill Bar mutual exclusion: never render #el-hotbar and #el-mobile-controls simultaneously!
  assert.match(
    hudCss,
    /body\.mobile-ui\s+#el-hotbar\s*\{\s*display:\s*none\s*!important;\s*\}/,
    "Desktop #el-hotbar must be hidden whenever body.mobile-ui is active"
  );
  assert.match(
    hudCss,
    /#el-mobile-controls\s*\{[^}]*display:\s*none;/,
    "#el-mobile-controls must be hidden by default on Desktop"
  );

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

test("Mobile Landscape-Only Lock strictly blocks portrait play with zero bypasses", () => {
  // Portrait mobile/tablet viewports MUST lock
  assert.equal(isMobilePortraitLocked(390, 844, true), true);
  assert.equal(isMobilePortraitLocked(430, 932, true), true);
  assert.equal(isMobilePortraitLocked(768, 1024, true), true);

  // Landscape mobile/tablet & Desktop viewports MUST unlock
  assert.equal(isMobilePortraitLocked(844, 390, true), false);
  assert.equal(isMobilePortraitLocked(915, 412, true), false);
  assert.equal(isMobilePortraitLocked(1024, 768, true), false);
  assert.equal(isMobilePortraitLocked(1440, 860, false), false);
  assert.equal(isMobilePortraitLocked(1440, 860, true), false);

  const indexHtml = fs.readFileSync(path.resolve(import.meta.dirname, "../index.html"), "utf8");
  const hudCss = fs.readFileSync(path.resolve(import.meta.dirname, "../src/ui/elswordHud.css"), "utf8");
  const manifest = JSON.parse(
    fs.readFileSync(path.resolve(import.meta.dirname, "../public/manifest.webmanifest"), "utf8")
  );

  // Zero portrait bypass button or allow-portrait loophole
  assert.ok(!indexHtml.includes("btn-dismiss-rotate"), "Portrait bypass button must not exist in index.html");
  assert.ok(!hudCss.includes("allow-portrait"), "allow-portrait CSS bypass must not exist");
  assert.ok(!hudCss.includes("body.lobby-mode #el-rotate-hint"), "Lobby must not hide portrait lock gate");
  assert.ok(!hudCss.includes("body.boutique-open #el-rotate-hint"), "Boutique must not hide portrait lock gate");
  assert.match(hudCss, /body\.portrait-locked\s+#el-rotate-hint\s*\{[^}]*display:\s*flex\s*!important;/);
  assert.match(
    hudCss,
    /@media\s*\(orientation:\s*portrait\)\s*\{\s*body\.mobile-ui\s+#el-rotate-hint/,
    "Universal @media (orientation: portrait) gate must lock portrait viewports across all screen widths"
  );
  assert.equal(manifest.orientation, "landscape", "Web App Manifest must declare landscape orientation");

  // Zero dead portrait-stacking lobby CSS, universal dynamic container queries, virtual keyboard guard & 16px no-zoom coarse input
  const lobbyStart = hudCss.indexOf(".lobby-overlay {");
  const lobbyEnd = hudCss.indexOf(".el-window.kst-window {", lobbyStart);
  assert.ok(lobbyStart !== -1 && lobbyEnd > lobbyStart, "Lobby CSS section bounds must be valid");
  const lobbyCss = hudCss.slice(lobbyStart, lobbyEnd);
  assert.ok(
    !lobbyCss.includes("orientation: portrait"),
    "Landscape-only lobby CSS must not carry dead portrait-stacking media blocks"
  );
  assert.ok(lobbyCss.includes("container-name: lob-dock"), "Lobby select dock must declare container query context");
  assert.ok(lobbyCss.includes("container-name: lob-ped"), "Lobby create pedagogy card must declare container query context");
  assert.ok(lobbyCss.includes("container-name: lob-stage"), "Lobby stage viewport must declare container query context");
  assert.ok(lobbyCss.includes("@container lob-dock"), "Lobby dock must adapt cards via container queries");
  assert.ok(lobbyCss.includes("max-height: 330px"), "Lobby create screen must guard against soft virtual keyboard compression");
  assert.match(
    lobbyCss,
    /@media\s*\(pointer:\s*coarse\)\s*\{[\s\S]*?\.lob-nick-input\s*\{[^}]*font-size:\s*16px;/,
    "Coarse-pointer nickname input must use 16px font-size to prevent iOS Safari focus auto-zoom"
  );
});

test("Landscape framing holds across ultrawide/4K & compact phones, and interrupted gesture hardening is wired", () => {
  const extraLandscapes = [
    { name: "iPhone SE Landscape 667x375", w: 667, h: 375 },
    { name: "Laptop 1280x720", w: 1280, h: 720 },
    { name: "Ultrawide 2560x1080", w: 2560, h: 1080 },
    { name: "Ultrawide 3440x1440", w: 3440, h: 1440 },
  ];
  for (const vp of extraLandscapes) {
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
      assert.ok(res.projectedBounds.top >= safeRect.y, `${vp.name} [${mode}] top clipped`);
      assert.ok(res.projectedBounds.bottom <= safeRect.y + safeRect.height, `${vp.name} [${mode}] bottom clipped`);
      assert.ok(res.projectedBounds.left >= safeRect.x, `${vp.name} [${mode}] left clipped`);
      assert.ok(res.projectedBounds.right <= safeRect.x + safeRect.width, `${vp.name} [${mode}] right clipped`);
    }
  }

  // Interrupted gesture recovery (lostpointercapture + blur + single activePointerId) across drag scroll & 3D turntable
  const dragSrc = fs.readFileSync(path.resolve(import.meta.dirname, "../src/ui/touchDragScroll.ts"), "utf8");
  const stageSrc = fs.readFileSync(path.resolve(import.meta.dirname, "../src/lobby/lobbyStage3d.ts"), "utf8");
  const touchSrc = fs.readFileSync(path.resolve(import.meta.dirname, "../src/input/touchControls.ts"), "utf8");

  assert.ok(dragSrc.includes("lostpointercapture"), "touchDragScroll.ts must recover from lostpointercapture");
  assert.ok(dragSrc.includes('"blur"'), "touchDragScroll.ts must recover from window blur mid-drag");
  assert.ok(stageSrc.includes("activePointerId"), "LobbyStage3D turntable must isolate primary pointer against multi-touch jumps");
  assert.ok(stageSrc.includes("lostpointercapture"), "LobbyStage3D turntable must recover from lostpointercapture");
  assert.ok(stageSrc.includes('"blur"'), "LobbyStage3D turntable must recover from window blur mid-drag");
  assert.ok(touchSrc.includes("el.inert = nextPortraitLocked"), "Portrait lock gate must mark obscured roots inert");
});
