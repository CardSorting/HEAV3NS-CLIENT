/**
 * Open/Closed Hero & Class Pose Factory (`HeroPoseFactory`).
 *
 * Organizes all authentic KOG idle stances, class poses, 3-phase `/sit` animations,
 * emotes, victory poses, and lazy event dances per `(heroId, activeClassId)`.
 * Supports custom runtime pose registrations without touching Renderer or UI.
 */
import type {
  HeroPoseManifestEntry,
  HeroPoseSpec,
  PoseCategoryFilter,
  PoseManifest,
  PosePackKind,
} from "./types.ts";

const CATEGORY_ORDER: Record<string, number> = {
  class_stance: 0,
  idle: 1,
  sit_emote: 2,
  victory: 3,
  dance: 4,
};

const SLASH_ALIASES: Record<string, string> = {
  "/sit": "/sit",
  "/rest": "/sit",
  "/hello": "/hello",
  "/hi": "/hello",
  "/greetings": "/hello",
  "/wave": "/hello",
  "/laugh": "/laugh",
  "/smile": "/laugh",
  "/happy": "/laugh",
  "/angry": "/angry",
  "/taunt": "/angry",
  "/cry": "/cry",
  "/sad": "/cry",
  "/no": "/no",
  "/disagree": "/no",
  "/bow": "/bow",
  "/deepbow": "/bow",
  "/dance": "/dance",
  "/dance2": "/dance2",
  "/dance3": "/dance3",
  "/dance4": "/dance4",
  "/love": "/love",
  "/kiss": "/kiss",
};

export class HeroPoseFactory {
  private manifest: PoseManifest | null = null;
  private readonly customPosesByHero = new Map<string, HeroPoseSpec[]>();
  private readonly poseById = new Map<string, HeroPoseSpec>();

  public loadManifest(manifest: PoseManifest | null): this {
    this.manifest = manifest;
    this.rebuildIndex();
    return this;
  }

  public getManifest(): PoseManifest | null {
    return this.manifest;
  }

  /** Open/Closed extension hook: register an additional custom or seasonal pose at runtime. */
  public registerCustomPose(heroId: string, spec: HeroPoseSpec): this {
    const key = heroId.trim().toLowerCase();
    const list = this.customPosesByHero.get(key) ?? [];
    const filtered = list.filter((p) => p.id !== spec.id);
    filtered.push(spec);
    this.customPosesByHero.set(key, filtered);
    this.rebuildIndex();
    return this;
  }

  private rebuildIndex(): void {
    this.poseById.clear();
    if (this.manifest) {
      for (const entry of Object.values(this.manifest.heroes)) {
        for (const p of entry.poses) {
          this.poseById.set(p.id, p);
        }
      }
    }
    for (const list of this.customPosesByHero.values()) {
      for (const p of list) {
        this.poseById.set(p.id, p);
      }
    }
  }

  public getHeroEntry(heroId: string): HeroPoseManifestEntry | null {
    if (!this.manifest) return null;
    return this.manifest.heroes[heroId.trim().toLowerCase()] ?? null;
  }

  public getPoseById(poseId: string | null | undefined): HeroPoseSpec | null {
    if (!poseId) return null;
    return this.poseById.get(poseId) ?? null;
  }

  public getPackUrl(heroId: string, pack: PosePackKind, baseUrl = "/staging/assets"): string | null {
    if (pack === "builtin") return null;
    const entry = this.getHeroEntry(heroId);
    if (!entry) return null;
    const rel = pack === "dance" ? entry.dancePackPath : entry.corePackPath;
    if (!rel) return null;
    return `${baseUrl.replace(/\/$/, "")}/${rel}`;
  }

  /**
   * Returns all poses for `heroId`, sorted with the player's active 2nd-job class poses
   * prioritized first, followed by built-in/hero idles, alternate class stances, emotes,
   * victory stances, and lazy dances.
   */
  public getPosesForHero(
    heroId: string,
    activeClassId?: string | null,
    category: PoseCategoryFilter = "all"
  ): HeroPoseSpec[] {
    const hKey = heroId.trim().toLowerCase();
    const entry = this.getHeroEntry(hKey);
    const baseList = entry ? [...entry.poses] : [];
    const customList = this.customPosesByHero.get(hKey) ?? [];
    const mergedMap = new Map<string, HeroPoseSpec>();
    for (const p of baseList) mergedMap.set(p.id, p);
    for (const p of customList) mergedMap.set(p.id, p);

    let items = Array.from(mergedMap.values());
    if (category !== "all") {
      items = items.filter((p) => p.category === category);
    }

    const cls = (activeClassId || entry?.activeClassId || "").trim().toLowerCase();
    items.sort((a, b) => {
      const aActiveCls = cls && a.classId === cls ? 0 : 1;
      const bActiveCls = cls && b.classId === cls ? 0 : 1;
      if (category === "all" && aActiveCls !== bActiveCls) {
        // Pin the player's active class's primary looping stance at the very top!
        const aPrimary = aActiveCls === 0 && a.category === "class_stance" ? 0 : 1;
        const bPrimary = bActiveCls === 0 && b.category === "class_stance" ? 0 : 1;
        if (aPrimary !== bPrimary) return aPrimary - bPrimary;
      }
      const catDiff = (CATEGORY_ORDER[a.category] ?? 9) - (CATEGORY_ORDER[b.category] ?? 9);
      if (catDiff !== 0) return catDiff;
      if (aActiveCls !== bActiveCls) return aActiveCls - bActiveCls;
      if (a.pack === "builtin" && b.pack !== "builtin") return -1;
      if (b.pack === "builtin" && a.pack !== "builtin") return 1;
      return a.label.localeCompare(b.label);
    });

    return items;
  }

  /** Returns the default signature idle pose for a hero + class (e.g. `elsword_lk_wait`). */
  public getDefaultClassIdlePose(heroId: string, activeClassId?: string | null): HeroPoseSpec | null {
    const entry = this.getHeroEntry(heroId);
    if (!entry) return null;
    const cls = (activeClassId || entry.activeClassId || "").trim().toLowerCase();
    const classMatch = entry.poses.find(
      (p) => p.classId === cls && p.category === "class_stance" && (p.playbackMode === "closed_loop" || p.playbackMode === "seamless_loop")
    );
    if (classMatch) return classMatch;
    return this.getPoseById(entry.defaultLobbyPoseId) ?? entry.poses[0] ?? null;
  }

  /** Returns available categories that have >= 1 pose for `heroId`. */
  public getAvailableCategories(heroId: string): PoseCategoryFilter[] {
    const all = this.getPosesForHero(heroId, null, "all");
    const present = new Set<string>(all.map((p) => p.category));
    const ordered: PoseCategoryFilter[] = ["all"];
    for (const cat of ["class_stance", "idle", "sit_emote", "victory", "dance"] as const) {
      if (present.has(cat)) ordered.push(cat);
    }
    return ordered;
  }

  /** Resolves classic Elsword chat/emote slash commands (`/sit`, `/hello`, `/laugh`, `/dance`, etc.). */
  public resolveSlashCommand(heroId: string, rawCommand: string): HeroPoseSpec | "stand" | null {
    const token = rawCommand.trim().toLowerCase().split(/\s+/)[0] ?? "";
    if (!token) return null;
    if (token === "/stand" || token === "/standup") return "stand";
    const canonical = SLASH_ALIASES[token] ?? token;
    const poses = this.getPosesForHero(heroId, null, "all");
    return poses.find((p) => p.slashCommand?.toLowerCase() === canonical) ?? null;
  }
}

export function createDefaultHeroPoseFactory(): HeroPoseFactory {
  return new HeroPoseFactory();
}
