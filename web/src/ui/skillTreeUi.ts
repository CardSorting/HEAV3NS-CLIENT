/**
 * Unified Slot-First PvP Skill Deck Controller (`SkillTreeController`).
 *
 * Uses ONE renderer (`renderUnifiedSkillDeckDom`) identically across Desktop & Mobile —
 * strictly scoped to the player's currently active character & 2nd-job class, with
 * large clear icons, plain-English action summaries, and zero SP bureaucracy.
 */
import {
  HUD_SLOT_KEYS,
  SkillTreeState,
  type SkillDeckFilter,
  type SkillTreeStateSummary,
} from "../skills/skillTreeState.ts";
import type { EquippedSlotInfo, SkillTreeManifest } from "../skills/types.ts";
import { renderUnifiedSkillDeckDom } from "../skills/unifiedSkillDeckRenderer.ts";

export type { EquippedSlotInfo, SkillTreeManifest } from "../skills/types.ts";

export interface SkillTreeCallbacks {
  onEquipChanged: (slots: EquippedSlotInfo[]) => void;
  onLog: (msg: string) => void;
  onClose?: () => void;
}

export class SkillTreeController {
  private readonly mountEl: HTMLElement;
  private readonly cb: SkillTreeCallbacks;
  private state: SkillTreeState | null = null;
  private loadPromise: Promise<SkillTreeManifest> | null = null;
  private mobilePreviewOpen = false;

  constructor(mountEl: HTMLElement, cb: SkillTreeCallbacks) {
    this.mountEl = mountEl;
    this.cb = cb;
  }

  public syncLayoutMode(): void {
    // Unified responsive layout adapts via CSS without swapping renderers.
  }

  public isLoaded(): boolean {
    return this.state !== null;
  }

  public async load(
    baseUrl = "/staging/assets",
    initialCharacterId?: string,
    initialSecondClassId?: string
  ): Promise<SkillTreeManifest> {
    if (this.state) return this.state.manifest;
    if (this.loadPromise) return this.loadPromise;
    this.loadPromise = (async () => {
      try {
        const resp = await fetch(`${baseUrl}/skill_tree_manifest.json`);
        if (!resp.ok) {
          throw new Error(`Failed to fetch skill_tree_manifest.json (${resp.status})`);
        }
        const manifest = (await resp.json()) as SkillTreeManifest;
        this.state = new SkillTreeState(
          manifest,
          baseUrl,
          initialCharacterId,
          initialSecondClassId
        );
        this.mobilePreviewOpen = false;
        this.render();
        this.cb.onEquipChanged(this.state.buildEquipSnapshot());
        return manifest;
      } catch (err) {
        this.loadPromise = null;
        throw err;
      }
    })();
    return this.loadPromise;
  }

  public getManifest(): SkillTreeManifest | null {
    return this.state?.manifest ?? null;
  }

  public getStateSummary(): SkillTreeStateSummary | null {
    return this.state?.getSummary() ?? null;
  }

  /** Strictly scopes the Skill Deck to the active character & 2nd-job class and emits its live 8-slot loadout. */
  public setActiveClass(characterId: string, secondClassId?: string): EquippedSlotInfo[] {
    if (!this.state) return [];
    this.state.setActiveClass(characterId, secondClassId);
    this.mobilePreviewOpen = false;
    this.render();
    const snapshot = this.state.buildEquipSnapshot();
    this.cb.onEquipChanged(snapshot);
    return snapshot;
  }

  public getActiveEquipSnapshot(): EquippedSlotInfo[] {
    return this.state?.buildEquipSnapshot() ?? [];
  }

  public render(): void {
    const st = this.state;
    if (!st) return;

    renderUnifiedSkillDeckDom(this.mountEl, st, this.mobilePreviewOpen, {
      onSelectTargetSlot: (slotIdx) => {
        if (st.selectTargetSlot(slotIdx)) {
          this.render();
        }
      },
      onSelectSkill: (skillId) => {
        if (st.selectSkill(skillId)) {
          this.mobilePreviewOpen = true;
          this.render();
        }
      },
      onSetFilter: (filter: SkillDeckFilter) => {
        st.setFilter(filter);
        this.render();
      },
      onEquipSlot: (skillId, hudSlotIdx) => {
        const res = st.equipSkillToSlot(skillId, hudSlotIdx);
        if (res.ok && res.skill) {
          this.cb.onLog(
            `[SKILL] Equipped ${res.skill.name} to Slot [${HUD_SLOT_KEYS[hudSlotIdx]}]` +
              (res.replacedSkill ? ` (swapped ${res.replacedSkill.name})` : "")
          );
          this.mobilePreviewOpen = false;
          this.render();
          this.cb.onEquipChanged(st.buildEquipSnapshot());
        } else if (res.reason) {
          this.cb.onLog(`[SKILL] ${res.reason}`);
        }
      },
      onResetDefault: () => {
        if (st.resetLoadoutToDefault()) {
          const path = st.getActivePath();
          this.mobilePreviewOpen = false;
          this.cb.onLog(`[SKILL] Restored default ${path?.title ?? "PvP"} 8-skill loadout.`);
          this.render();
          this.cb.onEquipChanged(st.buildEquipSnapshot());
        }
      },
      onCloseSheet: () => {
        this.mobilePreviewOpen = false;
        this.render();
      },
      onCloseModal: () => {
        this.mobilePreviewOpen = false;
        this.cb.onClose?.();
      },
    });
  }
}
