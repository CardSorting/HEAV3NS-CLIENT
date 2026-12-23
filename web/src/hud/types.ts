/**
 * Shared types & contracts for the modular Factory-Pattern Elsword HUD (`web/src/hud/`).
 */
import type { ComputedCharacterStats, ConsumeMutationResult } from "../inventory/types.ts";
import type { InventoryController } from "../ui/inventoryUi.ts";
import type { PlayerPose, UnitSummary } from "../wasm/coreBridge.ts";

export type HudWidgetId =
  | "statusPlate"
  | "skillHotbar"
  | "comboCounter"
  | "cutinBanner"
  | "minimap"
  | "chatBox"
  | "windowManager";

export type ChatCategory = "normal" | "system" | "combat" | "guild" | "whisper" | "presence";

export interface ChatAppendOptions {
  isSelf?: boolean;
  replyTo?: string;
}

export interface HudCallbacks {
  onSkill: (slot: number) => void;
  onAwake: () => void;
  onSwapSkillBar: () => void;
  onRefillMp: () => void;
  onMpDelta: (delta: number) => void;
  onToggleRail: () => void;
  onWindowChange?: (openWindowId: string | null) => void;
}

export interface HudEventMap {
  "chat:append": {
    line: string;
    category: ChatCategory;
    isSelf?: boolean;
    replyTo?: string;
  };
  "combo:updated": { chain: number };
  "skill:specialActive": { clip: string; actionName: string };
  "awakening:active": undefined;
  "combat:walked": undefined;
  "combat:wosUpdated": { isDestruction: boolean; balance: number };
  "consumable:used": { result: ConsumeMutationResult };
  "stats:changed": { stats: ComputedCharacterStats };
  "unit:selected": { unit: UnitSummary };
  "window:changed": { openWindowId: string | null };
  "pos:updated": { x: number; y: number; z: number; lineIndex: number };
}

export interface HudEventBusLike {
  on<K extends keyof HudEventMap>(
    event: K,
    handler: (payload: HudEventMap[K]) => void
  ): () => void;
  emit<K extends keyof HudEventMap>(event: K, payload: HudEventMap[K]): void;
  clear(): void;
}

export interface HudContext {
  readonly callbacks: HudCallbacks;
  readonly bus: HudEventBusLike;
  getInventory(): InventoryController | null;
}

export interface HudWidget {
  readonly id: HudWidgetId | string;
  mount(ctx: HudContext): void;
  update?(pose: PlayerPose, dt: number): void;
  dispose?(): void;
}

export type HudWidgetCreator = () => HudWidget;
