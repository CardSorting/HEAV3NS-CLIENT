/**
 * Deterministic Emoji, Shortcode, Quick-Say & Recents Catalog (`emojiCatalog.ts`).
 *
 * Pure, DOM-free helpers powering the upgraded IMVU-style chat emoji picker:
 *   - Curated all-ages social emoji set, 1-tap Quick Say phrases, and 3D Pose triggers
 *   - Safe cursor-aware emoji insertion (`insertEmojiAtCursor`) that respects UTF-16
 *     surrogate pairs and the 160 Unicode code-point message cap
 *   - Friendly `:shortcode:` expansion (`expandEmojiShortcodes`)
 *   - Pure emoji-only detection (`isEmojiOnlyMessage`) for jumbo emoji bubbles
 *   - MRU recent-emoji persistence (`EmojiRecentsStore`) with safe storage fallback
 */

const DEFAULT_MAX_CHAT_LEN = 160;

export type EmojiPickerTab = "recent" | "emoji" | "quick" | "poses";

export interface EmojiItem {
  readonly emoji: string;
  readonly label: string;
  readonly shortcode: string;
}

export interface QuickSayItem {
  readonly emoji: string;
  readonly label: string;
  readonly text: string;
}

export interface QuickPoseItem {
  readonly emoji: string;
  readonly label: string;
  readonly cmd: string;
}

export const CURATED_EMOJIS: readonly EmojiItem[] = [
  { emoji: "😊", label: "Smile", shortcode: ":smile:" },
  { emoji: "😄", label: "Grin", shortcode: ":grin:" },
  { emoji: "😂", label: "Laugh", shortcode: ":joy:" },
  { emoji: "🥰", label: "Love", shortcode: ":love:" },
  { emoji: "😍", label: "Heart Eyes", shortcode: ":heart_eyes:" },
  { emoji: "🤩", label: "Starstruck", shortcode: ":starstruck:" },
  { emoji: "😎", label: "Cool", shortcode: ":cool:" },
  { emoji: "🥺", label: "Please", shortcode: ":pleading:" },
  { emoji: "😭", label: "Cry", shortcode: ":cry:" },
  { emoji: "😮", label: "Wow", shortcode: ":wow:" },
  { emoji: "😳", label: "Blush", shortcode: ":blush:" },
  { emoji: "🥳", label: "Party", shortcode: ":party:" },
  { emoji: "👋", label: "Wave", shortcode: ":wave:" },
  { emoji: "🙌", label: "Yay", shortcode: ":yay:" },
  { emoji: "👏", label: "Clap", shortcode: ":clap:" },
  { emoji: "👍", label: "Thumbs Up", shortcode: ":thumbsup:" },
  { emoji: "✌️", label: "Peace", shortcode: ":peace:" },
  { emoji: "🫶", label: "Heart Hands", shortcode: ":heart_hands:" },
  { emoji: "❤️", label: "Red Heart", shortcode: ":heart:" },
  { emoji: "💖", label: "Sparkle Heart", shortcode: ":sparkle_heart:" },
  { emoji: "💜", label: "Purple Heart", shortcode: ":purple_heart:" },
  { emoji: "✨", label: "Sparkles", shortcode: ":sparkles:" },
  { emoji: "⭐", label: "Star", shortcode: ":star:" },
  { emoji: "🔥", label: "Fire", shortcode: ":fire:" },
  { emoji: "💯", label: "100", shortcode: ":100:" },
  { emoji: "🎉", label: "Confetti", shortcode: ":tada:" },
  { emoji: "👑", label: "Crown", shortcode: ":crown:" },
  { emoji: "🏆", label: "Trophy", shortcode: ":gg:" },
  { emoji: "🌸", label: "Sakura", shortcode: ":sakura:" },
  { emoji: "🦋", label: "Butterfly", shortcode: ":butterfly:" },
  { emoji: "🎵", label: "Music", shortcode: ":music:" },
  { emoji: "💫", label: "Dizzy Star", shortcode: ":dizzy:" },
  { emoji: "🐱", label: "Cat", shortcode: ":cat:" },
  { emoji: "🦊", label: "Fox", shortcode: ":fox:" },
  { emoji: "🎀", label: "Ribbon", shortcode: ":ribbon:" },
  { emoji: "💎", label: "Gem", shortcode: ":gem:" },
];

export const QUICK_SAY_PHRASES: readonly QuickSayItem[] = [
  { emoji: "👋", label: "Hi everyone!", text: "Hi everyone! 👋" },
  { emoji: "✨", label: "Nice outfit!", text: "Love your outfit! ✨" },
  { emoji: "💖", label: "So cute!", text: "So cute! 💖" },
  { emoji: "🎉", label: "Let's hang out!", text: "Let's hang out! 🎉" },
  { emoji: "😂", label: "Haha!", text: "Haha! 😂" },
  { emoji: "👑", label: "Looking awesome!", text: "Looking awesome! 👑" },
];

export const QUICK_POSE_COMMANDS: readonly QuickPoseItem[] = [
  { emoji: "🙌", label: "Wave", cmd: "/hello" },
  { emoji: "🪑", label: "Sit", cmd: "/sit" },
  { emoji: "😄", label: "Laugh", cmd: "/laugh" },
  { emoji: "💃", label: "Dance", cmd: "/dance" },
];

const SHORTCODE_MAP: ReadonlyMap<string, string> = (() => {
  const map = new Map<string, string>();
  for (const item of CURATED_EMOJIS) {
    map.set(item.shortcode, item.emoji);
  }
  // Common friendly aliases
  map.set(":lol:", "😂");
  map.set(":<3:", "❤️");
  map.set(":ok:", "👍");
  map.set(":hi:", "👋");
  return map;
})();

/** Expands known `:shortcode:` tokens (case-insensitive) into Unicode emojis without touching unknown colons. */
export function expandEmojiShortcodes(raw: string): string {
  if (!raw || !raw.includes(":")) return raw;
  return raw.replace(/:[a-z0-9_<>+]{2,20}:/gi, (token) => {
    return SHORTCODE_MAP.get(token.toLowerCase()) ?? token;
  });
}

/**
 * Returns `true` when `text` consists purely of 1..3 emoji clusters (ignoring spaces)
 * so chat bubbles can render expressive jumbo emojis.
 */
export function isEmojiOnlyMessage(text: string): boolean {
  const trimmed = text.trim();
  if (!trimmed) return false;
  // Strip whitespace and verify no ASCII letters/digits/punctuation remain
  const compact = trimmed.replace(/\s+/g, "");
  if (!compact) return false;
  // Match extended pictographics with optional variation selectors, skin-tone modifiers, and ZWJ sequences
  const emojiClusterRe = /^(?:\p{Extended_Pictographic}(?:\uFE0F|\uFE0E|\p{Emoji_Modifier})?(?:\u200D\p{Extended_Pictographic}(?:\uFE0F|\uFE0E|\p{Emoji_Modifier})?)*)+$/u;
  if (!emojiClusterRe.test(compact)) return false;
  // Count individual emoji clusters (must be 1..3 for jumbo display)
  const clusters = compact.match(/\p{Extended_Pictographic}(?:\uFE0F|\uFE0E|\p{Emoji_Modifier})?(?:\u200D\p{Extended_Pictographic}(?:\uFE0F|\uFE0E|\p{Emoji_Modifier})?)*/gu);
  return Boolean(clusters && clusters.length >= 1 && clusters.length <= 3);
}

/**
 * Inserts `emoji` at `[selectionStart, selectionEnd]` in `value`, safely clamping to `maxLen`
 * Unicode code points so UTF-16 surrogate pairs are never split.
 */
export function insertEmojiAtCursor(
  value: string,
  selectionStart: number | null,
  selectionEnd: number | null,
  emoji: string,
  maxLen = DEFAULT_MAX_CHAT_LEN
): { value: string; caret: number } {
  const len = value.length;
  const start = Math.max(0, Math.min(len, selectionStart ?? len));
  const end = Math.max(start, Math.min(len, selectionEnd ?? start));
  const nextRaw = value.slice(0, start) + emoji + value.slice(end);
  const codePoints = Array.from(nextRaw);
  if (codePoints.length <= maxLen) {
    return { value: nextRaw, caret: start + emoji.length };
  }
  const clamped = codePoints.slice(0, maxLen).join("");
  return { value: clamped, caret: Math.min(start + emoji.length, clamped.length) };
}

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

export const DEFAULT_RECENT_EMOJIS: readonly string[] = [
  "👋", "😊", "✨", "💖", "😂", "🔥", "🎉", "👑",
];

/**
 * Bounded MRU store for recently used emojis with safe `localStorage` persistence.
 */
export class EmojiRecentsStore {
  private readonly storageKey: string;
  private readonly maxItems: number;
  private readonly storage: StorageLike | null;
  private items: string[];

  constructor(
    storage?: StorageLike | null,
    storageKey = "heav3ns_recent_emojis_v1",
    maxItems = 12
  ) {
    this.storageKey = storageKey;
    this.maxItems = Math.max(4, maxItems);
    this.storage = storage === undefined ? this.resolveBrowserStorage() : storage;
    this.items = this.load();
  }

  private resolveBrowserStorage(): StorageLike | null {
    try {
      if (typeof window !== "undefined" && window.localStorage) {
        return window.localStorage;
      }
    } catch {
      // Storage blocked in private/sandboxed contexts
    }
    return null;
  }

  private load(): string[] {
    if (!this.storage) return [...DEFAULT_RECENT_EMOJIS].slice(0, this.maxItems);
    try {
      const raw = this.storage.getItem(this.storageKey);
      if (!raw) return [...DEFAULT_RECENT_EMOJIS].slice(0, this.maxItems);
      const parsed = JSON.parse(raw);
      if (!Array.isArray(parsed)) return [...DEFAULT_RECENT_EMOJIS].slice(0, this.maxItems);
      const clean = parsed.filter((x): x is string => typeof x === "string" && x.trim().length > 0);
      return clean.length > 0 ? clean.slice(0, this.maxItems) : [...DEFAULT_RECENT_EMOJIS].slice(0, this.maxItems);
    } catch {
      return [...DEFAULT_RECENT_EMOJIS].slice(0, this.maxItems);
    }
  }

  private save(): void {
    if (!this.storage) return;
    try {
      this.storage.setItem(this.storageKey, JSON.stringify(this.items));
    } catch {
      // Ignore quota / privacy mode errors
    }
  }

  public record(emoji: string): readonly string[] {
    const clean = emoji.trim();
    if (!clean) return this.items;
    this.items = [clean, ...this.items.filter((x) => x !== clean)].slice(0, this.maxItems);
    this.save();
    return this.items;
  }

  public list(): readonly string[] {
    return this.items;
  }
}
