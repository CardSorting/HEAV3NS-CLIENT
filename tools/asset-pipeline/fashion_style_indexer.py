"""Deterministic offline Fashion Style, Chromatic Palette & Set-Family Indexer.

Reads strictly read-only from:
  - staging/assets/cashshop_manifest.json
  - staging/assets/gear_manifest.json
  - staging/assets/gear/*.glb (real embedded diffuse texture PNGs)

Writes compact `staging/assets/fashion_style_index.json` (schema v1) giving the browser
`FashionStylistFactory` true pixel-grounded perceptual color palettes, authoritative KOG
mesh series + `.XET` color variants, named Ice Burner / Cash series links (connecting
costumes, weapons, and accessories!), curated fashion themes, and live animation/FX flags.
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

# Explicit KOG name color tags -> canonical colorFamily
NAME_COLOR_RULES: tuple[tuple[re.Pattern[str], str], ...] = (
    (re.compile(r"\b(red|crimson|scarlet|ruby|vermilion|blood|flame|fire|burgundy|wine|cherry|garnet)\b", re.I), "crimson"),
    (re.compile(r"\b(pink|rose|magenta|fuchsia|peach|coral|strawberry|blossom|sakura|berry)\b", re.I), "rose"),
    (re.compile(r"\b(yellow|gold|golden|amber|sun|solar|lemon|blonde|blond|orange|tangerine|honey)\b", re.I), "gold"),
    (re.compile(r"\b(brown|choco|chocolate|coffee|camel|khaki|fallow|chestnut|bronze|copper|tan|beige|earth)\b", re.I), "bronze"),
    (re.compile(r"\b(green|emerald|lime|mint|olive|forest|jade|leaf|moss)\b", re.I), "emerald"),
    (re.compile(r"\b(teal|cyan|aqua|turquoise|sky\s*blue|azure|ice|frost|bluish\s*green|blue-green|cerulean)\b", re.I), "azure"),
    (re.compile(r"\b(blue|cobalt|navy|sapphire|indigo|royal\s*blue|dark\s*blue|midnight|ocean|marine)\b", re.I), "cobalt"),
    (re.compile(r"\b(purple|violet|plum|lavender|amethyst|lilac|grape|magenta|orchid)\b", re.I), "violet"),
    (re.compile(r"\b(black|dark|obsidian|shadow|ebony|charcoal|noir|abyss|raven|onyx|night)\b", re.I), "obsidian"),
    (re.compile(r"\b(white|ivory|snow|pearl|cream|pure|milk|platinum|light)\b", re.I), "ivory"),
    (re.compile(r"\b(silver|gray|grey|steel|ash|metal|chrome|iron)\b", re.I), "silver"),
)

# Named Elsword Ice Burner / Cash Series patterns (links weapons, costumes, AND accessories!)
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
    ("nasod_battle_suit", re.compile(r"nasod\s*battle", re.I)),
    ("dragon_knight", re.compile(r"dragon\s*knight", re.I)),
    ("diamond_yaksha", re.compile(r"diamond\s*yaksha|yaksha", re.I)),
    ("evil_tracer", re.compile(r"evil\s*tracer", re.I)),
    ("miracle_alchemist", re.compile(r"miracle\s*alchemist|alchemist", re.I)),
    ("glacial", re.compile(r"\bglacial\b", re.I)),
    ("gold_falcon", re.compile(r"gold\s*falcon", re.I)),
    ("thanatos", re.compile(r"thanatos", re.I)),
    ("wonderland", re.compile(r"wonderland", re.I)),
    ("nasod_lightsaber", re.compile(r"nasod\s*(lightsaber|arithmetic|controller|core)", re.I)),
    ("star_academy", re.compile(r"star\s*academy|academy", re.I)),
    ("velder_academy", re.compile(r"velder\s*academy", re.I)),
    ("els_beach", re.compile(r"beach|swim|summer\s*casual|marine\s*look|sailor", re.I)),
    ("halloween_nightmare", re.compile(r"halloween|vampire|reaper|frankenstein|pumpkin|witch|ghost|zombie", re.I)),
    ("winter_holiday", re.compile(r"rudolph|santa|christmas|winter|snow\s*fox|polar\s*bear", re.I)),
    ("wedding_formal", re.compile(r"wedding|tuxedo|bride|groom|formal|prom|aristocrat|noble", re.I)),
    ("rock_idol", re.compile(r"idol|pop\s*star|rock\s*band|superstar|els\s*gothic|hip\s*hop|street|dj", re.I)),
    ("military_tactical", re.compile(r"military|commander|police|swat|soldier|navy|captain|pirate", re.I)),
    ("oriental_myth", re.compile(r"hanbok|kimono|yukata|ninja|samurai|eastern|oriental|fox|kitsune|shrine|martial|kung\s*fu|chinese", re.I)),
    ("steampunk", re.compile(r"steam\s*punk|clockwork|gear\s*knight", re.I)),
)

# Curated Fashion Theme Lexicon (7 distinct aesthetic tribes)
THEME_LEXICON: dict[str, re.Pattern[str]] = {
    "royal": re.compile(
        r"\b(royal|knight|officer|imperial|guard|noble|aristocrat|crown|tiara|cape|cloak|monarch|lord|emperor|empress|paladin|velder|military|captain|commander|servant|butler|tuxedo|formal|wedding|victorian|baroque|majesty|prince|princess)\b",
        re.I,
    ),
    "celestial": re.compile(
        r"\b(angel|archangel|seraph|solace|salvatore|sun|solar|halo|wing|wings|feather|holy|divine|valkyrie|star|celestial|heaven|light|radiant|aureole|miracle|glacial|frost|crystal|pearl|aurora|sky)\b",
        re.I,
    ),
    "gothic": re.compile(
        r"\b(shadow|incubus|demon|devil|archdevil|dark|vampire|reaper|gothic|abyss|evil|tracer|thanatos|wyvern|dragon|bat|skull|nightmare|phantom|curse|blood|crimson\s*avenger|obsidian|noir|punk|rebel|chain|thorn|raven|hell)\b",
        re.I,
    ),
    "cyber": re.compile(
        r"\b(nasod|cyber|mech|mecha|lightsaber|plasma|laser|tech|tron|neon|drone|core|arithmetic|hologram|future|sci-?fi|android|vis[eo]r|goggle|steampunk|clockwork|alchemist|reactor|energy|pulse|circuit|battle\s*suit)\b",
        re.I,
    ),
    "street": re.compile(
        r"\b(street|casual|hoodie|denim|jeans|sneaker|school|academy|uniform|idol|pop|rock|band|sport|track|jersey|sailor|marin|baseball|tennis|glasses|sunglasses|headphone|cap|beanie|modern|hip\s*hop|summer|beach|swim|resort|checkered|plaid|sweater|cardigan|blazer|vest|jacket|shirt|t-shirt|shorts)\b",
        re.I,
    ),
    "oriental": re.compile(
        r"\b(yaksha|oriental|eastern|kimono|yukata|hanbok|ninja|samurai|shinobi|shrine|fox|kitsune|lotus|cherry|sakura|bamboo|dragon|phoenix|martial|monk|tao|spirit|jade|fan|lantern|moon|lunar|dynasty|silk|chinese|traditional)\b",
        re.I,
    ),
    "whimsical": re.compile(
        r"\b(wonderland|maid|bunny|rabbit|bear|polar|panda|cat|kitty|neko|dog|puppy|wolf|animal|rudolph|santa|christmas|halloween|pumpkin|witch|fairy|pixie|alice|doll|ribbon|lace|frill|sweet|candy|cake|pastel|easter|clown|jester|pirate|elf|plush|ear|ears|tail|flower|floral)\b",
        re.I,
    ),
}

# Authoritative KOG `.X` series & `.XET` variant regexes
MESH_SERIES_RE = re.compile(
    r"mesh_[a-z]+_((?:hk_)?cash|event|ed|int|set_[a-z0-9]+|unique|ib|elite|common)_[a-z_]*?(\d+)([a-z]?)(?:_sorted(?:_[ab])?)?\.[xy]$",
    re.IGNORECASE,
)
XET_VAR_RE = re.compile(r"(\d+)([a-z])(?:_[a-z0-9]+)?\.xet$", re.IGNORECASE)

SKIN_EQUIP_POS = {"EP_DEFENCE_BODY", "EP_DEFENCE_LEG", "EP_DEFENCE_HAND", "EP_DEFENCE_FOOT"}


def _rgb_to_hex(r: int, g: int, b: int) -> str:
    return f"#{max(0, min(255, r)):02x}{max(0, min(255, g)):02x}{max(0, min(255, b)):02x}"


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
    # Warm/cool chromatic hue wheels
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


def _extract_glb_palette(glb_path: pathlib.Path, downweight_skin: bool) -> dict[str, Any] | None:
    """Extracts perceptual primary & accent RGB/HSL swatch from real embedded GLB diffuse PNG(s)."""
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

    # Quantize pixels into 24 chromatic hue bins + 3 achromatic bins (obsidian / silver / ivory)
    # Track weighted RGB sums per bin so we recover exact rich hex swatches!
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
            # Down-weight anime skin-tone patches on clothing UVs so sleeves/shorts read fabric color
            if downweight_skin and (12.0 <= h_deg <= 38.0) and (0.14 <= s <= 0.56) and (0.62 <= l <= 0.90):
                w = 0.08

            if s < 0.16 or l < 0.11 or (l > 0.91 and s < 0.30):
                # Achromatic bucket: -1 obsidian, -2 silver, -3 ivory
                if l < 0.26:
                    bk = -1
                elif l > 0.72:
                    bk = -3
                else:
                    bk = -2
                achrom_total += w
            else:
                bk = int(h_deg // 15.0) % 24
                # Favor vivid mid-tone fabric colors slightly over washed-out shading gradients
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
    # Pick primary bin: if chromatic weight is >= 28% of total, prefer top chromatic bin unless achromatic dominates > 72%
    total_w = chrom_total + achrom_total
    top_bk = sorted_bins[0][0]
    if top_bk < 0 and total_w > 0 and (chrom_total / total_w) >= 0.36:
        chrom_bins = [(bk, wt) for bk, wt in sorted_bins if bk >= 0]
        if chrom_bins:
            top_bk = chrom_bins[0][0]

    def bin_to_rgb(bk: int) -> tuple[int, int, int]:
        wt = max(1e-6, bin_weight[bk])
        rr, gg, bb = bin_rgb[bk]
        return (int(round(rr / wt)), int(round(gg / wt)), int(round(bb / wt)))

    pr, pg, pb = bin_to_rgb(top_bk)
    ph, pl, ps = colorsys.rgb_to_hls(pr / 255.0, pg / 255.0, pb / 255.0)
    ph_deg = round(ph * 360.0) if top_bk >= 0 else -1

    # Pick most visually distinct secondary accent bin
    accent_bk = top_bk
    for bk, wt in sorted_bins[1:]:
        if wt < sorted_bins[0][1] * 0.12:
            break
        if top_bk >= 0 and bk >= 0:
            diff = abs(bk - top_bk)
            circ = min(diff, 24 - diff)
            if circ >= 2:
                accent_bk = bk
                break
        elif bk != top_bk:
            accent_bk = bk
            break
    ar, ag, ab = bin_to_rgb(accent_bk)

    c_fam = _classify_hsl_color_family(ph * 360.0, ps if top_bk >= 0 else 0.0, pl)
    temp = COLOR_FAMILY_META[c_fam][0]

    return {
        "primaryHex": _rgb_to_hex(pr, pg, pb),
        "accentHex": _rgb_to_hex(ar, ag, ab),
        "hue": int(ph_deg),
        "sat": int(round(ps * 100)),
        "light": int(round(pl * 100)),
        "colorFamily": c_fam,
        "temperature": temp,
    }


def _extract_name_color_family(name: str) -> str | None:
    # Prioritize explicit parenthesized color tags first (e.g. "(Red)", "(Black)", "(Sky Blue)")
    for pm in re.findall(r"\(([^)]+)\)", name):
        low = pm.strip().lower()
        if low in ("elsword", "aisha", "rena", "raven", "eve", "chung", "ara", "elesis", "ver.a", "ver.b"):
            continue
        for pat, fam in NAME_COLOR_RULES:
            if pat.search(pm):
                return fam
    # Secondary check on color words outside parens only for unambiguous strong color tokens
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
        # Palette & silhouette fallback so 100% of items belong to at least 1 coherent aesthetic tribe
        if color_family in ("obsidian", "violet") and (has_fx or has_anim):
            themes = ["gothic"]
        elif color_family in ("ivory", "gold"):
            themes = ["royal", "celestial"]
        elif color_family in ("crimson", "bronze"):
            themes = ["royal"]
        elif color_family in ("azure", "cobalt", "silver"):
            themes = ["cyber" if has_fx else "street"]
        elif color_family in ("rose",):
            themes = ["whimsical", "street"]
        else:
            themes = ["street"]
    return themes


def build_fashion_style_index(assets_dir: pathlib.Path) -> dict[str, Any]:
    cs = json.loads((assets_dir / "cashshop_manifest.json").read_text(encoding="utf-8"))
    gm = json.loads((assets_dir / "gear_manifest.json").read_text(encoding="utf-8"))

    # Cache palette per unique GLB file (many products share identical GLBs or variants!)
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
        rel_glb = ent.get("path", "")
        downweight_skin = equip_pos in SKIN_EQUIP_POS
        cache_k = f"{rel_glb}|{'sk' if downweight_skin else 'ns'}"
        if cache_k not in glb_palette_cache:
            glb_palette_cache[cache_k] = (
                _extract_glb_palette(assets_dir / rel_glb, downweight_skin) if rel_glb else None
            )
        pal = glb_palette_cache[cache_k]

        name_fam = _extract_name_color_family(name)
        if pal is not None:
            color_family = name_fam or pal["colorFamily"]
            temp = COLOR_FAMILY_META[color_family][0]
            primary_hex = pal["primaryHex"]
            accent_hex = pal["accentHex"]
            hue = pal["hue"]
            sat = pal["sat"]
            light = pal["light"]
        else:
            color_family = name_fam or "silver"
            temp, primary_hex, hue = COLOR_FAMILY_META[color_family]
            accent_hex = primary_hex
            sat = 55 if hue >= 0 else 8
            light = 52

        # If weapon carries an explicit KOG slashTraceColor, use it as vibrant accent swatch!
        stc = ent.get("slashTraceColor")
        if stc and len(stc) >= 3:
            accent_hex = _rgb_to_hex(int(stc[0] * 255), int(stc[1] * 255), int(stc[2] * 255))

        series_key, variant_key = _extract_mesh_series(ent.get("sourceMesh", ""), ent.get("xet", ""))
        named_series = _extract_named_series(name)
        has_anim = bool(ent.get("hasAnimation"))
        self_skinned = bool(ent.get("selfSkinned"))
        has_hyper = bool(ent.get("hyperPath"))
        fx_flag = bool(has_special_fx or ent.get("attachedMeshes") or ent.get("attachedParticles") or has_hyper)
        themes = _extract_themes(name, color_family, fx_flag, has_anim)

        rec: dict[str, Any] = {
            "p": primary_hex,
            "a": accent_hex,
            "h": hue,
            "s": sat,
            "l": light,
            "c": color_family,
            "t": temp,
            "th": themes,
        }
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

    for rec in items_out.values():
        if rec.get("sk"):
            series_count += 1
        if rec.get("ns"):
            named_series_count += 1

    out = {
        "schema_version": 1,
        "item_count": len(items_out),
        "series_linked_count": series_count,
        "named_series_count": named_series_count,
        "color_family_counts": dict(sorted(color_counts.items())),
        "theme_counts": dict(sorted(theme_counts.items())),
        "items": dict(sorted(items_out.items())),
    }
    out_path = assets_dir / "fashion_style_index.json"
    out_path.write_bytes((json.dumps(out, separators=(",", ":")) + "\n").encode("utf-8"))
    print(
        f"Wrote {out_path} ({len(items_out)} styled 3D items, {series_count} KOG series-linked, "
        f"{named_series_count} named-series linked, {out_path.stat().st_size // 1024} KB)"
    )
    print(f"  color_families: {dict(sorted(color_counts.items()))}")
    print(f"  themes:         {dict(sorted(theme_counts.items()))}")
    return out


if __name__ == "__main__":
    assets = pathlib.Path(__file__).resolve().parents[2] / "staging" / "assets"
    build_fashion_style_index(assets)
