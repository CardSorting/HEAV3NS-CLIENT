/**
 * Pure State Machine for PvP Character Select Roster & 2nd-Class Creation (`lobbyState.ts`).
 *
 * Manages up to 6 playable Lv.65 PvP character slots, 12 symmetric 2nd-job classes
 * (6 heroes × 2 paths), authentic KOG nickname validation, localStorage persistence, and automatic
 * migration/pruning of any legacy base-class or retired hero/path entries to valid Lv.65 PvP classes.
 */
import { isCharacterPvpEligible } from "../characters/heroes/index.ts";
import type {
  CreateCharacterResult,
  LobbyCharacterTemplate,
  LobbyManifest,
  LobbyScreenMode,
  LobbySecondClassSpec,
  SavedLobbyCharacter,
} from "./types.ts";

const STORAGE_KEY = "heav3ns_lobby_roster_v1";
const SELECTED_STORAGE_KEY = "heav3ns_lobby_selected_v1";
const NICK_RE = /^[\p{L}\p{N}_-]{2,12}$/u;

export const MAX_CHARACTER_SLOTS = 6;
export const PVP_START_LEVEL = 65;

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
  public createSecondClassId = "";
  public nicknameDraft = "";
  public feedbackMessage = "";
  public feedbackKind: "ok" | "err" | "info" = "info";
  private readonly persist: boolean;

  constructor(manifest: LobbyManifest, persist = true) {
    this.manifest = manifest;
    this.persist = persist;
    this.createTemplateId = manifest.characters[0]?.id ?? "elsword";
    this.createSecondClassId = this.getDefaultSecondClass(this.createTemplateId)?.id ?? "";
    this.loadRoster();
    if (this.roster.length === 0) {
      this.seedDefaultStarter();
    }
    const savedSel = this.loadSelectedUid();
    this.selectedUid =
      this.roster.find((c) => c.uid === savedSel)?.uid ?? this.roster[0]?.uid ?? "";
  }

  public getSecondClasses(charId: string): LobbySecondClassSpec[] {
    const tpl = this.getTemplate(charId);
    return tpl?.secondClasses ?? [];
  }

  public getDefaultSecondClass(charId: string): LobbySecondClassSpec | null {
    const list = this.getSecondClasses(charId);
    return list[0] ?? null;
  }

  public getSecondClass(charId: string, secondClassId?: string): LobbySecondClassSpec | null {
    const list = this.getSecondClasses(charId);
    if (list.length === 0) return null;
    if (secondClassId) {
      const exact = list.find((sc) => sc.id === secondClassId);
      if (exact) return exact;
    }
    return list[0];
  }

  public getActiveCreateSecondClass(): LobbySecondClassSpec | null {
    return this.getSecondClass(this.createTemplateId, this.createSecondClassId);
  }

  public getSelectedSecondClass(): LobbySecondClassSpec | null {
    const sel = this.getSelectedCharacter();
    if (!sel) return this.getActiveCreateSecondClass();
    return this.getSecondClass(sel.characterId, sel.secondClassId);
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
    const sc = this.getDefaultSecondClass(els.id);
    this.roster = [
      {
        uid: "char_starter_elsword",
        characterId: els.id,
        secondClassId: sc?.id,
        unitClass: sc?.unitClass ?? els.unitClass,
        nickname: "Elsword",
        level: PVP_START_LEVEL,
        classTitle: sc?.name ?? els.paths[0] ?? "Lord Knight",
        cutinImage: sc?.cutinImage ?? els.cutinImage,
        location: "PvP Arena · Ruben",
        createdAt: Date.now(),
      },
    ];
    this.saveRoster();
  }

  private migrateCharacterToPvp(ch: SavedLobbyCharacter): SavedLobbyCharacter {
    const tpl = this.getTemplate(ch.characterId);
    const sc = this.getSecondClass(ch.characterId, ch.secondClassId);
    const isBaseClass = !ch.secondClassId || (tpl && ch.unitClass === tpl.unitClass);
    const isRetiredPath = Boolean(sc && ch.secondClassId && ch.secondClassId !== sc.id);
    const needsRebind = Boolean(sc && (isBaseClass || isRetiredPath));
    const isEligible = isCharacterPvpEligible(ch.characterId, sc?.id ?? ch.secondClassId);
    return {
      ...ch,
      level: Math.max(PVP_START_LEVEL, ch.level || PVP_START_LEVEL),
      secondClassId: sc?.id ?? ch.secondClassId,
      unitClass: needsRebind && sc ? sc.unitClass : ch.unitClass,
      classTitle: needsRebind && sc ? sc.name : ch.classTitle,
      cutinImage: needsRebind && sc ? sc.cutinImage : (ch.cutinImage ?? sc?.cutinImage ?? tpl?.cutinImage),
      location: isEligible
        ? (ch.location === "Ruben Village" ? "PvP Arena · Ruben" : ch.location)
        : "Ruben Village · Town Only",
    };
  }

  private loadRoster(): void {
    if (!this.persist || typeof window === "undefined" || !window.localStorage) return;
    try {
      const raw = window.localStorage.getItem(STORAGE_KEY);
      if (!raw) return;
      const parsed = JSON.parse(raw) as SavedLobbyCharacter[];
      if (Array.isArray(parsed) && parsed.length > 0) {
        this.roster = parsed
          .filter((ch) => Boolean(this.getTemplate(ch.characterId)))
          .slice(0, MAX_CHARACTER_SLOTS)
          .map((ch) => this.migrateCharacterToPvp(ch));
        this.saveRoster();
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
    return this.manifest.characters.find(
      (c) => c.unitClass === unitClass || (c.secondClasses ?? []).some((sc) => sc.unitClass === unitClass)
    );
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
    this.createSecondClassId = this.getDefaultSecondClass(this.createTemplateId)?.id ?? "";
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
    this.createSecondClassId = this.getDefaultSecondClass(tpl.id)?.id ?? "";
    this.feedbackMessage = "";
    return tpl;
  }

  public selectCreateSecondClass(secondClassId: string): LobbySecondClassSpec | null {
    const list = this.getSecondClasses(this.createTemplateId);
    const found = list.find((sc) => sc.id === secondClassId);
    if (!found) return null;
    this.createSecondClassId = found.id;
    this.feedbackMessage = "";
    return found;
  }

  public createCharacter(
    charId: string,
    nickname: string,
    secondClassId?: string
  ): CreateCharacterResult {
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

    const desiredScId =
      secondClassId ?? (charId === this.createTemplateId ? this.createSecondClassId : undefined);
    const sc = this.getSecondClass(tpl.id, desiredScId);

    const isEligible = isCharacterPvpEligible(tpl.id, sc?.id);
    const created: SavedLobbyCharacter = {
      uid: `char_${Date.now()}_${Math.floor(Math.random() * 9999)}`,
      characterId: tpl.id,
      secondClassId: sc?.id,
      unitClass: sc?.unitClass ?? tpl.unitClass,
      nickname: check.normalized,
      level: PVP_START_LEVEL,
      classTitle: sc?.name ?? tpl.paths[0] ?? tpl.title,
      cutinImage: sc?.cutinImage ?? tpl.cutinImage,
      location: isEligible ? "PvP Arena · Ruben" : "Ruben Village · Town Only",
      createdAt: Date.now(),
    };
    this.roster.push(created);
    this.selectedUid = created.uid;
    this.nicknameDraft = "";
    this.screen = "select";
    this.feedbackMessage = isEligible
      ? `Created Lv.${PVP_START_LEVEL} ${created.nickname} (${created.classTitle}) — All Skills Unlocked!`
      : `Created Lv.${PVP_START_LEVEL} ${created.nickname} (${created.classTitle}) — Town & Free-Roam Showcase (PvP Disabled).`;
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
