/**
 * World-Class Anime Gacha Mobile-First Companion & Mount Gallery (`companionUi.ts`).
 *
 * Powers `#win-companions` (hotkey `U`; quick mount toggle `V`):
 *   - Zero pet stats, zero satiety/affinity/stamina bars, zero numeric combat clutter.
 *   - Mirrors flagship anime gacha companion galleries (Genshin Impact / Honkai: Star Rail /
 *     Wuthering Waves / Zenless Zone Zero):
 *       * Large mobile-first crystal-free `128×128` portrait tiles over radiant SSR/SR/R
 *         celestial aura frames with glowing bottom rarity beams and `✦ ON` active badges.
 *       * Kinetic horizontal Family Category Ribbon with crisp icons & counts.
 *       * Right-hand Glass Showcase Inspector Dock featuring an animated orbital portrait
 *         medallion, 1-tap Summon / Ride CTA, and a thumb-friendly 2×3 Quick Emote pad.
 *       * Seamless 1-tap card activation: tapping any pet summons it immediately at your
 *         side in 3D; tapping any mount mounts or hot-swaps onto it immediately.
 */
import {
  CompanionState,
  MOUNT_MALL_PRICE_KC,
  getPetMallPriceKc,
} from "../companions/companionState.ts";
import type { MountCommandType, MountSpec, PetCommandType, PetSpec } from "../companions/types";

export interface CompanionUiCallbacks {
  onLog: (msg: string) => void;
  onClose: () => void;
  onOpenItemMall?: (kind: "pet" | "mount", companionId: string) => void;
}

export type CompanionTab = "pets" | "mounts";
export type GachaVisualTier = "ssr" | "sr" | "r";
export type PetGalleryCategory = "Mascots" | "Mythic" | "Arcane" | "Event";

export const PET_GALLERY_CATEGORIES: readonly PetGalleryCategory[] = [
  "Mascots",
  "Mythic",
  "Arcane",
  "Event",
];

export interface PetGalleryEmoteItem {
  cmd: PetCommandType;
  icon: string;
  label: string;
}

export const PET_GALLERY_EMOTES: readonly PetGalleryEmoteItem[] = [
  { cmd: "hello", icon: "👋", label: "Hello" },
  { cmd: "cute", icon: "✨", label: "Cute" },
  { cmd: "cheer", icon: "📣", label: "Cheer" },
  { cmd: "happy", icon: "😄", label: "Joy" },
  { cmd: "sit", icon: "🪑", label: "Sit" },
  { cmd: "sleep", icon: "💤", label: "Sleep" },
];

const CATEGORY_ICONS: Record<PetGalleryCategory, string> = {
  Mascots: "🐾",
  Mythic: "✨",
  Arcane: "🔮",
  Event: "🎃",
};

const TIER_STARS: Record<GachaVisualTier, string> = {
  ssr: "★★★★★",
  sr: "★★★★",
  r: "★★★",
};

/** Consolidates all 10 raw pet families into 4 intuitive, balanced anime gacha collections. */
export function getPetCategory(pet: Pick<PetSpec, "family">): PetGalleryCategory {
  const fam = (pet.family || "").toLowerCase();
  if (fam === "nine-tails" || fam === "dragon" || fam === "spirit") return "Mythic";
  if (fam === "arcane" || fam === "forest" || fam === "nasod") return "Arcane";
  if (fam === "seasonal") return "Event";
  return "Mascots";
}

/** Pure aesthetic gacha frame tier for Pets (visual showcase only — zero combat stats). */
export function getPetGachaTier(pet: Pick<PetSpec, "family" | "id" | "enumName">): GachaVisualTier {
  const fam = (pet.family || "").toLowerCase();
  const id = (pet.id || "").toLowerCase();
  if (
    fam === "nine-tails" ||
    fam === "dragon" ||
    fam === "spirit" ||
    id.includes("ancient") ||
    id.includes("death_scythe")
  ) {
    return "ssr";
  }
  if (fam === "arcane" || fam === "martial" || fam === "nasod" || fam === "forest") {
    return "sr";
  }
  return "r";
}

/** Pure aesthetic gacha frame tier for Riding Mounts (all 5 KOM mounts are flagship SSR). */
export function getMountGachaTier(_mount: Pick<MountSpec, "id">): GachaVisualTier {
  return "ssr";
}

/**
 * Deterministic pet gallery filter matching consolidated category chip & search query.
 * When `query` is non-empty, searches globally across all 4 collections so users can find any pet instantly.
 */
export function filterCompanionPets(
  pets: readonly PetSpec[],
  category: PetGalleryCategory,
  query: string
): PetSpec[] {
  const q = query.trim().toLowerCase();
  return pets.filter((p) => {
    const cat = getPetCategory(p);
    if (q) {
      return (
        p.name.toLowerCase().includes(q) ||
        p.family.toLowerCase().includes(q) ||
        cat.toLowerCase().includes(q)
      );
    }
    return cat === category;
  });
}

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
  private readonly remasterIconMap = new Map<string, string>();

  private activeTab: CompanionTab = "pets";
  private activeFamily: PetGalleryCategory = "Mascots";
  private searchQuery = "";
  private focusedPetId: string | null = null;
  private focusedMountId: string | null = null;
  private toast = "";
  private toastErr = false;
  private toastTimer: number | null = null;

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
    this.loadRecreatedCompanionIcons();
  }

  public applyRemasterIcons(icons: Record<string, string> | null | undefined): void {
    this.remasterIconMap.clear();
    if (icons) {
      for (const [origRel, recreatedRel] of Object.entries(icons)) {
        if (origRel && recreatedRel) {
          this.remasterIconMap.set(origRel, recreatedRel);
        }
      }
    }
    this.render();
  }

  private resolveIconUrl(iconPath: string): string {
    const clean = iconPath.replace(/^\/+/, "");
    const mapped = this.remasterIconMap.get(clean) ?? clean;
    return `${this.assetBase}/${mapped}`;
  }

  private loadRecreatedCompanionIcons(): void {
    if (typeof window === "undefined" || typeof fetch !== "function") return;
    void fetch(`${this.assetBase}/cashshop_remaster_manifest.json`)
      .then((resp) => (resp.ok ? resp.json() : null))
      .then((data: { icons?: Record<string, string> } | null) => {
        if (data?.icons && Object.keys(data.icons).length > 0) {
          this.applyRemasterIcons(data.icons);
        }
      })
      .catch(() => {});
  }

  public setTab(tab: CompanionTab): void {
    this.activeTab = tab;
    this.render();
  }

  private setToast(msg: string, isErr = false): void {
    this.toast = msg;
    this.toastErr = isErr;
    if (this.toastTimer !== null && typeof window !== "undefined") {
      window.clearTimeout(this.toastTimer);
      this.toastTimer = null;
    }
    this.render();
    if (typeof window !== "undefined" && msg) {
      this.toastTimer = window.setTimeout(() => {
        this.toastTimer = null;
        if (this.toast === msg) {
          this.toast = "";
          this.render();
        }
      }, 2600);
    }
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

      if (target.closest("[data-comp-close]")) {
        this.cb.onClose();
        return;
      }

      if (target.closest("[data-comp-clear-search]")) {
        this.searchQuery = "";
        this.render();
        return;
      }

      const tabBtn = target.closest<HTMLButtonElement>("[data-comp-tab]");
      if (tabBtn?.dataset.compTab) {
        this.activeTab = tabBtn.dataset.compTab as CompanionTab;
        this.toast = "";
        this.render();
        return;
      }

      const famBtn = target.closest<HTMLButtonElement>("[data-pet-family]");
      if (famBtn?.dataset.petFamily) {
        this.activeFamily = famBtn.dataset.petFamily as PetGalleryCategory;
        this.searchQuery = "";
        this.render();
        return;
      }

      // 1-Tap Gacha Pet Portrait Card:
      // - Owned pet: focuses in Showcase AND immediately summons in 3D!
      // - Locked pet: focuses in Showcase so player can preview & jump to Item Mall (M) to unlock!
      const petCard = target.closest<HTMLButtonElement>("[data-summon-pet]");
      if (petCard?.dataset.summonPet) {
        const pid = petCard.dataset.summonPet;
        this.focusedPetId = pid;
        if (!this.state.isPetOwned(pid)) {
          const spec = this.state.getPet(pid);
          if (spec) {
            this.setToast(
              `${spec.name} is an Item Mall exclusive (${getPetMallPriceKc(spec).toLocaleString()} KC).`
            );
          } else {
            this.render();
          }
          return;
        }
        const alreadyActive = this.state.getActivePet()?.id === pid;
        if (alreadyActive) {
          this.render();
        } else {
          const summoned = this.state.summonPet(pid);
          if (summoned) {
            const msg = `Summoned ${summoned.name}!`;
            this.setToast(msg);
            this.cb.onLog(`[PET] ${msg}`);
          }
        }
        return;
      }

      const unlockMallBtn = target.closest<HTMLButtonElement>("[data-unlock-mall-kind]");
      if (unlockMallBtn?.dataset.unlockMallKind && unlockMallBtn.dataset.unlockMallId) {
        const kind = unlockMallBtn.dataset.unlockMallKind === "mount" ? "mount" : "pet";
        const cid = unlockMallBtn.dataset.unlockMallId;
        if (this.cb.onOpenItemMall) {
          this.cb.onOpenItemMall(kind, cid);
        } else {
          this.setToast("Open the Item Mall (M) → Pets & Mounts to unlock!", false);
        }
        return;
      }

      const summonBtn = target.closest<HTMLButtonElement>("[data-pet-summon-focused]");
      if (summonBtn?.dataset.petSummonFocused) {
        const pid = summonBtn.dataset.petSummonFocused;
        if (!this.state.isPetOwned(pid)) {
          this.cb.onOpenItemMall?.("pet", pid);
          return;
        }
        const summoned = this.state.summonPet(pid);
        if (summoned) {
          const msg = `Summoned ${summoned.name}!`;
          this.setToast(msg);
          this.cb.onLog(`[PET] ${msg}`);
        }
        return;
      }

      if (target.closest("[data-pet-dismiss]")) {
        const prev = this.state.getActivePet();
        this.state.dismissPet();
        if (prev) {
          const msg = `Dismissed ${prev.name}.`;
          this.setToast(msg);
          this.cb.onLog(`[PET] ${msg}`);
        }
        return;
      }

      const petCmdBtn = target.closest<HTMLButtonElement>("[data-pet-cmd]");
      if (petCmdBtn?.dataset.petCmd) {
        const cmd = petCmdBtn.dataset.petCmd as PetCommandType;
        if (this.state.issuePetCommand(cmd)) {
          const pet = this.state.getActivePet();
          const label = PET_GALLERY_EMOTES.find((x) => x.cmd === cmd)?.label ?? cmd;
          this.setToast(`${pet?.name ?? "Pet"} · ${label}!`);
        }
        return;
      }

      // 1-Tap Gacha Mount Portrait Card:
      // - Owned mount: focuses AND mounts/hot-swaps immediately in 3D!
      // - Locked mount: focuses in Showcase to unlock in Item Mall (M)!
      const mountCard = target.closest<HTMLButtonElement>("[data-ride-mount]");
      if (mountCard?.dataset.rideMount) {
        const mid = mountCard.dataset.rideMount;
        this.focusedMountId = mid;
        if (!this.state.isMountOwned(mid)) {
          const spec = this.state.getMount(mid);
          if (spec) {
            this.setToast(
              `${spec.name} is an Item Mall exclusive (${MOUNT_MALL_PRICE_KC.toLocaleString()} KC).`
            );
          } else {
            this.render();
          }
          return;
        }
        const isRidingThis = this.state.isMounted() && this.state.getSelectedMount()?.id === mid;
        if (isRidingThis) {
          this.render();
          return;
        }
        const res = this.state.mountUp(mid);
        if (!res.ok) {
          this.setToast(res.reason ?? "Cannot mount right now.", true);
          if (res.reason) this.cb.onLog(`[MOUNT] ${res.reason}`);
        } else if (res.mount) {
          const msg = `Riding ${res.mount.name}!`;
          this.setToast(msg);
          this.cb.onLog(`[MOUNT] ${msg}`);
        }
        return;
      }

      if (target.closest("[data-mount-toggle-active]")) {
        const targetId = this.focusedMountId ?? this.state.getSelectedMount()?.id;
        const res = this.state.toggleMount(targetId);
        if (res.reason) {
          this.setToast(res.reason, true);
          this.cb.onLog(`[MOUNT] ${res.reason}`);
        } else if (res.mount) {
          const msg = res.mounted ? `Riding ${res.mount.name}!` : `Dismounted ${res.mount.name}.`;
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
          this.setToast(`${m?.name ?? "Mount"} · ${cmd === "sit" ? "Resting" : "Flourish"}!`);
        }
        return;
      }
    });
  }

  public render(): void {
    const snap = this.state.getSnapshot();
    const pets = this.state.getAllPets();
    const mounts = this.state.getAllMounts();

    const searchHtml =
      this.activeTab === "pets"
        ? `
          <div class="cg-search-box">
            <span class="cg-search-ico" aria-hidden="true">🔍</span>
            <input id="comp-pet-search" class="cg-search-input" type="search" placeholder="Search pets..." value="${escapeHtml(this.searchQuery)}" aria-label="Search pets" />
            ${this.searchQuery ? `<button type="button" class="cg-search-clear" data-comp-clear-search="1" aria-label="Clear search">✕</button>` : ""}
          </div>
        `
        : "";

    const bodyHtml = !snap.loaded
      ? `<div class="cg-empty">Loading Companion Gallery...</div>`
      : this.activeTab === "pets"
        ? this.renderPetsGallery()
        : this.renderMountsGallery();

    const toastHtml = this.toast
      ? `<div class="cg-toast ${this.toastErr ? "is-err" : ""}" role="status">${escapeHtml(this.toast)}</div>`
      : "";

    this.mount.innerHTML = `
      <div class="cg-shell">
        <header class="cg-topbar">
          <div class="cg-brand">
            <span class="cg-brand-star" aria-hidden="true">✦</span>
            <span class="cg-brand-title">COMPANIONS</span>
          </div>
          <nav class="cg-seg-tabs" role="tablist" aria-label="Companion Categories">
            <button type="button" class="cg-seg-btn ${this.activeTab === "pets" ? "active" : ""}" data-comp-tab="pets" role="tab" aria-selected="${this.activeTab === "pets"}">
              <span class="cg-seg-ico" aria-hidden="true">🐾</span>
              <span>Pets</span>
              <em class="cg-seg-cnt">${snap.ownedPetCount}/${pets.length}</em>
            </button>
            <button type="button" class="cg-seg-btn ${this.activeTab === "mounts" ? "active" : ""}" data-comp-tab="mounts" role="tab" aria-selected="${this.activeTab === "mounts"}">
              <span class="cg-seg-ico" aria-hidden="true">🐎</span>
              <span>Mounts</span>
              <em class="cg-seg-cnt">${snap.ownedMountCount}/${mounts.length}</em>
            </button>
          </nav>
          <div class="cg-top-spacer"></div>
          ${searchHtml}
          <button type="button" class="cg-close-btn" data-comp-close="1" aria-label="Close Companions Gallery">✕</button>
        </header>
        <div class="cg-stage">${bodyHtml}</div>
        ${toastHtml}
      </div>
    `;
  }

  private renderPetsGallery(): string {
    const snap = this.state.getSnapshot();
    const pets = this.state.getAllPets();
    const activePet = snap.activePet;
    const filtered = filterCompanionPets(pets, this.activeFamily, this.searchQuery).sort((a, b) => {
      const aOwned = this.state.isPetOwned(a.id) ? 1 : 0;
      const bOwned = this.state.isPetOwned(b.id) ? 1 : 0;
      return bOwned - aOwned;
    });

    // Resolve Showcase Inspector focus: last clicked -> active pet -> first in list
    const focused =
      (this.focusedPetId ? this.state.getPet(this.focusedPetId) : null) ??
      activePet ??
      filtered[0] ??
      pets[0] ??
      null;

    // Consolidated 4-category counts (Mascots / Mythic / Arcane / Event)
    const catCounts = new Map<PetGalleryCategory, number>();
    for (const p of pets) {
      const c = getPetCategory(p);
      catCounts.set(c, (catCounts.get(c) ?? 0) + 1);
    }

    const ribbonHtml = `
      <div class="cg-ribbon" role="tablist" aria-label="Pet Categories">
        ${PET_GALLERY_CATEGORIES.map((c) => {
          const ico = CATEGORY_ICONS[c];
          const cnt = catCounts.get(c) ?? 0;
          const isTabActive = !this.searchQuery.trim() && this.activeFamily === c;
          return `
              <button type="button" class="cg-pill ${isTabActive ? "active" : ""}" data-pet-family="${escapeHtml(c)}">
                <span class="cg-pill-ico" aria-hidden="true">${ico}</span>
                <span>${escapeHtml(c)}</span>
                <em>${cnt}</em>
              </button>
            `;
        }).join("")}
      </div>
    `;

    const cardsHtml = filtered
      .map((p) => {
        const tier = getPetGachaTier(p);
        const isOwned = this.state.isPetOwned(p.id);
        const isActive = isOwned && activePet?.id === p.id;
        const isFocused = focused?.id === p.id;
        const priceKc = getPetMallPriceKc(p);
        return `
          <button
            type="button"
            class="cg-card tier-${tier}${isActive ? " is-active" : ""}${isFocused ? " is-focused" : ""}${isOwned ? "" : " is-locked"}"
            data-summon-pet="${escapeHtml(p.id)}"
            aria-pressed="${isActive}"
          >
            <div class="cg-art-box">
              <div class="cg-aura" aria-hidden="true"></div>
              <span class="cg-kind-badge" title="${p.isFlying ? "Flying" : "Ground"}">${p.isFlying ? "🪽" : "🐾"}</span>
              ${
                isActive
                  ? `<span class="cg-on-badge">✦ ON</span>`
                  : isOwned
                    ? `<span class="cg-owned-badge">✓</span>`
                    : `<span class="cg-lock-badge" title="Unlock in Item Mall (M)">🔒</span>`
              }
              <img class="cg-portrait" src="${this.resolveIconUrl(p.iconPath)}" alt="${escapeHtml(p.name)}" loading="lazy" decoding="async" />
              <span class="cg-stars" aria-hidden="true">${TIER_STARS[tier]}</span>
            </div>
            <div class="cg-nameplate">
              <span class="cg-name">${escapeHtml(p.name)}</span>
              ${isOwned ? "" : `<span class="cg-price-pill">◆ ${priceKc.toLocaleString()} KC</span>`}
            </div>
            <div class="cg-tier-beam" aria-hidden="true"></div>
          </button>
        `;
      })
      .join("");

    let inspectorHtml = `<aside class="cg-inspector is-empty"><div class="cg-empty">Select a companion</div></aside>`;
    if (focused) {
      const tier = getPetGachaTier(focused);
      const cat = getPetCategory(focused);
      const isOwned = this.state.isPetOwned(focused.id);
      const isActive = isOwned && activePet?.id === focused.id;
      const priceKc = getPetMallPriceKc(focused);
      const emotePadHtml = !isOwned
        ? `<div class="cg-tip-card">Premium Item Mall companion — unlock permanently with K-Ching in the Item Mall (<b>M</b>).</div>`
        : isActive
          ? `
            <div class="cg-section-lbl">QUICK EMOTES</div>
            <div class="cg-emote-pad">
              ${PET_GALLERY_EMOTES.map(
                (em) => `
                  <button type="button" class="cg-emote-tile" data-pet-cmd="${em.cmd}">
                    <span class="cg-emote-ico" aria-hidden="true">${em.icon}</span>
                    <span class="cg-emote-lbl">${em.label}</span>
                  </button>
                `
              ).join("")}
            </div>
          `
          : `<div class="cg-tip-card">Tap Summon to call your unlocked 3D companion at your side in town.</div>`;

      inspectorHtml = `
        <aside class="cg-inspector tier-${tier}">
          <div class="cg-medallion${isOwned ? "" : " is-locked"}">
            <div class="cg-medallion-ring" aria-hidden="true"></div>
            <img class="cg-medallion-img" src="${this.resolveIconUrl(focused.iconPath)}" alt="${escapeHtml(focused.name)}" />
            ${
              isActive
                ? `<span class="cg-medallion-status">✦ ACTIVE</span>`
                : !isOwned
                  ? `<span class="cg-medallion-status is-locked">🔒 ITEM MALL</span>`
                  : `<span class="cg-medallion-status is-owned">✓ OWNED</span>`
            }
          </div>
          <div class="cg-insp-stars" aria-hidden="true">${TIER_STARS[tier]}</div>
          <h2 class="cg-insp-name">${escapeHtml(focused.name)}</h2>
          <div class="cg-insp-tags">
            <span class="cg-tag-pill">${CATEGORY_ICONS[cat]} ${escapeHtml(cat)}</span>
            <span class="cg-tag-pill">${focused.isFlying ? "🪽 Flying" : "🐾 Ground"}</span>
          </div>
          <div class="cg-cta-wrap">
            ${
              !isOwned
                ? `<button type="button" class="cg-cta is-summon" data-unlock-mall-kind="pet" data-unlock-mall-id="${escapeHtml(focused.id)}">🛍️ Unlock in Item Mall · ${priceKc.toLocaleString()} KC</button>`
                : isActive
                  ? `<button type="button" class="cg-cta is-dismiss" data-pet-dismiss="1">Dismiss Companion</button>`
                  : `<button type="button" class="cg-cta is-summon" data-pet-summon-focused="${escapeHtml(focused.id)}">✦ Summon Companion</button>`
            }
          </div>
          ${emotePadHtml}
          <div class="cg-foot-hint">${isOwned ? "Click your 3D pet anytime for the radial emote wheel" : "Purchase once in Item Mall (M) to unlock forever"}</div>
        </aside>
      `;
    }

    return `
      <section class="cg-gallery-col">
        ${ribbonHtml}
        <div class="cg-grid">${cardsHtml || `<div class="cg-empty">No companions match "${escapeHtml(this.searchQuery)}".</div>`}</div>
      </section>
      ${inspectorHtml}
    `;
  }

  private renderMountsGallery(): string {
    const snap = this.state.getSnapshot();
    const mounts = this.state.getAllMounts();
    const focused =
      (this.focusedMountId ? this.state.getMount(this.focusedMountId) : null) ??
      snap.selectedMount ??
      mounts[0] ??
      null;

    const sortedMounts = [...mounts].sort((a, b) => {
      const aOwned = this.state.isMountOwned(a.id) ? 1 : 0;
      const bOwned = this.state.isMountOwned(b.id) ? 1 : 0;
      return bOwned - aOwned;
    });

    const cardsHtml = sortedMounts
      .map((m) => {
        const tier = getMountGachaTier(m);
        const isOwned = this.state.isMountOwned(m.id);
        const isRiding = isOwned && snap.mounted && snap.selectedMount?.id === m.id;
        const isFocused = focused?.id === m.id;
        return `
          <button
            type="button"
            class="cg-card is-mount tier-${tier}${isRiding ? " is-active" : ""}${isFocused ? " is-focused" : ""}${isOwned ? "" : " is-locked"}"
            data-ride-mount="${escapeHtml(m.id)}"
            aria-pressed="${isRiding}"
            ${snap.pvpLocked && isOwned ? "disabled" : ""}
          >
            <div class="cg-art-box">
              <div class="cg-aura" aria-hidden="true"></div>
              <span class="cg-kind-badge" title="${escapeHtml(m.specialMoveLabel)}">⚡</span>
              ${
                isRiding
                  ? `<span class="cg-on-badge">✦ RIDING</span>`
                  : isOwned
                    ? `<span class="cg-owned-badge">✓</span>`
                    : `<span class="cg-lock-badge" title="Unlock in Item Mall (M)">🔒</span>`
              }
              <img class="cg-portrait" src="${this.resolveIconUrl(m.iconPath)}" alt="${escapeHtml(m.name)}" loading="lazy" decoding="async" />
              <span class="cg-stars" aria-hidden="true">${TIER_STARS[tier]}</span>
            </div>
            <div class="cg-nameplate">
              <span class="cg-name">${escapeHtml(m.name)}</span>
              ${
                isOwned
                  ? `<span class="cg-subname">${escapeHtml(m.subtitle)}</span>`
                  : `<span class="cg-price-pill">◆ ${MOUNT_MALL_PRICE_KC.toLocaleString()} KC</span>`
              }
            </div>
            <div class="cg-tier-beam" aria-hidden="true"></div>
          </button>
        `;
      })
      .join("");

    let inspectorHtml = `<aside class="cg-inspector is-empty"><div class="cg-empty">Select a mount</div></aside>`;
    if (focused) {
      const tier = getMountGachaTier(focused);
      const isOwned = this.state.isMountOwned(focused.id);
      const isRidingThis = isOwned && snap.mounted && snap.selectedMount?.id === focused.id;
      const actionPad = isRidingThis
        ? `
          <div class="cg-section-lbl">MOUNT ACTIONS</div>
          <div class="cg-emote-pad is-two">
            <button type="button" class="cg-emote-tile" data-mount-cmd="habit">
              <span class="cg-emote-ico" aria-hidden="true">✨</span>
              <span class="cg-emote-lbl">Flourish</span>
            </button>
            <button type="button" class="cg-emote-tile" data-mount-cmd="sit">
              <span class="cg-emote-ico" aria-hidden="true">🪑</span>
              <span class="cg-emote-lbl">Rest</span>
            </button>
          </div>
        `
        : "";

      inspectorHtml = `
        <aside class="cg-inspector tier-${tier}">
          <div class="cg-medallion${isOwned ? "" : " is-locked"}">
            <div class="cg-medallion-ring" aria-hidden="true"></div>
            <img class="cg-medallion-img" src="${this.resolveIconUrl(focused.iconPath)}" alt="${escapeHtml(focused.name)}" />
            ${
              isRidingThis
                ? `<span class="cg-medallion-status">✦ RIDING</span>`
                : !isOwned
                  ? `<span class="cg-medallion-status is-locked">🔒 ITEM MALL</span>`
                  : `<span class="cg-medallion-status is-owned">✓ OWNED</span>`
            }
          </div>
          <div class="cg-insp-stars" aria-hidden="true">${TIER_STARS[tier]}</div>
          <h2 class="cg-insp-name">${escapeHtml(focused.name)}</h2>
          <div class="cg-insp-tags">
            <span class="cg-tag-pill">🐎 ${escapeHtml(focused.subtitle)}</span>
            <span class="cg-tag-pill">⚡ ${escapeHtml(focused.specialMoveLabel)}</span>
          </div>
          <p class="cg-insp-lore">${escapeHtml(focused.description)}</p>
          <div class="cg-cta-wrap">
            ${
              !isOwned
                ? `<button type="button" class="cg-cta is-summon" data-unlock-mall-kind="mount" data-unlock-mall-id="${escapeHtml(focused.id)}">🛍️ Unlock in Item Mall · ${MOUNT_MALL_PRICE_KC.toLocaleString()} KC</button>`
                : `<button type="button" class="cg-cta ${isRidingThis ? "is-dismiss" : "is-summon"}" data-mount-toggle-active="1" ${snap.pvpLocked ? "disabled" : ""}>
                    ${isRidingThis ? "⬇ Dismount (V)" : "🐎 Ride Mount (V)"}
                  </button>`
            }
          </div>
          ${snap.pvpLocked && isOwned ? `<div class="cg-pvp-lock">Mounts are disabled inside Competitive PvP Arena.</div>` : ""}
          ${actionPad}
          <div class="cg-foot-hint">${isOwned ? "Press <b>V</b> anytime in town for instant Quick Mount" : "Unlock permanently in the Item Mall (<b>M</b>)"}</div>
        </aside>
      `;
    }

    return `
      <section class="cg-gallery-col">
        <div class="cg-grid is-mounts">${cardsHtml}</div>
      </section>
      ${inspectorHtml}
    `;
  }
}
