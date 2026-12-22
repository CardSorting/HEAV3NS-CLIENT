/**
 * Interactive Roleplay Storyteller Engine (`roleplayEngine.ts`).
 *
 * Powers HEAV3NS-CLIENT's mobile-first Social Roleplay & Story Rooms with:
 *   1. 5 Calibrated Scene Atmosphere Moods (`twilight`, `midnight`, `rainy`, `hearthfire`, `arcane`)
 *      driving BOTH CSS room ambiance AND real-time Three.js 3D lighting inside `SparringRoom3DStage`!
 *   2. 8 Curated Interactive Storyline Templates across 4 Themes (`fantasy`, `chill`, `drama`, `slice_of_life`),
 *      each with a pre-matched authentic 3D Stage, Opening Hook, Mood, and 3 Branching Story Choices.
 *   3. Authentic In-Character Cast NPC Persona Engine (`Low`, `Edan`, `Lime`, `Penensio`, `Wooden Mushroom`)
 *      producing reactive, keyword- & mood-aware RP lines + overhead card speech bubbles.
 *   4. Tabletop d20 Fate Dice Roll evaluator (`Critical Success`, `Success`, `Complication`, `Twist`)
 *      for collaborative interactive storytelling!
 */
import type { RoleplayMoodId, RoleplayThemeId } from "./types.ts";

export interface RoleplayMoodSpec {
  id: RoleplayMoodId;
  label: string;
  icon: string;
  /** CSS primary accent tint for the room backdrop & scenario ribbon. */
  accentHex: string;
  /** Three.js HemisphereLight sky / ground hex colors. */
  hemiSky: number;
  hemiGround: number;
  hemiIntensity: number;
  /** Three.js Key DirectionalLight color & intensity. */
  keyColor: number;
  keyIntensity: number;
  /** Three.js Rim DirectionalLight color & intensity. */
  rimColor: number;
  rimIntensity: number;
}

export const ROLEPLAY_MOODS: Record<RoleplayMoodId, RoleplayMoodSpec> = {
  twilight: {
    id: "twilight",
    label: "Twilight",
    icon: "🌅",
    accentHex: "#f59e0b",
    hemiSky: 0xffe8cc,
    hemiGround: 0x3b2640,
    hemiIntensity: 1.0,
    keyColor: 0xffd7a8,
    keyIntensity: 1.32,
    rimColor: 0xc084fc,
    rimIntensity: 0.62,
  },
  midnight: {
    id: "midnight",
    label: "Midnight",
    icon: "🌙",
    accentHex: "#60a5fa",
    hemiSky: 0xbfdbfe,
    hemiGround: 0x172554,
    hemiIntensity: 0.92,
    keyColor: 0xe0f2fe,
    keyIntensity: 1.18,
    rimColor: 0x818cf8,
    rimIntensity: 0.72,
  },
  rainy: {
    id: "rainy",
    label: "Rainy",
    icon: "🌧",
    accentHex: "#38bdf8",
    hemiSky: 0xcffafe,
    hemiGround: 0x1e293b,
    hemiIntensity: 0.96,
    keyColor: 0xe2e8f0,
    keyIntensity: 1.12,
    rimColor: 0x38bdf8,
    rimIntensity: 0.65,
  },
  hearthfire: {
    id: "hearthfire",
    label: "Hearthfire",
    icon: "🔥",
    accentHex: "#fb923c",
    hemiSky: 0xffedd5,
    hemiGround: 0x431407,
    hemiIntensity: 1.04,
    keyColor: 0xffe4b5,
    keyIntensity: 1.36,
    rimColor: 0xfb923c,
    rimIntensity: 0.68,
  },
  arcane: {
    id: "arcane",
    label: "Arcane",
    icon: "✨",
    accentHex: "#c084fc",
    hemiSky: 0xf3e8ff,
    hemiGround: 0x2e1065,
    hemiIntensity: 0.98,
    keyColor: 0xf5f3ff,
    keyIntensity: 1.24,
    rimColor: 0xe879f9,
    rimIntensity: 0.78,
  },
};

export const ROLEPLAY_MOOD_LIST: readonly RoleplayMoodSpec[] = [
  ROLEPLAY_MOODS.twilight,
  ROLEPLAY_MOODS.midnight,
  ROLEPLAY_MOODS.rainy,
  ROLEPLAY_MOODS.hearthfire,
  ROLEPLAY_MOODS.arcane,
];

export interface StoryTemplateSpec {
  id: string;
  title: string;
  theme: RoleplayThemeId;
  mood: RoleplayMoodId;
  stageSlug: string;
  scenario: string;
  choices: readonly [string, string, string];
}

export const STORY_TEMPLATES: readonly StoryTemplateSpec[] = [
  {
    id: "tpl_garpai_council",
    title: "Garpai Cliffside Council",
    theme: "fantasy",
    mood: "twilight",
    stageSlug: "garpai_rock",
    scenario:
      "Wind sweeps across Garpai's desert cliffs as travelers convene at sunset with a sealed guild scroll.",
    choices: [
      "📜 Break the wax seal on the scroll",
      "🔭 Scan the canyon ridge for scouts",
      "🤝 Swear an alliance before nightfall",
    ],
  },
  {
    id: "tpl_sander_oasis",
    title: "Moonlit Mirage Oasis Camp",
    theme: "fantasy",
    mood: "midnight",
    stageSlug: "sander_oasis",
    scenario:
      "Lanterns shimmer over Mirage Oasis while desert scouts swap legends and wait out the approaching sandstorm.",
    choices: [
      "🏮 Light the silver signal lantern",
      "🗺 Unroll the ancient Astral map",
      "💧 Share water & trade travel stories",
    ],
  },
  {
    id: "tpl_druid_glade",
    title: "Druid Glade Whispering Ruins",
    theme: "fantasy",
    mood: "arcane",
    stageSlug: "elder_druid_pvp",
    scenario:
      "Floating runes awaken beneath the canopy of Druid Forest Glade, humming in sync with your Astral resonance.",
    choices: [
      "✨ Touch the glowing monolith",
      "🌿 Listen to the forest spirits",
      "🛡 Stand guard at the stone arch",
    ],
  },
  {
    id: "tpl_hope_bridge",
    title: "Hope Bridge Rainy Night",
    theme: "chill",
    mood: "rainy",
    stageSlug: "hope_bridge",
    scenario:
      "Soft rain echoes along Hope Bridge — drop in to show off outfits, share *roleplay actions*, and unwind.",
    choices: [
      "☔ Share an umbrella by the railing",
      "👗 Strike a runway pose in the rain",
      "🎶 Hum a quiet melody over the water",
    ],
  },
  {
    id: "tpl_castle_truce",
    title: "Castle Rooftop Midnight Truce",
    theme: "drama",
    mood: "midnight",
    stageSlug: "wally_castle_roof",
    scenario:
      "Under a silver moon above Wally's Castle, two old rivals call an uneasy truce before dawn breaks.",
    choices: [
      "⚔ Plant your blade in peace",
      "🕵 Reveal the hidden informant's name",
      "⚡ Challenge their claim on the spot",
    ],
  },
  {
    id: "tpl_velder_shadows",
    title: "Solstice Ember Pact",
    theme: "drama",
    mood: "hearthfire",
    stageSlug: "winter_velder",
    scenario:
      "Torchlight flickers across Winter Solstice's snow-dusted plaza as an urgent courier arrives with half a burned letter.",
    choices: [
      "🔥 Read the surviving lines aloud",
      "🚪 Bar the courtyard gates",
      "🎭 Mask your true allegiance",
    ],
  },
  {
    id: "tpl_courtyard_tea",
    title: "Astralyn Courtyard Tea & Banter",
    theme: "slice_of_life",
    mood: "hearthfire",
    stageSlug: "training_room",
    scenario:
      "Warm spiced tea and lighthearted banter fill the lantern-lit wooden courtyard after a long journey.",
    choices: [
      "🍵 Pour another round of Sylphwood tea",
      "📖 Tell an exaggerated adventure tale",
      "😄 Dare everyone to an emote-off",
    ],
  },
  {
    id: "tpl_hamel_stargaze",
    title: "Eleos Bay Stargazing Lounge",
    theme: "chill",
    mood: "arcane",
    stageSlug: "eleos_bay",
    scenario:
      "Crystal reflections dance across Eleos Bay while friends gather for late-night confessions and chill vibes.",
    choices: [
      "🌟 Make a wish on the canal lights",
      "💬 Ask a bold truth-or-dare question",
      "🪩 Start an impromptu dockside dance",
    ],
  },
] as const;

export const QUICK_RP_ACTIONS: readonly { label: string; text: string }[] = [
  { label: "👋 Wave", text: "*waves warmly across the room* Hey everyone!" },
  { label: "🍵 Pour Tea", text: "*pours two steaming cups of spiced tea and slides one over*" },
  { label: "👀 Glance", text: "*glances around cautiously, hand resting near their weapon*" },
  { label: "✨ Pose", text: "*strikes a confident pose beneath the lantern light*" },
  { label: "😄 Laugh", text: "*laughs softly, breaking the tension in the room*" },
  { label: "🪑 Sit", text: "*settles onto the stone ledge and gazes up at the sky*" },
] as const;

export interface DiceRollOutcome {
  roll: number;
  sides: number;
  tier: "critical_success" | "success" | "complication" | "dramatic_twist";
  label: string;
  narration: string;
}

/** Deterministic/seeded-capable tabletop d20 fate roll evaluator for interactive storytelling. */
export function evaluateStoryDiceRoll(
  rollerName: string,
  sides = 20,
  explicitRoll?: number
): DiceRollOutcome {
  const safeSides = Math.max(2, Math.min(100, Math.floor(sides)));
  const roll =
    explicitRoll !== undefined
      ? Math.max(1, Math.min(safeSides, Math.floor(explicitRoll)))
      : 1 + Math.floor(Math.random() * safeSides);

  const ratio = roll / safeSides;
  let tier: DiceRollOutcome["tier"];
  let label: string;
  let flavor: string;

  if (roll === safeSides || ratio >= 0.9) {
    tier = "critical_success";
    label = "Critical Success";
    flavor = "Fortune shines — the bold move succeeds beyond expectation!";
  } else if (ratio >= 0.55) {
    tier = "success";
    label = "Success";
    flavor = "The scene turns smoothly in your favor.";
  } else if (ratio >= 0.25) {
    tier = "complication";
    label = "Complication";
    flavor = "It almost works — but an unexpected hitch raises the stakes!";
  } else {
    tier = "dramatic_twist";
    label = "Dramatic Twist";
    flavor = "Fate intervenes with a sudden plot twist!";
  }

  return {
    roll,
    sides: safeSides,
    tier,
    label,
    narration: `*rolls d${safeSides} → ${roll}/${safeSides} (${label})* ${flavor}`,
  };
}

interface CastPersona {
  id: string;
  displayName: string;
  greetings: readonly string[];
  fantasy: readonly string[];
  chill: readonly string[];
  drama: readonly string[];
  slice_of_life: readonly string[];
  onChoice: readonly string[];
}

const CAST_PERSONAS: Record<string, CastPersona> = {
  low: {
    id: "low",
    displayName: "Low",
    greetings: [
      "*adjusts his gauntlet with a grin* Ready to see where this story goes!",
      "*leans his broadsword against his shoulder* Good to see a familiar face here.",
    ],
    fantasy: [
      "*squints toward the horizon* That El signature isn't ordinary — stay sharp.",
      "*taps the hilt of his blade* If there's a secret in those ruins, we'll uncover it together.",
    ],
    chill: [
      "*stretches arms behind his head* Honestly, a quiet breather beats patrol duty any day.",
      "*chuckles* Nice outfit! Even a knight needs some downtime.",
    ],
    drama: [
      "*narrows his eyes* A truce only holds as long as both sides tell the truth.",
      "*steps forward calmly* Say what you came here to say. No more riddles.",
    ],
    slice_of_life: [
      "*takes a hearty sip of tea* Ah, nothing beats warm tea after training!",
      "*laughs* Don't tell Camilla I'm taking a break in the courtyard.",
    ],
    onChoice: [
      "*nods decisively* Bold call — I've got your back!",
      "*grins* Now *that's* how you move a story forward!",
    ],
  },
  edan: {
    id: "edan",
    displayName: "Edan",
    greetings: [
      "*folds his arms silently before offering a slight nod* Proceed.",
      "*glances over his dark coat* You chose an interesting setting for this meeting.",
    ],
    fantasy: [
      "*studies the shifting wind* Ancient relics rarely sleep for long.",
      "*speaks in a low tone* Keep your voice down — shadows listen out here.",
    ],
    chill: [
      "*leans calmly against the railing* The rain drowns out the noise of the city. Peaceful.",
      "*gives a rare faint smile* I suppose even blades need a quiet evening.",
    ],
    drama: [
      "*places a hand near his katana* Every alliance has a price. Name yours.",
      "*watches the rooftops* Someone else is already watching this rendezvous.",
    ],
    slice_of_life: [
      "*stirs his cup slowly* Not bad... though I prefer mine bitter.",
      "*raises an eyebrow* You really expect me to join an emote-off?",
    ],
    onChoice: [
      "*eyes glint sharply* Interesting choice. Let's see what follows.",
      "*steps beside you* Very well. Lead the way.",
    ],
  },
  lime: {
    id: "lime",
    displayName: "Lime",
    greetings: [
      "*hops lightly onto a stone and waves* Yay, the whole cast is getting together!",
      "*spins playfully* Ooh, love the vibe in here already!",
    ],
    fantasy: [
      "*listens to the breeze* The wind spirits are whispering — something magical is close!",
      "*points ahead excitedly* Look! Did you see that shimmer near the ridge?",
    ],
    chill: [
      "*kicks her feet gently* Best hangout spot in Astralyn, hands down!",
      "*admires the lantern glow* Your style totally fits this scene!",
    ],
    drama: [
      "*gasps softly* Wait — you mean the truce was a setup the whole time?!",
      "*steps in swiftly* Hold on! Before anyone draws a weapon, hear me out!",
    ],
    slice_of_life: [
      "*claps happily* More tea and stories! Who's going first?",
      "*giggles* This is way cozier than running errands across Mirage Dunes!",
    ],
    onChoice: [
      "*eyes sparkle* Ooh, plot twist! I'm totally in!",
      "*cheers lightly* Best decision yet — let's see what happens next!",
    ],
  },
  penensio: {
    id: "penensio",
    displayName: "Penensio",
    greetings: [
      "*bows politely with a faint rune glow* Greetings, fellow traveler.",
      "*traces a small rune in the air* An intriguing chapter begins tonight.",
    ],
    fantasy: [
      "*examines the glowing inscriptions* These runes predate even Tidewater's founding.",
      "*channels a soft blue spark* Let me illuminate the path ahead for us.",
    ],
    chill: [
      "*smiles serenely* The starlight reflects beautifully here. Take your time.",
      "*relaxes his stance* A refined gathering indeed.",
    ],
    drama: [
      "*speaks with measured poise* Secrets weigh heaviest right before dawn.",
      "*raises a glowing palm* Let wisdom prevail before steel is drawn.",
    ],
    slice_of_life: [
      "*accepts a warm cup graciously* My compliments to the host.",
      "*chuckles warmly* Even Red Knights appreciate a peaceful evening.",
    ],
    onChoice: [
      "*nods thoughtfully* A shrewd turn in our tale.",
      "*summons a small guiding spark* The next chapter awaits.",
    ],
  },
  wooden_mushroom: {
    id: "wooden_mushroom",
    displayName: "Wooden Mushroom",
    greetings: [
      "*wobbles enthusiastically in place* (Friendly wooden creak!)",
      "*bobs its mushroom cap in a polite bow*",
    ],
    fantasy: ["*emits a mysterious mossy rustle as ancient spores drift past*"],
    chill: ["*sways gently to the ambient breeze, vibing peacefully*"],
    drama: ["*freezes dramatically in the spotlight, refusing to spill any secrets*"],
    slice_of_life: ["*balances a tiny teacup perfectly on top of its wooden cap*"],
    onChoice: ["*hops excitedly twice in approval of the plot twist!*"],
  },
};

/** Generates an authentic, deterministic-indexable in-character reply for a seated Cast NPC. */
export function generateCastNpcReaction(
  botEpicId: string,
  theme: RoleplayThemeId,
  triggerText: string,
  kind: "chat" | "choice" | "dice",
  seed = Date.now()
): { speaker: string; text: string } | null {
  const persona = CAST_PERSONAS[botEpicId.toLowerCase()];
  if (!persona) return null;
  const lower = triggerText.toLowerCase();

  let pool: readonly string[];
  if (kind === "choice" || kind === "dice") {
    pool = persona.onChoice;
  } else if (/\b(hi|hello|hey|yo|greet|wave|welcome)\b/.test(lower)) {
    pool = persona.greetings;
  } else {
    pool = persona[theme] ?? persona.fantasy;
  }
  const idx = Math.abs(Math.floor(seed)) % pool.length;
  return { speaker: persona.displayName, text: pool[idx]! };
}

/** Generates a crisp shareable 6-char room code (e.g., `EL-102`). */
export function formatStoryRoomCode(roomNumber: number): string {
  return `EL-${roomNumber}`;
}
