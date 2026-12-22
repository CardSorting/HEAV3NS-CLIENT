/**
 * Original Astralyn Micro-Lore & Atmospheric Whispers (`astralLore.ts`).
 *
 * Supplies concise, evocative single-line world lore for realm transition
 * postcards and the Splash Screen — zero legacy template names or internals.
 */

export const ZONE_MICRO_LORE: Readonly<Record<string, string>> = Object.freeze({
  ruben_village:
    "Beneath ancient sylphwood boughs, every breeze carries echoes of silver wind chimes.",
  elder_village:
    "The gilded lanterns of Oakhaven never extinguish; windkeepers relight them each dusk.",
  elder_rest:
    "Fireflies gather along the moss bridges wherever travelers pause to share quiet song.",
  besma_village:
    "Sunstone spires drink the noon fire and breathe warm amber light all through the night.",
  besma_rest:
    "Nomads say wishes whispered into the hearth embers rise straight to the southern stars.",
  altera_village:
    "Crystal spans suspend Aetheria above the cloudline, humming softly in the aurora wind.",
  altera_rest:
    "On the glass terrace, snow falls upward for a heartbeat whenever the chimes strike noon.",
  feita_village:
    "High above the mist sea, weathered stone arches still frame constellations long forgotten.",
  feita_rest:
    "Travelers ring the overlook bell once at twilight to guide stray skyships safely home.",
  velder_village:
    "Golden banners ripple along marble avenues built to greet the very first sunrise.",
  velder_rest:
    "Blossom petals drift across the royal gardens from spring straight into early autumn.",
  velder_ship_to_hamel:
    "Lantern-lit sails glide over mirror water, charting courses by twin sapphire moons.",
  hamel_village:
    "Translucent canals glow from within as tidal prisms scatter starlight across every arch.",
  hamel_rest:
    "Salt air and soft chimes mingle on Coral Pier where midnight tides hum like cellos.",
  sander_village:
    "Emerald palms shelter turquoise springs mirrored beneath ribbons of warm desert gold.",
  sander_rest:
    "Silk canopies flutter under clear night skies where every constellation feels within reach.",
  guild_hall:
    "At the heart of Astralyn, the Sanctuary hearth welcomes every traveler by name.",
});

export const GENERAL_ASTRAL_LORE: readonly string[] = Object.freeze([
  "Floating sanctums drift gently along luminous currents called the Starlight Lanes.",
  "Every Astrolabe Gate turns in harmony with the horizon chimes of Astralyn.",
  "Fashion woven in the Celestial Atelier catches the color of whichever sky hangs overhead.",
  "Companions choose travelers whose footsteps match the rhythm of the open wind.",
]);

export function getLoreForZone(slugOrKey: string, seedIndex = 0): string {
  const norm = String(slugOrKey || "").toLowerCase().trim();
  if (ZONE_MICRO_LORE[norm]) return ZONE_MICRO_LORE[norm];
  const idx = Math.abs(Math.floor(seedIndex)) % GENERAL_ASTRAL_LORE.length;
  return GENERAL_ASTRAL_LORE[idx];
}
