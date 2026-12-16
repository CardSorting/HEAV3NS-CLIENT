/**
 * Skill Factory & Handler Registry.
 *
 * Eliminates monolithic `if (clip === ...)` dispatch chains by registering cohesive,
 * self-contained `SkillEffectHandler` modules keyed by KOG KAC animation clip name.
 * Adding a new skill or character class only requires authoring a handler module and
 * registering its factory constructor here.
 */
import type { SkillEffectHandler } from "./types";
import {
  AssaultSlashSkillHandler,
  AwakeningSkillHandler,
  BasicComboSkillHandler,
  KickSkillHandler,
} from "./handlers/baseHandlers";
import {
  FatalFurySkillHandler,
  FlameGeyserSkillHandler,
  MegaSlashSkillHandler,
  UnlimitedBladeSkillHandler,
} from "./handlers/swordmanHandlers";
import { ArmageddonBladeSkillHandler, RisingSlashSkillHandler } from "./handlers/knightHandlers";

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
}
