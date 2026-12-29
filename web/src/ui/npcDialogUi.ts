/**
 * Town NPC Floating Overhead Nameplates & Interactive Service Dialog (`npcDialogUi.ts`).
 *
 * Displays non-blocking 3D-tracked NPC nameplates above nearby Town/Rest-Area/Guild-Hall NPCs,
 * a crisp `[F] Talk to <NPC>` proximity prompt, and a rich dialogue card with 1-click access
 * to Sparring Rooms (Camilla/Lowe), Guild & Guild Hall (Ariel/Chiefs), Cash Shop, Item Bag,
 * and World Travel (Glave).
 */
import type {
  NpcServiceId,
  ProjectedNpcPlate,
  TownNpcPlacement,
} from "../npcs/types";
import { getNpcPortraitUrl, sanitizeBrandText } from "../branding/brandIdentity.ts";
import { resolveCdnAssetUrl } from "../net/cdnAssetUrl.ts";
import { getNpcRoleBadge } from "../icons/npcRoleEmblems.ts";

export interface NpcDialogCallbacks {
  onOpenService: (service: NpcServiceId, npc: TownNpcPlacement) => void;
  onTalk: (npc: TownNpcPlacement) => void;
  onBye: (npc: TownNpcPlacement) => void;
}

const SERVICE_META: Record<NpcServiceId, { label: string; icon: string; cls: string }> = {
  sparring: { label: "Story Rooms", icon: "🎭", cls: "svc-sparring" },
  guild: { label: "Guild & Hall", icon: "🏰", cls: "svc-guild" },
  shop: { label: "Boutique / Shop", icon: "🛍", cls: "svc-shop" },
  bag: { label: "Item Bag & Gear", icon: "🎒", cls: "svc-bag" },
  world_travel: { label: "World Travel", icon: "🗺", cls: "svc-world" },
  talk: { label: "Chat", icon: "💬", cls: "svc-talk" },
};

const ROLE_ICON: Record<string, string> = {
  sparring: "🎭",
  guild: "🏰",
  shop: "🛍",
  blacksmith: "🔨",
  alchemist: "⚗",
  chief: "👑",
  bank: "🏦",
  portal: "🌀",
  post: "✉",
  board: "📋",
  scout: "🧭",
};

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

interface CachedNpcPlate {
  el: HTMLButtonElement;
  lastX: number;
  lastY: number;
  lastInRange: boolean;
  lastVisible: boolean;
  stamp: number;
}

export class NpcDialogController {
  private readonly platesRoot: HTMLElement;
  private readonly promptBtn: HTMLButtonElement;
  private readonly dialogRoot: HTMLElement;
  private readonly cb: NpcDialogCallbacks;

  private readonly plateEntries = new Map<string, CachedNpcPlate>();
  private frameStamp = 0;
  private activeNpc: TownNpcPlacement | null = null;
  private nearbyNpc: TownNpcPlacement | null = null;
  private lastPromptHouseId: string | null = null;
  private lastPromptHidden = true;

  constructor(
    platesRoot: HTMLElement,
    promptBtn: HTMLButtonElement,
    dialogRoot: HTMLElement,
    cb: NpcDialogCallbacks
  ) {
    this.platesRoot = platesRoot;
    this.promptBtn = promptBtn;
    this.dialogRoot = dialogRoot;
    this.cb = cb;

    this.promptBtn.addEventListener("click", () => {
      if (this.nearbyNpc) this.openDialog(this.nearbyNpc);
    });

    this.dialogRoot.addEventListener("click", (e) => {
      const target = e.target as HTMLElement | null;
      if (!target) return;
      if (target.closest("[data-npc-close]")) {
        this.closeDialog();
        return;
      }
      const svcBtn = target.closest<HTMLButtonElement>("[data-npc-service]");
      if (svcBtn?.dataset.npcService && this.activeNpc) {
        const svc = svcBtn.dataset.npcService as NpcServiceId;
        const npc = this.activeNpc;
        this.closeDialog(false);
        this.cb.onOpenService(svc, npc);
      }
    });
  }

  public isOpen(): boolean {
    return this.activeNpc !== null;
  }

  public getNearbyNpc(): TownNpcPlacement | null {
    return this.nearbyNpc;
  }

  public openNearby(): boolean {
    if (!this.nearbyNpc) return false;
    this.openDialog(this.nearbyNpc);
    return true;
  }

  public openDialog(npc: TownNpcPlacement): void {
    this.activeNpc = npc;
    this.cb.onTalk(npc);
    if (!this.lastPromptHidden) {
      this.promptBtn.hidden = true;
      this.lastPromptHidden = true;
    }
    const badge = getNpcRoleBadge(npc.role);
    const portraitUrl = getNpcPortraitUrl(npc.name);
    const resolvedPortraitUrl = portraitUrl ? resolveCdnAssetUrl(portraitUrl) : null;
    const avatarHtml = resolvedPortraitUrl
      ? `<div class="npc-dlg-portrait"><img src="${resolvedPortraitUrl}" alt="${escapeHtml(npc.name)}" onerror="this.src='${badge.svgUri}'" /></div>`
      : `<div class="npc-dlg-portrait npc-dlg-emblem"><img src="${badge.svgUri}" alt="${escapeHtml(npc.role)}" /></div>`;

    const actionsHtml = npc.services
      .map((svc) => {
        const m = SERVICE_META[svc] ?? SERVICE_META.talk;
        return `<button type="button" class="npc-svc-btn ${m.cls}" data-npc-service="${svc}">
          <span>${m.icon}</span> ${escapeHtml(m.label)}
        </button>`;
      })
      .join("");

    this.dialogRoot.innerHTML = `
      <div class="npc-dlg-card" data-npc-role="${escapeHtml(npc.role)}" style="--npc-accent:${badge.accentHex};">
        <div class="npc-dlg-head">
          <div class="npc-dlg-who">
            ${avatarHtml}
            <div>
              <div class="npc-dlg-name">${escapeHtml(npc.name)}</div>
              <div class="npc-dlg-title">${escapeHtml(sanitizeBrandText(npc.title))}</div>
            </div>
          </div>
          <button type="button" class="npc-dlg-close" data-npc-close="1" aria-label="Close NPC Dialog">×</button>
        </div>
        <p class="npc-dlg-text">${escapeHtml(sanitizeBrandText(npc.greeting))}</p>
        <div class="npc-dlg-actions">
          ${actionsHtml}
          <button type="button" class="npc-svc-btn svc-bye" data-npc-close="1">Farewell</button>
        </div>
      </div>
    `;
    this.dialogRoot.classList.add("is-open");
  }

  public closeDialog(playBye = true): void {
    if (!this.activeNpc) return;
    const prev = this.activeNpc;
    this.activeNpc = null;
    this.dialogRoot.classList.remove("is-open");
    if (playBye) {
      this.cb.onBye(prev);
    }
  }

  public syncFrame(
    nearestInRange: TownNpcPlacement | null,
    plates: readonly ProjectedNpcPlate[],
    npcLookup: (houseId: string) => TownNpcPlacement | undefined,
    suppressUi: boolean
  ): void {
    this.nearbyNpc = suppressUi ? null : nearestInRange;

    const shouldHidePrompt = suppressUi || this.activeNpc !== null || !nearestInRange;
    if (shouldHidePrompt) {
      if (!this.lastPromptHidden) {
        this.promptBtn.hidden = true;
        this.lastPromptHidden = true;
      }
    } else {
      if (this.lastPromptHouseId !== nearestInRange.house_id) {
        this.lastPromptHouseId = nearestInRange.house_id;
        const badge = getNpcRoleBadge(nearestInRange.role);
        this.promptBtn.innerHTML = `<span class="npc-pr-key">F</span>
          <img class="npc-pr-emblem" src="${badge.svgUri}" alt="" aria-hidden="true" />
          <span class="npc-pr-copy">
            <b>${escapeHtml(nearestInRange.name)}</b>
            <small>${escapeHtml(sanitizeBrandText(nearestInRange.title))}</small>
          </span>`;
      }
      if (this.lastPromptHidden) {
        this.promptBtn.hidden = false;
        this.lastPromptHidden = false;
      }
    }

    const stamp = ++this.frameStamp;
    if (!suppressUi) {
      for (let i = 0; i < plates.length; i++) {
        const pl = plates[i];
        let entry = this.plateEntries.get(pl.houseId);
        if (!entry) {
          const el = document.createElement("button");
          el.type = "button";
          el.className = "npc-overhead-plate";
          const icon = ROLE_ICON[pl.role] ?? "💬";
          el.innerHTML = `<span class="npc-op-title">${icon} ${escapeHtml(sanitizeBrandText(pl.title))}</span><span class="npc-op-name">${escapeHtml(pl.name)}</span>`;
          const hid = pl.houseId;
          el.addEventListener("click", () => {
            const found = npcLookup(hid);
            if (found) this.openDialog(found);
          });
          this.platesRoot.appendChild(el);
          entry = {
            el,
            lastX: -9999,
            lastY: -9999,
            lastInRange: false,
            lastVisible: false,
            stamp,
          };
          this.plateEntries.set(hid, entry);
        }
        entry.stamp = stamp;
        if (entry.lastInRange !== pl.inRange) {
          entry.el.classList.toggle("is-near", pl.inRange);
          entry.lastInRange = pl.inRange;
        }
        const rx = Math.round(pl.screenX * 2) * 0.5;
        const ry = Math.round(pl.screenY * 2) * 0.5;
        if (!entry.lastVisible || Math.abs(rx - entry.lastX) >= 0.5 || Math.abs(ry - entry.lastY) >= 0.5) {
          entry.el.style.transform = `translate3d(${rx}px, ${ry}px, 0) translate(-50%, -100%)`;
          entry.lastX = rx;
          entry.lastY = ry;
        }
        if (!entry.lastVisible) {
          entry.el.style.display = "flex";
          entry.lastVisible = true;
        }
      }
    }

    for (const [id, entry] of this.plateEntries.entries()) {
      if (entry.stamp !== stamp) {
        entry.el.remove();
        this.plateEntries.delete(id);
      }
    }
  }
}
