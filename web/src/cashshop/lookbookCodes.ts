/**
 * Portable HEAV3NS Lookbook & Outfit Share Code Codec (`lookbookCodes.ts`).
 *
 * Encodes & decodes compact, checksum-verified outfit recipes so players can
 * share, save, and import curated looks directly inside the Celestial Atelier
 * and Astral Profile Cards (`HEAV3NS-LOOK-...`).
 */

export interface LookbookRecipe {
  version: 1;
  heroId: string;
  title: string;
  /** Map of `EquipSlotId` -> Cash Shop `productNo`. */
  slots: Record<string, number>;
}

const CODE_PREFIX = "H3LOOK1.";

function toBase64Url(input: string): string {
  const bytes = new TextEncoder().encode(input);
  let bin = "";
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

function fromBase64Url(input: string): string {
  const norm = input.replace(/-/g, "+").replace(/_/g, "/");
  const pad = norm.length % 4 === 0 ? "" : "=".repeat(4 - (norm.length % 4));
  const raw = atob(norm + pad);
  const bytes = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
  return new TextDecoder().decode(bytes);
}

function fnv1aHex(str: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(16).padStart(8, "0");
}

export function encodeLookbookCode(recipe: Omit<LookbookRecipe, "version">): string {
  const cleanSlots: Record<string, number> = {};
  for (const [k, v] of Object.entries(recipe.slots || {})) {
    const num = Number(v);
    if (k && Number.isInteger(num) && num > 0) cleanSlots[k] = num;
  }
  const payload = JSON.stringify({
    v: 1,
    h: String(recipe.heroId || "elsword").toLowerCase().trim(),
    t: String(recipe.title || "Untitled Look").trim().slice(0, 36),
    s: cleanSlots,
  });
  const encoded = toBase64Url(payload);
  const sig = fnv1aHex(encoded).slice(0, 6);
  return `${CODE_PREFIX}${encoded}.${sig}`;
}

export type DecodeLookbookResult =
  | { ok: true; recipe: LookbookRecipe }
  | { ok: false; error: string };

export function decodeLookbookCode(code: string): DecodeLookbookResult {
  const trimmed = String(code || "").trim();
  if (!trimmed.startsWith(CODE_PREFIX)) {
    return { ok: false, error: "Code must start with H3LOOK1." };
  }
  const body = trimmed.slice(CODE_PREFIX.length);
  const dotIdx = body.lastIndexOf(".");
  if (dotIdx <= 0) {
    return { ok: false, error: "Malformed lookbook code (missing checksum)." };
  }
  const encoded = body.slice(0, dotIdx);
  const sig = body.slice(dotIdx + 1);
  if (fnv1aHex(encoded).slice(0, 6) !== sig) {
    return { ok: false, error: "Lookbook code checksum mismatch." };
  }
  try {
    const parsed = JSON.parse(fromBase64Url(encoded)) as {
      v?: number;
      h?: string;
      t?: string;
      s?: Record<string, unknown>;
    };
    if (parsed.v !== 1 || typeof parsed.h !== "string" || !parsed.s || typeof parsed.s !== "object") {
      return { ok: false, error: "Unsupported lookbook code schema." };
    }
    const slots: Record<string, number> = {};
    for (const [k, v] of Object.entries(parsed.s)) {
      const n = Number(v);
      if (k && Number.isInteger(n) && n > 0) slots[k] = n;
    }
    if (Object.keys(slots).length === 0) {
      return { ok: false, error: "Lookbook code contains no outfit slots." };
    }
    return {
      ok: true,
      recipe: {
        version: 1,
        heroId: parsed.h.toLowerCase(),
        title: String(parsed.t || "Imported Look").slice(0, 36),
        slots,
      },
    };
  } catch {
    return { ok: false, error: "Unable to decode lookbook payload." };
  }
}

export interface SavedLookbookEntry {
  id: string;
  title: string;
  heroId: string;
  code: string;
  savedAt: number;
}

const STORAGE_KEY = "heav3ns_lookbook_v1";
const MAX_SAVED_LOOKS = 24;

export function loadSavedLookbooks(): SavedLookbookEntry[] {
  if (typeof localStorage === "undefined") return [];
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const arr = JSON.parse(raw);
    return Array.isArray(arr) ? arr.slice(0, MAX_SAVED_LOOKS) : [];
  } catch {
    return [];
  }
}

export function saveLookbookEntry(entry: Omit<SavedLookbookEntry, "id" | "savedAt">): SavedLookbookEntry[] {
  const existing = loadSavedLookbooks().filter((e) => e.code !== entry.code);
  const next: SavedLookbookEntry[] = [
    {
      ...entry,
      id: `look_${Date.now().toString(36)}`,
      savedAt: Date.now(),
    },
    ...existing,
  ].slice(0, MAX_SAVED_LOOKS);
  if (typeof localStorage !== "undefined") {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    } catch {
      // Ignore quota errors
    }
  }
  return next;
}

export function deleteLookbookEntry(id: string): SavedLookbookEntry[] {
  const next = loadSavedLookbooks().filter((e) => e.id !== id);
  if (typeof localStorage !== "undefined") {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    } catch {
      // Ignore quota errors
    }
  }
  return next;
}
