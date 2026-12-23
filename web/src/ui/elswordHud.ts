/**
 * Authentic Elsword PvP In-Game HUD Facade (`ElswordHud`).
 *
 * Composes 7 independent PvP HUD widgets instantiated via `HudWidgetFactory` and
 * decoupled through `HudEventBus` (QuickSlots & QuestLog removed):
 *   statusPlate, skillHotbar, comboCounter,
 *   cutinBanner, minimap, chatBox, windowManager.
 */
import type { CashShopDeliveredBagItem } from "../cashshop/types.ts";
import { getClassDisplayName } from "../branding/brandIdentity.ts";
import type { CharacterRuntimeProfile } from "../characters/types.ts";
import { HudEventBus } from "../hud/hudEventBus.ts";
import { createDefaultHudWidgetFactory, type HudWidgetFactory } from "../hud/hudWidgetFactory.ts";
import type {
  ChatCategory,
  HudCallbacks,
  HudContext,
  HudWidget,
  HudWidgetId,
} from "../hud/types.ts";
import type { CutinWidget, MinimapWidget } from "../hud/widgets/combatOverlayWidgets.ts";
import type { SkillHotbarWidget } from "../hud/widgets/hotbarWidgets.ts";
import type { StatusPlateWidget } from "../hud/widgets/statusPlateWidget.ts";
import type { WindowManagerWidget } from "../hud/widgets/utilityWidgets.ts";
import type { ComputedCharacterStats, ConsumeMutationResult } from "../inventory/types.ts";
import type { PlayerPose, UnitSummary } from "../wasm/coreBridge.ts";
import type { InventoryController } from "./inventoryUi.ts";
import type { EquippedSlotInfo } from "./skillTreeUi.ts";

export type { HudCallbacks } from "../hud/types.ts";

export class ElswordHud {
  public readonly bus = new HudEventBus();
  public readonly factory: HudWidgetFactory;

  private readonly widgets: HudWidget[];
  private readonly widgetById: Map<string, HudWidget>;
  private inventory: InventoryController | null = null;

  constructor(cb: HudCallbacks, factory: HudWidgetFactory = createDefaultHudWidgetFactory()) {
    this.factory = factory;
    const { ordered, byId } = this.factory.createAll();
    this.widgets = ordered;
    this.widgetById = byId;

    const ctx: HudContext = {
      callbacks: cb,
      bus: this.bus,
      getInventory: () => this.inventory,
    };
    for (const widget of this.widgets) {
      widget.mount(ctx);
    }
  }

  public getWidget<T extends HudWidget = HudWidget>(id: HudWidgetId | string): T | undefined {
    return this.widgetById.get(id) as T | undefined;
  }

  public getWidgetIds(): string[] {
    return this.widgets.map((w) => w.id);
  }

  public attachInventory(inv: InventoryController): void {
    this.inventory = inv;
    this.applyCharacterStats(inv.state.computeStats());
  }

  public applyCharacterStats(stats: ComputedCharacterStats): void {
    this.bus.emit("stats:changed", { stats });
  }

  public applyConsumableResult(result: ConsumeMutationResult): void {
    this.bus.emit("consumable:used", { result });
  }

  /** Authoritatively updates Player HP in StatusPlateWidget so Arena combat damage persists across HUD frames. */
  public setPlayerHp(curHp: number, maxHp?: number): void {
    this.getWidget<StatusPlateWidget>("statusPlate")?.setArenaHp(curHp, maxHp);
  }

  public getPlayerHp(): { curHp: number; maxHp: number } {
    return this.getWidget<StatusPlateWidget>("statusPlate")?.getArenaHp() ?? { curHp: 11250, maxHp: 11250 };
  }

  public syncSkillBarDisplay(activeBar: "A" | "B"): void {
    this.getWidget<SkillHotbarWidget>("skillHotbar")?.syncSkillBarDisplay(activeBar);
  }

  public setCombatActionsEnabled(enabled: boolean, classTitle = ""): void {
    this.getWidget<SkillHotbarWidget>("skillHotbar")?.setCombatActionsEnabled(enabled, classTitle);
    this.getWidget<WindowManagerWidget>("windowManager")?.setWindowDisabled("win-skill", !enabled);
    if (typeof document !== "undefined") {
      document.body.classList.toggle("char-visual-only", !enabled);
    }
  }

  public setPvpAccessEnabled(enabled: boolean): void {
    this.getWidget<WindowManagerWidget>("windowManager")?.setWindowDisabled("win-pvp", !enabled);
    if (typeof document !== "undefined") {
      document.body.classList.toggle("char-no-pvp", !enabled);
      const mobBtn = document.getElementById("mob-btn-pvp");
      if (mobBtn) mobBtn.hidden = !enabled;
      document
        .querySelectorAll<HTMLElement>('[data-mob-win="win-pvp"], .mob-dock-pvp')
        .forEach((el) => {
          el.hidden = !enabled;
        });
    }
  }

  public applyEquippedSlots(slots: EquippedSlotInfo[]): void {
    this.getWidget<SkillHotbarWidget>("skillHotbar")?.applyEquippedSlots(slots);
    this.getWidget<CutinWidget>("cutinBanner")?.applyEquippedSlots(slots);
  }

  /** Delivers claimed Cash Shop items directly into the player's live Item Bag. */
  public addPurchasedBagItems(delivered: CashShopDeliveredBagItem[]): void {
    this.inventory?.addDeliveredItems(delivered);
  }

  public toggleWindow(id: string): void {
    this.getWidget<WindowManagerWidget>("windowManager")?.toggleWindow(id);
  }

  public setAllWindowsLocked(locked: boolean): void {
    this.getWidget<WindowManagerWidget>("windowManager")?.setAllWindowsLocked(locked);
  }

  public isAllWindowsLocked(): boolean {
    return this.getWidget<WindowManagerWidget>("windowManager")?.isAllWindowsLocked() ?? false;
  }

  public getOpenWindowId(): string | null {
    return this.getWidget<WindowManagerWidget>("windowManager")?.getOpenWindowId() ?? null;
  }

  public isWindowOpen(id: string): boolean {
    return this.getWidget<WindowManagerWidget>("windowManager")?.isWindowOpen(id) ?? false;
  }

  public hasSparringOverlay(): boolean {
    const wm = this.getWidget<WindowManagerWidget>("windowManager");
    return Boolean(wm && wm.getBaseWindowId() === "win-sparring" && wm.getOverlayWindowId() !== null);
  }

  public closeTopWindow(): void {
    this.getWidget<WindowManagerWidget>("windowManager")?.closeTopWindow();
  }

  public setMinimapWorld(
    minX: number,
    maxX: number,
    minimapUrl?: string,
    worldName?: string
  ): void {
    this.getWidget<MinimapWidget>("minimap")?.setWorldBounds(minX, maxX, minimapUrl, worldName);
  }

  public closeWindows(immediate = false): void {
    this.getWidget<WindowManagerWidget>("windowManager")?.closeWindows(immediate);
  }

  public setUnitInfo(unit: UnitSummary): void {
    this.bus.emit("unit:selected", { unit });
    this.inventory?.setEd(unit.ed);
  }

  public applyCharacterProfile(
    profile: CharacterRuntimeProfile,
    nickname: string,
    classTitle: string,
    level: number,
    cutinOverrideUrl?: string
  ): void {
    this.getWidget<StatusPlateWidget>("statusPlate")?.applyCharacterProfile(
      profile,
      nickname,
      classTitle,
      level
    );
    const cutinWidget = this.getWidget<CutinWidget>("cutinBanner");
    if (cutinWidget) {
      cutinWidget.applyCharacterProfile(
        cutinOverrideUrl
          ? {
              ...profile,
              meshes: { ...profile.meshes, cutinUrl: cutinOverrideUrl },
            }
          : profile
      );
    }
    this.getWidget<SkillHotbarWidget>("skillHotbar")?.setClipDisplayNames(
      profile.skills.clipToDisplayName
    );
    const stTitle = typeof document !== "undefined" ? document.getElementById("skill-tree-title") : null;
    if (stTitle) {
      stTitle.textContent = `Skill Tree — ${getClassDisplayName(classTitle)} · Lv.${level} (K)`;
    }
  }

  public appendChat(
    line: string,
    category: ChatCategory = "system",
    options?: { isSelf?: boolean; replyTo?: string }
  ): void {
    this.bus.emit("chat:append", {
      line,
      category,
      isSelf: options?.isSelf,
      replyTo: options?.replyTo,
    });
  }

  public prefillWhisper(targetNickname: string): void {
    this.getWidget<import("../hud/widgets/utilityWidgets.ts").ChatWidget>("chatBox")?.prefillWhisper(
      targetNickname
    );
  }

  public clearChat(): void {
    this.getWidget<import("../hud/widgets/utilityWidgets.ts").ChatWidget>("chatBox")?.clearChat();
  }

  public setChatOpen(open: boolean): boolean {
    return this.getWidget<import("../hud/widgets/utilityWidgets.ts").ChatWidget>("chatBox")?.setOpen(open) ?? false;
  }

  public toggleChat(): boolean {
    return this.getWidget<import("../hud/widgets/utilityWidgets.ts").ChatWidget>("chatBox")?.toggleOpen() ?? false;
  }

  public syncHeadBubble(anchor: { x: number; headY: number; visible: boolean }, dt: number): void {
    this.getWidget<import("../hud/widgets/utilityWidgets.ts").ChatWidget>("chatBox")?.syncHeadBubble(anchor, dt);
  }

  public setChatQuickHandlers(handlers: {
    onQuickSay: (text: string) => void;
    onQuickCmd: (cmd: string) => void;
  }): void {
    this.getWidget<import("../hud/widgets/utilityWidgets.ts").ChatWidget>("chatBox")?.setQuickHandlers(handlers);
  }

  public stopSpeechToText(): void {
    this.getWidget<import("../hud/widgets/utilityWidgets.ts").ChatWidget>("chatBox")?.stopSpeech();
  }

  public update(pose: PlayerPose, dt: number): void {
    for (const widget of this.widgets) {
      widget.update?.(pose, dt);
    }
  }

  public dispose(): void {
    for (const widget of this.widgets) {
      widget.dispose?.();
    }
    this.bus.clear();
  }
}
