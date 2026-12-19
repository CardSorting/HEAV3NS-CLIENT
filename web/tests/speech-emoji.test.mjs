import assert from "node:assert/strict";
import test from "node:test";

import { ChatBubbleEngine, MAX_CHAT_MESSAGE_LEN } from "../src/hud/chatBubbleEngine.ts";
import {
  CURATED_EMOJIS,
  EmojiRecentsStore,
  expandEmojiShortcodes,
  insertEmojiAtCursor,
  isEmojiOnlyMessage,
  QUICK_POSE_COMMANDS,
  QUICK_SAY_PHRASES,
} from "../src/hud/emojiCatalog.ts";
import {
  getContextualSuggestions,
  inferAvatarReactionFromChat,
  parseRoleplaySegments,
  QUICK_REACTION_EMOJIS,
} from "../src/hud/replikaChatFeatures.ts";
import {
  formatSpeechError,
  mergeSpeechTranscript,
  SpeechToTextController,
} from "../src/hud/speechToText.ts";

class MockSpeechRecognition {
  static instances = [];
  lang = "";
  continuous = false;
  interimResults = false;
  maxAlternatives = 1;
  onstart = null;
  onresult = null;
  onerror = null;
  onend = null;
  started = false;
  stopped = false;
  aborted = false;

  constructor() {
    MockSpeechRecognition.instances.push(this);
  }

  start() {
    this.started = true;
    this.onstart?.();
  }

  stop() {
    this.stopped = true;
    this.onend?.();
  }

  abort() {
    this.aborted = true;
  }

  emitResult(resultIndex, results) {
    this.onresult?.({ resultIndex, results });
  }

  emitError(error) {
    this.onerror?.({ error });
  }
}

test("SpeechToTextController streams interim & final transcripts cleanly, merges with existing input, and tears down without leaks", () => {
  MockSpeechRecognition.instances = [];
  const transcripts = [];
  const statuses = [];

  const ctrl = new SpeechToTextController(
    {
      onTranscript: (text, isFinal) => transcripts.push({ text, isFinal }),
      onStatusChange: (snap) => statuses.push(snap),
    },
    { ctor: MockSpeechRecognition, lang: "en-US" }
  );

  assert.equal(ctrl.isSupported(), true);
  assert.equal(ctrl.isListening(), false);
  assert.equal(ctrl.start("Hi"), true);
  assert.equal(ctrl.isListening(), true);

  const rec = MockSpeechRecognition.instances[0];
  assert.equal(rec.continuous, true);
  assert.equal(rec.interimResults, true);

  // Live interim chunk
  rec.emitResult(0, [{ isFinal: false, length: 1, 0: { transcript: "everyone" } }]);
  assert.deepEqual(transcripts[0], { text: "Hi everyone", isFinal: false });

  // Finalized chunk + next interim chunk
  rec.emitResult(0, [
    { isFinal: true, length: 1, 0: { transcript: "everyone!" } },
    { isFinal: false, length: 1, 0: { transcript: "nice outfit" } },
  ]);
  assert.deepEqual(transcripts[1], { text: "Hi everyone! nice outfit", isFinal: true });

  // Stop cleanly transitions back to idle
  ctrl.stop();
  assert.equal(rec.stopped, true);
  assert.equal(ctrl.isListening(), false);
  assert.equal(ctrl.getSnapshot().state, "idle");

  // Start again and dispose -> aborts active recognition and detaches all handlers
  assert.equal(ctrl.start(""), true);
  const rec2 = MockSpeechRecognition.instances[1];
  ctrl.dispose();
  assert.equal(rec2.aborted, true);
  assert.equal(rec2.onresult, null);
  assert.equal(rec2.onerror, null);
  assert.equal(rec2.onend, null);
});

test("SpeechToTextController handles unsupported browsers, friendly error codes, and 160-code-point Unicode cap", () => {
  const statuses = [];
  const unsupported = new SpeechToTextController(
    {
      onTranscript: () => {},
      onStatusChange: (snap) => statuses.push(snap),
    },
    { ctor: null }
  );
  assert.equal(unsupported.isSupported(), false);
  assert.equal(unsupported.start("hello"), false);
  assert.equal(statuses.at(-1)?.state, "unsupported");

  assert.match(formatSpeechError("not-allowed"), /microphone access/i);
  assert.match(formatSpeechError("no-speech"), /try again/i);
  assert.match(formatSpeechError("audio-capture"), /No microphone/i);
  assert.equal(formatSpeechError("aborted"), "");

  const longTranscript = mergeSpeechTranscript("🔥".repeat(100), "✨".repeat(100), "hello");
  assert.equal(Array.from(longTranscript).length, MAX_CHAT_MESSAGE_LEN);
  assert.equal(longTranscript.isWellFormed(), true);
});

test("Emoji catalog supports shortcodes, jumbo emoji-only detection, cursor-safe insertion, and MRU recents persistence", () => {
  assert.ok(CURATED_EMOJIS.length >= 30);
  assert.ok(QUICK_SAY_PHRASES.length >= 4);
  assert.ok(QUICK_POSE_COMMANDS.length >= 4);

  // Shortcode expansion (case-insensitive, preserves unknown tokens)
  assert.equal(expandEmojiShortcodes("gg :FIRE: :heart: :unknown_token:"), "gg 🔥 ❤️ :unknown_token:");
  assert.equal(expandEmojiShortcodes(":lol:"), "😂");

  // Jumbo emoji-only detection (1..3 emojis true, 4+ or text false)
  assert.equal(isEmojiOnlyMessage("🔥"), true);
  assert.equal(isEmojiOnlyMessage("✨ 💖 🎉"), true);
  assert.equal(isEmojiOnlyMessage("❤️"), true);
  assert.equal(isEmojiOnlyMessage("🔥✨💖🎉"), false);
  assert.equal(isEmojiOnlyMessage("Hi ✨"), false);
  assert.equal(isEmojiOnlyMessage(""), false);

  // Cursor-aware insertion + replacement + 160 code-point safety
  const mid = insertEmojiAtCursor("Hello world", 5, 5, " ✨");
  assert.equal(mid.value, "Hello ✨ world");
  assert.equal(mid.caret, 5 + " ✨".length);

  const rep = insertEmojiAtCursor("Hello bad world", 6, 9, "💖");
  assert.equal(rep.value, "Hello 💖 world");

  const capped = insertEmojiAtCursor("🔥".repeat(MAX_CHAT_MESSAGE_LEN), 10, 10, "✨");
  assert.equal(Array.from(capped.value).length, MAX_CHAT_MESSAGE_LEN);
  assert.equal(capped.value.isWellFormed(), true);

  // MRU EmojiRecentsStore with injected storage
  const backing = new Map();
  const storage = {
    getItem: (k) => backing.get(k) ?? null,
    setItem: (k, v) => backing.set(k, v),
  };
  const store = new EmojiRecentsStore(storage, "test_recents", 6);
  store.record("🦋");
  store.record("💎");
  store.record("🦋");
  assert.equal(store.list()[0], "🦋");
  assert.equal(store.list()[1], "💎");
  assert.ok(store.list().length <= 6);

  // Reloading from same storage preserves MRU order
  const reloaded = new EmojiRecentsStore(storage, "test_recents", 6);
  assert.deepEqual(reloaded.list(), store.list());

  // Integration with ChatBubbleEngine: shortcode expands and marks jumbo emoji-only bubbles!
  const engine = new ChatBubbleEngine();
  const jumbo = engine.pushMessage("[Elsword]: :fire: :sparkles:");
  assert.ok(jumbo);
  assert.equal(jumbo.entry.text, "🔥 ✨");
  assert.equal(jumbo.entry.isEmojiOnly, true);

  const normal = engine.pushMessage("[Elsword]: Hello :wave:");
  assert.ok(normal);
  assert.equal(normal.entry.text, "Hello 👋");
  assert.equal(normal.entry.isEmojiOnly, false);
});

test("Replika-inspired roleplay parser, 3D avatar reaction inference, contextual suggestions, and bubble reactions work deterministically", () => {
  // 1. *roleplay action* segment parsing
  assert.deepEqual(parseRoleplaySegments("*waves happily* Hi everyone! *smiles*"), [
    { kind: "action", text: "waves happily" },
    { kind: "text", text: " Hi everyone! " },
    { kind: "action", text: "smiles" },
  ]);
  assert.deepEqual(parseRoleplaySegments("Unmatched *asterisk stays plain"), [
    { kind: "text", text: "Unmatched *asterisk stays plain" },
  ]);

  // 2. Contextual 3D avatar emote & mood inference
  assert.deepEqual(inferAvatarReactionFromChat("Hi everyone! 👋"), { poseCmd: "/hello", mood: "warm" });
  assert.deepEqual(inferAvatarReactionFromChat("Haha that is hilarious 😂"), { poseCmd: "/laugh", mood: "joy" });
  assert.deepEqual(inferAvatarReactionFromChat("Let's dance! 🎉"), { poseCmd: "/dance", mood: "hype" });
  assert.deepEqual(inferAvatarReactionFromChat("*sits down to chill*"), { poseCmd: "/sit", mood: "calm" });
  assert.deepEqual(inferAvatarReactionFromChat("Love your outfit! ✨"), { poseCmd: null, mood: "warm" });
  assert.deepEqual(inferAvatarReactionFromChat("Heading to Ruben Village"), { poseCmd: null, mood: "neutral" });

  // 3. Contextual conversation-starter chips adapt to last message mood
  const starterChips = getContextualSuggestions(null);
  const warmChips = getContextualSuggestions("Love your outfit! ✨");
  const hypeChips = getContextualSuggestions("Let's dance! 🔥");
  assert.equal(starterChips.length, 4);
  assert.equal(warmChips.length, 4);
  assert.equal(hypeChips.length, 4);
  assert.notDeepEqual(warmChips, starterChips);
  assert.notDeepEqual(hypeChips, warmChips);

  // 4. Inline bubble reactions toggle cleanly in ChatBubbleEngine
  assert.equal(QUICK_REACTION_EMOJIS.length, 4);
  const engine = new ChatBubbleEngine();
  const pushed = engine.pushMessage("[Elsword]: *waves* Hey!");
  assert.ok(pushed);
  assert.equal(pushed.entry.mood, "warm");
  assert.equal(engine.toggleReaction(pushed.entry.id, "❤️"), 1);
  assert.equal(engine.getFeed()[0].reactions["❤️"], 1);
  assert.equal(engine.toggleReaction(pushed.entry.id, "❤️"), 0);
  assert.equal(engine.getFeed()[0].reactions["❤️"], undefined);
});
