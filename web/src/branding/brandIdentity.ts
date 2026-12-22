/**
 * Sovereign HEAV3NS Brand Identity, Display-Name Remap & Lore Layer (`brandIdentity.ts`).
 *
 * Centralizes every player-facing display string, currency name, region title,
 * hero epithet, and bespoke portrait URL so the client reads unmistakably as
 * **HEAV3NS** while keeping ALL internal manifest keys, world slugs, hero IDs,
 * and protocol identifiers 100% untouched for deterministic parity.
 */

export const BRAND = Object.freeze({
  title: "HEAV3NS",
  shortMark: "H3",
  realm: "Astralyn",
  realmSubtitle: "Floating Sanctums · Endless Skies",
  currency: "Astrals",
  currencyCode: "AST",
  gold: "Lumen",
  guildOrder: "Celestial Vanguard",
  courier: "Astrolabe Guild",
  boutique: "Celestial Atelier",
  sanctuary: "Astral Sanctuary",
  storyRooms: "Story Rooms",
  photoStudio: "Celestial Camera",
  profileCard: "Astral Card",
});

export interface WorldDisplayIdentity {
  slug: string;
  displayName: string;
  regionKicker: string;
  tagline: string;
  ambienceId:
    | "forest_breeze"
    | "canyon_wind"
    | "sky_citadel"
    | "highland_mist"
    | "capital_plaza"
    | "ocean_voyage"
    | "water_capital"
    | "desert_oasis"
    | "hearth_sanctuary";
  defaultAtmosphere: "dawn" | "daylight" | "golden" | "starlight" | "aurora";
  defaultWeather: "clear" | "blossom" | "rain" | "snow" | "embers" | "mist";
  postcardUrl: string;
}

export const WORLD_DISPLAY_IDENTITY: Readonly<Record<string, WorldDisplayIdentity>> = Object.freeze({
  ruben_village: {
    slug: "ruben_village",
    displayName: "Sylphwood Haven",
    regionKicker: "VERDANT REACH",
    tagline: "Sunlit canopies and ancient wind chimes",
    ambienceId: "forest_breeze",
    defaultAtmosphere: "daylight",
    defaultWeather: "blossom",
    postcardUrl: "/postcards/postcard_forest.webp",
  },
  elder_village: {
    slug: "elder_village",
    displayName: "Oakhaven Crossing",
    regionKicker: "WESTMARCH",
    tagline: "Cobblestone terraces beneath gilded lanterns",
    ambienceId: "forest_breeze",
    defaultAtmosphere: "golden",
    defaultWeather: "clear",
    postcardUrl: "/postcards/postcard_forest.webp",
  },
  elder_rest: {
    slug: "elder_rest",
    displayName: "Lantern Clearing",
    regionKicker: "REST HAVEN",
    tagline: "A tranquil glade lit by drifting fireflies",
    ambienceId: "forest_breeze",
    defaultAtmosphere: "dawn",
    defaultWeather: "blossom",
    postcardUrl: "/postcards/postcard_forest.webp",
  },
  besma_village: {
    slug: "besma_village",
    displayName: "Cinder Gorge",
    regionKicker: "SUNSTONE CANYON",
    tagline: "Amber spires carved by desert winds",
    ambienceId: "canyon_wind",
    defaultAtmosphere: "golden",
    defaultWeather: "embers",
    postcardUrl: "/postcards/postcard_oasis.webp",
  },
  besma_rest: {
    slug: "besma_rest",
    displayName: "Ember Oasis",
    regionKicker: "REST HAVEN",
    tagline: "Warm hearthfire beside sandstone arches",
    ambienceId: "canyon_wind",
    defaultAtmosphere: "starlight",
    defaultWeather: "embers",
    postcardUrl: "/postcards/postcard_oasis.webp",
  },
  altera_village: {
    slug: "altera_village",
    displayName: "Aetheria Citadel",
    regionKicker: "SKY SPIRES",
    tagline: "Floating crystal bridges high above the clouds",
    ambienceId: "sky_citadel",
    defaultAtmosphere: "aurora",
    defaultWeather: "snow",
    postcardUrl: "/postcards/postcard_citadel.webp",
  },
  altera_rest: {
    slug: "altera_rest",
    displayName: "Cloudglass Terrace",
    regionKicker: "REST HAVEN",
    tagline: "Silver winds sweeping across skyward glass",
    ambienceId: "sky_citadel",
    defaultAtmosphere: "dawn",
    defaultWeather: "mist",
    postcardUrl: "/postcards/postcard_citadel.webp",
  },
  feita_village: {
    slug: "feita_village",
    displayName: "Starfall Terrace",
    regionKicker: "HIGHLANDS",
    tagline: "Quiet ruins overlooking drifting cloud seas",
    ambienceId: "highland_mist",
    defaultAtmosphere: "starlight",
    defaultWeather: "mist",
    postcardUrl: "/postcards/postcard_citadel.webp",
  },
  feita_rest: {
    slug: "feita_rest",
    displayName: "Moonlit Overlook",
    regionKicker: "REST HAVEN",
    tagline: "Silver bells echoing through pale twilight",
    ambienceId: "highland_mist",
    defaultAtmosphere: "aurora",
    defaultWeather: "mist",
    postcardUrl: "/postcards/postcard_citadel.webp",
  },
  velder_village: {
    slug: "velder_village",
    displayName: "Solstice Capital",
    regionKicker: "ROYAL CROWN",
    tagline: "Grand boulevards bathed in golden sunset",
    ambienceId: "capital_plaza",
    defaultAtmosphere: "golden",
    defaultWeather: "clear",
    postcardUrl: "/postcards/postcard_capital.webp",
  },
  velder_rest: {
    slug: "velder_rest",
    displayName: "Amber Promenade",
    regionKicker: "REST HAVEN",
    tagline: "Evening chimes over royal marble gardens",
    ambienceId: "capital_plaza",
    defaultAtmosphere: "dawn",
    defaultWeather: "blossom",
    postcardUrl: "/postcards/postcard_capital.webp",
  },
  velder_ship_to_hamel: {
    slug: "velder_ship_to_hamel",
    displayName: "Celestia Galleon",
    regionKicker: "SKYWARD VOYAGE",
    tagline: "Open decks sailing across starlit waters",
    ambienceId: "ocean_voyage",
    defaultAtmosphere: "golden",
    defaultWeather: "mist",
    postcardUrl: "/postcards/postcard_water.webp",
  },
  hamel_village: {
    slug: "hamel_village",
    displayName: "Azure Tidewater",
    regionKicker: "SUNKEN PALACE",
    tagline: "Luminous canals and sapphire crystal fountains",
    ambienceId: "water_capital",
    defaultAtmosphere: "aurora",
    defaultWeather: "rain",
    postcardUrl: "/postcards/postcard_water.webp",
  },
  hamel_rest: {
    slug: "hamel_rest",
    displayName: "Coral Pier",
    regionKicker: "REST HAVEN",
    tagline: "Soft sea spray beneath lantern arches",
    ambienceId: "water_capital",
    defaultAtmosphere: "starlight",
    defaultWeather: "mist",
    postcardUrl: "/postcards/postcard_water.webp",
  },
  sander_village: {
    slug: "sander_village",
    displayName: "Mirage Oasis",
    regionKicker: "AMBER DUNES",
    tagline: "Turquoise pools beneath shimmering starlight",
    ambienceId: "desert_oasis",
    defaultAtmosphere: "golden",
    defaultWeather: "clear",
    postcardUrl: "/postcards/postcard_oasis.webp",
  },
  sander_rest: {
    slug: "sander_rest",
    displayName: "Starwind Camp",
    regionKicker: "REST HAVEN",
    tagline: "Silk canopies glowing under desert skies",
    ambienceId: "desert_oasis",
    defaultAtmosphere: "starlight",
    defaultWeather: "embers",
    postcardUrl: "/postcards/postcard_oasis.webp",
  },
  guild_hall: {
    slug: "guild_hall",
    displayName: "Astral Sanctuary",
    regionKicker: "HALL OF OATHS",
    tagline: "Warm gathering hall of the Celestial Vanguard",
    ambienceId: "hearth_sanctuary",
    defaultAtmosphere: "golden",
    defaultWeather: "clear",
    postcardUrl: "/postcards/postcard_capital.webp",
  },
});

export interface HeroDisplayIdentity {
  id: string;
  callname: string;
  epithet: string;
  accentHex: string;
  portraitUrl: string;
  lobbyBgUrl: string;
}

export const HERO_DISPLAY_IDENTITY: Readonly<Record<string, HeroDisplayIdentity>> = Object.freeze({
  elsword: {
    id: "elsword",
    callname: "Vael",
    epithet: "Solar Vanguard",
    accentHex: "#ef4444",
    portraitUrl: "/portraits/hero_elsword.webp",
    lobbyBgUrl: "/postcards/postcard_capital.webp",
  },
  aisha: {
    id: "aisha",
    callname: "Lyra",
    epithet: "Arcane Luminary",
    accentHex: "#a855f7",
    portraitUrl: "/portraits/hero_aisha.webp",
    lobbyBgUrl: "/sky/sky_aurora.webp",
  },
  rena: {
    id: "rena",
    callname: "Sylva",
    epithet: "Gale Warden",
    accentHex: "#22c55e",
    portraitUrl: "/portraits/hero_rena.webp",
    lobbyBgUrl: "/postcards/postcard_forest.webp",
  },
  raven: {
    id: "raven",
    callname: "Kael",
    epithet: "Obsidian Duelist",
    accentHex: "#64748b",
    portraitUrl: "/portraits/hero_raven.webp",
    lobbyBgUrl: "/sky/sky_starlight.webp",
  },
  eve: {
    id: "eve",
    callname: "Seraph",
    epithet: "Astral Sovereign",
    accentHex: "#38bdf8",
    portraitUrl: "/portraits/hero_eve.webp",
    lobbyBgUrl: "/postcards/postcard_citadel.webp",
  },
  chung: {
    id: "chung",
    callname: "Orin",
    epithet: "Azure Bastion",
    accentHex: "#60a5fa",
    portraitUrl: "/portraits/hero_chung.webp",
    lobbyBgUrl: "/postcards/postcard_water.webp",
  },
  ara: {
    id: "ara",
    callname: "Hana",
    epithet: "Foxfire Lancer",
    accentHex: "#f97316",
    portraitUrl: "/portraits/hero_ara.webp",
    lobbyBgUrl: "/sky/sky_golden.webp",
  },
  elesis: {
    id: "elesis",
    callname: "Astrid",
    epithet: "Dawnbreaker",
    accentHex: "#dc2626",
    portraitUrl: "/portraits/hero_elesis.webp",
    lobbyBgUrl: "/postcards/postcard_oasis.webp",
  },
});

export interface ClassDisplayIdentity {
  id: string;
  displayName: string;
  shortCode: string;
}

export const CLASS_DISPLAY_IDENTITY: Readonly<Record<string, ClassDisplayIdentity>> = Object.freeze({
  lord_knight: { id: "lord_knight", displayName: "Solar Paladin", shortCode: "SP" },
  rune_slayer: { id: "rune_slayer", displayName: "Rune Arcanist", shortCode: "RA" },
  elemental_master: { id: "elemental_master", displayName: "Astral Sage", shortCode: "AS" },
  wind_sneaker: { id: "wind_sneaker", displayName: "Gale Runner", shortCode: "GR" },
  blade_master: { id: "blade_master", displayName: "Ashblade", shortCode: "AB" },
  code_nemesis: { id: "code_nemesis", displayName: "Seraph Sovereign", shortCode: "SS" },
  iron_paladin: { id: "iron_paladin", displayName: "Azure Bastion", shortCode: "ZB" },
  sakra_devanam: { id: "sakra_devanam", displayName: "Lotus Lancer", shortCode: "LL" },
  blazing_heart: { id: "blazing_heart", displayName: "Dawnbreaker", shortCode: "DB" },
});

export interface NpcDisplayIdentity {
  key: string;
  portraitUrl: string;
  defaultTitle?: string;
}

export const NPC_PORTRAIT_URLS: Readonly<Record<string, string>> = Object.freeze({
  camilla: "/portraits/npc_camilla.webp",
  luriel: "/portraits/npc_luriel.webp",
  ariel: "/portraits/npc_ariel.webp",
});

export function getWorldDisplayIdentity(slugOrKey: string): WorldDisplayIdentity | undefined {
  const norm = String(slugOrKey || "").toLowerCase().trim();
  return WORLD_DISPLAY_IDENTITY[norm];
}

export function getWorldDisplayName(slugOrKey: string, fallback = "Sylphwood Haven"): string {
  return getWorldDisplayIdentity(slugOrKey)?.displayName ?? fallback;
}

export function getHeroPortraitUrl(heroId: string): string {
  const norm = String(heroId || "").toLowerCase().trim();
  return HERO_DISPLAY_IDENTITY[norm]?.portraitUrl ?? "/portraits/hero_elsword.webp";
}

export function getHeroLobbyBackdropUrl(heroId: string): string {
  const norm = String(heroId || "").toLowerCase().trim();
  return HERO_DISPLAY_IDENTITY[norm]?.lobbyBgUrl ?? "/splash/splash-keyart-sky.webp";
}

export function getHeroDisplayIdentity(heroId: string): HeroDisplayIdentity | undefined {
  const norm = String(heroId || "").toLowerCase().trim();
  return HERO_DISPLAY_IDENTITY[norm];
}

export function getHeroDisplayName(heroId: string, fallback?: string): string {
  return getHeroDisplayIdentity(heroId)?.callname ?? fallback ?? heroId;
}

export function getClassDisplayName(classIdOrTitle: string, fallback?: string): string {
  const norm = String(classIdOrTitle || "").toLowerCase().trim();
  if (CLASS_DISPLAY_IDENTITY[norm]) return CLASS_DISPLAY_IDENTITY[norm].displayName;
  const cleaned = sanitizeBrandText(String(classIdOrTitle || ""));
  return cleaned || fallback || classIdOrTitle;
}

export function getClassShortCode(classId: string, fallback?: string): string {
  const norm = String(classId || "").toLowerCase().trim();
  return CLASS_DISPLAY_IDENTITY[norm]?.shortCode ?? fallback ?? "";
}

export function getNpcPortraitUrl(npcNameOrId: string): string | null {
  const norm = String(npcNameOrId || "").toLowerCase().trim();
  for (const [key, url] of Object.entries(NPC_PORTRAIT_URLS)) {
    if (norm.includes(key)) return url;
  }
  return null;
}

export function formatAstrals(amount: number): string {
  const safe = Number.isFinite(amount) ? Math.max(0, Math.round(amount)) : 0;
  return `${safe.toLocaleString("en-US")} ${BRAND.currencyCode}`;
}

export function formatLumen(amount: number): string {
  const safe = Number.isFinite(amount) ? Math.max(0, Math.round(amount)) : 0;
  return `${safe.toLocaleString("en-US")} ${BRAND.gold}`;
}

const BRAND_REPLACEMENTS: ReadonlyArray<readonly [RegExp, string]> = [
  [/\bElsword\s+Cash\s+Shop\b/gi, BRAND.boutique],
  [/\bElrios\s+Guild\s+Hall\b/gi, BRAND.sanctuary],
  [/\bElrios\s+Guild\s+Board\b/gi, "Sanctuary Board"],
  [/\bEl\s+Search\s+Party\b/gi, BRAND.guildOrder],
  [/\bGuild\s+Hall\b/gi, BRAND.sanctuary],
  [/\bVelder\s+Ship\s+to\s+Hamel\b/gi, "Celestia Galleon"],
  [/\bVelder\s+Rest\s+Area\b/gi, "Amber Promenade"],
  [/\bbattleship\s+to\s+Hamel\b/gi, "Celestia Galleon"],
  [/\bship\s+to\s+Hamel\b/gi, "Celestia Galleon"],
  [/\bRuben\s+Village\b/gi, "Sylphwood Haven"],
  [/\bElder\s+Village\b/gi, "Oakhaven Crossing"],
  [/\bBethma\s+Village\b/gi, "Cinder Gorge"],
  [/\bBethma\s+Canyon\b/gi, "Sunstone Canyon"],
  [/\bAltera\s+Village\b/gi, "Aetheria Citadel"],
  [/\bAltera\s+Island\b/gi, "Aetheria Spires"],
  [/\bFeita\s+Village\b/gi, "Starfall Terrace"],
  [/\bVelder\s+Village\b/gi, "Solstice Capital"],
  [/\bHamel\s+Village\b/gi, "Azure Tidewater"],
  [/\bSander\s+Village\b/gi, "Mirage Oasis"],
  [/\bBarren\s+Sander\b/gi, "Amber Dunes"],
  [/\bWater\s+Temple\b/gi, "Tidal Spire"],
  [/\bWally's\s+Castle\b/gi, "the Old Keep"],
  [/\bEl\s+Tree\b/gi, "World Tree"],
  [/\bWrath\s+of\s+the\s+El\b/gi, "Wrath of the Stars"],
  [/\bEl\s+Shards?\b/gi, "Astral Shard"],
  [/\bK-?Ching\b/gi, BRAND.currency],
  [/\bElrios\b/gi, BRAND.realm],
  [/\bCobo\b/gi, BRAND.courier],
  [/\bCash\s+Shop\b/gi, BRAND.boutique],
  [/\bNasod\b/gi, "Automata"],
  [/\bPonggos\b/gi, "Skyforgers"],
  [/\bPonggo\b/gi, "Skyforger"],
  [/\bRuben\b/g, "Sylphwood"],
  [/\bElder\b/g, "Oakhaven"],
  [/\bBethma\b/g, "Sunstone"],
  [/\bBesma\b/g, "Sunstone"],
  [/\bAltera\b/g, "Aetheria"],
  [/\bFeita\b/g, "Starfall"],
  [/\bVelder\b/g, "Solstice"],
  [/\bHamel\b/g, "Tidewater"],
  [/\bSander\b/g, "Mirage"],
  [/\bCode:\s*Nemesis\b/gi, "Seraph Sovereign"],
  [/\bLord\s+Knight\b/gi, "Solar Paladin"],
  [/\bRune\s+Slayer\b/gi, "Rune Arcanist"],
  [/\bElemental\s+Master\b/gi, "Astral Sage"],
  [/\bWind\s+Sneaker\b/gi, "Gale Runner"],
  [/\bBlade\s+Master\b/gi, "Ashblade"],
  [/\bIron\s+Paladin\b/gi, "Azure Bastion"],
  [/\bSakra\s+Devanam\b/gi, "Lotus Lancer"],
  [/\bBlazing\s+Heart\b/gi, "Dawnbreaker"],
  [/\bElsword\b/g, "Vael"],
  [/\bAisha\b/g, "Lyra"],
  [/\bRena\b/g, "Sylva"],
  [/\bRaven\b/g, "Kael"],
  [/\bEve\b/g, "Seraph"],
  [/\bChung\b/g, "Orin"],
  [/\bAra\b/g, "Hana"],
  [/\bElesis\b/g, "Astrid"],
];

/**
 * Rewrites legacy template proper nouns inside player-facing UI strings without
 * mutating internal IDs, filenames, or URLs.
 */
export function sanitizeBrandText(text: string): string {
  if (!text) return text;
  let out = text;
  for (const [pattern, replacement] of BRAND_REPLACEMENTS) {
    out = out.replace(pattern, replacement);
  }
  return out;
}
