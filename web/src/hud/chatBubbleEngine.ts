/**
 * Deterministic IMVU-Style Chat Bubble Engine (`chatBubbleEngine.ts`).
 *
 * Pure, DOM-free core providing strict mathematical, Unicode, and lifecycle guarantees:
 *   1. Unicode-safe sanitization: strips control/zero-width chars, collapses whitespace,
 *      and enforces a 160 code-point cap without ever splitting UTF-16 emoji surrogate pairs.
 *   2. Duplicate-burst coalescing & sliding-window rate guard: identical `(sender, text)`
 *      within `1.2s` coalesces (`repeatCount++`, refreshed timer) instead of spamming duplicates,
 *      and bursts are bounded to `<= 5` distinct messages per `3.0s`.
 *   3. Dynamic reading duration: scales `4.2s..8.5s` by message length.
 *   4. Bounded multi-bubble overhead stack (`<= 3` bubbles) & left-hand feed (`<= 6` bubbles).
 *   5. Critically-damped 2D screen-space head tracking with teleport snap (`> 220px`),
 *      viewport safe-rect clamping, exact dynamic tail-pointer offset (`tailOffsetPx`),
 *      and sub-pixel dirty-check (`hasLayoutChanged`) for zero DOM writes when idle.
 */

import { expandEmojiShortcodes, isEmojiOnlyMessage } from "./emojiCatalog.ts";
import { inferAvatarReactionFromChat, type ChatMood } from "./replikaChatFeatures.ts";

export const MAX_CHAT_MESSAGE_LEN = 160;
export const MAX_FEED_BUBBLES = 6;
export const MAX_HEAD_BUBBLES = 3;
export const FEED_IDLE_DIM_SECS = 12.0;
export const BUBBLE_FADE_OUT_SECS = 0.65;
export const HEAD_ANCHOR_TELEPORT_PX = 220;
export const DUPLICATE_COALESCE_WINDOW_SECS = 1.2;
export const BURST_WINDOW_SECS = 3.0;
export const MAX_DISTINCT_BURST_MESSAGES = 5;

export interface ChatBubbleEntry {
  readonly id: number;
  readonly sender: string;
  readonly replyTo?: string;
  readonly isSelf: boolean;
  readonly avatarChar: string;
  readonly senderHue: number;
  readonly text: string;
  readonly isEmojiOnly: boolean;
  readonly mood: ChatMood;
  readonly reactions: Record<string, number>;
  readonly durationSecs: number;
  repeatCount: number;
  ageSecs: number;
  remainingSecs: number;
}

export interface PushMessageOptions {
  isSelf?: boolean;
  showOverhead?: boolean;
  replyTo?: string;
}

export interface PushMessageResult {
  entry: ChatBubbleEntry;
  coalesced: boolean;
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
  x: number;
  y: number;
  tailOffsetPx: number;
  visible: boolean;
  nextState: SmoothedHeadState;
}

/**
 * Strips ASCII/Unicode control & zero-width chars, collapses whitespace, and enforces
 * `maxLen` by Unicode code points so surrogate-pair emojis are NEVER split in half.
 */
export function sanitizeChatMessage(raw: string, maxLen = MAX_CHAT_MESSAGE_LEN): string {
  if (typeof raw !== "string") return "";
  const cleaned = raw
    .replace(/[\u0000-\u001F\u007F-\u009F\u200B-\u200D\uFEFF]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (!cleaned) return "";
  const codePoints = Array.from(cleaned);
  if (codePoints.length <= maxLen) return cleaned;
  return codePoints.slice(0, maxLen).join("").trimEnd();
}

/** Parses `[Sender]: message` (including multi-line / `\r\n` payloads & `:shortcodes:`) into sanitized `{ sender, text }`. */
export function parseChatLine(line: string): { sender: string; text: string } | null {
  const match = /^\s*\[([^\]]+)\]:\s*([\s\S]*)$/.exec(line);
  const rawSender = match ? match[1] : "You";
  const rawBody = match ? match[2] : line;
  const text = sanitizeChatMessage(expandEmojiShortcodes(rawBody), MAX_CHAT_MESSAGE_LEN);
  if (!text) return null;
  const sender = sanitizeChatMessage(rawSender, 28) || "You";
  return { sender, text };
}

/** Deterministic reading duration in seconds: short greetings linger 4.2s, long sentences up to 8.5s. */
export function computeBubbleDurationSecs(text: string): number {
  const len = Array.from(text.trim()).length;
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

/** Sub-pixel dirty check so idle frames perform strictly ZERO DOM transform/variable writes. */
export function hasLayoutChanged(
  prev: { x: number; y: number; tailOffsetPx: number; visible: boolean } | null,
  next: { x: number; y: number; tailOffsetPx: number; visible: boolean },
  epsilonPx = 0.05
): boolean {
  if (!prev) return true;
  if (prev.visible !== next.visible) return true;
  if (!next.visible) return false;
  return (
    Math.abs(prev.x - next.x) >= epsilonPx ||
    Math.abs(prev.y - next.y) >= epsilonPx ||
    Math.abs(prev.tailOffsetPx - next.tailOffsetPx) >= epsilonPx
  );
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
 * Computes exact GPU-composited `(x, y)` coordinates and `--tail-x` pointer offset:
 *   - Smooth critically-damped follow (`omega = 24 rad/s`, zero overshoot)
 *   - Instantaneous teleport snap (`distance > 220px`)
 *   - Strict viewport safe-rect clamping using actual bubble dimensions
 *   - Exact `tailOffsetPx` so the tail always aims at the 3D head even at screen edges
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
  private clockSecs = 0;
  private readonly feed: ChatBubbleEntry[] = [];
  private readonly headStack: ChatBubbleEntry[] = [];
  private readonly recentDistinctTimestamps: number[] = [];
  private feedIdleSecs = 0;
  private inputFocused = false;

  /**
   * Pushes a player chat message with deterministic duplicate-burst coalescing & rate guarding.
   * Returns `null` if the message is empty or rejected by the burst rate guard.
   */
  public pushMessage(line: string, options?: PushMessageOptions): PushMessageResult | null {
    const parsed = parseChatLine(line);
    if (!parsed) return null;
    const isSelf = options?.isSelf !== false;
    const showOverhead = options?.showOverhead ?? isSelf;

    // 1. Coalesce identical rapid-fire duplicate from the same speaker within 1.2s
    const latestHead = this.headStack[this.headStack.length - 1];
    const latestFeed = this.feed[this.feed.length - 1];
    const coalesceTarget = showOverhead ? latestHead : latestFeed;
    if (
      coalesceTarget &&
      coalesceTarget.sender === parsed.sender &&
      coalesceTarget.isSelf === isSelf &&
      coalesceTarget.text === parsed.text &&
      coalesceTarget.ageSecs <= DUPLICATE_COALESCE_WINDOW_SECS + 1e-6
    ) {
      coalesceTarget.repeatCount += 1;
      coalesceTarget.remainingSecs = coalesceTarget.durationSecs;
      coalesceTarget.ageSecs = 0;
      if (showOverhead && latestFeed && latestFeed.id === coalesceTarget.id) {
        latestFeed.repeatCount = coalesceTarget.repeatCount;
        latestFeed.ageSecs = 0;
      }
      this.feedIdleSecs = 0;
      return { entry: coalesceTarget, coalesced: true };
    }

    // 2. Sliding-window burst guard: max 5 distinct messages per 3.0s
    while (
      this.recentDistinctTimestamps.length > 0 &&
      this.clockSecs - this.recentDistinctTimestamps[0] > BURST_WINDOW_SECS
    ) {
      this.recentDistinctTimestamps.shift();
    }
    if (this.recentDistinctTimestamps.length >= MAX_DISTINCT_BURST_MESSAGES) {
      return null;
    }
    this.recentDistinctTimestamps.push(this.clockSecs);

    const durationSecs = computeBubbleDurationSecs(parsed.text);
    const firstChar = Array.from(parsed.sender)[0] ?? "★";
    const { mood } = inferAvatarReactionFromChat(parsed.text);
    const entry: ChatBubbleEntry = {
      id: this.nextId++,
      sender: parsed.sender,
      replyTo: options?.replyTo ? sanitizeChatMessage(options.replyTo, 28) : undefined,
      isSelf,
      avatarChar: firstChar.toUpperCase(),
      senderHue: hashSenderHue(options?.replyTo || parsed.sender),
      text: parsed.text,
      isEmojiOnly: isEmojiOnlyMessage(parsed.text),
      mood,
      reactions: {},
      durationSecs,
      repeatCount: 1,
      ageSecs: 0,
      remainingSecs: durationSecs,
    };

    this.feed.push({ ...entry, reactions: { ...entry.reactions } });
    while (this.feed.length > MAX_FEED_BUBBLES) {
      this.feed.shift();
    }

    if (showOverhead) {
      this.headStack.push({ ...entry });
      while (this.headStack.length > MAX_HEAD_BUBBLES) {
        this.headStack.shift();
      }
    }

    this.feedIdleSecs = 0;
    return { entry, coalesced: false };
  }

  public setInputFocused(focused: boolean): void {
    this.inputFocused = focused;
    if (focused) {
      this.feedIdleSecs = 0;
    }
  }

  /**
   * Advances deterministic bubble lifetimes by `dt` seconds.
   * Returns `{ expiredHeadIds, newlyFadingHeadIds, isFeedDimmed }` for minimal DOM updates.
   */
  public tick(dt: number): {
    expiredHeadIds: number[];
    newlyFadingHeadIds: number[];
    isFeedDimmed: boolean;
  } {
    const safeDt = Math.max(0, Math.min(0.25, dt));
    this.clockSecs += safeDt;
    const expiredHeadIds: number[] = [];
    const newlyFadingHeadIds: number[] = [];

    for (let i = this.headStack.length - 1; i >= 0; i--) {
      const b = this.headStack[i];
      const wasFading = b.remainingSecs <= BUBBLE_FADE_OUT_SECS;
      b.ageSecs += safeDt;
      b.remainingSecs -= safeDt;
      if (b.remainingSecs <= 0) {
        expiredHeadIds.push(b.id);
        this.headStack.splice(i, 1);
      } else if (!wasFading && b.remainingSecs <= BUBBLE_FADE_OUT_SECS) {
        newlyFadingHeadIds.push(b.id);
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
      newlyFadingHeadIds,
      isFeedDimmed: this.isFeedDimmed(),
    };
  }

  public isFeedDimmed(): boolean {
    return !this.inputFocused && this.feed.length > 0 && this.feedIdleSecs >= FEED_IDLE_DIM_SECS - 1e-6;
  }

  public toggleReaction(bubbleId: number, emoji: string): number {
    const clean = emoji.trim();
    if (!clean) return 0;
    const target = this.feed.find((b) => b.id === bubbleId);
    if (!target) return 0;
    const next = (target.reactions[clean] ?? 0) > 0 ? 0 : 1;
    if (next === 0) {
      delete target.reactions[clean];
    } else {
      target.reactions[clean] = next;
    }
    this.feedIdleSecs = 0;
    return next;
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
    this.recentDistinctTimestamps.length = 0;
    this.feedIdleSecs = 0;
  }
}
