/**
 * Bidirectional Elrios Continent World Graph & Directional Edge-Spawn Resolver (`worldGraph.ts`).
 *
 * Stitches all 8 Towns, 7 Rest Areas, and the Velder Ship to Hamel into a continuous
 * West ↔ East traversal chain with deterministic directional spawns, inset margins,
 * and arrival-cooldown portal trigger evaluation.
 */
import type { LineSegmentInput } from "../wasm/coreBridge";
import type { WorldLineMapData } from "./types";

export type PortalSide = "west" | "east";

export interface WorldEdgeLink {
  side: PortalSide;
  targetSlug: string;
  label: string;
}

export interface WorldPortalPoint {
  side: PortalSide;
  targetSlug: string;
  targetName: string;
  pos: [number, number, number];
  /** X-coordinate inward from the edge where players arrive safely without re-triggering. */
  arrivalPos: [number, number, number];
}

/**
 * Canonical continuous West ↔ East Elrios progression across all 16 restored worlds.
 * (All other combat fields are omitted; Velder Rest Area connects directly to the
 * Velder Ship to Hamel, which sails directly into Hamel Village.)
 */
export const ELRIOS_WORLD_CHAIN: readonly string[] = [
  "ruben_village",
  "elder_village",
  "elder_rest",
  "besma_village",
  "besma_rest",
  "altera_village",
  "altera_rest",
  "feita_village",
  "feita_rest",
  "velder_village",
  "velder_rest",
  "velder_ship_to_hamel",
  "hamel_village",
  "hamel_rest",
  "sander_village",
  "sander_rest",
] as const;

const CHAIN_INDEX = new Map<string, number>(
  ELRIOS_WORLD_CHAIN.map((slug, idx) => [slug, idx])
);

export function getAdjacentWorldSlugs(slug: string): {
  west: string | null;
  east: string | null;
} {
  const idx = CHAIN_INDEX.get(slug);
  if (idx === undefined) return { west: null, east: null };
  return {
    west: idx > 0 ? ELRIOS_WORLD_CHAIN[idx - 1] : null,
    east: idx < ELRIOS_WORLD_CHAIN.length - 1 ? ELRIOS_WORLD_CHAIN[idx + 1] : null,
  };
}

export function getOppositeSide(side: PortalSide): PortalSide {
  return side === "west" ? "east" : "west";
}

function getWalkableSegments(segments: readonly LineSegmentInput[]): LineSegmentInput[] {
  const walk = segments.filter((s) => s.line_type === 0);
  return walk.length > 0 ? walk : [...segments];
}

/**
 * Finds the exact West (min X) and East (max X) walkable rail endpoints of a LineMap,
 * along with safe inward arrival points (~240 cm inset along the edge segment) so players
 * arriving from a neighbor never immediately re-trigger the exit warp.
 */
export function resolveLineMapEdgeEndpoints(
  segments: readonly LineSegmentInput[],
  fallbackSpawn: [number, number, number] = [0, 0, 0],
  insetCm = 240
): {
  west: { edgePos: [number, number, number]; arrivalPos: [number, number, number] };
  east: { edgePos: [number, number, number]; arrivalPos: [number, number, number] };
} {
  const walk = getWalkableSegments(segments);
  if (walk.length === 0) {
    return {
      west: { edgePos: [...fallbackSpawn], arrivalPos: [...fallbackSpawn] },
      east: { edgePos: [...fallbackSpawn], arrivalPos: [...fallbackSpawn] },
    };
  }

  let westSeg = walk[0];
  let westIsStart = true;
  let westX = Infinity;

  let eastSeg = walk[0];
  let eastIsStart = false;
  let eastX = -Infinity;

  for (const seg of walk) {
    if (seg.start[0] < westX) {
      westX = seg.start[0];
      westSeg = seg;
      westIsStart = true;
    }
    if (seg.end[0] < westX) {
      westX = seg.end[0];
      westSeg = seg;
      westIsStart = false;
    }
    if (seg.start[0] > eastX) {
      eastX = seg.start[0];
      eastSeg = seg;
      eastIsStart = true;
    }
    if (seg.end[0] > eastX) {
      eastX = seg.end[0];
      eastSeg = seg;
      eastIsStart = false;
    }
  }

  const interpolateInset = (
    seg: LineSegmentInput,
    fromStart: boolean
  ): { edgePos: [number, number, number]; arrivalPos: [number, number, number] } => {
    const a = fromStart ? seg.start : seg.end;
    const b = fromStart ? seg.end : seg.start;
    const dx = b[0] - a[0];
    const dy = b[1] - a[1];
    const dz = b[2] - a[2];
    const len = Math.hypot(dx, dy, dz);
    const t = len > 1 ? Math.min(0.45, insetCm / len) : 0;
    const edgePos: [number, number, number] = [a[0], a[1], a[2]];
    const arrivalPos: [number, number, number] = [
      Number((a[0] + dx * t).toFixed(3)),
      Number((a[1] + dy * t + 8).toFixed(3)),
      Number((a[2] + dz * t).toFixed(3)),
    ];
    return { edgePos, arrivalPos };
  };

  return {
    west: interpolateInset(westSeg, westIsStart),
    east: interpolateInset(eastSeg, eastIsStart),
  };
}

/**
 * Builds the active West/East 3D portal descriptors for a given world and its LineMap.
 */
export function buildWorldPortals(
  slug: string,
  linemap: Pick<WorldLineMapData, "segments" | "spawn">,
  resolveName: (targetSlug: string) => string
): WorldPortalPoint[] {
  const adj = getAdjacentWorldSlugs(slug);
  const edges = resolveLineMapEdgeEndpoints(linemap.segments, linemap.spawn);
  const portals: WorldPortalPoint[] = [];

  if (adj.west) {
    portals.push({
      side: "west",
      targetSlug: adj.west,
      targetName: resolveName(adj.west),
      pos: edges.west.edgePos,
      arrivalPos: edges.west.arrivalPos,
    });
  }
  if (adj.east) {
    portals.push({
      side: "east",
      targetSlug: adj.east,
      targetName: resolveName(adj.east),
      pos: edges.east.edgePos,
      arrivalPos: edges.east.arrivalPos,
    });
  }
  return portals;
}

/**
 * Computes the spawn point when arriving in a world from `entrySide` (`"west"` | `"east"`),
 * or falls back to the world's canonical center `spawn` for fast-travel.
 */
export function resolveWorldEntrySpawn(
  linemap: Pick<WorldLineMapData, "segments" | "spawn">,
  entrySide?: PortalSide
): [number, number, number] {
  if (!entrySide) return [...linemap.spawn];
  const edges = resolveLineMapEdgeEndpoints(linemap.segments, linemap.spawn);
  return entrySide === "west" ? [...edges.west.arrivalPos] : [...edges.east.arrivalPos];
}

export interface PortalProximityResult {
  nearby: WorldPortalPoint | null;
  distanceCm: number;
  shouldAutoWarp: boolean;
}

/**
 * Evaluates player proximity to active world warp portals.
 * - `nearby`: portal within `promptRadiusCm` (default 340 cm)
 * - `shouldAutoWarp`: true when inside `triggerRadiusCm` (default 150 cm), cooldown expired,
 *   and player is moving toward the exit (or pressing up/interact).
 */
export function evaluatePortalProximity(
  playerPos: readonly [number, number, number],
  portals: readonly WorldPortalPoint[],
  opts: {
    cooldownSecs: number;
    movingLeft: boolean;
    movingRight: boolean;
    promptRadiusCm?: number;
    triggerRadiusCm?: number;
  }
): PortalProximityResult {
  const promptR = opts.promptRadiusCm ?? 340;
  const triggerR = opts.triggerRadiusCm ?? 150;
  let best: WorldPortalPoint | null = null;
  let bestDist = Infinity;

  for (const p of portals) {
    // 2.5D rail distance primarily along X and Z, with generous Y tolerance for sloped gates
    const dx = playerPos[0] - p.pos[0];
    const dz = playerPos[2] - p.pos[2];
    const dy = (playerPos[1] - p.pos[1]) * 0.45;
    const dist = Math.hypot(dx, dy, dz);
    if (dist < bestDist) {
      bestDist = dist;
      best = p;
    }
  }

  if (!best || bestDist > promptR) {
    return { nearby: null, distanceCm: bestDist, shouldAutoWarp: false };
  }

  const pushingOut =
    (best.side === "west" && opts.movingLeft) ||
    (best.side === "east" && opts.movingRight);
  const shouldAutoWarp =
    opts.cooldownSecs <= 0 && bestDist <= triggerR && pushingOut;

  return {
    nearby: best,
    distanceCm: bestDist,
    shouldAutoWarp,
  };
}
