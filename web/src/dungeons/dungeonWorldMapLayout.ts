/**
 * Pure-Logic Spatial Dungeon World Map Layout (`dungeonWorldMapLayout.ts`).
 *
 * Maps all 9 Elrios dungeon regions onto a panoramic `1200×640` Continental Dungeon
 * World Map and deterministically lays out every dungeon node inside each region
 * along a non-overlapping serpentine trail with cubic Bezier SVG routes.
 *
 * Guarantees (enforced by `web/tests/dungeons.test.mjs`):
 *   1. All 9 regions have pairwise center separation `>= 160px` and stay strictly inside
 *      safe perimeter margins (`x ∈ [90, 1110]`, `y ∈ [95, 545]`).
 *   2. Every dungeon in every region (all 49 restored singular-difficulty dungeons) gets
 *      bounded, non-overlapping node coordinates (`>= 125px` pairwise separation).
 *   3. Zero DOM dependencies (100% unit-testable in Node).
 */
import type { DungeonClearRecord, DungeonIndexEntry } from "./types.ts";

export const DUNGEON_MAP_WIDTH = 1200;
export const DUNGEON_MAP_HEIGHT = 640;
export const DUNGEON_MAP_MIN_REGION_SPACING_PX = 155;
export const DUNGEON_MAP_MIN_NODE_SPACING_PX = 120;
export const DUNGEON_CONTINENT_MAP_ART_URL = "/dungeons/maps/continent_elrios.webp";

export interface DungeonRegionMapPlacement {
  region: string;
  label: string;
  subtitle: string;
  chapterCode: string;
  chapterNum: number;
  biomeTag: string;
  loreBrief: string;
  mapArtUrl: string;
  x: number;
  y: number;
  xPct: number;
  yPct: number;
  accentHex: string;
  levelRange: string;
  tier: "continent" | "rift";
}

export interface DungeonNodePlacement {
  entry: DungeonIndexEntry;
  stageCode: string;
  orderIndex: number;
  x: number;
  y: number;
  xPct: number;
  yPct: number;
  isSecretBranch: boolean;
}

export interface DungeonRoutePath {
  fromKey: string;
  toKey: string;
  pathD: string;
  kind: "main" | "secret" | "rift";
}

const RAW_REGION_PLACEMENTS: ReadonlyArray<
  Omit<DungeonRegionMapPlacement, "xPct" | "yPct">
> = [
  {
    region: "Ruben",
    label: "Ruben",
    subtitle: "Emerald Forest & El Tree",
    chapterCode: "CH. I",
    chapterNum: 1,
    biomeTag: "ANCIENT FOREST",
    loreBrief: "Begin your vanguard expedition beneath the sunlit canopy of the El Tree.",
    mapArtUrl: "/dungeons/maps/region_ruben.webp",
    x: 240,
    y: 465,
    accentHex: "#4ade80",
    levelRange: "Lv.2–8",
    tier: "continent",
  },
  {
    region: "Elder",
    label: "Elder",
    subtitle: "Wally's Castle & Underground Lab",
    chapterCode: "CH. II",
    chapterNum: 2,
    biomeTag: "CITADEL HIGHLANDS",
    loreBrief: "Breach the clockwork aqueducts and shadow ramparts guarding Wally's Fortress.",
    mapArtUrl: "/dungeons/maps/region_elder.webp",
    x: 325,
    y: 290,
    accentHex: "#38bdf8",
    levelRange: "Lv.9–22",
    tier: "continent",
  },
  {
    region: "Bethma",
    label: "Bethma",
    subtitle: "Dragon Canyon & Airship",
    chapterCode: "CH. III",
    chapterNum: 3,
    biomeTag: "DRAGON CANYON",
    loreBrief: "Cross crimson mesas, lizardmen strongholds, and soaring sky-airships.",
    mapArtUrl: "/dungeons/maps/region_bethma.webp",
    x: 525,
    y: 495,
    accentHex: "#fb923c",
    levelRange: "Lv.23–34",
    tier: "continent",
  },
  {
    region: "Altera",
    label: "Altera",
    subtitle: "Floating Nasod Core",
    chapterCode: "CH. IV",
    chapterNum: 4,
    biomeTag: "SKY SANCTUARY",
    loreBrief: "Ascend to the drifting Nasod spires and confront the awakened King Core.",
    mapArtUrl: "/dungeons/maps/region_altera.webp",
    x: 588,
    y: 285,
    accentHex: "#22d3ee",
    levelRange: "Lv.34–44",
    tier: "continent",
  },
  {
    region: "Feita",
    label: "Feita",
    subtitle: "Shrine of Dedication",
    chapterCode: "CH. V",
    chapterNum: 5,
    biomeTag: "TWILIGHT SHRINE",
    loreBrief: "Purge encroaching demon legions from the cathedral peaks of Feita.",
    mapArtUrl: "/dungeons/maps/region_feita.webp",
    x: 768,
    y: 165,
    accentHex: "#a78bfa",
    levelRange: "Lv.42–50",
    tier: "continent",
  },
  {
    region: "Velder",
    label: "Velder",
    subtitle: "Besieged Royal Capital",
    chapterCode: "CH. VI",
    chapterNum: 6,
    biomeTag: "ROYAL BASTION",
    loreBrief: "Break the siege across burning bridges and reclaim the imperial citadel.",
    mapArtUrl: "/dungeons/maps/region_velder.webp",
    x: 915,
    y: 285,
    accentHex: "#f43f5e",
    levelRange: "Lv.48–56",
    tier: "continent",
  },
  {
    region: "Hamel",
    label: "Hamel",
    subtitle: "Ancient Water Capital",
    chapterCode: "CH. VII",
    chapterNum: 7,
    biomeTag: "SAPPHIRE CAPITAL",
    loreBrief: "Dive through crystal canals and sunken temples to rescue the Water Seal.",
    mapArtUrl: "/dungeons/maps/region_hamel.webp",
    x: 815,
    y: 468,
    accentHex: "#60a5fa",
    levelRange: "Lv.54–62",
    tier: "continent",
  },
  {
    region: "Sander",
    label: "Sander",
    subtitle: "Wind Desert & Behemoth",
    chapterCode: "CH. VIII",
    chapterNum: 8,
    biomeTag: "SOLAR DESERT",
    loreBrief: "Brave gale-carved sandstone canyons and calm the slumbering Behemoth.",
    mapArtUrl: "/dungeons/maps/region_sander.webp",
    x: 1072,
    y: 388,
    accentHex: "#fbbf24",
    levelRange: "Lv.60–68",
    tier: "continent",
  },
  {
    region: "Special",
    label: "Time & Space",
    subtitle: "Henir · Gate of Darkness",
    chapterCode: "EX",
    chapterNum: 9,
    biomeTag: "ASTRAL RIFT",
    loreBrief: "Challenge fractured timelines in Henir's Time & Space and Gate of Darkness.",
    mapArtUrl: "/dungeons/maps/region_special.webp",
    x: 588,
    y: 108,
    accentHex: "#c084fc",
    levelRange: "Lv.10–70",
    tier: "rift",
  },
];

export const CONTINENTAL_REGION_CHAIN: ReadonlyArray<string> = [
  "Ruben",
  "Elder",
  "Bethma",
  "Altera",
  "Feita",
  "Velder",
  "Hamel",
  "Sander",
];

export const ALL_REGION_NAV_ORDER: ReadonlyArray<string> = [
  ...CONTINENTAL_REGION_CHAIN,
  "Special",
];

const REGION_MAP = new Map<string, DungeonRegionMapPlacement>(
  RAW_REGION_PLACEMENTS.map((r) => [
    r.region,
    {
      ...r,
      xPct: (r.x / DUNGEON_MAP_WIDTH) * 100,
      yPct: (r.y / DUNGEON_MAP_HEIGHT) * 100,
    },
  ])
);

function buildSmoothCurve(ax: number, ay: number, bx: number, by: number): string {
  const dx = bx - ax;
  const dy = by - ay;
  const c1x = Math.round(ax + dx * 0.44);
  const c1y = Math.round(ay + dy * 0.14);
  const c2x = Math.round(bx - dx * 0.44);
  const c2y = Math.round(by - dy * 0.14);
  return `M ${Math.round(ax)} ${Math.round(ay)} C ${c1x} ${c1y}, ${c2x} ${c2y}, ${Math.round(bx)} ${Math.round(by)}`;
}

export function getAllDungeonRegionPlacements(): ReadonlyArray<DungeonRegionMapPlacement> {
  return Array.from(REGION_MAP.values());
}

export function getDungeonRegionPlacement(region: string): DungeonRegionMapPlacement {
  const known = REGION_MAP.get(region);
  if (known) return known;
  return {
    region,
    label: region,
    subtitle: "Elrios Dungeon Frontier",
    chapterCode: "CH. ?",
    chapterNum: 0,
    biomeTag: "FRONTIER",
    loreBrief: "Chart uncharted realms across Elrios.",
    mapArtUrl: DUNGEON_CONTINENT_MAP_ART_URL,
    x: 600,
    y: 320,
    xPct: 50,
    yPct: 50,
    accentHex: "#f97316",
    levelRange: "Lv.1–70",
    tier: "continent",
  };
}

/**
 * Pedagogical Wayfinder (Blue Archive / Arknights / HSR style):
 * Resolves the player's next recommended uncleared campaign dungeon in canonical chapter order
 * so both the Continental Overworld and Region Trail highlight a single clear NEXT FRONTIER beacon!
 */
export function resolveRecommendedNextDungeon(
  allDungeons: readonly DungeonIndexEntry[],
  clearRecords: Readonly<Record<string, DungeonClearRecord>>
): DungeonIndexEntry | null {
  for (const region of ALL_REGION_NAV_ORDER) {
    const inReg = allDungeons
      .filter((d) => d.region === region)
      .sort((a, b) => {
        const aSec = a.category === "secret" ? 1 : 0;
        const bSec = b.category === "secret" ? 1 : 0;
        if (aSec !== bSec) return aSec - bSec;
        return a.order_in_region - b.order_in_region || a.min_level - b.min_level;
      });
    for (const d of inReg) {
      if (!clearRecords[d.slug]) return d;
    }
  }
  return allDungeons[0] ?? null;
}

export function buildContinentalRegionRoutes(): DungeonRoutePath[] {
  const routes: DungeonRoutePath[] = [];
  for (let i = 0; i < CONTINENTAL_REGION_CHAIN.length - 1; i++) {
    const a = getDungeonRegionPlacement(CONTINENTAL_REGION_CHAIN[i]);
    const b = getDungeonRegionPlacement(CONTINENTAL_REGION_CHAIN[i + 1]);
    routes.push({
      fromKey: a.region,
      toKey: b.region,
      pathD: buildSmoothCurve(a.x, a.y, b.x, b.y),
      kind: "main",
    });
  }
  const altera = getDungeonRegionPlacement("Altera");
  const rift = getDungeonRegionPlacement("Special");
  routes.push({
    fromKey: altera.region,
    toKey: rift.region,
    pathD: buildSmoothCurve(altera.x, altera.y, rift.x, rift.y),
    kind: "rift",
  });
  return routes;
}

/**
 * Lays out all dungeons belonging to `region` onto a clean, non-overlapping spatial
 * progression trail inside `1200×640` logical coordinates, separating standard story
 * dungeons and Secret Dungeon branches cleanly and assigning gacha-style stage codes (`1-1`, `2-EX`).
 */
export function buildDungeonRegionNodeLayout(
  entries: readonly DungeonIndexEntry[]
): { nodes: DungeonNodePlacement[]; routes: DungeonRoutePath[] } {
  const sorted = [...entries].sort((a, b) => {
    const aSec = a.category === "secret" ? 1 : 0;
    const bSec = b.category === "secret" ? 1 : 0;
    if (aSec !== bSec) return aSec - bSec;
    return a.order_in_region - b.order_in_region || a.min_level - b.min_level;
  });

  const count = sorted.length;
  if (count === 0) return { nodes: [], routes: [] };

  const regMeta = getDungeonRegionPlacement(sorted[0].region);
  const chPrefix = regMeta.tier === "rift" ? "EX" : String(Math.max(1, regMeta.chapterNum));

  const nodes: DungeonNodePlacement[] = [];
  const minX = 140;
  const maxX = 1060;
  let stdSeq = 0;
  let secSeq = 0;

  const formatCode = (e: DungeonIndexEntry): string => {
    if (e.category === "secret") {
      secSeq += 1;
      return `${chPrefix}-EX${secSeq > 1 ? secSeq : ""}`;
    }
    stdSeq += 1;
    return `${chPrefix}-${stdSeq}`;
  };

  if (count <= 4) {
    const span = count === 1 ? 0 : (maxX - minX) / (count - 1);
    const waveY = [355, 255, 375, 245];
    for (let i = 0; i < count; i++) {
      const e = sorted[i];
      const x = count === 1 ? 600 : minX + span * i;
      const y = e.category === "secret" ? 480 : waveY[i % waveY.length];
      nodes.push({
        entry: e,
        stageCode: formatCode(e),
        orderIndex: i,
        x,
        y,
        xPct: (x / DUNGEON_MAP_WIDTH) * 100,
        yPct: (y / DUNGEON_MAP_HEIGHT) * 100,
        isSecretBranch: e.category === "secret",
      });
    }
  } else {
    // Smooth 2-row serpentine trail (top row left->right, bottom row left->right with staggered wave)
    const topCount = Math.ceil(count / 2);
    const botCount = count - topCount;
    const topSpan = topCount <= 1 ? 0 : (maxX - minX) / (topCount - 1);
    const botSpan = botCount <= 1 ? 0 : (maxX - minX) / (botCount - 1);

    for (let i = 0; i < count; i++) {
      const e = sorted[i];
      const isTop = i < topCount;
      const col = isTop ? i : i - topCount;
      const x = isTop
        ? topCount === 1
          ? 600
          : minX + topSpan * col
        : botCount === 1
          ? 600
          : minX + botSpan * col;
      const y = isTop
        ? col % 2 === 0
          ? 185
          : 235
        : col % 2 === 0
          ? 435
          : 485;
      nodes.push({
        entry: e,
        stageCode: formatCode(e),
        orderIndex: i,
        x,
        y,
        xPct: (x / DUNGEON_MAP_WIDTH) * 100,
        yPct: (y / DUNGEON_MAP_HEIGHT) * 100,
        isSecretBranch: e.category === "secret",
      });
    }
  }

  const routes: DungeonRoutePath[] = [];
  for (let i = 0; i < nodes.length - 1; i++) {
    const a = nodes[i];
    const b = nodes[i + 1];
    routes.push({
      fromKey: a.entry.slug,
      toKey: b.entry.slug,
      pathD: buildSmoothCurve(a.x, a.y, b.x, b.y),
      kind: b.isSecretBranch ? "secret" : "main",
    });
  }
  return { nodes, routes };
}
