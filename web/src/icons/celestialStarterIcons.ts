/**
 * Original HEAV3NS Celestial Vector Icon Set (`celestialStarterIcons.ts`).
 *
 * Self-contained inline SVG data URIs replacing the final legacy
 * `/staging/assets/ui/*.png` starter gear, skill fallback, Awakening Core Gem,
 * and Combo Rank sprites — zero external requests, crisp at any Retina DPR,
 * and safe in headless Node test environments.
 */

function svgDataUri(inner: string, accent = "#7dd3fc", bgTop = "#132247", bgBot = "#070e21"): string {
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">` +
    `<defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1">` +
    `<stop offset="0%" stop-color="${bgTop}"/><stop offset="100%" stop-color="${bgBot}"/></linearGradient></defs>` +
    `<rect x="2" y="2" width="60" height="60" rx="14" fill="url(#g)" stroke="${accent}" stroke-opacity="0.7" stroke-width="2.5"/>` +
    inner +
    `</svg>`;
  return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
}

export const STARTER_GEAR_ICONS = Object.freeze({
  hair: svgDataUri(
    `<path d="M18 36c0-11 6-19 14-19s14 8 14 19c0 4-2 8-4 10 0-8-4-14-10-14s-10 6-10 14c-2-2-4-6-4-10z" fill="#fde68a" opacity="0.95"/>` +
      `<circle cx="32" cy="18" r="3" fill="#fff"/>`,
    "#fde68a",
    "#2a1f45",
    "#0f172a"
  ),
  top: svgDataUri(
    `<path d="M22 18l10 5 10-5 8 7-5 8-3-2v19H22V31l-3 2-5-8z" fill="#93c5fd" opacity="0.92"/>` +
      `<path d="M32 23v27" stroke="#e0f2fe" stroke-width="2" stroke-opacity="0.8"/>`,
    "#7dd3fc",
    "#152a52",
    "#081124"
  ),
  bottom: svgDataUri(
    `<path d="M21 16h22l3 32h-9l-5-19-5 19h-9z" fill="#a5b4fc" opacity="0.92"/>` +
      `<rect x="20" y="16" width="24" height="5" rx="2" fill="#e0e7ff"/>`,
    "#a5b4fc",
    "#1e224d",
    "#090e24"
  ),
  gloves: svgDataUri(
    `<path d="M24 22c0-2 2-4 4-4v10h1V15c0-2 3-2 3 0v12h1V17c0-2 3-2 3 0v11h1V21c0-2 3-2 3 0v15c0 8-5 13-11 13h-3c-5 0-8-4-8-9v-8c0-2 3-2 3 0v4h3z" fill="#fcd34d" opacity="0.92"/>`,
    "#fbbf24",
    "#2e2440",
    "#0c1022"
  ),
  shoes: svgDataUri(
    `<path d="M22 16h12l2 18 11 6c2 1 3 3 3 5v3H18v-9l4-4z" fill="#67e8f9" opacity="0.92"/>` +
      `<path d="M18 44h32" stroke="#ecfeff" stroke-width="2.5"/>`,
    "#38bdf8",
    "#122a48",
    "#071022"
  ),
  weapon: svgDataUri(
    `<path d="M46 14l4 4-20 20-4-4z" fill="#f8fafc"/>` +
      `<path d="M47 13l3 3-1 6-8 8-4-4 8-8z" fill="#bae6fd" opacity="0.85"/>` +
      `<path d="M21 33l10 10-3 3-10-10z" fill="#fbbf24"/>` +
      `<path d="M20 42l2 2-7 7-2-2z" fill="#cbd5e1"/>`,
    "#e2e8f0",
    "#261d46",
    "#0b1024"
  ),
  ring: svgDataUri(
    `<circle cx="32" cy="36" r="13" fill="none" stroke="#fde68a" stroke-width="5"/>` +
      `<path d="M32 14l7 8-7 6-7-6z" fill="#38bdf8" stroke="#e0f2fe" stroke-width="1.5"/>`,
    "#fde68a",
    "#1c214a",
    "#080e22"
  ),
});

export const SKILL_SIGIL_FALLBACK_ICON = svgDataUri(
  `<circle cx="32" cy="32" r="18" fill="none" stroke="#7dd3fc" stroke-width="2" stroke-dasharray="4 4"/>` +
    `<path d="M32 12l5 15 15 5-15 5-5 15-5-15-15-5 15-5z" fill="#fde68a"/>`,
  "#7dd3fc",
  "#1d2754",
  "#090f24"
);

export function createAstralCoreGemUri(lit: boolean, index = 0): string {
  const palette = lit
    ? [
        ["#38bdf8", "#e0f2fe"],
        ["#c084fc", "#f5d0fe"],
        ["#facc15", "#fef9c3"],
      ][index % 3]
    : ["#334155", "#64748b"];
  const glow = lit ? `<circle cx="16" cy="16" r="12" fill="${palette[0]}" opacity="0.28"/>` : "";
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32">` +
    glow +
    `<path d="M16 3l9 13-9 13-9-13z" fill="${palette[0]}" stroke="${palette[1]}" stroke-width="2"/>` +
    `<path d="M16 7l4.5 9L16 25l-4.5-9z" fill="${palette[1]}" opacity="${lit ? "0.7" : "0.25"}"/>` +
    `</svg>`;
  return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
}

export function createComboRankBadgeUri(rank: "C" | "B" | "A" | "S"): string {
  const colors: Record<"C" | "B" | "A" | "S", [string, string]> = {
    C: ["#38bdf8", "#bae6fd"],
    B: ["#34d399", "#a7f3d0"],
    A: ["#c084fc", "#f5d0fe"],
    S: ["#facc15", "#fef08a"],
  };
  const [fill, stroke] = colors[rank];
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 44">` +
    `<rect x="2" y="2" width="60" height="40" rx="10" fill="#091024" fill-opacity="0.88" stroke="${fill}" stroke-width="2.5"/>` +
    `<text x="32" y="31" text-anchor="middle" font-family="Segoe UI,system-ui,sans-serif" font-weight="900" font-size="26" fill="${stroke}">${rank}</text>` +
    `</svg>`;
  return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
}
