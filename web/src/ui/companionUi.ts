/**
 * Visual-First Owned Companion & Riding Mount Showcase (`companionUi.ts`).
 *
 * Powers `#win-companions` (hotkey `U`; quick mount toggle `V`):
 *   - Strictly showcases ONLY the Pets & Riding Mounts the player owns — zero endless
 *     locked catalog walls, zero shop upsell clutter, zero category filter/search bloat,
 *     zero combat stats or satiety/stamina gauges.
 *   - Adapts cleanly across all 3 collection states:
 *       1. **0 Owned (Empty Sanctuary):** Serene full-stage celestial sanctuary state with
 *          a direct 1-tap gateway to the Celestial Atelier (`M`) and quick jump to the
 *          other tab if owned companions exist there.
 *       2. **1 Owned (Solo Hero Showcase):** Zero redundant grid — full interactive 3D
 *          turntable pedestal paired with the right Showcase Control Rail.
 *       3. **2+ Owned (Hero Stage + Visual Collection Dock):** Live 3D showcase centerpiece
 *          plus a crisp, non-collapsing horizontal portrait shelf with kinetic drag-scroll,
 *          active-first ordering, and `←` / `→` keyboard navigation.
 *   - Live Interactive 3D Showcase (`Companion3DStage`):
 *       * EC-ART-01 cel-shaded 3D model on a glowing turntable pedestal (drag 360°, scroll zoom,
 *         tap model to react, play any supported Emote or Mount Action live right on stage!).
 *       * Instant crisp portrait poster fallback while loading or when WebGL2 is unavailable.
 *       * Strict zero-idle-GPU lifecycle (`setWindowVisible(false)` pauses rAF immediately).
 */
import { CompanionState } from "../companions/companionState.ts";
import { Companion3DStage } from "../companions/companion3DStage.ts";
import type { CompanionAudioPlayer } from "../audio/companionAudio.ts";
import type { MountSpec, PetSpec } from "../companions/types.ts";
import { bindDragScroll } from "./touchDragScroll.ts";

export interface CompanionUiCallbacks {
  onLog: (msg: string) => void;
  onClose: () => void;
  onOpenItemMall?: (kind: "pet" | "mount", companionId: string) => void;
}

export type CompanionTab = "pets" | "mounts";
export type GachaVisualTier = "ssr" | "sr" | "r";
export type PetGalleryCategory = "Mascots" | "Mythic" | "Arcane" | "Event";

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

const TIER_WEIGHT: Record<GachaVisualTier, number> = {
  ssr: 3,
  sr: 2,
  r: 1,
};

/** Maps raw pet families into 4 clean aesthetic badge categories. */
export function getPetCategory(pet: Pick<PetSpec, "family">): PetGalleryCategory {
  const fam = (pet.family || "").toLowerCase();
  if (fam === "nine-tails" || fam === "dragon" || fam === "spirit") return "Mythic";
  if (fam === "arcane" || fam === "forest" || fam === "nasod") return "Arcane";
  if (fam === "seasonal") return "Event";
  return "Mascots";
}

/** Pure aesthetic visual frame tier for Pets (showcase ambiance only — zero combat stats). */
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

/** Pure aesthetic visual frame tier for Riding Mounts. */
export function getMountGachaTier(_mount: Pick<MountSpec, "id">): GachaVisualTier {
  return "ssr";
}

/** Returns ONLY the player's owned pets sorted deterministically (active first, tier desc, name asc). */
export function getOwnedPetsOrdered(state: CompanionState): PetSpec[] {
  const activeId = state.getActivePet()?.id ?? null;
  return state
    .getAllPets()
    .filter((p) => state.isPetOwned(p.id))
    .sort((a, b) => {
      if (a.id === activeId) return -1;
      if (b.id === activeId) return 1;
      const tierDiff = TIER_WEIGHT[getPetGachaTier(b)] - TIER_WEIGHT[getPetGachaTier(a)];
      if (tierDiff !== 0) return tierDiff;
      return a.name.localeCompare(b.name);
    });
}

/** Returns ONLY the player's owned mounts sorted deterministically (riding/selected first, name asc). */
export function getOwnedMountsOrdered(state: CompanionState): MountSpec[] {
  const ridingId = state.isMounted() ? state.getSelectedMount()?.id ?? null : null;
  const selectedId = state.getSelectedMount()?.id ?? null;
  return state
    .getAllMounts()
    .filter((m) => state.isMountOwned(m.id))
    .sort((a, b) => {
      if (a.id === ridingId) return -1;
      if (b.id === ridingId) return 1;
      if (a.id === selectedId) return -1;
      if (b.id === selectedId) return 1;
      return a.name.localeCompare(b.name);
    });
}

/** Strictly resolves the focused showcase item from the owned list (never returns an unowned item). */
export function resolveFocusedOwned<T extends { id: string }>(
  owned: readonly T[],
  focusedId: string | null,
  activeId: string | null
): T | null {
  if (owned.length === 0) return null;
  if (focusedId) {
    const match = owned.find((x) => x.id === focusedId);
    if (match) return match;
  }
  if (activeId) {
    const active = owned.find((x) => x.id === activeId);
    if (active) return active;
  }
  return owned[0] ?? null;
}

/** Generates a concise, warm atmospheric tagline for a pet's showcase panel. */
function getPetShowcaseTagline(pet: PetSpec): string {
  const cat = getPetCategory(pet);
  if (pet.isFlying) {
    if (cat === "Mythic") return "Radiant spirit companion gliding effortlessly beside you across every realm.";
    if (cat === "Arcane") return "Ethereal winged familiar attuned to starlight currents and gentle emotes.";
    if (cat === "Event") return "Festive airborne mascot bringing seasonal charm wherever you wander.";
    return "Cheerful floating companion ready to greet townsfolk and strike playful poses.";
  }
  if (cat === "Mythic") return "Fabled sanctuary guardian trotting faithfully at your heels with lively expressions.";
  if (cat === "Arcane") return "Enchanted familiar with curious idle habits and expressive reactions.";
  if (cat === "Event") return "Limited festival companion dressed for celebration and playful town strolls.";
  return "Loyal miniature companion ready to follow your footsteps and perform emotes on cue.";
}

function hasAnySfx(sfx: Record<string, string | undefined> | undefined): boolean {
  if (!sfx) return false;
  return Object.values(sfx).some((v) => typeof v === "string" && v.length > 0);
}

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function renderEmptyEmblemSvg(kind: "pet" | "mount"): string {
  if (kind === "pet") {
    return `
      <svg class="cs-empty-svg" viewBox="0 0 88 88" fill="none" aria-hidden="true">
        <circle cx="44" cy="44" r="40" stroke="url(#csPetRing)" stroke-width="1.5" stroke-dasharray="5 5" opacity="0.72"/>
        <circle cx="44" cy="44" r="30" fill="url(#csPetGlow)" opacity="0.22"/>
        <ellipse cx="44" cy="52" rx="14" ry="11" fill="#fde68a" opacity="0.92"/>
        <circle cx="29" cy="39" r="6" fill="#fef08a"/>
        <circle cx="39" cy="31" r="6.5" fill="#fef9c3"/>
        <circle cx="49" cy="31" r="6.5" fill="#fef9c3"/>
        <circle cx="59" cy="39" r="6" fill="#fde68a"/>
        <defs>
          <linearGradient id="csPetRing" x1="8" y1="8" x2="80" y2="80" gradientUnits="userSpaceOnUse">
            <stop stop-color="#fde047"/>
            <stop offset="1" stop-color="#38bdf8"/>
          </linearGradient>
          <radialGradient id="csPetGlow" cx="0" cy="0" r="1" gradientUnits="userSpaceOnUse" gradientTransform="translate(44 44) scale(30)">
            <stop stop-color="#fbbf24"/>
            <stop offset="1" stop-color="#0f172a" stop-opacity="0"/>
          </radialGradient>
        </defs>
      </svg>
    `;
  }
  return `
    <svg class="cs-empty-svg" viewBox="0 0 88 88" fill="none" aria-hidden="true">
      <circle cx="44" cy="44" r="40" stroke="url(#csMntRing)" stroke-width="1.5" stroke-dasharray="5 5" opacity="0.72"/>
      <circle cx="44" cy="44" r="30" fill="url(#csMntGlow)" opacity="0.22"/>
      <path d="M24 55C27 42 35 33 46 31L55 24L57 34C63 36 66 42 64 51L56 59H29C25.5 59 23 57.5 24 55Z" fill="#fde68a" opacity="0.92"/>
      <path d="M35 45H51L48 53H33L35 45Z" fill="#0f172a" opacity="0.35"/>
      <circle cx="54" cy="36" r="2.2" fill="#0f172a"/>
      <defs>
        <linearGradient id="csMntRing" x1="8" y1="8" x2="80" y2="80" gradientUnits="userSpaceOnUse">
          <stop stop-color="#fde047"/>
          <stop offset="1" stop-color="#38bdf8"/>
        </linearGradient>
        <radialGradient id="csMntGlow" cx="0" cy="0" r="1" gradientUnits="userSpaceOnUse" gradientTransform="translate(44 44) scale(30)">
          <stop stop-color="#38bdf8"/>
          <stop offset="1" stop-color="#0f172a" stop-opacity="0"/>
        </radialGradient>
      </defs>
    </svg>
  `;
}

export class CompanionController {
  public readonly state: CompanionState;
  public readonly stage3d: Companion3DStage;
  private readonly mount: HTMLElement;
  private readonly cb: CompanionUiCallbacks;
  private readonly assetBase: string;
  private readonly remasterIconMap = new Map<string, string>();

  private activeTab: CompanionTab = "pets";
  private userSelectedTab = false;
  private windowVisible = false;
  private focusedPetId: string | null = null;
  private focusedMountId: string | null = null;
  private lastKnownActivePetId: string | null = null;
  private lastKnownSelectedMountId: string | null = null;
  private wasMounted = false;
  private renamingPetId: string | null = null;
  private toast = "";
  private toastErr = false;
  private toastTimer: number | null = null;

  constructor(
    mount: HTMLElement,
    state: CompanionState,
    cb: CompanionUiCallbacks,
    assetBase = "/staging/assets",
    sharedAudio?: CompanionAudioPlayer
  ) {
    this.mount = mount;
    this.state = state;
    this.cb = cb;
    this.assetBase = assetBase;
    this.stage3d = new Companion3DStage(
      assetBase,
      {
        onModelReady: (kind, id) => {
          const host = this.mount.querySelector<HTMLElement>(
            `[data-cs-stage-host="${kind}:${id}"]`
          );
          host?.closest(".cs-stage-box")?.classList.add("is-3d-ready");
        },
        onModelTap: (kind, id) => {
          const name =
            kind === "pet"
              ? this.state.getPetProgress(id).nickname || this.state.getPet(id)?.name || "Pet"
              : this.state.getMount(id)?.name || "Mount";
          this.setToast(`${name} · ${kind === "pet" ? "Say hi! ✨" : "Flourish! ✨"}`);
        },
        onWebGlUnavailable: () => {
          this.mount.querySelectorAll(".cs-stage-box.is-3d-ready").forEach((el) => {
            el.classList.remove("is-3d-ready");
          });
        },
      },
      sharedAudio
    );
    this.lastKnownActivePetId = this.state.getActivePet()?.id ?? null;
    this.lastKnownSelectedMountId = this.state.getSelectedMount()?.id ?? null;
    this.wasMounted = this.state.isMounted();
    this.bindEvents();
    this.state.onChange(() => {
      const nextActivePetId = this.state.getActivePet()?.id ?? null;
      if (nextActivePetId && nextActivePetId !== this.lastKnownActivePetId) {
        this.focusedPetId = nextActivePetId;
      }
      this.lastKnownActivePetId = nextActivePetId;

      const prevMountId = this.lastKnownSelectedMountId;
      const nextSelectedMountId = this.state.getSelectedMount()?.id ?? null;
      if (nextSelectedMountId && nextSelectedMountId !== prevMountId) {
        this.focusedMountId = nextSelectedMountId;
      }
      this.lastKnownSelectedMountId = nextSelectedMountId;

      const nowMounted = this.state.isMounted();
      const justMounted =
        (!this.wasMounted && nowMounted) ||
        (nowMounted && Boolean(nextSelectedMountId) && nextSelectedMountId !== prevMountId);
      this.wasMounted = nowMounted;

      this.render();
      if (justMounted && this.windowVisible) {
        this.windowVisible = false;
        this.stage3d.stop();
        this.cb.onClose();
      }
    });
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
    this.userSelectedTab = true;
    this.activeTab = tab;
    this.renamingPetId = null;
    this.toast = "";
    this.render();
  }

  public getTab(): CompanionTab {
    return this.activeTab;
  }

  /** Controls live 3D Showcase rAF lifecycle — strictly 0% idle GPU usage while modal is closed. */
  public setWindowVisible(visible: boolean): void {
    this.windowVisible = visible;
    if (!visible) {
      this.renamingPetId = null;
      this.stage3d.stop();
      return;
    }
    this.render();
  }

  public dispose(): void {
    if (this.toastTimer !== null && typeof window !== "undefined") {
      window.clearTimeout(this.toastTimer);
      this.toastTimer = null;
    }
    if (typeof window !== "undefined") {
      window.removeEventListener("keydown", this.handleKeyDown);
    }
    this.stage3d.dispose();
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
      }, 2400);
    }
  }

  private stepSelection(delta: -1 | 1): void {
    if (this.activeTab === "pets") {
      const owned = getOwnedPetsOrdered(this.state);
      if (owned.length <= 1) return;
      const focused = resolveFocusedOwned(owned, this.focusedPetId, this.state.getActivePet()?.id ?? null);
      const curIdx = focused ? owned.findIndex((p) => p.id === focused.id) : 0;
      const next = owned[(curIdx + delta + owned.length) % owned.length];
      if (next) {
        this.focusedPetId = next.id;
        this.renamingPetId = null;
        this.render();
      }
    } else {
      const owned = getOwnedMountsOrdered(this.state);
      if (owned.length <= 1) return;
      const focused = resolveFocusedOwned(owned, this.focusedMountId, this.state.getSelectedMount()?.id ?? null);
      const curIdx = focused ? owned.findIndex((m) => m.id === focused.id) : 0;
      const next = owned[(curIdx + delta + owned.length) % owned.length];
      if (next) {
        this.focusedMountId = next.id;
        this.render();
      }
    }
  }

  private readonly handleKeyDown = (e: KeyboardEvent): void => {
    if (!this.windowVisible) return;
    const target = e.target as HTMLElement | null;
    if (target && target.closest("input, textarea, select")) return;
    if (e.key === "ArrowLeft") {
      e.preventDefault();
      this.stepSelection(-1);
    } else if (e.key === "ArrowRight") {
      e.preventDefault();
      this.stepSelection(1);
    }
  };

  private commitPetRename(): void {
    if (!this.renamingPetId) return;
    const inp = this.mount.querySelector<HTMLInputElement>("#cs-pet-rename-input");
    const petId = this.renamingPetId;
    this.renamingPetId = null;
    if (inp) {
      const val = inp.value.trim();
      if (val && this.state.renamePet(petId, val)) {
        this.setToast(`Renamed to "${val}"`);
        return;
      }
    }
    this.render();
  }

  private bindEvents(): void {
    if (typeof window !== "undefined") {
      window.addEventListener("keydown", this.handleKeyDown);
    }

    this.mount.addEventListener("keydown", (e) => {
      const inp = (e.target as HTMLElement | null)?.closest<HTMLInputElement>("#cs-pet-rename-input");
      if (!inp) return;
      if (e.key === "Enter") {
        e.preventDefault();
        this.commitPetRename();
      } else if (e.key === "Escape") {
        e.preventDefault();
        this.renamingPetId = null;
        this.render();
      }
    });

    this.mount.addEventListener("dblclick", (e) => {
      const target = e.target as HTMLElement | null;
      if (!target) return;

      const petTile = target.closest<HTMLButtonElement>("[data-focus-pet]");
      if (petTile?.dataset.focusPet) {
        const pid = petTile.dataset.focusPet;
        if (this.state.isPetOwned(pid)) {
          const summoned = this.state.summonPet(pid);
          if (summoned) {
            const msg = `Summoned ${summoned.name}!`;
            this.setToast(msg);
            this.cb.onLog(`[PET] ${msg}`);
          }
        }
        return;
      }

      const mountTile = target.closest<HTMLButtonElement>("[data-focus-mount]");
      if (mountTile?.dataset.focusMount) {
        const mid = mountTile.dataset.focusMount;
        if (this.state.isMountOwned(mid)) {
          const res = this.state.mountUp(mid);
          if (res.ok && res.mount) {
            const msg = `Riding ${res.mount.name}!`;
            this.cb.onLog(`[MOUNT] ${msg}`);
            if (this.windowVisible) {
              this.windowVisible = false;
              this.stage3d.stop();
              this.cb.onClose();
            }
          } else if (res.reason) {
            this.setToast(res.reason, true);
          }
        }
      }
    });

    this.mount.addEventListener("click", (e) => {
      const target = e.target as HTMLElement | null;
      if (!target) return;

      if (target.closest("[data-comp-close]")) {
        this.cb.onClose();
        return;
      }

      const tabBtn = target.closest<HTMLButtonElement>("[data-comp-tab]");
      if (tabBtn?.dataset.compTab) {
        this.setTab(tabBtn.dataset.compTab as CompanionTab);
        return;
      }

      const openAtelierBtn = target.closest<HTMLButtonElement>("[data-open-atelier]");
      if (openAtelierBtn?.dataset.openAtelier) {
        const kind = openAtelierBtn.dataset.openAtelier === "mount" ? "mount" : "pet";
        if (this.cb.onOpenItemMall) {
          this.cb.onOpenItemMall(kind, "");
        } else {
          this.setToast("Press M to open the Celestial Atelier!", false);
        }
        return;
      }

      const dockStepBtn = target.closest<HTMLButtonElement>("[data-dock-step]");
      if (dockStepBtn?.dataset.dockStep) {
        const rail = this.mount.querySelector<HTMLElement>(".cs-dock-rail");
        const dir = dockStepBtn.dataset.dockStep === "prev" ? -1 : 1;
        if (rail && typeof rail.scrollBy === "function") {
          rail.scrollBy({ left: dir * 240, behavior: "smooth" });
        }
        return;
      }

      if (target.closest("[data-stage-reset]")) {
        this.stage3d.resetView();
        this.setToast("Camera view reset");
        return;
      }

      if (target.closest("[data-stage-sfx]")) {
        if (!this.stage3d.playSfxForCurrent()) {
          this.setToast("Voice cue unavailable");
        }
        return;
      }

      const startRenameBtn = target.closest<HTMLButtonElement>("[data-pet-rename-start]");
      if (startRenameBtn?.dataset.petRenameStart) {
        this.renamingPetId = startRenameBtn.dataset.petRenameStart;
        this.render();
        const inp = this.mount.querySelector<HTMLInputElement>("#cs-pet-rename-input");
        if (inp) {
          inp.focus();
          inp.select();
        }
        return;
      }

      if (target.closest("[data-pet-rename-save]")) {
        this.commitPetRename();
        return;
      }

      if (target.closest("[data-pet-rename-cancel]")) {
        this.renamingPetId = null;
        this.render();
        return;
      }

      // Select owned pet into live 3D showcase
      const petTile = target.closest<HTMLButtonElement>("[data-focus-pet]");
      if (petTile?.dataset.focusPet) {
        const pid = petTile.dataset.focusPet;
        if (this.state.isPetOwned(pid)) {
          this.focusedPetId = pid;
          this.renamingPetId = null;
          this.render();
        }
        return;
      }

      // Select owned mount into live 3D showcase
      const mountTile = target.closest<HTMLButtonElement>("[data-focus-mount]");
      if (mountTile?.dataset.focusMount) {
        const mid = mountTile.dataset.focusMount;
        if (this.state.isMountOwned(mid)) {
          this.focusedMountId = mid;
          this.render();
        }
        return;
      }

      const summonBtn = target.closest<HTMLButtonElement>("[data-pet-summon-focused]");
      if (summonBtn?.dataset.petSummonFocused) {
        const pid = summonBtn.dataset.petSummonFocused;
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

      if (target.closest("[data-mount-toggle-active]")) {
        const ownedMounts = getOwnedMountsOrdered(this.state);
        const focused = resolveFocusedOwned(
          ownedMounts,
          this.focusedMountId,
          this.state.getSelectedMount()?.id ?? null
        );
        if (!focused) return;
        const isRidingFocused = this.state.isMounted() && this.state.getSelectedMount()?.id === focused.id;
        if (isRidingFocused) {
          this.state.dismount();
          const msg = `Dismounted ${focused.name}.`;
          this.setToast(msg);
          this.cb.onLog(`[MOUNT] ${msg}`);
        } else {
          const res = this.state.mountUp(focused.id);
          if (!res.ok) {
            this.setToast(res.reason ?? "Cannot ride right now.", true);
            if (res.reason) this.cb.onLog(`[MOUNT] ${res.reason}`);
          } else if (res.mount) {
            const msg = `Riding ${res.mount.name}!`;
            this.cb.onLog(`[MOUNT] ${msg}`);
            if (this.windowVisible) {
              this.windowVisible = false;
              this.stage3d.stop();
              this.cb.onClose();
            }
          }
        }
        return;
      }
    });
  }

  public render(): void {
    const snap = this.state.getSnapshot();

    // Auto-focus Mounts when the player only owns mounts (until they explicitly pick a tab)
    if (!this.userSelectedTab && snap.loaded && snap.ownedPetCount === 0 && snap.ownedMountCount > 0) {
      this.activeTab = "mounts";
    }

    // Preserve live WebGL canvas before updating DOM so 3D showcase never flashes or reloads
    const existingCanvas = this.mount.querySelector?.("canvas.cs-stage-canvas");
    if (existingCanvas && existingCanvas.parentElement) {
      existingCanvas.remove();
    }

    const ownedPets = getOwnedPetsOrdered(this.state);
    const ownedMounts = getOwnedMountsOrdered(this.state);

    let stageSpec: { kind: "pet" | "mount"; spec: PetSpec | MountSpec; tier: GachaVisualTier } | null =
      null;

    let bodyHtml = "";
    if (!snap.loaded) {
      bodyHtml = `<div class="cs-loading">Preparing your Companion Sanctuary…</div>`;
    } else if (this.activeTab === "pets") {
      const res = this.renderPetsShowcase(ownedPets, ownedMounts.length);
      bodyHtml = res.html;
      stageSpec = res.stage;
    } else {
      const res = this.renderMountsShowcase(ownedMounts, ownedPets.length);
      bodyHtml = res.html;
      stageSpec = res.stage;
    }

    const toastHtml = this.toast
      ? `<div class="cs-toast ${this.toastErr ? "is-err" : ""}" role="status" aria-live="polite">${escapeHtml(this.toast)}</div>`
      : "";

    const activeKind = this.activeTab === "mounts" ? "mount" : "pet";
    const hasOwnedInTab = this.activeTab === "mounts" ? ownedMounts.length > 0 : ownedPets.length > 0;

    this.mount.innerHTML = `
      <div class="cs-shell">
        <header class="cs-topbar">
          <div class="cs-brand">
            <span class="cs-brand-star" aria-hidden="true">✦</span>
            <span class="cs-brand-title">COMPANIONS</span>
          </div>
          <nav class="cs-seg-tabs" role="tablist" aria-label="Companion Collection">
            <button type="button" class="cs-seg-btn ${this.activeTab === "pets" ? "active" : ""}" data-comp-tab="pets" role="tab" aria-selected="${this.activeTab === "pets"}">
              <span class="cs-seg-ico" aria-hidden="true">🐾</span>
              <span>Pets</span>
              <em class="cs-seg-cnt">${ownedPets.length}</em>
            </button>
            <button type="button" class="cs-seg-btn ${this.activeTab === "mounts" ? "active" : ""}" data-comp-tab="mounts" role="tab" aria-selected="${this.activeTab === "mounts"}">
              <span class="cs-seg-ico" aria-hidden="true">🐎</span>
              <span>Mounts</span>
              <em class="cs-seg-cnt">${ownedMounts.length}</em>
            </button>
          </nav>
          <div class="cs-top-spacer"></div>
          ${
            hasOwnedInTab
              ? `<button type="button" class="cs-atelier-chip" data-open-atelier="${activeKind}" title="Discover more in Celestial Atelier (M)">
                  <span aria-hidden="true">✦</span>
                  <span>Atelier</span>
                </button>`
              : ""
          }
          <button type="button" class="cs-close-btn" data-comp-close="1" aria-label="Close Companions Showcase">✕</button>
        </header>
        <div class="cs-body">${bodyHtml}</div>
        ${toastHtml}
      </div>
    `;

    // Bind smooth horizontal drag-scroll on multi-owned collection dock & keep focused tile visible
    const rail = this.mount.querySelector?.<HTMLElement>(".cs-dock-rail");
    if (rail) {
      bindDragScroll(rail, "x");
      const focusedTile = rail.querySelector?.<HTMLElement>(".cs-tile.is-focused");
      if (focusedTile && typeof focusedTile.scrollIntoView === "function") {
        focusedTile.scrollIntoView({ block: "nearest", inline: "nearest" });
      }
    }

    // Re-attach or pause the live 3D showcase stage cleanly
    if (this.windowVisible && stageSpec) {
      const host = this.mount.querySelector?.<HTMLElement>(
        `[data-cs-stage-host="${stageSpec.kind}:${stageSpec.spec.id}"]`
      );
      if (host) {
        if (this.stage3d.isReadyFor(stageSpec.kind, stageSpec.spec.id)) {
          host.closest(".cs-stage-box")?.classList.add("is-3d-ready");
        }
        this.stage3d.mountAndShow(host, stageSpec.kind, stageSpec.spec, stageSpec.tier);
      } else {
        this.stage3d.pauseAndDetach();
      }
    } else {
      this.stage3d.pauseAndDetach();
    }
  }

  private renderEmptySanctuary(kind: "pet" | "mount", otherTabOwnedCount: number): string {
    const isPet = kind === "pet";
    const otherTab: CompanionTab = isPet ? "mounts" : "pets";
    const otherNoun = isPet
      ? otherTabOwnedCount === 1
        ? "Mount"
        : "Mounts"
      : otherTabOwnedCount === 1
        ? "Pet"
        : "Pets";

    return `
      <section class="cs-empty-sanctuary">
        <div class="cs-empty-card">
          ${renderEmptyEmblemSvg(kind)}
          <h2 class="cs-empty-title">${isPet ? "Your Pet Sanctuary Awaits" : "Your Mount Stable Awaits"}</h2>
          <p class="cs-empty-desc">
            ${
              isPet
                ? "Adopt a 3D companion from the Celestial Atelier to showcase them on your pedestal, trigger playful emotes, and summon them beside you in every realm."
                : "Adopt a 3D Riding Mount from the Celestial Atelier to display it on your showcase pedestal and ride across Astralyn with instant Quick Mount (V)."
            }
          </p>
          <div class="cs-empty-actions">
            <button type="button" class="cs-cta is-summon cs-empty-cta" data-open-atelier="${kind}">
              ✦ Browse ${isPet ? "Pets" : "Mounts"} in Celestial Atelier (M)
            </button>
            ${
              otherTabOwnedCount > 0
                ? `<button type="button" class="cs-secondary-btn" data-comp-tab="${otherTab}">
                    View Your ${otherTabOwnedCount} ${otherNoun} →
                  </button>`
                : ""
            }
          </div>
        </div>
      </section>
    `;
  }

  private renderPetsShowcase(
    ownedPets: readonly PetSpec[],
    ownedMountCount: number
  ): {
    html: string;
    stage: { kind: "pet"; spec: PetSpec; tier: GachaVisualTier } | null;
  } {
    if (ownedPets.length === 0) {
      return { html: this.renderEmptySanctuary("pet", ownedMountCount), stage: null };
    }

    const activePet = this.state.getActivePet();
    const focused = resolveFocusedOwned(ownedPets, this.focusedPetId, activePet?.id ?? null)!;
    this.focusedPetId = focused.id;

    const tier = getPetGachaTier(focused);
    const cat = getPetCategory(focused);
    const isActive = activePet?.id === focused.id;
    const prog = this.state.getPetProgress(focused.id);
    const displayName = prog.nickname || focused.name;
    const isRenamed = displayName !== focused.name;
    const isRenaming = this.renamingPetId === focused.id;
    const sfxAvailable = hasAnySfx(focused.sfx);

    const dockHtml =
      ownedPets.length > 1
        ? `
          <div class="cs-dock-wrap">
            <div class="cs-dock-head">
              <span class="cs-dock-label">YOUR COLLECTION · ${ownedPets.length}</span>
              <div class="cs-dock-arrows">
                <button type="button" class="cs-dock-arrow" data-dock-step="prev" aria-label="Scroll previous">‹</button>
                <button type="button" class="cs-dock-arrow" data-dock-step="next" aria-label="Scroll next">›</button>
              </div>
            </div>
            <div class="cs-dock-rail" role="listbox" aria-label="Owned Pets">
              ${ownedPets
                .map((p) => {
                  const pTier = getPetGachaTier(p);
                  const pActive = activePet?.id === p.id;
                  const pFocused = focused.id === p.id;
                  const pNick = this.state.getPetProgress(p.id).nickname || p.name;
                  return `
                    <button
                      type="button"
                      class="cs-tile tier-${pTier}${pFocused ? " is-focused" : ""}${pActive ? " is-active" : ""}"
                      data-focus-pet="${escapeHtml(p.id)}"
                      role="option"
                      aria-selected="${pFocused}"
                      title="${escapeHtml(pNick)} (Double-click to summon)"
                    >
                      <div class="cs-tile-media">
                        ${pActive ? `<span class="cs-tile-badge">✦ ON</span>` : ""}
                        <img class="cs-tile-img" src="${this.resolveIconUrl(p.iconPath)}" alt="${escapeHtml(pNick)}" loading="lazy" decoding="async" />
                      </div>
                      <span class="cs-tile-name">${escapeHtml(pNick)}</span>
                      <span class="cs-tile-beam" aria-hidden="true"></span>
                    </button>
                  `;
                })
                .join("")}
              <button type="button" class="cs-tile is-atelier" data-open-atelier="pet" title="Adopt more pets in Celestial Atelier (M)">
                <div class="cs-tile-media cs-tile-plus"><span>＋</span></div>
                <span class="cs-tile-name">Atelier</span>
              </button>
            </div>
          </div>
        `
        : "";

    const titleBlockHtml = isRenaming
      ? `
        <div class="cs-rename-row">
          <input id="cs-pet-rename-input" class="cs-rename-input" type="text" maxlength="24" value="${escapeHtml(displayName)}" aria-label="Pet nickname" />
          <button type="button" class="cs-rename-btn is-save" data-pet-rename-save="1" aria-label="Save nickname">✓</button>
          <button type="button" class="cs-rename-btn" data-pet-rename-cancel="1" aria-label="Cancel rename">✕</button>
        </div>
      `
      : `
        <div class="cs-title-row">
          <h2 class="cs-detail-name">${escapeHtml(displayName)}</h2>
          <button type="button" class="cs-rename-trigger" data-pet-rename-start="${escapeHtml(focused.id)}" title="Rename companion" aria-label="Rename ${escapeHtml(displayName)}">✎</button>
        </div>
        ${isRenamed ? `<div class="cs-species-sub">${escapeHtml(focused.name)}</div>` : ""}
      `;

    const html = `
      <div class="cs-showcase tier-${tier}${ownedPets.length === 1 ? " is-solo" : ""}">
        <section class="cs-hero-col">
          <div class="cs-stage-box tier-${tier}">
            <div class="cs-stage-bg" aria-hidden="true"></div>
            <div class="cs-stage-hud-top">
              <div class="cs-status-group">
                <span class="cs-status-pill ${isActive ? "is-live" : "is-owned"}">
                  ${isActive ? "✦ SUMMONED" : "✓ IN SANCTUARY"}
                </span>
                <span class="cs-stage-stars" aria-hidden="true">${TIER_STARS[tier]}</span>
              </div>
              <div class="cs-stage-tools">
                ${
                  sfxAvailable
                    ? `<button type="button" class="cs-tool-btn" data-stage-sfx="1" title="Play companion voice" aria-label="Play companion voice">🔊</button>`
                    : ""
                }
                <button type="button" class="cs-tool-btn" data-stage-reset="1" title="Reset 3D view" aria-label="Reset 3D view">↻</button>
              </div>
            </div>
            <div class="cs-stage-poster">
              <div class="cs-poster-ring" aria-hidden="true"></div>
              <img class="cs-poster-img" src="${this.resolveIconUrl(focused.iconPath)}" alt="${escapeHtml(displayName)}" />
            </div>
            <div class="cs-stage-host" data-cs-stage-host="pet:${escapeHtml(focused.id)}"></div>
            <div class="cs-stage-hint" aria-hidden="true">Drag to rotate 360° · Scroll to zoom · Tap to emote</div>
          </div>
          ${dockHtml}
        </section>

        <aside class="cs-detail-panel tier-${tier}">
          <div class="cs-detail-head">
            <div class="cs-avatar-badge">
              <img class="cs-avatar-img" src="${this.resolveIconUrl(focused.iconPath)}" alt="" />
            </div>
            <div class="cs-detail-ident">
              ${titleBlockHtml}
              <div class="cs-tag-row">
                <span class="cs-tag-pill">${CATEGORY_ICONS[cat]} ${escapeHtml(cat)}</span>
                <span class="cs-tag-pill">${focused.isFlying ? "🪽 Flying" : "🐾 Ground"}</span>
              </div>
            </div>
          </div>

          <p class="cs-detail-lore">${escapeHtml(getPetShowcaseTagline(focused))}</p>

          <div class="cs-cta-wrap">
            ${
              isActive
                ? `<button type="button" class="cs-cta is-dismiss" data-pet-dismiss="1">Dismiss Companion</button>`
                : `<button type="button" class="cs-cta is-summon" data-pet-summon-focused="${escapeHtml(focused.id)}">✦ Summon Companion</button>`
            }
          </div>

          <div class="cs-world-tip">
            <span class="cs-world-tip-ico" aria-hidden="true">✨</span>
            <span>Click your 3D pet in town to open its interactive Emote &amp; Pose wheel.</span>
          </div>

          <div class="cs-foot-hint">
            Drag the 3D pedestal to inspect from every angle
          </div>
        </aside>
      </div>
    `;

    return { html, stage: { kind: "pet", spec: focused, tier } };
  }

  private renderMountsShowcase(
    ownedMounts: readonly MountSpec[],
    ownedPetCount: number
  ): {
    html: string;
    stage: { kind: "mount"; spec: MountSpec; tier: GachaVisualTier } | null;
  } {
    if (ownedMounts.length === 0) {
      return { html: this.renderEmptySanctuary("mount", ownedPetCount), stage: null };
    }

    const snap = this.state.getSnapshot();
    const focused = resolveFocusedOwned(ownedMounts, this.focusedMountId, snap.selectedMount?.id ?? null)!;
    this.focusedMountId = focused.id;

    const tier = getMountGachaTier(focused);
    const isRidingThis = snap.mounted && snap.selectedMount?.id === focused.id;
    const sfxAvailable = hasAnySfx(focused.sfx);

    const dockHtml =
      ownedMounts.length > 1
        ? `
          <div class="cs-dock-wrap">
            <div class="cs-dock-head">
              <span class="cs-dock-label">YOUR STABLE · ${ownedMounts.length}</span>
              <div class="cs-dock-arrows">
                <button type="button" class="cs-dock-arrow" data-dock-step="prev" aria-label="Scroll previous">‹</button>
                <button type="button" class="cs-dock-arrow" data-dock-step="next" aria-label="Scroll next">›</button>
              </div>
            </div>
            <div class="cs-dock-rail" role="listbox" aria-label="Owned Mounts">
              ${ownedMounts
                .map((m) => {
                  const mTier = getMountGachaTier(m);
                  const mRiding = snap.mounted && snap.selectedMount?.id === m.id;
                  const mFocused = focused.id === m.id;
                  return `
                    <button
                      type="button"
                      class="cs-tile tier-${mTier}${mFocused ? " is-focused" : ""}${mRiding ? " is-active" : ""}"
                      data-focus-mount="${escapeHtml(m.id)}"
                      role="option"
                      aria-selected="${mFocused}"
                      title="${escapeHtml(m.name)} (Double-click to ride)"
                    >
                      <div class="cs-tile-media">
                        ${mRiding ? `<span class="cs-tile-badge">✦ RIDING</span>` : ""}
                        <img class="cs-tile-img" src="${this.resolveIconUrl(m.iconPath)}" alt="${escapeHtml(m.name)}" loading="lazy" decoding="async" />
                      </div>
                      <span class="cs-tile-name">${escapeHtml(m.name)}</span>
                      <span class="cs-tile-beam" aria-hidden="true"></span>
                    </button>
                  `;
                })
                .join("")}
              <button type="button" class="cs-tile is-atelier" data-open-atelier="mount" title="Discover more mounts in Celestial Atelier (M)">
                <div class="cs-tile-media cs-tile-plus"><span>＋</span></div>
                <span class="cs-tile-name">Atelier</span>
              </button>
            </div>
          </div>
        `
        : "";

    const html = `
      <div class="cs-showcase tier-${tier}${ownedMounts.length === 1 ? " is-solo" : ""}">
        <section class="cs-hero-col">
          <div class="cs-stage-box tier-${tier}">
            <div class="cs-stage-bg" aria-hidden="true"></div>
            <div class="cs-stage-hud-top">
              <div class="cs-status-group">
                <span class="cs-status-pill ${isRidingThis ? "is-live" : "is-owned"}">
                  ${isRidingThis ? "✦ RIDING" : "✓ IN STABLE"}
                </span>
                <span class="cs-stage-stars" aria-hidden="true">${TIER_STARS[tier]}</span>
              </div>
              <div class="cs-stage-tools">
                ${
                  sfxAvailable
                    ? `<button type="button" class="cs-tool-btn" data-stage-sfx="1" title="Play mount sound" aria-label="Play mount sound">🔊</button>`
                    : ""
                }
                <button type="button" class="cs-tool-btn" data-stage-reset="1" title="Reset 3D view" aria-label="Reset 3D view">↻</button>
              </div>
            </div>
            <div class="cs-stage-poster">
              <div class="cs-poster-ring" aria-hidden="true"></div>
              <img class="cs-poster-img" src="${this.resolveIconUrl(focused.iconPath)}" alt="${escapeHtml(focused.name)}" />
            </div>
            <div class="cs-stage-host" data-cs-stage-host="mount:${escapeHtml(focused.id)}"></div>
            <div class="cs-stage-hint" aria-hidden="true">Drag to rotate 360° · Scroll to zoom · Tap for flourish</div>
          </div>
          ${dockHtml}
        </section>

        <aside class="cs-detail-panel tier-${tier}">
          <div class="cs-detail-head">
            <div class="cs-avatar-badge">
              <img class="cs-avatar-img" src="${this.resolveIconUrl(focused.iconPath)}" alt="" />
            </div>
            <div class="cs-detail-ident">
              <h2 class="cs-detail-name">${escapeHtml(focused.name)}</h2>
              <div class="cs-tag-row">
                <span class="cs-tag-pill">🐎 ${escapeHtml(focused.subtitle)}</span>
                <span class="cs-tag-pill">⚡ ${escapeHtml(focused.specialMoveLabel)}</span>
              </div>
            </div>
          </div>

          <p class="cs-detail-lore">${escapeHtml(focused.description)}</p>

          <div class="cs-cta-wrap">
            <button
              type="button"
              class="cs-cta ${isRidingThis ? "is-dismiss" : "is-summon"}"
              data-mount-toggle-active="1"
              ${snap.pvpLocked ? "disabled" : ""}
            >
              ${isRidingThis ? "⬇ Dismount (V)" : "🐎 Ride Mount (V)"}
            </button>
          </div>
          ${snap.pvpLocked ? `<div class="cs-pvp-lock">Mounts are disabled inside Competitive PvP Arena.</div>` : ""}

          <div class="cs-world-tip">
            <span class="cs-world-tip-ico" aria-hidden="true">🐎</span>
            <span>Click your 3D mount while riding in town to open its Pose &amp; Action wheel.</span>
          </div>

          <div class="cs-foot-hint">
            Press <b>V</b> anytime in town for instant Quick Mount
          </div>
        </aside>
      </div>
    `;

    return { html, stage: { kind: "mount", spec: focused, tier } };
  }
}
