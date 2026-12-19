/**
 * Deterministic IMVU-Style Chat Bubble Engine (`chatBubbleEngine.ts`).
 *
 * Pure, DOM-free core providing strict mathematical & lifecycle guarantees:
 *   1. Input sanitization: strips control chars, collapses whitespace, enforces 160-char cap.
 *   2. Dynamic reading duration: scales `4.2s..8.5s` by message length.
 *   3. Bounded multi-bubble overhead stack (`<= 3` simultaneous bubbles rising above player head)
 *      and bounded left-hand feed (`<= 6` bubbles) with zero unbounded growth.
 *   4. Critically-damped 2D screen-space head tracking with automatic teleport snap (`> 220px`),
 *      viewport safe-rect clamping, and exact dynamic tail-pointer offset (`tailOffsetPx`) so
 *      the speech tail ALWAYS points at the player's 3D head even at screen edges.
 *   5. Deterministic idle-dimming for the left-hand feed after `12s` of quiet.
 */

export const MAX_CHAT_MESSAGE_LEN = 160;
export const MAX_FEED_BUBBLES = 6;
export const MAX_HEAD_BUBBLES = 3;
export const FEED_IDLE_DIM_SECS = 12.0;
export const BUBBLE_FADE_OUT_SECS = 0.65;
export const HEAD_ANCHOR_TELEPORT_PX = 220;

export interface ChatBubbleEntry {
  readonly id: number;
  readonly sender: string;
  readonly avatarChar: string;
  readonly senderHue: number;
  readonly text: string;
  readonly durationSecs: number;
  ageSecs: number;
  remainingSecs: number;
}

export interface HeadAnchorInput {
  x: number;
  headY: number;
  visible: boolean;
}

export interface BubbleSizeInput {
  width: number;
  height: number;
}

export interface ViewportRectInput {
  width: number;
  height: number;
  marginX?: number;
  marginTop?: number;
  marginBottom?: number;
}

export interface SmoothedHeadState {
  x: number;
  y: number;
  vx: number;
  vy: number;
  initialized: boolean;
}

export interface OverheadBubbleLayout {
  /** GPU-composited X center coordinate in viewport px. */
  x: number;
  /** GPU-composited Y bottom coordinate in viewport px (above head). */
  y: number;
  /** Tail horizontal offset relative to bubble center so tail points at the 3D head. */
  tailOffsetPx: number;
  /** Whether the player is in front of the camera and inside valid bounds. */
  visible: boolean;
  /** Updated spring state for next frame. */
  nextState: SmoothedHeadState;
}

/** Strips ASCII/Unicode control chars, collapses whitespace, and enforces `maxLen`. */
export function sanitizeChatMessage(raw: string, maxLen = MAX_CHAT_MESSAGE_LEN): string {
  if (typeof raw !== "string") return "";
  const cleaned = raw
    .replace(/[\u0000-\u001F\u007F-\u009F\u200B-\u200D\uFEFF]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (!cleaned) return "";
  return cleaned.length > maxLen ? cleaned.slice(0, maxLen).trimEnd() : cleaned;
}

/** Parses `[Sender]: message` into sanitized `{ sender, text }` with safe defaults. */
export function parseChatLine(line: string): { sender: string; text: string } | null {
  const match = /^\s*\[([^\]]+)\]:\s*([\s\S]*)$/.exec(line);
  const rawSender = match ? match[1] : "You";
  const rawBody = match ? match[2] : line;
  const text = sanitizeChatMessage(rawBody, MAX_CHAT_MESSAGE_LEN);
  if (!text) return null;
  const sender = sanitizeChatMessage(rawSender, 28) || "You";
  return { sender, text };
}

/** Deterministic reading duration in seconds: short greetings linger 4.2s, long sentences up to 8.5s. */
export function computeBubbleDurationSecs(text: string): number {
  const len = Math.max(0, text.trim().length);
  return Math.max(4.2, Math.min(8.5, Number((4.0 + len * 0.045).toFixed(2))));
}

/** Deterministic vibrant HSL hue (`0..359`) per sender name for consistent avatar & name identity. */
export function hashSenderHue(sender: string): number {
  let h = 2166136261;
  const norm = sender.trim().toLowerCase();
  for (let i = 0; i < norm.length; i++) {
    h ^= norm.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return Math.abs(h) % 360;
}

function stepCriticallyDamped1D(
  x: number,
  v: number,
  target: number,
  omega: number,
  dt: number
): [number, number] {
  const safeDt = Math.max(0, Math.min(0.1, dt));
  if (safeDt === 0) return [x, v];
  const d = x - target;
  const exp = Math.exp(-omega * safeDt);
  const nextX = target + (d + (v + omega * d) * safeDt) * exp;
  const nextV = (v - (v + omega * d) * omega * safeDt) * exp;
  return [nextX, nextV];
}

/**
 * Computes exact GPU-composited `(x, y)` coordinates and `--tail-x` pointer offset for an
 * overhead speech bubble stack:
 *   - Smoothly follows the 3D head via a critically-damped spring (`omega = 24 rad/s`, zero overshoot)
 *   - Snaps instantaneously on camera cut / stage teleport (`distance > 220px`)
 *   - Clamps strictly inside the viewport safe rect using actual bubble dimensions
 *   - Computes `tailOffsetPx` so the downward tail keeps pointing at the player's head at screen edges!
 */
export function computeOverheadBubbleLayout(
  anchor: HeadAnchorInput,
  bubbleSize: BubbleSizeInput,
  viewport: ViewportRectInput,
  prev: SmoothedHeadState | null,
  dt: number
): OverheadBubbleLayout {
  const headOffsetY = 18;
  const rawX = anchor.x;
  const rawY = anchor.headY - headOffsetY;

  if (!anchor.visible || !Number.isFinite(rawX) || !Number.isFinite(rawY)) {
    return {
      x: prev?.x ?? 0,
      y: prev?.y ?? 0,
      tailOffsetPx: 0,
      visible: false,
      nextState: prev ?? { x: 0, y: 0, vx: 0, vy: 0, initialized: false },
    };
  }

  let sx: number;
  let sy: number;
  let vx: number;
  let vy: number;

  if (!prev || !prev.initialized) {
    sx = rawX;
    sy = rawY;
    vx = 0;
    vy = 0;
  } else {
    const jumpDist = Math.hypot(rawX - prev.x, rawY - prev.y);
    if (jumpDist > HEAD_ANCHOR_TELEPORT_PX) {
      sx = rawX;
      sy = rawY;
      vx = 0;
      vy = 0;
    } else {
      const omega = 24;
      [sx, vx] = stepCriticallyDamped1D(prev.x, prev.vx, rawX, omega, dt);
      [sy, vy] = stepCriticallyDamped1D(prev.y, prev.vy, rawY, omega, dt);
    }
  }

  const marginX = viewport.marginX ?? 14;
  const marginTop = viewport.marginTop ?? 14;
  const marginBottom = viewport.marginBottom ?? 24;
  const halfW = Math.max(40, bubbleSize.width * 0.5);
  const h = Math.max(36, bubbleSize.height);

  const minX = marginX + halfW;
  const maxX = Math.max(minX, viewport.width - marginX - halfW);
  const clampedX = Math.max(minX, Math.min(maxX, sx));

  const minY = marginTop + h;
  const maxY = Math.max(minY, viewport.height - marginBottom);
  const clampedY = Math.max(minY, Math.min(maxY, sy));

  const maxTailShift = Math.max(0, halfW - 22);
  const tailOffsetPx = Math.max(-maxTailShift, Math.min(maxTailShift, sx - clampedX));

  return {
    x: Number(clampedX.toFixed(2)),
    y: Number(clampedY.toFixed(2)),
    tailOffsetPx: Number(tailOffsetPx.toFixed(2)),
    visible: true,
    nextState: { x: sx, y: sy, vx, vy, initialized: true },
  };
}

export class ChatBubbleEngine {
  private nextId = 1;
  private readonly feed: ChatBubbleEntry[] = [];
  private readonly headStack: ChatBubbleEntry[] = [];
  private feedIdleSecs = 0;
  private inputFocused = false;

  public pushMessage(line: string): ChatBubbleEntry | null {
    const parsed = parseChatLine(line);
    if (!parsed) return null;

    const durationSecs = computeBubbleDurationSecs(parsed.text);
    const entry: ChatBubbleEntry = {
      id: this.nextId++,
      sender: parsed.sender,
      avatarChar: (parsed.sender[0] ?? "★").toUpperCase(),
      senderHue: hashSenderHue(parsed.sender),
      text: parsed.text,
      durationSecs,
      ageSecs: 0,
      remainingSecs: durationSecs,
    };

    // Push into bounded left-hand feed
    this.feed.push({ ...entry });
    while (this.feed.length > MAX_FEED_BUBBLES) {
      this.feed.shift();
    }

    // Push into bounded overhead multi-bubble stack (newest closest to head!)
    this.headStack.push({ ...entry });
    while (this.headStack.length > MAX_HEAD_BUBBLES) {
      this.headStack.shift();
    }

    this.feedIdleSecs = 0;
    return entry;
  }

  public setInputFocused(focused: boolean): void {
    this.inputFocused = focused;
    if (focused) {
      this.feedIdleSecs = 0;
    }
  }

  /**
   * Advances deterministic bubble lifetimes by `dt` seconds.
   * Returns `{ expiredHeadIds, isFeedDimmed }` so DOM layer only mutates when state changes.
   */
  public tick(dt: number): { expiredHeadIds: number[]; isFeedDimmed: boolean } {
    const safeDt = Math.max(0, Math.min(0.25, dt));
    const expiredHeadIds: number[] = [];

    for (let i = this.headStack.length - 1; i >= 0; i--) {
      const b = this.headStack[i];
      b.ageSecs += safeDt;
      b.remainingSecs -= safeDt;
      if (b.remainingSecs <= 0) {
        expiredHeadIds.push(b.id);
        this.headStack.splice(i, 1);
      }
    }

    for (const b of this.feed) {
      b.ageSecs += safeDt;
    }

    if (!this.inputFocused && this.feed.length > 0) {
      this.feedIdleSecs += safeDt;
    } else {
      this.feedIdleSecs = 0;
    }

    return {
      expiredHeadIds,
      isFeedDimmed: this.isFeedDimmed(),
    };
  }

  public isFeedDimmed(): boolean {
    return !this.inputFocused && this.feed.length > 0 && this.feedIdleSecs >= FEED_IDLE_DIM_SECS - 1e-6;
  }

  public getFeed(): readonly ChatBubbleEntry[] {
    return this.feed;
  }

  public getHeadStack(): readonly ChatBubbleEntry[] {
    return this.headStack;
  }

  public clear(): void {
    this.feed.length = 0;
    this.headStack.length = 0;
    this.feedIdleSecs = 0;
  }
}
