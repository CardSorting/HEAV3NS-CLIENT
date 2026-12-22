"""Deterministic offline extractor for Quest & Dungeon Celestial Crystal/Star/Stone Filler Drops (`crystal_filler_extractor.py`).

Reads strictly read-only from `JoySwordCloud/Elsword/ClientScript/Major/Item.lua` and
`JoySwordCloud/client/data/*.kom` (`IT_MATERIAL`, `IT_QUEST`, `IT_SPECIAL`, `IT_QICK_SLOT`)
to extract authentic crystal, star, stone, shard, gem, jewel, orb, prism, and core drops
whose icons exist in the KOM archives.

Every extracted filler relic is classified into 3 scarce shatter grades (`fragment`, `crystal`,
`star_core`) so players can collect them in the Wish Relic Pouch and break them apart
into Astrals (`✦`) & Lumen Shards (`✧`) to forge new Wishes.

Writes exclusively to gitignored `staging/assets/crystal_fillers/` and
`staging/assets/crystal_fillers_manifest.json`.
"""
from __future__ import annotations

import hashlib
import io
import json
import pathlib
import re
import sys
from typing import Any

from PIL import Image

from kom import KomIndex

INCLUDE_RE = re.compile(
    r"\b(star|crystal|stone|shard|gem|jewel|orb|pearl|core|prism|amber|ruby|sapphire|"
    r"emerald|diamond|amethyst|topaz|quartz|fragment|fluorite|moonstone|sunstone|stardust|magic\s*stone)\b",
    re.I,
)
EXCLUDE_RE = re.compile(
    r"(summon\s*stone|monster\s*card|skill\s*book|photo|fury|pouch|bag|box|cube|chest|apple|potion|elixir|scroll|"
    r"ticket|coupon|event|pc\s*bang|old|dummy|test|temp|exchange|bundle|package|random|"
    r"lv\.\d|\(\d+\)|hair|coat|suit|dress|weapon|armor|ring|necklace|earring|bracelet|sword|staff|"
    r"bow|blade|cannon|spear|drone|machine|device|parts|beads|teach|book|card|recipe|dye|key\s*fragment|pendant)",
    re.I,
)

FRAGMENT_FORCE_RE = re.compile(r"\b(weakened|faded|rough|tiny|pieces?|fragment|tangled|zinc|copper|nickel)\b", re.I)
STAR_CORE_RE = re.compile(
    r"\b(star(?!\s*dust)|moonstone|sunstone|prism|divine|huge|radiant|fluorite|purified|advanced\s*magic\s*stone|time\s+and\s+space)\b",
    re.I,
)
CRYSTAL_RE = re.compile(
    r"\b(crystal|magic\s*stone|guardian\s*stone|spirit\s*stone|gem|jewel|orb|core|emerald|sapphire|ruby|amethyst|diamond|shard)\b",
    re.I,
)

BRAND_SANITIZE: tuple[tuple[re.Pattern[str], str], ...] = (
    (re.compile(r"\bDark\s+El\b", re.I), "Umbral Astral"),
    (re.compile(r"\bEl\s+Water\b", re.I), "Tidal Astral"),
    (re.compile(r"\bEl\s+Shard\b", re.I), "Astral Shard"),
    (re.compile(r"\bEl\s+Crystal\b", re.I), "Astral Crystal"),
    (re.compile(r"\bEl\s+Gem\b", re.I), "Lumen Gem"),
    (re.compile(r"\bEl\s+Stone\b", re.I), "Lumen Stone"),
    (re.compile(r"\bNasod\b", re.I), "Aether"),
    (re.compile(r"\bElrios\b", re.I), "Astralyn"),
    (re.compile(r"\bRuben\b", re.I), "Sylphwood"),
    (re.compile(r"\bElder\b", re.I), "Oakhaven"),
    (re.compile(r"\bBethma\b|\bBesma\b", re.I), "Cinder Gorge"),
    (re.compile(r"\bAltera\b", re.I), "Aetheria"),
    (re.compile(r"\bFeita\b", re.I), "Starfall"),
    (re.compile(r"\bVelder\b", re.I), "Solstice"),
    (re.compile(r"\bHamel\b", re.I), "Tidewater"),
    (re.compile(r"\bSander\b", re.I), "Mirage Oasis"),
    (re.compile(r"\bPhoru\b|\bPonggo\b", re.I), "Sylph"),
    (re.compile(r"\bEl\b"), "Astral"),
)


def _sha256(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def _sanitize_name(raw: str) -> str:
    out = raw.strip()
    for pat, repl in BRAND_SANITIZE:
        out = pat.sub(repl, out)
    out = re.sub(r"\s+", " ", out).strip()
    return out


def _convert_dds_icon_to_webp(raw: bytes, size: int = 192) -> bytes | None:
    try:
        im = Image.open(io.BytesIO(raw)).convert("RGBA")
        im = im.resize((size, size), Image.Resampling.LANCZOS)
        buf = io.BytesIO()
        im.save(buf, format="WEBP", quality=90, method=5)
        return buf.getvalue()
    except Exception:
        return None


def _classify_grade(name: str) -> tuple[str, int, int, str]:
    """Returns (grade, shatterAstrals, shatterShards, gradeLabel) with scarce balanced yields."""
    if FRAGMENT_FORCE_RE.search(name):
        return ("fragment", 4, 4, "Relic Stone")
    if STAR_CORE_RE.search(name):
        return ("star_core", 16, 12, "Starlight Core")
    if CRYSTAL_RE.search(name):
        return ("crystal", 8, 7, "Astral Crystal")
    return ("fragment", 4, 4, "Relic Stone")


def extract_crystal_fillers(
    jsc_root: pathlib.Path,
    staging_root: pathlib.Path,
    max_items: int = 96,
) -> dict[str, Any]:
    item_lua = jsc_root / "Elsword" / "ClientScript" / "Major" / "Item.lua"
    kom_dir = jsc_root / "client" / "data"
    if not item_lua.exists():
        raise FileNotFoundError(f"Missing Item.lua at {item_lua}")
    if not kom_dir.exists():
        raise FileNotFoundError(f"Missing KOM dir at {kom_dir}")

    kom = KomIndex(kom_dir)
    text = item_lua.read_bytes().decode("utf-8", errors="ignore")
    blocks = text.split("g_pItemManager:AddItemTemplet")

    out_dir = staging_root / "crystal_fillers"
    out_dir.mkdir(parents=True, exist_ok=True)

    seen_icons: set[str] = set()
    seen_names: set[str] = set()
    candidates: list[dict[str, Any]] = []

    for b in blocks[1:]:
        m_id = re.search(r"m_ItemID\s*=\s*(\d+)", b)
        m_name = re.search(r'm_Name\s*=\s*"([^"]+)"', b)
        m_type = re.search(r'm_ItemType\s*=\s*ITEM_TYPE\["([^"]+)"\]', b)
        m_icon = re.search(r'm_ShopImage\s*=\s*"([^"]+)"', b) or re.search(
            r'm_IconName\s*=\s*"([^"]+)"', b
        )
        m_desc = re.search(r'm_Description\s*=\s*"([^"]*)"', b)
        if not (m_id and m_name and m_icon):
            continue
        item_type = m_type.group(1) if m_type else ""
        if item_type not in ("IT_MATERIAL", "IT_QUEST", "IT_SPECIAL", "IT_QICK_SLOT"):
            continue
        raw_name = m_name.group(1).strip()
        if not INCLUDE_RE.search(raw_name) or EXCLUDE_RE.search(raw_name):
            continue

        clean_name = _sanitize_name(raw_name)
        if not clean_name or clean_name.lower() in seen_names:
            continue
        icon_name = m_icon.group(1).strip()
        if icon_name.lower() in seen_icons:
            continue

        raw_dds = kom.read_bytes(icon_name)
        if not raw_dds:
            continue
        webp = _convert_dds_icon_to_webp(raw_dds, size=192)
        if not webp:
            continue

        seen_icons.add(icon_name.lower())
        seen_names.add(clean_name.lower())

        item_id = int(m_id.group(1))
        grade, shatter_astrals, shatter_shards, grade_label = _classify_grade(clean_name)
        raw_desc = m_desc.group(1).strip() if m_desc else ""
        clean_desc = _sanitize_name(raw_desc) if raw_desc else f"A condensed {grade_label.lower()} recovered from Astralyn's dungeons. Break apart in the Exchange to forge new Wishes."

        rel_icon = f"crystal_fillers/cf_{item_id}.webp"
        (staging_root / rel_icon).write_bytes(webp)

        candidates.append(
            {
                "itemId": item_id,
                "name": clean_name,
                "sourceType": item_type,
                "grade": grade,
                "gradeLabel": grade_label,
                "shatterAstrals": shatter_astrals,
                "shatterShards": shatter_shards,
                "icon": rel_icon,
                "iconSha256": _sha256(webp),
                "description": clean_desc[:220],
            }
        )

    # Sort deterministically for stable builds and balanced grade selection (more fragments than star_cores)
    by_grade: dict[str, list[dict[str, Any]]] = {"fragment": [], "crystal": [], "star_core": []}
    for c in sorted(candidates, key=lambda x: x["itemId"]):
        by_grade[c["grade"]].append(c)

    selected: list[dict[str, Any]] = []
    selected.extend(by_grade["fragment"][:44])
    selected.extend(by_grade["crystal"][:36])
    selected.extend(by_grade["star_core"][:16])
    selected = selected[:max_items]

    # Clean up any un-selected icons so staging directory stays tight and deterministic
    keep_files = {pathlib.Path(item["icon"]).name for item in selected}
    for p in out_dir.glob("cf_*.webp"):
        if p.name not in keep_files:
            p.unlink(missing_ok=True)

    grade_counts = {
        "fragment": sum(1 for x in selected if x["grade"] == "fragment"),
        "crystal": sum(1 for x in selected if x["grade"] == "crystal"),
        "star_core": sum(1 for x in selected if x["grade"] == "star_core"),
    }

    manifest = {
        "version": 1,
        "source": "JoySwordCloud/Item.lua+KOM",
        "item_count": len(selected),
        "grade_counts": grade_counts,
        "items": selected,
    }
    manifest_path = staging_root / "crystal_fillers_manifest.json"
    manifest_path.write_text(json.dumps(manifest, indent=2), encoding="utf-8")
    return manifest


def main() -> int:
    jsc_root = pathlib.Path(sys.argv[1]) if len(sys.argv) > 1 else pathlib.Path(r"C:\Users\media\Downloads\JoySwordCloud")
    staging_root = (
        pathlib.Path(sys.argv[2])
        if len(sys.argv) > 2
        else pathlib.Path(__file__).resolve().parents[2] / "staging" / "assets"
    )
    manifest = extract_crystal_fillers(jsc_root, staging_root)
    print(
        f"Extracted {manifest['item_count']} crystal/star/stone filler drops "
        f"(grades={manifest['grade_counts']}) -> {staging_root / 'crystal_fillers_manifest.json'}"
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
