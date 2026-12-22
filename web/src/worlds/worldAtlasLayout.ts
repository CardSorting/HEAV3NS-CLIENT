/**
 * Pure-Logic Continental Atlas Layout, Biome Styling & Bezier Leyline Math (`worldAtlasLayout.ts`).
 *
 * Maps all 17 restored worlds onto a deterministic `1600×900` panoramic anime-gacha
 * World Atlas coordinate plane with mathematically verified invariants:
 *   1. Guaranteed pairwise center separation (`>= 130px` in logical space) so large
 *      `62–76px` waypoint medallions and short labels never collide or overlap.
 *   2. Safe viewport perimeter margins (`x ∈ [90, 1510]`, `y ∈ [130, 770]`) so floating
 *      HUD filter pills and close buttons never occlude any waypoint.
 *   3. Smooth cubic Bezier leyline curves connecting `ELRIOS_WORLD_CHAIN` West ↔ East
 *      plus a starlight sanctuary tether to the floating Guild Hall island.
 */
import type { WorldCategory, WorldStageEntry } from "./types.ts";
import { ELRIOS_WORLD_CHAIN, getAdjacentWorldSlugs } from "./worldGraph.ts";

export const ATLAS_CANVAS_WIDTH = 1600;
export const ATLAS_CANVAS_HEIGHT = 900;
export const ATLAS_MIN_NODE_SPACING_PX = 130;

export interface AtlasNodePlacement {
  slug: string;
  /** Logical X coordinate in `[0, 1600]`. */
  x: number;
  /** Logical Y coordinate in `[0, 900]`. */
  y: number;
  /** Compact 1–2 word pin label (minimal text discipline). */
  pinLabel: string;
  /** Signature biome glow accent hex. */
  accent: string;
  /** Pin visual prominence tier. */
  tier: "major" | "minor" | "sanctuary";
}

export interface AtlasRouteSegment {
  fromSlug: string;
  toSlug: string;
  /** SVG cubic Bezier `d` path string in `1600×900` viewBox coordinates. */
  pathD: string;
  kind: "main" | "sea" | "sanctuary";
  isAdjacentToActive: boolean;
}

const RAW_ATLAS_PLACEMENTS: ReadonlyArray<AtlasNodePlacement> = [
  { slug: "ruben_village",        x: 118,  y: 635, pinLabel: "Sylphwood",    accent: "#4ade80", tier: "major" },
  { slug: "elder_village",        x: 190,  y: 470, pinLabel: "Oakhaven",     accent: "#38bdf8", tier: "major" },
  { slug: "elder_rest",           x: 275,  y: 600, pinLabel: "Lantern",      accent: "#34d399", tier: "minor" },
  { slug: "besma_village",        x: 425,  y: 455, pinLabel: "Cinder Gorge", accent: "#fb923c", tier: "major" },
  { slug: "besma_rest",           x: 510,  y: 610, pinLabel: "Ember Oasis",  accent: "#f59e0b", tier: "minor" },
  { slug: "altera_village",       x: 745,  y: 380, pinLabel: "Aetheria",     accent: "#22d3ee", tier: "major" },
  { slug: "altera_rest",          x: 835,  y: 535, pinLabel: "Cloudglass",   accent: "#67e8f9", tier: "minor" },
  { slug: "feita_village",        x: 985,  y: 295, pinLabel: "Starfall",     accent: "#a78bfa", tier: "major" },
  { slug: "feita_rest",           x: 1035, y: 435, pinLabel: "Moonlit",      accent: "#c084fc", tier: "minor" },
  { slug: "velder_village",       x: 1135, y: 305, pinLabel: "Solstice",     accent: "#f472b6", tier: "major" },
  { slug: "velder_rest",          x: 1195, y: 485, pinLabel: "Amber Prom.",  accent: "#fb7185", tier: "minor" },
  { slug: "velder_ship_to_hamel", x: 1225, y: 655, pinLabel: "Galleon",      accent: "#fde047", tier: "major" },
  { slug: "hamel_village",        x: 1390, y: 520, pinLabel: "Tidewater",    accent: "#60a5fa", tier: "major" },
  { slug: "hamel_rest",           x: 1345, y: 375, pinLabel: "Coral Pier",   accent: "#7dd3fc", tier: "minor" },
  { slug: "sander_village",       x: 1500, y: 405, pinLabel: "Mirage Oasis", accent: "#fbbf24", tier: "major" },
  { slug: "sander_rest",          x: 1505, y: 625, pinLabel: "Starwind",     accent: "#fcd34d", tier: "minor" },
  { slug: "guild_hall",           x: 565,  y: 195, pinLabel: "Sanctuary",    accent: "#fde047", tier: "sanctuary" },
];

const PLACEMENT_BY_SLUG = new Map<string, AtlasNodePlacement>(
  RAW_ATLAS_PLACEMENTS.map((p) => [p.slug, p])
);

export function getAllAtlasPlacements(): ReadonlyArray<AtlasNodePlacement> {
  return RAW_ATLAS_PLACEMENTS;
}

export function getAtlasPlacement(slug: string): AtlasNodePlacement {
  const known = PLACEMENT_BY_SLUG.get(slug);
  if (known) return known;
  // Deterministic fallback for any future world added to manifest without colliding with center
  let hash = 0;
  for (let i = 0; i < slug.length; i += 1) {
    hash = (hash * 31 + slug.charCodeAt(i)) >>> 0;
  }
  return {
    slug,
    x: 240 + (hash % 1120),
    y: 220 + ((hash >> 8) % 480),
    pinLabel: slug.replace(/_/g, " "),
    accent: "#7dd3fc",
    tier: "minor",
  };
}

export function getCategoryIcon(category: WorldCategory): string {
  switch (category) {
    case "town":
      return "🏰";
    case "rest_area":
      return "⛺";
    case "field":
      return "⛵";
    case "guild_hall":
      return "🏛️";
  }
}

/** Clean player-facing display name without legacy franchise prefixes. */
export function formatWorldDisplayName(world: Pick<WorldStageEntry, "slug" | "name" | "short_name">): string {
  if (world.slug === "guild_hall") return "Guild Hall";
  return world.name.replace(/^Elrios\s+/i, "").trim();
}

function buildSmoothCurvePath(ax: number, ay: number, bx: number, by: number): string {
  const dx = bx - ax;
  const dy = by - ay;
  const c1x = Math.round(ax + dx * 0.42);
  const c1y = Math.round(ay + dy * 0.14);
  const c2x = Math.round(bx - dx * 0.42);
  const c2y = Math.round(by - dy * 0.14);
  return `M ${ax} ${ay} C ${c1x} ${c1y}, ${c2x} ${c2y}, ${bx} ${by}`;
}

/**
 * Generates curved SVG leyline route paths connecting the 16-world West ↔ East
 * continental chain plus a floating celestial portal tether to the Guild Hall.
 */
export function buildAtlasRoutePaths(activeSlug: string): AtlasRouteSegment[] {
  const adj = getAdjacentWorldSlugs(activeSlug);
  const segments: AtlasRouteSegment[] = [];

  for (let i = 0; i < ELRIOS_WORLD_CHAIN.length - 1; i += 1) {
    const fromSlug = ELRIOS_WORLD_CHAIN[i];
    const toSlug = ELRIOS_WORLD_CHAIN[i + 1];
    const a = getAtlasPlacement(fromSlug);
    const b = getAtlasPlacement(toSlug);
    const isSea =
      fromSlug === "velder_ship_to_hamel" || toSlug === "velder_ship_to_hamel";
    const isAdjacentToActive =
      (fromSlug === activeSlug && toSlug === adj.east) ||
      (toSlug === activeSlug && fromSlug === adj.west);

    segments.push({
      fromSlug,
      toSlug,
      pathD: buildSmoothCurvePath(a.x, a.y, b.x, b.y),
      kind: isSea ? "sea" : "main",
      isAdjacentToActive,
    });
  }

  // Celestial sanctuary tether from Guild Hall to Ruben (or active town)
  const guildNode = getAtlasPlacement("guild_hall");
  const anchorSlug =
    activeSlug !== "guild_hall" && PLACEMENT_BY_SLUG.has(activeSlug)
      ? activeSlug
      : "ruben_village";
  const anchorNode = getAtlasPlacement(anchorSlug);
  segments.push({
    fromSlug: "guild_hall",
    toSlug: anchorSlug,
    pathD: buildSmoothCurvePath(guildNode.x, guildNode.y, anchorNode.x, anchorNode.y),
    kind: "sanctuary",
    isAdjacentToActive: activeSlug === "guild_hall",
  });

  return segments;
}

/**
 * Computes the clamped scroll target `(scrollLeft, scrollTop)` that centers a logical
 * atlas waypoint `(x, y)` inside the unobstructed region of a scrollable viewport
 * (accounting for the floating right-hand inspector sheet via `rightInsetPx`).
 */
export function computeAtlasCenterScroll(
  nodeX: number,
  nodeY: number,
  canvasRenderW: number,
  canvasRenderH: number,
  viewportW: number,
  viewportH: number,
  rightInsetPx = 0,
  totalScrollW = canvasRenderW + rightInsetPx
): { scrollLeft: number; scrollTop: number } {
  const pxX = (nodeX / ATLAS_CANVAS_WIDTH) * canvasRenderW;
  const pxY = (nodeY / ATLAS_CANVAS_HEIGHT) * canvasRenderH;
  const usableW = Math.max(120, viewportW - Math.max(0, rightInsetPx));
  const maxX = Math.max(0, totalScrollW - viewportW);
  const maxY = Math.max(0, canvasRenderH - viewportH);
  return {
    scrollLeft: Math.round(Math.max(0, Math.min(maxX, pxX - usableW * 0.5))),
    scrollTop: Math.round(Math.max(0, Math.min(maxY, pxY - viewportH * 0.5))),
  };
}
