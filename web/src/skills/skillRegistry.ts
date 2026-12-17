/**
 * Skill Factory & Multi-Hero Handler Registry (`skillRegistry.ts`).
 *
 * Eliminates monolithic `if (clip === ...)` dispatch chains by registering cohesive,
 * self-contained `SkillEffectHandler` modules keyed by KOG KAC animation clip name for
 * ALL 8 El Search Party heroes (`elsword`, `aisha`, `rena`, `raven`, `eve`, `chung`, `ara`, `elesis`).
 */
import type { SkillEffectHandler } from "./types.ts";
import { createAishaHandlers } from "./handlers/aishaHandlers.ts";
import { createAraHandlers } from "./handlers/araHandlers.ts";
import {
  AssaultSlashSkillHandler,
  AwakeningSkillHandler,
  BasicComboSkillHandler,
  KickSkillHandler,
} from "./handlers/baseHandlers.ts";
import { createChungHandlers } from "./handlers/chungHandlers.ts";
import { createElesisHandlers } from "./handlers/elesisHandlers.ts";
import { createEveHandlers } from "./handlers/eveHandlers.ts";
import { ArmageddonBladeSkillHandler, RisingSlashSkillHandler } from "./handlers/knightHandlers.ts";
import { createRavenHandlers } from "./handlers/ravenHandlers.ts";
import { createRenaHandlers } from "./handlers/renaHandlers.ts";
import {
  FatalFurySkillHandler,
  FlameGeyserSkillHandler,
  MegaSlashSkillHandler,
  UnlimitedBladeSkillHandler,
} from "./handlers/swordmanHandlers.ts";

export type SkillHandlerFactoryFn = () => SkillEffectHandler;

export class SkillHandlerRegistry {
  private readonly byClip = new Map<string, SkillEffectHandler>();
  private readonly byId = new Map<string, SkillEffectHandler>();
  private fallback: SkillEffectHandler | null = null;

  register(handler: SkillEffectHandler): this {
    this.byId.set(handler.id, handler);
    for (const clip of handler.clipNames) {
      this.byClip.set(clip, handler);
    }
    return this;
  }

  setFallback(handler: SkillEffectHandler): this {
    this.fallback = handler;
    this.byId.set(handler.id, handler);
    return this;
  }

  resolve(clipName: string): SkillEffectHandler | null {
    return this.byClip.get(clipName) ?? this.fallback;
  }

  getById(id: string): SkillEffectHandler | null {
    return this.byId.get(id) ?? null;
  }

  listRegisteredClips(): string[] {
    return Array.from(this.byClip.keys());
  }

  listRegisteredIds(): string[] {
    return Array.from(this.byId.keys());
  }
}

function buildRegistryFromHandlers(handlers: SkillEffectHandler[]): SkillHandlerRegistry {
  const reg = new SkillHandlerRegistry();
  for (const h of handlers) {
    if (h.id.endsWith("_basic_combo")) {
      reg.setFallback(h);
    } else {
      reg.register(h);
    }
  }
  return reg;
}

const HERO_REGISTRY_BUILDERS: Record<string, () => SkillHandlerRegistry> = {
  aisha: () => buildRegistryFromHandlers(createAishaHandlers()),
  rena: () => buildRegistryFromHandlers(createRenaHandlers()),
  raven: () => buildRegistryFromHandlers(createRavenHandlers()),
  eve: () => buildRegistryFromHandlers(createEveHandlers()),
  chung: () => buildRegistryFromHandlers(createChungHandlers()),
  ara: () => buildRegistryFromHandlers(createAraHandlers()),
  elesis: () => buildRegistryFromHandlers(createElesisHandlers()),
};

export class SkillFactory {
  private readonly constructors = new Map<string, SkillHandlerFactoryFn>();

  registerConstructor(id: string, ctor: SkillHandlerFactoryFn): this {
    this.constructors.set(id, ctor);
    return this;
  }

  create(id: string): SkillEffectHandler {
    const ctor = this.constructors.get(id);
    if (!ctor) {
      throw new Error(`Unknown skill handler id in SkillFactory: ${id}`);
    }
    return ctor();
  }

  buildRegistry(fallbackId?: string): SkillHandlerRegistry {
    const reg = new SkillHandlerRegistry();
    for (const [id, ctor] of this.constructors) {
      const instance = ctor();
      if (id === fallbackId) {
        reg.setFallback(instance);
      } else {
        reg.register(instance);
      }
    }
    return reg;
  }

  /** Creates the canonical Elsword Swordman / Sword Knight / Magic Knight skill registry. */
  static createElswordRegistry(): SkillHandlerRegistry {
    return new SkillFactory()
      .registerConstructor("mega_slash", () => new MegaSlashSkillHandler())
      .registerConstructor("assault_slash", () => new AssaultSlashSkillHandler())
      .registerConstructor("flame_geyser", () => new FlameGeyserSkillHandler())
      .registerConstructor("unlimited_blade", () => new UnlimitedBladeSkillHandler())
      .registerConstructor("kick", () => new KickSkillHandler())
      .registerConstructor("fatal_fury", () => new FatalFurySkillHandler())
      .registerConstructor("armageddon_blade", () => new ArmageddonBladeSkillHandler())
      .registerConstructor("rising_slash", () => new RisingSlashSkillHandler())
      .registerConstructor("awakening", () => new AwakeningSkillHandler())
      .registerConstructor("basic_combo", () => new BasicComboSkillHandler())
      .buildRegistry("basic_combo");
  }

  /** Creates the dedicated real-KOG 3D FX `SkillHandlerRegistry` for any of the 8 playable heroes. */
  static createRegistryForHero(characterId: string): SkillHandlerRegistry {
    const normalized = characterId.trim().toLowerCase();
    const builder = HERO_REGISTRY_BUILDERS[normalized];
    return builder ? builder() : SkillFactory.createElswordRegistry();
  }

  static listSupportedHeroIds(): string[] {
    return ["elsword", ...Object.keys(HERO_REGISTRY_BUILDERS)];
  }
}
