/**
 * Authentic Elsword Guild System Types (`guild/types.ts`).
 *
 * Parity with JoySwordCloud `Elsword/ClientScript/Major/GuildData.lua` (30-level Honor EXP curve)
 * and `elsword-rust/src/ui/knc_guild.rs` (`GUG_MASTER`..`GUG_NEW_USER` 6-tier rank hierarchy).
 */

export type GuildMemberGrade =
  | "GUG_MASTER"
  | "GUG_SYSOP"
  | "GUG_OLD_USER"
  | "GUG_VIP_USER"
  | "GUG_NORMAL_USER"
  | "GUG_NEW_USER";

export type GuildTabId = "overview" | "members" | "skills" | "board" | "chat";

export interface GuildMember {
  id: string;
  nickname: string;
  classTitle: string;
  level: number;
  grade: GuildMemberGrade;
  honorPoints: number;
  online: boolean;
  message: string;
  isPlayer?: boolean;
}

export interface GuildSkillSpec {
  id: string;
  name: string;
  icon: string;
  maxLevel: number;
  requiredGuildLevel: number;
  description: string;
  bonusPerLevel: string;
}

export interface GuildBoardAd {
  id: string;
  guildName: string;
  masterName: string;
  level: number;
  memberCount: number;
  maxMembers: number;
  emblem: string;
  tagline: string;
  recruiting: boolean;
  isPlayerGuild?: boolean;
}

export interface GuildChatEntry {
  id: string;
  sender: string;
  grade: GuildMemberGrade;
  text: string;
  timestamp: number;
}

export interface GuildRecord {
  id: string;
  name: string;
  emblem: string;
  accentColor: string;
  level: number;
  honorExp: number;
  notice: string;
  createdAt: number;
  members: GuildMember[];
  skillLevels: Record<string, number>;
  chat: GuildChatEntry[];
}

export interface GuildMutationResult {
  ok: boolean;
  error?: string;
}
