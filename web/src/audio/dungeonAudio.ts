/**
 * Authentic Elsword Dungeon Combat SFX Engine (`DungeonCombatAudioPlayer`).
 *
 * Driven 100% by extracted KOG audio from `JoySwordCloud`:
 *   - `Elsword/ClientScript/Major/DamageSound.lua` (`HT_* × HTD_*` surface hit matrix)
 *   - `Elsword/ClientScript/Npc/*.lua` (`SOUND_PLAY0..N` attack, hurt, die & boss intro cues)
 *   - Served exclusively from gitignored `staging/assets/dungeons/sfx/{hits,mobs}/`
 *
 * Uses Web Audio API (`AudioBuffer` cache) with strict polyphony (`<= 8` concurrent voices)
 * and per-cue cooldowns (`45ms`) so multi-mob AoE hits sound crisp at 60+ FPS with zero GC spikes.
 */
import type { DungeonSfxManifest } from "../dungeons/types.ts";

const MAX_CACHED_BUFFERS = 180;
const MAX_CONCURRENT_VOICES = 8;
const DEFAULT_COOLDOWN_MS = 48;
const HURT_COOLDOWN_MS = 180;

/**
 * Maps hero identity + attack classification to the authentic KOG `DamageSound.lua` `HT_*` key.
 */
export function resolveHeroHitType(
  heroId?: string | null,
  isSpecial = false,
  actionLabel?: string
): string {
  const hero = (heroId ?? "elsword").toLowerCase();
  const lbl = (actionLabel ?? "").toLowerCase();

  if (lbl.includes("fire") || lbl.includes("flame") || lbl.includes("blaze") || lbl.includes("inferno")) {
    return isSpecial ? "HT_FIRE2" : "HT_FIRE";
  }
  if (lbl.includes("lightning") || lbl.includes("thunder") || lbl.includes("volt")) {
    return "HT_LIGHTNING";
  }
  if (lbl.includes("bomb") || lbl.includes("blast") || lbl.includes("explosion")) {
    return "HT_BOMB";
  }

  if (hero === "ara") {
    if (isSpecial) return "HT_POLE_BRANDISH_STRONG";
    return lbl.includes("x") ? "HT_SPEAR_HIT" : "HT_POLE_BRANDISH_WEAK";
  }
  if (hero === "rena") {
    if (lbl.includes("arrow") || lbl.includes("bow") || lbl.includes("shot") || lbl.includes("x")) {
      return isSpecial ? "HT_ARROW_HIT2" : "HT_ARROW_HIT";
    }
    return isSpecial ? "HT_KICK_SLASH2" : "HT_KICK_SLASH";
  }
  if (hero === "aisha") {
    return isSpecial ? "HT_FIRE" : "HT_ROD_SLASH";
  }
  if (hero === "chung") {
    return isSpecial ? "HT_CHUNG_SLASH3" : "HT_CHUNG_SLASH1";
  }
  if (hero === "eve") {
    return isSpecial ? "HT_EVE_SLASH2" : "HT_EVE_SLASH1";
  }
  if (hero === "raven") {
    return isSpecial ? "HT_SWORD_SLASH2" : "HT_SWORD_SLASH";
  }
  // Elsword / Elesis default blade impacts
  return isSpecial ? "HT_SWORD_SLASH2" : "HT_SWORD_SLASH";
}

/**
 * Pure deterministic lookup into the extracted KOG `DamageSound.lua` `HT_* × HTD_*` matrix.
 */
export function resolveDamageSoundPath(
  manifest: DungeonSfxManifest | null,
  hitType: string,
  hittedType: string
): string | null {
  if (!manifest) return null;
  const table = manifest.damage_sound_table;
  const ht = (hitType || "HT_DEFAULT").trim().toUpperCase();
  const htd = (hittedType || "HTD_MEAT").trim().toUpperCase();

  const row = table[ht] ?? table["HT_DEFAULT"];
  if (!row) return null;
  return (
    row[htd] ??
    row["HTD_DEFAULT"] ??
    row["HTD_MEAT"] ??
    table["HT_DEFAULT"]?.[htd] ??
    table["HT_DEFAULT"]?.["HTD_MEAT"] ??
    null
  );
}

/**
 * Resolves a raw KOG `SOUND_PLAY` filename (e.g. `"Benders_KickSlash.ogg"`) to its
 * extracted relative path under `dungeons/sfx/mobs/`.
 */
export function normalizeMobCueRelPath(rawFilename: string): string | null {
  const clean = rawFilename.trim().replace(/\\/g, "/");
  if (!clean) return null;
  if (clean.startsWith("dungeons/sfx/")) return clean;
  const base = clean.split("/").pop()?.toLowerCase() ?? "";
  if (!base) return null;
  return `dungeons/sfx/mobs/${base}`;
}

export class DungeonCombatAudioPlayer {
  private readonly assetBase: string;
  private readonly fetchJson: (url: string) => Promise<DungeonSfxManifest | null>;
  private manifest: DungeonSfxManifest | null = null;
  private manifestPromise: Promise<DungeonSfxManifest | null> | null = null;

  private audioCtx: AudioContext | null = null;
  private readonly bufferCache = new Map<string, AudioBuffer>();
  private readonly inflightDecodes = new Map<string, Promise<AudioBuffer | null>>();
  private readonly failedUrls = new Set<string>();
  private readonly lastPlayedAt = new Map<string, number>();

  private activeVoices = 0;
  private muted = false;
  private volume = 0.62;
  private rngCounter = 0;

  constructor(
    assetBase = "/staging/assets",
    opts?: {
      fetchJson?: (url: string) => Promise<DungeonSfxManifest | null>;
    }
  ) {
    this.assetBase = assetBase.replace(/\/+$/, "");
    this.fetchJson =
      opts?.fetchJson ??
      (async (url: string) => {
        if (typeof fetch !== "function") return null;
        try {
          const res = await fetch(url);
          if (!res.ok) return null;
          return (await res.json()) as DungeonSfxManifest;
        } catch {
          return null;
        }
      });
  }

  public setManifestForTests(manifest: DungeonSfxManifest): void {
    this.manifest = manifest;
  }

  public getManifest(): DungeonSfxManifest | null {
    return this.manifest;
  }

  public ensureLoaded(): Promise<DungeonSfxManifest | null> {
    if (this.manifest) return Promise.resolve(this.manifest);
    if (!this.manifestPromise) {
      const url = `${this.assetBase}/dungeons/sfx/dungeon_sfx_manifest.json`;
      this.manifestPromise = this.fetchJson(url).then((m) => {
        if (m) this.manifest = m;
        return m;
      });
    }
    return this.manifestPromise;
  }

  public setMuted(muted: boolean): void {
    this.muted = muted;
  }

  public isMuted(): boolean {
    return this.muted;
  }

  public setVolume(vol: number): void {
    if (!Number.isFinite(vol)) return;
    this.volume = Math.max(0, Math.min(1, vol));
  }

  public getVolume(): number {
    return this.volume;
  }

  public unlock(): void {
    const ctx = this.getOrCreateAudioContext();
    if (ctx && ctx.state === "suspended") {
      void ctx.resume().catch(() => undefined);
    }
  }

  /** Plays the authentic `DamageSound.lua` hitbox impact SFX for `(hitType, defenderHittedType)`. */
  public playHitSound(hitType: string, hittedType: string, isCrit = false): boolean {
    const rel = resolveDamageSoundPath(this.manifest, hitType, hittedType);
    let played = false;
    if (rel) {
      played = this.playRelativePath(rel, isCrit ? 0.95 : 0.78, DEFAULT_COOLDOWN_MS);
    }
    if (isCrit && this.manifest?.common_sfx?.crit) {
      this.playRelativePath(this.manifest.common_sfx.crit, 0.58, 95);
    }
    return played;
  }

  public playCommonSfx(
    key: "crit" | "curtain_hit" | "ground_hit" | "ground_hit2" | "sword_crash" | "guard"
  ): boolean {
    const rel = this.manifest?.common_sfx?.[key];
    if (!rel) return false;
    return this.playRelativePath(rel, 0.72, 70);
  }

  public playMobHurt(npcId: number): boolean {
    const entry = this.manifest?.mob_sfx_by_id?.[String(npcId)];
    if (!entry || entry.hurt.length === 0) return false;
    const rel = entry.hurt[this.rngCounter++ % entry.hurt.length];
    return this.playRelativePath(rel, 0.65, HURT_COOLDOWN_MS);
  }

  public playMobDie(npcId: number): boolean {
    const entry = this.manifest?.mob_sfx_by_id?.[String(npcId)];
    if (!entry || entry.die.length === 0) return false;
    const rel = entry.die[this.rngCounter++ % entry.die.length];
    return this.playRelativePath(rel, 0.82, 90);
  }

  public playMobIntro(npcId: number): boolean {
    const entry = this.manifest?.mob_sfx_by_id?.[String(npcId)];
    if (!entry || entry.intro.length === 0) return false;
    const rel = entry.intro[0];
    return this.playRelativePath(rel, 0.88, 350);
  }

  public playMobCueFile(rawFilename: string): boolean {
    const rel = normalizeMobCueRelPath(rawFilename);
    if (!rel) return false;
    return this.playRelativePath(rel, 0.72, 70);
  }

  /** Pre-warms decoded Web Audio buffers for a stage's mobs and core hit SFX behind the loading curtain. */
  public prewarmHitAndMobSfx(npcIds: readonly number[]): void {
    if (!this.manifest || typeof fetch !== "function") return;
    const urls = new Set<string>();
    const hitTables = [
      "HT_DEFAULT",
      "HT_SWORD_SLASH",
      "HT_SWORD_SLASH2",
      "HT_SPEAR_HIT",
      "HT_KICK_SLASH",
      "HT_ARROW_HIT",
      "HT_FIRE",
      "HT_FIRE2",
      "HT_POLE_BRANDISH_WEAK",
      "HT_POLE_BRANDISH_STRONG",
    ];
    for (const ht of hitTables) {
      const tbl = this.manifest.damage_sound_table[ht];
      if (!tbl) continue;
      for (const htd of ["HTD_MEAT", "HTD_WOOD", "HTD_METAL", "HTD_STONE", "HTD_DEFAULT"]) {
        const rel = tbl[htd];
        if (rel) urls.add(`${this.assetBase}/${rel}`);
      }
    }
    if (this.manifest.common_sfx?.crit) {
      urls.add(`${this.assetBase}/${this.manifest.common_sfx.crit}`);
    }
    for (const id of npcIds) {
      const entry = this.manifest.mob_sfx_by_id[String(id)];
      if (!entry) continue;
      for (const rel of [...entry.intro.slice(0, 1), ...entry.die.slice(0, 1), ...entry.hurt.slice(0, 1)]) {
        urls.add(`${this.assetBase}/${rel}`);
      }
    }
    // Decode sequentially in small batches of 4 so pre-warming never stalls main-thread frame pacing
    const queue = Array.from(urls).filter((u) => !this.bufferCache.has(u) && !this.failedUrls.has(u));
    const runWorker = async () => {
      while (queue.length > 0) {
        const next = queue.shift();
        if (next) await this.loadBuffer(next);
      }
    };
    const concurrency = Math.min(4, queue.length);
    for (let i = 0; i < concurrency; i++) {
      void runWorker();
    }
  }

  private playRelativePath(relPath: string, gainScale: number, cooldownMs: number): boolean {
    if (this.muted || this.volume <= 0.001) return false;
    const url = `${this.assetBase}/${relPath.replace(/^\/+/, "")}`;
    if (this.failedUrls.has(url)) return false;

    const now = typeof performance !== "undefined" ? performance.now() : Date.now();
    const prev = this.lastPlayedAt.get(url) ?? -Infinity;
    if (now - prev < cooldownMs) return false;
    this.lastPlayedAt.set(url, now);

    const ctx = this.getOrCreateAudioContext();
    if (!ctx) return false;
    if (this.activeVoices >= MAX_CONCURRENT_VOICES) return false;

    if (ctx.state === "suspended") {
      void ctx.resume().catch(() => undefined);
    }

    const cached = this.bufferCache.get(url);
    if (cached) {
      this.playBuffer(ctx, cached, gainScale);
      return true;
    }

    // Async decode and play on first hit; subsequent hits are 0ms instant from bufferCache
    void this.loadBuffer(url).then((buf) => {
      if (!buf || this.muted || this.activeVoices >= MAX_CONCURRENT_VOICES) return;
      this.playBuffer(ctx, buf, gainScale);
    });
    return true;
  }

  private playBuffer(ctx: AudioContext, buf: AudioBuffer, gainScale: number): void {
    try {
      const src = ctx.createBufferSource();
      const gain = ctx.createGain();
      src.buffer = buf;
      gain.gain.value = Math.max(0, Math.min(1, this.volume * gainScale));
      src.connect(gain);
      gain.connect(ctx.destination);
      this.activeVoices += 1;
      src.onended = () => {
        this.activeVoices = Math.max(0, this.activeVoices - 1);
      };
      src.start(0);
    } catch {
      this.activeVoices = Math.max(0, this.activeVoices - 1);
    }
  }

  private loadBuffer(url: string): Promise<AudioBuffer | null> {
    const cached = this.bufferCache.get(url);
    if (cached) return Promise.resolve(cached);
    if (this.failedUrls.has(url)) return Promise.resolve(null);
    const pending = this.inflightDecodes.get(url);
    if (pending) return pending;

    const ctx = this.getOrCreateAudioContext();
    if (!ctx || typeof fetch !== "function") return Promise.resolve(null);

    const task = fetch(url)
      .then((res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return res.arrayBuffer();
      })
      .then((ab) => ctx.decodeAudioData(ab))
      .then((decoded) => {
        if (this.bufferCache.size >= MAX_CACHED_BUFFERS) {
          const oldestKey = this.bufferCache.keys().next().value;
          if (oldestKey) this.bufferCache.delete(oldestKey);
        }
        this.bufferCache.set(url, decoded);
        return decoded;
      })
      .catch(() => {
        this.failedUrls.add(url);
        return null;
      })
      .finally(() => {
        this.inflightDecodes.delete(url);
      });

    this.inflightDecodes.set(url, task);
    return task;
  }

  private getOrCreateAudioContext(): AudioContext | null {
    if (this.audioCtx) return this.audioCtx;
    if (typeof window === "undefined") return null;
    const Ctx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctx) return null;
    try {
      this.audioCtx = new Ctx();
      return this.audioCtx;
    } catch {
      return null;
    }
  }
}
