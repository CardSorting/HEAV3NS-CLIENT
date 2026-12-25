/**
 * Mount-Anchored Weightless Floating Pose & Action Radial Halo (`mountPosePopoverUi.ts`).
 *
 * Exact architectural sibling of `PosePickerUi` (hero poses) and `PetEmotePopoverUi` (pet emotes):
 *   - Clicking or tapping directly on your live 3D Riding Mount (or rider while mounted) in town
 *     blooms floating translucent action orbs in a clean overhead semicircular arc (`-158°` to `-22°`)
 *     outside the mount's silhouette — zero opaque modal boxes, zero 3D occlusion.
 *   - Dynamically curates EVERY authentic KOG pose & action that the mounted steed can produce
 *     from its live `MountSpec` (`WaitHabit` Flourish, `SitWait`/`StandUp` Rest toggle, authentic
 *     named `Attack_Z` / `Attack_X` / `Skill_C` actions, `Start` Entrance, `Dash` Boost pose,
 *     `JumpUp` Leap, conditional `AirDash` / `DubleJump` / `Pass_Dahs` stunts, and 1-tap `Dismount`).
 *   - Browsable in clean 5-orb pages via weightless `‹` / `›` wings, plus a golden `🐎` wing
 *     to open the Companions Showcase (`U`).
 *   - Clicking any orb triggers a golden `.is-triggered` bloom, plays the real KOG animation + SFX
 *     on the live 3D mount, and dissolves the halo cleanly in `180ms` for unobstructed immersion.
 */
import type { CompanionState } from "../companions/companionState.ts";
import type { MountCommandType, MountSpec } from "../companions/types.ts";
import {
  computeRadialArcLayout,
  RADIAL_PAGE_SIZE,
  type PlayerScreenAnchor,
  type RadialArcLayout,
} from "./posePickerUi.ts";

export interface MountPosePopoverCallbacks {
  onOpenCompanions: () => void;
  onLog: (msg: string) => void;
  getActiveHold?: () => "sit" | null;
}

export type MountRadialActionId = MountCommandType | "dismount";

export interface MountRadialActionSpec {
  id: MountRadialActionId;
  icon: string;
  label: string;
  category: "pose" | "action" | "stunt" | "control";
  /** Optional clip keys (lowercase) checked against `mount.clips`; omitted = always available. */
  requiredAnyClip?: readonly string[];
  holdKind?: "sit";
}

function findMountAttackLabel(mount: MountSpec | null, key: string, fallback: string): string {
  const match = mount?.attacks?.find((a) => a.key.toUpperCase() === key.toUpperCase());
  const clean = match?.name?.trim();
  return clean && clean.length > 0 ? clean : fallback;
}

/**
 * Pure helper building paginated 5-orb radial action pages containing ALL authentic poses & actions
 * that `mount` can perform based on its actual KOG clips & `attacks` metadata.
 */
export function buildMountRadialActionPages(
  mount: MountSpec | null,
  pageSize = RADIAL_PAGE_SIZE
): MountRadialActionSpec[][] {
  if (!mount) return [[]];
  const safeSize = Math.max(1, Math.floor(pageSize));
  const clipSet = new Set((mount.clips ?? []).map((c) => c.toLowerCase()));

  const candidates: MountRadialActionSpec[] = [
    // Page 1: Signature Poses & Named Mount Actions
    {
      id: "habit",
      icon: "✨",
      label: "Flourish",
      category: "pose",
      requiredAnyClip: ["waithabit", "start"],
    },
    {
      id: "sit",
      icon: "🪑",
      label: "Rest",
      category: "pose",
      requiredAnyClip: ["sitwait", "sitready", "sitdown"],
      holdKind: "sit",
    },
    {
      id: "attack_z",
      icon: "⚡",
      label: findMountAttackLabel(mount, "Z", "Strike"),
      category: "action",
      requiredAnyClip: ["attack_z"],
    },
    {
      id: "attack_x",
      icon: "🎯",
      label: findMountAttackLabel(mount, "X", "Burst"),
      category: "action",
      requiredAnyClip: ["attack_x"],
    },
    {
      id: "skill_c",
      icon: "🌟",
      label: findMountAttackLabel(mount, "C", "Special"),
      category: "action",
      requiredAnyClip: ["skill_c"],
    },
    // Page 2: Entrance, Motion Poses, Mount-Specific Stunts & Dismount
    {
      id: "start",
      icon: "🎬",
      label: "Entrance",
      category: "pose",
      requiredAnyClip: ["start"],
    },
    {
      id: "dash",
      icon: "💨",
      label: mount.specialMoveLabel?.trim() || "Gallop",
      category: "stunt",
      requiredAnyClip: ["dash", "walk"],
    },
    {
      id: "jump",
      icon: "🦘",
      label: "Leap",
      category: "stunt",
      requiredAnyClip: ["jumpup", "dashjump"],
    },
    {
      id: "air_dash",
      icon: "🌪️",
      label: "Air Dash",
      category: "stunt",
      requiredAnyClip: ["airdash"],
    },
    {
      id: "double_jump",
      icon: "🪽",
      label: "Double Jump",
      category: "stunt",
      requiredAnyClip: ["dublejump"],
    },
    {
      id: "pass_dash",
      icon: "⚡",
      label: "Turbo Pass",
      category: "stunt",
      requiredAnyClip: ["pass_dahs"],
    },
    {
      id: "dismount",
      icon: "⬇",
      label: "Dismount",
      category: "control",
    },
  ];

  const available = candidates.filter((spec) => {
    if (!spec.requiredAnyClip || spec.requiredAnyClip.length === 0) return true;
    if (clipSet.size === 0) return true;
    return spec.requiredAnyClip.some((k) => clipSet.has(k));
  });

  const pages: MountRadialActionSpec[][] = [];
  for (let i = 0; i < available.length; i += safeSize) {
    pages.push(available.slice(i, i + safeSize));
  }
  return pages.length > 0 ? pages : [[]];
}

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

export class MountPosePopoverUi {
  private readonly mountEl: HTMLElement | null;
  private readonly state: CompanionState;
  private readonly cb: MountPosePopoverCallbacks;

  private openState = false;
  private pageIndex = 0;
  private closingTimer: number | null = null;
  private lastAnchor: PlayerScreenAnchor | null = null;
  private lastLayoutSig = "";

  private orbButtons: HTMLButtonElement[] = [];
  private prevBtnEl: HTMLButtonElement | null = null;
  private nextBtnEl: HTMLButtonElement | null = null;
  private manageBtnEl: HTMLButtonElement | null = null;
  private badgeEl: HTMLElement | null = null;

  constructor(
    mountEl: HTMLElement | null,
    state: CompanionState,
    cb: MountPosePopoverCallbacks
  ) {
    this.mountEl = mountEl;
    this.state = state;
    this.cb = cb;

    this.state.onChange(() => {
      if (!this.state.isMounted()) {
        this.close();
      } else if (this.openState && this.closingTimer === null) {
        this.render();
      }
    });

    if (typeof window !== "undefined") {
      window.addEventListener("resize", () => {
        if (this.openState) this.applyLayoutPositions(true);
      });
    }
  }

  public isOpen(): boolean {
    return this.openState;
  }

  private cancelClosingTimer(): void {
    if (this.closingTimer !== null && typeof window !== "undefined") {
      window.clearTimeout(this.closingTimer);
      this.closingTimer = null;
    }
  }

  public open(anchor?: PlayerScreenAnchor): void {
    if (!this.state.isMounted() || !this.mountEl) return;
    this.cancelClosingTimer();
    if (anchor) this.lastAnchor = anchor;
    this.openState = true;
    this.pageIndex = 0;
    this.lastLayoutSig = "";
    this.mountEl.hidden = false;
    this.mountEl.classList.remove("is-closing");
    this.mountEl.classList.add("open");
    this.render();
  }

  public close(): void {
    this.cancelClosingTimer();
    if (!this.openState) return;
    this.openState = false;
    this.lastLayoutSig = "";
    if (this.mountEl) {
      this.mountEl.classList.remove("open", "is-closing");
      this.mountEl.hidden = true;
      this.mountEl.innerHTML = "";
    }
    this.orbButtons = [];
    this.prevBtnEl = null;
    this.nextBtnEl = null;
    this.manageBtnEl = null;
    this.badgeEl = null;
  }

  private fadeCloseForAtmosphere(): void {
    if (!this.openState || !this.mountEl) return;
    this.cancelClosingTimer();
    this.mountEl.classList.add("is-closing");
    if (typeof window !== "undefined") {
      this.closingTimer = window.setTimeout(() => {
        this.closingTimer = null;
        this.close();
      }, 180);
    } else {
      this.close();
    }
  }

  public toggle(anchor?: PlayerScreenAnchor): void {
    if (this.openState && this.closingTimer === null) {
      this.close();
    } else {
      this.open(anchor);
    }
  }

  /** Instant signature mount flourish (used for right-click directly on 3D mount). */
  public triggerQuickFlourish(): void {
    if (!this.state.isMounted()) return;
    const mount = this.state.getSelectedMount();
    if (this.state.issueMountCommand("habit") && mount) {
      this.cb.onLog(`[MOUNT] ${mount.name} · Flourish!`);
    }
  }

  /** 60fps in-place position sync tracking the mounted hero's projected screen anchor (zero DOM rebuilds). */
  public updateAnchor(anchor: PlayerScreenAnchor): void {
    this.lastAnchor = anchor;
    if (!this.openState) return;
    if (!anchor.visible || !this.state.isMounted()) {
      if (this.mountEl) this.mountEl.hidden = true;
      return;
    }
    if (this.mountEl) this.mountEl.hidden = false;
    this.applyLayoutPositions(false);
  }

  private computeActiveLayout(orbCount: number): RadialArcLayout {
    const vw = typeof window !== "undefined" ? Math.max(320, window.innerWidth || 1280) : 1280;
    const vh = typeof window !== "undefined" ? Math.max(320, window.innerHeight || 720) : 720;
    const compact = vw <= 760 || vh <= 540;
    const orbSizePx = compact ? 56 : 64;
    const margin = compact ? 10 : 18;

    const a = this.lastAnchor;
    const anchorX = a?.visible ? a.x : vw * 0.5;
    const rawAnchorY = a?.visible
      ? a.headY + Math.min(34, Math.max(12, a.charHeightPx * 0.14))
      : vh * 0.46;
    const desiredRadius = a?.visible
      ? Math.max(compact ? 136 : 168, a.radiusPx * 1.15)
      : compact
        ? 138
        : 168;

    return computeRadialArcLayout(orbCount, anchorX, rawAnchorY, desiredRadius, vw, vh, orbSizePx, {
      left: margin,
      right: vw - margin,
      top: compact ? 14 : 24,
      bottom: vh - (compact ? 24 : 34),
    });
  }

  private applyLayoutPositions(force: boolean): void {
    const n = this.orbButtons.length;
    if (n === 0) return;
    const vw = typeof window !== "undefined" ? window.innerWidth || 1280 : 1280;
    const vh = typeof window !== "undefined" ? window.innerHeight || 720 : 720;
    const layout = this.computeActiveLayout(n);
    const sig = `${Math.round(layout.centerX * 2)}:${Math.round(layout.centerY * 2)}:${Math.round(
      layout.radiusX * 2
    )}:${Math.round(layout.radiusY * 2)}:${vw}x${vh}:${n}`;
    if (!force && sig === this.lastLayoutSig) return;
    this.lastLayoutSig = sig;

    for (let i = 0; i < n; i++) {
      const btn = this.orbButtons[i];
      const pt = layout.orbs[i];
      if (!btn || !pt) continue;
      btn.style.left = `${pt.x.toFixed(1)}px`;
      btn.style.top = `${pt.y.toFixed(1)}px`;
      btn.style.width = `${layout.orbSizePx}px`;
      btn.style.height = `${layout.orbSizePx}px`;
    }

    if (this.prevBtnEl) {
      this.prevBtnEl.style.left = `${layout.prevBtn.x.toFixed(1)}px`;
      this.prevBtnEl.style.top = `${layout.prevBtn.y.toFixed(1)}px`;
    }
    if (this.nextBtnEl) {
      this.nextBtnEl.style.left = `${layout.nextBtn.x.toFixed(1)}px`;
      this.nextBtnEl.style.top = `${layout.nextBtn.y.toFixed(1)}px`;
    }
    if (this.manageBtnEl) {
      this.manageBtnEl.style.left = `${layout.pinBtn.x.toFixed(1)}px`;
      this.manageBtnEl.style.top = `${layout.pinBtn.y.toFixed(1)}px`;
    }
    if (this.badgeEl) {
      const topOrbY = Math.min(...layout.orbs.map((o) => o.y)) - layout.orbSizePx * 0.5 - 12;
      const badgeY = Math.max(18, topOrbY);
      this.badgeEl.style.left = `${layout.centerX.toFixed(1)}px`;
      this.badgeEl.style.top = `${badgeY.toFixed(1)}px`;
    }
  }

  private handleSelectAction(spec: MountRadialActionSpec, clickedBtn?: HTMLButtonElement): void {
    if (clickedBtn) {
      clickedBtn.classList.add("is-triggered");
    }
    const mount = this.state.getSelectedMount();
    if (!mount || !this.state.isMounted()) return;

    if (spec.id === "dismount") {
      this.state.dismount();
      this.cb.onLog(`[MOUNT] Dismounted ${mount.name}.`);
      this.close();
      return;
    }

    const activeHold = this.cb.getActiveHold?.() ?? null;
    const cmd: MountCommandType =
      spec.holdKind === "sit" && activeHold === "sit" ? "stand" : spec.id;

    if (this.state.issueMountCommand(cmd)) {
      const label = cmd === "stand" ? "Stand Up" : spec.label;
      this.cb.onLog(`[MOUNT] ${mount.name} · ${label}!`);
    }
    this.fadeCloseForAtmosphere();
  }

  private render(): void {
    if (!this.openState || !this.mountEl) return;
    const mount = this.state.getSelectedMount();
    if (!mount || !this.state.isMounted()) return;

    const activeHold = this.cb.getActiveHold?.() ?? null;
    const pages = buildMountRadialActionPages(mount, RADIAL_PAGE_SIZE);
    const totalPages = Math.max(1, pages.length);
    if (this.pageIndex >= totalPages) this.pageIndex = 0;
    if (this.pageIndex < 0) this.pageIndex = totalPages - 1;
    const currentPage = pages[this.pageIndex] ?? [];

    const orbsHtml = currentPage
      .map((item, idx) => {
        const isHeld = Boolean(item.holdKind === "sit" && activeHold === "sit");
        const iconGlyph = isHeld ? "🧍" : item.icon;
        const shortLabel = isHeld ? "Stand Up" : item.label;
        const tooltip = `${mount.name} · ${shortLabel}`;
        return `
          <button
            type="button"
            class="pp-orb mp-orb${isHeld ? " is-active" : ""}${item.id === "dismount" ? " is-dismount" : ""}"
            data-mount-orb="${escapeHtml(item.id)}"
            style="--pp-orb-i:${idx}"
            title="${escapeHtml(tooltip)}"
            aria-label="${escapeHtml(tooltip)}"
          >
            <span class="pp-orb-ico" aria-hidden="true">${iconGlyph}</span>
            <span class="mp-orb-lbl">${escapeHtml(shortLabel)}</span>
          </button>
        `;
      })
      .join("");

    const wingsHtml =
      totalPages > 1
        ? `
          <button type="button" class="pp-wing-btn" data-mount-page="prev" title="Previous Mount Actions (${this.pageIndex + 1}/${totalPages})" aria-label="Previous Mount Actions">‹</button>
          <button type="button" class="pp-wing-btn" data-mount-page="next" title="More Mount Actions (${this.pageIndex + 1}/${totalPages})" aria-label="More Mount Actions">›</button>
        `
        : "";

    const manageHtml = `<button type="button" class="pp-wing-btn is-gold" data-mount-manage="1" title="${escapeHtml(`${mount.name} · Open Companions Showcase (U)`)}" aria-label="Open Companions Showcase">🐎</button>`;

    const badgeHtml = `
      <div class="mp-halo-badge" aria-hidden="true">
        <span>🐎 ${escapeHtml(mount.name)}</span>
        ${totalPages > 1 ? `<em>${this.pageIndex + 1}/${totalPages}</em>` : ""}
      </div>
    `;

    this.mountEl.innerHTML = `
      <div class="pp-radial-stage" role="dialog" aria-label="${escapeHtml(mount.name)} Poses and Actions">
        ${badgeHtml}
        ${orbsHtml}
        ${wingsHtml}
        ${manageHtml}
      </div>
    `;

    this.orbButtons = Array.from(this.mountEl.querySelectorAll<HTMLButtonElement>(".pp-orb"));
    this.prevBtnEl = this.mountEl.querySelector<HTMLButtonElement>('[data-mount-page="prev"]');
    this.nextBtnEl = this.mountEl.querySelector<HTMLButtonElement>('[data-mount-page="next"]');
    this.manageBtnEl = this.mountEl.querySelector<HTMLButtonElement>('[data-mount-manage="1"]');
    this.badgeEl = this.mountEl.querySelector<HTMLElement>(".mp-halo-badge");

    this.orbButtons.forEach((btn, idx) => {
      const spec = currentPage[idx];
      if (!spec) return;
      btn.addEventListener("pointerdown", (e) => e.stopPropagation());
      btn.onclick = (e) => {
        e.stopPropagation();
        this.handleSelectAction(spec, btn);
      };
    });

    this.prevBtnEl?.addEventListener("pointerdown", (e) => e.stopPropagation());
    this.prevBtnEl?.addEventListener("click", (e) => {
      e.stopPropagation();
      this.pageIndex = (this.pageIndex - 1 + totalPages) % totalPages;
      this.render();
    });

    this.nextBtnEl?.addEventListener("pointerdown", (e) => e.stopPropagation());
    this.nextBtnEl?.addEventListener("click", (e) => {
      e.stopPropagation();
      this.pageIndex = (this.pageIndex + 1) % totalPages;
      this.render();
    });

    this.manageBtnEl?.addEventListener("pointerdown", (e) => e.stopPropagation());
    this.manageBtnEl?.addEventListener("click", (e) => {
      e.stopPropagation();
      this.close();
      this.cb.onOpenCompanions();
    });

    this.applyLayoutPositions(true);
  }
}
