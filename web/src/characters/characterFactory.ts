/**
 * Modular Character Factory (`CharacterFactory`).
 *
 * Single source of truth that registers all playable hero modules and hydrates
 * complete `CharacterRuntimeProfile` objects (meshes, field/lobby GLBs, 8-slot skills,
 * KOM icons, KOM voicelines, FX policy, and runtime capabilities) from `lobby_manifest.json`.
 */
import type { LobbyCharacterTemplate, LobbyManifest } from "../lobby/types.ts";
import { buildCharacterRuntimeProfile } from "./baseCharacter.ts";
import { DEFAULT_CHARACTER_MODULES } from "./characterModules.ts";
import type {
  CharacterModuleSpec,
  CharacterProfileBuilder,
  CharacterRuntimeProfile,
} from "./types.ts";

const FALLBACK_SPEC: CharacterModuleSpec = {
  id: "custom",
  archetype: "swordsman",
  defaultClassTitle: "Adventurer",
  weaponAttachBone: "Dummy1_Rhand",
  fxMode: "hero-accent-burst",
  useElswordAudioTimeline: false,
  supportsGearManifestSwap: false,
  supportsSkillTreeCustomEquip: false,
  supportsArmageddonBuff: false,
  hasCustomCutinByClip: false,
};

export class CharacterFactory {
  private readonly builders = new Map<string, CharacterProfileBuilder>();
  private readonly specs = new Map<string, CharacterModuleSpec>();
  private readonly templates = new Map<string, LobbyCharacterTemplate>();
  private readonly profileCache = new Map<string, CharacterRuntimeProfile>();
  private baseUrl = "/staging/assets";

  constructor(registerDefaults = true) {
    if (registerDefaults) {
      for (const spec of DEFAULT_CHARACTER_MODULES) {
        this.registerModule(spec);
      }
    }
  }

  public registerModule(spec: CharacterModuleSpec): this {
    this.specs.set(spec.id, spec);
    this.builders.set(spec.id, (tpl, baseUrl) => buildCharacterRuntimeProfile(spec, tpl, baseUrl));
    this.profileCache.delete(spec.id);
    return this;
  }

  public registerBuilder(id: string, builder: CharacterProfileBuilder): this {
    this.builders.set(id, builder);
    this.profileCache.delete(id);
    return this;
  }

  public getRegisteredIds(): string[] {
    return Array.from(this.builders.keys());
  }

  public getModuleSpec(id: string): CharacterModuleSpec | undefined {
    return this.specs.get(id);
  }

  /** Hydrates the factory with the live KOM `lobby_manifest.json` roster. */
  public loadManifest(manifest: LobbyManifest, baseUrl = "/staging/assets"): this {
    this.baseUrl = baseUrl;
    this.templates.clear();
    this.profileCache.clear();
    for (const tpl of manifest.characters) {
      this.templates.set(tpl.id, tpl);
    }
    return this;
  }

  public hasTemplate(id: string): boolean {
    return this.templates.has(id);
  }

  /** Returns a hydrated, cached `CharacterRuntimeProfile` for any registered character ID. */
  public create(id: string): CharacterRuntimeProfile {
    const cached = this.profileCache.get(id);
    if (cached) return cached;

    const tpl = this.templates.get(id);
    if (!tpl) {
      throw new Error(`CharacterFactory: no manifest template loaded for '${id}'`);
    }
    const builder =
      this.builders.get(id) ??
      ((t: LobbyCharacterTemplate, url: string) =>
        buildCharacterRuntimeProfile({ ...FALLBACK_SPEC, id: t.id, defaultClassTitle: t.title }, t, url));
    const profile = builder(tpl, this.baseUrl);
    this.profileCache.set(id, profile);
    return profile;
  }

  /** Builds all hydrated character profiles in manifest order. */
  public createAll(): CharacterRuntimeProfile[] {
    const out: CharacterRuntimeProfile[] = [];
    for (const id of this.templates.keys()) {
      out.push(this.create(id));
    }
    return out;
  }
}

export function createDefaultCharacterFactory(): CharacterFactory {
  return new CharacterFactory(true);
}
