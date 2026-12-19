/**
 * Authentic Elsword Sparring Room & Custom Room Creation Types (`sparring/types.ts`).
 */
import type { PvpStageEntry } from "../pvp/types";

export type SparringMode = "free_training" | "team_match" | "survival";

export type SparringTeam = "red" | "blue";

export type SparringScreenView = "browser" | "create" | "room";

export interface SparringParticipant {
  id: string;
  nickname: string;
  classTitle: string;
  level: number;
  team: SparringTeam;
  ready: boolean;
  isHost: boolean;
  isPlayer?: boolean;
  isBot?: boolean;
  botEpicId?: string;
}

export interface SparringRoomChatEntry {
  id: string;
  sender: string;
  text: string;
  timestamp: number;
}

export interface SparringRoom {
  id: string;
  roomNumber: number;
  title: string;
  hostName: string;
  mode: SparringMode;
  stageSlug: string;
  maxPlayers: 2 | 4 | 6 | 8;
  killGoal: number; // 0 = Unlimited (Free Training)
  timeLimitSecs: number; // 0 = Unlimited
  password: string | null;
  itemsEnabled: boolean;
  normalizedStats: boolean;
  inProgress: boolean;
  participants: SparringParticipant[];
  closedSlots: number;
  chat: SparringRoomChatEntry[];
}

export interface CreateSparringRoomInput {
  title: string;
  mode: SparringMode;
  stageSlug: string;
  maxPlayers: 2 | 4 | 6 | 8;
  killGoal: number;
  timeLimitSecs: number;
  password?: string;
  itemsEnabled?: boolean;
  normalizedStats?: boolean;
}

export interface SparringMutationResult {
  ok: boolean;
  room?: SparringRoom;
  error?: string;
}

export interface SparringLaunchPayload {
  room: SparringRoom;
  stage: PvpStageEntry;
}
