/**
 * Pure State Machine for Character Select Roster & Character Creation (`lobbyState.ts`).
 *
 * Manages up to 6 playable character slots, authentic KOG nickname validation,
 * localStorage persistence, and optional sync with live `elsword-rust` server units.
 */
import type {
  CreateCharacterResult,
  LobbyCharacterTemplate,
  LobbyManifest,
  LobbyScreenMode,
  SavedLobbyCharacter,
} from "./types.ts";

const STORAGE_KEY = "heav3ns_lobby_roster_v1";
const SELECTED_STORAGE_KEY = "heav3ns_lobby_selected_v1";
const NICK_RE = /^[\p{L}\p{N}_-]{2,12}$/u;

export const MAX_CHARACTER_SLOTS = 6;

export function validateNickname(
  nickname: string,
  existingRoster: readonly SavedLobbyCharacter[]
): { ok: boolean; normalized: string; error?: string } {
  const normalized = nickname.trim();
  if (normalized.length < 2) {
    return { ok: false, normalized, error: "Nickname must be at least 2 characters." };
  }
  if (normalized.length > 12) {
    return { ok: false, normalized, error: "Nickname must be 12 characters or fewer." };
  }
  if (!NICK_RE.test(normalized)) {
    return {
      ok: false,
      normalized,
      error: "Use letters, numbers, underscores, or hyphens only (no spaces).",
    };
  }
  const clash = existingRoster.some(
    (c) => c.nickname.toLowerCase() === normalized.toLowerCase()
  );
  if (clash) {
    return { ok: false, normalized, error: `'${normalized}' is already taken in your roster.` };
  }
  return { ok: true, normalized };
}

export class LobbyState {
  public readonly manifest: LobbyManifest;
  public screen: LobbyScreenMode = "select";
  public roster: SavedLobbyCharacter[] = [];
  public selectedUid = "";
  public createTemplateId = "elsword";
  public nicknameDraft = "";
  public feedbackMessage = "";
  public feedbackKind: "ok" | "err" | "info" = "info";
  private readonly persist: boolean;

  constructor(manifest: LobbyManifest, persist = true) {
    this.manifest = manifest;
    this.persist = persist;
    this.createTemplateId = manifest.characters[0]?.id ?? "elsword";
    this.loadRoster();
    if (this.roster.length === 0) {
      this.seedDefaultStarter();
    }
    const savedSel = this.loadSelectedUid();
    this.selectedUid =
      this.roster.find((c) => c.uid === savedSel)?.uid ?? this.roster[0]?.uid ?? "";
  }

  private loadSelectedUid(): string {
    if (!this.persist || typeof window === "undefined" || !window.localStorage) return "";
    try {
      return window.localStorage.getItem(SELECTED_STORAGE_KEY) ?? "";
    } catch {
      return "";
    }
  }

  private saveSelectedUid(): void {
    if (!this.persist || typeof window === "undefined" || !window.localStorage) return;
    try {
      window.localStorage.setItem(SELECTED_STORAGE_KEY, this.selectedUid);
    } catch {
      // Non-fatal
    }
  }

  private seedDefaultStarter(): void {
    const els = this.getTemplate("elsword") ?? this.manifest.characters[0];
    if (!els) return;
    this.roster = [
      {
        uid: "char_starter_elsword",
        characterId: els.id,
        unitClass: els.unitClass,
        nickname: "Elsword",
        level: 1,
        classTitle: "Swordman",
        location: "Ruben Village",
        createdAt: Date.now(),
      },
    ];
    this.saveRoster();
  }

  private loadRoster(): void {
    if (!this.persist || typeof window === "undefined" || !window.localStorage) return;
    try {
      const raw = window.localStorage.getItem(STORAGE_KEY);
      if (!raw) return;
      const parsed = JSON.parse(raw) as SavedLobbyCharacter[];
      if (Array.isArray(parsed) && parsed.length > 0) {
        this.roster = parsed.slice(0, MAX_CHARACTER_SLOTS);
      }
    } catch {
      // Ignore corrupt localStorage and re-seed cleanly
    }
  }

  private saveRoster(): void {
    if (!this.persist || typeof window === "undefined" || !window.localStorage) return;
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(this.roster));
    } catch {
      // Non-fatal in private browsing
    }
  }

  public getTemplate(id: string): LobbyCharacterTemplate | undefined {
    return this.manifest.characters.find((c) => c.id === id);
  }

  public getTemplateByUnitClass(unitClass: number): LobbyCharacterTemplate | undefined {
    return this.manifest.characters.find((c) => c.unitClass === unitClass);
  }

  public getSelectedCharacter(): SavedLobbyCharacter | null {
    return this.roster.find((c) => c.uid === this.selectedUid) ?? this.roster[0] ?? null;
  }

  public getActivePreviewTemplate(): LobbyCharacterTemplate {
    if (this.screen === "create") {
      return this.getTemplate(this.createTemplateId) ?? this.manifest.characters[0];
    }
    const sel = this.getSelectedCharacter();
    return (
      (sel ? this.getTemplate(sel.characterId) : undefined) ??
      this.manifest.characters[0]
    );
  }

  public openCreateLobby(defaultCharId?: string): void {
    if (defaultCharId && this.getTemplate(defaultCharId)) {
      this.createTemplateId = defaultCharId;
    }
    this.nicknameDraft = "";
    this.feedbackMessage = "";
    this.screen = "create";
  }

  public openSelectScreen(): void {
    this.feedbackMessage = "";
    this.screen = "select";
    if (!this.getSelectedCharacter() && this.roster.length > 0) {
      this.selectedUid = this.roster[0].uid;
    }
  }

  public selectCharacter(uid: string): SavedLobbyCharacter | null {
    const found = this.roster.find((c) => c.uid === uid);
    if (!found) return null;
    this.selectedUid = found.uid;
    this.feedbackMessage = "";
    this.saveSelectedUid();
    return found;
  }

  public selectCreateTemplate(charId: string): LobbyCharacterTemplate | null {
    const tpl = this.getTemplate(charId);
    if (!tpl) return null;
    this.createTemplateId = tpl.id;
    this.feedbackMessage = "";
    return tpl;
  }

  public createCharacter(charId: string, nickname: string): CreateCharacterResult {
    if (this.roster.length >= MAX_CHARACTER_SLOTS) {
      const error = `All ${MAX_CHARACTER_SLOTS} character slots are full. Delete a slot first.`;
      this.feedbackMessage = error;
      this.feedbackKind = "err";
      return { ok: false, error };
    }
    const tpl = this.getTemplate(charId);
    if (!tpl) {
      const error = `Unknown character '${charId}'.`;
      this.feedbackMessage = error;
      this.feedbackKind = "err";
      return { ok: false, error };
    }
    const check = validateNickname(nickname, this.roster);
    if (!check.ok) {
      this.feedbackMessage = check.error ?? "Invalid nickname.";
      this.feedbackKind = "err";
      return { ok: false, error: check.error };
    }

    const created: SavedLobbyCharacter = {
      uid: `char_${Date.now()}_${Math.floor(Math.random() * 9999)}`,
      characterId: tpl.id,
      unitClass: tpl.unitClass,
      nickname: check.normalized,
      level: 1,
      classTitle: tpl.id === "elsword" ? "Swordman" : tpl.title,
      location: "Ruben Village",
      createdAt: Date.now(),
    };
    this.roster.push(created);
    this.selectedUid = created.uid;
    this.nicknameDraft = "";
    this.screen = "select";
    this.feedbackMessage = `Created ${created.nickname} (${tpl.name} · ${created.classTitle})!`;
    this.feedbackKind = "ok";
    this.saveRoster();
    this.saveSelectedUid();
    return { ok: true, character: created };
  }

  public deleteCharacter(uid: string): { ok: boolean; error?: string } {
    const idx = this.roster.findIndex((c) => c.uid === uid);
    if (idx === -1) return { ok: false, error: "Character not found." };
    const [removed] = this.roster.splice(idx, 1);
    if (this.selectedUid === uid) {
      this.selectedUid = this.roster[0]?.uid ?? "";
    }
    this.feedbackMessage = `Deleted '${removed.nickname}' from roster.`;
    this.feedbackKind = "info";
    if (this.roster.length === 0) {
      this.screen = "create";
    }
    this.saveRoster();
    this.saveSelectedUid();
    return { ok: true };
  }
}
