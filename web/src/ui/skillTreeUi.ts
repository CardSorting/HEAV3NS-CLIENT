/**
 * Unified PvP Skill Deck Controller (`SkillTreeController`).
 *
 * Renders the EXACT same clean, SP-free, Show-Don't-Tell Skill Loadout Deck across
 * both Desktop and Mobile — strictly scoped to the player's currently active character
 * and 2nd-job class (zero Elsword fallback, zero unrelated skills, zero SP bureaucracy).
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

  constructor(mountEl: HTMLElement, cb: SkillTreeCallbacks) {
    this.mountEl = mountEl;
    this.cb = cb;
  }

  public syncLayoutMode(): void {
    // Unified responsive layout automatically adapts via CSS without swapping renderers.
  }

  public async load(
    baseUrl = "/staging/assets",
    initialCharacterId?: string,
    initialSecondClassId?: string
  ): Promise<SkillTreeManifest> {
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

  /** Strictly scopes the Skill Deck to the active character & 2nd-job class and emits its live 8-slot loadout. */
  public setActiveClass(characterId: string, secondClassId?: string): EquippedSlotInfo[] {
    if (!this.state) return [];
    this.state.setActiveClass(characterId, secondClassId);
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

    renderUnifiedSkillDeckDom(this.mountEl, st, {
      onSelectSkill: (skillId) => {
        if (st.selectSkill(skillId)) this.render();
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
          this.render();
          this.cb.onEquipChanged(st.buildEquipSnapshot());
        } else if (res.reason) {
          this.cb.onLog(`[SKILL] ${res.reason}`);
        }
      },
      onResetDefault: () => {
        if (st.resetLoadoutToDefault()) {
          const path = st.getActivePath();
          this.cb.onLog(`[SKILL] Restored default ${path?.title ?? "PvP"} 8-skill loadout.`);
          this.render();
          this.cb.onEquipChanged(st.buildEquipSnapshot());
        }
      },
    });
  }
}
