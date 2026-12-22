/**
 * Replika-Inspired Social Chat Enhancements (`replikaChatFeatures.ts`).
 *
 * Pure, DOM-free helpers bringing Replika's most expressive 3D-avatar chat UX
 * into HEAV3NS-CLIENT's non-blocking IMVU-style chat:
 *   1. `*roleplay action*` segment parser (`parseRoleplaySegments`) for italic styled actions
 *   2. Contextual 3D avatar reaction & mood inference (`inferAvatarReactionFromChat`)
 *      that automatically triggers authentic 3D village emotes (`/hello`, `/laugh`, `/dance`, `/sit`)
 *   3. Dynamic conversation-starter suggestion chips (`getContextualSuggestions`)
 *   4. Inline bubble quick-reactions (`QUICK_REACTION_EMOJIS`)
 */

export type ChatMood = "neutral" | "warm" | "joy" | "hype" | "calm";

export interface RoleplaySegment {
  readonly kind: "text" | "action";
  readonly text: string;
}

export interface AvatarReactionCue {
  readonly poseCmd: "/hello" | "/laugh" | "/dance" | "/sit" | null;
  readonly mood: ChatMood;
}

export interface ChatSuggestionChip {
  readonly label: string;
  readonly text: string;
}

export const QUICK_REACTION_EMOJIS: readonly string[] = ["❤️", "😂", "✨", "👍"];

/**
 * Splits a chat message into plain text and `*roleplay action*` segments.
 * Unmatched asterisks are preserved safely as plain text.
 */
export function parseRoleplaySegments(text: string): RoleplaySegment[] {
  if (!text) return [];
  if (!text.includes("*")) return [{ kind: "text", text }];

  const segments: RoleplaySegment[] = [];
  const regex = /\*([^*\n]+)\*/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;

  while ((match = regex.exec(text)) !== null) {
    const inner = match[1].trim();
    if (!inner) continue;
    if (match.index > lastIndex) {
      segments.push({ kind: "text", text: text.slice(lastIndex, match.index) });
    }
    segments.push({ kind: "action", text: inner });
    lastIndex = match.index + match[0].length;
  }

  if (lastIndex < text.length) {
    segments.push({ kind: "text", text: text.slice(lastIndex) });
  }
  return segments.length > 0 ? segments : [{ kind: "text", text }];
}

/**
 * Infers an automatic 3D hero emote command and subtle bubble mood glow from
 * natural greetings, laughter, celebration, sitting cues, emojis, or `*roleplay*`.
 */
export function inferAvatarReactionFromChat(text: string): AvatarReactionCue {
  const lower = text.toLowerCase();

  // 1. Dance / Hype celebration
  if (
    /\b(dance|dancing|party|groove|boogie|let'?s go|lets go|woohoo|hype)\b/.test(lower) ||
    /[💃🕺🎉🔥🥳👑]/u.test(text)
  ) {
    return { poseCmd: "/dance", mood: "hype" };
  }

  // 2. Laugh / Joy
  if (
    /\b(haha+|hehe+|lmao|lmfao|rofl|lol|laugh|laughs|laughing|giggle|funny)\b/.test(lower) ||
    /[😂🤣😄😆]/u.test(text)
  ) {
    return { poseCmd: "/laugh", mood: "joy" };
  }

  // 3. Sit / Relax / Calm
  if (/\b(sit|sits|sitting|chill|chilling|relax|rest|resting)\b/.test(lower) || /🪑/u.test(text)) {
    return { poseCmd: "/sit", mood: "calm" };
  }

  // 4. Wave / Greeting / Warmth
  if (
    /\b(hi|hey|hello|heya|hiya|howdy|welcome|greetings|wave|waves|waving|yo|sup)\b/.test(lower) ||
    /[👋🙌]/u.test(text)
  ) {
    return { poseCmd: "/hello", mood: "warm" };
  }

  // 5. Warm affection / compliments (mood tint without interrupting current pose)
  if (
    /\b(love|cute|awesome|amazing|thank|thanks|ty|pretty|stylish|outfit|sweet|nice)\b/.test(lower) ||
    /[❤️💖💜🥰😍✨🫶🌸]/u.test(text)
  ) {
    return { poseCmd: null, mood: "warm" };
  }

  return { poseCmd: null, mood: "neutral" };
}

const DEFAULT_SUGGESTIONS: readonly ChatSuggestionChip[] = [
  { label: "👋 Hi everyone!", text: "Hi everyone! 👋" },
  { label: "✨ Nice outfit!", text: "Love your outfit! ✨" },
  { label: "*waves*", text: "*waves happily* Hey!" },
  { label: "💃 Let's dance!", text: "Let's dance! 🎉" },
];

const WARM_FOLLOWUPS: readonly ChatSuggestionChip[] = [
  { label: "🥰 Thank you!", text: "Thank you so much! 🥰" },
  { label: "😊 How are you?", text: "How is everyone doing? 😊" },
  { label: "✨ You too!", text: "Your style is amazing too! ✨" },
  { label: "*smiles*", text: "*smiles warmly* 💖" },
];

const JOY_FOLLOWUPS: readonly ChatSuggestionChip[] = [
  { label: "😂 Haha!", text: "Haha that's awesome! 😂" },
  { label: "🙌 Yay!", text: "Yay! 🙌" },
  { label: "*giggles*", text: "*laughs* Too funny! 😄" },
  { label: "🎉 Party!", text: "Party time! 🎉" },
];

const HYPE_FOLLOWUPS: readonly ChatSuggestionChip[] = [
  { label: "🔥 Let's go!", text: "Let's go!! 🔥" },
  { label: "💃 *dances*", text: "*dances to the beat* 💃" },
  { label: "👑 Iconic!", text: "So iconic! 👑" },
  { label: "✨ Vibe!", text: "Best vibes in Sylphwood Haven! ✨" },
];

const CALM_FOLLOWUPS: readonly ChatSuggestionChip[] = [
  { label: "🪑 *chills*", text: "*sits and relaxes* 🌸" },
  { label: "🎵 Nice vibes", text: "Such peaceful vibes here 🎵" },
  { label: "👋 Join us!", text: "Come hang out! 👋" },
  { label: "✨ Photo?", text: "Let's take a fashion pose! ✨" },
];

/**
 * Returns 4 contextual Replika-style conversation-starter chips tailored to the
 * latest message's mood so players always have effortless 1-tap replies.
 */
export function getContextualSuggestions(lastMessageText?: string | null): readonly ChatSuggestionChip[] {
  if (!lastMessageText || !lastMessageText.trim()) {
    return DEFAULT_SUGGESTIONS;
  }
  const { mood } = inferAvatarReactionFromChat(lastMessageText);
  switch (mood) {
    case "warm":
      return WARM_FOLLOWUPS;
    case "joy":
      return JOY_FOLLOWUPS;
    case "hype":
      return HYPE_FOLLOWUPS;
    case "calm":
      return CALM_FOLLOWUPS;
    default:
      return DEFAULT_SUGGESTIONS;
  }
}
