/**
 * Slim Skill Tree UI Facade (`SkillTreeController`).
 *
 * Composes the pure `SkillTreeState` store (`web/src/skills/skillTreeState.ts`) with the
 * KOG Season-2 DOM renderer (`web/src/skills/skillTreeRenderer.ts`), preserving the exact
 * public API consumed by `main.ts` and `ElswordHud`.
 */
import { renderSkillTreeDom } from "../skills/skillTreeRenderer";
import { HUD_SLOT_KEYS, SkillTreeState, type SkillTreeStateSummary } from "../skills/skillTreeState";
import type { EquippedSlotInfo, SkillTreeManifest } from "../skills/types";

export type { EquippedSlotInfo, SkillTreeManifest } from "../skills/types";

export interface SkillTreeCallbacks {
  onEquipChanged: (slots: EquippedSlotInfo[]) => void;
  onCastPlayableSkill: (playableSlot: number) => void;
  onLog: (msg: string) => void;
}

export class SkillTreeController {
  private readonly mountEl: HTMLElement;
  private readonly cb: SkillTreeCallbacks;
  private state: SkillTreeState | null = null;

  constructor(mountEl: HTMLElement, cb: SkillTreeCallbacks) {
    this.mountEl = mountEl;
    this.cb = cb;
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

  public render(): void {
    const st = this.state;
    if (!st) return;
    renderSkillTreeDom(this.mountEl, st, {
      onSelectPath: (pathId) => {
        if (st.selectPath(pathId)) this.render();
      },
      onSelectSkill: (skillId) => {
        st.selectedSkillId = skillId;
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
      onCastLive: (playableSlot) => this.cb.onCastPlayableSkill(playableSlot),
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
    });
  }
}
