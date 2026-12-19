import assert from "node:assert/strict";
import test from "node:test";

import {
  ChatBubbleEngine,
  computeBubbleDurationSecs,
  computeOverheadBubbleLayout,
  FEED_IDLE_DIM_SECS,
  hashSenderHue,
  MAX_CHAT_MESSAGE_LEN,
  MAX_FEED_BUBBLES,
  MAX_HEAD_BUBBLES,
  parseChatLine,
  sanitizeChatMessage,
} from "../src/hud/chatBubbleEngine.ts";

test("sanitizeChatMessage & parseChatLine strip control chars, collapse whitespace, and enforce 160-char cap", () => {
  assert.equal(sanitizeChatMessage("   \u0000\u0007\n\t   "), "");
  assert.equal(sanitizeChatMessage("Hello\u200B   world\n\nagain!"), "Hello world again!");

  const oversized = "a".repeat(500);
  assert.equal(sanitizeChatMessage(oversized).length, MAX_CHAT_MESSAGE_LEN);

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

test("ChatBubbleEngine strictly enforces bounded feed (<=6), overhead stack (<=3), independent expiry, and idle dimming", () => {
  const engine = new ChatBubbleEngine();

  // Stress-push 500 messages -> strict memory bounds hold!
  for (let i = 1; i <= 500; i++) {
    engine.pushMessage(`[Hero${i % 5}]: Message #${i}`);
    assert.ok(engine.getFeed().length <= MAX_FEED_BUBBLES);
    assert.ok(engine.getHeadStack().length <= MAX_HEAD_BUBBLES);
  }
  assert.equal(engine.getFeed().length, MAX_FEED_BUBBLES);
  assert.equal(engine.getHeadStack().length, MAX_HEAD_BUBBLES);
  assert.equal(engine.getHeadStack()[2].text, "Message #500");

  // Advance deterministically past all overhead bubble lifetimes -> stack drains to 0 cleanly
  let totalExpired = 0;
  for (let step = 0; step < 60; step++) {
    const res = engine.tick(0.2);
    totalExpired += res.expiredHeadIds.length;
  }
  assert.equal(totalExpired, MAX_HEAD_BUBBLES);
  assert.equal(engine.getHeadStack().length, 0);

  // Idle dimming triggers at FEED_IDLE_DIM_SECS and wakes immediately on focus or new message
  assert.equal(engine.isFeedDimmed(), true, `Feed must dim after >= ${FEED_IDLE_DIM_SECS}s idle`);
  engine.setInputFocused(true);
  assert.equal(engine.isFeedDimmed(), false, "Focusing input must wake feed immediately");
  engine.setInputFocused(false);
  engine.pushMessage("[Elsword]: Back!");
  assert.equal(engine.isFeedDimmed(), false);
  assert.equal(engine.getHeadStack().length, 1);
});

test("computeOverheadBubbleLayout smoothly tracks 3D head with zero overshoot, snaps on teleport, and aims tail at edges", () => {
  const viewport = { width: 1280, height: 720, marginX: 16, marginTop: 14, marginBottom: 24 };
  const size = { width: 200, height: 48 };

  // Initial placement snaps immediately (zero fly-in from origin)
  const first = computeOverheadBubbleLayout({ x: 640, headY: 340, visible: true }, size, viewport, null, 1 / 60);
  assert.equal(first.visible, true);
  assert.equal(first.x, 640);
  assert.equal(first.y, 322);
  assert.equal(first.tailOffsetPx, 0);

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
