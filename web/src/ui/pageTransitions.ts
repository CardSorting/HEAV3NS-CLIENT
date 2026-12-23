/**
 * Buffered Full-Viewport Page Transition Controller (`PageTransitionController`).
 *
 * Cushions major page and realm transitions (Splash -> Lobby, Lobby <-> World,
 * World <-> World warps, Story Room launches) behind a smooth, unhurried
 * atmospheric curtain with deterministic sequence cancellation and GPU frame
 * settling (`requestAnimationFrame` × N) so newly mounted scenes are fully
 * painted before the curtain parts.
 */

import { resolveCdnAssetUrl } from "../net/cdnAssetUrl.ts";

export interface BufferedTransitionOptions {
  kicker?: string;
  title?: string;
  /** Optional painted biome postcard WebP rendered softly behind the transition curtain. */
  postcardUrl?: string;
  /** Optional 1-line poetic Astralyn micro-lore whisper shown under the title. */
  lore?: string;
  /** Time to let the curtain fade to full cover before mutating the underlying scene (ms). */
  fadeInMs?: number;
  /** Minimum dwell at full cover so instant-cache swaps never flash abruptly (ms). */
  minHoldMs?: number;
  /** Extra post-work settle delay before lifting the curtain (ms). */
  postSettleMs?: number;
  /** Number of animation frames to wait after `work()` completes so the GPU paints cleanly. */
  settleFrames?: number;
}

export interface PageTransitionTimings {
  fadeInMs: number;
  minHoldMs: number;
  postSettleMs: number;
  settleFrames: number;
}

export const DEFAULT_PAGE_TRANSITION_TIMINGS: Readonly<PageTransitionTimings> = Object.freeze({
  fadeInMs: 540,
  minHoldMs: 260,
  postSettleMs: 180,
  settleFrames: 2,
});

export interface PageTransitionSnapshot {
  inFlight: boolean;
  seq: number;
  kicker: string;
  title: string;
}

function defaultSleep(ms: number): Promise<void> {
  if (ms <= 0) return Promise.resolve();
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function defaultNextFrame(): Promise<void> {
  if (typeof requestAnimationFrame === "function") {
    return new Promise((resolve) => requestAnimationFrame(() => resolve()));
  }
  return Promise.resolve();
}

export class PageTransitionController {
  private readonly curtainEl: HTMLElement | null;
  private readonly bgEl: HTMLElement | null;
  private readonly kickerEl: HTMLElement | null;
  private readonly titleEl: HTMLElement | null;
  private readonly loreEl: HTMLElement | null;
  private readonly defaults: PageTransitionTimings;
  private readonly sleep: (ms: number) => Promise<void>;
  private readonly nextFrame: () => Promise<void>;
  private readonly now: () => number;

  private seq = 0;
  private inFlight = false;
  private activeKicker = "";
  private activeTitle = "";

  constructor(
    curtainEl: HTMLElement | null,
    opts?: {
      kickerEl?: HTMLElement | null;
      titleEl?: HTMLElement | null;
      timings?: Partial<PageTransitionTimings>;
      sleep?: (ms: number) => Promise<void>;
      nextFrame?: () => Promise<void>;
      now?: () => number;
    }
  ) {
    this.curtainEl = curtainEl;
    this.bgEl = curtainEl?.querySelector<HTMLElement>("#el-zt-bg") ?? null;
    this.kickerEl = opts?.kickerEl ?? curtainEl?.querySelector<HTMLElement>("#el-zt-kicker") ?? null;
    this.titleEl = opts?.titleEl ?? curtainEl?.querySelector<HTMLElement>("#el-zt-title") ?? null;
    this.loreEl = curtainEl?.querySelector<HTMLElement>("#el-zt-lore") ?? null;
    this.defaults = {
      fadeInMs: opts?.timings?.fadeInMs ?? DEFAULT_PAGE_TRANSITION_TIMINGS.fadeInMs,
      minHoldMs: opts?.timings?.minHoldMs ?? DEFAULT_PAGE_TRANSITION_TIMINGS.minHoldMs,
      postSettleMs: opts?.timings?.postSettleMs ?? DEFAULT_PAGE_TRANSITION_TIMINGS.postSettleMs,
      settleFrames: opts?.timings?.settleFrames ?? DEFAULT_PAGE_TRANSITION_TIMINGS.settleFrames,
    };
    this.sleep = opts?.sleep ?? defaultSleep;
    this.nextFrame = opts?.nextFrame ?? defaultNextFrame;
    this.now =
      opts?.now ??
      (() => (typeof performance !== "undefined" ? performance.now() : Date.now()));
  }

  public isInFlight(): boolean {
    return this.inFlight;
  }

  public getSnapshot(): PageTransitionSnapshot {
    return {
      inFlight: this.inFlight,
      seq: this.seq,
      kicker: this.activeKicker,
      title: this.activeTitle,
    };
  }

  /**
   * Executes `work` behind a smooth, fully-covered transition curtain.
   *
   * 1. Activates the curtain and waits `fadeInMs` so the previous screen is fully obscured.
   * 2. Runs `work(isCurrent)` while ensuring at least `minHoldMs` of full-cover dwell.
   * 3. Waits `settleFrames` animation frames + `postSettleMs` so textures and layouts paint cleanly.
   * 4. Lifts the curtain slowly if no newer transition superseded this sequence.
   */
  public async runBuffered<T>(
    opts: BufferedTransitionOptions,
    work: (isCurrent: () => boolean) => Promise<T>
  ): Promise<T | undefined> {
    const seq = ++this.seq;
    const isCurrent = () => seq === this.seq;
    const fadeInMs = opts.fadeInMs ?? this.defaults.fadeInMs;
    const minHoldMs = opts.minHoldMs ?? this.defaults.minHoldMs;
    const postSettleMs = opts.postSettleMs ?? this.defaults.postSettleMs;
    const settleFrames = Math.max(0, opts.settleFrames ?? this.defaults.settleFrames);

    this.inFlight = true;
    this.activeKicker = opts.kicker ?? "";
    this.activeTitle = opts.title ?? "";

    if (this.kickerEl) this.kickerEl.textContent = this.activeKicker;
    if (this.titleEl) this.titleEl.textContent = this.activeTitle;
    if (this.loreEl) {
      this.loreEl.textContent = opts.lore ?? "";
      this.loreEl.hidden = !opts.lore;
    }
    if (this.bgEl) {
      if (opts.postcardUrl) {
        this.bgEl.style.backgroundImage = `linear-gradient(180deg, rgba(5,9,20,0.48) 0%, rgba(5,9,20,0.72) 100%), url("${resolveCdnAssetUrl(opts.postcardUrl)}")`;
        this.bgEl.classList.add("has-postcard");
      } else {
        this.bgEl.style.backgroundImage = "";
        this.bgEl.classList.remove("has-postcard");
      }
    }
    if (this.curtainEl) {
      this.curtainEl.setAttribute("aria-hidden", "false");
      this.curtainEl.classList.add("is-active");
    }

    try {
      // Wait for the curtain to reach full cover before mutating the scene underneath
      if (fadeInMs > 0) {
        await this.sleep(fadeInMs);
      }
      if (!isCurrent()) return undefined;

      const coverStartMs = this.now();
      const result = await work(isCurrent);
      if (!isCurrent()) return undefined;

      // Guarantee a composed minimum dwell even when loading from instant cache
      const elapsedHold = Math.max(0, this.now() - coverStartMs);
      const remainingHold = Math.max(0, minHoldMs - elapsedHold);
      if (remainingHold > 0) {
        await this.sleep(remainingHold);
      }
      if (!isCurrent()) return undefined;

      // Allow GPU & DOM compositor to render settled frames behind the curtain
      for (let i = 0; i < settleFrames; i += 1) {
        await this.nextFrame();
        if (!isCurrent()) return undefined;
      }
      if (postSettleMs > 0) {
        await this.sleep(postSettleMs);
      }
      if (!isCurrent()) return undefined;

      return result;
    } finally {
      if (isCurrent()) {
        if (this.curtainEl) {
          this.curtainEl.classList.remove("is-active");
          this.curtainEl.setAttribute("aria-hidden", "true");
        }
        this.inFlight = false;
      }
    }
  }
}
