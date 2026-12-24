/**
 * Universal Touch-to-Scroll & Kinetic Pointer-Drag-to-Scroll Engine (`touchDragScroll.ts`).
 *
 * Solves mobile & desktop hybrid drag-scrolling across all Cash Shop menus, popovers,
 * horizontal shelf strips, and Lobby portrait strips:
 *   - Real touchscreens (`pointerType === "touch"`): preserves 60fps native compositor scrolling
 *     while suppressing accidental clicks on cards/buttons when finger drag exceeds `DRAG_THRESHOLD_PX`.
 *   - Mouse / pen / hybrid pointers (`pointerType !== "touch"`): enables 1-to-1 grab-and-drag
 *     scrolling with smooth 60fps exponential kinetic inertia glide and click suppression on drag.
 *   - Horizontal rails (`axis === "x"`): also maps vertical mouse-wheel deltas to smooth `scrollLeft`.
 *   - Never hijacks `<input>`, `<select>`, `<textarea>`, or `<option>` interactions.
 */

export const DRAG_THRESHOLD_PX = 7;

export interface DragScrollMetrics {
  axis: "x" | "y";
  deltaX: number;
  deltaY: number;
  movedPx: number;
  exceededThreshold: boolean;
  /** Scroll delta to subtract from scrollLeft/scrollTop (natural drag direction). */
  scrollDelta: number;
}

export function evaluateDragScrollStep(
  axis: "x" | "y",
  startX: number,
  startY: number,
  curX: number,
  curY: number,
  prevX: number,
  prevY: number,
  thresholdPx = DRAG_THRESHOLD_PX
): DragScrollMetrics {
  const totalDx = curX - startX;
  const totalDy = curY - startY;
  const movedPx = Math.hypot(totalDx, totalDy);
  const deltaX = curX - prevX;
  const deltaY = curY - prevY;
  const scrollDelta = axis === "x" ? -deltaX : -deltaY;
  return {
    axis,
    deltaX,
    deltaY,
    movedPx,
    exceededThreshold: movedPx >= thresholdPx,
    scrollDelta,
  };
}

/**
 * Exponentially damps kinetic scroll velocity (px/ms) over `dtMs` and returns the
 * pixel displacement to apply + remaining velocity.
 */
export function stepScrollInertia(
  velocityPxPerMs: number,
  dtMs: number,
  frictionPerSec = 6.2,
  stopThreshold = 0.04
): { deltaPx: number; nextVelocity: number; done: boolean } {
  const safeDt = Math.max(0, Math.min(50, dtMs));
  if (Math.abs(velocityPxPerMs) < stopThreshold || safeDt <= 0) {
    return { deltaPx: 0, nextVelocity: 0, done: true };
  }
  const decay = Math.exp((-frictionPerSec * safeDt) / 1000);
  const nextVelocity = velocityPxPerMs * decay;
  const avgVelocity = (velocityPxPerMs + nextVelocity) * 0.5;
  const deltaPx = avgVelocity * safeDt;
  const done = Math.abs(nextVelocity) < stopThreshold;
  return {
    deltaPx,
    nextVelocity: done ? 0 : nextVelocity,
    done,
  };
}

function isInteractiveTextControl(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  return Boolean(target.closest("input, textarea, select, option"));
}

/**
 * Attaches smooth pointer-drag scrolling with kinetic inertia, wheel-to-horizontal support,
 * and drag-vs-tap click suppression to a scrollable DOM container.
 * Returns a cleanup callback (though safe for replaced DOM subtrees too).
 */
export function bindDragScroll(el: HTMLElement, axis: "x" | "y"): () => void {
  if (el.dataset.dragScrollBound === axis) return () => {};
  el.dataset.dragScrollBound = axis;

  let activePointerId: number | null = null;
  let isTouchPointer = false;
  let startX = 0;
  let startY = 0;
  let prevX = 0;
  let prevY = 0;
  let prevTime = 0;
  let dragged = false;
  let suppressNextClickUntil = 0;
  let velocity = 0; // px per ms along scroll axis
  let inertiaRaf = 0;
  let lastFrameT = 0;

  const stopInertia = () => {
    if (inertiaRaf) {
      cancelAnimationFrame(inertiaRaf);
      inertiaRaf = 0;
    }
    velocity = 0;
  };

  const canScrollNow = (): boolean =>
    axis === "x" ? el.scrollWidth > el.clientWidth + 1 : el.scrollHeight > el.clientHeight + 1;

  const applyScrollDelta = (delta: number): boolean => {
    if (axis === "x") {
      const before = el.scrollLeft;
      el.scrollLeft = before + delta;
      return Math.abs(el.scrollLeft - before) > 0.01;
    }
    const before = el.scrollTop;
    el.scrollTop = before + delta;
    return Math.abs(el.scrollTop - before) > 0.01;
  };

  const startInertia = () => {
    stopInertia();
    if (Math.abs(velocity) < 0.08 || !canScrollNow()) {
      velocity = 0;
      return;
    }
    lastFrameT = performance.now();
    const tick = (now: number) => {
      const dt = now - lastFrameT;
      lastFrameT = now;
      const step = stepScrollInertia(velocity, dt);
      velocity = step.nextVelocity;
      const moved = step.deltaPx !== 0 && applyScrollDelta(step.deltaPx);
      if (step.done || !moved) {
        inertiaRaf = 0;
        velocity = 0;
        return;
      }
      inertiaRaf = requestAnimationFrame(tick);
    };
    inertiaRaf = requestAnimationFrame(tick);
  };

  const detachWindowDragListeners = () => {
    window.removeEventListener("pointermove", onPointerMove);
    window.removeEventListener("pointerup", finishPointer);
    window.removeEventListener("pointercancel", finishPointer);
    window.removeEventListener("blur", resetInterruptedDrag);
  };

  const resetInterruptedDrag = () => {
    if (activePointerId === null) return;
    const pid = activePointerId;
    detachWindowDragListeners();
    activePointerId = null;
    dragged = false;
    velocity = 0;
    el.classList.remove("is-drag-scrolling");
    try {
      if (el.hasPointerCapture?.(pid)) {
        el.releasePointerCapture(pid);
      }
    } catch {
      // ignore
    }
  };

  const onPointerDown = (e: PointerEvent) => {
    if (e.button !== 0 && e.pointerType === "mouse") return;
    if (activePointerId !== null) return;
    if (isInteractiveTextControl(e.target)) return;
    stopInertia();
    activePointerId = e.pointerId;
    isTouchPointer = e.pointerType === "touch";
    startX = prevX = e.clientX;
    startY = prevY = e.clientY;
    prevTime = performance.now();
    dragged = false;
    window.addEventListener("pointermove", onPointerMove, { passive: false });
    window.addEventListener("pointerup", finishPointer);
    window.addEventListener("pointercancel", finishPointer);
    window.addEventListener("blur", resetInterruptedDrag);
  };

  const onPointerMove = (e: PointerEvent) => {
    if (activePointerId === null || e.pointerId !== activePointerId) return;
    const now = performance.now();
    const dt = Math.max(1, now - prevTime);
    const metrics = evaluateDragScrollStep(axis, startX, startY, e.clientX, e.clientY, prevX, prevY);
    prevX = e.clientX;
    prevY = e.clientY;
    prevTime = now;

    if (metrics.exceededThreshold) {
      dragged = true;
    }

    // For real touch pointers, let native browser pan-x / pan-y compositor handle smooth scrolling;
    // for mouse / pen pointers, drive scrollLeft / scrollTop directly with kinetic velocity tracking!
    if (!isTouchPointer && dragged && canScrollNow()) {
      if (!el.classList.contains("is-drag-scrolling")) {
        el.classList.add("is-drag-scrolling");
        try {
          el.setPointerCapture(e.pointerId);
        } catch {
          // ignore synthetic pointer events
        }
      }
      applyScrollDelta(metrics.scrollDelta);
      const instV = metrics.scrollDelta / dt;
      velocity = velocity * 0.45 + instV * 0.55;
      e.preventDefault();
    }
  };

  const finishPointer = (e: PointerEvent) => {
    if (activePointerId === null || e.pointerId !== activePointerId) return;
    detachWindowDragListeners();
    const wasMouseDrag = !isTouchPointer && dragged;
    const wasAnyDrag = dragged;
    activePointerId = null;
    dragged = false;
    el.classList.remove("is-drag-scrolling");
    try {
      if (el.hasPointerCapture?.(e.pointerId)) {
        el.releasePointerCapture(e.pointerId);
      }
    } catch {
      // ignore
    }
    if (wasAnyDrag) {
      suppressNextClickUntil = performance.now() + 260;
    }
    if (wasMouseDrag) {
      // Only glide if pointer was still moving recently
      if (performance.now() - prevTime < 90) {
        startInertia();
      } else {
        velocity = 0;
      }
    }
  };

  // Capture-phase click guard prevents accidental item equip/buy when releasing a drag scroll
  const onClickCapture = (e: MouseEvent) => {
    if (performance.now() < suppressNextClickUntil) {
      e.preventDefault();
      e.stopPropagation();
    }
  };

  const onWheel = (e: WheelEvent) => {
    stopInertia();
    if (axis === "x" && el.scrollWidth > el.clientWidth + 1) {
      if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) {
        el.scrollLeft += e.deltaY;
        e.preventDefault();
      }
    }
  };

  const onDragStart = (e: DragEvent) => {
    // Prevent native ghost-image dragging from hijacking scroll gestures
    e.preventDefault();
  };

  el.addEventListener("pointerdown", onPointerDown);
  el.addEventListener("lostpointercapture", resetInterruptedDrag);
  el.addEventListener("click", onClickCapture, true);
  el.addEventListener("wheel", onWheel, { passive: false });
  el.addEventListener("dragstart", onDragStart);

  return () => {
    stopInertia();
    detachWindowDragListeners();
    el.removeEventListener("pointerdown", onPointerDown);
    el.removeEventListener("lostpointercapture", resetInterruptedDrag);
    el.removeEventListener("click", onClickCapture, true);
    el.removeEventListener("wheel", onWheel);
    el.removeEventListener("dragstart", onDragStart);
  };
}

/**
 * Smooth 360° touch & mouse turntable drag with kinetic spin inertia for the 3D Cash Shop runway.
 */
export function bindTurntableSpin(
  el: HTMLElement,
  onSpinRad: (deltaRad: number) => void,
  sensitivity = 0.012
): () => void {
  let activePointerId: number | null = null;
  let lastX = 0;
  let lastT = 0;
  let velocityPxPerMs = 0;
  let inertiaRaf = 0;
  let lastFrameT = 0;

  const stopInertia = () => {
    if (inertiaRaf) {
      cancelAnimationFrame(inertiaRaf);
      inertiaRaf = 0;
    }
    velocityPxPerMs = 0;
  };

  const startInertia = () => {
    stopInertia();
    if (Math.abs(velocityPxPerMs) < 0.08) {
      velocityPxPerMs = 0;
      return;
    }
    lastFrameT = performance.now();
    const tick = (now: number) => {
      const dt = now - lastFrameT;
      lastFrameT = now;
      const step = stepScrollInertia(velocityPxPerMs, dt, 5.0, 0.03);
      velocityPxPerMs = step.nextVelocity;
      if (Math.abs(step.deltaPx) > 0.05) {
        onSpinRad(step.deltaPx * sensitivity);
      }
      if (step.done) {
        inertiaRaf = 0;
        velocityPxPerMs = 0;
        return;
      }
      inertiaRaf = requestAnimationFrame(tick);
    };
    inertiaRaf = requestAnimationFrame(tick);
  };

  const onPointerDown = (e: PointerEvent) => {
    if (e.button !== 0 && e.pointerType === "mouse") return;
    if (activePointerId !== null) return;
    stopInertia();
    activePointerId = e.pointerId;
    lastX = e.clientX;
    lastT = performance.now();
    try {
      el.setPointerCapture(e.pointerId);
    } catch {
      // ignore synthetic events
    }
  };

  const onPointerMove = (e: PointerEvent) => {
    if (activePointerId === null || e.pointerId !== activePointerId) return;
    const now = performance.now();
    const dt = Math.max(1, now - lastT);
    const dx = e.clientX - lastX;
    lastX = e.clientX;
    lastT = now;
    if (Math.abs(dx) > 0.15) {
      onSpinRad(dx * sensitivity);
      velocityPxPerMs = velocityPxPerMs * 0.4 + (dx / dt) * 0.6;
    }
  };

  const endDrag = (e: PointerEvent) => {
    if (activePointerId === null || e.pointerId !== activePointerId) return;
    activePointerId = null;
    try {
      if (el.hasPointerCapture?.(e.pointerId)) {
        el.releasePointerCapture(e.pointerId);
      }
    } catch {
      // ignore
    }
    if (performance.now() - lastT < 90) {
      startInertia();
    } else {
      velocityPxPerMs = 0;
    }
  };

  const onInterrupt = () => {
    if (activePointerId === null) return;
    const pid = activePointerId;
    activePointerId = null;
    velocityPxPerMs = 0;
    try {
      if (el.hasPointerCapture?.(pid)) {
        el.releasePointerCapture(pid);
      }
    } catch {
      // ignore
    }
  };

  el.addEventListener("pointerdown", onPointerDown);
  el.addEventListener("pointermove", onPointerMove);
  el.addEventListener("pointerup", endDrag);
  el.addEventListener("pointercancel", endDrag);
  el.addEventListener("lostpointercapture", onInterrupt);
  window.addEventListener("blur", onInterrupt);

  return () => {
    stopInertia();
    el.removeEventListener("pointerdown", onPointerDown);
    el.removeEventListener("pointermove", onPointerMove);
    el.removeEventListener("pointerup", endDrag);
    el.removeEventListener("pointercancel", endDrag);
    el.removeEventListener("lostpointercapture", onInterrupt);
    window.removeEventListener("blur", onInterrupt);
  };
}

