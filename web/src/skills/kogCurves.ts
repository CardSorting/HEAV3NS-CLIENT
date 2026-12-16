/**
 * Pure, deterministic KOG `XMeshPlayer` curve evaluators and inline `#CRRGGBB...#CX` markup formatter.
 * Zero Three.js or DOM dependencies — directly unit-testable in Node.
 */
import type { ColorFadeKey, FxManifest, KogTempletSpec, SizeFadeKey } from "./types";

export function evalColorTimeline(
  init: [number, number, number, number],
  fades: readonly ColorFadeKey[],
  t: number
): [number, number, number, number] {
  let cur: [number, number, number, number] = [...init];
  for (const seg of fades) {
    if (t < seg.from) break;
    if (t >= seg.to || seg.to <= seg.from) {
      cur = [...seg.rgba];
    } else {
      const u = (t - seg.from) / (seg.to - seg.from);
      cur = [
        cur[0] + (seg.rgba[0] - cur[0]) * u,
        cur[1] + (seg.rgba[1] - cur[1]) * u,
        cur[2] + (seg.rgba[2] - cur[2]) * u,
        cur[3] + (seg.rgba[3] - cur[3]) * u,
      ];
      break;
    }
  }
  return cur;
}

export function evalSizeTimeline(
  init: [number, number, number],
  fades: readonly SizeFadeKey[],
  t: number
): [number, number, number] {
  let cur: [number, number, number] = [...init];
  for (const seg of fades) {
    if (t < seg.from) break;
    if (t >= seg.to || seg.to <= seg.from) {
      cur = [...seg.xyz];
    } else {
      const u = (t - seg.from) / (seg.to - seg.from);
      cur = [
        cur[0] + (seg.xyz[0] - cur[0]) * u,
        cur[1] + (seg.xyz[1] - cur[1]) * u,
        cur[2] + (seg.xyz[2] - cur[2]) * u,
      ];
      break;
    }
  }
  return cur;
}

export function resolveKogTemplet(
  manifest: FxManifest | null,
  name: string,
  awakened: boolean,
  hyperName?: string | null
): KogTempletSpec | null {
  const map = manifest?.templets;
  if (!map) return null;
  if (awakened && hyperName && map[hyperName]) return map[hyperName];
  return map[name] ?? null;
}

/** Safely renders KOG inline `#CRRGGBB...#CX` color markup into sanitized HTML spans. */
export function formatKogDescHtml(raw: string): string {
  const escaped = raw
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
  const withColors = escaped
    .replace(/#C([0-9a-fA-F]{6})/g, '<span style="color:#$1;font-weight:700;">')
    .replace(/#CX/gi, "</span>");
  return withColors.replace(/\n/g, "<br />");
}
