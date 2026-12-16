/**
 * Authentic Elsword In-Game HUD & Interface Controller.
 * Drives:
 *   - Top-Left Character Portrait + HP/MP/Awakening/Way-of-Sword plate
 *   - Top-Right Ruben Village Minimap live player tracker
 *   - Center-Right RED_NUM combo digit counter & rank
 *   - Left-Side Special Active anime cut-in (HQ_CutIn_Elsword_1/2/3)
 *   - Bottom-Center 6-item QuickSlots (1..6) + 4x2 Skill Slot A/B (A S D C / Q W E R + Space swap + Ctrl Awaken)
 *   - Item Bag / Inventory (I) with paperdoll & 5-tab grid synced to QuickSlots
 *   - Live Ruben Village Quest Log (L), Character (U), Skill Tree (K), Server (O), Key Config (H)
 */
import type { CashShopDeliveredBagItem } from "../cashshop/types";
import type { PlayerPose, UnitSummary } from "../wasm/coreBridge";
import type { EquippedSlotInfo } from "./skillTreeUi";

const RUBEN_MIN_X = 488.0;
const RUBEN_MAX_X = 5644.0;

const CUTIN_BY_CLIP: Record<string, string> = {
  SP1a_MegaSlash: "/staging/assets/ui/cutin_elsword_1.png",
  SP1a_AssaultSlash: "/staging/assets/ui/cutin_elsword_1.png",
  SP2a_FlameGeyser: "/staging/assets/ui/cutin_elsword_2.png",
  SP2a_FatalFury: "/staging/assets/ui/cutin_elsword_2.png",
  SP2a_RisingSlash: "/staging/assets/ui/cutin_elsword_2.png",
  SP3a_UnlimitedBlade: "/staging/assets/ui/cutin_elsword_3.png",
  SP3a_ArmageddonBlade: "/staging/assets/ui/cutin_elsword_3.png",
  BoostPower: "/staging/assets/ui/cutin_elsword_3.png",
};

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

export interface HudCallbacks {
  onSkill: (slot: number) => void;
  onAwake: () => void;
  onSwapSkillBar: () => void;
  onRefillMp: () => void;
  onMpDelta: (delta: number) => void;
  onToggleRail: () => void;
  onWindowChange?: (openWindowId: string | null) => void;
}

interface BagItem {
  id: string;
  tab: "consume" | "equip" | "material" | "quest" | "special";
  name: string;
  icon: string;
  qty: number;
  desc: string;
  quickSlot?: number; // 1..6
  hpRestore?: number;
  mpRestore?: number;
  fullRecovery?: boolean;
  cdSecs?: number;
}

const EQUIP_TOOLTIPS: Record<string, string> = {
  hair: "<b>Elsword Starter Hair</b> — Spiky Crimson Swordman hair.",
  top: "<b>Ruben Squire Top Piece</b> — Phys Def +140, Mag Def +110.",
  bottom: "<b>Ruben Squire Bottom Piece</b> — Phys Def +125, HP +650.",
  gloves: "<b>Ruben Squire Gloves</b> — Action Speed +2%, Crit +2%.",
  shoes: "<b>Ruben Squire Shoes</b> — Move Speed +3%, Jump Speed +2%.",
  weapon: "<b>Wooden Practice Broadsword (+5)</b> — Phys Atk +840, Mag Atk +510.",
  ring: "<b>Ring of Bravery (Skill Ring)</b> — Skill Damage +10%.",
};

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
  private readonly buffArmageddon = $<HTMLDivElement>("buff-armageddon");
  private readonly buffArmageddonSec = $<HTMLSpanElement>("buff-armageddon-sec");
  private readonly buffAwakening = $<HTMLDivElement>("buff-awakening");
  private readonly buffAwakeningSec = $<HTMLSpanElement>("buff-awakening-sec");
  private readonly charWosStat = $<HTMLElement>("char-wos-stat");
  private readonly charHpStat = $<HTMLElement>("char-hp-stat");
  private readonly charLine = $<HTMLDivElement>("char-line");
  private readonly charPosDetail = $<HTMLDivElement>("char-pos-detail");
  private readonly edVal = $<HTMLElement>("el-ed-val");
  private readonly invEdVal = $<HTMLElement>("inv-ed-val");

  private readonly mmMarker = $<HTMLDivElement>("el-mm-marker");
  private readonly combatLine = $<HTMLSpanElement>("combat-line");
  private readonly swapBarLabel = $<HTMLSpanElement>("swap-bar-label");
  private readonly skillBarTitle = $<HTMLSpanElement>("skill-bar-title");
  private readonly skillRowA = $<HTMLDivElement>("skill-row-a");
  private readonly skillRowB = $<HTMLDivElement>("skill-row-b");
  private readonly cutinBox = $<HTMLDivElement>("el-cutin");
  private readonly cutinArt = $<HTMLImageElement>("el-cutin-art");
  private readonly cutinTitle = $<HTMLDivElement>("el-cutin-title");

  private readonly comboBox = $<HTMLDivElement>("el-combo");
  private readonly comboDigits = $<HTMLDivElement>("el-combo-digits");
  private readonly comboRank = $<HTMLImageElement>("el-combo-rank");
  private readonly comboBarFill = $<HTMLDivElement>("el-combo-bar-fill");
  private readonly chatLog = $<HTMLDivElement>("chat-log");

  private readonly invGrid = $<HTMLDivElement>("inv-grid");
  private readonly invDetail = $<HTMLDivElement>("inv-detail");
  private readonly invCount = $<HTMLElement>("inv-count");
  private readonly questList = $<HTMLDivElement>("quest-list");

  private readonly skillBtns: HTMLButtonElement[] = [];
  private slotToPlayable: number[] = [1, 2, 3, 4, 5, 6, 7, 8];
  private readonly qsBtns: HTMLButtonElement[] = [];
  private readonly qsCooldowns = [0, 0, 0, 0, 0, 0];
  private readonly windowIds = [
    "win-bag",
    "win-char",
    "win-skill",
    "win-shop",
    "win-quest",
    "win-server",
    "win-help",
  ] as const;

  private openWindowId: string | null = null;
  private activeChatTab = "all";
  private activeInvTab: BagItem["tab"] = "consume";
  private readonly cb: HudCallbacks;

  private lastCutinSeq = -1;
  private cutinTimer = 0;
  private lastHitCount = 0;
  private comboChain = 0;
  private comboDecay = 0;
  private wosBalance = -35;
  private maxHp = 11250;
  private curHp = 11250;

  // Live Quest progress counters
  private questProgress = {
    walkedRuben: false,
    maxCombo: 0,
    skillsCast: 0,
    awakened: false,
    potionsUsed: 0,
  };

  private readonly bagItems: BagItem[] = [
    {
      id: "hp_pot",
      tab: "consume",
      name: "Intermediate HP Potion",
      icon: "/staging/assets/ui/icon_potion_hp.png",
      qty: 99,
      desc: "Restores +3,500 HP instantly. Bound to QuickSlot [1].",
      quickSlot: 1,
      hpRestore: 3500,
      cdSecs: 3,
    },
    {
      id: "mp_pot",
      tab: "consume",
      name: "Intermediate MP Potion",
      icon: "/staging/assets/ui/icon_potion_mp.png",
      qty: 99,
      desc: "Restores +100 MP instantly. Bound to QuickSlot [2].",
      quickSlot: 2,
      mpRestore: 100,
      cdSecs: 3,
    },
    {
      id: "complete_pot",
      tab: "consume",
      name: "Complete Recovery Potion",
      icon: "/staging/assets/ui/icon_potion_complete.png",
      qty: 25,
      desc: "Restores 100% HP & 300 MP and resets all skill cooldowns. Bound to QuickSlot [3].",
      quickSlot: 3,
      fullRecovery: true,
      cdSecs: 1,
    },
    {
      id: "adv_mp_pot",
      tab: "consume",
      name: "Advanced Mana Potion",
      icon: "/staging/assets/ui/icon_potion_mana_adv.png",
      qty: 50,
      desc: "Restores +150 MP instantly. Bound to QuickSlot [4].",
      quickSlot: 4,
      mpRestore: 150,
      cdSecs: 3,
    },
    {
      id: "el_shard",
      tab: "material",
      name: "El Shard (Mystery)",
      icon: "/staging/assets/ui/icon_el_shard.png",
      qty: 15,
      desc: "Unidentified Ruben El crystal. QuickSlot [5] channels +50 MP.",
      quickSlot: 5,
      mpRestore: 50,
      cdSecs: 4,
    },
    {
      id: "res_stone",
      tab: "special",
      name: "Resurrection Stone",
      icon: "/staging/assets/ui/icon_resurrection_stone.png",
      qty: 10,
      desc: "Revives character with full HP & MP. Bound to QuickSlot [6].",
      quickSlot: 6,
      fullRecovery: true,
      cdSecs: 5,
    },
    {
      id: "magic_stone",
      tab: "material",
      name: "Magic Stone",
      icon: "/staging/assets/ui/icon_magic_stone.png",
      qty: 30,
      desc: "Socketing stone used to imbue weapons and armor with bonus stats.",
    },
    {
      id: "backup_sword",
      tab: "equip",
      name: "Ruben Training Broadsword",
      icon: "/staging/assets/ui/icon_eq_weapon.png",
      qty: 1,
      desc: "Standard Elsword Swordman training blade (Phys Atk +840).",
    },
    {
      id: "backup_ring",
      tab: "equip",
      name: "Ring of Bravery",
      icon: "/staging/assets/ui/icon_eq_ring.png",
      qty: 1,
      desc: "Increases Special Active skill power by +10%.",
    },
    {
      id: "quest_letter",
      tab: "quest",
      name: "Hagus's Patrol Orders",
      icon: "/staging/assets/ui/menu_quest.png",
      qty: 1,
      desc: "Report to Ruben Village Elder regarding disturbances at the El Tree.",
    },
  ];

  constructor(cb: HudCallbacks) {
    this.cb = cb;

    $<HTMLButtonElement>("btn-swap-slot").onclick = () => cb.onSwapSkillBar();
    $<HTMLButtonElement>("btn-awake").onclick = () => cb.onAwake();
    $<HTMLDivElement>("el-beads").onclick = () => cb.onAwake();
    $<HTMLButtonElement>("btn-toggle-rail").onclick = () => cb.onToggleRail();

    for (let slot = 1; slot <= 8; slot++) {
      const btn = $<HTMLButtonElement>(`btn-sk-${slot}`);
      btn.onclick = () => cb.onSkill(slot);
      this.skillBtns.push(btn);
    }

    for (let qs = 1; qs <= 6; qs++) {
      const btn = $<HTMLButtonElement>(`btn-qs-${qs}`);
      btn.onclick = () => this.useQuickSlot(qs);
      this.qsBtns.push(btn);
    }

    document.querySelectorAll<HTMLButtonElement>(".el-menu-btn[data-win]").forEach((btn) => {
      btn.onclick = () => this.toggleWindow(btn.dataset.win!);
    });
    $<HTMLButtonElement>("net-badge").onclick = () => this.toggleWindow("win-server");
    document.querySelectorAll<HTMLButtonElement>(".el-win-close[data-close]").forEach((btn) => {
      btn.onclick = () => this.closeWindows();
    });

    document.querySelectorAll<HTMLButtonElement>(".el-chat-tab[data-tab]").forEach((tab) => {
      tab.onclick = () => {
        this.activeChatTab = tab.dataset.tab ?? "all";
        document.querySelectorAll(".el-chat-tab").forEach((t) => t.classList.remove("active"));
        tab.classList.add("active");
        this.applyChatFilter();
      };
    });

    document.querySelectorAll<HTMLButtonElement>(".el-inv-tab[data-inv]").forEach((tab) => {
      tab.onclick = () => {
        this.activeInvTab = (tab.dataset.inv as BagItem["tab"]) ?? "consume";
        document.querySelectorAll(".el-inv-tab").forEach((t) => t.classList.remove("active"));
        tab.classList.add("active");
        this.renderInventoryGrid();
      };
    });

    document.querySelectorAll<HTMLElement>(".el-eq-slot[data-eq]").forEach((slotEl) => {
      slotEl.onmouseenter = () => {
        const key = slotEl.dataset.eq ?? "";
        if (EQUIP_TOOLTIPS[key]) this.invDetail.innerHTML = EQUIP_TOOLTIPS[key];
      };
    });

    this.renderInventoryGrid();
    this.renderQuestLog();
    this.syncSkillBarDisplay("A");
  }

  syncSkillBarDisplay(activeBar: "A" | "B"): void {
    this.swapBarLabel.textContent = activeBar;
    const isA = activeBar === "A";
    this.skillRowA.classList.toggle("active-row", isA);
    this.skillRowA.classList.toggle("inactive-row", !isA);
    this.skillRowB.classList.toggle("active-row", !isA);
    this.skillRowB.classList.toggle("inactive-row", isA);
    const primaryKeys = ["A", "S", "D", "C"];
    const secondaryKeys = ["Q", "W", "E", "R"];
    for (let i = 0; i < 4; i++) {
      $(`sk-key-${i + 1}`).textContent = isA ? primaryKeys[i] : secondaryKeys[i];
      $(`sk-key-${i + 5}`).textContent = isA ? secondaryKeys[i] : primaryKeys[i];
    }
    this.skillBarTitle.textContent = isA ? "Slot A" : "Slot B";
  }

  useQuickSlot(slot: number): void {
    if (slot < 1 || slot > 6) return;
    const idx = slot - 1;
    if (this.qsCooldowns[idx] > 0.05) {
      this.appendChat(`[ITEM] QuickSlot [${slot}] cooling down (${this.qsCooldowns[idx].toFixed(1)}s)`, "system");
      return;
    }
    const item = this.bagItems.find((it) => it.quickSlot === slot);
    if (!item || item.qty <= 0) {
      this.appendChat(`[ITEM] QuickSlot [${slot}] is empty`, "system");
      return;
    }
    this.useBagItem(item);
  }

  private useBagItem(item: BagItem): void {
    if (item.qty <= 0) return;
    if (item.fullRecovery) {
      item.qty -= 1;
      this.curHp = this.maxHp;
      this.cb.onRefillMp();
      this.questProgress.potionsUsed += 1;
      this.appendChat(`[ITEM] Used ${item.name} (${item.qty} left) — Full HP & MP restored!`, "combat");
    } else if (item.mpRestore || item.hpRestore) {
      item.qty -= 1;
      if (item.hpRestore) this.curHp = Math.min(this.maxHp, this.curHp + item.hpRestore);
      if (item.mpRestore) this.cb.onMpDelta(item.mpRestore);
      this.questProgress.potionsUsed += 1;
      const parts = [];
      if (item.hpRestore) parts.push(`+${item.hpRestore.toLocaleString()} HP`);
      if (item.mpRestore) parts.push(`+${item.mpRestore} MP`);
      this.appendChat(`[ITEM] Used ${item.name} (${item.qty} left) — ${parts.join(", ")}`, "combat");
    } else {
      this.invDetail.innerHTML = `<b>${item.name}</b> — ${item.desc}`;
      return;
    }
    if (item.quickSlot && item.cdSecs) {
      this.qsCooldowns[item.quickSlot - 1] = item.cdSecs;
      const qtyEl = document.getElementById(`qs-qty-${item.quickSlot}`);
      if (qtyEl) qtyEl.textContent = String(item.qty);
      this.qsBtns[item.quickSlot - 1]?.classList.toggle("empty", item.qty <= 0);
    }
    this.renderInventoryGrid();
    this.renderQuestLog();
  }

  private renderInventoryGrid(): void {
    const items = this.bagItems.filter((it) => it.tab === this.activeInvTab);
    this.invGrid.innerHTML = "";
    this.invCount.textContent = `${this.bagItems.length} / 24`;
    for (let i = 0; i < 24; i++) {
      const cell = document.createElement("div");
      const item = items[i];
      cell.className = item ? "el-inv-cell filled" : "el-inv-cell";
      if (item) {
        const img = document.createElement("img");
        img.src = item.icon;
        img.alt = item.name;
        cell.appendChild(img);
        if (item.qty > 1) {
          const q = document.createElement("span");
          q.className = "el-slot-qty";
          q.textContent = String(item.qty);
          cell.appendChild(q);
        }
        cell.onmouseenter = () => {
          this.invDetail.innerHTML = `<b>${item.name}</b> (×${item.qty})<br />${item.desc}`;
        };
        cell.onclick = () => this.useBagItem(item);
      }
      this.invGrid.appendChild(cell);
    }
  }

  private renderQuestLog(): void {
    const q = this.questProgress;
    const cards = [
      {
        title: "[Epic] Protecting the El Tree",
        objs: [
          { label: "Patrol Ruben Village 2.5D path (← / →)", done: q.walkedRuben, txt: q.walkedRuben ? "1/1" : "0/1" },
          { label: "Land a 4-Hit Sword Combo (Z·Z·Z·Z)", done: q.maxCombo >= 4, txt: `${Math.min(q.maxCombo, 4)}/4` },
        ],
      },
      {
        title: "[Training] Way of the Sword",
        objs: [
          { label: "Activate a Special Active Skill (A/S/D/C or Q/W/E/R)", done: q.skillsCast >= 1, txt: `${Math.min(q.skillsCast, 1)}/1` },
          { label: "Enter Awakening Aura (Left Ctrl)", done: q.awakened, txt: q.awakened ? "1/1" : "0/1" },
        ],
      },
      {
        title: "[Village] Ruben Provision Check",
        objs: [
          { label: "Use a Consumable Potion (QuickSlot 1–6 or Bag I)", done: q.potionsUsed >= 1, txt: `${Math.min(q.potionsUsed, 1)}/1` },
        ],
      },
    ];
    this.questList.innerHTML = cards
      .map((c) => {
        const allDone = c.objs.every((o) => o.done);
        return `<div class="el-quest-card${allDone ? " done" : ""}">
          <div class="el-quest-title">${c.title}${allDone ? " — COMPLETE" : ""}</div>
          ${c.objs
            .map((o) => `<div class="el-quest-obj${o.done ? " complete" : ""}"><span>${o.label}</span><b>${o.txt}</b></div>`)
            .join("")}
        </div>`;
      })
      .join("");
  }

  applyEquippedSlots(slots: EquippedSlotInfo[]): void {
    const keys = ["A", "S", "D", "C", "Q", "W", "E", "R"];
    for (const s of slots) {
      const btn = this.skillBtns[s.hudSlotIndex];
      if (!btn) continue;
      this.slotToPlayable[s.hudSlotIndex] = s.playableSlot;
      btn.dataset.cost = String(Math.round(s.mpCost));
      btn.title = `[${keys[s.hudSlotIndex]}] ${s.name}${s.mpCost > 0 ? ` (${Math.round(s.mpCost)} MP)` : ""}`;
      const img = btn.querySelector("img");
      if (img) {
        img.src = s.iconUrl;
        img.alt = s.name;
      }
      const mpEl = btn.querySelector(".skill-mp");
      if (mpEl) {
        mpEl.textContent = s.mpCost > 0 ? String(Math.round(s.mpCost)) : "0";
      }
    }
  }

  /** Delivers claimed Cash Shop items directly into the player's live Item Bag. */
  addPurchasedBagItems(delivered: CashShopDeliveredBagItem[]): void {
    for (const d of delivered) {
      const existing = this.bagItems.find((it) => it.id === d.id);
      if (existing) {
        existing.qty += d.qty;
      } else {
        this.bagItems.unshift({
          id: d.id,
          tab: d.tab,
          name: d.name,
          icon: d.icon,
          qty: d.qty,
          desc: d.desc,
          hpRestore: d.hpRestore,
          mpRestore: d.mpRestore,
          fullRecovery: d.fullRecovery,
          cdSecs: d.cdSecs,
        });
      }
    }
    this.renderInventoryGrid();
  }

  toggleWindow(id: string): void {
    const next = this.openWindowId === id ? null : id;
    this.openWindowId = next;
    for (const wid of this.windowIds) {
      $(wid).classList.toggle("open", wid === next);
    }
    document.body.classList.toggle("skill-tree-open", next === "win-skill" || next === "win-shop");
    document.querySelectorAll<HTMLButtonElement>(".el-menu-btn[data-win]").forEach((btn) => {
      btn.classList.toggle("active", btn.dataset.win === next);
    });
    if (next === "win-quest") this.renderQuestLog();
    if (next === "win-bag") this.renderInventoryGrid();
    this.cb.onWindowChange?.(next);
  }

  closeWindows(): void {
    this.openWindowId = null;
    for (const wid of this.windowIds) {
      $(wid).classList.remove("open");
    }
    document.body.classList.remove("skill-tree-open");
    document.querySelectorAll(".el-menu-btn").forEach((btn) => btn.classList.remove("active"));
    this.cb.onWindowChange?.(null);
  }

  setUnitInfo(u: UnitSummary): void {
    this.maxHp = Math.max(1, u.total_hp || 11250);
    this.curHp = this.maxHp;
    this.charNameEl.textContent = u.nickname;
    this.lvTagEl.textContent = `Lv.${u.level}`;
    this.hpText.textContent = `${this.curHp.toLocaleString()} / ${this.maxHp.toLocaleString()}`;
    this.charHpStat.textContent = this.maxHp.toLocaleString();
    this.charLine.textContent = `${u.nickname} (Swordman · Lv.${u.level})`;
    this.edVal.textContent = u.ed.toLocaleString();
    this.invEdVal.textContent = u.ed.toLocaleString();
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
    const hpPct = Math.max(0, Math.min(100, (this.curHp / this.maxHp) * 100));
    const mpPct = Math.max(0, Math.min(100, (pose.mp / pose.max_mp) * 100));
    this.hpFill.style.width = `${hpPct.toFixed(1)}%`;
    this.hpText.textContent = `${Math.round(this.curHp).toLocaleString()} / ${this.maxHp.toLocaleString()}`;
    this.mpFill.style.width = `${mpPct.toFixed(1)}%`;
    this.mpFill.classList.toggle("active", pose.is_special_active);
    this.mpText.textContent = `${Math.round(pose.mp)} / ${Math.round(pose.max_mp)}`;

    const awakePct = pose.awakened_secs > 0 ? (pose.awakened_secs / 30.0) * 100 : 100;
    const insetTop = Math.max(0, Math.min(100, 100 - awakePct));
    this.rageFill.style.clipPath = `inset(${insetTop.toFixed(1)}% 0 0 0)`;

    if (pose.awakened_secs > 0) {
      this.questProgress.awakened = true;
      this.awakeBadge.style.display = "inline-block";
      this.awakeBadge.textContent = `AWAKENED ${pose.awakened_secs.toFixed(0)}s`;
      this.buffAwakening.classList.add("active");
      this.buffAwakeningSec.textContent = `${Math.ceil(pose.awakened_secs)}s`;
      const lit = Math.ceil((pose.awakened_secs / 30.0) * 3);
      this.beads.forEach((b, i) => {
        b.src = i < lit ? `/staging/assets/ui/ell_${i + 1}.png` : "/staging/assets/ui/ell_gray.png";
      });
    } else {
      this.awakeBadge.style.display = "none";
      this.buffAwakening.classList.remove("active");
      this.beads.forEach((b, i) => {
        b.src = `/staging/assets/ui/ell_${i + 1}.png`;
      });
    }

    if (pose.armageddon_secs > 0) {
      this.buffArmageddon.classList.add("active");
      this.buffArmageddon.classList.toggle("hyper", pose.awakened_secs > 0);
      this.buffArmageddonSec.textContent = `${Math.ceil(pose.armageddon_secs)}s`;
    } else {
      this.buffArmageddon.classList.remove("active");
    }

    // Track walk quest progress
    if (!this.questProgress.walkedRuben && (pose.anim_clip === "Walk" || pose.anim_clip === "Dash")) {
      this.questProgress.walkedRuben = true;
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

    // 3. QuickSlot cooldowns (1..6)
    for (let i = 0; i < 6; i++) {
      if (this.qsCooldowns[i] > 0) {
        this.qsCooldowns[i] = Math.max(0, this.qsCooldowns[i] - dt);
      }
      const btn = this.qsBtns[i];
      const cd = this.qsCooldowns[i];
      const cdEl = btn.querySelector(".skill-cd") as HTMLSpanElement;
      if (cd > 0.05) {
        btn.classList.add("on-cd");
        cdEl.textContent = `${cd.toFixed(1)}`;
      } else {
        btn.classList.remove("on-cd");
      }
    }

    // 4. Skill Slots (1..8) cooldowns & MP availability
    const stateLabel = pose.active_action_name
      ? `${pose.active_action_name}${pose.attack_active ? " [HIT]" : ""}`
      : pose.anim_clip;
    this.combatLine.textContent = `${stateLabel} · ${pose.hit_count} Hits`;

    for (let i = 0; i < this.skillBtns.length; i++) {
      const btn = this.skillBtns[i];
      const playableIdx = (this.slotToPlayable[i] ?? 0) - 1;
      const cd = playableIdx >= 0 ? (pose.cooldowns[playableIdx] ?? 0) : 0;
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

    // 5. Center-Right Authentic Combo Counter
    if (pose.hit_count > this.lastHitCount) {
      this.comboChain += pose.hit_count - this.lastHitCount;
      this.lastHitCount = pose.hit_count;
      this.comboDecay = 3.5;
      if (this.comboChain > this.questProgress.maxCombo) {
        this.questProgress.maxCombo = this.comboChain;
      }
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

    // 6. Left-Side Authentic Special Active Anime Cut-In
    if (pose.is_special_active && pose.action_seq !== this.lastCutinSeq) {
      this.lastCutinSeq = pose.action_seq;
      if (pose.anim_clip !== "BoostPower") this.questProgress.skillsCast += 1;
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

    // 7. Top-Right Ruben Village Minimap Live Player Dot
    const normX = Math.max(0, Math.min(1, (pose.pos[0] - RUBEN_MIN_X) / (RUBEN_MAX_X - RUBEN_MIN_X)));
    this.mmMarker.style.left = `${(6 + normX * 88).toFixed(1)}%`;
    this.mmMarker.classList.toggle("left", !pose.is_right);
    this.charPosDetail.textContent = `Pos: (${pose.pos[0].toFixed(0)}, ${pose.pos[1].toFixed(0)}, ${pose.pos[2].toFixed(0)}) · Line #${pose.line_index}`;

    if (pose.activation_notice) {
      this.appendChat(`[COMBAT] ${pose.activation_notice}`, "combat");
    }
  }
}
