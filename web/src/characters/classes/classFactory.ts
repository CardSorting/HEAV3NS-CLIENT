/**
 * Dedicated 2nd-Job Class Factory (`ClassFactory`).
 *
 * Cleanly separates 2nd-job class identity, pedagogy metadata, and strict skill recovery
 * boundaries from base Hero definitions (`CharacterFactory`) and FX handlers (`SkillFactory`).
 */
import type { LobbyManifest, LobbySecondClassSpec } from "../../lobby/types.ts";
import type { SkillTreeManifest, SkillTreePath } from "../../skills/types.ts";
import type { SecondClassRuntimeProfile } from "./types.ts";

export class ClassFactory {
  private readonly pathsById = new Map<string, SkillTreePath>();
  private readonly lobbySpecById = new Map<string, LobbySecondClassSpec>();
  private readonly cache = new Map<string, SecondClassRuntimeProfile>();
  private skillManifest: SkillTreeManifest | null = null;
  private baseUrl = "/staging/assets";

  public loadManifests(
    skillManifest: SkillTreeManifest,
    lobbyManifest?: LobbyManifest | null,
    baseUrl = "/staging/assets"
  ): this {
    this.skillManifest = skillManifest;
    this.baseUrl = baseUrl;
    this.pathsById.clear();
    this.lobbySpecById.clear();
    this.cache.clear();

    for (const p of skillManifest.paths) {
      this.pathsById.set(p.id, p);
    }
    if (lobbyManifest) {
      for (const ch of lobbyManifest.characters) {
        for (const sc of ch.secondClasses ?? []) {
          this.lobbySpecById.set(sc.id, sc);
        }
      }
    }
    return this;
  }

  public has(classId: string): boolean {
    return this.pathsById.has(classId);
  }

  public getRegisteredClassIds(): string[] {
    return Array.from(this.pathsById.keys());
  }

  public create(classId: string): SecondClassRuntimeProfile {
    const cached = this.cache.get(classId);
    if (cached) return cached;

    const path = this.pathsById.get(classId);
    if (!path || !this.skillManifest) {
      throw new Error(`ClassFactory: unknown 2nd-job class '${classId}'`);
    }
    const sc = this.lobbySpecById.get(classId) ?? null;

    const recovered: number[] = [];
    const unrecovered: number[] = [];
    for (const sid of path.skill_ids) {
      const sk = this.skillManifest.skills[String(sid)];
      if (sk && sk.recovery_status === "recovered" && sk.recovered_clip) {
        recovered.push(sid);
      } else {
        unrecovered.push(sid);
      }
    }

    const profile: SecondClassRuntimeProfile = {
      id: path.id,
      characterId: path.character_id,
      unitClass: sc?.unitClass ?? 100,
      unitClassKey: path.unit_class,
      title: path.title,
      shortCode: sc?.shortCode ?? path.title.slice(0, 2).toUpperCase(),
      archetype: path.archetype,
      accentHex: path.accent,
      cutinUrl: `${this.baseUrl}/${path.cutin}`,
      allSkillIds: [...path.skill_ids],
      recoveredSkillIds: recovered,
      unrecoveredSkillIds: unrecovered,
      defaultEquippedIds: [...path.default_equipped],
      combos: [...(sc?.combos ?? [])],
      pedagogy: sc,
      rawPath: path,
    };
    this.cache.set(classId, profile);
    return profile;
  }

  public getForHero(characterId: string): SecondClassRuntimeProfile[] {
    const out: SecondClassRuntimeProfile[] = [];
    for (const p of this.pathsById.values()) {
      if (p.character_id === characterId) {
        out.push(this.create(p.id));
      }
    }
    return out;
  }

  public isSkillRecovered(classId: string, skillId: number): boolean {
    if (!this.has(classId)) return false;
    return this.create(classId).recoveredSkillIds.includes(skillId);
  }

  public createAll(): SecondClassRuntimeProfile[] {
    return this.getRegisteredClassIds().map((id) => this.create(id));
  }
}

export function createDefaultClassFactory(): ClassFactory {
  return new ClassFactory();
}
