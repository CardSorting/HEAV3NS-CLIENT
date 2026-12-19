/**
 * Pure State Machine for Elsword Sparring Channel, Room Creation & Staging Lobby (`sparringRoomState.ts`).
 *
 * Manages:
 *   - Live Sparring Room browser with mode/search filtering & password verification
 *   - Full custom room creation (title, mode, 13 real 3D stages, max players 2–8, kill goal,
 *     time limit, private password, item drops, normalized stats)
 *   - Active room staging lobby (Red/Blue team swap, slot open/close, Official Epic NPC
 *     sparring partners, ready state, host stage switching, room chat, and launch validation)
 */
import type { PvpStageEntry } from "../pvp/types";
import type {
  CreateSparringRoomInput,
  SparringMode,
  SparringMutationResult,
  SparringParticipant,
  SparringRoom,
  SparringScreenView,
  SparringTeam,
} from "./types";

export const SPARRING_MODE_META: Record<
  SparringMode,
  { label: string; badge: string; defaultKills: number; defaultTimeSecs: number }
> = {
  free_training: {
    label: "Free Training",
    badge: "PRACTICE",
    defaultKills: 0,
    defaultTimeSecs: 0,
  },
  team_match: {
    label: "Team Match",
    badge: "TEAM",
    defaultKills: 5,
    defaultTimeSecs: 300,
  },
  survival: {
    label: "Survival Brawl",
    badge: "FFA",
    defaultKills: 8,
    defaultTimeSecs: 420,
  },
};

export const SPARRING_BOT_PARTNERS: readonly {
  id: string;
  nickname: string;
  classTitle: string;
  epicId?: string;
}[] = [
  { id: "bot_low", nickname: "Low", classTitle: "Lord Knight · Epic NPC", epicId: "low" },
  { id: "bot_edan", nickname: "Edan", classTitle: "Blade Master · Epic NPC", epicId: "edan" },
  { id: "bot_lime", nickname: "Lime", classTitle: "Wind Sneaker · Epic NPC", epicId: "lime" },
  { id: "bot_penensio", nickname: "Penensio", classTitle: "Rune Slayer · Epic NPC", epicId: "penensio" },
  { id: "bot_dummy", nickname: "Training Wood Monkey", classTitle: "Combo Practice Dummy" },
] as const;

export function validateSparringTitle(title: string): { ok: boolean; normalized: string; error?: string } {
  const normalized = title.trim().replace(/\s+/g, " ");
  if (normalized.length < 2) {
    return { ok: false, normalized, error: "Room title must be at least 2 characters." };
  }
  if (normalized.length > 28) {
    return { ok: false, normalized, error: "Room title must be 28 characters or fewer." };
  }
  return { ok: true, normalized };
}

export class SparringRoomState {
  public view: SparringScreenView = "browser";
  public stages: PvpStageEntry[] = [];
  public rooms: SparringRoom[] = [];
  public activeRoomId: string | null = null;
  public filterMode: "all" | SparringMode = "all";
  public searchQuery = "";
  public inActiveStage = false;

  private nextRoomNumber = 104;
  private playerNickname = "Elsword";
  private playerClassTitle = "Lord Knight";
  private playerLevel = 65;

  constructor() {
    this.seedDefaultRooms();
  }

  public setPlayerIdentity(nickname: string, classTitle: string, level = 65): void {
    this.playerNickname = nickname;
    this.playerClassTitle = classTitle;
    this.playerLevel = level;
    const active = this.getActiveRoom();
    if (active) {
      const me = active.participants.find((p) => p.isPlayer);
      if (me) {
        me.nickname = nickname;
        me.classTitle = classTitle;
        me.level = level;
        if (me.isHost) active.hostName = nickname;
      }
    }
  }

  public setStages(stages: readonly PvpStageEntry[]): void {
    this.stages = [...stages];
  }

  public getStageBySlug(slug: string): PvpStageEntry | undefined {
    return this.stages.find((s) => s.slug === slug) ?? this.stages[0];
  }

  private seedDefaultRooms(): void {
    this.rooms = [
      {
        id: "spar_seed_101",
        roomNumber: 101,
        title: "Camilla's Free Training Lab",
        hostName: "Low",
        mode: "free_training",
        stageSlug: "training_room",
        maxPlayers: 4,
        killGoal: 0,
        timeLimitSecs: 0,
        password: null,
        itemsEnabled: false,
        normalizedStats: true,
        inProgress: false,
        closedSlots: 0,
        participants: [
          {
            id: "seed_low",
            nickname: "Low",
            classTitle: "Lord Knight · Epic NPC",
            level: 65,
            team: "blue",
            ready: true,
            isHost: true,
            isBot: true,
            botEpicId: "low",
          },
        ],
        chat: [
          {
            id: "sc_1",
            sender: "Camilla",
            text: "Free Training Room open! Practice movement, poses, and neutral spacing.",
            timestamp: Date.now(),
          },
        ],
      },
      {
        id: "spar_seed_102",
        roomNumber: 102,
        title: "Wally's Castle 2v2 Friendly",
        hostName: "Penensio",
        mode: "team_match",
        stageSlug: "wally_castle_roof",
        maxPlayers: 4,
        killGoal: 5,
        timeLimitSecs: 300,
        password: null,
        itemsEnabled: false,
        normalizedStats: true,
        inProgress: false,
        closedSlots: 0,
        participants: [
          {
            id: "seed_penensio",
            nickname: "Penensio",
            classTitle: "Rune Slayer · Epic NPC",
            level: 65,
            team: "blue",
            ready: true,
            isHost: true,
            isBot: true,
            botEpicId: "penensio",
          },
        ],
        chat: [],
      },
      {
        id: "spar_seed_103",
        roomNumber: 103,
        title: "Hope Bridge Guild Spar",
        hostName: "Edan",
        mode: "survival",
        stageSlug: "hope_bridge",
        maxPlayers: 6,
        killGoal: 8,
        timeLimitSecs: 420,
        password: null,
        itemsEnabled: true,
        normalizedStats: false,
        inProgress: false,
        closedSlots: 0,
        participants: [
          {
            id: "seed_edan",
            nickname: "Edan",
            classTitle: "Blade Master · Epic NPC",
            level: 65,
            team: "blue",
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

  public getFilteredRooms(): SparringRoom[] {
    const q = this.searchQuery.trim().toLowerCase();
    return this.rooms.filter((r) => {
      if (this.filterMode !== "all" && r.mode !== this.filterMode) return false;
      if (!q) return true;
      return (
        r.title.toLowerCase().includes(q) ||
        r.hostName.toLowerCase().includes(q) ||
        String(r.roomNumber).includes(q)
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

    const room: SparringRoom = {
      id: `spar_room_${roomNum}_${now}`,
      roomNumber: roomNum,
      title: v.normalized,
      hostName: this.playerNickname,
      mode: input.mode,
      stageSlug: input.stageSlug || "training_room",
      maxPlayers: input.maxPlayers,
      killGoal: input.mode === "free_training" ? 0 : Math.max(1, input.killGoal),
      timeLimitSecs: input.mode === "free_training" ? 0 : Math.max(60, input.timeLimitSecs),
      password: cleanPass,
      itemsEnabled: Boolean(input.itemsEnabled),
      normalizedStats: input.normalizedStats ?? true,
      inProgress: false,
      closedSlots: 0,
      participants: [
        {
          id: "spar_player",
          nickname: this.playerNickname,
          classTitle: this.playerClassTitle,
          level: this.playerLevel,
          team: "red",
          ready: true,
          isHost: true,
          isPlayer: true,
        },
      ],
      chat: [
        {
          id: `sc_${now}`,
          sender: "System",
          text: `Created Room #${roomNum} '${v.normalized}'. Add a sparring partner or click Enter Stage!`,
          timestamp: now,
        },
      ],
    };

    this.leaveActiveRoom();
    this.rooms.unshift(room);
    this.activeRoomId = room.id;
    this.view = "room";
    return { ok: true, room };
  }

  public joinRoom(roomId: string, passwordAttempt = ""): SparringMutationResult {
    const room = this.rooms.find((r) => r.id === roomId);
    if (!room) return { ok: false, error: "Sparring room not found." };
    if (room.password && room.password !== passwordAttempt.trim()) {
      return { ok: false, error: "Incorrect room password." };
    }
    const openCapacity = room.maxPlayers - room.closedSlots;
    if (room.participants.length >= openCapacity) {
      return { ok: false, error: "Room is full." };
    }

    this.leaveActiveRoom();
    const redCount = room.participants.filter((p) => p.team === "red").length;
    const blueCount = room.participants.filter((p) => p.team === "blue").length;
    const assignedTeam: SparringTeam = redCount <= blueCount ? "red" : "blue";

    // Grant player host control on local seeded rooms so they can change stages & start freely
    const hasHumanHost = room.participants.some((p) => p.isHost && !p.isBot);
    if (!hasHumanHost) {
      for (const p of room.participants) p.isHost = false;
    }

    room.participants.push({
      id: "spar_player",
      nickname: this.playerNickname,
      classTitle: this.playerClassTitle,
      level: this.playerLevel,
      team: assignedTeam,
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
        room.participants[0].isHost = true;
        room.hostName = room.participants[0].nickname;
      }
    }
    this.activeRoomId = null;
    this.inActiveStage = false;
    this.view = "browser";
  }

  public togglePlayerTeam(): SparringMutationResult {
    const room = this.getActiveRoom();
    if (!room) return { ok: false, error: "Not in a room." };
    const me = room.participants.find((p) => p.isPlayer);
    if (!me) return { ok: false, error: "Player not in room." };
    me.team = me.team === "red" ? "blue" : "red";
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

  public setRoomStage(stageSlug: string): SparringMutationResult {
    const room = this.getActiveRoom();
    if (!room) return { ok: false, error: "Not in a room." };
    if (!this.isPlayerHost()) return { ok: false, error: "Only the room host can change the stage." };
    room.stageSlug = stageSlug;
    return { ok: true, room };
  }

  public addBotPartner(botId: string): SparringMutationResult {
    const room = this.getActiveRoom();
    if (!room) return { ok: false, error: "Not in a room." };
    if (!this.isPlayerHost()) return { ok: false, error: "Only the room host can add sparring partners." };
    if (room.participants.length >= room.maxPlayers - room.closedSlots) {
      return { ok: false, error: "No open slots left in this room." };
    }
    const spec = SPARRING_BOT_PARTNERS.find((b) => b.id === botId);
    if (!spec) return { ok: false, error: "Unknown sparring partner." };
    const redCount = room.participants.filter((p) => p.team === "red").length;
    const blueCount = room.participants.filter((p) => p.team === "blue").length;
    const team: SparringTeam = blueCount <= redCount ? "blue" : "red";
    room.participants.push({
      id: `${spec.id}_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
      nickname: spec.nickname,
      classTitle: spec.classTitle,
      level: 65,
      team,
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
}
