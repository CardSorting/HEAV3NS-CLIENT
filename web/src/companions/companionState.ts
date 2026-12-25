/**
 * Pure Domain State Machine for Restored Pets & Riding Mounts (`CompanionState`).
 *
 * Implements authentic JoySwordCloud server/client formulas:
 *   - `PET_MAX_SATIETY = 4800` (`x2.exe 0x32fe7274`)
 *   - `GetIntimacyPercent`: `Math.floor((100 * intimacy) / evolutionStepMax)` (`x2.exe 0x32c6b880`)
 *   - Ceiling-rounded feed intimacy gain (`0.0201` / `+2%` per special treat so high-cap pets
 *     at `534_240` or `667_800` never truncate to `+0%`)
 *   - `RidingPetTemplet.lua`: `SetEnableStamina(10.0)`, `COMPUTE_RIDING_PET_MAX_STAMINA(1.0) = 100`,
 *     automatic stamina recovery in town / while unmounted
 *   - Competitive PvP isolation: mounting is disabled while `pvpLocked === true`
 */
import type {
  CompanionSnapshot,
  CompanionsManifest,
  MountCommandType,
  MountSpec,
  PetCommandType,
  PetFeedResult,
  PetMood,
  PetProgressState,
  PetSpec,
} from "./types";

export const PET_MAX_SATIETY = 4800;
export const DEFAULT_MOUNT_STAMINA_MAX = 100;
export const DEFAULT_MOUNT_ENABLE_STAMINA = 10;
export const MOUNT_MALL_PRICE_KC = 4800;

/** Canonical Item Mall K-Ching price matching `cashshop_extractor.py` tier pricing. */
export function getPetMallPriceKc(pet: Pick<PetSpec, "family" | "id">): number {
  const fam = (pet.family || "").toLowerCase();
  const id = (pet.id || "").toLowerCase();
  if (
    fam === "nine-tails" ||
    fam === "dragon" ||
    fam === "spirit" ||
    id.includes("ancient") ||
    id.includes("death_scythe")
  ) {
    return 3800;
  }
  if (fam === "arcane" || fam === "martial" || fam === "nasod" || fam === "forest") {
    return 2400;
  }
  return 1500;
}

const STORAGE_KEY = "heav3ns_companions_v2";

interface PersistedCompanions {
  activePetId: string | null;
  selectedMountId: string | null;
  ownedPetIds: string[];
  ownedMountIds: string[];
  petProgress: Record<string, PetProgressState>;
}

export function getPetStepMaxIntimacy(pet: PetSpec, step?: number): number {
  const arr = pet.evolutionStepMax;
  if (!arr || arr.length === 0) return 534240;
  const idx = step !== undefined ? Math.max(0, Math.min(arr.length - 1, step)) : arr.length - 1;
  return Math.max(1, arr[idx] ?? 534240);
}

export function computeSatietyPercent(satiety: number): number {
  return Math.max(0, Math.min(100, Math.floor((100 * Math.max(0, satiety)) / PET_MAX_SATIETY)));
}

export function computeIntimacyPercent(intimacy: number, stepMax: number): number {
  const denom = Math.max(1, stepMax);
  return Math.max(0, Math.min(100, Math.floor((100 * Math.max(0, intimacy)) / denom)));
}

export function computePetMood(satietyPct: number, intimacyPct: number): PetMood {
  if (satietyPct < 20) return "Hungry";
  if (intimacyPct >= 70 && satietyPct >= 40) return "Special";
  if (satietyPct >= 50) return "Happy";
  return "Content";
}

export class CompanionState {
  private manifest: CompanionsManifest | null = null;
  private readonly petsById = new Map<string, PetSpec>();
  private readonly mountsById = new Map<string, MountSpec>();
  private readonly itemToCompanion = new Map<number, { kind: "pet" | "mount"; id: string }>();
  private readonly petProgress = new Map<string, PetProgressState>();
  private readonly ownedPetIds = new Set<string>();
  private readonly ownedMountIds = new Set<string>();

  private activePetId: string | null = null;
  private selectedMountId: string | null = null;
  private mounted = false;
  private mountStamina = DEFAULT_MOUNT_STAMINA_MAX;
  private pvpLocked = false;

  private petCommand: PetCommandType | null = null;
  private petCommandSeq = 0;
  private mountCommand: MountCommandType | null = null;
  private mountCommandSeq = 0;

  private readonly enablePersistence: boolean;
  private readonly listeners = new Set<() => void>();

  constructor(enablePersistence = typeof window !== "undefined") {
    this.enablePersistence = enablePersistence;
    this.restoreFromStorage();
  }

  public onChange(cb: () => void): () => void {
    this.listeners.add(cb);
    return () => this.listeners.delete(cb);
  }

  private emit(): void {
    this.saveToStorage();
    for (const cb of this.listeners) cb();
  }

  public loadManifest(manifest: CompanionsManifest): void {
    this.manifest = manifest;
    this.petsById.clear();
    this.mountsById.clear();
    this.itemToCompanion.clear();

    for (const pet of manifest.pets) {
      this.petsById.set(pet.id, pet);
      for (const iid of pet.itemIds) {
        this.itemToCompanion.set(iid, { kind: "pet", id: pet.id });
      }
    }
    for (const mount of manifest.mounts) {
      this.mountsById.set(mount.id, mount);
      for (const iid of mount.itemIds) {
        this.itemToCompanion.set(iid, { kind: "mount", id: mount.id });
      }
    }

    // Validate persisted ownership & active selections against loaded catalog (zero unowned bypass!)
    for (const pid of Array.from(this.ownedPetIds)) {
      if (!this.petsById.has(pid)) this.ownedPetIds.delete(pid);
    }
    for (const mid of Array.from(this.ownedMountIds)) {
      if (!this.mountsById.has(mid)) this.ownedMountIds.delete(mid);
    }
    if (this.activePetId && (!this.petsById.has(this.activePetId) || !this.ownedPetIds.has(this.activePetId))) {
      this.activePetId = null;
    }
    if (
      this.selectedMountId &&
      (!this.mountsById.has(this.selectedMountId) || !this.ownedMountIds.has(this.selectedMountId))
    ) {
      this.selectedMountId = null;
      this.mounted = false;
    }
    if (!this.selectedMountId && this.ownedMountIds.size > 0) {
      const firstOwned = Array.from(this.ownedMountIds)[0];
      if (firstOwned) this.selectedMountId = firstOwned;
    }
    this.emit();
  }

  public getManifest(): CompanionsManifest | null {
    return this.manifest;
  }

  public getAllPets(): readonly PetSpec[] {
    return this.manifest?.pets ?? [];
  }

  public getAllMounts(): readonly MountSpec[] {
    return this.manifest?.mounts ?? [];
  }

  public getPet(petId: string): PetSpec | null {
    return this.petsById.get(petId) ?? null;
  }

  public getMount(mountId: string): MountSpec | null {
    return this.mountsById.get(mountId) ?? null;
  }

  public getActivePet(): PetSpec | null {
    return this.activePetId ? this.petsById.get(this.activePetId) ?? null : null;
  }

  public getSelectedMount(): MountSpec | null {
    return this.selectedMountId ? this.mountsById.get(this.selectedMountId) ?? null : null;
  }

  public isMounted(): boolean {
    return this.mounted && !this.pvpLocked && this.getSelectedMount() !== null;
  }

  public getPetProgress(petId: string): PetProgressState {
    const existing = this.petProgress.get(petId);
    if (existing) return existing;
    const spec = this.petsById.get(petId);
    const step = spec ? Math.max(0, (spec.evolutionStepMax?.length ?? 1) - 1) : 0;
    const stepMax = spec ? getPetStepMaxIntimacy(spec, step) : 534240;
    const fresh: PetProgressState = {
      petId,
      nickname: spec?.name ?? petId,
      satiety: Math.round(PET_MAX_SATIETY * 0.72), // 72% initial healthy satiety
      intimacy: Math.round(stepMax * 0.7), // 70% Special-ready affinity
      evolutionStep: step,
      totalFeeds: 0,
    };
    this.petProgress.set(petId, fresh);
    return fresh;
  }

  public isPetOwned(petId: string): boolean {
    return this.ownedPetIds.has(petId);
  }

  public isMountOwned(mountId: string): boolean {
    return this.ownedMountIds.has(mountId);
  }

  public isCompanionOwned(kind: "pet" | "mount", id: string): boolean {
    return kind === "mount" ? this.ownedMountIds.has(id) : this.ownedPetIds.has(id);
  }

  public getOwnedPetIds(): string[] {
    return Array.from(this.ownedPetIds);
  }

  public getOwnedMountIds(): string[] {
    return Array.from(this.ownedMountIds);
  }

  public getOwnedPetCount(): number {
    return this.ownedPetIds.size;
  }

  public getOwnedMountCount(): number {
    return this.ownedMountIds.size;
  }

  /** Permanently unlocks a Pet (called upon Item Mall purchase / Cash Locker claim). */
  public unlockPet(petId: string): PetSpec | null {
    const spec = this.petsById.get(petId);
    if (!spec) return null;
    if (!this.ownedPetIds.has(petId)) {
      this.ownedPetIds.add(petId);
      this.emit();
    }
    return spec;
  }

  /** Permanently unlocks a Riding Mount (called upon Item Mall purchase / Cash Locker claim). */
  public unlockMount(mountId: string): MountSpec | null {
    const spec = this.mountsById.get(mountId);
    if (!spec) return null;
    if (!this.ownedMountIds.has(mountId)) {
      this.ownedMountIds.add(mountId);
      if (!this.selectedMountId) {
        this.selectedMountId = mountId;
      }
      this.emit();
    }
    return spec;
  }

  /** Unlocks a Pet or Mount by canonical companion kind + id and optionally activates it immediately. */
  public unlockByCompanionSpec(
    kind: "pet" | "mount",
    id: string,
    autoActivate = true
  ): { kind: "pet" | "mount"; id: string; name: string; newlyUnlocked: boolean } | null {
    if (kind === "pet") {
      const wasOwned = this.ownedPetIds.has(id);
      const spec = this.unlockPet(id);
      if (!spec) return null;
      if (autoActivate) this.summonPet(id);
      return { kind: "pet", id: spec.id, name: spec.name, newlyUnlocked: !wasOwned };
    }
    const wasOwned = this.ownedMountIds.has(id);
    const spec = this.unlockMount(id);
    if (!spec) return null;
    if (autoActivate && !this.pvpLocked) {
      this.mountUp(id);
    }
    return { kind: "mount", id: spec.id, name: spec.name, newlyUnlocked: !wasOwned };
  }

  public summonPet(petId: string): PetSpec | null {
    const spec = this.petsById.get(petId);
    if (!spec || !this.ownedPetIds.has(petId)) return null;
    this.activePetId = petId;
    this.getPetProgress(petId);
    this.petCommand = "hello";
    this.petCommandSeq++;
    this.emit();
    return spec;
  }

  public dismissPet(): void {
    if (this.activePetId === null) return;
    this.activePetId = null;
    this.petCommand = null;
    this.emit();
  }

  public togglePet(petId: string): { summoned: boolean; locked?: boolean; pet: PetSpec | null } {
    const spec = this.petsById.get(petId) ?? null;
    if (!spec) return { summoned: false, pet: null };
    if (!this.ownedPetIds.has(petId)) {
      return { summoned: false, locked: true, pet: spec };
    }
    if (this.activePetId === petId) {
      this.dismissPet();
      return { summoned: false, pet: spec };
    }
    const pet = this.summonPet(petId);
    return { summoned: pet !== null, pet };
  }

  public renamePet(petId: string, nickname: string): boolean {
    const spec = this.petsById.get(petId);
    if (!spec) return false;
    const clean = nickname.trim().slice(0, 24);
    if (!clean) return false;
    const prog = this.getPetProgress(petId);
    prog.nickname = clean;
    this.emit();
    return true;
  }

  public issuePetCommand(cmd: PetCommandType): boolean {
    if (!this.activePetId) return false;
    this.petCommand = cmd;
    this.petCommandSeq++;
    this.emit();
    return true;
  }

  /**
   * Feeds the active (or specified) pet using JoySwordCloud binary-verified `feeding.rs` formulas.
   * Special treats (`kind === "special"`, e.g. El Tree Fruit / QPL Jelly) grant +30% satiety
   * and ceiling-rounded `+2%` (`0.0201`) intimacy; normal snacks grant +15% satiety & +1% intimacy.
   */
  public feedPet(petId?: string, kind: "normal" | "special" = "special"): PetFeedResult {
    const id = petId ?? this.activePetId;
    if (!id) {
      return {
        ok: false,
        reason: "No pet summoned.",
        petId: "",
        petName: "",
        satietyGain: 0,
        intimacyGain: 0,
        satietyPct: 0,
        intimacyPct: 0,
        mood: "Content",
      };
    }
    const spec = this.petsById.get(id);
    if (!spec) {
      return {
        ok: false,
        reason: "Unknown pet.",
        petId: id,
        petName: "",
        satietyGain: 0,
        intimacyGain: 0,
        satietyPct: 0,
        intimacyPct: 0,
        mood: "Content",
      };
    }
    const prog = this.getPetProgress(id);
    const stepMax = getPetStepMaxIntimacy(spec, prog.evolutionStep);

    // Authentic x2.exe cap: disallow feeding above 98% satiety ("Stuffed!")
    const prevSatPct = computeSatietyPercent(prog.satiety);
    if (prevSatPct >= 98) {
      const intPct = computeIntimacyPercent(prog.intimacy, stepMax);
      return {
        ok: false,
        reason: `${prog.nickname} is already full!`,
        petId: id,
        petName: prog.nickname,
        satietyGain: 0,
        intimacyGain: 0,
        satietyPct: prevSatPct,
        intimacyPct: intPct,
        mood: computePetMood(prevSatPct, intPct),
      };
    }

    const baseSat = kind === "special" ? 1404 : 680; // Matches PetData.lua El Tree Seed / Fruit (1404)
    const satGain = Math.max(1, Math.round(baseSat * (spec.appetite || 1.0)));
    const nextSat = Math.min(PET_MAX_SATIETY, prog.satiety + satGain);
    const actualSatGain = nextSat - prog.satiety;

    // Ceiling-rounded intimacy gain matching JoySwordCloud feeding.rs (0.0201 / 0.0101)
    const intRate = kind === "special" ? 0.0201 : 0.0101;
    const rawIntGain = Math.ceil(stepMax * intRate);
    const nextInt = Math.min(stepMax, prog.intimacy + rawIntGain);
    const actualIntGain = nextInt - prog.intimacy;

    prog.satiety = nextSat;
    prog.intimacy = nextInt;
    prog.totalFeeds += 1;

    if (this.activePetId === id) {
      this.petCommand = "eat";
      this.petCommandSeq++;
    }
    this.emit();

    const satietyPct = computeSatietyPercent(prog.satiety);
    const intimacyPct = computeIntimacyPercent(prog.intimacy, stepMax);
    return {
      ok: true,
      petId: id,
      petName: prog.nickname,
      satietyGain: actualSatGain,
      intimacyGain: actualIntGain,
      satietyPct,
      intimacyPct,
      mood: computePetMood(satietyPct, intimacyPct),
    };
  }

  public selectMount(mountId: string): MountSpec | null {
    const spec = this.mountsById.get(mountId);
    if (!spec || !this.ownedMountIds.has(mountId)) return null;
    this.selectedMountId = mountId;
    this.emit();
    return spec;
  }

  public mountUp(mountId?: string): {
    ok: boolean;
    locked?: boolean;
    reason?: string;
    mount: MountSpec | null;
  } {
    if (this.pvpLocked) {
      return { ok: false, reason: "Mounts are disabled inside PvP Arena.", mount: null };
    }
    const fallbackOwned = Array.from(this.ownedMountIds)[0] ?? null;
    const targetId = mountId ?? this.selectedMountId ?? fallbackOwned;
    if (!targetId) {
      return {
        ok: false,
        locked: true,
        reason: "No mounts owned yet — unlock a Riding Mount in the Item Mall (M) → Pets & Mounts!",
        mount: null,
      };
    }
    const spec = this.mountsById.get(targetId);
    if (!spec) {
      return { ok: false, reason: "Mount not found.", mount: null };
    }
    if (!this.ownedMountIds.has(spec.id)) {
      return {
        ok: false,
        locked: true,
        reason: `Unlock ${spec.name} in the Item Mall (M) to ride!`,
        mount: spec,
      };
    }
    const minStam = spec.enableStamina ?? DEFAULT_MOUNT_ENABLE_STAMINA;
    if (this.mountStamina < minStam) {
      return {
        ok: false,
        reason: `Mount stamina must be at least ${minStam}% to summon.`,
        mount: spec,
      };
    }
    this.selectedMountId = spec.id;
    this.mounted = true;
    this.mountCommand = null;
    this.emit();
    return { ok: true, mount: spec };
  }

  public dismount(): void {
    if (!this.mounted) return;
    this.mounted = false;
    this.mountCommand = null;
    this.emit();
  }

  public toggleMount(mountId?: string): {
    mounted: boolean;
    locked?: boolean;
    reason?: string;
    mount: MountSpec | null;
  } {
    const targetId = mountId ?? this.selectedMountId;
    if (this.mounted && (!mountId || mountId === this.selectedMountId)) {
      this.dismount();
      return { mounted: false, mount: targetId ? this.mountsById.get(targetId) ?? null : null };
    }
    const res = this.mountUp(mountId);
    return { mounted: res.ok, locked: res.locked, reason: res.reason, mount: res.mount };
  }

  public issueMountCommand(cmd: MountCommandType): boolean {
    if (!this.isMounted()) return false;
    this.mountCommand = cmd;
    this.mountCommandSeq++;
    this.emit();
    return true;
  }

  public setPvpLocked(locked: boolean): void {
    if (this.pvpLocked === locked) return;
    this.pvpLocked = locked;
    if (locked && this.mounted) {
      this.mounted = false;
      this.mountCommand = null;
    }
    this.emit();
  }

  /**
   * Advances town mount stamina recovery (per `RidingPetTemplet.lua`: town / unmounted auto-recovers).
   */
  public tickStamina(dt: number, inTown = true): void {
    if (dt <= 0) return;
    const maxStam = this.getSelectedMount()?.staminaMax ?? DEFAULT_MOUNT_STAMINA_MAX;
    if (inTown || !this.mounted) {
      if (this.mountStamina < maxStam) {
        this.mountStamina = Math.min(maxStam, this.mountStamina + dt * 4.5);
      }
    } else if (this.mounted) {
      // Gentle field/dungeon stamina consumption when outside towns
      this.mountStamina = Math.max(0, this.mountStamina - dt * 0.45);
      if (this.mountStamina <= 0) {
        this.dismount();
      }
    }
  }

  /**
   * Resolves a Cash Shop / Inventory item ID (e.g. `550000` Summon Stone or `500010` Life Crystal),
   * permanently unlocks ownership, and immediately activates the matching restored Pet or Mount!
   */
  public activateByItemId(
    itemId: number
  ): { kind: "pet" | "mount"; name: string; id: string } | null {
    const match = this.itemToCompanion.get(itemId);
    if (!match) return null;
    const unlocked = this.unlockByCompanionSpec(match.kind, match.id, true);
    return unlocked ? { kind: unlocked.kind, id: unlocked.id, name: unlocked.name } : null;
  }

  public getSnapshot(): CompanionSnapshot {
    const activePet = this.getActivePet();
    const selectedMount = this.getSelectedMount();
    return {
      loaded: this.manifest !== null,
      activePet,
      activePetProgress: activePet ? this.getPetProgress(activePet.id) : null,
      selectedMount,
      mounted: this.isMounted(),
      mountStamina: this.mountStamina,
      mountStaminaMax: selectedMount?.staminaMax ?? DEFAULT_MOUNT_STAMINA_MAX,
      pvpLocked: this.pvpLocked,
      ownedPetIds: Array.from(this.ownedPetIds),
      ownedMountIds: Array.from(this.ownedMountIds),
      ownedPetCount: this.ownedPetIds.size,
      ownedMountCount: this.ownedMountIds.size,
      petCommand: this.petCommand,
      petCommandSeq: this.petCommandSeq,
      mountCommand: this.mountCommand,
      mountCommandSeq: this.mountCommandSeq,
    };
  }

  /**
   * Compact, static-spec-free cloud persistence payload (avoids bloating `PUT /v1/profile/state`
   * with full 2 KiB+ `MountSpec` / `PetSpec` animation & SFX metadata blobs).
   */
  public exportCloudSnapshot(): Record<string, unknown> {
    return {
      version: 2,
      activePetId: this.activePetId,
      selectedMountId: this.selectedMountId,
      ownedPetIds: Array.from(this.ownedPetIds),
      ownedMountIds: Array.from(this.ownedMountIds),
      petProgress: Object.fromEntries(this.petProgress.entries()),
    };
  }

  /**
   * Hydrates cloud-persisted companion unlocks & active selections (supporting both compact v2
   * `{ activePetId, selectedMountId, ownedPetIds, ownedMountIds }` and legacy `getSnapshot()` shapes).
   */
  public hydrateFromCloudSnapshot(raw: Record<string, unknown> | null | undefined): boolean {
    if (!raw || typeof raw !== "object") return false;
    let changed = false;

    if (Array.isArray(raw.ownedPetIds)) {
      for (const id of raw.ownedPetIds) {
        if (typeof id === "string" && id && (!this.manifest || this.petsById.has(id))) {
          if (!this.ownedPetIds.has(id)) {
            this.ownedPetIds.add(id);
            changed = true;
          }
        }
      }
    }
    if (Array.isArray(raw.ownedMountIds)) {
      for (const id of raw.ownedMountIds) {
        if (typeof id === "string" && id && (!this.manifest || this.mountsById.has(id))) {
          if (!this.ownedMountIds.has(id)) {
            this.ownedMountIds.add(id);
            changed = true;
          }
        }
      }
    }

    const cloudPetId =
      typeof raw.activePetId === "string"
        ? raw.activePetId
        : raw.activePet && typeof raw.activePet === "object" && typeof (raw.activePet as { id?: unknown }).id === "string"
          ? String((raw.activePet as { id: string }).id)
          : null;
    if (cloudPetId && this.ownedPetIds.has(cloudPetId) && this.activePetId !== cloudPetId) {
      this.activePetId = cloudPetId;
      changed = true;
    }

    const cloudMountId =
      typeof raw.selectedMountId === "string"
        ? raw.selectedMountId
        : raw.selectedMount &&
            typeof raw.selectedMount === "object" &&
            typeof (raw.selectedMount as { id?: unknown }).id === "string"
          ? String((raw.selectedMount as { id: string }).id)
          : null;
    if (cloudMountId && this.ownedMountIds.has(cloudMountId) && this.selectedMountId !== cloudMountId) {
      this.selectedMountId = cloudMountId;
      changed = true;
    }

    if (raw.petProgress && typeof raw.petProgress === "object") {
      for (const [k, v] of Object.entries(raw.petProgress as Record<string, unknown>)) {
        if (v && typeof v === "object" && typeof (v as { satiety?: unknown }).satiety === "number") {
          const pv = v as Partial<PetProgressState>;
          this.petProgress.set(k, {
            petId: k,
            nickname: typeof pv.nickname === "string" ? pv.nickname : k,
            satiety: Math.max(0, Math.min(PET_MAX_SATIETY, Number(pv.satiety))),
            intimacy: Math.max(0, Number(pv.intimacy) || 0),
            evolutionStep: Math.max(0, Number(pv.evolutionStep) || 0),
            totalFeeds: Math.max(0, Number(pv.totalFeeds) || 0),
          });
          changed = true;
        }
      }
    }

    if (changed) {
      this.emit();
    }
    return changed;
  }

  private saveToStorage(): void {
    if (!this.enablePersistence) return;
    try {
      const data: PersistedCompanions = {
        activePetId: this.activePetId,
        selectedMountId: this.selectedMountId,
        ownedPetIds: Array.from(this.ownedPetIds),
        ownedMountIds: Array.from(this.ownedMountIds),
        petProgress: Object.fromEntries(this.petProgress.entries()),
      };
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
    } catch {
      // Ignore storage quota/privacy mode failures
    }
  }

  private restoreFromStorage(): void {
    if (!this.enablePersistence) return;
    try {
      const raw = window.localStorage.getItem(STORAGE_KEY);
      if (!raw) return;
      const parsed = JSON.parse(raw) as Partial<PersistedCompanions>;
      if (Array.isArray(parsed.ownedPetIds)) {
        for (const id of parsed.ownedPetIds) {
          if (typeof id === "string" && id) this.ownedPetIds.add(id);
        }
      }
      if (Array.isArray(parsed.ownedMountIds)) {
        for (const id of parsed.ownedMountIds) {
          if (typeof id === "string" && id) this.ownedMountIds.add(id);
        }
      }
      if (typeof parsed.activePetId === "string" && this.ownedPetIds.has(parsed.activePetId)) {
        this.activePetId = parsed.activePetId;
      } else {
        this.activePetId = null;
      }
      if (typeof parsed.selectedMountId === "string" && this.ownedMountIds.has(parsed.selectedMountId)) {
        this.selectedMountId = parsed.selectedMountId;
      } else {
        this.selectedMountId = null;
      }
      if (parsed.petProgress && typeof parsed.petProgress === "object") {
        for (const [k, v] of Object.entries(parsed.petProgress)) {
          if (v && typeof v === "object" && typeof v.satiety === "number") {
            this.petProgress.set(k, {
              petId: k,
              nickname: typeof v.nickname === "string" ? v.nickname : k,
              satiety: Math.max(0, Math.min(PET_MAX_SATIETY, v.satiety)),
              intimacy: Math.max(0, Number(v.intimacy) || 0),
              evolutionStep: Math.max(0, Number(v.evolutionStep) || 0),
              totalFeeds: Math.max(0, Number(v.totalFeeds) || 0),
            });
          }
        }
      }
    } catch {
      // Ignore corrupt localStorage entries
    }
  }
}
