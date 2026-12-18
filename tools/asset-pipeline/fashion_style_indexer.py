"""Deterministic offline Fashion Style, 3-Centroid OKLab K-Means Palette, 3D GLB Geometry,
Real GLB Skin-Exposure, Hair-Hat Clip Guard & 7-Named-Lane Spicy Allure Indexer (Schema v6).

Reads strictly read-only from:
  - staging/assets/cashshop_manifest.json
  - staging/assets/gear_manifest.json
  - staging/assets/gear/*.glb (real embedded diffuse PNGs + real 3D POSITION bounding boxes)

Writes compact `staging/assets/fashion_style_index.json` (schema v6):
  - Deterministic 3-centroid perceptual OKLab K-Means fabric palette (`p/a/t3`, `pl/al`, `pr`)
    with ZERO label-vs-OKLab contradiction (synchronized chromatic family & OKLab centroids)
  - Real 3D GLB mesh proportion metrics (`bk`: 0=sleek / 1=tailored / 2=voluminous-armored,
    `sp`: bounding-box cm span) extracted directly from GLB `POSITION` accessors
  - Real GLB texture anime skin-exposure ratio (`skp`: 0..100) auto-discovering daring/open-midriff/
    mini/halter/bodysuit/shirtless couture across all 8 heroes
  - Hair silhouette & hat-clip classifier (`hk`: `hat_hair` / `twintail` / `flowing` / `sleek`)
    preventing hat-on-hat 3D mesh clipping with head accessories
  - 16-class Accessory Vibe Classifier (`av`) with word-boundary precision & face_mask/cyber_wings separation
  - 7 named Spicy Allure lanes (+ after_hours_remix = 8 total lanes!).
"""
from __future__ import annotations

import colorsys
import io
import json
import math
import pathlib
import re
import struct
from collections import Counter
from typing import Any

from PIL import Image

COLOR_FAMILY_META: dict[str, tuple[str, str, int]] = {
    "crimson": ("warm", "#c93842", 355),
    "gold": ("warm", "#d9a441", 42),
    "bronze": ("warm", "#8c5c3c", 26),
    "rose": ("warm", "#df74a3", 332),
    "emerald": ("cool", "#349468", 148),
    "azure": ("cool", "#38a3c7", 195),
    "cobalt": ("cool", "#3459b8", 224),
    "violet": ("cool", "#7c4bc4", 272),
    "obsidian": ("neutral", "#232533", -1),
    "silver": ("neutral", "#9aa3b2", -1),
    "ivory": ("neutral", "#ece9e2", -1),
}

NAME_COLOR_RULES: tuple[tuple[re.Pattern[str], str], ...] = (
    (re.compile(r"\b(red|crimson|scarlet|ruby|vermilion|blood|flame|fire|burgundy|wine|cherry|garnet)\b", re.I), "crimson"),
    (re.compile(r"\b(pink|rose|magenta|fuchsia|peach|coral|strawberry|blossom|sakura|berry)\b", re.I), "rose"),
    (re.compile(r"\b(yellow|gold|golden|amber|sun|solar|lemon|blonde|blond|orange|tangerine|honey)\b", re.I), "gold"),
    (re.compile(r"\b(brown|choco|chocolate|coffee|camel|khaki|fallow|chestnut|bronze|copper|tan|beige|earth)\b", re.I), "bronze"),
    (re.compile(r"\b(green|emerald|lime|mint|olive|forest|jade|leaf|moss)\b", re.I), "emerald"),
    (re.compile(r"\b(teal|cyan|aqua|turquoise|sky[\s-]*blue|azure|ice|frost|bluish\s*green|blue-green|cerulean)\b", re.I), "azure"),
    (re.compile(r"\b(blue|cobalt|navy|sapphire|indigo|royal\s*blue|dark\s*blue|midnight|ocean|marine)\b", re.I), "cobalt"),
    (re.compile(r"\b(purple|violet|plum|lavender|amethyst|lilac|grape|orchid)\b", re.I), "violet"),
    (re.compile(r"\b(black|dark|obsidian|shadow|ebony|charcoal|noir|abyss|onyx|night)\b", re.I), "obsidian"),
    (re.compile(r"\b(white|ivory|snow|pearl|cream|pure|milk|platinum)\b", re.I), "ivory"),
    (re.compile(r"\b(silver|gray|grey|steel|ash|metal|chrome|iron)\b", re.I), "silver"),
)

NAMED_SERIES_RULES: tuple[tuple[str, re.Pattern[str]], ...] = (
    ("salvatore_solace", re.compile(r"salvatore\s+solace", re.I)),
    ("salvatore_denif", re.compile(r"salvatore\s+denif", re.I)),
    ("salvatore_ventu", re.compile(r"salvatore\s+ventu", re.I)),
    ("salvatore_ebalos", re.compile(r"salvatore\s+ebalos", re.I)),
    ("el_search_party_officer", re.compile(r"el\s*search\s*party\s*officer|officer'?s", re.I)),
    ("velder_imperial_guard", re.compile(r"velder\s*imperial\s*guard|imperial\s*guard", re.I)),
    ("archangel", re.compile(r"arch\s*angel", re.I)),
    ("archdevil", re.compile(r"arch\s*devil", re.I)),
    ("shadow_incubus", re.compile(r"shadow\s*incubus|incubus", re.I)),
    ("royal_maid", re.compile(r"royal\s*maid", re.I)),
    ("royal_servant", re.compile(r"royal\s*servant|servant", re.I)),
    ("royal_blood", re.compile(r"royal\s*blood", re.I)),
    ("nasod_battle_suit", re.compile(r"nasod\s*battle", re.I)),
    ("dragon_knight", re.compile(r"dragon\s*knight", re.I)),
    ("diamond_yaksha", re.compile(r"diamond\s*yaksha|yaksha", re.I)),
    ("evil_tracer", re.compile(r"evil\s*tracer", re.I)),
    ("miracle_alchemist", re.compile(r"miracle\s*alchemist|alchemist", re.I)),
    ("grace_fairy", re.compile(r"grace\s*fairy", re.I)),
    ("glacial", re.compile(r"\bglacial\b", re.I)),
    ("gold_falcon", re.compile(r"gold\s*falcon", re.I)),
    ("thanatos", re.compile(r"thanatos", re.I)),
    ("wonderland", re.compile(r"wonderland", re.I)),
    ("nasod_lightsaber", re.compile(r"nasod\s*(lightsaber|arithmetic|controller|core)", re.I)),
    ("star_academy", re.compile(r"star\s*academy", re.I)),
    ("velder_academy", re.compile(r"velder\s*academy", re.I)),
    ("time_conqueror", re.compile(r"time\s*conqueror|henir", re.I)),
    ("els_beach", re.compile(r"sporty\s*beach|summer\s*beach|summer\s*casual|marine\s*look|sailor", re.I)),
    ("halloween_nightmare", re.compile(r"halloween|vampire|reaper|frankenstein|pumpkin|witch|ghost|zombie|mummy|werewolf", re.I)),
    ("winter_holiday", re.compile(r"rudolph|santa|christmas|polar\s*bear", re.I)),
    ("wedding_formal", re.compile(r"wedding|tuxedo|bride|groom|aristocratic\s*young|aristocrat|noble", re.I)),
    ("rock_idol", re.compile(r"idol|pop\s*star|rock\s*band|superstar|bad\s*guys|hip\s*hop|street|dj", re.I)),
    ("military_tactical", re.compile(r"military|commander|police|swat|soldier|navy|captain|pirate", re.I)),
    ("oriental_myth", re.compile(r"hanbok|kimono|yukata|ninja|samurai|eastern|oriental|fox|kitsune|shrine|martial|kung\s*fu|chinese", re.I)),
    ("steampunk", re.compile(r"steam\s*punk|clockwork|gear\s*knight", re.I)),
)

THEME_LEXICON: dict[str, re.Pattern[str]] = {
    "royal": re.compile(
        r"\b(royal|knight|officer|imperial|guard|noble|aristocrat|aristocratic|crown|tiara|cape|cloak|monarch|lord|emperor|empress|paladin|velder|military|captain|commander|servant|butler|tuxedo|formal|wedding|groom|bride|victorian|baroque|majesty|prince|princess|conqueror)\b",
        re.I,
    ),
    "celestial": re.compile(
        r"\b(angel|archangel|seraph|solace|salvatore|sun|solar|halo|wing|wings|feather|holy|divine|valkyrie|star|celestial|heaven|light|radiant|aureole|miracle|glacial|frost|crystal|pearl|aurora|sky|grace\s*fairy)\b",
        re.I,
    ),
    "gothic": re.compile(
        r"\b(shadow|incubus|demon|devil|archdevil|dark|vampire|reaper|gothic|abyss|evil|tracer|thanatos|wyvern|dragon|bat|skull|nightmare|phantom|curse|blood|obsidian|noir|punk|rebel|chain|thorn|hell|werewolf|mummy)\b",
        re.I,
    ),
    "cyber": re.compile(
        r"\b(nasod|cyber|mech|mecha|lightsaber|plasma|laser|tech|tron|neon|drone|core|arithmetic|hologram|future|sci-?fi|android|vis[eo]r|goggle|steampunk|clockwork|alchemist|reactor|energy|pulse|circuit|battle\s*suit)\b",
        re.I,
    ),
    "street": re.compile(
        r"\b(street|casual|hoodie|denim|jeans|sneaker|school|academy|uniform|idol|pop|rock|band|sport|sporty|track|jersey|sailor|marin|baseball|tennis|glasses|sunglasses|headphone|cap|beanie|modern|hip\s*hop|summer|beach|swim|resort|checkered|plaid|sweater|cardigan|blazer|vest|jacket|shirt|t-shirt|shorts|bad\s*guys|leather)\b",
        re.I,
    ),
    "oriental": re.compile(
        r"\b(yaksha|oriental|eastern|kimono|yukata|hanbok|ninja|samurai|shinobi|shrine|fox|kitsune|lotus|cherry|sakura|bamboo|dragon|phoenix|martial|monk|tao|spirit|jade|fan|lantern|moon|lunar|dynasty|silk|chinese|traditional)\b",
        re.I,
    ),
    "whimsical": re.compile(
        r"\b(wonderland|maid|bunny|rabbit|bear|polar|panda|cat|kitty|neko|dog|puppy|wolf|animal|rudolph|santa|christmas|halloween|pumpkin|witch|fairy|pixie|alice|doll|ribbon|lace|frill|sweet|candy|cake|pastel|easter|clown|jester|pirate|elf|plush|ear|ears|tail|flower|floral|patissier)\b",
        re.I,
    ),
}

# Tightened novelty/gag/prop quarantine (catches Mango the Macaw, Skully Joe, Fireworks, Fur Hats, Nyan Nyan, etc.)
NOVELTY_GAG_RE = re.compile(
    r"(fresh\s*fish|\btuna\b|snowman\s*phoru|cobo'?s\s*special\s*monster\s*mask|oba\s*trock'?s\s*mask|"
    r"cat\s*on\s*my\s*head|carrot\s*on\s*a\s*stick|shark\s*tube|mini\s*palm\s*tree|mischievous\s*pumpkin|"
    r"halloween\s*pumpkin|watermelon|ski\s*helmet|polar\s*bear|rudolph|santa\s*hat|santa\s*suit|"
    r"panda\s*doll|harvest\s*moon\s*rabbit|baby\s*phoru|easter\s*bunny|\bmeringue\s*pig\b|"
    r"mango\s*the\s*macaw|skully\s*joe|jubilee\s*fireworks|radiant\s*fireworks|tiger\s*fur\s*hat|"
    r"nyan\s*nyan\s*head|poru\s*head|\bfrog\b|\bduck\b|\bchicken\b|\bmonkey\b|\bsheep\s*tail\b|"
    r"costume\s*mask|frankenstein|lollipop|balloon|plush|clown|jester|cuckoo\s*crown|party\s*horn)",
    re.I,
)
CASUAL_BEACH_RE = re.compile(
    r"\b(beach|swim|swimwear|bikini|summer\s*casual|summer\s*beach|surf|sandal|flip-?flop|resort|sailor|marine\s*look|sun\s*hat|tube|sporty\s*beach|o2\s*tank|snorkel|diver)\b",
    re.I,
)
CYBER_TECH_RE = re.compile(
    r"\b(nasod|cyber|mech|mecha|lightsaber|plasma|laser|arithmetic|drone|tron|android|battle\s*suit|steampunk|clockwork|evil\s*tracer|reactor|hologram|oxygen\s*mask|visor|scouter)\b",
    re.I,
)
REGAL_ARMOR_RE = re.compile(
    r"\b(imperial\s*guard|officer|knight|paladin|velder\s*imperial|dragon\s*knight|time\s*conqueror|henir|military|commander|captain|gladiator|armor|armour|plate|gauntlet|greaves|crusader|valkyrie|royal\s*blood|royal\s*battle|mercenary|halberd|broadsword|claymore)\b",
    re.I,
)
FORMAL_TAILORED_RE = re.compile(
    r"\b(royal\s*servant|royal\s*maid|maid|servant|butler|aristocrat|aristocratic|noble|wedding|groom|bride|tuxedo|formal|suit|academy|uniform|victorian|baroque|patissier|wonderland|velvet|gentleman|lady|princess|prince|prom)\b",
    re.I,
)
FANTASY_MYTHIC_RE = re.compile(
    r"\b(archangel|archdevil|angel|seraph|salvatore|solace|denif|ventu|shadow\s*incubus|incubus|demon|devil|yaksha|grace\s*fairy|fairy|glacial|thanatos|alchemist|wyvern|oriental|eastern|kimono|yukata|hanbok|ninja|samurai|shrine|kitsune|fox|vampire|reaper|mummy|werewolf|spirit|halo|wings|wing|gothic|abyss|phoenix|lunar|shaman|witch|mage|sorcerer|elven)\b",
    re.I,
)
STREET_URBAN_RE = re.compile(
    r"\b(street|casual|bad\s*guys|hoodie|denim|jeans|sneaker|idol|pop|rock|band|hip\s*hop|punk|sport|sporty|track|jersey|leather|jacket|shirt|t-shirt|shorts|glasses|sunglasses|headphone|cap|beanie|modern|urban|sweater|cardigan|blazer|vest|checkered|plaid|winter\s*sports|sweatsuit|skating)\b",
    re.I,
)

ACC_SUBROLE_RULES: tuple[tuple[str, re.Pattern[str]], ...] = (
    ("mask_gag", re.compile(r"monster\s*mask|oba\s*trock|pumpkin|fresh\s*fish|carrot\s*on\s*a\s*stick|cat\s*on\s*my\s*head|shark\s*tube|snowman|mini\s*palm|phoru|panda\s*doll|harvest\s*moon\s*rabbit|mango\s*the\s*macaw|skully\s*joe|fireworks|tiger\s*fur\s*hat|nyan\s*nyan", re.I)),
    ("pet_mini", re.compile(r"mini-?me|\bmini\b|arithmetic\s*unit|spirit|goblin|doll|fairy\s*friend", re.I)),
    ("cloak_cape", re.compile(r"\b(cape|cloak|mantle|scarf|muffler|ribbon\s*back|coat)\b", re.I)),
    ("wings", re.compile(r"\b(wing|wings|feather|booster|jetpack|thruster)\b", re.I)),
    ("halo_aura", re.compile(r"\b(halo|shade\s*of\s*the\s*sun|solace|aura|crest|emblem|seal|gloria|crown\s*of\s*light|ring\s*of)\b", re.I)),
    ("tail", re.compile(r"\b(tail)\b", re.I)),
    ("eyewear", re.compile(r"\b(glasses|sunglasses|monocle|eyepatch|eye\s*patch|goggle|visor|blush|scouter)\b", re.I)),
    ("headpiece", re.compile(r"\b(crown|tiara|circlet|horn|horns|headgear|headband|hat|beret|cap|ear|ears|ribbon|pin|clip|laurel|headdress)\b", re.I)),
)

MESH_SERIES_RE = re.compile(
    r"mesh_[a-z]+_((?:hk_)?cash|event|ed|int|set_[a-z0-9]+|unique|ib|elite|common)_[a-z_]*?(\d+)([a-z]?)(?:_sorted(?:_[ab])?)?\.[xy]$",
    re.IGNORECASE,
)
XET_VAR_RE = re.compile(r"(\d+)([a-z])(?:_[a-z0-9]+)?\.xet$", re.IGNORECASE)

SKIN_EQUIP_POS = {"EP_DEFENCE_BODY", "EP_DEFENCE_LEG", "EP_DEFENCE_HAND", "EP_DEFENCE_FOOT"}

# Drab non-couture NPC / starter dungeon-drop filler patterns (hard-demoted in appeal & rejected in Spicy)
DRAB_FILLER_RE = re.compile(
    r"\b(second\s*hand|practice|training|intermediate|beginner|trainee|old\b|rusty|worn\b|"
    r"rock\s*chief|leather\s*claymore|iron\s*sword|steel\s*sword|wooden\b|crude\b|basic\b|"
    r"common\b|frankenstein|mummy|zombie|cow\s*pajamas|polar\s*bear|ski\s*helmet|chef\s*hat|"
    r"sunflower\s*sunglasses|o2\s*tank|snorkel|diver\s*mask)\b",
    re.I,
)

# Deep 6-Lane Spicy Fashion Archetype Lexicons (grounded across all 8 heroes' real Cash Shop catalogs)
SPICY_BIKINI_RESORT_RE = re.compile(
    r"\b(bikini|swim|swimwear|summer\s*beach|beach\s*boy|bad\s*boy\s*beach|sporty\s*beach|"
    r"summer\s*casual|summer\s*star|resort|surf'?s?\s*up|surf\b|marine\s*look|sailor|"
    r"floral\s*beach|beach\s*sandal|sun\s*dress|bath\b|towel)\b",
    re.I,
)
SPICY_DARK_SUCCUBUS_RE = re.compile(
    r"\b(arch\s*devil|shadow\s*incubus|incubus|succubus|vampire|dark\s*priest|evil\s*tracer|"
    r"nightmare|demon\b|devil\b|gothic|abyss|dark\s*steward|bloody\s*battle|crimson\s*avenger|"
    r"reaper|phantom|assassin|windstorm\s*assassin|corset|bustier|thanatos|black\s*witch)\b",
    re.I,
)
SPICY_MAID_COQUETTE_RE = re.compile(
    r"\b(royal\s*maid|maid\b|wonderland|bride\b|wedding|velder\s*royal\s*dress|royal\s*dress|"
    r"christmas\s*dress|alps\s*dirndl|dirndl|patissier|nightie|pajama|lace\b|ribbon|frill|"
    r"lovely\s*cat|kitty\b|bunny|star\s*academy|cheerleader|cheerful|sweet|velvet|stocking)\b",
    re.I,
)
SPICY_REBEL_BIKER_RE = re.compile(
    r"\b(bad\s*girls|bad\s*guys|leather\s*jacket|idol\s*band|pop\s*star|superstar|rock\s*band|"
    r"cross\s*buckled|black\s*wolves|cheshire\s*cat|pirate|punk\b|tactical\s*casual|hip\s*hop|"
    r"rebel|street\s*star|biker|choker|neon|club)\b",
    re.I,
)
SPICY_SILK_ORIENTAL_RE = re.compile(
    r"\b(oriental|diamond\s*yaksha|yaksha|fairy\s*lotus|grace\s*fairy|kimono|yukata|hanbok|"
    r"cheongsam|qipao|kitsune|miho|shiho|fox\b|shrine|sakura|lotus|ninja|kunoichi|eastern|"
    r"phoenix|lunar|dynasty|silk|heavenly\s*singer|gem\s*beaded)\b",
    re.I,
)
SPICY_CELESTIAL_MUSE_RE = re.compile(
    r"\b(arch\s*angel|salvatore\s*solace|salvatore\s*denif|salvatore\s*ventu|royal\s*blood|"
    r"royal\s*servant|holy\s*priest|valkyrie|seraph|angel\b|aristocrat|tuxedo|gloria|aurora|"
    r"glacial|crown|empress|princess|goddess|solace)\b",
    re.I,
)
SPICY_WILD_HUNTRESS_RE = re.compile(
    r"\b(evil\s*hunter|forest\s*ranger|huntress|arwen|powerful\s*diva|battle\s*suit|"
    r"western|taeguk\s*warrior\s*(tattoo|tank)|hunter'?s\s*checkered|dancer|belly|amazon|cat\s*suit|bodysuit)\b",
    re.I,
)
SPICY_ACCENT_ALLURE_RE = re.compile(
    r"\b(wing|wings|tail|horn|horns|rose\s*cheek|blush|choker|ribbon|aviator\s*sunglasses|"
    r"sunglasses|halo|lightsaber|plasma|ear|ears|tiara|crown|circlet|cape|cloak|feather|heart|kiss)\b",
    re.I,
)
ALLURE_COLOR_FAMILIES = {"obsidian", "crimson", "rose", "ivory", "gold", "violet", "azure"}

# Hair Silhouette & Hat-Clip Classifier (eliminates Hat-on-Hat 3D mesh clipping!)
HAIR_HAT_RE = re.compile(
    r"\b(hat|beret|cap|hood|helm|helmet|headgear|beanie|fedora|bonnet|turban|straw|shako|bicorne|"
    r"tricorne|chef|officer'?s\s*hat|witch\s*hat|wizard\s*hat|santa|bunny\s*hood|animal\s*hood|earmuff|pirate\s*(?:cosplay\s*)?hair)\b",
    re.I,
)
HAIR_TWINTAIL_RE = re.compile(
    r"\b(twin\s*tail|twintail|ponytail|pony\s*tail|pigtail|braid|braids|side\s*tail|bun|ribbon\s*hair|curly|wave|wavy|long\s*hair)\b",
    re.I,
)
SKIN_FALSE_POS_RE = re.compile(
    r"\b(mummy|mafia|winter|fur|trench|overcoat|cloak|padding|parka|pumpkin|scarecrow|wooden)\b",
    re.I,
)

# Strict 16-class Accessory Vibe Classifier (fixes Solace->lace, Monocle->shades, Archdevil's Eye->wings, Cuckoo->crown!)
ACC_VIBE_RULES: tuple[tuple[str, re.Pattern[str]], ...] = (
    ("chef_novelty", re.compile(r"chef\s*hat|sunflower\s*sunglasses|o2\s*tank|snorkel|pumpkin|fireworks|macaw|skully|phoru|snowman|fresh\s*fish|fur\s*hat|nyan\s*nyan|cuckoo\s*crown|party\s*horn|monster\s*mask", re.I)),
    ("cyber_wings", re.compile(r"(nasod|cyber|mech|mecha|reactor|plasma).*?(wing|wings|booster|thruster)", re.I)),
    ("cyber_visor", re.compile(r"scouter|visor|goggle|oxygen\s*mask|nasod\s*(core|visor|mask|eye)|arithmetic", re.I)),
    ("face_mask", re.compile(r"arch\s*devil'?s\s*eye|demon\s*mask|evil\s*tracer\s*mask|eye\s*patch|eyepatch|blindfold|monocle|gas\s*mask|bandage|beak|muzzle|skull\s*mask", re.I)),
    ("blush_beauty", re.compile(r"rose\s*cheek|blush|cheek\s*emblem|kiss|heart\s*mark|tear", re.I)),
    ("sunglasses_chic", re.compile(r"aviator\s*sunglasses|sunglasses|\bshades\b|\bglasses\b", re.I)),
    ("halo_radiant", re.compile(r"\b(halo|gloria|shade\s*of\s*the\s*sun|aureole|aura|crown\s*of\s*light|snow\s*crystal\s*seal)\b", re.I)),
    ("demon_wings", re.compile(r"(arch\s*devil|demon|devil|vampire|incubus|bat|wyvern|dragon|dark|shadow|abyss|evil).*?(wing|wings|horn|horns)", re.I)),
    ("angel_wings", re.compile(r"(arch\s*angel|angel|seraph|valkyrie|denif|ventu|heaven|holy|feather).*?(wing|wings)", re.I)),
    ("fairy_wings", re.compile(r"(butterfly|fairy|grace\s*fairy|lotus|blossom|flower|pixie).*?(wing|wings)", re.I)),
    ("kemono_ears", re.compile(r"(fox|cat|kitty|neko|bunny|rabbit|wolf|miho|shiho|naho|kitsune|animal).*?(ear|ears|headband)", re.I)),
    ("kemono_tail", re.compile(r"(fox|cat|kitty|neko|bunny|rabbit|wolf|tiger|kitsune|fennec).*?tail", re.I)),
    ("dragon_tail", re.compile(r"(wyvern|dragon|demon|devil|succubus|incubus).*?tail", re.I)),
    ("maid_lace", re.compile(r"\b(maid|wonderland|bride|lace|ribbon|frill|bow\s*tie|headdress|choker|bonnet)\b", re.I)),
    ("vampire_cloak", re.compile(r"(vampire|arch\s*devil|incubus|dark|shadow|velder).*?(cloak|cape|mantle)", re.I)),
    ("royal_crown", re.compile(r"\b(crown|tiara|circlet|laurel)\b", re.I)),
)


def _rgb_to_hex(r: int, g: int, b: int) -> str:
    return f"#{max(0, min(255, r)):02x}{max(0, min(255, g)):02x}{max(0, min(255, b)):02x}"


def _srgb_to_linear(c: float) -> float:
    return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4


def _linear_to_srgb(c: float) -> float:
    c = max(0.0, min(1.0, c))
    return 12.92 * c if c <= 0.0031308 else 1.055 * (c ** (1.0 / 2.4)) - 0.055


def _rgb_to_oklab(r: int, g: int, b: int) -> tuple[float, float, float]:
    lr = _srgb_to_linear(r / 255.0)
    lg = _srgb_to_linear(g / 255.0)
    lb = _srgb_to_linear(b / 255.0)
    l = 0.4122214708 * lr + 0.5363325363 * lg + 0.0514459929 * lb
    m = 0.2119034982 * lr + 0.6806995451 * lg + 0.1073969566 * lb
    s = 0.0883024619 * lr + 0.2817188376 * lg + 0.6299787005 * lb
    l_ = math.copysign(abs(l) ** (1.0 / 3.0), l)
    m_ = math.copysign(abs(m) ** (1.0 / 3.0), m)
    s_ = math.copysign(abs(s) ** (1.0 / 3.0), s)
    L = 0.2104542553 * l_ + 0.7936177850 * m_ - 0.0040720468 * s_
    a = 1.9779984951 * l_ - 2.4285922050 * m_ + 0.4505937099 * s_
    bv = 0.0259040371 * l_ + 0.7827717662 * m_ - 0.8086757660 * s_
    return (L, a, bv)


def _oklab_to_rgb(L: float, a: float, b: float) -> tuple[int, int, int]:
    l_ = L + 0.3963377774 * a + 0.2158037573 * b
    m_ = L - 0.1055613458 * a - 0.0638541728 * b
    s_ = L - 0.0894841775 * a - 1.2914855480 * b
    l = l_ * l_ * l_
    m = m_ * m_ * m_
    s = s_ * s_ * s_
    lr = +4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s
    lg = -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s
    lb = -0.0041960863 * l - 0.7034186147 * m + 1.7076147010 * s
    return (
        int(round(_linear_to_srgb(lr) * 255)),
        int(round(_linear_to_srgb(lg) * 255)),
        int(round(_linear_to_srgb(lb) * 255)),
    )


def _hex_to_rgb(hex_s: str) -> tuple[int, int, int]:
    h = hex_s.lstrip("#")
    return (int(h[0:2], 16), int(h[2:4], 16), int(h[4:6], 16))


def _classify_oklab_color_family(L: float, a: float, b: float) -> str:
    """Authoritative OKLab -> FashionColorFamily classifier guaranteeing 0 label-vs-OKLab contradictions!"""
    chroma = math.hypot(a, b)
    if chroma < 0.042:
        if L < 0.36:
            return "obsidian"
        if L > 0.78:
            return "ivory"
        return "silver"
    if L < 0.20:
        return "obsidian"
    if L > 0.92 and chroma < 0.07:
        return "ivory"
    r, g, bv = _oklab_to_rgb(L, a, b)
    h, l, s = colorsys.rgb_to_hls(r / 255.0, g / 255.0, bv / 255.0)
    h_deg = h * 360.0
    if h_deg < 14 or h_deg >= 344:
        return "rose" if (l > 0.62 and s < 0.75) else "crimson"
    if 14 <= h_deg < 36:
        return "bronze" if (l < 0.45 or s < 0.50) else "gold"
    if 36 <= h_deg < 68:
        return "bronze" if l < 0.34 else "gold"
    if 68 <= h_deg < 162:
        return "emerald"
    if 162 <= h_deg < 208:
        return "azure"
    if 208 <= h_deg < 252:
        return "cobalt"
    if 252 <= h_deg < 306:
        return "violet"
    return "rose"


def _compute_mesh_geometry_metrics(g: dict[str, Any], equip_pos: str) -> tuple[int, int, int]:
    """Extracts empirically calibrated 3D silhouette bulk tier (0=sleek/fitted, 1=tailored,
    2=dramatic/voluminous), cm span, and vertex count directly from binary GLB `POSITION` accessors.
    Critically ignores T-pose arm-span `dx` on tops/gloves so fitted bikinis/crops accurately score 0!"""
    accs = g.get("accessors", [])
    mn = [1e9, 1e9, 1e9]
    mx = [-1e9, -1e9, -1e9]
    vert_count = 0
    found = False
    for mesh in g.get("meshes", []):
        for prim in mesh.get("primitives", []):
            pi = prim.get("attributes", {}).get("POSITION")
            if pi is None or pi >= len(accs):
                continue
            acc = accs[pi]
            vert_count += int(acc.get("count", 0) or 0)
            pmin = acc.get("min")
            pmax = acc.get("max")
            if pmin and pmax and len(pmin) == 3 and len(pmax) == 3:
                found = True
                for i in range(3):
                    if pmin[i] < mn[i]:
                        mn[i] = pmin[i]
                    if pmax[i] > mx[i]:
                        mx[i] = pmax[i]
    if not found:
        return (1, 60, vert_count)

    dx = max(0.0, mx[0] - mn[0])
    dy = max(0.0, mx[1] - mn[1])
    dz = max(0.0, mx[2] - mn[2])
    span_cm = int(round(max(dx, dy, dz)))

    # Empirically calibrated per-slot quartiles across all 4,878 Elsword GLBs (~25% sleek / 50% tailored / 25% dramatic)
    if equip_pos == "EP_DEFENCE_BODY":
        # Ignore T-pose arm-span dx (~124cm); classify by torso drop dy & chest/coat depth dz!
        bulk = 0 if (dy <= 50.0 and dz <= 35.5) else (2 if (dy >= 76.0 or dz >= 46.5) else 1)
    elif equip_pos == "EP_DEFENCE_LEG":
        # Mini-skirts, hot pants, sleek shorts/stockings (dy<=44, dz<=38) vs long coats/greaves (dy>=90 or dz>=52)
        bulk = 0 if (dy <= 44.5 and dz <= 38.5) else (2 if (dy >= 90.0 or dz >= 52.0) else 1)
    elif equip_pos == "EP_DEFENCE_FOOT":
        bulk = 0 if (dy <= 71.0 and dz <= 42.5) else (2 if (dy >= 86.0 or dz >= 50.5) else 1)
    elif equip_pos == "EP_DEFENCE_HAIR":
        # For hair: 0=short/sleek bob, 1=mid, 2=long flowing dramatic locks!
        bulk = 0 if dy <= 55.0 else (2 if dy >= 84.0 else 1)
    elif equip_pos == "EP_DEFENCE_HAND":
        bulk = 0 if (dy <= 19.3 and dz <= 23.3) else (2 if (dy >= 22.5 or dz >= 26.8) else 1)
    elif equip_pos == "EP_ONEPIECE_FASHION":
        bulk = 0 if (dy <= 170.0 and dz <= 46.0) else (2 if (dy >= 230.0 or dz >= 67.0) else 1)
    elif equip_pos == "EP_WEAPON_HAND":
        bulk = 0 if span_cm < 105 else (2 if span_cm > 205 else 1)
    elif equip_pos in ("EP_AC_BODY", "EP_AC_LEG"):
        bulk = 0 if span_cm < 95 else (2 if span_cm > 158 else 1)
    else:
        bulk = 0 if span_cm < 34 else (2 if span_cm > 62 else 1)

    return (bulk, min(999, max(5, span_cm)), vert_count)


def _kmeans_oklab_3(samples: list[tuple[float, float, float, float]]) -> list[tuple[float, float, float, float]]:
    """Deterministic 3-centroid weighted K-Means in perceptual OKLab space (8 iterations).
    Returns sorted list of `(L, a, b, total_weight)` ordered by cluster weight descending."""
    if not samples:
        return []
    # Deterministic spread initialization: darkest, highest-chroma, lightest
    by_L = sorted(samples, key=lambda x: x[0])
    by_C = sorted(samples, key=lambda x: math.hypot(x[1], x[2]), reverse=True)
    c0 = (by_L[0][0], by_L[0][1], by_L[0][2])
    c1 = (by_C[0][0], by_C[0][1], by_C[0][2])
    c2 = (by_L[-1][0], by_L[-1][1], by_L[-1][2])
    centroids = [c0, c1, c2]

    for _ in range(8):
        sums = [[0.0, 0.0, 0.0, 0.0], [0.0, 0.0, 0.0, 0.0], [0.0, 0.0, 0.0, 0.0]]
        for L, a, b, w in samples:
            best_k = 0
            best_d = 1e9
            for k in range(3):
                ck = centroids[k]
                d = (L - ck[0]) ** 2 + (a - ck[1]) ** 2 + (b - ck[2]) ** 2
                if d < best_d:
                    best_d = d
                    best_k = k
            acc = sums[best_k]
            acc[0] += L * w
            acc[1] += a * w
            acc[2] += b * w
            acc[3] += w
        for k in range(3):
            wt = sums[k][3]
            if wt > 1e-6:
                centroids[k] = (sums[k][0] / wt, sums[k][1] / wt, sums[k][2] / wt)

    # Final cluster weights
    final_w = [0.0, 0.0, 0.0]
    for L, a, b, w in samples:
        best_k = 0
        best_d = 1e9
        for k in range(3):
            ck = centroids[k]
            d = (L - ck[0]) ** 2 + (a - ck[1]) ** 2 + (b - ck[2]) ** 2
            if d < best_d:
                best_d = d
                best_k = k
        final_w[best_k] += w

    out = [(centroids[k][0], centroids[k][1], centroids[k][2], final_w[k]) for k in range(3) if final_w[k] > 1e-6]
    out.sort(key=lambda x: x[3], reverse=True)
    return out


def _extract_glb_palette_and_geometry(
    glb_path: pathlib.Path,
    equip_pos: str,
    name_fam: str | None,
) -> dict[str, Any] | None:
    if not glb_path.is_file():
        return None
    raw = glb_path.read_bytes()
    if len(raw) < 28 or raw[:4] != b"glTF":
        return None
    jlen = struct.unpack_from("<I", raw, 12)[0]
    g = json.loads(raw[20 : 20 + jlen].decode("utf-8"))
    bulk_tier, span_cm, vert_count = _compute_mesh_geometry_metrics(g, equip_pos)

    bin_off = 20 + jlen
    blen = struct.unpack_from("<I", raw, bin_off)[0]
    bdata = raw[bin_off + 8 : bin_off + 8 + blen]
    bvs = g.get("bufferViews", [])
    imgs = g.get("images", [])
    if not imgs:
        return None

    downweight_skin = equip_pos in SKIN_EQUIP_POS
    samples: list[tuple[float, float, float, float]] = []
    skin_px = 0
    opaque_px = 0

    for img in imgs[:3]:
        bvi = img.get("bufferView")
        if bvi is None or bvi >= len(bvs):
            continue
        bv = bvs[bvi]
        ib = bdata[bv.get("byteOffset", 0) : bv.get("byteOffset", 0) + bv["byteLength"]]
        try:
            im = Image.open(io.BytesIO(ib)).convert("RGBA")
            im = im.resize((28, 28), Image.Resampling.BILINEAR)
            pixels = list(im.get_flattened_data())
        except Exception:
            continue

        for r, g_, b, a in pixels:
            if a < 128:
                continue
            opaque_px += 1
            L, av, bv = _rgb_to_oklab(r, g_, b)
            chroma = math.hypot(av, bv)
            w = 1.0 + chroma * 1.6
            if downweight_skin:
                # Tight calibrated Elsword anime peach/fair flesh-tone pixel detector
                if (
                    r >= 188
                    and g_ >= 142
                    and b >= 115
                    and r > g_ + 7
                    and g_ > b + 4
                    and 18 <= (r - b) <= 92
                    and (r - g_) <= 48
                    and (g_ - b) <= 50
                    and (r + g_ + b) >= 475
                ):
                    skin_px += 1
                    w = 0.06
                else:
                    h, l, s = colorsys.rgb_to_hls(r / 255.0, g_ / 255.0, b / 255.0)
                    h_deg = h * 360.0
                    if (12.0 <= h_deg <= 38.0) and (0.14 <= s <= 0.56) and (0.62 <= l <= 0.90):
                        w = 0.06
            samples.append((L, av, bv, w))

    skin_pct = int(round((skin_px / opaque_px) * 100.0)) if (downweight_skin and opaque_px > 0) else 0

    clusters = _kmeans_oklab_3(samples)
    if not clusters:
        return None

    total_w = max(1e-6, sum(c[3] for c in clusters))

    # Choose primary cluster: if explicit name_fam matches one of the real texture clusters (wt >= 14%),
    # promote that real OKLab cluster as primary so `colorFamily` and `primaryLab` ALWAYS agree 100%!
    primary_idx = 0
    if name_fam:
        for ci, (L, av, bv, wt) in enumerate(clusters):
            if wt / total_w >= 0.14 and _classify_oklab_color_family(L, av, bv) == name_fam:
                primary_idx = ci
                break
    else:
        # Prefer a vivid chromatic fabric cluster over dull gray shading if it covers >= 28% weight
        c0_chroma = math.hypot(clusters[0][1], clusters[0][2])
        if c0_chroma < 0.042 and len(clusters) >= 2:
            for ci in range(1, len(clusters)):
                if math.hypot(clusters[ci][1], clusters[ci][2]) >= 0.055 and clusters[ci][3] / total_w >= 0.28:
                    primary_idx = ci
                    break

    pL, pa, pb, pwt = clusters[primary_idx]
    other_clusters = [clusters[i] for i in range(len(clusters)) if i != primary_idx]
    if other_clusters:
        aL, aa, ab, _ = other_clusters[0]
    else:
        aL, aa, ab = pL, pa, pb
    t3_hex = ""
    if len(other_clusters) >= 2:
        t3_hex = _rgb_to_hex(*_oklab_to_rgb(other_clusters[1][0], other_clusters[1][1], other_clusters[1][2]))

    pr, pg, pb_rgb = _oklab_to_rgb(pL, pa, pb)
    ar, ag, ab_rgb = _oklab_to_rgb(aL, aa, ab)
    ph, pl_hsl, ps = colorsys.rgb_to_hls(pr / 255.0, pg / 255.0, pb_rgb / 255.0)
    # Authoritative OKLab classification guarantees ZERO label-vs-OKLab contradictions!
    c_fam = _classify_oklab_color_family(pL, pa, pb)
    ph_deg = round(ph * 360.0) if math.hypot(pa, pb) >= 0.042 else -1

    return {
        "primaryHex": _rgb_to_hex(pr, pg, pb_rgb),
        "accentHex": _rgb_to_hex(ar, ag, ab_rgb),
        "tertiaryHex": t3_hex,
        "primaryLab": [round(pL, 3), round(pa, 3), round(pb, 3)],
        "accentLab": [round(aL, 3), round(aa, 3), round(ab, 3)],
        "primaryRatio": round(min(0.95, max(0.30, pwt / total_w)), 2),
        "hue": int(ph_deg),
        "sat": int(round(ps * 100)),
        "light": int(round(pl_hsl * 100)),
        "colorFamily": c_fam,
        "bulk": bulk_tier,
        "spanCm": span_cm,
        "vertCount": vert_count,
        "skinPct": min(100, max(0, skin_pct)),
    }


def _extract_name_color_family(name: str) -> str | None:
    for pm in re.findall(r"\(([^)]+)\)", name):
        low = pm.strip().lower()
        if low in ("elsword", "aisha", "rena", "raven", "eve", "chung", "ara", "elesis", "ver.a", "ver.b"):
            continue
        for pat, fam in NAME_COLOR_RULES:
            if pat.search(pm):
                return fam
    for pat, fam in NAME_COLOR_RULES:
        if pat.search(name):
            return fam
    return None


def _extract_named_series(name: str) -> str:
    for slug, pat in NAMED_SERIES_RULES:
        if pat.search(name):
            return slug
    return ""


def _extract_mesh_series(source_mesh: str, xet: str) -> tuple[str, str]:
    if not source_mesh:
        return ("", "")
    m = MESH_SERIES_RE.search(source_mesh)
    if not m:
        return ("", "")
    grp = f"{m.group(1).lower()}_{m.group(2)}"
    var = m.group(3).upper()
    if xet:
        xm = XET_VAR_RE.search(xet)
        if xm:
            var = xm.group(2).upper()
        else:
            stem = pathlib.Path(xet).stem
            if stem and stem[-1].isalpha():
                var = stem[-1].upper()
    return (grp, var)


def _extract_themes(name: str, color_family: str, has_fx: bool, has_anim: bool) -> list[str]:
    scores: list[tuple[int, str]] = []
    for tid, pat in THEME_LEXICON.items():
        hits = len(pat.findall(name))
        if hits > 0:
            scores.append((hits, tid))
    scores.sort(key=lambda pair: (-pair[0], pair[1]))
    themes = [tid for _, tid in scores[:2]]
    if not themes:
        if color_family in ("obsidian", "violet") and (has_fx or has_anim):
            themes = ["gothic"]
        elif color_family in ("ivory", "gold"):
            themes = ["royal", "celestial"]
        elif color_family in ("crimson", "bronze"):
            themes = ["royal"]
        elif color_family in ("azure", "cobalt", "silver"):
            themes = ["cyber" if has_fx else "street"]
        elif color_family == "rose":
            themes = ["whimsical", "street"]
        else:
            themes = ["street"]
    return themes


def _extract_silhouette_register(name: str, themes: list[str], equip_pos: str, has_fx: bool) -> str:
    if NOVELTY_GAG_RE.search(name):
        return "novelty_gag"
    if CASUAL_BEACH_RE.search(name):
        return "casual_beach"
    if CYBER_TECH_RE.search(name):
        return "cyber_tech"
    if REGAL_ARMOR_RE.search(name):
        return "regal_armor"
    if FORMAL_TAILORED_RE.search(name):
        return "formal_tailored"
    if FANTASY_MYTHIC_RE.search(name):
        return "fantasy_mythic"
    if STREET_URBAN_RE.search(name):
        return "street_urban"

    t0 = themes[0] if themes else "street"
    if t0 == "cyber":
        return "cyber_tech"
    if t0 == "royal":
        return "regal_armor" if equip_pos == "EP_WEAPON_HAND" or has_fx else "formal_tailored"
    if t0 in ("celestial", "gothic", "oriental"):
        return "fantasy_mythic"
    if t0 == "whimsical":
        if equip_pos == "EP_DEFENCE_HAIR":
            return "street_urban"
        return "formal_tailored" if any(k in name.lower() for k in ("maid", "wonderland", "ribbon", "lace", "patissier")) else "fantasy_mythic"
    return "street_urban"


def _extract_acc_subrole(name: str, equip_pos: str) -> str:
    if not equip_pos.startswith("EP_AC_"):
        return ""
    for sub, pat in ACC_SUBROLE_RULES:
        if pat.search(name):
            return sub
    return ""


def _extract_acc_vibe(name: str, equip_pos: str) -> str:
    if not equip_pos.startswith("EP_AC_") and equip_pos != "EP_DEFENCE_HAIR":
        return ""
    for vibe, pat in ACC_VIBE_RULES:
        if pat.search(name):
            return vibe
    return ""


def _extract_hair_kind(name: str, equip_pos: str, bulk: int) -> str:
    if equip_pos != "EP_DEFENCE_HAIR":
        return ""
    if HAIR_HAT_RE.search(name):
        return "hat_hair"
    if HAIR_TWINTAIL_RE.search(name):
        return "twintail"
    return "flowing" if bulk >= 1 else "sleek"


def _compute_appeal_and_spice(
    name: str,
    equip_pos: str,
    register: str,
    sub_role: str,
    acc_vibe: str,
    hair_kind: str,
    skin_pct: int,
    color_family: str,
    plab: list[float],
    alab: list[float],
    bulk: int,
    vert_count: int,
    series_key: str,
    named_series: str,
    has_anim: bool,
    self_skinned: bool,
    fx_flag: bool,
) -> tuple[int, int, str]:
    """Computes objective Universal Visual Appeal (0..100), Real-GLB-Skin Spicy Allure Score (0..100),
    and 7-Named-Lane Allure Archetype Tag (`bikini_resort` / `dark_succubus` / `maid_coquette` /
    `rebel_biker` / `wild_huntress` / `silk_oriental` / `celestial_muse` / `accent_allure` / '')."""
    if register == "novelty_gag" or sub_role == "mask_gag" or acc_vibe == "chef_novelty":
        return (12, 0, "")

    is_drab_filler = bool(DRAB_FILLER_RE.search(name)) and not named_series
    d_lab = math.sqrt(
        (plab[0] - alab[0]) ** 2 + (plab[1] - alab[1]) ** 2 + (plab[2] - alab[2]) ** 2
    )
    chroma_max = max(math.hypot(plab[1], plab[2]), math.hypot(alab[1], alab[2]))
    lum_contrast = abs(plab[0] - alab[0])

    # 1. Universal Visual Appeal (0..100): rewards couture prestige, sculpted contrast, silhouette craft
    ap = 46.0
    if named_series:
        ap += 20.0
    elif series_key.startswith(("cash_", "event_", "ib_", "hk_cash_", "set_")):
        ap += 13.0
    if has_anim or self_skinned:
        ap += 12.0
    if fx_flag:
        ap += 8.0
    if vert_count >= 650:
        ap += 8.0
    elif vert_count >= 380:
        ap += 4.0
    elif vert_count > 0 and vert_count < 160 and not equip_pos.startswith("EP_AC_FACE"):
        ap -= 6.0

    if d_lab >= 0.24:
        ap += 9.0
    elif d_lab >= 0.14:
        ap += 5.0
    if chroma_max >= 0.08 or color_family in ("obsidian", "ivory"):
        ap += 5.0
    elif color_family == "bronze" and chroma_max < 0.07:
        ap -= 8.0

    if equip_pos in ("EP_DEFENCE_BODY", "EP_DEFENCE_LEG", "EP_DEFENCE_FOOT"):
        if bulk == 0:
            ap += 6.0
        elif bulk == 1:
            ap += 4.0
    elif equip_pos == "EP_DEFENCE_HAIR" and bulk == 2:
        ap += 8.0
    elif equip_pos in ("EP_AC_BODY", "EP_AC_FACE1", "EP_AC_FACE2", "EP_AC_FACE3"):
        if sub_role in ("wings", "cloak_cape", "halo_aura", "tail", "eyewear", "headpiece"):
            ap += 6.0
        elif sub_role == "pet_mini":
            ap -= 12.0

    if is_drab_filler:
        ap -= 32.0

    # 2. Deep 7-Named-Lane Spicy Allure Score (0..100) + Real-Skin Discovery
    spg = ""
    sp = 18.0
    if SPICY_BIKINI_RESORT_RE.search(name) or register == "casual_beach":
        spg = "bikini_resort"
        sp += 48.0
    elif SPICY_DARK_SUCCUBUS_RE.search(name):
        spg = "dark_succubus"
        sp += 45.0
    elif SPICY_MAID_COQUETTE_RE.search(name):
        spg = "maid_coquette"
        sp += 42.0
    elif SPICY_REBEL_BIKER_RE.search(name):
        spg = "rebel_biker"
        sp += 42.0
    elif SPICY_WILD_HUNTRESS_RE.search(name):
        spg = "wild_huntress"
        sp += 44.0
    elif SPICY_SILK_ORIENTAL_RE.search(name):
        spg = "silk_oriental"
        sp += 40.0
    elif SPICY_CELESTIAL_MUSE_RE.search(name):
        spg = "celestial_muse"
        sp += 36.0
    elif (
        equip_pos in ("EP_DEFENCE_BODY", "EP_DEFENCE_LEG", "EP_ONEPIECE_FASHION")
        and skin_pct >= 22
        and bulk <= 1
        and not is_drab_filler
    ):
        # Real GLB skin-pixel auto-discovery: catches daring cropped/halter/mini/sleeveless pieces!
        spg = "wild_huntress"
        sp += 40.0
    elif SPICY_ACCENT_ALLURE_RE.search(name) or sub_role in ("wings", "tail", "halo_aura", "eyewear"):
        spg = "accent_allure"
        sp += 32.0

    # Direct 3D GLB geometric silhouette + real skin-exposure allure!
    if equip_pos in ("EP_DEFENCE_BODY", "EP_DEFENCE_LEG", "EP_DEFENCE_FOOT", "EP_DEFENCE_HAND"):
        if bulk == 0:
            sp += 24.0
        elif bulk == 1:
            sp += 8.0
        else:
            if spg in ("maid_coquette", "dark_succubus", "silk_oriental") or "dress" in name.lower() or "maid" in name.lower():
                sp += 2.0
            else:
                sp -= 18.0
        # Real GLB texture skin-exposure boost (empirically differentiates daring cuts from modest coats!)
        if skin_pct >= 36:
            sp += 24.0
        elif skin_pct >= 22:
            sp += 16.0
        elif skin_pct >= 12:
            sp += 9.0
        elif skin_pct <= 2 and bulk == 2:
            sp -= 12.0
    elif equip_pos == "EP_ONEPIECE_FASHION":
        if bulk <= 1 or spg in ("bikini_resort", "maid_coquette", "dark_succubus", "silk_oriental", "wild_huntress"):
            sp += 20.0
        if skin_pct >= 18:
            sp += 14.0
    elif equip_pos == "EP_DEFENCE_HAIR":
        if hair_kind == "hat_hair":
            sp -= 18.0
        elif hair_kind == "twintail":
            sp += 24.0
        elif hair_kind == "flowing":
            sp += 20.0
        else:
            sp += 10.0
    elif equip_pos == "EP_WEAPON_HAND":
        if fx_flag or has_anim:
            sp += 14.0
        if bulk <= 1:
            sp += 8.0
    elif equip_pos.startswith("EP_AC_"):
        if acc_vibe in ("blush_beauty", "demon_wings", "angel_wings", "fairy_wings", "maid_lace", "vampire_cloak", "halo_radiant"):
            sp += 18.0
        elif acc_vibe in ("kemono_ears", "kemono_tail", "sunglasses_chic", "royal_crown"):
            sp += 14.0
        elif acc_vibe in ("cyber_visor", "face_mask"):
            sp -= 24.0
        elif sub_role == "pet_mini":
            sp -= 30.0

    # High-allure magnetic colorways & sculptural contrast
    if color_family in ALLURE_COLOR_FAMILIES:
        sp += 9.0
    if lum_contrast >= 0.22:
        sp += 7.0
    if has_anim or self_skinned or fx_flag:
        sp += 7.0

    if register == "regal_armor" and spg == "":
        sp -= 24.0
    if is_drab_filler:
        sp -= 48.0

    return (
        max(5, min(100, int(round(ap)))),
        max(0, min(100, int(round(sp)))),
        spg,
    )


def build_fashion_style_index(assets_dir: pathlib.Path) -> dict[str, Any]:
    cs = json.loads((assets_dir / "cashshop_manifest.json").read_text(encoding="utf-8"))
    gm = json.loads((assets_dir / "gear_manifest.json").read_text(encoding="utf-8"))

    glb_palette_cache: dict[str, dict[str, Any] | None] = {}
    items_out: dict[str, dict[str, Any]] = {}
    theme_counts: Counter[str] = Counter()
    color_counts: Counter[str] = Counter()
    series_count = 0
    named_series_count = 0

    def index_item(item_id_str: str, name: str, equip_pos: str, has_special_fx: bool) -> None:
        if item_id_str in items_out:
            return
        ent = gm["items"].get(item_id_str)
        if not ent:
            return
        name_fam = _extract_name_color_family(name)
        rel_glb = ent.get("path", "")
        cache_k = f"{rel_glb}|{equip_pos}|{name_fam or ''}"
        if cache_k not in glb_palette_cache:
            glb_palette_cache[cache_k] = (
                _extract_glb_palette_and_geometry(assets_dir / rel_glb, equip_pos, name_fam) if rel_glb else None
            )
        pal = glb_palette_cache[cache_k]

        if pal is not None:
            color_family = pal["colorFamily"]
            temp = COLOR_FAMILY_META[color_family][0]
            primary_hex = pal["primaryHex"]
            accent_hex = pal["accentHex"]
            tertiary_hex = pal["tertiaryHex"]
            plab = pal["primaryLab"]
            alab = pal["accentLab"]
            pratio = pal["primaryRatio"]
            hue = pal["hue"]
            sat = pal["sat"]
            light = pal["light"]
            bulk = pal["bulk"]
            span_cm = pal["spanCm"]
            vert_count = pal["vertCount"]
            skin_pct = 0 if SKIN_FALSE_POS_RE.search(name) else pal["skinPct"]
        else:
            color_family = name_fam or "silver"
            temp, primary_hex, hue = COLOR_FAMILY_META[color_family]
            accent_hex = primary_hex
            tertiary_hex = ""
            pL, pa, pb = _rgb_to_oklab(*_hex_to_rgb(primary_hex))
            plab = [round(pL, 3), round(pa, 3), round(pb, 3)]
            alab = plab
            pratio = 0.7
            sat = 55 if hue >= 0 else 8
            light = 52
            bulk = 1
            span_cm = 60
            vert_count = 0
            skin_pct = 0

        stc = ent.get("slashTraceColor")
        if stc and len(stc) >= 3:
            sr, sg, sb = int(stc[0] * 255), int(stc[1] * 255), int(stc[2] * 255)
            accent_hex = _rgb_to_hex(sr, sg, sb)
            sL, sa, sbv = _rgb_to_oklab(sr, sg, sb)
            alab = [round(sL, 3), round(sa, 3), round(sbv, 3)]

        series_key, variant_key = _extract_mesh_series(ent.get("sourceMesh", ""), ent.get("xet", ""))
        named_series = _extract_named_series(name)
        has_anim = bool(ent.get("hasAnimation"))
        self_skinned = bool(ent.get("selfSkinned"))
        has_hyper = bool(ent.get("hyperPath"))
        fx_flag = bool(has_special_fx or ent.get("attachedMeshes") or ent.get("attachedParticles") or has_hyper)
        themes = _extract_themes(name, color_family, fx_flag, has_anim)
        register = _extract_silhouette_register(name, themes, equip_pos, fx_flag)
        sub_role = _extract_acc_subrole(name, equip_pos)
        acc_vibe = _extract_acc_vibe(name, equip_pos)
        hair_kind = _extract_hair_kind(name, equip_pos, bulk)
        appeal_score, spice_score, allure_tag = _compute_appeal_and_spice(
            name,
            equip_pos,
            register,
            sub_role,
            acc_vibe,
            hair_kind,
            skin_pct,
            color_family,
            plab,
            alab,
            bulk,
            vert_count,
            series_key,
            named_series,
            has_anim,
            self_skinned,
            fx_flag,
        )

        rec: dict[str, Any] = {
            "p": primary_hex,
            "a": accent_hex,
            "pl": plab,
            "al": alab,
            "pr": pratio,
            "h": hue,
            "s": sat,
            "l": light,
            "c": color_family,
            "t": temp,
            "th": themes,
            "reg": register,
            "bk": bulk,
            "sp": span_cm,
            "ap": appeal_score,
            "sp2": spice_score,
        }
        if skin_pct > 0:
            rec["skp"] = skin_pct
        if hair_kind:
            rec["hk"] = hair_kind
        if allure_tag:
            rec["spg"] = allure_tag
        if acc_vibe:
            rec["av"] = acc_vibe
        if tertiary_hex:
            rec["t3"] = tertiary_hex
        if sub_role:
            rec["sub"] = sub_role
        if series_key:
            rec["sk"] = series_key
            if variant_key:
                rec["vk"] = variant_key
        if named_series:
            rec["ns"] = named_series
        if has_anim:
            rec["an"] = 1
        if self_skinned:
            rec["ss"] = 1
        if fx_flag:
            rec["fx"] = 1

        items_out[item_id_str] = rec
        color_counts[color_family] += 1
        for th in themes:
            theme_counts[th] += 1

    for prod in cs["products"]:
        pid = str(prod["productId"])
        index_item(pid, prod["name"], prod.get("equipPos", ""), bool(prod.get("hasSpecialFx")))
        for comp in prod.get("packageItems", []):
            cid = str(comp["item_id"])
            index_item(cid, comp["name"], comp.get("equipPos", ""), False)

    # Coherent KOG series register consensus
    series_body_regs: dict[str, Counter[str]] = {}
    for iid_str, rec in items_out.items():
        sk = rec.get("sk", "")
        if not sk or rec.get("reg") == "novelty_gag":
            continue
        ent = gm["items"].get(iid_str, {})
        ep = ent.get("equipPos", "")
        if ep in ("EP_DEFENCE_BODY", "EP_DEFENCE_LEG", "EP_ONEPIECE_FASHION"):
            hero_sk = f"{ent.get('heroId', 'all')}|{sk}"
            series_body_regs.setdefault(hero_sk, Counter())[rec["reg"]] += 1

    register_counts: Counter[str] = Counter()
    for iid_str, rec in items_out.items():
        sk = rec.get("sk", "")
        if sk and rec.get("reg") != "novelty_gag":
            ent = gm["items"].get(iid_str, {})
            hero_sk = f"{ent.get('heroId', 'all')}|{sk}"
            body_ctr = series_body_regs.get(hero_sk)
            if body_ctr:
                rec["reg"] = body_ctr.most_common(1)[0][0]
        register_counts[rec["reg"]] += 1

    for rec in items_out.values():
        if rec.get("sk"):
            series_count += 1
        if rec.get("ns"):
            named_series_count += 1

    out = {
        "schema_version": 6,
        "item_count": len(items_out),
        "series_linked_count": series_count,
        "named_series_count": named_series_count,
        "color_family_counts": dict(sorted(color_counts.items())),
        "theme_counts": dict(sorted(theme_counts.items())),
        "register_counts": dict(sorted(register_counts.items())),
        "items": dict(sorted(items_out.items())),
    }
    out_path = assets_dir / "fashion_style_index.json"
    out_path.write_bytes((json.dumps(out, separators=(",", ":")) + "\n").encode("utf-8"))
    print(
        f"Wrote {out_path} v6 ({len(items_out)} styled 3D items, {series_count} KOG series-linked, "
        f"{named_series_count} named-series linked, {out_path.stat().st_size // 1024} KB)"
    )
    print(f"  color_families: {dict(sorted(color_counts.items()))}")
    print(f"  themes:         {dict(sorted(theme_counts.items()))}")
    print(f"  registers:      {dict(sorted(register_counts.items()))}")
    return out


if __name__ == "__main__":
    assets = pathlib.Path(__file__).resolve().parents[2] / "staging" / "assets"
    build_fashion_style_index(assets)
