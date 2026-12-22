/**
 * Open/Closed Dungeon Factory Registry (`dungeonFactory.ts`).
 *
 * Resolves any of the 49 singular-difficulty Elsword dungeons (or newly added custom
 * dungeons / slug overrides) to its concrete `IDungeonHandler`, calibrates singular
 * difficulty mechanics, and instantiates a readiness-hardened `DungeonRuntimeController`.
 */
import type { DungeonDef, DungeonIndexEntry, DungeonMobTemplate } from "../types.ts";
import { DungeonRuntimeController } from "../dungeonRuntime.ts";
import { createBuiltinDungeonHandlers, RubenDungeonHandler } from "./regionDungeonHandlers.ts";
import type {
  DungeonBuiltInstance,
  DungeonFactoryBuildOptions,
  DungeonMechanicsProfile,
  IDungeonHandler,
} from "./types.ts";

export class DungeonFactory {
  private readonly handlers: IDungeonHandler[] = [];
  private readonly slugOverrides = new Map<string, IDungeonHandler>();
  private readonly fallbackHandler: IDungeonHandler = new RubenDungeonHandler();

  constructor(initialHandlers: readonly IDungeonHandler[] = createBuiltinDungeonHandlers()) {
    for (const h of initialHandlers) {
      this.registerHandler(h);
    }
  }

  /** Registers a new dungeon handler (Open/Closed: zero edits to core resolution logic). */
  public registerHandler(handler: IDungeonHandler): this {
    const existingIdx = this.handlers.findIndex((h) => h.id === handler.id);
    if (existingIdx >= 0) {
      this.handlers[existingIdx] = handler;
    } else {
      this.handlers.push(handler);
    }
    this.handlers.sort((a, b) => b.priority - a.priority);
    return this;
  }

  /** Registers an exact per-dungeon slug override handler (highest precedence). */
  public registerSlugOverride(slug: string, handler: IDungeonHandler): this {
    this.slugOverrides.set(slug, handler);
    return this;
  }

  public getRegisteredHandlerIds(): string[] {
    return this.handlers.map((h) => h.id);
  }

  public resolveHandler(
    target: Pick<DungeonIndexEntry, "slug" | "region" | "category">
  ): IDungeonHandler {
    const override = this.slugOverrides.get(target.slug);
    if (override) return override;
    for (const h of this.handlers) {
      if (h.matches(target)) return h;
    }
    return this.fallbackHandler;
  }

  public resolveProfile(
    target: Pick<DungeonIndexEntry, "slug" | "name" | "region" | "category" | "min_level" | "max_level">
  ): DungeonMechanicsProfile {
    return this.resolveHandler(target).buildProfile(target);
  }

  /** Builds the complete calibrated dungeon plan (handler + mechanics profile + hooks). */
  public buildPlan(
    dungeon: DungeonDef,
    mobTemplates: Record<string, DungeonMobTemplate>
  ): DungeonBuiltInstance {
    const handler = this.resolveHandler(dungeon);
    const profile = handler.buildProfile(dungeon);
    const hooks = handler.createHooks(dungeon);
    return { handler, profile, hooks, dungeon, mobTemplates };
  }

  /** Instantiates a live readiness-hardened `DungeonRuntimeController` configured by its handler. */
  public createRuntime(
    dungeon: DungeonDef,
    mobTemplates: Record<string, DungeonMobTemplate>,
    opts: DungeonFactoryBuildOptions = {}
  ): { runtime: DungeonRuntimeController; plan: DungeonBuiltInstance } {
    const plan = this.buildPlan(dungeon, mobTemplates);
    const runtime = new DungeonRuntimeController({
      dungeon,
      mobTemplates,
      playerMaxHp: opts.playerMaxHp,
      playerAtk: opts.playerAtk,
      seed: opts.seed,
      mechanics: plan.profile,
      hooks: plan.hooks,
    });
    return { runtime, plan };
  }
}

export function createDefaultDungeonFactory(): DungeonFactory {
  return new DungeonFactory(createBuiltinDungeonHandlers());
}
