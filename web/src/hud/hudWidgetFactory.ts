/**
 * Modular Elsword HUD Widget Factory (`HudWidgetFactory`).
 *
 * Breaks the former monolithic `ElswordHud` into 9 independently registered,
 * swappable widgets coordinated through a typed `HudEventBus`:
 *   statusPlate, quickSlotBar, skillHotbar, comboCounter,
 *   cutinBanner, minimap, chatBox, questLog, windowManager.
 */
import type { HudWidget, HudWidgetCreator, HudWidgetId } from "./types.ts";
import { ComboCounterWidget, CutinWidget, MinimapWidget } from "./widgets/combatOverlayWidgets.ts";
import { QuickSlotWidget, SkillHotbarWidget } from "./widgets/hotbarWidgets.ts";
import { StatusPlateWidget } from "./widgets/statusPlateWidget.ts";
import { ChatWidget, QuestLogWidget, WindowManagerWidget } from "./widgets/utilityWidgets.ts";

export const DEFAULT_HUD_WIDGET_ORDER: readonly HudWidgetId[] = [
  "statusPlate",
  "quickSlotBar",
  "skillHotbar",
  "comboCounter",
  "cutinBanner",
  "minimap",
  "chatBox",
  "questLog",
  "windowManager",
] as const;

export class HudWidgetFactory {
  private readonly creators = new Map<string, HudWidgetCreator>();

  constructor(registerDefaults = true) {
    if (registerDefaults) {
      this.registerDefaultWidgets();
    }
  }

  private registerDefaultWidgets(): void {
    this.register("statusPlate", () => new StatusPlateWidget())
      .register("quickSlotBar", () => new QuickSlotWidget())
      .register("skillHotbar", () => new SkillHotbarWidget())
      .register("comboCounter", () => new ComboCounterWidget())
      .register("cutinBanner", () => new CutinWidget())
      .register("minimap", () => new MinimapWidget())
      .register("chatBox", () => new ChatWidget())
      .register("questLog", () => new QuestLogWidget())
      .register("windowManager", () => new WindowManagerWidget());
  }

  public register(id: HudWidgetId | string, creator: HudWidgetCreator): this {
    this.creators.set(id, creator);
    return this;
  }

  public unregister(id: HudWidgetId | string): boolean {
    return this.creators.delete(id);
  }

  public has(id: HudWidgetId | string): boolean {
    return this.creators.has(id);
  }

  public getRegisteredIds(): string[] {
    return Array.from(this.creators.keys());
  }

  public create(id: HudWidgetId | string): HudWidget {
    const creator = this.creators.get(id);
    if (!creator) {
      throw new Error(`HudWidgetFactory: unknown HUD widget '${id}'`);
    }
    return creator();
  }

  public createAll(ids?: readonly (HudWidgetId | string)[]): {
    ordered: HudWidget[];
    byId: Map<string, HudWidget>;
  } {
    const targetIds = ids ?? this.getRegisteredIds();
    const ordered: HudWidget[] = [];
    const byId = new Map<string, HudWidget>();
    for (const id of targetIds) {
      if (byId.has(id)) continue;
      const widget = this.create(id);
      ordered.push(widget);
      byId.set(id, widget);
    }
    return { ordered, byId };
  }
}

export function createDefaultHudWidgetFactory(): HudWidgetFactory {
  return new HudWidgetFactory(true);
}
