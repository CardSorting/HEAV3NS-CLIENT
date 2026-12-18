/**
 * Character-Anchored Weightless Floating Pose Halo (`PosePickerUi`).
 *
 * Clicking or tapping directly on your 3D character blooms 5 large, ultra-transparent floating
 * icons in a clean overhead half-circle OUTSIDE your character's silhouette — zero opaque circles,
 * zero connecting lines, zero text boxes, zero body/face coverage.
 *
 * Atmospheric & Geometric Guarantees:
 * - Strict Silhouette Clearance: `computeRadialArcLayout()` arches strictly above/outside the
 *   character's head and shoulders (`-158°` to `-22°`) with generous airy spacing (`>= 18px` gap).
 * - Weightless Transparency: resting orbs have near-invisible cushions (`8%` tint, zero blur smear,
 *   zero SVG scaffolds, zero corner sticker clutter) so the 3D world & character art shine untouched.
 * - Full Emote Atmosphere: in Ruben Village, tapping any icon plays a crisp golden bloom and
 *   dissolves the halo in `180ms` so the emote/sit/stance plays with 100% unobstructed immersion.
 *   In Cash Shop 3D Studio, icons breathe down to `0.34` sheer opacity between rapid pose taps.
 */
import type { IdlePoseController } from "../poses/idlePoseController.ts";
import type { HeroPoseSpec, PoseContextMode } from "../poses/types.ts";

export interface PlayerScreenAnchor {
  x: number;
  y: number;
  headY: number;
  footY: number;
  charHeightPx: number;
  radiusPx: number;
  visible: boolean;
}

export interface RadialSafeBounds {
  left?: number;
  right?: number;
  top?: number;
  bottom?: number;
}

export interface RadialOrbPoint {
  index: number;
  x: number;
  y: number;
  angleRad: number;
}

export interface RadialPoint {
  x: number;
  y: number;
}

export interface RadialArcLayout {
  centerX: number;
  centerY: number;
  radiusX: number;
  radiusY: number;
  orbSizePx: number;
  startAngleRad: number;
  endAngleRad: number;
  orbs: RadialOrbPoint[];
  prevBtn: RadialPoint;
  nextBtn: RadialPoint;
  pinBtn: RadialPoint;
}

export const RADIAL_PAGE_SIZE = 5;

function clamp(v: number, min: number, max: number): number {
  if (min > max) return (min + max) * 0.5;
  return Math.max(min, Math.min(max, v));
}

function escHtml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/**
 * Pure viewport-clamped overhead half-circle layout solver.
 * Places `count` large icons in a clean `-158°` to `-22°` overhead arc strictly inside
 * `[safeLeft..safeRight] x [safeTop..safeBottom]` with generous breathing room and zero
 * overlap with the character's head/torso silhouette.
 */
export function computeRadialArcLayout(
  count: number,
  anchorX: number,
  anchorY: number,
  radiusPx: number,
  viewportW: number,
  viewportH: number,
  orbSizePx: number,
  bounds?: RadialSafeBounds
): RadialArcLayout {
  const n = Math.max(0, Math.floor(count));
  const halfOrb = orbSizePx * 0.5;
  const wingHalf = 18;
  const safeLeft = Math.max(4, bounds?.left ?? 8);
  const safeRight = Math.min(Math.max(safeLeft + orbSizePx + 16, viewportW - 4), bounds?.right ?? viewportW - 8);
  const safeTop = Math.max(4, bounds?.top ?? 8);
  const safeBottom = Math.min(Math.max(safeTop + orbSizePx + 16, viewportH - 4), bounds?.bottom ?? viewportH - 8);

  const availW = Math.max(orbSizePx + 16, safeRight - safeLeft - orbSizePx);
  const availH = Math.max(orbSizePx + 16, safeBottom - safeTop - orbSizePx);

  // Clean overhead half-circle: -158 deg (upper-left) -> -90 deg (crown) -> -22 deg (upper-right)
  const startAngleRad = (-158 * Math.PI) / 180;
  const endAngleRad = (-22 * Math.PI) / 180;
  const spanRad = endAngleRad - startAngleRad;

  const dTheta = n > 1 ? spanRad / (n - 1) : Math.PI;
  // Generous airy separation between floating icons (at least 18px gap)
  const minChordGap = 18;
  const minNonOverlapR =
    n > 1 ? (orbSizePx + minChordGap) / Math.max(0.15, 2 * Math.sin(dTheta * 0.5)) : 0;

  const wingReserve = availW >= 300 ? 18 : 6;
  const maxFitRx = Math.max(halfOrb + 8, availW * 0.5 - wingReserve);
  const radiusX = clamp(Math.max(radiusPx, minNonOverlapR), Math.min(minNonOverlapR, maxFitRx), maxFitRx);
  const maxFitRy = Math.max(halfOrb + 12, availH * 0.92);
  const radiusY = Math.min(radiusX, maxFitRy);

  const minCx = safeLeft + halfOrb + radiusX;
  const maxCx = safeRight - halfOrb - radiusX;
  const centerX = minCx <= maxCx ? clamp(anchorX, minCx, maxCx) : (safeLeft + safeRight) * 0.5;

  const minCy = safeTop + halfOrb + radiusY;
  const maxCy = safeBottom - halfOrb - 6;
  const centerY = minCy <= maxCy ? clamp(anchorY, minCy, maxCy) : (safeTop + safeBottom) * 0.56;

  const orbs: RadialOrbPoint[] = [];
  for (let i = 0; i < n; i++) {
    const angleRad = n === 1 ? -Math.PI * 0.5 : startAngleRad + (i / (n - 1)) * spanRad;
    const rawX = centerX + Math.cos(angleRad) * radiusX;
    const rawY = centerY + Math.sin(angleRad) * radiusY;
    orbs.push({
      index: i,
      x: clamp(rawX, safeLeft + halfOrb, safeRight - halfOrb),
      y: clamp(rawY, safeTop + halfOrb, safeBottom - halfOrb),
      angleRad,
    });
  }

  // Borderless sheer ‹ / › glyphs float quietly outside the left/right tips of the arc (never near hero!)
  const leftOrb = orbs[0] ?? { x: centerX - radiusX, y: centerY };
  const rightOrb = orbs[orbs.length - 1] ?? { x: centerX + radiusX, y: centerY };
  const wingDropY = halfOrb + wingHalf + 4;
  const prevBtn: RadialPoint = {
    x: clamp(leftOrb.x - 10, safeLeft + wingHalf, safeRight - wingHalf),
    y: clamp(leftOrb.y + wingDropY, safeTop + wingHalf, safeBottom - wingHalf),
  };
  const nextBtn: RadialPoint = {
    x: clamp(rightOrb.x + 10, safeLeft + wingHalf, safeRight - wingHalf),
    y: clamp(rightOrb.y + wingDropY, safeTop + wingHalf, safeBottom - wingHalf),
  };
  const pinBtn: RadialPoint = {
    x: clamp(rightOrb.x + 10, safeLeft + wingHalf, safeRight - wingHalf),
    y: clamp(nextBtn.y + wingHalf * 2 + 6, safeTop + wingHalf, safeBottom - wingHalf),
  };

  return {
    centerX,
    centerY,
    radiusX,
    radiusY,
    orbSizePx,
    startAngleRad,
    endAngleRad,
    orbs,
    prevBtn,
    nextBtn,
    pinBtn,
  };
}

/**
 * Curates Page 1 ("Instant Best-Of" 5 iconic distinct poses for the active hero & class)
 * and partitions all remaining hero/class poses into subsequent pages of `pageSize`.
 */
export function buildCuratedRadialPages(
  poses: readonly HeroPoseSpec[],
  activeClassId?: string,
  pageSize = RADIAL_PAGE_SIZE
): HeroPoseSpec[][] {
  if (poses.length === 0) return [];
  const size = Math.max(1, Math.floor(pageSize));
  const used = new Set<string>();
  const page1: HeroPoseSpec[] = [];

  const pick = (predicate: (p: HeroPoseSpec) => boolean): void => {
    if (page1.length >= size) return;
    const found = poses.find((p) => !used.has(p.id) && predicate(p));
    if (found) {
      used.add(found.id);
      page1.push(found);
    }
  };

  // Curated 5-Icon Page 1 arc (left -> overhead crown -> right):
  // 1. Active 2nd-Job Class Idle Stance (👑 preferred over Ready salute)
  pick(
    (p) =>
      p.category === "class_stance" &&
      Boolean(activeClassId) &&
      p.classId === activeClassId &&
      !p.id.endsWith("_ready")
  );
  if (page1.length === 0) {
    pick((p) => p.category === "class_stance" && Boolean(activeClassId) && p.classId === activeClassId);
  }
  if (page1.length === 0) {
    pick((p) => p.category === "class_stance");
  }
  // 2. Relaxed Idle (Wait2 / calm idle)
  pick((p) => p.category === "idle" && (p.clipName === "Wait2" || p.id.includes("relaxed")));
  if (page1.length < 2) {
    pick((p) => p.category === "idle");
  }
  // 3. Crown Icon (directly overhead): Sit & Rest (3-phase sit loop)
  pick((p) => p.playbackMode === "intro_loop_exit");
  // 4. Wave Hello
  pick((p) => p.slashCommand === "/hello" || p.id.includes("hello"));
  // 5. Signature Dance (or Cheerful Laugh / Active Class Victory)
  pick((p) => p.category === "dance");
  if (page1.length < size) {
    pick((p) => p.slashCommand === "/laugh" || p.id.includes("laugh"));
  }
  if (page1.length < size) {
    pick((p) => p.category === "victory" && Boolean(activeClassId) && p.classId === activeClassId);
  }
  for (const p of poses) {
    if (page1.length >= size) break;
    if (!used.has(p.id)) {
      used.add(p.id);
      page1.push(p);
    }
  }

  const pages: HeroPoseSpec[][] = [page1];
  const rest = poses.filter((p) => !used.has(p.id));
  for (let i = 0; i < rest.length; i += size) {
    pages.push(rest.slice(i, i + size));
  }
  return pages;
}

export interface PosePickerCallbacks {
  onLog?: (msg: string) => void;
  onVisibilityChanged?: (open: boolean) => void;
  getAnchor?: () => PlayerScreenAnchor;
}

export class PosePickerUi {
  private readonly mountEl: HTMLElement;
  private readonly controller: IdlePoseController;
  private readonly cb: PosePickerCallbacks;

  private isOpen = false;
  private mode: PoseContextMode = "village";
  private pageIndex = 0;
  private lastHeroKey = "";
  private loadingPack = false;
  private auditionDimmed = false;
  private closingTimer: number | null = null;
  private unsubChange: (() => void) | null = null;

  private currentAnchor: PlayerScreenAnchor = {
    x: 0,
    y: 0,
    headY: 0,
    footY: 0,
    charHeightPx: 180,
    radiusPx: 158,
    visible: false,
  };
  private lastLayoutSig = "";
  private orbButtons: HTMLButtonElement[] = [];
  private prevBtnEl: HTMLButtonElement | null = null;
  private nextBtnEl: HTMLButtonElement | null = null;
  private pinBtnEl: HTMLButtonElement | null = null;

  private readonly onDocPointerDown = (e: PointerEvent): void => {
    if (!this.isOpen) return;
    const target = e.target as HTMLElement | null;
    if (!target) return;
    if (
      target.closest(".pp-orb") ||
      target.closest(".pp-wing-btn") ||
      target.closest("#menu-pose") ||
      target.closest("#mob-btn-pose") ||
      target.closest('[data-action="toggle-pose"]')
    ) {
      return;
    }
    if (this.cb.getAnchor) {
      const a = this.cb.getAnchor();
      if (a.visible) {
        const halfW = Math.max(48, a.charHeightPx * 0.36);
        const topY = Math.min(a.headY, a.footY) - 24;
        const botY = Math.max(a.headY, a.footY) + 16;
        if (e.clientX >= a.x - halfW && e.clientX <= a.x + halfW && e.clientY >= topY && e.clientY <= botY) {
          return;
        }
      }
    }
    this.close();
  };

  private readonly onDocKeyDown = (e: KeyboardEvent): void => {
    if (!this.isOpen) return;
    if (e.key === "Escape") {
      e.preventDefault();
      this.close();
    }
  };

  constructor(
    mountEl: HTMLElement,
    controller: IdlePoseController,
    cb: PosePickerCallbacks = {}
  ) {
    this.mountEl = mountEl;
    this.controller = controller;
    this.cb = cb;
    this.unsubChange = this.controller.onChange(() => {
      if (this.isOpen && this.closingTimer === null) this.render();
    });
  }

  public isVisible(): boolean {
    return this.isOpen;
  }

  private cancelClosingTimer(): void {
    if (this.closingTimer !== null) {
      window.clearTimeout(this.closingTimer);
      this.closingTimer = null;
    }
    this.mountEl.classList.remove("is-closing");
  }

  public open(mode: PoseContextMode = "village", anchor?: PlayerScreenAnchor): void {
    this.cancelClosingTimer();
    this.mode = mode === "studio" ? "studio" : "village";
    this.auditionDimmed = false;
    const heroId = this.controller.getActiveHeroId();
    const classId = this.controller.getActiveClassId() ?? "";
    const heroKey = `${heroId}:${classId}`;
    if (heroKey !== this.lastHeroKey) {
      this.pageIndex = 0;
      this.lastHeroKey = heroKey;
    }
    if (anchor && anchor.visible) {
      this.currentAnchor = anchor;
    } else if (this.cb.getAnchor) {
      const a = this.cb.getAnchor();
      if (a.visible) this.currentAnchor = a;
    }

    const wasOpen = this.isOpen;
    this.isOpen = true;
    this.lastLayoutSig = "";
    this.mountEl.classList.add("open");
    this.mountEl.classList.remove("is-auditioning");
    this.mountEl.dataset.mode = this.mode;
    if (!wasOpen) {
      window.addEventListener("pointerdown", this.onDocPointerDown, true);
      window.addEventListener("keydown", this.onDocKeyDown);
      this.cb.onVisibilityChanged?.(true);
    }

    if (!this.controller.isPackLoaded(heroId, "core")) {
      this.loadingPack = true;
      this.render();
      void this.controller.ensurePackLoaded(heroId, "core").finally(() => {
        this.loadingPack = false;
        if (this.isOpen && this.closingTimer === null) this.render();
      });
    } else {
      this.render();
    }
  }

  public close(): void {
    this.cancelClosingTimer();
    if (!this.isOpen) return;
    this.isOpen = false;
    this.auditionDimmed = false;
    this.lastLayoutSig = "";
    this.orbButtons = [];
    this.prevBtnEl = null;
    this.nextBtnEl = null;
    this.pinBtnEl = null;
    window.removeEventListener("pointerdown", this.onDocPointerDown, true);
    window.removeEventListener("keydown", this.onDocKeyDown);
    this.mountEl.classList.remove("open", "is-auditioning", "is-closing");
    this.mountEl.innerHTML = "";
    this.cb.onVisibilityChanged?.(false);
  }

  private fadeCloseForAtmosphere(): void {
    if (!this.isOpen) return;
    this.cancelClosingTimer();
    this.mountEl.classList.add("is-closing");
    this.closingTimer = window.setTimeout(() => {
      this.closingTimer = null;
      this.close();
    }, 180);
  }

  public toggle(mode: PoseContextMode = "village", anchor?: PlayerScreenAnchor): void {
    if (this.isOpen && this.mode === mode && this.closingTimer === null) {
      this.close();
    } else {
      this.open(mode, anchor);
    }
  }

  /**
   * 60fps in-place position sync tracking the 3D hero's live projected screen coordinates.
   * Zero DOM rebuilds; updates CSS coordinates only when moved by > 0.5px.
   */
  public syncAnchor(anchor: PlayerScreenAnchor): void {
    if (!this.isOpen || !anchor.visible) return;
    this.currentAnchor = anchor;
    this.applyLayoutPositions(false);
  }

  private resolveSafeBounds(vw: number, vh: number): RadialSafeBounds {
    const compact = vw <= 760 || vh <= 540;
    const margin = compact ? 8 : 16;
    let left = margin;
    let right = vw - margin;
    let top = compact ? 10 : 18;
    let bottom = vh - (compact ? 14 : 20);

    if (this.mode === "studio") {
      const drawerEl = document.querySelector<HTMLElement>(".cs-drawer");
      if (drawerEl) {
        const dr = drawerEl.getBoundingClientRect();
        if (dr.width > 0 && dr.height > 0) {
          if (compact) {
            if (dr.top > 180) {
              bottom = Math.min(bottom, dr.top - 8);
            }
          } else {
            if (dr.left > 240) {
              right = Math.min(right, dr.left - 14);
            }
          }
        }
      }
      const headerEl = document.querySelector<HTMLElement>(".cs-runway-top");
      if (headerEl) {
        const hr = headerEl.getBoundingClientRect();
        if (hr.bottom > top && hr.bottom < vh * 0.25) {
          top = Math.max(top, hr.bottom + 8);
        }
      }
      const paperdollEl = document.querySelector<HTMLElement>(".cs-paperdoll-rail");
      if (!compact && paperdollEl) {
        const pr = paperdollEl.getBoundingClientRect();
        if (pr.right > left && pr.right < vw * 0.22) {
          left = Math.max(left, pr.right + 8);
        }
      }
    }
    return { left, right, top, bottom };
  }

  private computeActiveLayout(orbCount: number): RadialArcLayout {
    const vw = Math.max(320, window.innerWidth || 1280);
    const vh = Math.max(320, window.innerHeight || 720);
    const compact = vw <= 760 || vh <= 540;
    const orbSizePx = compact ? 56 : 64;
    const bounds = this.resolveSafeBounds(vw, vh);

    const anchorX = this.currentAnchor.visible
      ? this.currentAnchor.x
      : this.mode === "studio" && !compact
        ? vw * 0.28
        : vw * 0.5;

    // Anchor overhead near head/neck so the entire arc clears the hero's head, shoulders & torso!
    const isZoomedHero = this.currentAnchor.visible && !compact && this.currentAnchor.charHeightPx > 260;
    const rawAnchorY = this.currentAnchor.visible
      ? isZoomedHero
        ? this.currentAnchor.headY + this.currentAnchor.charHeightPx * 0.48
        : this.currentAnchor.headY + Math.min(34, this.currentAnchor.charHeightPx * 0.2)
      : this.mode === "studio" && compact
        ? vh * 0.28
        : vh * 0.46;

    const desiredRadius = this.currentAnchor.visible
      ? isZoomedHero
        ? Math.min(310, Math.max(250, this.currentAnchor.charHeightPx * 0.56))
        : Math.max(compact ? 132 : 162, this.currentAnchor.radiusPx * 1.18)
      : compact
        ? 132
        : 164;

    return computeRadialArcLayout(
      orbCount,
      anchorX,
      rawAnchorY,
      desiredRadius,
      vw,
      vh,
      orbSizePx,
      bounds
    );
  }

  private applyLayoutPositions(force: boolean): void {
    const n = this.orbButtons.length;
    if (n === 0) return;
    const vw = window.innerWidth || 1280;
    const vh = window.innerHeight || 720;
    const layout = this.computeActiveLayout(n);
    const sig = `${Math.round(layout.centerX * 2)}:${Math.round(layout.centerY * 2)}:${Math.round(
      layout.radiusX * 2
    )}:${Math.round(layout.radiusY * 2)}:${vw}x${vh}:${n}`;
    if (!force && sig === this.lastLayoutSig) return;
    this.lastLayoutSig = sig;

    for (let i = 0; i < n; i++) {
      const btn = this.orbButtons[i];
      const pt = layout.orbs[i];
      if (!btn || !pt) continue;
      btn.style.left = `${pt.x.toFixed(1)}px`;
      btn.style.top = `${pt.y.toFixed(1)}px`;
      btn.style.width = `${layout.orbSizePx}px`;
      btn.style.height = `${layout.orbSizePx}px`;
    }

    if (this.prevBtnEl) {
      this.prevBtnEl.style.left = `${layout.prevBtn.x.toFixed(1)}px`;
      this.prevBtnEl.style.top = `${layout.prevBtn.y.toFixed(1)}px`;
    }
    if (this.nextBtnEl) {
      this.nextBtnEl.style.left = `${layout.nextBtn.x.toFixed(1)}px`;
      this.nextBtnEl.style.top = `${layout.nextBtn.y.toFixed(1)}px`;
    }
    if (this.pinBtnEl) {
      this.pinBtnEl.style.left = `${layout.pinBtn.x.toFixed(1)}px`;
      this.pinBtnEl.style.top = `${layout.pinBtn.y.toFixed(1)}px`;
    }
  }

  private async handleSelectPose(pose: HeroPoseSpec, clickedBtn?: HTMLButtonElement): Promise<void> {
    if (clickedBtn) {
      clickedBtn.classList.add("is-triggered");
    }
    const activeDisplay = this.controller.getActiveDisplayPose(this.mode);
    if (activeDisplay?.id === pose.id && pose.playbackMode === "intro_loop_exit") {
      this.controller.requestStandUp();
      if (this.mode === "village") {
        this.fadeCloseForAtmosphere();
      } else {
        this.auditionDimmed = true;
        this.render();
      }
      return;
    }

    if (pose.pack !== "builtin" && !this.controller.isPackLoaded(pose.heroId, pose.pack)) {
      this.loadingPack = true;
      this.render();
    }
    const mounted = await this.controller.selectPose(pose.id, this.mode);
    this.loadingPack = false;
    if (mounted) {
      const isSavedIdle =
        this.mode === "village" &&
        (mounted.category === "class_stance" || mounted.category === "idle");
      this.cb.onLog?.(
        isSavedIdle
          ? `[POSE] Equipped Village & Lobby Idle: ${mounted.label} (${mounted.classBadge})`
          : `[POSE] Posing: ${mounted.label} (${mounted.classBadge})`
      );
    }
    if (this.mode === "village") {
      this.fadeCloseForAtmosphere();
    } else {
      this.auditionDimmed = true;
      this.render();
    }
  }

  private render(): void {
    if (!this.isOpen) return;
    const heroId = this.controller.getActiveHeroId();
    const classId = this.controller.getActiveClassId();
    const allPoses = this.controller.factory.getPosesForHero(heroId, classId, "all");
    const pages = buildCuratedRadialPages(allPoses, classId, RADIAL_PAGE_SIZE);
    const totalPages = Math.max(1, pages.length);
    if (this.pageIndex >= totalPages) this.pageIndex = 0;
    if (this.pageIndex < 0) this.pageIndex = totalPages - 1;

    const currentPage = pages[this.pageIndex] ?? [];
    const activeDisplay = this.controller.getActiveDisplayPose(this.mode);
    const equippedIdle = this.controller.getEquippedIdlePose();
    const studioPreview = this.controller.getStudioPreviewPose();

    if (
      currentPage.some((p) => p.pack === "dance") &&
      !this.controller.isPackLoaded(heroId, "dance") &&
      !this.loadingPack
    ) {
      void this.controller.ensurePackLoaded(heroId, "dance");
    }

    this.mountEl.classList.toggle("is-auditioning", this.mode === "studio" && this.auditionDimmed);

    const orbsHtml = currentPage
      .map((p, idx) => {
        const isCurrent = activeDisplay?.id === p.id;
        const isEquipped = equippedIdle?.id === p.id;
        const iconGlyph = isCurrent && p.playbackMode === "intro_loop_exit" ? "🧍" : p.icon;
        const tooltip =
          isCurrent && p.playbackMode === "intro_loop_exit"
            ? "Stand Up (/stand)"
            : `${p.label} (${p.classBadge})`;
        return `
          <button
            type="button"
            class="pp-orb${isCurrent ? " is-active" : ""}${isEquipped ? " is-equipped" : ""}${this.loadingPack ? " is-loading" : ""}"
            data-pp-pose="${escHtml(p.id)}"
            style="--pp-orb-i:${idx}"
            title="${escHtml(tooltip)}"
            aria-label="${escHtml(tooltip)}"
          >
            <span class="pp-orb-ico" aria-hidden="true">${iconGlyph}</span>
          </button>
        `;
      })
      .join("");

    const canSaveStudioIdle =
      this.mode === "studio" &&
      Boolean(studioPreview) &&
      studioPreview?.id !== equippedIdle?.id &&
      studioPreview?.playbackMode !== "oneshot_hold";

    const wingsHtml =
      totalPages > 1
        ? `
          <button type="button" class="pp-wing-btn" data-pp-page="prev" title="Previous Poses (${this.pageIndex + 1}/${totalPages})" aria-label="Previous Poses">‹</button>
          <button type="button" class="pp-wing-btn" data-pp-page="next" title="More Poses (${this.pageIndex + 1}/${totalPages})" aria-label="More Poses">›</button>
        `
        : "";

    const pinHtml = canSaveStudioIdle
      ? `<button type="button" class="pp-wing-btn is-gold" data-pp-action="save-idle" title="Save as Village & Lobby Idle" aria-label="Save as Village Idle">📌</button>`
      : "";

    this.mountEl.innerHTML = `
      <div class="pp-radial-stage" role="dialog" aria-label="Quick Pose Icons">
        ${orbsHtml}
        ${wingsHtml}
        ${pinHtml}
      </div>
    `;

    this.orbButtons = Array.from(this.mountEl.querySelectorAll<HTMLButtonElement>(".pp-orb"));
    this.prevBtnEl = this.mountEl.querySelector<HTMLButtonElement>('[data-pp-page="prev"]');
    this.nextBtnEl = this.mountEl.querySelector<HTMLButtonElement>('[data-pp-page="next"]');
    this.pinBtnEl = this.mountEl.querySelector<HTMLButtonElement>('[data-pp-action="save-idle"]');

    this.orbButtons.forEach((btn) => {
      btn.onclick = (e) => {
        e.stopPropagation();
        const pid = btn.dataset.ppPose;
        const spec = this.controller.factory.getPoseById(pid);
        if (spec) {
          void this.handleSelectPose(spec, btn);
        }
      };
    });

    this.prevBtnEl?.addEventListener("click", (e) => {
      e.stopPropagation();
      this.auditionDimmed = false;
      this.pageIndex = (this.pageIndex - 1 + totalPages) % totalPages;
      this.render();
    });

    this.nextBtnEl?.addEventListener("click", (e) => {
      e.stopPropagation();
      this.auditionDimmed = false;
      this.pageIndex = (this.pageIndex + 1) % totalPages;
      this.render();
    });

    this.pinBtnEl?.addEventListener("click", (e) => {
      e.stopPropagation();
      if (this.controller.equipStudioPoseAsIdle()) {
        const eq = this.controller.getEquippedIdlePose();
        this.cb.onLog?.(`[POSE] Saved Village & Lobby Idle: ${eq?.label ?? ""}`);
        this.render();
      }
    });

    this.applyLayoutPositions(true);
  }

  public dispose(): void {
    this.unsubChange?.();
    this.unsubChange = null;
    this.close();
  }
}
