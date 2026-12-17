/**
 * Domain types for Elsword's Character Creation Lobby & Character Select Screen (`web/src/lobby/types.ts`).
 */

export type LobbyScreenMode = "select" | "create" | "world";

export interface LobbySkillSpec {
  slot: number;
  canonClip: string;
  name: string;
  mpCost: number;
  cooldown: number;
  duration?: number;
  icon: string;
  voice: string;
}

export interface LobbyAudioCueSpec {
  time: number;
  path: string;
  ogg: string;
  isVoice: boolean;
  rate: number;
}

export interface LobbyCharacterTemplate {
  id: string;
  unitClass: number;
  unitClassKey: string;
  name: string;
  title: string;
  weaponLabel: string;
  accent: string;
  difficulty: number;
  stats: {
    attack: number;
    speed: number;
    range: number;
    defense: number;
  };
  paths: string[];
  summary: string;
  playableInField: boolean;
  lobbyGlb: string;
  lobbyGlbBytes: number;
  lobbyGlbSha256: string;
  fieldGlb: string;
  fieldGlbBytes: number;
  combatMeta?: string;
  cutinImage: string;
  awakeDuration?: number;
  skills?: LobbySkillSpec[];
  audioTimelines?: Record<string, LobbyAudioCueSpec[]>;
  bones: number;
  waitClip: string;
  readyClip: string;
  bgImage: string;
  buttonImage: string;
  buttonOverImage: string;
}

export interface LobbyManifest {
  schema_version: number;
  character_count: number;
  glb_count: number;
  sharedBackgrounds: Record<string, string>;
  characters: LobbyCharacterTemplate[];
}

export interface SavedLobbyCharacter {
  uid: string;
  characterId: string;
  unitClass: number;
  nickname: string;
  level: number;
  classTitle: string;
  location: string;
  createdAt: number;
  serverUnitUid?: number;
}

export interface CreateCharacterResult {
  ok: boolean;
  character?: SavedLobbyCharacter;
  error?: string;
}
