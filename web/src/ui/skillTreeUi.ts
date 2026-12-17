/**
 * Adaptive Skill Tree UI Facade (`SkillTreeController`).
 *
 * Composes the pure `SkillTreeState` store (`web/src/skills/skillTreeState.ts`) with:
 *   - Desktop (> 1024px): Authentic KOG Season-2 PC renderer (`skillTreeRenderer.ts`)
 *   - Mobile (`body.mobile-ui` / touch / compact): Dedicated Mobile-First renderer (`mobileSkillTreeRenderer.ts`)
 *
 * Switches cleanly and synchronously on resize or touch-mode toggle with zero state loss.
 */
import type { MobileTreeFilter } from "../skills/mobileSkillTreeModel";
import {
  renderMobileSkillTreeDom,
  type MobileSkillTreeUiState,
} from "../skills/mobileSkillTreeRenderer";
import { renderSkillTreeDom, type SkillTreeDomActions } from "../skills/skillTreeRenderer";
import { HUD_SLOT_KEYS, SkillTreeState, type SkillTreeStateSummary } from "../skills/skillTreeState";
import type { EquippedSlotInfo, SkillTreeManifest } from "../skills/types";

export type { EquippedSlotInfo, SkillTreeManifest } from "../skills/types";

export interface SkillTreeCallbacks {
  onEquipChanged: (slots: EquippedSlotInfo[]) => void;
  onLog: (msg: string) => void;
  onClose?: () => void;
}

export class SkillTreeController {
  private readonly mountEl: HTMLElement;
  private readonly cb: SkillTreeCallbacks;
  private state: SkillTreeState | null = null;
  private lastRenderedMobile: boolean | null = null;
  private mobileUiState: MobileSkillTreeUiState = {
    filter: "all",
    inspectorSheetOpen: false,
  };

  constructor(mountEl: HTMLElement, cb: SkillTreeCallbacks) {
    this.mountEl = mountEl;
    this.cb = cb;
    window.addEventListener("resize", () => this.syncLayoutMode());
  }

  private isMobileLayout(): boolean {
    return (
      document.body.classList.contains("mobile-ui") ||
      window.innerWidth <= 1024 ||
      window.innerHeight <= 540
    );
  }

  public syncLayoutMode(): void {
    if (!this.state) return;
    const isMob = this.isMobileLayout();
    if (this.lastRenderedMobile !== isMob) {
      this.mobileUiState.inspectorSheetOpen = false;
      this.render();
    }
  }

  async load(baseUrl = "/staging/assets"): Promise<SkillTreeManifest> {
    const resp = await fetch(`${baseUrl}/skill_tree_manifest.json`);
    if (!resp.ok) {
      throw new Error(`Failed to fetch skill_tree_manifest.json (${resp.status})`);
    }
    const manifest = (await resp.json()) as SkillTreeManifest;
    this.state = new SkillTreeState(manifest, baseUrl);
    this.render();
    this.cb.onEquipChanged(this.state.buildEquipSnapshot());
    return manifest;
  }

  public getManifest(): SkillTreeManifest | null {
    return this.state?.manifest ?? null;
  }

  public getStateSummary(): SkillTreeStateSummary | null {
    return this.state?.getSummary() ?? null;
  }

  public selectPath(pathId: string): boolean {
    if (!this.state) return false;
    const changed = this.state.selectPath(pathId);
    if (changed) {
      this.mobileUiState.inspectorSheetOpen = false;
      this.render();
    }
    return changed;
  }

  public render(): void {
    const st = this.state;
    if (!st) return;

    const isMob = this.isMobileLayout();
    this.lastRenderedMobile = isMob;

    const baseActions: SkillTreeDomActions = {
      onSelectPath: (pathId) => {
        if (st.selectPath(pathId)) {
          this.mobileUiState.inspectorSheetOpen = false;
          this.render();
        }
      },
      onSelectSkill: (skillId) => {
        st.selectedSkillId = skillId;
        if (isMob) {
          this.mobileUiState.inspectorSheetOpen = true;
        }
        this.render();
      },
      onLearn: (skillId) => {
        if (st.learnSkill(skillId)) this.render();
      },
      onRefund: (skillId) => {
        if (st.refundSkill(skillId)) this.render();
      },
      onUnseal: (skillId) => {
        const sk = st.unsealSkill(skillId);
        if (sk) {
          this.cb.onLog(`[SKILL] Unsealed ${sk.name} using Camilla's Secret Manual!`);
          this.render();
        }
      },
      onEquipSlot: (skillId, hudSlotIdx) => {
        const res = st.equipSkillToSlot(skillId, hudSlotIdx);
        if (res.ok && res.skill) {
          this.cb.onLog(`[SKILL] Equipped ${res.skill.name} to Slot [${HUD_SLOT_KEYS[hudSlotIdx]}].`);
          this.render();
          this.cb.onEquipChanged(st.buildEquipSnapshot());
        } else if (res.reason) {
          this.cb.onLog(`[SKILL] ${res.reason}`);
        }
      },
      onApply: () => {
        if (st.applyPending()) {
          this.cb.onLog(`[SKILL] Applied skill tree changes (${st.getRemainingSp()} SP remaining).`);
          this.render();
          this.cb.onEquipChanged(st.buildEquipSnapshot());
        }
      },
      onCancel: () => {
        st.cancelPending();
        this.render();
      },
      onReset: () => {
        const path = st.resetAllSp();
        if (path) {
          this.cb.onLog(`[SKILL] Reset ${path.title} skill points (staged — click Apply to confirm).`);
          this.render();
        }
      },
      onToggleViewMode: () => {
        st.viewMode = st.viewMode === "commands" ? "tree" : "commands";
        this.render();
      },
    };

    if (isMob) {
      renderMobileSkillTreeDom(this.mountEl, st, this.mobileUiState, {
        ...baseActions,
        onSetFilter: (filter: MobileTreeFilter) => {
          this.mobileUiState.filter = filter;
          this.render();
        },
        onSetInspectorSheetOpen: (open: boolean) => {
          this.mobileUiState.inspectorSheetOpen = open;
          this.render();
        },
        onCloseModal: () => {
          this.mobileUiState.inspectorSheetOpen = false;
          this.cb.onClose?.();
        },
      });
    } else {
      renderSkillTreeDom(this.mountEl, st, baseActions);
    }
  }
}
