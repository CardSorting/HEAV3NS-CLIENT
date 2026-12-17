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

export interface LobbySecondClassKitItem {
  slot: number;
  name: string;
  role: string;
  zone: "close" | "mid" | "long";
  icon: string;
}

export interface LobbyComboPhysicsSpec {
  applyAnimMove: boolean;
  /** Authentic KOG Lua `SPEED_TIME0..N` entries: `[speedX_cm_s, speedY_cm_s, triggerTime_s, mode]`. */
  speedEvents: [number, number, number, number][];
  /** Authentic KOG Lua `ANIM_SPEED` playback multiplier (default 1.0). */
  animSpeed?: number;
  /** Authentic KOG Lua `ATTACK_TIME0` first impact/release timestamp in seconds. */
  impactTime?: number | null;
}

export interface LobbyClassComboSpec {
  slot: string;
  clipName: string;
  name: string;
  duration: number;
  cancelStart: number;
  cancelEnd: number;
  nextZ: string | null;
  nextX: string | null;
  sourceMotion: string;
  sourceClips: string[];
  applyAnimMove?: boolean;
  speedEvents?: [number, number, number, number][];
  animSpeed?: number;
}

export interface LobbySecondClassSpec {
  id: string;
  unitClass: number;
  unitClassKey: string;
  name: string;
  shortCode: string;
  archetype: string;
  accent: string;
  cutinImage: string;
  pvpEligible?: boolean;
  pvpRestrictionReason?: string | null;
  rangeZones: [number, number, number];
  pvpMetrics: {
    neutral: number;
    catch: number;
    burst: number;
    mobility: number;
  };
  gameplanLoop: string[];
  signatureCombos: string[];
  kitPreview: LobbySecondClassKitItem[];
  combos?: LobbyClassComboSpec[];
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
  secondClasses?: LobbySecondClassSpec[];
  summary: string;
  playableInField: boolean;
  pvpEligible?: boolean;
  pvpRestrictionReason?: string | null;
  lobbyGlb: string;
  lobbyGlbBytes: number;
  lobbyGlbSha256: string;
  fieldGlb: string;
  fieldGlbBytes: number;
  combatMeta?: string;
  baseComboPhysics?: Record<string, LobbyComboPhysicsSpec>;
  skillPhysics?: Record<string, LobbyComboPhysicsSpec>;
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
  secondClassId?: string;
  unitClass: number;
  nickname: string;
  level: number;
  classTitle: string;
  cutinImage?: string;
  location: string;
  createdAt: number;
  serverUnitUid?: number;
}

export interface CreateCharacterResult {
  ok: boolean;
  character?: SavedLobbyCharacter;
  error?: string;
}
