/**
 * Authentic Elsword In-Game HUD Controller.
 * Drives top-left HP/MP/Awakening/Way-of-Sword plate, Ruben Village minimap tracker,
 * center-right RED_NUM combo counter & rank, left-side Special Active anime cut-in,
 * bottom skill/quickslot bar, chat tabs, EXP bar, and floating Elsword windows.
 */
import type { PlayerPose, UnitSummary } from "../wasm/coreBridge";

const RUBEN_MIN_X = 488.0;
const RUBEN_MAX_X = 5644.0;

const CUTIN_BY_CLIP: Record<string, string> = {
  SP1a_MegaSlash: "/staging/assets/ui/cutin_elsword_1.png",
  SP1a_AssaultSlash: "/staging/assets/ui/cutin_elsword_1.png",
  SP2a_FlameGeyser: "/staging/assets/ui/cutin_elsword_2.png",
  SP3a_UnlimitedBlade: "/staging/assets/ui/cutin_elsword_3.png",
  BoostPower: "/staging/assets/ui/cutin_elsword_3.png",
};

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

export interface HudCallbacks {
  onAttack: (kind: "z" | "x") => void;
  onSkill: (slot: number) => void;
  onRefillMp: () => void;
  onToggleRail: () => void;
}

export class ElswordHud {
  private readonly awakeBadge = $<HTMLSpanElement>("awake-badge");
  private readonly charNameEl = $<HTMLSpanElement>("el-char-name");
  private readonly lvTagEl = $<HTMLSpanElement>("el-lv-tag");
  private readonly hpFill = $<HTMLDivElement>("el-hp-fill");
  private readonly hpText = $<HTMLDivElement>("el-hp-text");
  private readonly mpFill = $<HTMLDivElement>("mp-fill");
  private readonly mpText = $<HTMLDivElement>("mp-text");
  private readonly rageFill = $<HTMLImageElement>("el-rage-fill");
  private readonly beads = [
    $<HTMLImageElement>("el-bead-1"),
    $<HTMLImageElement>("el-bead-2"),
    $<HTMLImageElement>("el-bead-3"),
  ];
  private readonly wosFill = $<HTMLDivElement>("el-wos-fill");
  private readonly wosLabel = $<HTMLDivElement>("el-wos-label");
  private readonly charWosStat = $<HTMLElement>("char-wos-stat");
  private readonly charHpStat = $<HTMLElement>("char-hp-stat");
  private readonly charLine = $<HTMLDivElement>("char-line");
  private readonly charPosDetail = $<HTMLDivElement>("char-pos-detail");
  private readonly edVal = $<HTMLElement>("el-ed-val");

  private readonly mmMarker = $<HTMLDivElement>("el-mm-marker");
  private readonly combatLine = $<HTMLSpanElement>("combat-line");
  private readonly cutinBox = $<HTMLDivElement>("el-cutin");
  private readonly cutinArt = $<HTMLImageElement>("el-cutin-art");
  private readonly cutinTitle = $<HTMLDivElement>("el-cutin-title");

  private readonly comboBox = $<HTMLDivElement>("el-combo");
  private readonly comboDigits = $<HTMLDivElement>("el-combo-digits");
  private readonly comboRank = $<HTMLImageElement>("el-combo-rank");
  private readonly comboBarFill = $<HTMLDivElement>("el-combo-bar-fill");
  private readonly chatLog = $<HTMLDivElement>("chat-log");

  private readonly skillBtns: HTMLButtonElement[] = [];
  private readonly windowIds = ["win-server", "win-char", "win-skill", "win-help"] as const;
  private openWindowId: string | null = null;
  private activeChatTab = "all";

  private lastCutinSeq = -1;
  private cutinTimer = 0;
  private lastHitCount = 0;
  private comboChain = 0;
  private comboDecay = 0;
  private wosBalance = -35; // -100 = Vitality (Blue), +100 = Destruction (Red)
  private maxHp = 11250;

  constructor(cb: HudCallbacks) {
    $<HTMLButtonElement>("btn-atk-z").onclick = () => cb.onAttack("z");
    $<HTMLButtonElement>("btn-atk-x").onclick = () => cb.onAttack("x");
    $<HTMLButtonElement>("btn-refill-mp").onclick = () => cb.onRefillMp();
    $<HTMLButtonElement>("btn-toggle-rail").onclick = () => cb.onToggleRail();
    $<HTMLDivElement>("el-beads").onclick = () => cb.onSkill(6);

    for (let slot = 1; slot <= 6; slot++) {
      const btn = $<HTMLButtonElement>(`btn-sk-${slot}`);
      btn.onclick = () => cb.onSkill(slot);
      this.skillBtns.push(btn);
    }

    // Skill window Cast buttons
    document.querySelectorAll<HTMLButtonElement>("[data-cast]").forEach((btn) => {
      btn.onclick = () => {
        const slot = Number(btn.dataset.cast ?? "0");
        if (slot > 0) cb.onSkill(slot);
      };
    });

    // Bottom-right System Menu buttons + Minimap Net pill
    document.querySelectorAll<HTMLButtonElement>(".el-menu-btn[data-win]").forEach((btn) => {
      btn.onclick = () => this.toggleWindow(btn.dataset.win!);
    });
    $<HTMLButtonElement>("net-badge").onclick = () => this.toggleWindow("win-server");
    document.querySelectorAll<HTMLButtonElement>(".el-win-close[data-close]").forEach((btn) => {
      btn.onclick = () => this.closeWindows();
    });

    // Authentic chat channel tabs
    document.querySelectorAll<HTMLButtonElement>(".el-chat-tab[data-tab]").forEach((tab) => {
      tab.onclick = () => {
        this.activeChatTab = tab.dataset.tab ?? "all";
        document.querySelectorAll(".el-chat-tab").forEach((t) => t.classList.remove("active"));
        tab.classList.add("active");
        this.applyChatFilter();
      };
    });
  }

  toggleWindow(id: string): void {
    const next = this.openWindowId === id ? null : id;
    this.openWindowId = next;
    for (const wid of this.windowIds) {
      $(wid).classList.toggle("open", wid === next);
    }
    document.querySelectorAll<HTMLButtonElement>(".el-menu-btn[data-win]").forEach((btn) => {
      btn.classList.toggle("active", btn.dataset.win === next);
    });
  }

  closeWindows(): void {
    this.openWindowId = null;
    for (const wid of this.windowIds) {
      $(wid).classList.remove("open");
    }
    document.querySelectorAll(".el-menu-btn").forEach((btn) => btn.classList.remove("active"));
  }

  setUnitInfo(u: UnitSummary): void {
    this.maxHp = Math.max(1, u.total_hp || 11250);
    this.charNameEl.textContent = u.nickname;
    this.lvTagEl.textContent = `Lv.${u.level}`;
    this.hpText.textContent = `${this.maxHp.toLocaleString()} / ${this.maxHp.toLocaleString()}`;
    this.charHpStat.textContent = this.maxHp.toLocaleString();
    this.charLine.textContent = `${u.nickname} (Swordman · Lv.${u.level})`;
    this.edVal.textContent = u.ed.toLocaleString();
  }

  appendChat(line: string, category: "normal" | "system" | "combat" = "system"): void {
    const row = document.createElement("div");
    row.dataset.cat = category;
    row.className = category === "combat" ? "msg-combat" : category === "normal" ? "msg-chat" : "msg-sys";
    row.textContent = line;
    this.chatLog.appendChild(row);
    this.applyChatFilter();
    this.chatLog.scrollTop = this.chatLog.scrollHeight;
  }

  private applyChatFilter(): void {
    for (const child of Array.from(this.chatLog.children) as HTMLElement[]) {
      const cat = child.dataset.cat ?? "system";
      const show =
        this.activeChatTab === "all" ||
        (this.activeChatTab === "normal" && cat === "normal") ||
        (this.activeChatTab === "system" && (cat === "system" || cat === "combat"));
      child.style.display = show ? "" : "none";
    }
  }

  private renderComboDigits(count: number): void {
    const str = String(count);
    this.comboDigits.innerHTML = "";
    for (const ch of str) {
      const img = document.createElement("img");
      img.src = `/staging/assets/ui/num_red_${ch}.png`;
      img.alt = ch;
      this.comboDigits.appendChild(img);
    }
    const rank =
      count >= 12 ? "combo_s" : count >= 7 ? "combo_a" : count >= 4 ? "combo_b" : "combo_c";
    this.comboRank.src = `/staging/assets/ui/${rank}.png`;
  }

  update(pose: PlayerPose, dt: number): void {
    // 1. HP / MP / Awakening Rage gauge
    const mpPct = Math.max(0, Math.min(100, (pose.mp / pose.max_mp) * 100));
    this.hpFill.style.width = "100%";
    this.mpFill.style.width = `${mpPct.toFixed(1)}%`;
    this.mpFill.classList.toggle("active", pose.is_special_active);
    this.mpText.textContent = `${Math.round(pose.mp)} / ${Math.round(pose.max_mp)}`;

    const awakePct = pose.awakened_secs > 0 ? (pose.awakened_secs / 30.0) * 100 : 100;
    const insetTop = Math.max(0, Math.min(100, 100 - awakePct));
    this.rageFill.style.clipPath = `inset(${insetTop.toFixed(1)}% 0 0 0)`;

    // 3 Authentic Awakening Beads
    if (pose.awakened_secs > 0) {
      this.awakeBadge.style.display = "inline-block";
      this.awakeBadge.textContent = `AWAKENED ${pose.awakened_secs.toFixed(0)}s`;
      const lit = Math.ceil((pose.awakened_secs / 30.0) * 3);
      this.beads.forEach((b, i) => {
        b.src = i < lit ? `/staging/assets/ui/ell_${i + 1}.png` : "/staging/assets/ui/ell_gray.png";
      });
    } else {
      this.awakeBadge.style.display = "none";
      this.beads.forEach((b, i) => {
        b.src = `/staging/assets/ui/ell_${i + 1}.png`;
      });
    }

    // 2. Way of the Sword (Vitality Blue <-> Destruction Red)
    if (pose.hit_triggered) {
      this.wosBalance = pose.is_special_active
        ? Math.max(-100, this.wosBalance - 22)
        : Math.min(100, this.wosBalance + 14);
    }
    const isDestruction = this.wosBalance >= 0;
    const wosPct = Math.max(12, Math.abs(this.wosBalance));
    this.wosFill.style.width = `${wosPct.toFixed(1)}%`;
    this.wosFill.classList.toggle("destruction", isDestruction);
    this.wosLabel.textContent = isDestruction ? "DESTRUCTION" : "VITALITY";
    this.charWosStat.textContent = isDestruction ? "Destruction Aura (Red)" : "Vitality Aura (Blue)";

    // 3. Skill Slots cooldowns & MP availability
    const stateLabel = pose.active_action_name
      ? `${pose.active_action_name}${pose.attack_active ? " [HIT]" : ""}`
      : pose.anim_clip;
    this.combatLine.textContent = `${stateLabel} · ${pose.hit_count} Hits`;

    for (let i = 0; i < this.skillBtns.length; i++) {
      const btn = this.skillBtns[i];
      const cd = pose.cooldowns[i] ?? 0;
      const cost = Number(btn.dataset.cost ?? "0");
      const cdEl = btn.querySelector(".skill-cd") as HTMLSpanElement;
      if (cd > 0.05) {
        btn.classList.add("on-cd");
        cdEl.textContent = `${cd.toFixed(1)}s`;
      } else {
        btn.classList.remove("on-cd");
      }
      btn.classList.toggle("oom", cd <= 0.05 && pose.mp + 0.01 < cost);
    }

    // 4. Center-Right Authentic Combo Counter (RED_NUM_0..9 + COMBO_S/A/B/C)
    if (pose.hit_count > this.lastHitCount) {
      this.comboChain += pose.hit_count - this.lastHitCount;
      this.lastHitCount = pose.hit_count;
      this.comboDecay = 3.5;
      this.renderComboDigits(this.comboChain);
      this.comboBox.classList.add("show");
    }
    if (this.comboDecay > 0) {
      this.comboDecay = Math.max(0, this.comboDecay - dt);
      this.comboBarFill.style.width = `${((this.comboDecay / 3.5) * 132).toFixed(1)}px`;
      if (this.comboDecay === 0) {
        this.comboChain = 0;
        this.comboBox.classList.remove("show");
      }
    }

    // 5. Left-Side Authentic Special Active Anime Cut-In
    if (pose.is_special_active && pose.action_seq !== this.lastCutinSeq) {
      this.lastCutinSeq = pose.action_seq;
      this.cutinArt.src = CUTIN_BY_CLIP[pose.anim_clip] ?? "/staging/assets/ui/cutin_elsword_1.png";
      this.cutinTitle.textContent = `${pose.active_action_name}!`;
      this.cutinBox.classList.add("show");
      this.cutinTimer = 1.25;
    }
    if (this.cutinTimer > 0) {
      this.cutinTimer = Math.max(0, this.cutinTimer - dt);
      if (this.cutinTimer === 0) {
        this.cutinBox.classList.remove("show");
      }
    }

    // 6. Top-Right Ruben Village Minimap Live Player Dot
    const normX = Math.max(0, Math.min(1, (pose.pos[0] - RUBEN_MIN_X) / (RUBEN_MAX_X - RUBEN_MIN_X)));
    this.mmMarker.style.left = `${(6 + normX * 88).toFixed(1)}%`;
    this.mmMarker.classList.toggle("left", !pose.is_right);
    this.charPosDetail.textContent = `Pos: (${pose.pos[0].toFixed(0)}, ${pose.pos[1].toFixed(0)}, ${pose.pos[2].toFixed(0)}) · Line #${pose.line_index}`;

    if (pose.activation_notice) {
      this.appendChat(`[COMBAT] ${pose.activation_notice}`, "combat");
    }
  }
}
