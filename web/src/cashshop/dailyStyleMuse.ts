/**
 * Deterministic Date-Seeded Daily Celestial Style Muse (`dailyStyleMuse.ts`).
 *
 * Gives players a fresh daily creative prompt inside the Celestial Atelier &
 * Astral Card (`J`) with zero server round-trips — encouraging Lookbook creation
 * and dated archive stamping (`H3LOOK1.*`).
 */

export interface DailyStyleMuse {
  dateKey: string;
  id: string;
  title: string;
  brief: string;
  palette: readonly string[];
  accentTag: string;
}

export const STYLE_MUSE_POOL: readonly Omit<DailyStyleMuse, "dateKey">[] = Object.freeze([
  {
    id: "dawn_courtier",
    title: "Dawn Courtier",
    brief: "Soft blush ivory paired with warm champagne gold trim.",
    palette: ["#fde68a", "#fbcfe8", "#1e293b"],
    accentTag: "Radiant Grace",
  },
  {
    id: "starlight_masquerade",
    title: "Starlight Masquerade",
    brief: "Midnight velvet illuminated by crisp silver and sapphire accents.",
    palette: ["#1e3a8a", "#93c5fd", "#e2e8f0"],
    accentTag: "Nocturne",
  },
  {
    id: "aurora_monarch",
    title: "Aurora Monarch",
    brief: "Glacial cyan silk balanced with luminous violet highlights.",
    palette: ["#22d3ee", "#a78bfa", "#0f172a"],
    accentTag: "Celestial",
  },
  {
    id: "sylphwood_scholar",
    title: "Sylphwood Scholar",
    brief: "Fresh emerald tones anchored by crisp parchment cream.",
    palette: ["#34d399", "#fef3c7", "#1e293b"],
    accentTag: "Verdant",
  },
  {
    id: "solstice_duelist",
    title: "Solstice Duelist",
    brief: "High-contrast crimson and obsidian edged with burnished brass.",
    palette: ["#ef4444", "#f59e0b", "#090d16"],
    accentTag: "Fierce",
  },
  {
    id: "tidewater_sovereign",
    title: "Tidewater Sovereign",
    brief: "Deep ocean teal softened by pearl white and pale seafoam.",
    palette: ["#0ea5e9", "#99f6e4", "#e0f2fe"],
    accentTag: "Aquatic",
  },
  {
    id: "oasis_wanderer",
    title: "Oasis Wanderer",
    brief: "Sun-baked terracotta and turquoise woven for desert twilight.",
    palette: ["#f97316", "#2dd4bf", "#fef08a"],
    accentTag: "Mirage",
  },
  {
    id: "moonlit_gothic",
    title: "Moonlit Atelier",
    brief: "Porcelain contrast, lace silhouettes, and cool silver hardware.",
    palette: ["#f8fafc", "#64748b", "#020617"],
    accentTag: "Monochrome",
  },
  {
    id: "peach_blossom",
    title: "Blossom Promenade",
    brief: "Playful coral pink harmonized with airy sky blue accents.",
    palette: ["#fb7185", "#bae6fd", "#fff1f2"],
    accentTag: "Pastel",
  },
  {
    id: "amber_voyager",
    title: "Skyship Captain",
    brief: "Royal navy tailoring accented with crisp compass gold.",
    palette: ["#1e40af", "#fbbf24", "#f1f5f9"],
    accentTag: "Nautical",
  },
  {
    id: "prism_idol",
    title: "Prism Encore",
    brief: "Iridescent lavender, electric sky, and sparkling star charms.",
    palette: ["#c084fc", "#38bdf8", "#fdf4ff"],
    accentTag: "Stagewear",
  },
  {
    id: "hearth_velvet",
    title: "Hearthfire Velvet",
    brief: "Cozy burgundy, honey amber, and soft winter neutrals.",
    palette: ["#9f1239", "#fbbf24", "#fde68a"],
    accentTag: "Warm Luxe",
  },
  {
    id: "cloudglass_seraph",
    title: "Cloudglass Seraph",
    brief: "Weightless alabaster silhouettes with crystalline halo blue.",
    palette: ["#f8fafc", "#7dd3fc", "#cbd5e1"],
    accentTag: "Ethereal",
  },
  {
    id: "eclipse_vanguard",
    title: "Eclipse Vanguard",
    brief: "Charcoal armor lines slashed by vivid golden-rose energy.",
    palette: ["#18181b", "#f43f5e", "#facc15"],
    accentTag: "Avant-Garde",
  },
]);

export function getDateKey(date = new Date()): string {
  const y = date.getUTCFullYear();
  const m = String(date.getUTCMonth() + 1).padStart(2, "0");
  const d = String(date.getUTCDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export function getDailyStyleMuse(date = new Date()): DailyStyleMuse {
  const dateKey = getDateKey(date);
  let hash = 2166136261;
  for (let i = 0; i < dateKey.length; i++) {
    hash ^= dateKey.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  const pick = STYLE_MUSE_POOL[(hash >>> 0) % STYLE_MUSE_POOL.length];
  return { ...pick, dateKey };
}
