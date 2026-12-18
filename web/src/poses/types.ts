/**
 * Swappable Hero & Class Idle Pose System — Core Types (`web/src/poses/types.ts`).
 *
 * Models authentic KOG hero/class idle stances, 3-phase `/sit` state machines,
 * core emotes, victory/intro stances, and lazy-loaded event dances across
 * Ruben Village, Cash Shop 3D Studio, and Character Lobby.
 */

export type PoseCategory = "class_stance" | "idle" | "sit_emote" | "victory" | "dance";

export type PoseCategoryFilter = "all" | PoseCategory;

export type PosePlaybackMode =
  | "seamless_loop"
  | "closed_loop"
  | "intro_loop_exit"
  | "oneshot_hold";

export type PosePackKind = "builtin" | "core" | "dance";

export interface HeroPoseSpec {
  id: string;
  heroId: string;
  /** Canonical 2nd-job class slug (e.g. `"lord_knight"`), `"base"`, or `"all"`. */
  classId: string;
  classBadge: string;
  category: PoseCategory;
  label: string;
  icon: string;
  clipName: string;
  pack: PosePackKind;
  playbackMode: PosePlaybackMode;
  hideWeapon: boolean;
  lockRootXZ: boolean;
  durationSec: number;
  xzDriftCm: number;
  introClip?: string;
  exitClip?: string;
  slashCommand?: string;
}

export interface HeroPoseManifestEntry {
  heroId: string;
  activeClassId: string;
  activeClassTitle: string;
  defaultLobbyPoseId: string;
  corePackPath: string;
  corePackBytes: number;
  corePackSha256: string;
  dancePackPath: string;
  dancePackBytes: number;
  dancePackSha256: string;
  poseCount: number;
  poses: HeroPoseSpec[];
}

export interface PoseManifest {
  schema_version: number;
  hero_count: number;
  total_poses: number;
  total_pose_glbs: number;
  heroes: Record<string, HeroPoseManifestEntry>;
}

export interface PoseCategoryTabMeta {
  id: PoseCategoryFilter;
  label: string;
  icon: string;
}

export const POSE_CATEGORY_TABS: readonly PoseCategoryTabMeta[] = [
  { id: "all", label: "All", icon: "✨" },
  { id: "class_stance", label: "Class", icon: "👑" },
  { id: "idle", label: "Idle", icon: "🌿" },
  { id: "sit_emote", label: "Emote", icon: "🪑" },
  { id: "victory", label: "Victory", icon: "🏆" },
  { id: "dance", label: "Dance", icon: "🕺" },
];

export type PoseContextMode = "village" | "studio" | "lobby" | "pvp";

export interface PosePlaybackDirective {
  /** Clip name to play on the hero's AnimationMixer, or `null` to defer to WASM/default. */
  clipName: string | null;
  loop: boolean;
  clampWhenFinished: boolean;
  hideWeapon: boolean;
  fadeSecs: number;
  /** Monotonic sequence incremented on explicit pose switches/restarts. */
  seq: number;
  /** Active pose metadata (for UI badges & diagnostics). */
  activePose: HeroPoseSpec | null;
  /** True when the current pose is a persistent idle (vs transient emote/studio preview). */
  isPersistentIdle: boolean;
}
