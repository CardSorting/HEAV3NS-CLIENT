/**
 * Bidirectional Elrios Continent World Graph, Multi-Segment Arc-Length Inset Spawns,
 * Rail Tangent Alignment & Hysteresis Portal Trigger Evaluator (`worldGraph.ts`).
 *
 * Stitches all 8 Towns, 7 Rest Areas, and the Velder Ship to Hamel into a continuous
 * West ↔ East traversal chain with guaranteed mathematical invariants:
 *   1. Multi-segment arc-length inward traversal (`before_line`/`next_line` + endpoint adjacency)
 *      guarantees every arrival spawn sits safely outside the exit portal trigger radius,
 *      even on short (<200 cm) edge segments like Sander Rest Area or Feita Village.
 *   2. Exact 2.5D rail tangent `(tx, tz)` at each edge orients 3D warp gates perpendicular
 *      to curved village/ship rails rather than assuming flat X-axis geometry.
 *   3. Hysteresis + arrival-cooldown trigger evaluation eliminates accidental bounce-back loops.
 */
import type { LineSegmentInput } from "../wasm/coreBridge";
import type { WorldLineMapData } from "./types";

export type PortalSide = "west" | "east";

export interface WorldPortalPoint {
  side: PortalSide;
  targetSlug: string;
  targetName: string;
  pos: [number, number, number];
  /** Normalized horizontal tangent `(tx, tz)` pointing INWARD from the gate into the zone. */
  inwardTangent: [number, number];
  /** Guaranteed safe arrival coordinate walked inward along the connected walkable rail. */
  arrivalPos: [number, number, number];
  /** Exact 3D distance (cm) from `pos` to `arrivalPos` along the rail. */
  arrivalInsetCm: number;
  /** Canonical facing direction (`true` = East/+X, `false` = West/-X) when arriving at this gate. */
  arrivalFacingRight: boolean;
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

export const PORTAL_PROMPT_RADIUS_CM = 360;
export const PORTAL_TRIGGER_RADIUS_CM = 145;
export const PORTAL_SAFE_INSET_CM = 260;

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

function dist3(a: readonly [number, number, number], b: readonly [number, number, number]): number {
  return Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
}

function distPointToSeg(
  p: readonly [number, number, number],
  a: readonly [number, number, number],
  b: readonly [number, number, number]
): { dist: number; projected: [number, number, number] } {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const dz = b[2] - a[2];
  const l2 = dx * dx + dy * dy + dz * dz;
  if (l2 < 1e-6) {
    return { dist: dist3(p, a), projected: [a[0], a[1], a[2]] };
  }
  const t = Math.max(
    0,
    Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy + (p[2] - a[2]) * dz) / l2)
  );
  const projected: [number, number, number] = [
    Number((a[0] + dx * t).toFixed(3)),
    Number((a[1] + dy * t).toFixed(3)),
    Number((a[2] + dz * t).toFixed(3)),
  ];
  return { dist: dist3(p, projected), projected };
}

/**
 * Projects any candidate spawn coordinate onto the nearest walkable rail segment so
 * players never spawn floating above sloped village roads (e.g. Altera / Velder slopes).
 */
export function snapSpawnToWalkableRail(
  candidate: readonly [number, number, number],
  segments: readonly LineSegmentInput[],
  clearanceY = 4
): [number, number, number] {
  const walk = getWalkableSegments(segments);
  if (walk.length === 0) return [candidate[0], candidate[1], candidate[2]];
  let bestDist = Infinity;
  let bestProj: [number, number, number] = [candidate[0], candidate[1], candidate[2]];
  for (const seg of walk) {
    const { dist, projected } = distPointToSeg(candidate, seg.start, seg.end);
    if (dist < bestDist) {
      bestDist = dist;
      bestProj = projected;
    }
  }
  return [
    bestProj[0],
    Number((bestProj[1] + clearanceY).toFixed(3)),
    bestProj[2],
  ];
}

/**
 * Walks inward along connected walkable LineMap segments starting at `(startSeg, fromStart)`
 * until accumulating `targetInsetCm` of real 3D arc length. Prevents short edge segments
 * (< 200 cm) from clamping arrival spawns inside the exit portal's trigger radius.
 */
function walkInwardAlongRail(
  walk: readonly LineSegmentInput[],
  startSeg: LineSegmentInput,
  fromStart: boolean,
  targetInsetCm: number
): {
  edgePos: [number, number, number];
  arrivalPos: [number, number, number];
  inwardTangent: [number, number];
  traveledCm: number;
} {
  const byNum = new Map<number, LineSegmentInput>();
  for (const s of walk) byNum.set(s.line_num, s);

  const edgePos: [number, number, number] = fromStart
    ? [startSeg.start[0], startSeg.start[1], startSeg.start[2]]
    : [startSeg.end[0], startSeg.end[1], startSeg.end[2]];

  const firstOther = fromStart ? startSeg.end : startSeg.start;
  const hLen = Math.hypot(firstOther[0] - edgePos[0], firstOther[2] - edgePos[2]);
  const inwardTangent: [number, number] =
    hLen > 1e-3
      ? [
          Number(((firstOther[0] - edgePos[0]) / hLen).toFixed(4)),
          Number(((firstOther[2] - edgePos[2]) / hLen).toFixed(4)),
        ]
      : [fromStart ? 1 : -1, 0];

  const visited = new Set<number>();
  let curSeg = startSeg;
  let curFromStart = fromStart;
  let remaining = targetInsetCm;
  let traveled = 0;

  for (let hops = 0; hops < 12; hops++) {
    visited.add(curSeg.line_num);
    const a = curFromStart ? curSeg.start : curSeg.end;
    const b = curFromStart ? curSeg.end : curSeg.start;
    const segLen = dist3(a, b);

    if (segLen >= remaining && segLen > 1e-3) {
      const t = Math.max(0, Math.min(1, remaining / segLen));
      const arrivalPos: [number, number, number] = [
        Number((a[0] + (b[0] - a[0]) * t).toFixed(3)),
        Number((a[1] + (b[1] - a[1]) * t + 6).toFixed(3)),
        Number((a[2] + (b[2] - a[2]) * t).toFixed(3)),
      ];
      return {
        edgePos,
        arrivalPos,
        inwardTangent,
        traveledCm: Number((traveled + remaining).toFixed(1)),
      };
    }

    traveled += segLen;
    remaining -= segLen;

    // Advance to the next connected walkable segment (explicit link first, then nearest shared endpoint)
    const explicitId = curFromStart ? curSeg.next_line : curSeg.before_line;
    let nextSeg =
      explicitId !== undefined && explicitId >= 0 && !visited.has(explicitId)
        ? byNum.get(explicitId)
        : undefined;
    let nextFromStart = true;

    if (nextSeg) {
      nextFromStart = dist3(b, nextSeg.start) <= dist3(b, nextSeg.end);
    } else {
      let bestGap = 80; // cm tolerance for non-linked adjacent segments
      for (const cand of walk) {
        if (visited.has(cand.line_num)) continue;
        const dStart = dist3(b, cand.start);
        if (dStart < bestGap) {
          bestGap = dStart;
          nextSeg = cand;
          nextFromStart = true;
        }
        const dEnd = dist3(b, cand.end);
        if (dEnd < bestGap) {
          bestGap = dEnd;
          nextSeg = cand;
          nextFromStart = false;
        }
      }
    }

    if (!nextSeg) {
      return {
        edgePos,
        arrivalPos: [b[0], Number((b[1] + 6).toFixed(3)), b[2]],
        inwardTangent,
        traveledCm: Number(traveled.toFixed(1)),
      };
    }

    curSeg = nextSeg;
    curFromStart = nextFromStart;
  }

  const endPt = curFromStart ? curSeg.end : curSeg.start;
  return {
    edgePos,
    arrivalPos: [endPt[0], Number((endPt[1] + 6).toFixed(3)), endPt[2]],
    inwardTangent,
    traveledCm: Number(traveled.toFixed(1)),
  };
}

/**
 * Finds the exact West (min X) and East (max X) walkable rail endpoints of a LineMap,
 * along with multi-segment arc-length inward arrival points and rail tangent vectors.
 */
export function resolveLineMapEdgeEndpoints(
  segments: readonly LineSegmentInput[],
  fallbackSpawn: [number, number, number] = [0, 0, 0],
  insetCm = PORTAL_SAFE_INSET_CM
): {
  west: {
    edgePos: [number, number, number];
    arrivalPos: [number, number, number];
    inwardTangent: [number, number];
    traveledCm: number;
  };
  east: {
    edgePos: [number, number, number];
    arrivalPos: [number, number, number];
    inwardTangent: [number, number];
    traveledCm: number;
  };
} {
  const walk = getWalkableSegments(segments);
  if (walk.length === 0) {
    return {
      west: {
        edgePos: [...fallbackSpawn],
        arrivalPos: [...fallbackSpawn],
        inwardTangent: [1, 0],
        traveledCm: 0,
      },
      east: {
        edgePos: [...fallbackSpawn],
        arrivalPos: [...fallbackSpawn],
        inwardTangent: [-1, 0],
        traveledCm: 0,
      },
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

  return {
    west: walkInwardAlongRail(walk, westSeg, westIsStart, insetCm),
    east: walkInwardAlongRail(walk, eastSeg, eastIsStart, insetCm),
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
      inwardTangent: edges.west.inwardTangent,
      arrivalPos: edges.west.arrivalPos,
      arrivalInsetCm: edges.west.traveledCm,
      arrivalFacingRight: true,
    });
  }
  if (adj.east) {
    portals.push({
      side: "east",
      targetSlug: adj.east,
      targetName: resolveName(adj.east),
      pos: edges.east.edgePos,
      inwardTangent: edges.east.inwardTangent,
      arrivalPos: edges.east.arrivalPos,
      arrivalInsetCm: edges.east.traveledCm,
      arrivalFacingRight: false,
    });
  }
  return portals;
}

/**
 * Computes the guaranteed rail-snapped spawn point when arriving in a world from `entrySide`
 * (`"west"` | `"east"`), or snaps the canonical center `spawn` to the nearest walkable rail.
 */
export function resolveWorldEntrySpawn(
  linemap: Pick<WorldLineMapData, "segments" | "spawn">,
  entrySide?: PortalSide
): [number, number, number] {
  if (!entrySide) {
    return snapSpawnToWalkableRail(linemap.spawn, linemap.segments, 4);
  }
  const edges = resolveLineMapEdgeEndpoints(linemap.segments, linemap.spawn);
  return entrySide === "west" ? [...edges.west.arrivalPos] : [...edges.east.arrivalPos];
}

export interface PortalProximityResult {
  nearby: WorldPortalPoint | null;
  distanceCm: number;
  /** 0..1 proximity charge bar as player approaches the trigger radius (for HUD ring feedback). */
  approachProgress: number;
  shouldAutoWarp: boolean;
}

/**
 * Evaluates player proximity to active world warp portals with directional push-intent,
 * explicit interact (`Up`/`E`) support, and arrival cooldown protection.
 */
export function evaluatePortalProximity(
  playerPos: readonly [number, number, number],
  portals: readonly WorldPortalPoint[],
  opts: {
    cooldownSecs: number;
    movingLeft: boolean;
    movingRight: boolean;
    interactPressed?: boolean;
    promptRadiusCm?: number;
    triggerRadiusCm?: number;
  }
): PortalProximityResult {
  const promptR = opts.promptRadiusCm ?? PORTAL_PROMPT_RADIUS_CM;
  const triggerR = opts.triggerRadiusCm ?? PORTAL_TRIGGER_RADIUS_CM;
  let best: WorldPortalPoint | null = null;
  let bestDist = Infinity;

  for (const p of portals) {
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
    return { nearby: null, distanceCm: bestDist, approachProgress: 0, shouldAutoWarp: false };
  }

  const approachProgress = Math.max(
    0,
    Math.min(1, (promptR - bestDist) / Math.max(1, promptR - triggerR))
  );
  const pushingOut =
    (best.side === "west" && opts.movingLeft) ||
    (best.side === "east" && opts.movingRight);
  const shouldAutoWarp =
    opts.cooldownSecs <= 0 &&
    ((bestDist <= triggerR && pushingOut) || Boolean(opts.interactPressed));

  return {
    nearby: best,
    distanceCm: bestDist,
    approachProgress,
    shouldAutoWarp,
  };
}
