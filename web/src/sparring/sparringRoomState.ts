/**
 * Authentic Elsword Sparring Channel, Room Creation & 8-Slot Staging State Machine (`sparringRoomState.ts`).
 *
 * Implements KOG's authentic Season 2 Sparring architecture:
 *   - 4 Official Channels from `RoomListData.lua`: Free, Tournament, Play, Training
 *   - 4 Official Modes from `DLG_Create_PVP_Room.lua`: Team Match, Team Death Match,
 *     Survival Brawl (Intrude), and Camilla's Free Training Room
 *   - 16 Real 3D Stages (`sparring_manifest.json`) + Random Map (`?`) selection + HOT/NEW badges
 *   - Authentic 8-Slot (`4 Red` vs `4 Blue`) O/X Host Slot Locking, Item vs Power Mode,
 *     Intrude & Observer toggles, Kill Goal / Time Limit steppers, Wooden Mushroom dummy
 *     & Official Epic NPC partners, and 1-Click Quick Join / Free Training!
 */
import {
  evaluateStoryDiceRoll,
  formatStoryRoomCode,
  STORY_TEMPLATES,
  type DiceRollOutcome,
} from "./roleplayEngine.ts";
import type {
  CreateSparringRoomInput,
  RoleplayChronicleEntry,
  RoleplayMoodId,
  RoleplayThemeId,
  SparringChannelId,
  SparringChannelSpec,
  SparringDummySpec,
  SparringMode,
  SparringMutationResult,
  SparringRoom,
  SparringScreenView,
  SparringStageEntry,
  SparringTeam,
} from "./types.ts";

export interface RoleplayThemeSpec {
  id: RoleplayThemeId;
  label: string;
  shortLabel: string;
  icon: string;
  accent: string;
  channelId: SparringChannelId;
  defaultMode: SparringMode;
  defaultScenario: string;
  sampleTitles: readonly string[];
}

export const ROLEPLAY_THEMES: Record<RoleplayThemeId, RoleplayThemeSpec> = {
  fantasy: {
    id: "fantasy",
    label: "Fantasy & Lore",
    shortLabel: "Fantasy",
    icon: "🏰",
    accent: "#a855f7",
    channelId: "PCC_FREE",
    defaultMode: "team_match",
    defaultScenario:
      "Ancient El resonance pulses across the cliffs as heroes convene to decipher a forgotten prophecy.",
    sampleTitles: [
      "Garpai Cliffside Council · Fantasy RP",
      "Moonlit Sander Oasis · Travelers' Camp",
      "Druid Glade Whispering Ruins",
    ],
  },
  chill: {
    id: "chill",
    label: "Chill & Hangout",
    shortLabel: "Chill",
    icon: "🌙",
    accent: "#38bdf8",
    channelId: "PCC_PLAY",
    defaultMode: "survival",
    defaultScenario:
      "A peaceful lantern-lit lounge to relax, show off outfits, and share late-night stories under the stars.",
    sampleTitles: [
      "Hope Bridge Rainy Night · Chill Lounge",
      "Starlight Deck · Outfit Showcase",
      "Midnight Lantern Hangout",
    ],
  },
  drama: {
    id: "drama",
    label: "Intrigue & Drama",
    shortLabel: "Drama",
    icon: "🎭",
    accent: "#f43f5e",
    channelId: "PCC_TOURNAMENT",
    defaultMode: "team_death_match",
    defaultScenario:
      "Two old rivals meet under an uneasy midnight truce with secrets that could change Elrios forever.",
    sampleTitles: [
      "Castle Rooftop Rivals · Midnight Truce",
      "Velder Shadows · Secret Pact",
      "The Unspoken Oath · Dramatic RP",
    ],
  },
  slice_of_life: {
    id: "slice_of_life",
    label: "Tavern & Slice of Life",
    shortLabel: "Slice of Life",
    icon: "☕",
    accent: "#f59e0b",
    channelId: "PCC_RECRUIT",
    defaultMode: "free_training",
    defaultScenario:
      "Warm spiced tea, cozy courtyard chatter, and lighthearted adventures after a long day across town.",
    sampleTitles: [
      "Elrios Courtyard · Cozy Tea & Banter",
      "Ruben Inn · After-Hours Stories",
      "Academy Rooftop · Lunchtime RP",
    ],
  },
};

export const ROLEPLAY_THEME_LIST: readonly RoleplayThemeSpec[] = [
  ROLEPLAY_THEMES.fantasy,
  ROLEPLAY_THEMES.chill,
  ROLEPLAY_THEMES.drama,
  ROLEPLAY_THEMES.slice_of_life,
];

export function inferRoleplayTheme(
  channelId: SparringChannelId,
  mode: SparringMode
): RoleplayThemeId {
  if (mode === "free_training" || channelId === "PCC_RECRUIT") return "slice_of_life";
  if (mode === "survival" || channelId === "PCC_PLAY") return "chill";
  if (mode === "team_death_match" || channelId === "PCC_TOURNAMENT") return "drama";
  return "fantasy";
}

export const DEFAULT_SPARRING_CHANNELS: readonly SparringChannelSpec[] = [
  {
    id: "PCC_FREE",
    room_list_id: 3,
    name: "Free Channel",
    badge: "ALL RANKS",
    description: "Open Sparring Channel for all ranks — 1v1 to 4v4 Team Match, Death Match & Survival.",
    default_normalized: false,
    default_item_mode: false,
  },
  {
    id: "PCC_TOURNAMENT",
    room_list_id: 4,
    name: "Tournament Channel",
    badge: "NORMALIZED",
    description: "Competitive Sparring rules — normalized stats, Power Mode (no items), zero interference.",
    default_normalized: true,
    default_item_mode: false,
  },
  {
    id: "PCC_PLAY",
    room_list_id: 5,
    name: "Play Channel",
    badge: "CASUAL / ITEMS",
    description: "Casual sparring & hangout rooms — Item Mode drops enabled and Intrude join-in-progress.",
    default_normalized: false,
    default_item_mode: true,
  },
  {
    id: "PCC_RECRUIT",
    room_list_id: 6,
    name: "Training Channel",
    badge: "PRACTICE",
    description: "Camilla's Training Channel — Free Training sandbox, Wooden Mushroom dummies & combo drills.",
    default_normalized: true,
    default_item_mode: false,
  },
] as const;

export const KOG_DEFAULT_ROOM_TITLES: readonly string[] = [
  "1v1 Clean Spar — Come Fight!",
  "Free Sparring — All Ranks Welcome!",
  "Team Death Match — No Lag!",
  "Garpai Rock Practice — Power Mode",
  "Camilla's Free Training — Combo Lab",
  "Sander Oasis Friendly 2v2!",
] as const;

export const SPARRING_KILL_PRESETS: Record<SparringMode, readonly number[]> = {
  team_match: [2, 3, 4, 6],
  team_death_match: [4, 6, 8, 12, 16],
  survival: [3, 5, 7, 10],
  free_training: [0],
};

export const SPARRING_TIME_PRESETS: readonly number[] = [180, 240, 300, 400, 600] as const;

export const SPARRING_MODE_META: Record<
  SparringMode,
  { label: string; shortLabel: string; badge: string; defaultKills: number; defaultTimeSecs: number }
> = {
  team_match: {
    label: "Team Match",
    shortLabel: "Team",
    badge: "TEAM",
    defaultKills: 3,
    defaultTimeSecs: 300,
  },
  team_death_match: {
    label: "Team Death Match",
    shortLabel: "Death Match",
    badge: "DEATH",
    defaultKills: 8,
    defaultTimeSecs: 400,
  },
  survival: {
    label: "Survival Brawl",
    shortLabel: "Survival",
    badge: "FFA",
    defaultKills: 5,
    defaultTimeSecs: 300,
  },
  free_training: {
    label: "Free Training",
    shortLabel: "Training",
    badge: "PRACTICE",
    defaultKills: 0,
    defaultTimeSecs: 0,
  },
};

export const SPARRING_BOT_PARTNERS: readonly {
  id: string;
  nickname: string;
  classTitle: string;
  heroId: string;
  epicId?: string;
}[] = [
  { id: "bot_dummy", nickname: "Wooden Mushroom", classTitle: "Camilla's Training Dummy", heroId: "elsword", epicId: "wooden_mushroom" },
  { id: "bot_low", nickname: "Low", classTitle: "Lord Knight · Epic NPC", heroId: "elsword", epicId: "low" },
  { id: "bot_edan", nickname: "Edan", classTitle: "Blade Master · Epic NPC", heroId: "raven", epicId: "edan" },
  { id: "bot_lime", nickname: "Lime", classTitle: "Wind Sneaker · Epic NPC", heroId: "rena", epicId: "lime" },
  { id: "bot_penensio", nickname: "Penensio", classTitle: "Rune Slayer · Epic NPC", heroId: "elsword", epicId: "penensio" },
] as const;

export const SPARRING_MAX_SLOTS = 4; // Mobile-first 2v2 cap: slots 0..1 Red, 2..3 Blue

/**
 * Deterministic `WorldInstanceHub`-compatible room slug so every friend inside the same
 * Story Room enters the exact same live 3D multiplayer room instance on `WS /v1/world/ws/:slug`.
 */
export function resolveStoryRoomWorldSlug(
  room: Pick<SparringRoom, "id" | "stageSlug" | "isOnlineServerRoom">
): string {
  if (room.isOnlineServerRoom && room.id) {
    const cleanId = room.id
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9_-]/g, "")
      .slice(0, 40);
    if (cleanId) return `rp_room_${cleanId}`;
  }
  const cleanStage = (room.stageSlug || "training_room")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]/g, "")
    .slice(0, 40);
  return `sparring_${cleanStage || "training_room"}`;
}

export interface OnlineRpRoomSnapshotInput {
  room_id: string;
  room_code: string;
  channel_id: string;
  mode: string;
  theme: string;
  mood: string;
  title: string;
  scenario: string;
  stage_slug: string;
  host_nickname: string;
  max_players: number;
  slots?: readonly {
    slot_index: number;
    team: string;
    open: boolean;
    occupant_account_id: string | null;
    occupant_nickname: string | null;
    occupant_hero_id: string | null;
    ready: boolean;
    is_host: boolean;
    is_ai_harness?: boolean;
    model_id?: string | null;
  }[];
  chronicles?: readonly {
    id: string;
    sender: string;
    kind: string;
    text: string;
    created_at: string;
  }[];
}

export function buildSlotLockMask(maxPlayers: 2 | 4): boolean[] {
  const perTeam = maxPlayers === 2 ? 1 : 2;
  const mask = new Array<boolean>(SPARRING_MAX_SLOTS).fill(true);
  for (let i = 0; i < perTeam; i++) {
    mask[i] = false; // Red slots 0..perTeam-1 open
    mask[2 + i] = false; // Blue slots 2..2+perTeam-1 open
  }
  return mask;
}

export function validateSparringTitle(title: string): { ok: boolean; normalized: string; error?: string } {
  const normalized = title.trim().replace(/\s+/g, " ");
  if (normalized.length < 2) {
    return { ok: false, normalized, error: "Room title must be at least 2 characters." };
  }
  if (normalized.length > 32) {
    return { ok: false, normalized, error: "Room title must be 32 characters or fewer." };
  }
  return { ok: true, normalized };
}

export class SparringRoomState {
  public view: SparringScreenView = "browser";
  public channels: SparringChannelSpec[] = [...DEFAULT_SPARRING_CHANNELS];
  public activeChannelId: SparringChannelId = "PCC_FREE";
  public stages: SparringStageEntry[] = [];
  public trainingDummy: SparringDummySpec | null = null;
  public uiSprites: Record<string, string> = {};
  public sfx: Record<string, string> = {};
  public rooms: SparringRoom[] = [];
  public activeRoomId: string | null = null;
  public filterMode: "all" | SparringMode = "all";
  public filterTheme: "all" | RoleplayThemeId = "all";
  public filterFavoritesOnly = false;
  public favoriteRoomIds = new Set<string>();
  public searchQuery = "";
  public page = 1;
  public inActiveStage = false;

  private nextRoomNumber = 106;
  private playerNickname = "Elsword";
  private playerClassTitle = "Lord Knight";
  private playerHeroId = "elsword";
  private playerLevel = 65;

  constructor() {
    this.loadFavoriteRoomIds();
    this.seedDefaultRooms();
  }

  private loadFavoriteRoomIds(): void {
    try {
      if (typeof localStorage === "undefined") return;
      const raw = localStorage.getItem("heav3ns_rp_favorites_v1");
      if (!raw) return;
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        for (const id of parsed) {
          if (typeof id === "string") this.favoriteRoomIds.add(id);
        }
      }
    } catch {
      // Ignore unavailable storage in headless tests
    }
  }

  private saveFavoriteRoomIds(): void {
    try {
      if (typeof localStorage === "undefined") return;
      localStorage.setItem(
        "heav3ns_rp_favorites_v1",
        JSON.stringify(Array.from(this.favoriteRoomIds))
      );
    } catch {
      // Ignore storage quota / headless errors
    }
  }

  public toggleFavoriteRoom(roomId: string): boolean {
    if (this.favoriteRoomIds.has(roomId)) {
      this.favoriteRoomIds.delete(roomId);
    } else {
      this.favoriteRoomIds.add(roomId);
    }
    this.saveFavoriteRoomIds();
    return this.favoriteRoomIds.has(roomId);
  }

  public setPlayerIdentity(
    nickname: string,
    classTitle: string,
    level = 65,
    heroId?: string
  ): void {
    this.playerNickname = nickname;
    this.playerClassTitle = classTitle;
    this.playerLevel = level;
    if (heroId) this.playerHeroId = heroId;
    const active = this.getActiveRoom();
    if (active) {
      const me = active.participants.find((p) => p.isPlayer);
      if (me) {
        me.nickname = nickname;
        me.classTitle = classTitle;
        me.level = level;
        me.heroId = this.playerHeroId;
        if (me.isHost) active.hostName = nickname;
      }
    }
  }

  public setStages(stages: readonly SparringStageEntry[]): void {
    this.stages = [...stages];
  }

  public setChannels(channels: readonly SparringChannelSpec[]): void {
    if (channels.length > 0) this.channels = [...channels];
  }

  public setActiveChannel(channelId: SparringChannelId): void {
    this.activeChannelId = channelId;
  }

  public getActiveChannel(): SparringChannelSpec {
    return this.channels.find((c) => c.id === this.activeChannelId) ?? this.channels[0]!;
  }

  public getStageBySlug(slug: string): SparringStageEntry | undefined {
    if (slug === "random") {
      const pool = this.stages.filter((s) => s.slug !== "training_room");
      const list = pool.length > 0 ? pool : this.stages;
      if (list.length === 0) return undefined;
      return list[Math.floor(Math.random() * list.length)];
    }
    return this.stages.find((s) => s.slug === slug) ?? this.stages[0];
  }

  private seedDefaultRooms(): void {
    this.rooms = [
      {
        id: "spar_seed_101",
        roomNumber: 101,
        channelId: "PCC_RECRUIT",
        title: "Elrios Courtyard · Cozy Tea & Banter",
        hostName: "Camilla",
        mode: "free_training",
        stageSlug: "training_room",
        maxPlayers: 4,
        killGoal: 0,
        timeLimitSecs: 0,
        password: null,
        itemsEnabled: false,
        normalizedStats: true,
        allowIntrude: true,
        observerEnabled: false,
        inProgress: false,
        theme: "slice_of_life",
        mood: "hearthfire",
        roomCode: formatStoryRoomCode(101),
        chapter: 1,
        scenario:
          "Warm spiced tea and lighthearted stories in a quiet wooden courtyard after a long day across Elrios.",
        choices: [...STORY_TEMPLATES[6]!.choices],
        storyBeats: [],
        chronicle: [
          {
            id: "ch_101_1",
            chapter: 1,
            kind: "narration",
            speaker: "Storyteller",
            text: "Warm spiced tea and lighthearted stories in a quiet wooden courtyard after a long day across Elrios.",
            timestamp: Date.now(),
          },
        ],
        slotLocked: buildSlotLockMask(4),
        closedSlots: 0,
        participants: [
          {
            id: "seed_mushroom",
            nickname: "Wooden Mushroom",
            classTitle: "Courtyard Mascot",
            level: 65,
            team: "blue",
            slotIndex: 2,
            ready: true,
            isHost: true,
            isBot: true,
            botEpicId: "wooden_mushroom",
          },
        ],
        chat: [],
      },
      {
        id: "spar_seed_102",
        roomNumber: 102,
        channelId: "PCC_FREE",
        title: "Garpai Cliffside Council · Fantasy RP",
        hostName: "Low",
        mode: "team_match",
        stageSlug: "garpai_rock",
        maxPlayers: 2,
        killGoal: 3,
        timeLimitSecs: 300,
        password: null,
        itemsEnabled: false,
        normalizedStats: true,
        allowIntrude: false,
        observerEnabled: true,
        inProgress: false,
        theme: "fantasy",
        mood: "twilight",
        roomCode: formatStoryRoomCode(102),
        chapter: 1,
        scenario:
          "Wind sweeps across Garpai's desert cliffs as two travelers cross paths at sunset with a sealed guild scroll.",
        choices: [...STORY_TEMPLATES[0]!.choices],
        storyBeats: [],
        chronicle: [
          {
            id: "ch_102_1",
            chapter: 1,
            kind: "narration",
            speaker: "Storyteller",
            text: "Wind sweeps across Garpai's desert cliffs as two travelers cross paths at sunset with a sealed guild scroll.",
            timestamp: Date.now(),
          },
        ],
        slotLocked: buildSlotLockMask(2),
        closedSlots: 2,
        participants: [
          {
            id: "seed_low",
            nickname: "Low",
            classTitle: "Lord Knight",
            level: 65,
            team: "blue",
            slotIndex: 2,
            ready: true,
            isHost: true,
            isBot: true,
            botEpicId: "low",
          },
        ],
        chat: [],
      },
      {
        id: "spar_seed_103",
        roomNumber: 103,
        channelId: "PCC_FREE",
        title: "Castle Rooftop Rivals · Midnight Truce",
        hostName: "Penensio",
        mode: "team_death_match",
        stageSlug: "wally_castle_roof",
        maxPlayers: 4,
        killGoal: 8,
        timeLimitSecs: 400,
        password: null,
        itemsEnabled: false,
        normalizedStats: true,
        allowIntrude: true,
        observerEnabled: false,
        inProgress: false,
        theme: "drama",
        mood: "midnight",
        roomCode: formatStoryRoomCode(103),
        chapter: 1,
        scenario:
          "Under a silver moon above Wally's Castle, unlikely allies call a temporary truce before dawn breaks.",
        choices: [...STORY_TEMPLATES[4]!.choices],
        storyBeats: [],
        chronicle: [
          {
            id: "ch_103_1",
            chapter: 1,
            kind: "narration",
            speaker: "Storyteller",
            text: "Under a silver moon above Wally's Castle, unlikely allies call a temporary truce before dawn breaks.",
            timestamp: Date.now(),
          },
        ],
        slotLocked: buildSlotLockMask(4),
        closedSlots: 0,
        participants: [
          {
            id: "seed_penensio",
            nickname: "Penensio",
            classTitle: "Rune Slayer",
            level: 65,
            team: "blue",
            slotIndex: 2,
            ready: true,
            isHost: true,
            isBot: true,
            botEpicId: "penensio",
          },
        ],
        chat: [],
      },
      {
        id: "spar_seed_104",
        roomNumber: 104,
        channelId: "PCC_TOURNAMENT",
        title: "Moonlit Sander Oasis · Travelers' Camp",
        hostName: "Lime",
        mode: "team_match",
        stageSlug: "sander_oasis",
        maxPlayers: 4,
        killGoal: 3,
        timeLimitSecs: 300,
        password: null,
        itemsEnabled: false,
        normalizedStats: true,
        allowIntrude: false,
        observerEnabled: true,
        inProgress: false,
        theme: "fantasy",
        mood: "midnight",
        roomCode: formatStoryRoomCode(104),
        chapter: 1,
        scenario:
          "Lanterns shimmer over Sander Oasis while desert scouts swap legends and wait out the approaching sandstorm.",
        choices: [...STORY_TEMPLATES[1]!.choices],
        storyBeats: [],
        chronicle: [
          {
            id: "ch_104_1",
            chapter: 1,
            kind: "narration",
            speaker: "Storyteller",
            text: "Lanterns shimmer over Sander Oasis while desert scouts swap legends and wait out the approaching sandstorm.",
            timestamp: Date.now(),
          },
        ],
        slotLocked: buildSlotLockMask(4),
        closedSlots: 0,
        participants: [
          {
            id: "seed_lime",
            nickname: "Lime",
            classTitle: "Wind Sneaker",
            level: 65,
            team: "blue",
            slotIndex: 2,
            ready: true,
            isHost: true,
            isBot: true,
            botEpicId: "lime",
          },
        ],
        chat: [],
      },
      {
        id: "spar_seed_105",
        roomNumber: 105,
        channelId: "PCC_PLAY",
        title: "Hope Bridge Rainy Night · Chill Lounge",
        hostName: "Edan",
        mode: "survival",
        stageSlug: "hope_bridge",
        maxPlayers: 4,
        killGoal: 7,
        timeLimitSecs: 400,
        password: null,
        itemsEnabled: true,
        normalizedStats: false,
        allowIntrude: true,
        observerEnabled: false,
        inProgress: false,
        theme: "chill",
        mood: "rainy",
        roomCode: formatStoryRoomCode(105),
        chapter: 1,
        scenario:
          "Soft rain echoes along Hope Bridge — drop in to show off new outfits, share *roleplay actions*, and unwind.",
        choices: [...STORY_TEMPLATES[3]!.choices],
        storyBeats: [],
        chronicle: [
          {
            id: "ch_105_1",
            chapter: 1,
            kind: "narration",
            speaker: "Storyteller",
            text: "Soft rain echoes along Hope Bridge — drop in to show off new outfits, share *roleplay actions*, and unwind.",
            timestamp: Date.now(),
          },
        ],
        slotLocked: buildSlotLockMask(4),
        closedSlots: 0,
        participants: [
          {
            id: "seed_edan",
            nickname: "Edan",
            classTitle: "Blade Master",
            level: 65,
            team: "blue",
            slotIndex: 2,
            ready: true,
            isHost: true,
            isBot: true,
            botEpicId: "edan",
          },
        ],
        chat: [],
      },
    ];
  }

  public getOpenCapacity(room: SparringRoom): number {
    return room.slotLocked.filter((locked) => !locked).length;
  }

  public findFirstOpenSlot(room: SparringRoom, preferredTeam?: SparringTeam): number {
    const occupied = new Set(room.participants.map((p) => p.slotIndex));
    const order =
      preferredTeam === "blue"
        ? [2, 3, 0, 1]
        : preferredTeam === "red"
          ? [0, 1, 2, 3]
          : [0, 2, 1, 3];
    for (const idx of order) {
      if (!room.slotLocked[idx] && !occupied.has(idx)) return idx;
    }
    return -1;
  }

  /** Unified mobile-first Roleplay Room browser filter (filters across all themes, favorites & search query). */
  public getRoleplayRooms(): SparringRoom[] {
    const q = this.searchQuery.trim().toLowerCase();
    return this.rooms.filter((r) => {
      if (this.filterFavoritesOnly && !this.favoriteRoomIds.has(r.id)) return false;
      if (this.filterTheme !== "all" && r.theme !== this.filterTheme) return false;
      if (!q) return true;
      return (
        r.title.toLowerCase().includes(q) ||
        r.scenario.toLowerCase().includes(q) ||
        r.hostName.toLowerCase().includes(q) ||
        r.roomCode.toLowerCase().includes(q) ||
        r.stageSlug.toLowerCase().includes(q) ||
        ROLEPLAY_THEMES[r.theme].label.toLowerCase().includes(q)
      );
    });
  }

  public getFilteredRooms(ignoreChannel = false): SparringRoom[] {
    const q = this.searchQuery.trim().toLowerCase();
    return this.rooms.filter((r) => {
      if (!ignoreChannel && r.channelId !== this.activeChannelId) return false;
      if (this.filterMode !== "all" && r.mode !== this.filterMode) return false;
      if (!q) return true;
      return (
        r.title.toLowerCase().includes(q) ||
        r.hostName.toLowerCase().includes(q) ||
        String(r.roomNumber).includes(q) ||
        r.stageSlug.toLowerCase().includes(q)
      );
    });
  }

  public getActiveRoom(): SparringRoom | null {
    if (!this.activeRoomId) return null;
    return this.rooms.find((r) => r.id === this.activeRoomId) ?? null;
  }

  public isPlayerHost(): boolean {
    const room = this.getActiveRoom();
    if (!room) return false;
    return Boolean(room.participants.find((p) => p.isPlayer)?.isHost);
  }

  public createRoom(input: CreateSparringRoomInput): SparringMutationResult {
    const v = validateSparringTitle(input.title);
    if (!v.ok) return { ok: false, error: v.error };
    const cleanPass = input.password?.trim() ? input.password.trim().slice(0, 12) : null;
    const roomNum = this.nextRoomNumber++;
    const now = Date.now();
    const channelId = input.channelId ?? this.activeChannelId;
    const ch = this.channels.find((c) => c.id === channelId);
    const slotLocked = buildSlotLockMask(input.maxPlayers);
    const closedSlots = slotLocked.filter(Boolean).length;

    const theme: RoleplayThemeId = input.theme ?? inferRoleplayTheme(channelId, input.mode);
    const themeSpec = ROLEPLAY_THEMES[theme];
    const cleanScenario = (input.scenario?.trim() || themeSpec.defaultScenario).slice(0, 180);
    const defaultTpl =
      STORY_TEMPLATES.find((t) => t.theme === theme) ?? STORY_TEMPLATES[0]!;
    const mood: RoleplayMoodId = input.mood ?? defaultTpl.mood;
    const choices =
      input.choices && input.choices.length > 0
        ? input.choices.slice(0, 3)
        : [...defaultTpl.choices];

    const room: SparringRoom = {
      id: `spar_room_${roomNum}_${now}`,
      roomNumber: roomNum,
      channelId,
      title: v.normalized,
      hostName: this.playerNickname,
      mode: input.mode,
      stageSlug: input.stageSlug || "training_room",
      maxPlayers: input.maxPlayers,
      killGoal: input.mode === "free_training" ? 0 : Math.max(1, input.killGoal),
      timeLimitSecs: input.mode === "free_training" ? 0 : Math.max(60, input.timeLimitSecs),
      password: cleanPass,
      itemsEnabled: input.itemsEnabled ?? ch?.default_item_mode ?? false,
      normalizedStats: input.normalizedStats ?? ch?.default_normalized ?? true,
      allowIntrude: input.allowIntrude ?? (input.mode === "survival" || input.mode === "free_training"),
      observerEnabled: Boolean(input.observerEnabled),
      inProgress: false,
      theme,
      mood,
      roomCode: formatStoryRoomCode(roomNum),
      chapter: 1,
      scenario: cleanScenario,
      choices,
      storyBeats: [],
      chronicle: [
        {
          id: `ch_${roomNum}_${now}`,
          chapter: 1,
          kind: "narration",
          speaker: "Storyteller",
          text: cleanScenario,
          timestamp: now,
        },
      ],
      slotLocked,
      closedSlots,
      participants: [
        {
          id: "spar_player",
          nickname: this.playerNickname,
          classTitle: this.playerClassTitle,
          heroId: this.playerHeroId,
          level: this.playerLevel,
          team: "red",
          slotIndex: 0,
          ready: true,
          isHost: true,
          isPlayer: true,
        },
      ],
      chat: [
        {
          id: `sc_${now}`,
          sender: "System",
          text: `Created Room #${roomNum} '${v.normalized}' in ${ch?.name ?? "Sparring Channel"}. Click empty slots to Open (O) or Close (X)!`,
          timestamp: now,
        },
      ],
    };

    // Free Training automatically includes Camilla's Wooden Mushroom on Blue slot #2!
    if (input.mode === "free_training") {
      room.participants.push({
        id: `bot_dummy_${now}`,
        nickname: "Wooden Mushroom",
        classTitle: "Camilla's Training Dummy",
        level: 65,
        team: "blue",
        slotIndex: 2,
        ready: true,
        isHost: false,
        isBot: true,
        botEpicId: "wooden_mushroom",
      });
    }

    this.leaveActiveRoom();
    this.activeChannelId = channelId;
    this.rooms.unshift(room);
    this.activeRoomId = room.id;
    this.view = "room";
    return { ok: true, room };
  }

  /** Authentic 1-click Camilla Free Training shortcut (mirrors `DLG_PVP_Lobby_Button` Free Training). */
  public createQuickFreeTraining(): SparringMutationResult {
    return this.createRoom({
      title: `${this.playerNickname}'s Free Training`,
      channelId: "PCC_RECRUIT",
      mode: "free_training",
      stageSlug: "training_room",
      maxPlayers: 4,
      killGoal: 0,
      timeLimitSecs: 0,
      itemsEnabled: false,
      normalizedStats: true,
      allowIntrude: true,
      observerEnabled: false,
    });
  }

  /** Authentic Quick Join: enters the first open non-password room in the active channel. */
  public quickJoin(): SparringMutationResult {
    const candidates = this.getFilteredRooms(false).filter(
      (r) => !r.password && r.participants.length < this.getOpenCapacity(r)
    );
    const target =
      candidates[0] ??
      this.rooms.find((r) => !r.password && r.participants.length < this.getOpenCapacity(r));
    if (!target) {
      return { ok: false, error: "No open public sparring rooms available — create one!" };
    }
    this.activeChannelId = target.channelId;
    return this.joinRoom(target.id);
  }

  /**
   * Authentic Screenshot #1 top-bar Quick-Join buttons:
   * Joins a matching open room for `(mode, itemsEnabled)` or auto-creates one with those exact rules!
   */
  public quickJoinByRule(mode: SparringMode, itemsEnabled: boolean): SparringMutationResult {
    const matching = this.rooms.find(
      (r) =>
        !r.password &&
        r.mode === mode &&
        r.itemsEnabled === itemsEnabled &&
        r.participants.length < this.getOpenCapacity(r)
    );
    if (matching) {
      this.activeChannelId = matching.channelId;
      return this.joinRoom(matching.id);
    }
    const meta = SPARRING_MODE_META[mode];
    return this.createRoom({
      title: `${meta.label} · ${itemsEnabled ? "Item Mode" : "Power Mode"}`,
      channelId: this.activeChannelId,
      mode,
      stageSlug: "random",
      maxPlayers: 4,
      killGoal: meta.defaultKills,
      timeLimitSecs: meta.defaultTimeSecs,
      itemsEnabled,
      normalizedStats: this.activeChannelId === "PCC_TOURNAMENT",
      allowIntrude: mode === "survival",
    });
  }

  public joinRoom(roomId: string, passwordAttempt = ""): SparringMutationResult {
    const room = this.rooms.find((r) => r.id === roomId);
    if (!room) return { ok: false, error: "Sparring room not found." };
    if (room.password && room.password !== passwordAttempt.trim()) {
      return { ok: false, error: "Incorrect room password." };
    }
    const redCount = room.participants.filter((p) => p.team === "red").length;
    const blueCount = room.participants.filter((p) => p.team === "blue").length;
    const preferred: SparringTeam = redCount <= blueCount ? "red" : "blue";
    const slotIdx = this.findFirstOpenSlot(room, preferred);
    if (slotIdx < 0) {
      return { ok: false, error: "Room is full (all open slots occupied)." };
    }

    this.leaveActiveRoom();
    const assignedTeam: SparringTeam = slotIdx < 2 ? "red" : "blue";

    const hasHumanHost = room.participants.some((p) => p.isHost && !p.isBot);
    if (!hasHumanHost) {
      for (const p of room.participants) p.isHost = false;
    }

    room.participants.push({
      id: "spar_player",
      nickname: this.playerNickname,
      classTitle: this.playerClassTitle,
      heroId: this.playerHeroId,
      level: this.playerLevel,
      team: assignedTeam,
      slotIndex: slotIdx,
      ready: !hasHumanHost,
      isHost: !hasHumanHost,
      isPlayer: true,
    });
    if (!hasHumanHost) room.hostName = this.playerNickname;

    this.activeRoomId = room.id;
    this.view = "room";
    return { ok: true, room };
  }

  public leaveActiveRoom(): void {
    const room = this.getActiveRoom();
    if (room) {
      room.participants = room.participants.filter((p) => !p.isPlayer);
      if (room.participants.length === 0) {
        this.rooms = this.rooms.filter((r) => r.id !== room.id);
      } else if (!room.participants.some((p) => p.isHost)) {
        room.participants[0]!.isHost = true;
        room.hostName = room.participants[0]!.nickname;
      }
    }
    this.activeRoomId = null;
    this.inActiveStage = false;
    this.view = "browser";
  }

  /** Authentic KOG `DLG_PVP_Room_O` / `X`: Host clicks an empty slot (0..3) to Open or Close it. */
  public toggleSlotLock(slotIndex: number): SparringMutationResult {
    const room = this.getActiveRoom();
    if (!room) return { ok: false, error: "Not in a room." };
    if (!this.isPlayerHost()) return { ok: false, error: "Only the room host can lock/unlock slots." };
    if (slotIndex < 0 || slotIndex >= SPARRING_MAX_SLOTS) return { ok: false, error: "Invalid slot index." };
    if (room.participants.some((p) => p.slotIndex === slotIndex)) {
      return { ok: false, error: "Cannot close an occupied slot — kick or move participant first." };
    }
    const nextLocked = !room.slotLocked[slotIndex];
    // Prevent closing the last remaining open slot on the player's only playable side
    if (nextLocked && this.getOpenCapacity(room) <= 2) {
      return { ok: false, error: "At least 2 slots must remain open in a Sparring Room." };
    }
    room.slotLocked[slotIndex] = nextLocked;
    room.closedSlots = room.slotLocked.filter(Boolean).length;
    const open = this.getOpenCapacity(room);
    room.maxPlayers = open <= 2 ? 2 : 4;
    return { ok: true, room };
  }

  public togglePlayerTeam(): SparringMutationResult {
    const room = this.getActiveRoom();
    if (!room) return { ok: false, error: "Not in a room." };
    const me = room.participants.find((p) => p.isPlayer);
    if (!me) return { ok: false, error: "Player not in room." };
    const targetTeam: SparringTeam = me.team === "red" ? "blue" : "red";
    const occupied = new Set(room.participants.filter((p) => !p.isPlayer).map((p) => p.slotIndex));
    const range = targetTeam === "red" ? [0, 1] : [2, 3];
    const openSlot = range.find((idx) => !room.slotLocked[idx] && !occupied.has(idx));
    if (openSlot === undefined) {
      return { ok: false, error: `No open ${targetTeam.toUpperCase()} slots — unlock a slot first.` };
    }
    me.team = targetTeam;
    me.slotIndex = openSlot;
    return { ok: true, room };
  }

  public togglePlayerReady(): SparringMutationResult {
    const room = this.getActiveRoom();
    if (!room) return { ok: false, error: "Not in a room." };
    const me = room.participants.find((p) => p.isPlayer);
    if (!me) return { ok: false, error: "Player not in room." };
    if (me.isHost) return { ok: true, room };
    me.ready = !me.ready;
    return { ok: true, room };
  }

  /** Host updates the room's live interactive Roleplay Scenario / Storyline prompt. */
  public setRoomScenario(scenario: string): SparringMutationResult {
    const room = this.getActiveRoom();
    if (!room) return { ok: false, error: "Not in a room." };
    if (!this.isPlayerHost()) return { ok: false, error: "Only the story host can edit the scenario." };
    const clean = scenario.trim().replace(/\s+/g, " ").slice(0, 180);
    if (clean.length < 4) return { ok: false, error: "Scenario must be at least 4 characters." };
    room.scenario = clean;
    return { ok: true, room };
  }

  /** Host updates the room's Roleplay Theme (`fantasy`, `chill`, `drama`, `slice_of_life`). */
  public setRoomTheme(theme: RoleplayThemeId): SparringMutationResult {
    const room = this.getActiveRoom();
    if (!room) return { ok: false, error: "Not in a room." };
    if (!this.isPlayerHost()) return { ok: false, error: "Only the story host can change the theme." };
    room.theme = theme;
    return { ok: true, room };
  }

  /** Host updates the room's live 3D lighting & atmosphere mood. */
  public setRoomMood(mood: RoleplayMoodId): SparringMutationResult {
    const room = this.getActiveRoom();
    if (!room) return { ok: false, error: "Not in a room." };
    if (!this.isPlayerHost()) return { ok: false, error: "Only the story host can change the scene mood." };
    room.mood = mood;
    return { ok: true, room };
  }

  /** Host updates room privacy (null/empty = Open, non-empty = Private passcode). */
  public setRoomPrivacy(passcode: string | null): SparringMutationResult {
    const room = this.getActiveRoom();
    if (!room) return { ok: false, error: "Not in a room." };
    if (!this.isPlayerHost()) return { ok: false, error: "Only the story host can change room privacy." };
    const clean = passcode?.trim() ? passcode.trim().slice(0, 12) : null;
    room.password = clean;
    return { ok: true, room };
  }

  /** Host applies one of the 8 curated Interactive Storyline Templates live inside the room. */
  public applyStoryTemplate(templateId: string): SparringMutationResult {
    const room = this.getActiveRoom();
    if (!room) return { ok: false, error: "Not in a room." };
    if (!this.isPlayerHost()) return { ok: false, error: "Only the story host can apply story templates." };
    const tpl = STORY_TEMPLATES.find((t) => t.id === templateId);
    if (!tpl) return { ok: false, error: "Unknown story template." };
    room.theme = tpl.theme;
    room.mood = tpl.mood;
    room.stageSlug = tpl.stageSlug;
    room.scenario = tpl.scenario;
    room.choices = [...tpl.choices];
    room.chapter += 1;
    this.appendChronicle(room, "narration", "Storyteller", tpl.scenario);
    return { ok: true, room };
  }

  /** Host pushes a new interactive plot twist / story beat into the live RP room & Chronicle. */
  public pushStoryBeat(beat: string): SparringMutationResult {
    const room = this.getActiveRoom();
    if (!room) return { ok: false, error: "Not in a room." };
    if (!this.isPlayerHost()) return { ok: false, error: "Only the story host can post story beats." };
    const clean = beat.trim().replace(/\s+/g, " ").slice(0, 180);
    if (clean.length < 4) return { ok: false, error: "Story beat must be at least 4 characters." };
    room.chapter += 1;
    room.scenario = clean;
    room.storyBeats.push(clean);
    if (room.storyBeats.length > 20) room.storyBeats.shift();
    this.appendChronicle(room, "narration", this.playerNickname, clean);
    return { ok: true, room };
  }

  /** Any seated cast member triggers an interactive branching story choice, advancing the chapter! */
  public triggerStoryChoice(choiceIndex: number): {
    ok: boolean;
    choiceText?: string;
    chapter?: number;
    error?: string;
  } {
    const room = this.getActiveRoom();
    if (!room) return { ok: false, error: "Not in a room." };
    const choiceText = room.choices[choiceIndex];
    if (!choiceText) return { ok: false, error: "Invalid story choice." };
    room.chapter += 1;
    const beat = `${this.playerNickname} chose: ${choiceText}`;
    room.scenario = beat;
    room.storyBeats.push(beat);
    this.appendChronicle(room, "choice", this.playerNickname, choiceText);
    return { ok: true, choiceText, chapter: room.chapter };
  }

  /** Tabletop d20 fate roll recorded into the active Story Room's Chronicle. */
  public rollFateDice(sides = 20, explicitRoll?: number): {
    ok: boolean;
    outcome?: DiceRollOutcome;
    error?: string;
  } {
    const room = this.getActiveRoom();
    if (!room) return { ok: false, error: "Not in a room." };
    const outcome = evaluateStoryDiceRoll(this.playerNickname, sides, explicitRoll);
    this.appendChronicle(room, "dice", this.playerNickname, outcome.narration);
    return { ok: true, outcome };
  }

  /** Records a cast or player dialogue line cleanly into the room's Story Chronicle. */
  public recordChronicleDialogue(speaker: string, text: string): void {
    const room = this.getActiveRoom();
    if (!room) return;
    const clean = text.trim().slice(0, 180);
    if (!clean) return;
    this.appendChronicle(room, "dialogue", speaker, clean);
  }

  private appendChronicle(
    room: SparringRoom,
    kind: RoleplayChronicleEntry["kind"],
    speaker: string,
    text: string
  ): void {
    room.chronicle.push({
      id: `chr_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
      chapter: room.chapter,
      kind,
      speaker,
      text,
      timestamp: Date.now(),
    });
    if (room.chronicle.length > 60) {
      room.chronicle.splice(0, room.chronicle.length - 60);
    }
  }

  public setRoomStage(stageSlug: string): SparringMutationResult {
    const room = this.getActiveRoom();
    if (!room) return { ok: false, error: "Not in a room." };
    if (!this.isPlayerHost()) return { ok: false, error: "Only the room host can change the stage." };
    room.stageSlug = stageSlug;
    return { ok: true, room };
  }

  /** Host 1-click stage cycling (`Random` + all 16 authentic stages) directly from the center Match card. */
  public stepRoomStage(delta: -1 | 1): SparringMutationResult {
    const room = this.getActiveRoom();
    if (!room) return { ok: false, error: "Not in a room." };
    if (!this.isPlayerHost()) return { ok: false, error: "Only the room host can change the stage." };
    const pool = ["random", ...this.stages.map((s) => s.slug)];
    if (pool.length <= 1) return { ok: true, room };
    const cur = pool.indexOf(room.stageSlug);
    const nextIdx = ((cur < 0 ? 0 : cur) + delta + pool.length) % pool.length;
    room.stageSlug = pool[nextIdx]!;
    return { ok: true, room };
  }

  /** Host 1-click format toggle (`1v1` <-> `2v2`) updating `slotLocked` safely without evicting seated participants. */
  public setRoomFormat(maxPlayers: 2 | 4): SparringMutationResult {
    const room = this.getActiveRoom();
    if (!room) return { ok: false, error: "Not in a room." };
    if (!this.isPlayerHost()) return { ok: false, error: "Only the room host can change room format." };
    if (maxPlayers === 4) {
      room.slotLocked = [false, false, false, false];
      room.closedSlots = 0;
      room.maxPlayers = 4;
      return { ok: true, room };
    }
    const occupied = new Set(room.participants.map((p) => p.slotIndex));
    if (occupied.has(1) || occupied.has(3)) {
      return {
        ok: false,
        error: "Kick or move participants out of the 2nd slots before switching to 1v1.",
      };
    }
    room.slotLocked = [false, true, false, true];
    room.closedSlots = 2;
    room.maxPlayers = 2;
    return { ok: true, room };
  }

  public setRoomMode(mode: SparringMode): SparringMutationResult {
    const room = this.getActiveRoom();
    if (!room) return { ok: false, error: "Not in a room." };
    if (!this.isPlayerHost()) return { ok: false, error: "Only the room host can change the mode." };
    room.mode = mode;
    const meta = SPARRING_MODE_META[mode];
    room.killGoal = meta.defaultKills;
    room.timeLimitSecs = meta.defaultTimeSecs;
    if (mode === "free_training") {
      room.stageSlug = "training_room";
    }
    return { ok: true, room };
  }

  public stepKillGoal(delta: -1 | 1): SparringMutationResult {
    const room = this.getActiveRoom();
    if (!room || !this.isPlayerHost()) return { ok: false, error: "Only host can change kill goal." };
    const presets = SPARRING_KILL_PRESETS[room.mode];
    if (presets.length <= 1) return { ok: true, room };
    const curIdx = presets.indexOf(room.killGoal);
    const nextIdx =
      curIdx < 0
        ? 0
        : (curIdx + delta + presets.length) % presets.length;
    room.killGoal = presets[nextIdx]!;
    return { ok: true, room };
  }

  public stepTimeLimit(delta: -1 | 1): SparringMutationResult {
    const room = this.getActiveRoom();
    if (!room || !this.isPlayerHost()) return { ok: false, error: "Only host can change time limit." };
    if (room.mode === "free_training") return { ok: true, room };
    const curIdx = SPARRING_TIME_PRESETS.indexOf(room.timeLimitSecs);
    const nextIdx =
      curIdx < 0
        ? 2
        : (curIdx + delta + SPARRING_TIME_PRESETS.length) % SPARRING_TIME_PRESETS.length;
    room.timeLimitSecs = SPARRING_TIME_PRESETS[nextIdx]!;
    return { ok: true, room };
  }

  public toggleItemMode(): SparringMutationResult {
    const room = this.getActiveRoom();
    if (!room || !this.isPlayerHost()) return { ok: false, error: "Only host can toggle Item/Power Mode." };
    room.itemsEnabled = !room.itemsEnabled;
    return { ok: true, room };
  }

  public toggleNormalizedStats(): SparringMutationResult {
    const room = this.getActiveRoom();
    if (!room || !this.isPlayerHost()) return { ok: false, error: "Only host can toggle Normalized Stats." };
    room.normalizedStats = !room.normalizedStats;
    return { ok: true, room };
  }

  public toggleIntrude(): SparringMutationResult {
    const room = this.getActiveRoom();
    if (!room || !this.isPlayerHost()) return { ok: false, error: "Only host can toggle Intrude." };
    room.allowIntrude = !room.allowIntrude;
    return { ok: true, room };
  }

  public addBotPartner(botId: string, preferredTeam?: SparringTeam): SparringMutationResult {
    const room = this.getActiveRoom();
    if (!room) return { ok: false, error: "Not in a room." };
    if (!this.isPlayerHost()) return { ok: false, error: "Only the room host can add sparring partners." };
    const spec = SPARRING_BOT_PARTNERS.find((b) => b.id === botId);
    if (!spec) return { ok: false, error: "Unknown sparring partner." };
    const redCount = room.participants.filter((p) => p.team === "red").length;
    const blueCount = room.participants.filter((p) => p.team === "blue").length;
    const pref: SparringTeam = preferredTeam ?? (blueCount <= redCount ? "blue" : "red");
    const slotIdx = this.findFirstOpenSlot(room, pref);
    if (slotIdx < 0) {
      return { ok: false, error: "No open slots left — click a closed (X) slot to unlock it." };
    }
    room.participants.push({
      id: `${spec.id}_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
      nickname: spec.nickname,
      classTitle: spec.classTitle,
      heroId: spec.heroId,
      level: 65,
      team: slotIdx < 2 ? "red" : "blue",
      slotIndex: slotIdx,
      ready: true,
      isHost: false,
      isBot: true,
      botEpicId: spec.epicId,
    });
    return { ok: true, room };
  }

  public removeParticipant(participantId: string): SparringMutationResult {
    const room = this.getActiveRoom();
    if (!room) return { ok: false, error: "Not in a room." };
    if (!this.isPlayerHost()) return { ok: false, error: "Only the room host can remove participants." };
    const target = room.participants.find((p) => p.id === participantId);
    if (!target || target.isPlayer) return { ok: false, error: "Cannot kick yourself." };
    room.participants = room.participants.filter((p) => p.id !== participantId);
    return { ok: true, room };
  }

  public postRoomChat(text: string): SparringMutationResult {
    const room = this.getActiveRoom();
    if (!room) return { ok: false, error: "Not in a room." };
    const clean = text.trim().slice(0, 140);
    if (!clean) return { ok: false, error: "Empty message." };
    room.chat.push({
      id: `sc_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
      sender: this.playerNickname,
      text: clean,
      timestamp: Date.now(),
    });
    if (room.chat.length > 40) room.chat.splice(0, room.chat.length - 40);
    return { ok: true, room };
  }

  private mapOnlineRpRoomRecord(
    rec: OnlineRpRoomSnapshotInput,
    existing: SparringRoom | undefined,
    selfAccountId?: string | null
  ): SparringRoom {
    const validThemes: readonly RoleplayThemeId[] = ["fantasy", "chill", "drama", "slice_of_life"];
    const validMoods: readonly RoleplayMoodId[] = ["twilight", "midnight", "rainy", "hearthfire", "arcane"];
    const theme: RoleplayThemeId = validThemes.includes(rec.theme as RoleplayThemeId)
      ? (rec.theme as RoleplayThemeId)
      : existing?.theme ?? "fantasy";
    const mood: RoleplayMoodId = validMoods.includes(rec.mood as RoleplayMoodId)
      ? (rec.mood as RoleplayMoodId)
      : existing?.mood ?? "twilight";
    const defaultTpl = STORY_TEMPLATES.find((t) => t.theme === theme) ?? STORY_TEMPLATES[0]!;
    const maxPlayers: 2 | 4 = rec.max_players <= 2 ? 2 : 4;
    const slotLocked = buildSlotLockMask(maxPlayers);

    const participants = (rec.slots ?? [])
      .filter((s) => s.slot_index >= 0 && s.slot_index < SPARRING_MAX_SLOTS && Boolean(s.occupant_nickname))
      .map((s) => {
        const isSelf = Boolean(selfAccountId && s.occupant_account_id === selfAccountId);
        return {
          id: isSelf ? "spar_player" : s.occupant_account_id ?? `online_slot_${s.slot_index}`,
          nickname: s.occupant_nickname ?? `Cast #${s.slot_index + 1}`,
          classTitle: isSelf
            ? this.playerClassTitle
            : s.is_ai_harness
              ? `AI Persona · ${(s.model_id ?? "Muse-Glimmer").split("/").pop() ?? "LLM"}`
              : "Roleplay Cast",
          heroId: s.occupant_hero_id ?? (isSelf ? this.playerHeroId : "elsword"),
          level: isSelf ? this.playerLevel : 65,
          team: (s.slot_index < 2 ? "red" : "blue") as SparringTeam,
          slotIndex: s.slot_index,
          ready: s.ready,
          isHost: s.is_host,
          isPlayer: isSelf,
          isBot: false,
          isAiHarness: Boolean(s.is_ai_harness),
          modelId: s.model_id ?? undefined,
        };
      });

    const chronicle: RoleplayChronicleEntry[] = (rec.chronicles ?? []).map((c, i) => ({
      id: c.id || `chr_${rec.room_id}_${i}`,
      chapter: existing?.chapter ?? 1,
      kind:
        c.kind === "narration" || c.kind === "choice" || c.kind === "dice"
          ? c.kind
          : "dialogue",
      speaker: c.sender,
      text: c.text,
      timestamp: Date.parse(c.created_at) || Date.now(),
    }));

    return {
      id: rec.room_id,
      roomNumber: existing ? existing.roomNumber : this.nextRoomNumber++,
      channelId: ROLEPLAY_THEMES[theme].channelId,
      title: rec.title,
      hostName: rec.host_nickname,
      mode: "free_training",
      stageSlug: rec.stage_slug || existing?.stageSlug || "training_room",
      maxPlayers,
      killGoal: 0,
      timeLimitSecs: 0,
      password: existing?.password ?? null,
      itemsEnabled: false,
      normalizedStats: true,
      allowIntrude: false,
      observerEnabled: true,
      inProgress: existing?.inProgress ?? false,
      theme,
      mood,
      roomCode: rec.room_code,
      chapter: existing?.chapter ?? 1,
      scenario: rec.scenario || existing?.scenario || ROLEPLAY_THEMES[theme].defaultScenario,
      choices: existing?.choices?.length ? [...existing.choices] : [...defaultTpl.choices],
      storyBeats: existing?.storyBeats ? [...existing.storyBeats] : [],
      chronicle:
        chronicle.length > 0
          ? chronicle
          : existing?.chronicle?.length
            ? [...existing.chronicle]
            : [
                {
                  id: `ch_${rec.room_id}_open`,
                  chapter: 1,
                  kind: "narration",
                  speaker: "Storyteller",
                  text: rec.scenario || ROLEPLAY_THEMES[theme].defaultScenario,
                  timestamp: Date.now(),
                },
              ],
      participants,
      slotLocked,
      closedSlots: slotLocked.filter(Boolean).length,
      isOnlineServerRoom: true,
      chat: existing ? existing.chat : [],
    };
  }

  /**
   * Synchronizes live `HEAV3NS-SERVER` Roleplay Rooms (`mode === "roleplay_room"`) and their
   * occupied 4-slot cast (`0..3`, including live friends and AI harness occupants) into the
   * Story Rooms browser without clobbering local seeded rooms.
   */
  public syncOnlineRpRooms(
    onlineRooms: readonly OnlineRpRoomSnapshotInput[],
    selfAccountId?: string | null
  ): number {
    const incomingIds = new Set<string>();
    let synced = 0;

    for (const rec of onlineRooms) {
      if (rec.mode !== "roleplay_room") continue;
      incomingIds.add(rec.room_id);
      const existingIdx = this.rooms.findIndex((r) => r.id === rec.room_id);
      const mapped = this.mapOnlineRpRoomRecord(
        rec,
        existingIdx >= 0 ? this.rooms[existingIdx] : undefined,
        selfAccountId
      );
      if (existingIdx >= 0) {
        this.rooms[existingIdx] = mapped;
      } else {
        this.rooms.unshift(mapped);
      }
      synced += 1;
    }

    // Prune closed online server rooms that are no longer active on the server
    this.rooms = this.rooms.filter(
      (r) => !r.isOnlineServerRoom || incomingIds.has(r.id) || r.id === this.activeRoomId
    );
    return synced;
  }

  /**
   * Diff-aware single-room presence sync for an active online Story Room:
   * preserves local player slot identity, detects occupant join/leave/hero changes,
   * and returns only newly appended chronicle entries for live overhead card speech bubbles.
   */
  public syncSingleOnlineRoom(
    rec: OnlineRpRoomSnapshotInput,
    selfAccountId?: string | null
  ): {
    room: SparringRoom;
    participantsChanged: boolean;
    newChronicles: RoleplayChronicleEntry[];
  } {
    const existingIdx = this.rooms.findIndex((r) => r.id === rec.room_id);
    const prev = existingIdx >= 0 ? this.rooms[existingIdx] : undefined;
    const prevSig = prev
      ? prev.participants
          .map((p) => `${p.slotIndex}:${p.id}:${p.heroId ?? ""}:${p.nickname}:${p.ready ? 1 : 0}`)
          .sort()
          .join("|")
      : "";
    const prevChronicleIds = new Set((prev?.chronicle ?? []).map((c) => c.id));

    const mapped = this.mapOnlineRpRoomRecord(rec, prev, selfAccountId);
    if (existingIdx >= 0) {
      this.rooms[existingIdx] = mapped;
    } else {
      this.rooms.unshift(mapped);
    }

    const nextSig = mapped.participants
      .map((p) => `${p.slotIndex}:${p.id}:${p.heroId ?? ""}:${p.nickname}:${p.ready ? 1 : 0}`)
      .sort()
      .join("|");
    const newChronicles = mapped.chronicle.filter((c) => !prevChronicleIds.has(c.id));

    return {
      room: mapped,
      participantsChanged: prevSig !== nextSig,
      newChronicles,
    };
  }

  /**
   * Atomically upgrades a newly created local Story Room to its authoritative online server record
   * (`room_id` + `room_code`) while keeping `activeRoomId` locked to the promoted room.
   */
  public promoteLocalRoomToOnline(
    localRoomId: string,
    serverRec: OnlineRpRoomSnapshotInput,
    selfAccountId?: string | null
  ): SparringRoom {
    const localIdx = this.rooms.findIndex((r) => r.id === localRoomId);
    const localRoom = localIdx >= 0 ? this.rooms[localIdx] : undefined;
    const mapped = this.mapOnlineRpRoomRecord(serverRec, localRoom, selfAccountId);
    if (localIdx >= 0) {
      this.rooms[localIdx] = mapped;
    } else {
      this.rooms.unshift(mapped);
    }
    if (this.activeRoomId === localRoomId) {
      this.activeRoomId = mapped.id;
    }
    return mapped;
  }
}
