/**
 * Celestial Quick Command Palette (`commandPalette.ts`).
 *
 * Modern spotlight launcher (`Ctrl+K` / `Cmd+K`) giving players instant
 * keyboard- or tap-driven access to every Astralyn realm warp, Lyria 4
 * Jukebox track, sky/weather preset, Photo Mode, Astral Card & Passport,
 * Story Rooms, Celestial Atelier, Companions, and Wardrobe.
 */

export interface CommandPaletteItem {
  id: string;
  group: "Actions" | "Realms" | "Jukebox" | "Atmosphere";
  icon: string;
  label: string;
  hint?: string;
  keywords?: string;
  run: () => void;
}

export function filterCommandItems(
  items: readonly CommandPaletteItem[],
  query: string
): CommandPaletteItem[] {
  const q = String(query || "").toLowerCase().trim();
  if (!q) return items.slice(0, 28);
  const scored: Array<{ item: CommandPaletteItem; score: number }> = [];
  for (const item of items) {
    const lbl = item.label.toLowerCase();
    const grp = item.group.toLowerCase();
    const kw = (item.keywords ?? "").toLowerCase();
    const hint = (item.hint ?? "").toLowerCase();
    let score = 0;
    if (lbl.startsWith(q)) score = 100;
    else if (lbl.includes(q)) score = 70;
    else if (hint.includes(q)) score = 45;
    else if (grp.includes(q)) score = 35;
    else if (kw.includes(q)) score = 30;
    if (score > 0) scored.push({ item, score });
  }
  scored.sort((a, b) => b.score - a.score || a.item.label.localeCompare(b.item.label));
  return scored.slice(0, 28).map((s) => s.item);
}

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

export class CommandPaletteController {
  private readonly root: HTMLElement | null;
  private readonly getItems: () => CommandPaletteItem[];
  private readonly onClickSfx?: () => void;
  private query = "";
  private activeIdx = 0;
  private filtered: CommandPaletteItem[] = [];

  constructor(
    root: HTMLElement | null,
    getItems: () => CommandPaletteItem[],
    onClickSfx?: () => void
  ) {
    this.root = root;
    this.getItems = getItems;
    this.onClickSfx = onClickSfx;
  }

  public isOpen(): boolean {
    return Boolean(this.root && !this.root.hidden);
  }

  public open(): void {
    if (!this.root) return;
    this.query = "";
    this.activeIdx = 0;
    this.root.hidden = false;
    this.renderShell();
    this.updateList();
    this.root.querySelector<HTMLInputElement>("[data-cmd-inp]")?.focus();
  }

  public close(): void {
    if (!this.root) return;
    this.root.hidden = true;
  }

  public toggle(): void {
    if (this.isOpen()) this.close();
    else this.open();
  }

  private renderShell(): void {
    if (!this.root) return;
    this.root.innerHTML = `
      <div class="h3-cmd-backdrop" data-cmd-close></div>
      <div class="h3-cmd-card">
        <div class="h3-cmd-head">
          <span class="h3-cmd-ico" aria-hidden="true">✦</span>
          <input class="h3-cmd-inp" data-cmd-inp placeholder="Jump to realm, soundtrack, sky mood, or menu..." autocomplete="off" aria-label="Search commands" />
          <kbd class="h3-cmd-kbd">ESC</kbd>
        </div>
        <div class="h3-cmd-list" data-cmd-list role="listbox"></div>
        <div class="h3-cmd-foot">
          <span>↑↓ Navigate</span>
          <span>↵ Select</span>
          <span>Ctrl+K Toggle</span>
        </div>
      </div>
    `;
    this.root.querySelector("[data-cmd-close]")?.addEventListener("click", () => this.close());
    const inp = this.root.querySelector<HTMLInputElement>("[data-cmd-inp]");
    inp?.addEventListener("input", () => {
      this.query = inp.value;
      this.activeIdx = 0;
      this.updateList();
    });
    inp?.addEventListener("keydown", (e) => {
      if (e.key === "ArrowDown") {
        e.preventDefault();
        if (this.filtered.length > 0) {
          this.activeIdx = (this.activeIdx + 1) % this.filtered.length;
          this.updateList();
        }
      } else if (e.key === "ArrowUp") {
        e.preventDefault();
        if (this.filtered.length > 0) {
          this.activeIdx = (this.activeIdx - 1 + this.filtered.length) % this.filtered.length;
          this.updateList();
        }
      } else if (e.key === "Enter") {
        e.preventDefault();
        this.runIndex(this.activeIdx);
      } else if (e.key === "Escape") {
        e.preventDefault();
        this.close();
      }
    });
  }

  private updateList(): void {
    const listEl = this.root?.querySelector<HTMLElement>("[data-cmd-list]");
    if (!listEl) return;
    this.filtered = filterCommandItems(this.getItems(), this.query);
    if (this.filtered.length === 0) {
      listEl.innerHTML = `<div class="h3-cmd-empty">No matching Astralyn command found.</div>`;
      return;
    }
    if (this.activeIdx >= this.filtered.length) this.activeIdx = 0;
    listEl.innerHTML = this.filtered
      .map(
        (item, i) => `<button type="button" class="h3-cmd-item${i === this.activeIdx ? " is-active" : ""}" data-cmd-idx="${i}" role="option" aria-selected="${i === this.activeIdx}">
          <span class="h3-cmd-item-ico" aria-hidden="true">${item.icon}</span>
          <span class="h3-cmd-item-copy">
            <b>${escapeHtml(item.label)}</b>
            ${item.hint ? `<small>${escapeHtml(item.hint)}</small>` : ""}
          </span>
          <span class="h3-cmd-group">${escapeHtml(item.group)}</span>
        </button>`
      )
      .join("");
    listEl.querySelectorAll<HTMLButtonElement>("[data-cmd-idx]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const idx = Number(btn.dataset.cmdIdx);
        this.runIndex(idx);
      });
    });
    listEl.querySelector<HTMLElement>(".h3-cmd-item.is-active")?.scrollIntoView?.({ block: "nearest" });
  }

  private runIndex(idx: number): void {
    const chosen = this.filtered[idx];
    if (!chosen) return;
    this.onClickSfx?.();
    this.close();
    chosen.run();
  }
}
