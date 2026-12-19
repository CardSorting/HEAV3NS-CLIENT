/**
 * Pure State Machine for Elsword Guilds, Honor Progression, Guild Skills, Guild Board & Guild Hall (`guildState.ts`).
 *
 * Uses the exact 15-level/30-level cumulative Honor EXP curve from `GuildData.lua`
 * and the 6-tier KNC `GuildMemberGrade` hierarchy from `elsword-rust/src/ui/knc_guild.rs`.
 */
import type {
  GuildBoardAd,
  GuildMember,
  GuildMemberGrade,
  GuildMutationResult,
  GuildRecord,
  GuildSkillSpec,
  GuildTabId,
} from "./types";

const GUILD_STORAGE_KEY = "heav3ns_guild_state_v1";
const GUILD_NAME_RE = /^[\p{L}\p{N}_\- ]{2,16}$/u;

/** Authentic cumulative Guild Honor EXP thresholds from `Elsword/ClientScript/Major/GuildData.lua`. */
export const GUILD_LEVEL_EXP_TABLE: readonly number[] = [
  0, 70, 145, 229, 327, 448, 603, 814, 1112, 1557,
  2251, 2959, 3716, 4564, 5557, 6777, 8352, 10478, 13497, 17995,
  25011, 32168, 39826, 48403, 58438, 70781, 86704, 108199, 138722, 184202,
] as const;

export const GUILD_GRADE_ORDER: readonly GuildMemberGrade[] = [
  "GUG_MASTER",
  "GUG_SYSOP",
  "GUG_OLD_USER",
  "GUG_VIP_USER",
  "GUG_NORMAL_USER",
  "GUG_NEW_USER",
] as const;

export const GUILD_GRADE_LABELS: Record<GuildMemberGrade, string> = {
  GUG_MASTER: "Guild Master",
  GUG_SYSOP: "Guild Admin",
  GUG_OLD_USER: "Veteran",
  GUG_VIP_USER: "Elite",
  GUG_NORMAL_USER: "Member",
  GUG_NEW_USER: "Newbie",
};

export const GUILD_EMBLEMS: readonly { id: string; icon: string; color: string; label: string }[] = [
  { id: "crown", icon: "👑", color: "#facc15", label: "Elrios Crown" },
  { id: "sword", icon: "⚔️", color: "#38bdf8", label: "Red Knights" },
  { id: "flame", icon: "🔥", color: "#f97316", label: "Blazing Crest" },
  { id: "crystal", icon: "💎", color: "#a855f7", label: "El Shard" },
  { id: "wing", icon: "🕊️", color: "#34d399", label: "Windcrest" },
  { id: "shield", icon: "🛡️", color: "#ef4444", label: "Velder Bastion" },
] as const;

export const GUILD_SKILLS: readonly GuildSkillSpec[] = [
  {
    id: "focused_strikes",
    name: "Focused Strikes",
    icon: "⚡",
    maxLevel: 5,
    requiredGuildLevel: 1,
    description: "Sharpens guild members' physical & magical precision.",
    bonusPerLevel: "+2% Critical Rate",
  },
  {
    id: "alchemy_specialist",
    name: "Alchemy Specialist",
    icon: "⚗️",
    maxLevel: 5,
    requiredGuildLevel: 1,
    description: "Boosts potion recovery & town rest regeneration.",
    bonusPerLevel: "+6% Consumable Recovery",
  },
  {
    id: "endless_determination",
    name: "Endless Determination",
    icon: "🛡️",
    maxLevel: 5,
    requiredGuildLevel: 3,
    description: "Strengthens guard stamina and Max HP across all members.",
    bonusPerLevel: "+3% Max HP",
  },
  {
    id: "wraith_wrath",
    name: "Wrath of the El",
    icon: "🔥",
    maxLevel: 5,
    requiredGuildLevel: 5,
    description: "Accelerates Awakening charge gain during sparring & raids.",
    bonusPerLevel: "+4% Awakening Charge",
  },
  {
    id: "guild_cohesion",
    name: "Guild Cohesion",
    icon: "🏰",
    maxLevel: 5,
    requiredGuildLevel: 7,
    description: "Enhances Honor EXP gain and Guild Hall party buffs.",
    bonusPerLevel: "+10% Guild Honor EXP",
  },
  {
    id: "heros_sacrifice",
    name: "Hero's Valor",
    icon: "👑",
    maxLevel: 5,
    requiredGuildLevel: 10,
    description: "Grants bonus Movement & Jump Speed inside Towns & Guild Hall.",
    bonusPerLevel: "+3% Town Mobility",
  },
] as const;

const SEED_GUILD_BOARD: readonly GuildBoardAd[] = [
  {
    id: "ad_red_knights",
    guildName: "Velder Vanguard",
    masterName: "Penensio",
    level: 12,
    memberCount: 28,
    maxMembers: 50,
    emblem: "🛡️",
    tagline: "Daily Sparring Rooms, Guild Hall hangs & Velder->Hamel runs!",
    recruiting: true,
  },
  {
    id: "ad_el_search",
    guildName: "Elrios Horizon",
    masterName: "Lowe",
    level: 9,
    memberCount: 19,
    maxMembers: 40,
    emblem: "👑",
    tagline: "Chill fashion showcase, Ruben plaza chats & friendly sparring.",
    recruiting: true,
  },
  {
    id: "ad_nasod_lab",
    guildName: "Altera Core",
    masterName: "Adel",
    level: 15,
    memberCount: 41,
    maxMembers: 60,
    emblem: "💎",
    tagline: "Maxed Alchemy & Guild Cohesion passives. All 8 heroes welcome!",
    recruiting: true,
  },
];

export function computeGuildLevelFromExp(honorExp: number): {
  level: number;
  curLevelExp: number;
  nextLevelExp: number;
  progressPct: number;
} {
  const safeExp = Math.max(0, Math.floor(honorExp));
  let level = 1;
  for (let i = 0; i < GUILD_LEVEL_EXP_TABLE.length; i++) {
    if (safeExp >= GUILD_LEVEL_EXP_TABLE[i]) {
      level = i + 1;
    } else {
      break;
    }
  }
  const curThreshold = GUILD_LEVEL_EXP_TABLE[level - 1] ?? 0;
  const nextThreshold =
    level < GUILD_LEVEL_EXP_TABLE.length
      ? GUILD_LEVEL_EXP_TABLE[level]
      : curThreshold;
  const span = Math.max(1, nextThreshold - curThreshold);
  const progressPct =
    level >= GUILD_LEVEL_EXP_TABLE.length
      ? 100
      : Math.max(0, Math.min(100, Math.round(((safeExp - curThreshold) / span) * 100)));
  return {
    level,
    curLevelExp: safeExp - curThreshold,
    nextLevelExp: Math.max(0, nextThreshold - curThreshold),
    progressPct,
  };
}

export function validateGuildName(name: string): { ok: boolean; normalized: string; error?: string } {
  const normalized = name.trim().replace(/\s+/g, " ");
  if (normalized.length < 2) {
    return { ok: false, normalized, error: "Guild name must be at least 2 characters." };
  }
  if (normalized.length > 16) {
    return { ok: false, normalized, error: "Guild name must be 16 characters or fewer." };
  }
  if (!GUILD_NAME_RE.test(normalized)) {
    return { ok: false, normalized, error: "Use letters, numbers, spaces, underscores, or hyphens only." };
  }
  return { ok: true, normalized };
}

export class GuildState {
  public activeTab: GuildTabId = "overview";
  public guild: GuildRecord | null = null;
  public boardAds: GuildBoardAd[] = [...SEED_GUILD_BOARD];
  public boardQuery = "";
  public inGuildHall = false;

  private playerNickname = "Elsword";
  private playerClassTitle = "Lord Knight";
  private playerLevel = 65;
  private readonly persist: boolean;

  constructor(persist = true) {
    this.persist = persist;
    this.load();
  }

  public setPlayerIdentity(nickname: string, classTitle: string, level = 65): void {
    this.playerNickname = nickname;
    this.playerClassTitle = classTitle;
    this.playerLevel = level;
    if (this.guild) {
      const me = this.guild.members.find((m) => m.isPlayer);
      if (me) {
        me.nickname = nickname;
        me.classTitle = classTitle;
        me.level = level;
        this.save();
      }
    }
  }

  public getPlayerMember(): GuildMember | null {
    return this.guild?.members.find((m) => m.isPlayer) ?? null;
  }

  public canManageGuild(): boolean {
    const grade = this.getPlayerMember()?.grade;
    return grade === "GUG_MASTER" || grade === "GUG_SYSOP";
  }

  public getTotalSkillPoints(): number {
    if (!this.guild) return 0;
    return this.guild.level * 2;
  }

  public getSpentSkillPoints(): number {
    if (!this.guild) return 0;
    return Object.values(this.guild.skillLevels).reduce((sum, lv) => sum + lv, 0);
  }

  public getAvailableSkillPoints(): number {
    return Math.max(0, this.getTotalSkillPoints() - this.getSpentSkillPoints());
  }

  public createGuild(
    rawName: string,
    emblem = "👑",
    accentColor = "#facc15",
    notice = "Welcome to our Guild! Meet in the Elrios Guild Hall anytime."
  ): GuildMutationResult {
    if (this.guild) {
      return { ok: false, error: "Leave or disband your current guild first." };
    }
    const v = validateGuildName(rawName);
    if (!v.ok) return { ok: false, error: v.error };
    if (this.boardAds.some((ad) => ad.guildName.toLowerCase() === v.normalized.toLowerCase())) {
      return { ok: false, error: `Guild name '${v.normalized}' is already registered.` };
    }

    const now = Date.now();
    this.guild = {
      id: `guild_${now}`,
      name: v.normalized,
      emblem,
      accentColor,
      level: 1,
      honorExp: 0,
      notice: notice.trim().slice(0, 140) || "Welcome to the guild!",
      createdAt: now,
      members: [
        {
          id: "member_player",
          nickname: this.playerNickname,
          classTitle: this.playerClassTitle,
          level: this.playerLevel,
          grade: "GUG_MASTER",
          honorPoints: 100,
          online: true,
          message: "Guild Founder",
          isPlayer: true,
        },
        {
          id: "member_ariel_steward",
          nickname: "Ariel",
          classTitle: "Guild Hall Steward",
          level: 65,
          grade: "GUG_SYSOP",
          honorPoints: 250,
          online: true,
          message: "Managing the Elrios Guild Hall!",
        },
      ],
      skillLevels: {},
      chat: [
        {
          id: `gchat_${now}`,
          sender: "Ariel",
          grade: "GUG_SYSOP",
          text: `Congratulations on founding <${v.normalized}>! Click 'Enter Guild Hall' to visit your 3D Guild Square.`,
          timestamp: now,
        },
      ],
    };
    this.activeTab = "overview";
    this.save();
    return { ok: true };
  }

  public joinBoardGuild(adId: string): GuildMutationResult {
    if (this.guild) {
      return { ok: false, error: "You are already in a guild." };
    }
    const ad = this.boardAds.find((a) => a.id === adId);
    if (!ad) return { ok: false, error: "Guild listing not found." };

    const now = Date.now();
    const baseExp = GUILD_LEVEL_EXP_TABLE[Math.max(0, Math.min(ad.level - 1, GUILD_LEVEL_EXP_TABLE.length - 1))] ?? 0;
    this.guild = {
      id: ad.id,
      name: ad.guildName,
      emblem: ad.emblem,
      accentColor: "#38bdf8",
      level: ad.level,
      honorExp: baseExp + 25,
      notice: ad.tagline,
      createdAt: now - 86_400_000,
      members: [
        {
          id: `master_${ad.id}`,
          nickname: ad.masterName,
          classTitle: "Guild Master",
          level: 65,
          grade: "GUG_MASTER",
          honorPoints: 1850,
          online: true,
          message: ad.tagline,
        },
        {
          id: "member_player",
          nickname: this.playerNickname,
          classTitle: this.playerClassTitle,
          level: this.playerLevel,
          grade: "GUG_NORMAL_USER",
          honorPoints: 50,
          online: true,
          message: "Happy to join!",
          isPlayer: true,
        },
      ],
      skillLevels: { focused_strikes: Math.min(3, ad.level), alchemy_specialist: Math.min(2, ad.level) },
      chat: [
        {
          id: `gchat_${now}`,
          sender: ad.masterName,
          grade: "GUG_MASTER",
          text: `Welcome to <${ad.guildName}>, ${this.playerNickname}! See you in the Guild Hall.`,
          timestamp: now,
        },
      ],
    };
    this.activeTab = "overview";
    this.save();
    return { ok: true };
  }

  public leaveOrDisbandGuild(): GuildMutationResult {
    if (!this.guild) return { ok: false, error: "Not currently in a guild." };
    const gid = this.guild.id;
    this.boardAds = this.boardAds.filter((a) => a.id !== `ad_${gid}`);
    this.guild = null;
    this.inGuildHall = false;
    this.activeTab = "overview";
    this.save();
    return { ok: true };
  }

  public contributeHonor(amount = 85): GuildMutationResult {
    if (!this.guild) return { ok: false, error: "Not in a guild." };
    const gain = Math.max(10, Math.min(500, Math.floor(amount)));
    const cohesionLv = this.guild.skillLevels["guild_cohesion"] ?? 0;
    const totalGain = Math.round(gain * (1 + cohesionLv * 0.1));
    this.guild.honorExp += totalGain;
    const prog = computeGuildLevelFromExp(this.guild.honorExp);
    this.guild.level = prog.level;
    const me = this.getPlayerMember();
    if (me) me.honorPoints += totalGain;
    this.save();
    return { ok: true };
  }

  public updateNotice(notice: string): GuildMutationResult {
    if (!this.guild) return { ok: false, error: "Not in a guild." };
    if (!this.canManageGuild()) return { ok: false, error: "Only Guild Master or Admin can edit the notice." };
    this.guild.notice = notice.trim().slice(0, 140) || "Welcome to our guild!";
    this.save();
    return { ok: true };
  }

  public inviteMember(nickname: string, classTitle = "Wind Sneaker"): GuildMutationResult {
    if (!this.guild) return { ok: false, error: "Not in a guild." };
    if (!this.canManageGuild()) return { ok: false, error: "Only Guild Master or Admin can invite members." };
    const clean = nickname.trim();
    if (clean.length < 2 || clean.length > 12) {
      return { ok: false, error: "Member nickname must be 2–12 characters." };
    }
    if (this.guild.members.some((m) => m.nickname.toLowerCase() === clean.toLowerCase())) {
      return { ok: false, error: `'${clean}' is already in the guild.` };
    }
    this.guild.members.push({
      id: `member_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      nickname: clean,
      classTitle,
      level: 65,
      grade: "GUG_NEW_USER",
      honorPoints: 0,
      online: true,
      message: "Just joined!",
    });
    this.save();
    return { ok: true };
  }

  public changeMemberGrade(memberId: string, delta: -1 | 1): GuildMutationResult {
    if (!this.guild) return { ok: false, error: "Not in a guild." };
    if (!this.canManageGuild()) return { ok: false, error: "Insufficient guild permissions." };
    const target = this.guild.members.find((m) => m.id === memberId);
    if (!target || target.isPlayer || target.grade === "GUG_MASTER") {
      return { ok: false, error: "Cannot change this member's rank." };
    }
    const idx = GUILD_GRADE_ORDER.indexOf(target.grade);
    const nextIdx = Math.max(1, Math.min(GUILD_GRADE_ORDER.length - 1, idx + delta));
    target.grade = GUILD_GRADE_ORDER[nextIdx];
    this.save();
    return { ok: true };
  }

  public kickMember(memberId: string): GuildMutationResult {
    if (!this.guild) return { ok: false, error: "Not in a guild." };
    if (!this.canManageGuild()) return { ok: false, error: "Insufficient guild permissions." };
    const target = this.guild.members.find((m) => m.id === memberId);
    if (!target || target.isPlayer || target.grade === "GUG_MASTER") {
      return { ok: false, error: "Cannot kick this member." };
    }
    this.guild.members = this.guild.members.filter((m) => m.id !== memberId);
    this.save();
    return { ok: true };
  }

  public upgradeSkill(skillId: string): GuildMutationResult {
    if (!this.guild) return { ok: false, error: "Not in a guild." };
    if (!this.canManageGuild()) return { ok: false, error: "Only Guild Master or Admin can allocate Guild SP." };
    const spec = GUILD_SKILLS.find((s) => s.id === skillId);
    if (!spec) return { ok: false, error: "Unknown guild skill." };
    if (this.guild.level < spec.requiredGuildLevel) {
      return { ok: false, error: `Requires Guild Lv.${spec.requiredGuildLevel}.` };
    }
    const cur = this.guild.skillLevels[skillId] ?? 0;
    if (cur >= spec.maxLevel) return { ok: false, error: "Skill already at max level." };
    if (this.getAvailableSkillPoints() < 1) {
      return { ok: false, error: "No Guild SP available. Contribute Honor EXP to level up!" };
    }
    this.guild.skillLevels[skillId] = cur + 1;
    this.save();
    return { ok: true };
  }

  public resetSkills(): GuildMutationResult {
    if (!this.guild) return { ok: false, error: "Not in a guild." };
    if (!this.canManageGuild()) return { ok: false, error: "Only Guild Master or Admin can reset skills." };
    this.guild.skillLevels = {};
    this.save();
    return { ok: true };
  }

  public postBoardAd(tagline: string): GuildMutationResult {
    if (!this.guild) return { ok: false, error: "Create or join a guild first." };
    if (!this.canManageGuild()) return { ok: false, error: "Only Guild Master or Admin can post guild ads." };
    const adId = `ad_${this.guild.id}`;
    this.boardAds = [
      {
        id: adId,
        guildName: this.guild.name,
        masterName: this.guild.members.find((m) => m.grade === "GUG_MASTER")?.nickname ?? this.playerNickname,
        level: this.guild.level,
        memberCount: this.guild.members.length,
        maxMembers: 30 + this.guild.level * 2,
        emblem: this.guild.emblem,
        tagline: tagline.trim().slice(0, 120) || this.guild.notice,
        recruiting: true,
        isPlayerGuild: true,
      },
      ...this.boardAds.filter((a) => a.id !== adId),
    ];
    this.save();
    return { ok: true };
  }

  public postGuildChat(text: string): GuildMutationResult {
    if (!this.guild) return { ok: false, error: "Join or create a guild to use Guild Chat." };
    const clean = text.trim().slice(0, 160);
    if (!clean) return { ok: false, error: "Empty message." };
    const me = this.getPlayerMember();
    this.guild.chat.push({
      id: `gchat_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
      sender: me?.nickname ?? this.playerNickname,
      grade: me?.grade ?? "GUG_NORMAL_USER",
      text: clean,
      timestamp: Date.now(),
    });
    if (this.guild.chat.length > 60) {
      this.guild.chat.splice(0, this.guild.chat.length - 60);
    }
    this.save();
    return { ok: true };
  }

  public getFilteredBoardAds(): GuildBoardAd[] {
    const q = this.boardQuery.trim().toLowerCase();
    if (!q) return this.boardAds;
    return this.boardAds.filter(
      (a) =>
        a.guildName.toLowerCase().includes(q) ||
        a.masterName.toLowerCase().includes(q) ||
        a.tagline.toLowerCase().includes(q)
    );
  }

  private load(): void {
    if (!this.persist || typeof window === "undefined" || !window.localStorage) return;
    try {
      const raw = window.localStorage.getItem(GUILD_STORAGE_KEY);
      if (!raw) return;
      const parsed = JSON.parse(raw) as { guild?: GuildRecord | null; boardAds?: GuildBoardAd[] };
      if (parsed.guild && typeof parsed.guild.name === "string") {
        this.guild = parsed.guild;
      }
      if (Array.isArray(parsed.boardAds) && parsed.boardAds.length > 0) {
        this.boardAds = parsed.boardAds;
      }
    } catch {
      // Corrupt storage ignored cleanly
    }
  }

  private save(): void {
    if (!this.persist || typeof window === "undefined" || !window.localStorage) return;
    try {
      window.localStorage.setItem(
        GUILD_STORAGE_KEY,
        JSON.stringify({ guild: this.guild, boardAds: this.boardAds })
      );
    } catch {
      // Storage quota non-fatal
    }
  }
}
