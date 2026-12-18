"""Deterministic offline Fashion Style, Perceptual OKLab Palette, Register & Set-Family Indexer (Schema v2).

Reads strictly read-only from:
  - staging/assets/cashshop_manifest.json
  - staging/assets/gear_manifest.json
  - staging/assets/gear/*.glb (real embedded diffuse texture PNGs)

Writes compact `staging/assets/fashion_style_index.json` (schema v2) giving the browser
`FashionStylistFactory` + Global Beam-Search Optimizer:
  - True perceptual OKLab `(L, a, b)` primary & secondary fabric coordinates + area ratio (`60-30-10` budget)
  - Synchronized real-texture primary & accent hex swatches
  - Authoritative KOG `(seriesKey, variantKey)` + named Ice Burner/Cash series links
  - 7 strict Silhouette/Formality Registers (`regal_armor`, `formal_tailored`, `fantasy_mythic`,
    `cyber_tech`, `street_urban`, `casual_beach`, `novelty_gag`) to eliminate cross-register & gag clashes
  - Accessory sub-roles (`cloak_cape`, `wings`, `halo_aura`, `tail`, `pet_mini`, `eyewear`, `headpiece`, `mask_gag`)
  - Live embedded animation, self-skinned bone rig, and special-FX flags.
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

# Canonical color family -> (temperature, fallback_hex, approx_hue)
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

# Strict Silhouette / Formality Register rules (checked in priority order)
NOVELTY_GAG_RE = re.compile(
    r"(fresh\s*fish|\btuna\b|snowman\s*phoru|cobo'?s\s*special\s*monster\s*mask|oba\s*trock'?s\s*mask|"
    r"cat\s*on\s*my\s*head|carrot\s*on\s*a\s*stick|shark\s*tube|mini\s*palm\s*tree|mischievous\s*pumpkin|"
    r"halloween\s*pumpkin|watermelon|ski\s*helmet|polar\s*bear|rudolph|santa\s*hat|santa\s*suit|"
    r"panda\s*doll|harvest\s*moon\s*rabbit|baby\s*phoru|easter\s*bunny|\bmeringue\s*pig\b|"
    r"\bfrog\b|\bduck\b|\bchicken\b|\bmonkey\b|\bsheep\s*tail\b|costume\s*mask|frankenstein|"
    r"lollipop|balloon|plush|clown|jester)",
    re.I,
)
CASUAL_BEACH_RE = re.compile(
    r"\b(beach|swim|swimwear|bikini|summer\s*casual|summer\s*beach|surf|sandal|flip-?flop|resort|sailor|marine\s*look|sun\s*hat|tube|sporty\s*beach)\b",
    re.I,
)
CYBER_TECH_RE = re.compile(
    r"\b(nasod|cyber|mech|mecha|lightsaber|plasma|laser|arithmetic|drone|tron|android|battle\s*suit|steampunk|clockwork|evil\s*tracer|reactor|hologram|oxygen\s*mask|visor)\b",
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
    r"\b(street|casual|bad\s*guys|hoodie|denim|jeans|sneaker|idol|pop|rock|band|hip\s*hop|punk|sport|sporty|track|jersey|leather|jacket|shirt|t-shirt|shorts|glasses|sunglasses|headphone|cap|beanie|modern|urban|sweater|cardigan|blazer|vest|checkered|plaid|winter\s*sports)\b",
    re.I,
)

# Accessory sub-role patterns
ACC_SUBROLE_RULES: tuple[tuple[str, re.Pattern[str]], ...] = (
    ("mask_gag", re.compile(r"monster\s*mask|oba\s*trock|pumpkin|fresh\s*fish|carrot\s*on\s*a\s*stick|cat\s*on\s*my\s*head|shark\s*tube|snowman|mini\s*palm|phoru|panda\s*doll|harvest\s*moon\s*rabbit", re.I)),
    ("pet_mini", re.compile(r"mini-?me|\bmini\b|arithmetic\s*unit|spirit|goblin|doll|fairy\s*friend", re.I)),
    ("cloak_cape", re.compile(r"\b(cape|cloak|mantle|scarf|muffler|ribbon\s*back|coat)\b", re.I)),
    ("wings", re.compile(r"\b(wing|wings|feather|booster|jetpack|thruster)\b", re.I)),
    ("halo_aura", re.compile(r"\b(halo|shade\s*of\s*the\s*sun|solace|aura|crest|emblem|seal|gloria|crown\s*of\s*light|ring\s*of)\b", re.I)),
    ("tail", re.compile(r"\b(tail)\b", re.I)),
    ("eyewear", re.compile(r"\b(glasses|sunglasses|monocle|eyepatch|eye\s*patch|goggle|visor|blush)\b", re.I)),
    ("headpiece", re.compile(r"\b(crown|tiara|circlet|horn|horns|headgear|headband|hat|beret|cap|ear|ears|ribbon|pin|clip)\b", re.I)),
)

MESH_SERIES_RE = re.compile(
    r"mesh_[a-z]+_((?:hk_)?cash|event|ed|int|set_[a-z0-9]+|unique|ib|elite|common)_[a-z_]*?(\d+)([a-z]?)(?:_sorted(?:_[ab])?)?\.[xy]$",
    re.IGNORECASE,
)
XET_VAR_RE = re.compile(r"(\d+)([a-z])(?:_[a-z0-9]+)?\.xet$", re.IGNORECASE)

SKIN_EQUIP_POS = {"EP_DEFENCE_BODY", "EP_DEFENCE_LEG", "EP_DEFENCE_HAND", "EP_DEFENCE_FOOT"}


def _rgb_to_hex(r: int, g: int, b: int) -> str:
    return f"#{max(0, min(255, r)):02x}{max(0, min(255, g)):02x}{max(0, min(255, b)):02x}"


def _srgb_to_linear(c: float) -> float:
    return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4


def _rgb_to_oklab(r: int, g: int, b: int) -> list[float]:
    """Converts sRGB [0..255] to Björn Ottosson's perceptual OKLab [L (0..1), a (-0.4..0.4), b (-0.4..0.4)]."""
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
    return [round(L, 3), round(a, 3), round(bv, 3)]


def _hex_to_rgb(hex_s: str) -> tuple[int, int, int]:
    h = hex_s.lstrip("#")
    return (int(h[0:2], 16), int(h[2:4], 16), int(h[4:6], 16))


def _classify_hsl_color_family(h_deg: float, s: float, l: float) -> str:
    if s < 0.14:
        if l < 0.25:
            return "obsidian"
        if l > 0.74:
            return "ivory"
        return "silver"
    if l < 0.13:
        return "obsidian"
    if l > 0.90 and s < 0.30:
        return "ivory"
    if h_deg < 14 or h_deg >= 344:
        return "rose" if (l > 0.62 and s < 0.75) else "crimson"
    if 14 <= h_deg < 36:
        return "bronze" if (l < 0.44 or s < 0.50) else "gold"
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


def _extract_glb_palette(glb_path: pathlib.Path, downweight_skin: bool, name_fam: str | None) -> dict[str, Any] | None:
    """Extracts perceptual primary & secondary OKLab + RGB swatches from real embedded GLB diffuse PNG(s)."""
    if not glb_path.is_file():
        return None
    raw = glb_path.read_bytes()
    if len(raw) < 28 or raw[:4] != b"glTF":
        return None
    jlen = struct.unpack_from("<I", raw, 12)[0]
    g = json.loads(raw[20 : 20 + jlen].decode("utf-8"))
    bin_off = 20 + jlen
    blen = struct.unpack_from("<I", raw, bin_off)[0]
    bdata = raw[bin_off + 8 : bin_off + 8 + blen]
    bvs = g.get("bufferViews", [])
    imgs = g.get("images", [])
    if not imgs:
        return None

    bin_weight: dict[int, float] = {}
    bin_rgb: dict[int, list[float]] = {}
    chrom_total = 0.0
    achrom_total = 0.0

    for img in imgs[:3]:
        bvi = img.get("bufferView")
        if bvi is None or bvi >= len(bvs):
            continue
        bv = bvs[bvi]
        ib = bdata[bv.get("byteOffset", 0) : bv.get("byteOffset", 0) + bv["byteLength"]]
        try:
            im = Image.open(io.BytesIO(ib)).convert("RGBA")
            im = im.resize((40, 40), Image.Resampling.BILINEAR)
            pixels = list(im.get_flattened_data())
        except Exception:
            continue

        for r, g_, b, a in pixels:
            if a < 128:
                continue
            rf, gf, bf = r / 255.0, g_ / 255.0, b / 255.0
            h, l, s = colorsys.rgb_to_hls(rf, gf, bf)
            h_deg = h * 360.0

            w = 1.0
            if downweight_skin and (12.0 <= h_deg <= 38.0) and (0.14 <= s <= 0.56) and (0.62 <= l <= 0.90):
                w = 0.08

            if s < 0.16 or l < 0.11 or (l > 0.91 and s < 0.30):
                bk = -1 if l < 0.26 else (-3 if l > 0.72 else -2)
                achrom_total += w
            else:
                bk = int(h_deg // 15.0) % 24
                w *= 1.0 + s * 0.85
                chrom_total += w

            bin_weight[bk] = bin_weight.get(bk, 0.0) + w
            acc = bin_rgb.get(bk)
            if acc is None:
                bin_rgb[bk] = [r * w, g_ * w, b * w]
            else:
                acc[0] += r * w
                acc[1] += g_ * w
                acc[2] += b * w

    if not bin_weight:
        return None

    sorted_bins = sorted(bin_weight.items(), key=lambda kv: kv[1], reverse=True)
    total_w = max(1e-6, chrom_total + achrom_total)

    def bin_to_rgb(bk: int) -> tuple[int, int, int]:
        wt = max(1e-6, bin_weight[bk])
        rr, gg, bb = bin_rgb[bk]
        return (int(round(rr / wt)), int(round(gg / wt)), int(round(bb / wt)))

    top_bk = sorted_bins[0][0]
    if top_bk < 0 and (chrom_total / total_w) >= 0.36:
        chrom_bins = [(bk, wt) for bk, wt in sorted_bins if bk >= 0]
        if chrom_bins:
            top_bk = chrom_bins[0][0]

    # Pick most visually distinct secondary accent bin; if an explicit name color exists in a top bin, surface it!
    accent_bk = top_bk
    if name_fam:
        for bk, wt in sorted_bins:
            if bk == top_bk or wt < sorted_bins[0][1] * 0.08:
                continue
            tr, tg, tb = bin_to_rgb(bk)
            th, tl, ts = colorsys.rgb_to_hls(tr / 255.0, tg / 255.0, tb / 255.0)
            if _classify_hsl_color_family(th * 360.0, ts if bk >= 0 else 0.0, tl) == name_fam:
                accent_bk = bk
                break
    if accent_bk == top_bk:
        for bk, wt in sorted_bins[1:]:
            if wt < sorted_bins[0][1] * 0.12:
                break
            if top_bk >= 0 and bk >= 0:
                diff = abs(bk - top_bk)
                if min(diff, 24 - diff) >= 2:
                    accent_bk = bk
                    break
            elif bk != top_bk:
                accent_bk = bk
                break

    pr, pg, pb = bin_to_rgb(top_bk)
    ar, ag, ab = bin_to_rgb(accent_bk)
    ph, pl, ps = colorsys.rgb_to_hls(pr / 255.0, pg / 255.0, pb / 255.0)
    ph_deg = round(ph * 360.0) if top_bk >= 0 else -1
    c_fam = _classify_hsl_color_family(ph * 360.0, ps if top_bk >= 0 else 0.0, pl)
    primary_ratio = round(min(0.95, max(0.35, bin_weight[top_bk] / total_w)), 2)

    return {
        "primaryHex": _rgb_to_hex(pr, pg, pb),
        "accentHex": _rgb_to_hex(ar, ag, ab),
        "primaryLab": _rgb_to_oklab(pr, pg, pb),
        "accentLab": _rgb_to_oklab(ar, ag, ab),
        "primaryRatio": primary_ratio,
        "hue": int(ph_deg),
        "sat": int(round(ps * 100)),
        "light": int(round(pl * 100)),
        "colorFamily": c_fam,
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

    # Fallback by primary theme + slot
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


def build_fashion_style_index(assets_dir: pathlib.Path) -> dict[str, Any]:
    cs = json.loads((assets_dir / "cashshop_manifest.json").read_text(encoding="utf-8"))
    gm = json.loads((assets_dir / "gear_manifest.json").read_text(encoding="utf-8"))

    glb_palette_cache: dict[str, dict[str, Any] | None] = {}
    items_out: dict[str, dict[str, Any]] = {}
    theme_counts: Counter[str] = Counter()
    color_counts: Counter[str] = Counter()
    register_counts: Counter[str] = Counter()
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
        downweight_skin = equip_pos in SKIN_EQUIP_POS
        cache_k = f"{rel_glb}|{'sk' if downweight_skin else 'ns'}|{name_fam or ''}"
        if cache_k not in glb_palette_cache:
            glb_palette_cache[cache_k] = (
                _extract_glb_palette(assets_dir / rel_glb, downweight_skin, name_fam) if rel_glb else None
            )
        pal = glb_palette_cache[cache_k]

        if pal is not None:
            color_family = name_fam or pal["colorFamily"]
            temp = COLOR_FAMILY_META[color_family][0]
            primary_hex = pal["primaryHex"]
            accent_hex = pal["accentHex"]
            plab = pal["primaryLab"]
            alab = pal["accentLab"]
            pratio = pal["primaryRatio"]
            hue = pal["hue"]
            sat = pal["sat"]
            light = pal["light"]
        else:
            color_family = name_fam or "silver"
            temp, primary_hex, hue = COLOR_FAMILY_META[color_family]
            accent_hex = primary_hex
            plab = _rgb_to_oklab(*_hex_to_rgb(primary_hex))
            alab = plab
            pratio = 0.7
            sat = 55 if hue >= 0 else 8
            light = 52

        stc = ent.get("slashTraceColor")
        if stc and len(stc) >= 3:
            sr, sg, sb = int(stc[0] * 255), int(stc[1] * 255), int(stc[2] * 255)
            accent_hex = _rgb_to_hex(sr, sg, sb)
            alab = _rgb_to_oklab(sr, sg, sb)

        series_key, variant_key = _extract_mesh_series(ent.get("sourceMesh", ""), ent.get("xet", ""))
        named_series = _extract_named_series(name)
        has_anim = bool(ent.get("hasAnimation"))
        self_skinned = bool(ent.get("selfSkinned"))
        has_hyper = bool(ent.get("hyperPath"))
        fx_flag = bool(has_special_fx or ent.get("attachedMeshes") or ent.get("attachedParticles") or has_hyper)
        themes = _extract_themes(name, color_family, fx_flag, has_anim)
        register = _extract_silhouette_register(name, themes, equip_pos, fx_flag)
        sub_role = _extract_acc_subrole(name, equip_pos)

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
        }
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
        register_counts[register] += 1
        for th in themes:
            theme_counts[th] += 1

    for prod in cs["products"]:
        pid = str(prod["productId"])
        index_item(pid, prod["name"], prod.get("equipPos", ""), bool(prod.get("hasSpecialFx")))
        for comp in prod.get("packageItems", []):
            cid = str(comp["item_id"])
            index_item(cid, comp["name"], comp.get("equipPos", ""), False)

    # Coherent KOG series register consensus: if a costume series's core body pieces (Top/Bottom)
    # establish a clear non-gag register (e.g. casual_beach for Summer Casual), harmonize its
    # companion Hair/Weapon/Gloves/Shoes so official KOG sets never self-conflict in register!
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

    register_counts = Counter()
    for iid_str, rec in items_out.items():
        sk = rec.get("sk", "")
        if sk and rec.get("reg") != "novelty_gag":
            ent = gm["items"].get(iid_str, {})
            hero_sk = f"{ent.get('heroId', 'all')}|{sk}"
            body_ctr = series_body_regs.get(hero_sk)
            if body_ctr:
                dominant_reg = body_ctr.most_common(1)[0][0]
                rec["reg"] = dominant_reg
        register_counts[rec["reg"]] += 1

    for rec in items_out.values():
        if rec.get("sk"):
            series_count += 1
        if rec.get("ns"):
            named_series_count += 1

    out = {
        "schema_version": 2,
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
        f"Wrote {out_path} v2 ({len(items_out)} styled 3D items, {series_count} KOG series-linked, "
        f"{named_series_count} named-series linked, {out_path.stat().st_size // 1024} KB)"
    )
    print(f"  color_families: {dict(sorted(color_counts.items()))}")
    print(f"  themes:         {dict(sorted(theme_counts.items()))}")
    print(f"  registers:      {dict(sorted(register_counts.items()))}")
    return out


if __name__ == "__main__":
    assets = pathlib.Path(__file__).resolve().parents[2] / "staging" / "assets"
    build_fashion_style_index(assets)
