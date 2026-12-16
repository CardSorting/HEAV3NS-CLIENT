/**
 * Authentic KOG Elsword Season-2 New Skill Tree UI (`DLG_UI_Skill_Tree_New` + `DLG_UI_Skill_Desc`).
 *
 * 100% data-driven from `staging/assets/skill_tree_manifest.json` compiled directly from
 * `Major/NewSkillTempletVer2.lua`, `Major/SkillData.lua`, `DLG_UI_Common_Texture_NewSkill_01.tga`,
 * `DLG_SKILL_ElswordActive_01..04.tga`, `DLG_SKILL_Passive_01..05.tga`, and
 * `DLG_Elsword_SKILL_ScreenShot_01..04.tga`.
 *
 * Features:
 *   - All 3 full Elsword 2nd-Job class trees (Lord Knight, Rune Slayer, Infinity Sword) across
 *     Base Class (R00–R04), 1st Job (R05–R09), and 2nd Job (R10–R14) tiers with real portraits.
 *   - Authentic Exclusive Choice Pair frames (`Bg_SkillBack_Box1` + `Bg_Box1_Line`) with live
 *     mutual exclusion (`Bg_SkillBack_NoChoice` dimming) & standalone (`Bg_SkillBack_Box2`) /
 *     Passive (`Skill_BG_Passive`) / Sealed (`Lock`) overlays.
 *   - Authentic Staged SP Allocation (`+` Learn, `-` Refund, `Apply`, `Cancel`, `Reset All`,
 *     `MASTER` badge at Lv.20, and Camilla's Secret Manual unsealing).
 *   - Right-side `DLG_UI_Skill_Desc` panel with real extracted KOG skill preview screenshots,
 *     parsed `#Cxxxxxx...#CX` KOG color tags, Current vs Next Level exact stats, and Command view.
 *   - Live Drag-and-Drop / 1-Click Equip to Skill Slot A/B (`A S D C` / `Q W E R`), syncing
 *     directly with the in-game bottom HUD Skill Bar and keyboard combat execution.
 */

export interface SkillTreeSkill {
  id: number;
  name: string;
  type_id: number;
  type_label: string;
  is_passive: boolean;
  wos_type: "None" | "Destruction" | "Vitality";
  born_sealed: boolean;
  learn_sp: number;
  upgrade_sp: number;
  req_level: number;
  req_levels: number[];
  mp_cost: number;
  cooldown: number;
  main_desc: string;
  effective_desc: string[];
  icon: string;
  preview: string;
  playable_slot: number; // 0 = tree-only, 1..8 = wired 3D combat skill in core/src/combat.rs
}

export interface SkillTreeNode {
  skill_id: number;
  row: number;
  col: number;
  master_level: number;
  choice_pair: boolean;
}

export interface SkillTreeTier {
  tier: number;
  name: string;
  subtitle: string;
  rows: [number, number];
  portrait: string;
}

export interface SkillTreePath {
  id: string;
  unit_class: string;
  title: string;
  tiers: SkillTreeTier[];
  default_skills: number[];
  nodes: SkillTreeNode[];
}

export interface SkillTreeManifest {
  schema_version: number;
  chrome_count: number;
  skill_count: number;
  icon_count: number;
  preview_count: number;
  chrome: Record<string, { path: string; width: number; height: number }>;
  paths: SkillTreePath[];
  skills: Record<string, SkillTreeSkill>;
}

export interface EquippedSlotInfo {
  hudSlotIndex: number; // 0..7 (A,S,D,C,Q,W,E,R)
  skillId: number;
  playableSlot: number; // 1..8 in Rust core
  name: string;
  iconUrl: string;
  mpCost: number;
}

export interface SkillTreeCallbacks {
  onEquipChanged: (slots: EquippedSlotInfo[]) => void;
  onCastPlayableSkill: (playableSlot: number) => void;
  onLog: (msg: string) => void;
}

const TOTAL_SP_POOL = 180;
const HUD_SLOT_KEYS = ["A", "S", "D", "C", "Q", "W", "E", "R"] as const;

// Default 8 equipped skills matching Elsword HUD Slot A (A,S,D,C) + Slot B (Q,W,E,R)
const DEFAULT_EQUIPPED_IDS: number[] = [
  1200, // A: Mega Slash (slot 1)
  1201, // S: Assault Slash (slot 2)
  1001, // D: Flame Geyser (slot 3)
  1002, // C: Unlimited Blade (slot 4)
  1204, // Q: Kick (slot 5)
  1000, // W: Fatal Fury (slot 6)
  1005, // E: Armageddon Blade (slot 7)
  1009, // R: Rising Slash (slot 8)
];

/** Safely renders KOG inline `#CRRGGBB...#CX` color markup into sanitized HTML spans. */
function formatKogDescHtml(raw: string): string {
  const escaped = raw
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
  const withColors = escaped
    .replace(/#C([0-9a-fA-F]{6})/g, '<span style="color:#$1;font-weight:700;">')
    .replace(/#CX/gi, "</span>");
  return withColors.replace(/\n/g, "<br />");
}

export class SkillTreeController {
  private readonly mountEl: HTMLElement;
  private readonly cb: SkillTreeCallbacks;
  private manifest: SkillTreeManifest | null = null;
  private baseUrl = "/staging/assets";

  private activePathId = "lord_knight";
  private viewMode: "tree" | "commands" = "tree";
  private selectedSkillId = 1005; // Armageddon Blade selected by default!

  // Committed vs staged (pending Apply/Cancel) SP allocations
  private committedLevels = new Map<number, number>();
  private stagedLevels = new Map<number, number>();
  private unsealedIds = new Set<number>([1005]); // Armageddon Blade pre-unsealed so it's ready to cast!
  private equippedIds: number[] = [...DEFAULT_EQUIPPED_IDS];
  private draggingSkillId: number | null = null;

  constructor(mountEl: HTMLElement, cb: SkillTreeCallbacks) {
    this.mountEl = mountEl;
    this.cb = cb;
  }

  async load(baseUrl = "/staging/assets"): Promise<SkillTreeManifest> {
    this.baseUrl = baseUrl;
    const resp = await fetch(`${baseUrl}/skill_tree_manifest.json`);
    if (!resp.ok) {
      throw new Error(`Failed to fetch skill_tree_manifest.json (${resp.status})`);
    }
    const data = (await resp.json()) as SkillTreeManifest;
    this.manifest = data;

    // Seed initial learned levels for our 8 starter playable skills + default class skills
    this.committedLevels.clear();
    const initialLearned: [number, number][] = [
      [1001, 5], // Flame Geyser
      [1205, 1], // Roll (default)
      [1200, 5], // Mega Slash
      [1201, 5], // Assault Slash
      [1002, 5], // Unlimited Blade
      [1204, 5], // Kick
      [1005, 5], // Armageddon Blade (pre-unsealed & learned!)
      [1009, 5], // Rising Slash
      [100, 5], // Basic Physical Offense Training
      [101, 5], // Basic Magical Offense Training
    ];
    for (const [sid, lv] of initialLearned) {
      this.committedLevels.set(sid, lv);
    }
    this.stagedLevels = new Map(this.committedLevels);

    this.render();
    this.emitEquipSnapshot();
    return data;
  }

  public getManifest(): SkillTreeManifest | null {
    return this.manifest;
  }

  public getStateSummary(): {
    pathId: string;
    remainingSp: number;
    spentSp: number;
    hasPending: boolean;
    selectedSkillId: number;
    selectedSkillName: string;
    selectedLevel: number;
    equippedIds: number[];
  } {
    const sk = this.manifest?.skills[String(this.selectedSkillId)];
    return {
      pathId: this.activePathId,
      remainingSp: this.getRemainingSp(),
      spentSp: this.getSpentSp(this.stagedLevels),
      hasPending: this.hasPendingChanges(),
      selectedSkillId: this.selectedSkillId,
      selectedSkillName: sk?.name ?? "",
      selectedLevel: this.getLevel(this.selectedSkillId),
      equippedIds: [...this.equippedIds],
    };
  }

  private getActivePath(): SkillTreePath | null {
    if (!this.manifest) return null;
    return this.manifest.paths.find((p) => p.id === this.activePathId) ?? this.manifest.paths[0] ?? null;
  }

  private getLevel(skillId: number): number {
    return this.stagedLevels.get(skillId) ?? 0;
  }

  private isSealed(sk: SkillTreeSkill): boolean {
    return sk.born_sealed && !this.unsealedIds.has(sk.id);
  }

  /** Computes total SP spent across skills visible in the active class path. */
  private getSpentSp(levels: Map<number, number>): number {
    const path = this.getActivePath();
    if (!this.manifest || !path) return 0;
    const defaults = new Set(path.default_skills);
    let spent = 0;
    for (const node of path.nodes) {
      const lv = levels.get(node.skill_id) ?? 0;
      if (lv <= 0) continue;
      const sk = this.manifest.skills[String(node.skill_id)];
      if (!sk) continue;
      const freeFirst = defaults.has(node.skill_id) ? 1 : 0;
      if (lv > freeFirst) {
        if (freeFirst === 0) {
          spent += sk.learn_sp + Math.max(0, lv - 1) * sk.upgrade_sp;
        } else {
          spent += (lv - 1) * sk.upgrade_sp;
        }
      }
    }
    return spent;
  }

  private getRemainingSp(): number {
    return Math.max(0, TOTAL_SP_POOL - this.getSpentSp(this.stagedLevels));
  }

  private hasPendingChanges(): boolean {
    const path = this.getActivePath();
    if (!path) return false;
    for (const n of path.nodes) {
      if ((this.stagedLevels.get(n.skill_id) ?? 0) !== (this.committedLevels.get(n.skill_id) ?? 0)) {
        return true;
      }
    }
    return false;
  }

  /** Returns true if the paired exclusive choice skill (same row, other col 0/1) has Lv > 0. */
  private isLockedByChoicePair(path: SkillTreePath, node: SkillTreeNode): boolean {
    if (!node.choice_pair) return false;
    const otherCol = node.col === 0 ? 1 : 0;
    const pair = path.nodes.find((n) => n.row === node.row && n.col === otherCol);
    if (!pair) return false;
    return this.getLevel(pair.skill_id) > 0;
  }

  private canLearnOrUpgrade(path: SkillTreePath, node: SkillTreeNode, sk: SkillTreeSkill): boolean {
    if (this.isSealed(sk)) return false;
    if (this.isLockedByChoicePair(path, node)) return false;
    const lv = this.getLevel(sk.id);
    if (lv >= node.master_level) return false;
    const cost = lv === 0 ? sk.learn_sp : sk.upgrade_sp;
    return this.getRemainingSp() >= cost;
  }

  private canRefund(path: SkillTreePath, node: SkillTreeNode): boolean {
    const lv = this.getLevel(node.skill_id);
    const minLv = path.default_skills.includes(node.skill_id) ? 1 : 0;
    return lv > minLv;
  }

  public learnSkill(skillId: number): boolean {
    const path = this.getActivePath();
    if (!this.manifest || !path) return false;
    const node = path.nodes.find((n) => n.skill_id === skillId);
    const sk = this.manifest.skills[String(skillId)];
    if (!node || !sk || !this.canLearnOrUpgrade(path, node, sk)) return false;
    const nextLv = this.getLevel(skillId) + 1;
    this.stagedLevels.set(skillId, nextLv);
    this.selectedSkillId = skillId;
    this.render();
    return true;
  }

  public refundSkill(skillId: number): boolean {
    const path = this.getActivePath();
    if (!path) return false;
    const node = path.nodes.find((n) => n.skill_id === skillId);
    if (!node || !this.canRefund(path, node)) return false;
    const nextLv = Math.max(0, this.getLevel(skillId) - 1);
    if (nextLv === 0) this.stagedLevels.delete(skillId);
    else this.stagedLevels.set(skillId, nextLv);
    this.selectedSkillId = skillId;
    this.render();
    return true;
  }

  public unsealSkill(skillId: number): void {
    const sk = this.manifest?.skills[String(skillId)];
    if (!sk) return;
    this.unsealedIds.add(skillId);
    this.cb.onLog(`[SKILL] Unsealed ${sk.name} using Camilla's Secret Manual!`);
    this.render();
  }

  public applyPending(): void {
    if (!this.hasPendingChanges()) return;
    this.committedLevels = new Map(this.stagedLevels);
    this.cb.onLog(`[SKILL] Applied skill tree changes (${this.getRemainingSp()} SP remaining).`);
    this.render();
    this.emitEquipSnapshot();
  }

  public cancelPending(): void {
    this.stagedLevels = new Map(this.committedLevels);
    this.render();
  }

  public resetAllSp(): void {
    const path = this.getActivePath();
    if (!path) return;
    for (const node of path.nodes) {
      if (path.default_skills.includes(node.skill_id)) {
        this.stagedLevels.set(node.skill_id, 1);
      } else {
        this.stagedLevels.delete(node.skill_id);
      }
    }
    this.cb.onLog(`[SKILL] Reset ${path.title} skill points (staged — click Apply to confirm).`);
    this.render();
  }

  public selectPath(pathId: string): void {
    if (!this.manifest || pathId === this.activePathId) return;
    this.activePathId = pathId;
    const path = this.getActivePath();
    if (path) {
      // Ensure path default skills are at least Lv.1
      for (const sid of path.default_skills) {
        if (!this.stagedLevels.has(sid)) {
          this.stagedLevels.set(sid, 1);
          this.committedLevels.set(sid, 1);
        }
      }
      // Highlight iconic signature skill of the path
      const sig = pathId === "rune_slayer" ? 1009 : pathId === "infinity_sword" ? 1016 : 1005;
      if (path.nodes.some((n) => n.skill_id === sig)) {
        this.selectedSkillId = sig;
      }
    }
    this.render();
  }

  public equipSkillToSlot(skillId: number, hudSlotIdx: number): boolean {
    if (!this.manifest || hudSlotIdx < 0 || hudSlotIdx >= 8) return false;
    const sk = this.manifest.skills[String(skillId)];
    if (!sk || sk.is_passive) return false;
    if (this.getLevel(skillId) <= 0) {
      // Auto-learn Lv.1 if SP allows & not choice-locked
      if (!this.learnSkill(skillId)) {
        this.cb.onLog(`[SKILL] Learn ${sk.name} (Lv.1+) before equipping to [${HUD_SLOT_KEYS[hudSlotIdx]}].`);
        return false;
      }
    }
    // Swap if already equipped in another slot so no duplicate hotbar slots occur
    const existing = this.equippedIds.indexOf(skillId);
    if (existing !== -1 && existing !== hudSlotIdx) {
      this.equippedIds[existing] = this.equippedIds[hudSlotIdx];
    }
    this.equippedIds[hudSlotIdx] = skillId;
    this.committedLevels = new Map(this.stagedLevels);
    this.cb.onLog(`[SKILL] Equipped ${sk.name} to Slot [${HUD_SLOT_KEYS[hudSlotIdx]}].`);
    this.render();
    this.emitEquipSnapshot();
    return true;
  }

  private emitEquipSnapshot(): void {
    if (!this.manifest) return;
    const out: EquippedSlotInfo[] = this.equippedIds.map((sid, idx) => {
      const sk = this.manifest!.skills[String(sid)];
      return {
        hudSlotIndex: idx,
        skillId: sid,
        playableSlot: sk?.playable_slot ?? 0,
        name: sk?.name ?? `Slot ${HUD_SLOT_KEYS[idx]}`,
        iconUrl: sk?.icon ? `${this.baseUrl}/${sk.icon}` : "/staging/assets/ui/icon_mega_slash.png",
        mpCost: sk?.mp_cost ?? 0,
      };
    });
    this.cb.onEquipChanged(out);
  }

  private chromeUrl(key: string): string {
    const p = this.manifest?.chrome[key]?.path;
    return p ? `${this.baseUrl}/${p}` : "";
  }

  public render(): void {
    const manifest = this.manifest;
    const path = this.getActivePath();
    if (!manifest || !path) return;

    const remSp = this.getRemainingSp();
    const spentSp = this.getSpentSp(this.stagedLevels);
    const pending = this.hasPendingChanges();
    const selSkill = manifest.skills[String(this.selectedSkillId)] ?? Object.values(manifest.skills)[0];
    const selNode = path.nodes.find((n) => n.skill_id === selSkill.id) ?? null;

    // Top Class Path Switcher + Authentic KOG RemainSP box
    const tabsHtml = manifest.paths
      .map((p) => {
        const pKey = p.tiers[2]?.portrait ?? "portrait_swordman";
        const active = p.id === this.activePathId ? " active" : "";
        return `<button class="kst-path-tab${active}" data-path="${p.id}">
          <img src="${this.chromeUrl(pKey)}" alt="${p.title}" />
          <span>${p.title}</span>
        </button>`;
      })
      .join("");

    // Left Tree Pane: 3 Job Tiers (Base -> 1st Job -> 2nd Job) with authentic KOG frames
    let leftBodyHtml = "";
    if (this.viewMode === "commands") {
      leftBodyHtml = `<div class="kst-commands-view">
        <div class="kst-cmd-head">Elsword Swordman Basic &amp; Dash Commands</div>
        <div class="el-combo-row"><span>Light Sword Slash Chain</span><b>Z · Z · Z · Z</b></div>
        <div class="el-combo-row"><span>Launcher Combo Finisher</span><b>Z · Z · Z · X</b></div>
        <div class="el-combo-row"><span>Heavy Broadsword Cleave</span><b>X · X · X</b></div>
        <div class="el-combo-row"><span>Heavy Cancel Slash</span><b>X · X · Z</b></div>
        <div class="el-combo-row"><span>Dash Slash Chain</span><b>→→ + Z · Z</b></div>
        <div class="el-combo-row"><span>Dash Heavy Impact</span><b>→→ + X</b></div>
        <div class="el-combo-row"><span>Air Slash / Slam</span><b>↑ + Z / ↑ + X</b></div>
        <div class="el-combo-row"><span>Swap Skill Bar A ↔ B</span><b>Space</b></div>
        <div class="el-combo-row"><span>Awakening Aura (Hyper FX)</span><b>Left Ctrl</b></div>
      </div>`;
    } else {
      leftBodyHtml = path.tiers
        .map((tier, tIdx) => {
          const [rStart, rEnd] = tier.rows;
          const rowsHtml: string[] = [];
          for (let r = rStart; r <= rEnd; r++) {
            const c0 = path.nodes.find((n) => n.row === r && n.col === 0);
            const c1 = path.nodes.find((n) => n.row === r && n.col === 1);
            const c2 = path.nodes.find((n) => n.row === r && n.col === 2);
            if (!c0 && !c1 && !c2) continue;

            const isPair = Boolean(c0 && c1);
            const leftSlotHtml = isPair
              ? `<div class="kst-pair-box" style="background-image:url('${this.chromeUrl("bg_skillback_box1")}')">
                  ${this.renderSkillCell(path, c0!, manifest)}
                  <img class="kst-pair-divider" src="${this.chromeUrl("bg_box1_line")}" alt="" />
                  ${this.renderSkillCell(path, c1!, manifest)}
                </div>`
              : c0
                ? `<div class="kst-single-box" style="background-image:url('${this.chromeUrl("bg_skillback_box2")}')">
                    ${this.renderSkillCell(path, c0, manifest)}
                  </div>`
                : `<div class="kst-single-spacer"></div>`;

            const rightSlotHtml = c2
              ? `<div class="kst-single-box" style="background-image:url('${this.chromeUrl("bg_skillback_box2")}')">
                  ${this.renderSkillCell(path, c2, manifest)}
                </div>`
              : `<div class="kst-single-spacer"></div>`;

            const rowReqLv = Math.max(
              c0 ? (manifest.skills[String(c0.skill_id)]?.req_level ?? 0) : 0,
              c2 ? (manifest.skills[String(c2.skill_id)]?.req_level ?? 0) : 0
            );
            rowsHtml.push(`<div class="kst-row" data-row="${r}">
              <div class="kst-row-lv">Lv.${rowReqLv}</div>
              <div class="kst-row-slots">${leftSlotHtml}${rightSlotHtml}</div>
            </div>`);
          }

          const divider =
            tIdx > 0
              ? `<div class="kst-tier-divider" style="background-image:url('${this.chromeUrl("bg_horizon_line")}')"></div>`
              : "";

          return `${divider}
            <div class="kst-tier-section">
              <div class="kst-portrait-rail">
                <div class="kst-portrait-frame" style="background-image:url('${this.chromeUrl("bg_portrait_elsword")}')">
                  <img class="kst-portrait-img" src="${this.chromeUrl(tier.portrait)}" alt="${tier.name}" />
                </div>
                <div class="kst-tier-name">${tier.name}</div>
                <div class="kst-tier-sub">${tier.subtitle}</div>
                <div class="kst-rail-bar"></div>
              </div>
              <div class="kst-tier-rows">${rowsHtml.join("")}</div>
            </div>`;
        })
        .join("");
    }

    // Right Detail Inspector (DLG_UI_Skill_Desc)
    const selLv = this.getLevel(selSkill.id);
    const selMax = selNode?.master_level ?? 20;
    const selSealed = this.isSealed(selSkill);
    const selLockedByPair = selNode ? this.isLockedByChoicePair(path, selNode) : false;
    const selCanLearn = selNode ? this.canLearnOrUpgrade(path, selNode, selSkill) : false;
    const selCanRefund = selNode ? this.canRefund(path, selNode) : false;
    const curEff =
      selLv > 0 && selSkill.effective_desc[selLv - 1]
        ? selSkill.effective_desc[selLv - 1]
        : selSkill.effective_desc[0] ?? "";
    const nextEff =
      selLv > 0 && selLv < selMax && selSkill.effective_desc[selLv] ? selSkill.effective_desc[selLv] : "";

    const wosClass =
      selSkill.wos_type === "Destruction"
        ? "dest"
        : selSkill.wos_type === "Vitality"
          ? "vit"
          : "none";

    const equipSlotButtons = !selSkill.is_passive
      ? `<div class="kst-equip-row">
          <span class="kst-equip-lbl">Equip to Slot:</span>
          ${HUD_SLOT_KEYS.map((k, idx) => {
            const isHere = this.equippedIds[idx] === selSkill.id;
            return `<button class="kst-eq-btn${isHere ? " current" : ""}" data-equip-skill="${selSkill.id}" data-equip-slot="${idx}">${k}</button>`;
          }).join("")}
        </div>`
      : "";

    const detailHtml = `
      <div class="kst-desc-head">
        <div class="kst-desc-icon-wrap">
          <img src="${this.baseUrl}/${selSkill.icon}" alt="${selSkill.name}" />
          ${selSealed ? `<img class="kst-lock-badge" src="${this.chromeUrl("lock")}" alt="Sealed" />` : ""}
        </div>
        <div class="kst-desc-title-col">
          <div class="kst-desc-name">${selSkill.name}</div>
          <div class="kst-desc-badges">
            <span class="kst-badge type">${selSkill.type_label}</span>
            ${selSkill.wos_type !== "None" ? `<span class="kst-badge wos ${wosClass}">${selSkill.wos_type}</span>` : ""}
            ${selSkill.playable_slot > 0 ? `<span class="kst-badge live3d">3D LIVE</span>` : ""}
          </div>
          <div class="kst-desc-lv-line">
            Level <b>${selLv} / ${selMax}</b> · Req Lv.<b>${selSkill.req_level}</b> · SP Cost <b>${selLv === 0 ? selSkill.learn_sp : selSkill.upgrade_sp}</b>
          </div>
        </div>
      </div>

      ${
        selSkill.preview
          ? `<div class="kst-preview-box">
              <img src="${this.baseUrl}/${selSkill.preview}" alt="${selSkill.name} Preview" />
              <span class="kst-preview-cap">In-Game Preview</span>
            </div>`
          : ""
      }

      <div class="kst-stats-strip">
        <div><span>MP Cost</span><b>${selSkill.mp_cost > 0 ? `${Math.round(selSkill.mp_cost)} MP` : "Passive"}</b></div>
        <div><span>Cooldown</span><b>${selSkill.cooldown > 0 ? `${selSkill.cooldown}s` : "—"}</b></div>
        <div><span>Status</span><b>${selSealed ? "Sealed" : selLockedByPair ? "Choice Locked" : selLv >= selMax ? "MASTER" : selLv > 0 ? "Learned" : "Unlearned"}</b></div>
      </div>

      <div class="kst-desc-body">${formatKogDescHtml(selSkill.main_desc)}</div>

      ${
        curEff
          ? `<div class="kst-eff-card">
              <div class="kst-eff-title">${selLv > 0 ? `[Current Level — Lv.${selLv}]` : "[Level 1 Preview]"}</div>
              <div class="kst-eff-text">${formatKogDescHtml(curEff)}</div>
            </div>`
          : ""
      }
      ${
        nextEff
          ? `<div class="kst-eff-card next">
              <div class="kst-eff-title">[Next Level — Lv.${selLv + 1}]</div>
              <div class="kst-eff-text">${formatKogDescHtml(nextEff)}</div>
            </div>`
          : ""
      }

      <div class="kst-desc-actions">
        ${
          selSealed
            ? `<button class="el-btn" data-unseal="${selSkill.id}">Unseal (Camilla's Manual)</button>`
            : `<button class="el-btn" data-learn="${selSkill.id}" ${selCanLearn ? "" : "disabled"}>${selLv === 0 ? `Learn (-${selSkill.learn_sp} SP)` : `Level Up (-${selSkill.upgrade_sp} SP)`}</button>
               <button class="el-btn sec" data-refund="${selSkill.id}" ${selCanRefund ? "" : "disabled"}>Refund (-1 Lv)</button>`
        }
        ${
          selSkill.playable_slot > 0
            ? `<button class="el-btn cast-now" data-cast-live="${selSkill.playable_slot}">Cast 3D Skill</button>`
            : ""
        }
      </div>
      ${equipSlotButtons}
    `;

    // Bottom Equipped Skill Slot A/B Dock (mirrors live HUD + drag/drop target)
    const dockSlotsHtml = this.equippedIds
      .map((sid, idx) => {
        const sk = manifest.skills[String(sid)];
        const barTag = idx < 4 ? "A" : "B";
        return `<div class="kst-dock-slot" data-drop-slot="${idx}" title="Slot ${barTag} [${HUD_SLOT_KEYS[idx]}] — ${sk?.name ?? "Empty"} (Drop skill here or click to inspect)">
          <span class="kst-dock-key">${HUD_SLOT_KEYS[idx]}</span>
          ${sk?.icon ? `<img src="${this.baseUrl}/${sk.icon}" alt="${sk.name}" />` : ""}
          <span class="kst-dock-mp">${sk && sk.mp_cost > 0 ? Math.round(sk.mp_cost) : ""}</span>
        </div>`;
      })
      .join("");

    this.mountEl.innerHTML = `
      <div class="kst-topbar">
        <div class="kst-path-tabs">${tabsHtml}</div>
        <div class="kst-sp-cluster">
          <img class="kst-sp-title" src="${this.chromeUrl("stitle_remainsp")}" alt="Remain SP" />
          <div class="kst-sp-box" style="background-image:url('${this.chromeUrl("bg_spbox")}')">
            <span id="kst-remain-sp">${remSp}</span>
          </div>
          <span class="kst-sp-spent">Spent: <b>${spentSp}</b>${pending ? " <em>(Unsaved)</em>" : ""}</span>
        </div>
      </div>

      <div class="kst-split">
        <div class="kst-tree-pane">
          <div class="kst-tree-scroll">${leftBodyHtml}</div>
          <div class="kst-tree-footer">
            <div class="kst-footer-btns">
              <button class="kst-img-btn" data-action="apply" ${pending ? "" : "disabled"} title="Apply SP changes">
                <img src="${this.chromeUrl(pending ? "bt_decide_normal" : "bt_decide_inactive")}" alt="Apply" />
              </button>
              <button class="kst-img-btn" data-action="cancel" ${pending ? "" : "disabled"} title="Cancel pending SP changes">
                <img src="${this.chromeUrl(pending ? "bt_cancel_normal" : "bt_cancel_inactive")}" alt="Cancel" />
              </button>
              <button class="kst-img-btn" data-action="reset" title="Reset all SP in current class path">
                <img src="${this.chromeUrl("bt_reset_normal")}" alt="Reset SP" />
              </button>
              <button class="kst-cmd-toggle" data-action="toggle-cmd">
                ${this.viewMode === "commands" ? "← Skill Tree" : "Commands"}
              </button>
            </div>
            <div class="kst-dock-wrap">
              <span class="kst-dock-lbl">SLOT A / B (Drag or Click Skill to Equip)</span>
              <div class="kst-dock-row">${dockSlotsHtml}</div>
            </div>
          </div>
        </div>
        <div class="kst-desc-pane">${detailHtml}</div>
      </div>
    `;

    this.bindEvents();
  }

  private renderSkillCell(path: SkillTreePath, node: SkillTreeNode, manifest: SkillTreeManifest): string {
    const sk = manifest.skills[String(node.skill_id)];
    if (!sk) return "";
    const lv = this.getLevel(sk.id);
    const sealed = this.isSealed(sk);
    const lockedByPair = this.isLockedByChoicePair(path, node);
    const canLearn = this.canLearnOrUpgrade(path, node, sk);
    const canRefund = this.canRefund(path, node);
    const isSelected = sk.id === this.selectedSkillId;
    const isMaster = lv >= node.master_level;
    const equippedIdx = this.equippedIds.indexOf(sk.id);

    const plusSprite = canLearn ? this.chromeUrl("plus_normal") : this.chromeUrl("plus_gray");
    const retSprite = canRefund ? this.chromeUrl("bt_return_normal") : this.chromeUrl("bt_return_inable");

    return `<div class="kst-cell${isSelected ? " selected" : ""}${lv > 0 ? " learned" : ""}${sk.is_passive ? " passive" : ""}${lockedByPair ? " choice-locked" : ""}"
      data-skill-id="${sk.id}"
      draggable="${!sk.is_passive ? "true" : "false"}"
      title="${sk.name} (Lv.${lv}/${node.master_level})">
      <div class="kst-icon-box${sk.is_passive ? " passive" : ""}">
        ${sk.is_passive ? `<img class="kst-passive-bg" src="${this.chromeUrl("skill_bg_passive")}" alt="" />` : ""}
        <img class="kst-icon-img" src="${this.baseUrl}/${sk.icon}" alt="${sk.name}" />
        ${sealed ? `<img class="kst-cell-lock" src="${this.chromeUrl("lock")}" alt="Sealed" />` : ""}
        ${lockedByPair ? `<img class="kst-nochoice" src="${this.chromeUrl("bg_skillback_nochoice")}" alt="Locked" />` : ""}
        ${equippedIdx !== -1 ? `<span class="kst-eq-tag">${HUD_SLOT_KEYS[equippedIdx]}</span>` : ""}
        ${sk.playable_slot > 0 ? `<span class="kst-live-dot" title="Full 3D Combat Skill"></span>` : ""}
        <div class="kst-lv-pill" style="background-image:url('${this.chromeUrl("bg_skillsp_text_box")}')">${lv}/${node.master_level}</div>
      </div>
      <div class="kst-cell-controls">
        ${
          isMaster
            ? `<img class="kst-master-badge" src="${this.chromeUrl("bt_skillmaster")}" alt="MASTER" />`
            : `<button class="kst-mini-btn plus" data-learn="${sk.id}" ${canLearn ? "" : "disabled"} title="Learn / Level Up"><img src="${plusSprite}" alt="+" /></button>`
        }
        <button class="kst-mini-btn minus" data-refund="${sk.id}" ${canRefund ? "" : "disabled"} title="Refund 1 Level"><img src="${retSprite}" alt="-" /></button>
      </div>
    </div>`;
  }

  private bindEvents(): void {
    this.mountEl.querySelectorAll<HTMLButtonElement>(".kst-path-tab").forEach((btn) => {
      btn.onclick = () => this.selectPath(btn.dataset.path ?? "lord_knight");
    });

    this.mountEl.querySelectorAll<HTMLElement>(".kst-cell").forEach((cell) => {
      const sid = Number(cell.dataset.skillId);
      cell.onclick = (e) => {
        if ((e.target as HTMLElement).closest("button")) return;
        this.selectedSkillId = sid;
        this.render();
      };
      cell.ondragstart = () => {
        this.draggingSkillId = sid;
      };
      cell.ondragend = () => {
        this.draggingSkillId = null;
      };
    });

    this.mountEl.querySelectorAll<HTMLButtonElement>("[data-learn]").forEach((btn) => {
      btn.onclick = (e) => {
        e.stopPropagation();
        this.learnSkill(Number(btn.dataset.learn));
      };
    });

    this.mountEl.querySelectorAll<HTMLButtonElement>("[data-refund]").forEach((btn) => {
      btn.onclick = (e) => {
        e.stopPropagation();
        this.refundSkill(Number(btn.dataset.refund));
      };
    });

    this.mountEl.querySelectorAll<HTMLButtonElement>("[data-unseal]").forEach((btn) => {
      btn.onclick = () => this.unsealSkill(Number(btn.dataset.unseal));
    });

    this.mountEl.querySelectorAll<HTMLButtonElement>("[data-cast-live]").forEach((btn) => {
      btn.onclick = () => this.cb.onCastPlayableSkill(Number(btn.dataset.castLive));
    });

    this.mountEl.querySelectorAll<HTMLButtonElement>("[data-equip-slot]").forEach((btn) => {
      btn.onclick = () => {
        const sid = Number(btn.dataset.equipSkill);
        const slotIdx = Number(btn.dataset.equipSlot);
        this.equipSkillToSlot(sid, slotIdx);
      };
    });

    this.mountEl.querySelectorAll<HTMLElement>("[data-drop-slot]").forEach((slotEl) => {
      const slotIdx = Number(slotEl.dataset.dropSlot);
      slotEl.ondragover = (e) => {
        e.preventDefault();
        slotEl.classList.add("drop-hover");
      };
      slotEl.ondragleave = () => slotEl.classList.remove("drop-hover");
      slotEl.ondrop = (e) => {
        e.preventDefault();
        slotEl.classList.remove("drop-hover");
        if (this.draggingSkillId != null) {
          this.equipSkillToSlot(this.draggingSkillId, slotIdx);
        }
      };
      slotEl.onclick = () => {
        const sid = this.equippedIds[slotIdx];
        if (sid) {
          this.selectedSkillId = sid;
          this.render();
        }
      };
    });

    this.mountEl.querySelector<HTMLButtonElement>('[data-action="apply"]')?.addEventListener("click", () => {
      this.applyPending();
    });
    this.mountEl.querySelector<HTMLButtonElement>('[data-action="cancel"]')?.addEventListener("click", () => {
      this.cancelPending();
    });
    this.mountEl.querySelector<HTMLButtonElement>('[data-action="reset"]')?.addEventListener("click", () => {
      this.resetAllSp();
    });
    this.mountEl.querySelector<HTMLButtonElement>('[data-action="toggle-cmd"]')?.addEventListener("click", () => {
      this.viewMode = this.viewMode === "commands" ? "tree" : "commands";
      this.render();
    });
  }
}
