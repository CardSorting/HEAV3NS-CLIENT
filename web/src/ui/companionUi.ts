/**
 * Mobile-First + Desktop Adaptive UI Controller for Restored 3D Pets & Riding Mounts (`companionUi.ts`).
 *
 * Powers `#win-companions` (hotkey `U`; quick mount toggle `V`):
 *   - Pets tab: all 54 restored 3D pets, family filters, search, live Summon/Dismiss,
 *     authentic Satiety & Intimacy gauges, Feed action, nickname editing, and 1-tap 3D Pet Commands.
 *   - Mounts tab: all 5 restored 3D mounts, stamina gauge, special-move badge, Ride/Dismount,
 *     and mounted emote/attack previews.
 */
import {
  CompanionState,
  computeIntimacyPercent,
  computePetMood,
  computeSatietyPercent,
  getPetStepMaxIntimacy,
} from "../companions/companionState";
import type { MountCommandType, PetCommandType } from "../companions/types";

export interface CompanionUiCallbacks {
  onLog: (msg: string) => void;
  onClose: () => void;
}

type CompanionTab = "pets" | "mounts";

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

export class CompanionController {
  public readonly state: CompanionState;
  private readonly mount: HTMLElement;
  private readonly cb: CompanionUiCallbacks;
  private readonly assetBase: string;

  private activeTab: CompanionTab = "pets";
  private activeFamily = "All";
  private searchQuery = "";
  private toast = "";
  private toastErr = false;

  constructor(
    mount: HTMLElement,
    state: CompanionState,
    cb: CompanionUiCallbacks,
    assetBase = "/staging/assets"
  ) {
    this.mount = mount;
    this.state = state;
    this.cb = cb;
    this.assetBase = assetBase;
    this.bindEvents();
    this.state.onChange(() => this.render());
    this.render();
  }

  public setTab(tab: CompanionTab): void {
    this.activeTab = tab;
    this.render();
  }

  private setToast(msg: string, isErr = false): void {
    this.toast = msg;
    this.toastErr = isErr;
    this.render();
  }

  private bindEvents(): void {
    this.mount.addEventListener("input", (e) => {
      const inp = (e.target as HTMLElement | null)?.closest<HTMLInputElement>("#comp-pet-search");
      if (!inp) return;
      this.searchQuery = inp.value;
      const selStart = inp.selectionStart ?? inp.value.length;
      this.render();
      const restored = this.mount.querySelector<HTMLInputElement>("#comp-pet-search");
      if (restored) {
        restored.focus();
        restored.setSelectionRange(selStart, selStart);
      }
    });

    this.mount.addEventListener("click", (e) => {
      const target = e.target as HTMLElement | null;
      if (!target) return;

      const tabBtn = target.closest<HTMLButtonElement>("[data-comp-tab]");
      if (tabBtn?.dataset.compTab) {
        this.activeTab = tabBtn.dataset.compTab as CompanionTab;
        this.toast = "";
        this.render();
        return;
      }

      const famBtn = target.closest<HTMLButtonElement>("[data-pet-family]");
      if (famBtn?.dataset.petFamily) {
        this.activeFamily = famBtn.dataset.petFamily;
        this.render();
        return;
      }

      const petCard = target.closest<HTMLButtonElement>("[data-summon-pet]");
      if (petCard?.dataset.summonPet) {
        const res = this.state.togglePet(petCard.dataset.summonPet);
        if (res.pet) {
          const msg = res.summoned
            ? `Summoned ${res.pet.name} to follow you!`
            : `Dismissed ${res.pet.name}.`;
          this.setToast(msg);
          this.cb.onLog(`[PET] ${msg}`);
        }
        return;
      }

      if (target.closest("[data-pet-dismiss]")) {
        const prev = this.state.getActivePet();
        this.state.dismissPet();
        if (prev) {
          this.setToast(`Dismissed ${prev.name}.`);
          this.cb.onLog(`[PET] Dismissed ${prev.name}.`);
        }
        return;
      }

      if (target.closest("[data-pet-feed]")) {
        const res = this.state.feedPet(undefined, "special");
        if (res.ok) {
          const msg = `Fed ${res.petName} (+${Math.round((res.satietyGain / 4800) * 100)}% Satiety, Affinity ${res.intimacyPct}% · ${res.mood})`;
          this.setToast(msg);
          this.cb.onLog(`[PET] ${msg}`);
        } else {
          this.setToast(res.reason ?? "Could not feed pet.", true);
        }
        return;
      }

      const petCmdBtn = target.closest<HTMLButtonElement>("[data-pet-cmd]");
      if (petCmdBtn?.dataset.petCmd) {
        const cmd = petCmdBtn.dataset.petCmd as PetCommandType;
        if (this.state.issuePetCommand(cmd)) {
          const pet = this.state.getActivePet();
          this.setToast(`${pet?.name ?? "Pet"} performed: ${cmd.toUpperCase()}!`);
        }
        return;
      }

      const mountCard = target.closest<HTMLButtonElement>("[data-ride-mount]");
      if (mountCard?.dataset.rideMount) {
        const mid = mountCard.dataset.rideMount;
        const res = this.state.toggleMount(mid);
        if (res.reason) {
          this.setToast(res.reason, true);
          this.cb.onLog(`[MOUNT] ${res.reason}`);
        } else if (res.mount) {
          const msg = res.mounted
            ? `Mounted ${res.mount.name} (${res.mount.specialMoveLabel})!`
            : `Dismounted ${res.mount.name}.`;
          this.setToast(msg);
          this.cb.onLog(`[MOUNT] ${msg}`);
        }
        return;
      }

      if (target.closest("[data-mount-toggle-active]")) {
        const res = this.state.toggleMount();
        if (res.reason) {
          this.setToast(res.reason, true);
          this.cb.onLog(`[MOUNT] ${res.reason}`);
        } else if (res.mount) {
          const msg = res.mounted
            ? `Mounted ${res.mount.name}!`
            : `Dismounted ${res.mount.name}.`;
          this.setToast(msg);
          this.cb.onLog(`[MOUNT] ${msg}`);
        }
        return;
      }

      const mCmdBtn = target.closest<HTMLButtonElement>("[data-mount-cmd]");
      if (mCmdBtn?.dataset.mountCmd) {
        const cmd = mCmdBtn.dataset.mountCmd as MountCommandType;
        if (this.state.issueMountCommand(cmd)) {
          const m = this.state.getSelectedMount();
          this.setToast(`${m?.name ?? "Mount"}: ${cmd.replace("_", " ").toUpperCase()}!`);
        }
        return;
      }
    });
  }

  public render(): void {
    const snap = this.state.getSnapshot();
    const pets = this.state.getAllPets();
    const mounts = this.state.getAllMounts();

    const toastHtml = this.toast
      ? `<div class="comp-toast ${this.toastErr ? "is-err" : ""}">${escapeHtml(this.toast)}</div>`
      : "";

    const bodyHtml = !snap.loaded
      ? `<div class="comp-empty">Loading restored JoySwordCloud Pets &amp; Mounts catalog...</div>`
      : this.activeTab === "pets"
        ? this.renderPetsTab()
        : this.renderMountsTab();

    this.mount.innerHTML = `
      <div class="comp-shell">
        <div class="comp-tabs" role="tablist">
          <button type="button" class="comp-tab ${this.activeTab === "pets" ? "active" : ""}" data-comp-tab="pets" role="tab" aria-selected="${this.activeTab === "pets"}">
            🐾 Pets <span class="comp-count">${pets.length}</span>
          </button>
          <button type="button" class="comp-tab ${this.activeTab === "mounts" ? "active" : ""}" data-comp-tab="mounts" role="tab" aria-selected="${this.activeTab === "mounts"}">
            🐎 Mounts <span class="comp-count">${mounts.length}</span>
          </button>
          <div class="comp-tab-spacer"></div>
          <span class="comp-hotkey-hint">Hotkeys: <b>U</b> Panel · <b>V</b> Quick Mount</span>
        </div>
        ${toastHtml}
        <div class="comp-body">${bodyHtml}</div>
      </div>
    `;
  }

  private renderPetsTab(): string {
    const snap = this.state.getSnapshot();
    const pets = this.state.getAllPets();
    const activePet = snap.activePet;
    const prog = snap.activePetProgress;

    const families = ["All", ...Array.from(new Set(pets.map((p) => p.family))).sort()];
    const q = this.searchQuery.trim().toLowerCase();
    const filtered = pets.filter((p) => {
      if (this.activeFamily !== "All" && p.family !== this.activeFamily) return false;
      if (q && !p.name.toLowerCase().includes(q) && !p.family.toLowerCase().includes(q)) return false;
      return true;
    });

    let activeBanner = "";
    if (activePet && prog) {
      const stepMax = getPetStepMaxIntimacy(activePet, prog.evolutionStep);
      const satPct = computeSatietyPercent(prog.satiety);
      const intPct = computeIntimacyPercent(prog.intimacy, stepMax);
      const mood = computePetMood(satPct, intPct);
      activeBanner = `
        <div class="comp-spotlight">
          <img class="comp-spot-icon" src="${this.assetBase}/${activePet.iconPath}" alt="${escapeHtml(activePet.name)}" />
          <div class="comp-spot-info">
            <div class="comp-spot-head">
              <span class="comp-spot-name">${escapeHtml(prog.nickname)}</span>
              <span class="comp-badge is-mood">${mood}</span>
              <span class="comp-badge">${activePet.isFlying ? "🪽 Flying" : "🐾 Ground"}</span>
            </div>
            <div class="comp-bars">
              <div class="comp-bar-row">
                <span>Satiety</span>
                <div class="comp-bar"><i style="width:${satPct}%;background:linear-gradient(90deg,#22c55e,#86efac)"></i></div>
                <b>${satPct}%</b>
              </div>
              <div class="comp-bar-row">
                <span>Affinity</span>
                <div class="comp-bar"><i style="width:${intPct}%;background:linear-gradient(90deg,#ec4899,#f9a8d4)"></i></div>
                <b>${intPct}%</b>
              </div>
            </div>
            <div class="comp-skill-line">
              <span>⚔️ <b>${escapeHtml(activePet.attackSkillName)}</b></span>
              <span>✨ <b>${escapeHtml(activePet.cheerSkillName)}</b></span>
            </div>
            <div class="comp-cmd-bar">
              <button type="button" class="comp-mini-btn is-primary" data-pet-feed="1">🍎 Feed</button>
              <button type="button" class="comp-mini-btn" data-pet-cmd="attack">⚡ Skill FX</button>
              <button type="button" class="comp-mini-btn" data-pet-cmd="special">🌟 Special FX</button>
              <button type="button" class="comp-mini-btn" data-pet-cmd="cute">✨ Cute</button>
              <button type="button" class="comp-mini-btn" data-pet-cmd="cheer">📣 Cheer</button>
              <button type="button" class="comp-mini-btn" data-pet-cmd="hello">👋 Hello</button>
              <button type="button" class="comp-mini-btn" data-pet-cmd="happy">😄 Joy</button>
              <button type="button" class="comp-mini-btn" data-pet-cmd="sit">🪑 Sit</button>
              <button type="button" class="comp-mini-btn" data-pet-cmd="sleep">💤 Sleep</button>
              <button type="button" class="comp-mini-btn is-danger" data-pet-dismiss="1">Dismiss</button>
            </div>
          </div>
        </div>
      `;
    } else {
      activeBanner = `
        <div class="comp-spotlight is-empty">
          <div>Select any of the <b>${pets.length}</b> restored 3D Elsword pets below to summon them at your side in real-time 3D!</div>
        </div>
      `;
    }

    const filterRow = `
      <div class="comp-controls">
        <input id="comp-pet-search" class="comp-search" type="search" placeholder="Search pets (Phoru, Miho, Hatchling, Panda, Reaper...)" value="${escapeHtml(this.searchQuery)}" />
        <div class="comp-chips">
          ${families
            .map(
              (f) =>
                `<button type="button" class="comp-chip ${this.activeFamily === f ? "active" : ""}" data-pet-family="${escapeHtml(f)}">${escapeHtml(f)}</button>`
            )
            .join("")}
        </div>
      </div>
    `;

    const cards = filtered
      .map((p) => {
        const isActive = activePet?.id === p.id;
        return `
          <button type="button" class="comp-card ${isActive ? "is-active" : ""}" data-summon-pet="${escapeHtml(p.id)}">
            <img class="comp-card-icon" src="${this.assetBase}/${p.iconPath}" alt="${escapeHtml(p.name)}" loading="lazy" decoding="async" />
            <div class="comp-card-meta">
              <div class="comp-card-name">${escapeHtml(p.name)}</div>
              <div class="comp-card-sub">${escapeHtml(p.family)} · ${p.isFlying ? "Flying" : "Ground"}</div>
            </div>
            <span class="comp-card-pill ${isActive ? "is-on" : ""}">${isActive ? "ACTIVE" : "SUMMON"}</span>
          </button>
        `;
      })
      .join("");

    return `
      ${activeBanner}
      ${filterRow}
      <div class="comp-grid">${cards || `<div class="comp-empty">No pets match "${escapeHtml(this.searchQuery)}".</div>`}</div>
    `;
  }

  private renderMountsTab(): string {
    const snap = this.state.getSnapshot();
    const mounts = this.state.getAllMounts();
    const sel = snap.selectedMount ?? mounts[0] ?? null;
    const stamPct = Math.round((snap.mountStamina / Math.max(1, snap.mountStaminaMax)) * 100);

    let spotlight = "";
    if (sel) {
      spotlight = `
        <div class="comp-spotlight">
          <img class="comp-spot-icon" src="${this.assetBase}/${sel.iconPath}" alt="${escapeHtml(sel.name)}" />
          <div class="comp-spot-info">
            <div class="comp-spot-head">
              <span class="comp-spot-name">${escapeHtml(sel.name)}</span>
              <span class="comp-badge is-mood">⚡ ${escapeHtml(sel.specialMoveLabel)}</span>
              ${snap.mounted ? `<span class="comp-badge is-riding">RIDING</span>` : ""}
            </div>
            <div class="comp-spot-desc">${escapeHtml(sel.description)}</div>
            <div class="comp-bars">
              <div class="comp-bar-row">
                <span>Stamina</span>
                <div class="comp-bar"><i style="width:${stamPct}%;background:linear-gradient(90deg,#38bdf8,#facc15)"></i></div>
                <b>${stamPct}%</b>
              </div>
            </div>
            <div class="comp-cmd-bar">
              <button type="button" class="comp-mini-btn ${snap.mounted ? "is-danger" : "is-primary"}" data-mount-toggle-active="1" ${snap.pvpLocked ? "disabled" : ""}>
                ${snap.mounted ? "⬇ Dismount (V)" : "🐎 Ride Mount (V)"}
              </button>
              ${
                snap.mounted
                  ? `
                <button type="button" class="comp-mini-btn" data-mount-cmd="habit">✨ Habit</button>
                <button type="button" class="comp-mini-btn" data-mount-cmd="attack_z">⚔️ ${escapeHtml(sel.attacks[0]?.name ?? "Attack Z")}</button>
                <button type="button" class="comp-mini-btn" data-mount-cmd="attack_x">💥 ${escapeHtml(sel.attacks[1]?.name ?? "Attack X")}</button>
                <button type="button" class="comp-mini-btn" data-mount-cmd="skill_c">🌟 ${escapeHtml(sel.attacks[2]?.name ?? "Skill C")}</button>
                <button type="button" class="comp-mini-btn" data-mount-cmd="sit">🪑 Rest</button>
              `
                  : ""
              }
            </div>
          </div>
        </div>
      `;
    }

    const cards = mounts
      .map((m) => {
        const isRiding = snap.mounted && snap.selectedMount?.id === m.id;
        return `
          <button type="button" class="comp-card is-mount ${isRiding ? "is-active" : ""}" data-ride-mount="${escapeHtml(m.id)}" ${snap.pvpLocked ? "disabled" : ""}>
            <img class="comp-card-icon" src="${this.assetBase}/${m.iconPath}" alt="${escapeHtml(m.name)}" loading="lazy" decoding="async" />
            <div class="comp-card-meta">
              <div class="comp-card-name">${escapeHtml(m.name)}</div>
              <div class="comp-card-sub">${escapeHtml(m.subtitle)} · ${escapeHtml(m.specialMoveLabel)}</div>
              <div class="comp-card-stats">Walk ${m.walkSpeed} · Dash ${m.runSpeed} · Jump ${m.jumpSpeed}</div>
            </div>
            <span class="comp-card-pill ${isRiding ? "is-on" : ""}">${isRiding ? "RIDING" : "RIDE"}</span>
          </button>
        `;
      })
      .join("");

    return `
      ${spotlight}
      ${snap.pvpLocked ? `<div class="comp-toast is-err">Riding Mounts are locked inside Competitive PvP Arena.</div>` : ""}
      <div class="comp-grid is-mounts">${cards}</div>
    `;
  }
}
