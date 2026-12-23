import assert from "node:assert/strict";
import test from "node:test";

import {
  BUBBLE_FADE_OUT_SECS,
  BURST_WINDOW_SECS,
  ChatBubbleEngine,
  computeBubbleDurationSecs,
  computeOverheadBubbleLayout,
  DUPLICATE_COALESCE_WINDOW_SECS,
  FEED_IDLE_DIM_SECS,
  hasLayoutChanged,
  hashSenderHue,
  MAX_CHAT_MESSAGE_LEN,
  MAX_DISTINCT_BURST_MESSAGES,
  MAX_FEED_BUBBLES,
  MAX_HEAD_BUBBLES,
  parseChatLine,
  sanitizeChatMessage,
} from "../src/hud/chatBubbleEngine.ts";

test("sanitizeChatMessage & parseChatLine strip control chars, collapse whitespace, and preserve UTF-16 emoji surrogate pairs at the 160 code-point cap", () => {
  assert.equal(sanitizeChatMessage("   \u0000\u0007\n\t   "), "");
  assert.equal(sanitizeChatMessage("Hello\u200B   world\n\nagain!"), "Hello world again!");

  const oversized = "a".repeat(500);
  assert.equal(sanitizeChatMessage(oversized).length, MAX_CHAT_MESSAGE_LEN);

  // Surrogate-pair emoji safety: 🔥 (U+1F525) is 2 UTF-16 code units; truncating at 160 code points must NEVER split a pair!
  const emojiFlood = "🔥".repeat(200);
  const clampedEmoji = sanitizeChatMessage(emojiFlood);
  assert.equal(Array.from(clampedEmoji).length, MAX_CHAT_MESSAGE_LEN);
  assert.equal(clampedEmoji.isWellFormed(), true, "Truncated emoji string must have zero lone UTF-16 surrogates");

  const parsed = parseChatLine("[Elsword]:   Hi   everyone!\r\n");
  assert.deepEqual(parsed, { sender: "Elsword", text: "Hi everyone!" });
  assert.equal(parseChatLine("[Elsword]:    "), null);
});

test("computeBubbleDurationSecs scales monotonically between 4.2s and 8.5s and hashSenderHue is deterministic", () => {
  const shortDur = computeBubbleDurationSecs("Hi!");
  const medDur = computeBubbleDurationSecs("Love your new avatar outfit in Ruben Village!");
  const longDur = computeBubbleDurationSecs("x".repeat(160));
  assert.ok(shortDur >= 4.2 && shortDur < medDur);
  assert.ok(medDur < longDur && longDur <= 8.5);

  const h1 = hashSenderHue("Elsword");
  const h2 = hashSenderHue("elsword ");
  assert.equal(h1, h2);
  assert.ok(h1 >= 0 && h1 < 360);
});

test("ChatBubbleEngine coalesces rapid duplicate messages and enforces 5-per-3s sliding-window burst rate guard", () => {
  const engine = new ChatBubbleEngine();

  const first = engine.pushMessage("[Elsword]: Hi!");
  assert.ok(first && !first.coalesced);
  assert.equal(first.entry.repeatCount, 1);

  // Advance 0.5s (< DUPLICATE_COALESCE_WINDOW_SECS) and repeat exact same message -> coalesces!
  engine.tick(0.25);
  engine.tick(0.25);
  const dup = engine.pushMessage("[Elsword]: Hi!");
  assert.ok(dup && dup.coalesced, "Identical rapid message must coalesce");
  assert.equal(dup.entry.id, first.entry.id);
  assert.equal(dup.entry.repeatCount, 2);
  assert.equal(dup.entry.remainingSecs, dup.entry.durationSecs, "Coalescing must refresh remaining lifetime");
  assert.equal(engine.getFeed().length, 1);
  assert.equal(engine.getHeadStack().length, 1);

  // Advance past DUPLICATE_COALESCE_WINDOW_SECS and push distinct messages up to burst cap
  for (let i = 0; i < 6; i++) engine.tick(0.25); // +1.5s (total 2.0s)
  for (let n = 2; n <= MAX_DISTINCT_BURST_MESSAGES; n++) {
    const res = engine.pushMessage(`[Elsword]: Distinct #${n}`);
    assert.ok(res && !res.coalesced, `Distinct message #${n} within cap must succeed`);
  }

  // 6th distinct message inside 3.0s window must be rejected by burst guard
  const blocked = engine.pushMessage("[Elsword]: Spam #6");
  assert.equal(blocked, null, "Burst guard must drop 6th distinct message inside 3.0s window");

  // Slide window past BURST_WINDOW_SECS -> messages accepted again
  for (let i = 0; i < Math.ceil((BURST_WINDOW_SECS + 0.5) / 0.25); i++) {
    engine.tick(0.25);
  }
  const recovered = engine.pushMessage("[Elsword]: Recovered!");
  assert.ok(recovered && !recovered.coalesced, "Engine must recover immediately once burst window slides");
});

test("ChatBubbleEngine enforces bounded feed (<=6), overhead stack (<=3), single-shot newlyFadingHeadIds, and idle dimming", () => {
  const engine = new ChatBubbleEngine();

  // Steady-state 500-message stress loop across time -> strict memory bounds hold!
  let lastAccepted = "";
  for (let i = 1; i <= 500; i++) {
    // Advance 0.75s between messages (well within 5 per 3.0s rate limit)
    engine.tick(0.25);
    engine.tick(0.25);
    engine.tick(0.25);
    const res = engine.pushMessage(`[Hero${i % 5}]: Message #${i}`);
    assert.ok(res);
    lastAccepted = res.entry.text;
    assert.ok(engine.getFeed().length <= MAX_FEED_BUBBLES);
    assert.ok(engine.getHeadStack().length <= MAX_HEAD_BUBBLES);
  }
  assert.equal(engine.getFeed().length, MAX_FEED_BUBBLES);
  assert.equal(engine.getHeadStack().length, MAX_HEAD_BUBBLES);
  assert.equal(engine.getHeadStack()[MAX_HEAD_BUBBLES - 1].text, lastAccepted);

  // Track newlyFadingHeadIds: each active bubble must emit its fade-start event STRICTLY ONCE!
  const fadedIds = new Map();
  let totalExpired = 0;
  for (let step = 0; step < 60; step++) {
    const res = engine.tick(0.2);
    for (const id of res.newlyFadingHeadIds) {
      fadedIds.set(id, (fadedIds.get(id) ?? 0) + 1);
    }
    totalExpired += res.expiredHeadIds.length;
  }
  assert.equal(totalExpired, MAX_HEAD_BUBBLES);
  assert.equal(engine.getHeadStack().length, 0);
  assert.equal(fadedIds.size, MAX_HEAD_BUBBLES, `All ${MAX_HEAD_BUBBLES} bubbles must enter fading before expiry`);
  for (const [id, count] of fadedIds.entries()) {
    assert.equal(count, 1, `Bubble ${id} must trigger newlyFadingHeadIds strictly once (got ${count})`);
  }

  // Idle dimming triggers at FEED_IDLE_DIM_SECS and wakes immediately on focus or new message
  assert.equal(engine.isFeedDimmed(), true, `Feed must dim after >= ${FEED_IDLE_DIM_SECS}s idle`);
  engine.setInputFocused(true);
  assert.equal(engine.isFeedDimmed(), false, "Focusing input must wake feed immediately");
  engine.setInputFocused(false);
  const back = engine.pushMessage("[Elsword]: Back!");
  assert.ok(back);
  assert.equal(engine.isFeedDimmed(), false);
  assert.equal(engine.getHeadStack().length, 1);
  assert.ok(back.entry.remainingSecs > BUBBLE_FADE_OUT_SECS);
  assert.ok(DUPLICATE_COALESCE_WINDOW_SECS > 0);
});

test("computeOverheadBubbleLayout & hasLayoutChanged provide zero-overshoot tracking, teleport snap, edge tail clamping, and zero idle DOM writes", () => {
  const viewport = { width: 1280, height: 720, marginX: 16, marginTop: 14, marginBottom: 24 };
  const size = { width: 200, height: 48 };

  // Initial placement snaps immediately (zero fly-in from origin)
  const first = computeOverheadBubbleLayout({ x: 640, headY: 340, visible: true }, size, viewport, null, 1 / 60);
  assert.equal(first.visible, true);
  assert.equal(first.x, 640);
  assert.equal(first.y, 322);
  assert.equal(first.tailOffsetPx, 0);

  // Sub-pixel dirty check: identical or <0.05px jitter returns false -> ZERO DOM writes when idle!
  assert.equal(hasLayoutChanged(null, first), true);
  assert.equal(hasLayoutChanged(first, { ...first }), false);
  assert.equal(hasLayoutChanged(first, { ...first, x: first.x + 0.02, y: first.y - 0.03 }), false);
  assert.equal(hasLayoutChanged(first, { ...first, x: first.x + 0.06 }), true);
  assert.equal(hasLayoutChanged(first, { ...first, tailOffsetPx: 0.1 }), true);
  assert.equal(hasLayoutChanged({ x: 0, y: 0, tailOffsetPx: 0, visible: false }, { x: 99, y: 99, tailOffsetPx: 5, visible: false }), false);

  // Smooth step toward x=700 (60px walk): converges monotonically with ZERO overshoot!
  let state = first.nextState;
  let prevX = first.x;
  for (let i = 0; i < 40; i++) {
    const step = computeOverheadBubbleLayout({ x: 700, headY: 340, visible: true }, size, viewport, state, 1 / 60);
    assert.ok(step.x >= prevX - 1e-6 && step.x <= 700 + 1e-6, `Overshoot detected at frame ${i}: ${step.x}`);
    prevX = step.x;
    state = step.nextState;
  }
  assert.ok(Math.abs(prevX - 700) < 0.5, `Expected convergence to 700, got ${prevX}`);

  // Stage teleport (> 220px jump): snaps instantaneously without streaking across screen
  const tp = computeOverheadBubbleLayout({ x: 200, headY: 340, visible: true }, size, viewport, state, 1 / 60);
  assert.equal(tp.x, 200);

  // Left-edge clamping: bubble stays inside safe rect AND tailOffsetPx shifts left to point at player's head!
  const edge = computeOverheadBubbleLayout({ x: 40, headY: 30, visible: true }, size, viewport, null, 1 / 60);
  assert.equal(edge.x, 116, "Bubble center must clamp at marginX + halfW (16 + 100 = 116)");
  assert.equal(edge.y, 62, "Bubble bottom must clamp at marginTop + height (14 + 48 = 62)");
  assert.equal(edge.tailOffsetPx, -76, "Tail must shift -76px toward player head at x=40");

  // Behind camera -> cleanly hidden
  const hidden = computeOverheadBubbleLayout({ x: 640, headY: 300, visible: false }, size, viewport, state, 1 / 60);
  assert.equal(hidden.visible, false);
});

test("ChatBubbleEngine keeps remote speakers in the feed without hijacking the local player overhead head bubble", () => {
  const engine = new ChatBubbleEngine();
  const mine = engine.pushMessage("[bozoegg]: hey!", { isSelf: true, showOverhead: true });
  assert.ok(mine);
  assert.equal(mine.entry.isSelf, true);
  assert.equal(engine.getFeed().length, 1);
  assert.equal(engine.getHeadStack().length, 1);

  const remote = engine.pushMessage("[sylvie]: can you see me?", {
    isSelf: false,
    showOverhead: false,
    replyTo: "sylvie",
  });
  assert.ok(remote);
  assert.equal(remote.entry.isSelf, false);
  assert.equal(remote.entry.sender, "sylvie");
  assert.equal(remote.entry.replyTo, "sylvie");
  assert.equal(engine.getFeed().length, 2);
  // Remote message must NOT appear above the local player's head!
  assert.equal(engine.getHeadStack().length, 1);
  assert.equal(engine.getHeadStack()[0].sender, "bozoegg");

  // Private whispers stay in the feed with replyTo hue and never hijack overhead bubbles
  const dm = engine.pushMessage("[From sylvie]: party up?", {
    isSelf: false,
    showOverhead: false,
    replyTo: "sylvie",
  });
  assert.ok(dm);
  assert.equal(dm.entry.senderHue, remote.entry.senderHue);
  assert.equal(engine.getHeadStack().length, 1);

  // Relog / sign-out clears feed & overhead bubbles completely
  engine.clear();
  assert.equal(engine.getFeed().length, 0);
  assert.equal(engine.getHeadStack().length, 0);
});
