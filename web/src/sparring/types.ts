/**
 * Authentic Elsword Sparring Channel, Room Creation & Free Training Types (`sparring/types.ts`).
 * Mirrors KOG `GameServer/RoomListData.lua`, `DLG_Create_PVP_Room.lua`, `DLG_PVP_Map_List.lua`,
 * `DLG_PVP_Room_Team_Back.lua`, and `DLG_Free_Training_Menu.lua`.
 */
import type { PvpStageEntry } from "../pvp/types";

export type SparringChannelId =
  | "PCC_FREE"
  | "PCC_TOURNAMENT"
  | "PCC_PLAY"
  | "PCC_RECRUIT";

export type SparringMode =
  | "team_match"
  | "team_death_match"
  | "survival"
  | "free_training";

export type SparringTeam = "red" | "blue";

export type SparringScreenView = "browser" | "create" | "room";

export interface SparringChannelSpec {
  id: SparringChannelId;
  room_list_id: number;
  name: string;
  badge: string;
  description: string;
  default_normalized: boolean;
  default_item_mode: boolean;
}

export interface SparringStageEntry extends PvpStageEntry {
  is_hot?: boolean;
  is_new?: boolean;
}

export interface SparringDummySpec {
  id: string;
  name: string;
  title: string;
  source_mesh: string;
  unit_scale: number;
  glb_path: string;
  glb_bytes: number;
  glb_sha256: string;
  mesh_count: number;
  image_count: number;
  clips: Record<string, number>;
}

export interface SparringManifest {
  schema_version: number;
  pipeline: string;
  stage_count: number;
  extra_stage_count: number;
  extra_glb_bytes: number;
  channels: SparringChannelSpec[];
  training_dummy: SparringDummySpec;
  ui_sprites?: Record<string, string>;
  sfx: Record<string, string>;
  stages: SparringStageEntry[];
}

export interface SparringParticipant {
  id: string;
  nickname: string;
  classTitle: string;
  heroId?: string;
  level: number;
  team: SparringTeam;
  slotIndex: number; // 0..3 = Red Team, 4..7 = Blue Team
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
  channelId: SparringChannelId;
  title: string;
  hostName: string;
  mode: SparringMode;
  stageSlug: string; // concrete stage slug OR "random"
  maxPlayers: 2 | 4 | 6 | 8;
  killGoal: number; // 0 = Unlimited (Free Training)
  timeLimitSecs: number; // 0 = Unlimited
  password: string | null;
  itemsEnabled: boolean; // true = Item Mode, false = Power Mode
  normalizedStats: boolean;
  allowIntrude: boolean;
  observerEnabled: boolean;
  inProgress: boolean;
  participants: SparringParticipant[];
  /** Exact 8-slot lock state (`true` = Host closed slot with `X`, `false` = Open `O`). Indices 0..3 Red, 4..7 Blue. */
  slotLocked: boolean[];
  closedSlots: number;
  chat: SparringRoomChatEntry[];
}

export interface CreateSparringRoomInput {
  title: string;
  channelId?: SparringChannelId;
  mode: SparringMode;
  stageSlug: string;
  maxPlayers: 2 | 4 | 6 | 8;
  killGoal: number;
  timeLimitSecs: number;
  password?: string;
  itemsEnabled?: boolean;
  normalizedStats?: boolean;
  allowIntrude?: boolean;
  observerEnabled?: boolean;
}

export interface SparringMutationResult {
  ok: boolean;
  room?: SparringRoom;
  error?: string;
}

export interface SparringLaunchPayload {
  room: SparringRoom;
  stage: SparringStageEntry;
  dummySpec: SparringDummySpec | null;
  startSfxPath: string | null;
}
