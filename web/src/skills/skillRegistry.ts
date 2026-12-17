/**
 * Skill Factory & Strict Multi-Hero Handler Registry (`skillRegistry.ts`).
 *
 * ZERO-FALLBACK INVARIANT:
 *   - Basic combo clips (`Combo*`, `Dash*`, `Jump*`) resolve to `BasicComboSkillHandler`.
 *   - Skill clips (`SP*`, `SI_*`, `SK_*`, `BoostPower`) MUST have an explicit registered
 *     handler; an unrecovered or unregistered skill clip returns `null` rather than silently
 *     falling back onto another skill or basic combo FX!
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
import { ClassComboFxFactory } from "./handlers/classComboFxFactory.ts";
import { createElesisHandlers } from "./handlers/elesisHandlers.ts";
import { createEveHandlers } from "./handlers/eveHandlers.ts";
import { ArmageddonBladeSkillHandler, RisingSlashSkillHandler } from "./handlers/knightHandlers.ts";
import { createRavenHandlers } from "./handlers/ravenHandlers.ts";
import { createRecoveredSecondJobHandlers } from "./handlers/recoveredSecondJobHandlers.ts";
import { createRenaHandlers } from "./handlers/renaHandlers.ts";
import {
  FatalFurySkillHandler,
  FlameGeyserSkillHandler,
  MegaSlashSkillHandler,
  UnlimitedBladeSkillHandler,
} from "./handlers/swordmanHandlers.ts";

export type SkillHandlerFactoryFn = () => SkillEffectHandler;

export function isSkillClipName(clipName: string): boolean {
  return (
    clipName.startsWith("SP") ||
    clipName.startsWith("SI_") ||
    clipName.startsWith("SK_") ||
    clipName === "BoostPower"
  );
}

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

  /**
   * Resolves a clip to its exact registered handler.
   * Strictly refuses to fall back to basic-combo FX for any unregistered skill clip (`SP*`/`SI_*`/`SK_*`).
   */
  resolve(clipName: string): SkillEffectHandler | null {
    const exact = this.byClip.get(clipName);
    if (exact) return exact;
    if (isSkillClipName(clipName)) {
      return null;
    }
    return this.fallback;
  }

  hasClip(clipName: string): boolean {
    return this.byClip.has(clipName);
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
    if (h.id.endsWith("_basic_combo") || h.id.endsWith("_base_combo")) {
      reg.setFallback(h);
      reg.register(h);
    } else {
      reg.register(h);
    }
  }
  return reg;
}

const HERO_REGISTRY_BUILDERS: Record<string, () => SkillHandlerRegistry> = {
  aisha: () =>
    buildRegistryFromHandlers([
      ...createAishaHandlers(),
      ...createRecoveredSecondJobHandlers("aisha"),
    ]),
  rena: () =>
    buildRegistryFromHandlers([
      ...createRenaHandlers(),
      ...createRecoveredSecondJobHandlers("rena"),
    ]),
  raven: () =>
    buildRegistryFromHandlers([
      ...createRavenHandlers(),
      ...createRecoveredSecondJobHandlers("raven"),
    ]),
  eve: () =>
    buildRegistryFromHandlers([
      ...createEveHandlers(),
      ...createRecoveredSecondJobHandlers("eve"),
    ]),
  chung: () =>
    buildRegistryFromHandlers([
      ...createChungHandlers(),
      ...createRecoveredSecondJobHandlers("chung"),
    ]),
  ara: () =>
    buildRegistryFromHandlers([
      ...createAraHandlers(),
      ...createRecoveredSecondJobHandlers("ara"),
    ]),
  elesis: () =>
    buildRegistryFromHandlers([
      ...createElesisHandlers(),
      ...createRecoveredSecondJobHandlers("elesis"),
    ]),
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

  /** Creates the canonical Elsword registry (base 8 + Awakening + recovered 1st/2nd-job skills). */
  static createElswordRegistry(): SkillHandlerRegistry {
    const reg = new SkillFactory()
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
    for (const extra of createRecoveredSecondJobHandlers("elsword")) {
      reg.register(extra);
    }
    return reg;
  }

  /** Creates the dedicated real-KOG 3D FX `SkillHandlerRegistry` for any hero + optional 2nd-job class. */
  static createRegistryForHero(characterId: string, secondClassId?: string): SkillHandlerRegistry {
    const normalized = characterId.trim().toLowerCase();
    const builder = HERO_REGISTRY_BUILDERS[normalized];
    let reg: SkillHandlerRegistry;
    if (builder) {
      reg = builder();
    } else if (normalized === "elsword") {
      reg = SkillFactory.createElswordRegistry();
    } else {
      throw new Error(`SkillFactory: unknown hero '${characterId}' (zero Elsword fallback)`);
    }
    if (secondClassId) {
      const classComboHandler = ClassComboFxFactory.createForClass(secondClassId);
      if (classComboHandler && classComboHandler.spec.heroId === normalized) {
        reg.setFallback(classComboHandler);
        reg.register(classComboHandler);
      }
    }
    return reg;
  }

  static listSupportedHeroIds(): string[] {
    return ["elsword", ...Object.keys(HERO_REGISTRY_BUILDERS)];
  }
}
