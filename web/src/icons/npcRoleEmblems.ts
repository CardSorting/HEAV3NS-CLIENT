/**
 * Bespoke Celestial SVG Role Emblems for Town, Rest Area & Sanctuary NPCs (`npcRoleEmblems.ts`).
 *
 * Replaces generic emoji icons for the ~35 secondary town NPCs (and serves as
 * clean fallback behind the 3 painted hero-style NPC bust portraits) with
 * cohesive, metallic-rimmed vector sigils matched to each role's accent hue.
 */

export interface NpcRoleBadgeSpec {
  role: string;
  accentHex: string;
  svgUri: string;
}

function makeBadge(inner: string, accent: string, bgTop: string, bgBot: string): string {
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">` +
    `<defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1">` +
    `<stop offset="0%" stop-color="${bgTop}"/><stop offset="100%" stop-color="${bgBot}"/></linearGradient></defs>` +
    `<rect x="2" y="2" width="60" height="60" rx="18" fill="url(#g)" stroke="${accent}" stroke-width="2.5"/>` +
    `<circle cx="32" cy="32" r="22" fill="none" stroke="${accent}" stroke-opacity="0.28" stroke-dasharray="3 4" stroke-width="1.5"/>` +
    inner +
    `</svg>`;
  return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
}

const ROLE_BADGE_MAP: Readonly<Record<string, NpcRoleBadgeSpec>> = Object.freeze({
  sparring: {
    role: "sparring",
    accentHex: "#f43f5e",
    svgUri: makeBadge(
      `<path d="M22 20c5 4 15 4 20 0 2 10-1 22-10 26-9-4-12-16-10-26z" fill="#fda4af" opacity="0.9"/>` +
        `<circle cx="27" cy="31" r="2.5" fill="#1e1b2e"/><circle cx="37" cy="31" r="2.5" fill="#1e1b2e"/>`,
      "#fb7185",
      "#3f152c",
      "#110a1e"
    ),
  },
  guild: {
    role: "guild",
    accentHex: "#fbbf24",
    svgUri: makeBadge(
      `<path d="M18 44V26l7-6 7 6 7-6 7 6v18z" fill="#fde68a" opacity="0.92"/>` +
        `<path d="M28 44V34a4 4 0 0 1 8 0v10z" fill="#1e1b2e"/>`,
      "#facc15",
      "#352718",
      "#10101e"
    ),
  },
  shop: {
    role: "shop",
    accentHex: "#c084fc",
    svgUri: makeBadge(
      `<path d="M20 26h24l3 20H17z" fill="#e9d5ff" opacity="0.92"/>` +
        `<path d="M25 26c0-6 14-6 14 0" fill="none" stroke="#c084fc" stroke-width="3.5"/>`,
      "#c084fc",
      "#2d1c4c",
      "#0e0b1f"
    ),
  },
  blacksmith: {
    role: "blacksmith",
    accentHex: "#fb923c",
    svgUri: makeBadge(
      `<path d="M18 28h28v7c-7 0-11 4-11 9H29c0-5-4-9-11-9z" fill="#fed7aa"/>` +
        `<rect x="20" y="20" width="24" height="6" rx="2" fill="#f97316"/>`,
      "#fb923c",
      "#3b1d14",
      "#110c19"
    ),
  },
  alchemist: {
    role: "alchemist",
    accentHex: "#34d399",
    svgUri: makeBadge(
      `<path d="M27 16h10v6l9 18c1 3-1 6-4 6H22c-3 0-5-3-4-6l9-18z" fill="#6ee7b7" opacity="0.9"/>` +
        `<path d="M23 36h18l3 7H20z" fill="#10b981"/>`,
      "#34d399",
      "#11342c",
      "#07121b"
    ),
  },
  chief: {
    role: "chief",
    accentHex: "#fde047",
    svgUri: makeBadge(
      `<path d="M16 40l4-18 12 10 12-10 4 18z" fill="#fef08a"/>` +
        `<rect x="16" y="42" width="32" height="5" rx="2.5" fill="#f59e0b"/>`,
      "#fde047",
      "#3a2d10",
      "#120f1e"
    ),
  },
  bank: {
    role: "bank",
    accentHex: "#38bdf8",
    svgUri: makeBadge(
      `<path d="M16 25l16-10 16 10z" fill="#bae6fd"/>` +
        `<rect x="20" y="27" width="4" height="14" fill="#7dd3fc"/><rect x="30" y="27" width="4" height="14" fill="#7dd3fc"/><rect x="40" y="27" width="4" height="14" fill="#7dd3fc"/>` +
        `<rect x="16" y="42" width="32" height="4" rx="2" fill="#e0f2fe"/>`,
      "#38bdf8",
      "#122a4a",
      "#071022"
    ),
  },
  portal: {
    role: "portal",
    accentHex: "#818cf8",
    svgUri: makeBadge(
      `<circle cx="32" cy="32" r="14" fill="none" stroke="#a5b4fc" stroke-width="3.5"/>` +
        `<circle cx="32" cy="32" r="7" fill="none" stroke="#38bdf8" stroke-width="2.5" stroke-dasharray="4 3"/>` +
        `<circle cx="32" cy="32" r="3" fill="#fff"/>`,
      "#818cf8",
      "#1c2150",
      "#090d22"
    ),
  },
  post: {
    role: "post",
    accentHex: "#67e8f9",
    svgUri: makeBadge(
      `<rect x="14" y="20" width="36" height="24" rx="4" fill="#cffafe"/>` +
        `<path d="M15 22l17 13 17-13" fill="none" stroke="#0891b2" stroke-width="3"/>`,
      "#67e8f9",
      "#103042",
      "#07131f"
    ),
  },
  board: {
    role: "board",
    accentHex: "#eab308",
    svgUri: makeBadge(
      `<rect x="16" y="16" width="32" height="32" rx="4" fill="#fef3c7"/>` +
        `<path d="M22 25h20M22 32h16M22 39h12" stroke="#92400e" stroke-width="2.5" stroke-linecap="round"/>`,
      "#facc15",
      "#2d2414",
      "#0f101d"
    ),
  },
  scout: {
    role: "scout",
    accentHex: "#2dd4bf",
    svgUri: makeBadge(
      `<circle cx="32" cy="32" r="15" fill="none" stroke="#5eead4" stroke-width="2.5"/>` +
        `<path d="M32 19l5 13-5 13-5-13z" fill="#fde68a"/>`,
      "#2dd4bf",
      "#10343a",
      "#07121b"
    ),
  },
  default: {
    role: "default",
    accentHex: "#93c5fd",
    svgUri: makeBadge(
      `<path d="M32 14l5 13 13 5-13 5-5 13-5-13-13-5 13-5z" fill="#e0f2fe"/>`,
      "#93c5fd",
      "#1a2545",
      "#091024"
    ),
  },
});

export function getNpcRoleBadge(role: string): NpcRoleBadgeSpec {
  const norm = String(role || "").toLowerCase().trim();
  return ROLE_BADGE_MAP[norm] ?? ROLE_BADGE_MAP.default;
}

export function listNpcRoleBadges(): readonly NpcRoleBadgeSpec[] {
  return Object.values(ROLE_BADGE_MAP);
}
