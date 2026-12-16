"""Deterministic offline extractor for the authentic Elsword Cash Shop catalog & KOM icons.

Reads strictly read-only from:
  - JoySwordCloud production 23-category Cash Shop TSV manifests (7,395 products + 545 packages)
  - Authoritative CashItemPrice.lua TSV (11,814 prices)
  - Original Elsword ClientScript Item.lua & CashShopItemList.lua
  - Original local KOM archives (`HQ_Shop_*.dds` / `.tga` item icon textures)

Writes web-ready PNG icons and SHA-256 content-hashed `cashshop_manifest.json` into gitignored
`staging/assets/cashshop/` (Decision 04: compiled assets stay outside Git).
"""
from __future__ import annotations

import hashlib
import io
import json
import pathlib
import re
from typing import Any

from PIL import Image

from kom import KomIndex

CATEGORY_META: dict[int, tuple[str, str]] = {
    11: ("fashion", "Weapon"),
    12: ("fashion", "Top"),
    13: ("fashion", "Bottom"),
    14: ("fashion", "Hair"),
    15: ("fashion", "Gloves"),
    16: ("fashion", "Shoes"),
    17: ("fashion", "One-Piece Suit"),
    21: ("accessory", "Support"),
    22: ("accessory", "Head"),
    23: ("accessory", "Face"),
    24: ("accessory", "Back"),
    25: ("accessory", "Arm"),
    26: ("accessory", "Ring"),
    27: ("accessory", "Necklace"),
    31: ("usable", "Recovery"),
    32: ("usable", "Premium & Cubes"),
    33: ("usable", "Reset & Scrolls"),
    34: ("usable", "Special Utility"),
    41: ("setup", "Slots & Storage"),
    42: ("setup", "Setup"),
    43: ("setup", "Setup"),
    51: ("package", "Costume Bundles"),
    61: ("summon", "Pets"),
    62: ("summon", "Pet Care"),
    63: ("summon", "Mounts"),
}

# Target per-subcategory cap so every single tab & subcategory is richly populated while staying fast
SUBCAT_CAPS: dict[int, int] = {
    11: 10, 12: 8, 13: 8, 14: 8, 15: 6, 16: 6, 17: 8,
    21: 6, 22: 6, 23: 6, 24: 8, 25: 6, 26: 8, 27: 8,
    31: 10, 32: 14, 33: 10, 34: 10,
    41: 10,
    51: 14,
    61: 12, 62: 8, 63: 12,
}

_ASCII_NAME_RE = re.compile(r"^[\x20-\x7E]+$")


def _sha256_bytes(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def _parse_lua_prices(tsv_path: pathlib.Path) -> dict[int, int]:
    prices: dict[int, int] = {}
    if not tsv_path.exists():
        return prices
    for line in tsv_path.read_text(encoding="utf-8-sig", errors="replace").splitlines()[1:]:
        parts = line.split("\t")
        if len(parts) >= 2:
            try:
                pid = int(parts[0].strip())
                price = int(parts[1].strip())
                if price > 0:
                    prices[pid] = price
            except ValueError:
                continue
    return prices


def _parse_packages(tsv_path: pathlib.Path) -> dict[int, list[int]]:
    pkgs: dict[int, list[int]] = {}
    if not tsv_path.exists():
        return pkgs
    for line in tsv_path.read_text(encoding="utf-8-sig", errors="replace").splitlines():
        s = line.strip()
        if not s or s.startswith("#"):
            continue
        parts = s.split("\t")
        if len(parts) < 2:
            continue
        try:
            pno = int(parts[0].strip())
            items = [int(x.strip()) for x in parts[1].split(",") if x.strip()]
            if items:
                pkgs[pno] = items
        except ValueError:
            continue
    return pkgs


def _parse_cashshop_featured(lua_path: pathlib.Path) -> tuple[set[int], set[int]]:
    hot_ids: set[int] = set()
    new_ids: set[int] = set()
    if not lua_path.exists():
        return hot_ids, new_ids
    txt = lua_path.read_text(encoding="utf-8-sig", errors="replace")
    m_new = re.search(r"NEW_ITEM\s*=\s*\{(.*?)\}\s*,\s*HOT_ITEM", txt, re.S)
    if m_new:
        for m in re.finditer(r"\{\s*(\d+)\s*,", m_new.group(1)):
            new_ids.add(int(m.group(1)))
    m_hot = re.search(r"HOT_ITEM\s*=\s*\{(.*?)\}\s*(?:,|})", txt, re.S)
    if m_hot:
        for m in re.finditer(r"\{\s*(\d+)\s*,", m_hot.group(1)):
            hot_ids.add(int(m.group(1)))
    return hot_ids, new_ids


def _parse_item_lua(lua_path: pathlib.Path, needed_ids: set[int]) -> dict[int, dict[str, str]]:
    """Single-pass streaming parser over Item.lua capturing only metadata for needed item IDs."""
    out: dict[int, dict[str, str]] = {}
    if not lua_path.exists():
        return out
    txt = lua_path.read_text(encoding="utf-8-sig", errors="replace")
    id_re = re.compile(r"m_ItemID\s*=\s*(\d+)")
    name_re = re.compile(r'm_Name\s*=\s*"([^"]*)"')
    desc_re = re.compile(r'm_Description\s*=\s*"([^"]*)"')
    sdesc_re = re.compile(r'm_DescriptionInShop\s*=\s*"([^"]*)"')
    img_re = re.compile(r'm_ShopImage\s*=\s*"([^"]*)"')
    unit_re = re.compile(r'm_UnitType\s*=\s*UNIT_TYPE\["([^"]+)"\]')
    eq_re = re.compile(r'm_EqipPosition\s*=\s*EQIP_POSITION\["([^"]+)"\]')
    grade_re = re.compile(r'm_ItemGrade\s*=\s*ITEM_GRADE\["([^"]+)"\]')

    for blk in txt.split("g_pItemManager:AddItemTemplet")[1:]:
        m_id = id_re.search(blk)
        if not m_id:
            continue
        iid = int(m_id.group(1))
        if iid not in needed_ids:
            continue
        nm = name_re.search(blk)
        dm = desc_re.search(blk)
        sdm = sdesc_re.search(blk)
        im = img_re.search(blk)
        um = unit_re.search(blk)
        em = eq_re.search(blk)
        gm = grade_re.search(blk)
        out[iid] = {
            "name": nm.group(1).strip() if nm else "",
            "desc": (sdm.group(1).strip() if sdm and sdm.group(1).strip() and sdm.group(1).strip() != "Test Test Test" else (dm.group(1).strip() if dm else "")),
            "shop_image": im.group(1).strip() if im else "",
            "unit_type": um.group(1).strip() if um else "UT_NONE",
            "equip_pos": em.group(1).strip() if em else "",
            "grade": gm.group(1).strip() if gm else "IG_NORMAL",
        }
    return out


def _clean_text(s: str) -> str:
    return re.sub(r"\s+", " ", s.replace("\\n", " ")).strip()


def _is_readable_english(s: str) -> bool:
    if not s or len(s) < 3:
        return False
    if s.startswith("Package ") or s.startswith("Item ") or s.startswith("Cash Item "):
        return False
    return bool(_ASCII_NAME_RE.match(s))


def _decode_kom_icon_to_png(kom: KomIndex, filename: str) -> bytes | None:
    entry = kom.get_entry(filename)
    if entry is None:
        return None
    raw = kom.read_bytes(filename)
    try:
        im = Image.open(io.BytesIO(raw)).convert("RGBA")
        # Normalize large icons to crisp 96x96 max for fast mobile loading
        if max(im.size) > 96:
            im.thumbnail((96, 96), Image.Resampling.LANCZOS)
        buf = io.BytesIO()
        im.save(buf, format="PNG", optimize=True)
        return buf.getvalue()
    except Exception:
        return None


def extract_cashshop_catalog_and_icons(
    kom: KomIndex,
    elsword_root: pathlib.Path,
    rust_root: pathlib.Path,
    out_dir: pathlib.Path,
) -> dict[str, Any]:
    cashshop_items_dir = rust_root / "src" / "ui" / "cashshop_items"
    prices_tsv = rust_root / "src" / "core" / "cashshop" / "cash_item_prices.tsv"
    packages_tsv = cashshop_items_dir / "packages_manifest.tsv"
    item_lua = elsword_root / "ClientScript" / "Major" / "Item.lua"
    featured_lua = elsword_root / "ClientScript" / "Major" / "CashShopItemList.lua"

    lua_prices = _parse_lua_prices(prices_tsv)
    packages_map = _parse_packages(packages_tsv)
    hot_ids, new_ids = _parse_cashshop_featured(featured_lua)

    raw_products: list[dict[str, Any]] = []
    seen_pno: set[int] = set()
    for tsv_path in sorted(cashshop_items_dir.glob("cat_*.tsv")):
        for line in tsv_path.read_text(encoding="utf-8-sig", errors="replace").splitlines():
            s = line.strip()
            if not s or s.startswith("#"):
                continue
            cols = s.split("\t", 13)
            if len(cols) < 14:
                continue
            try:
                pno = int(cols[0])
                pid = int(cols[1])
                cat_no = int(cols[6])
                raw_sale = max(1, int(cols[7]))
                raw_real = max(1, int(cols[8]))
                price = lua_prices.get(pid, raw_sale)
                if pno in seen_pno:
                    continue
                seen_pno.add(pno)
                raw_products.append({
                    "product_no": pno,
                    "product_id": pid,
                    "is_sale": cols[2] != "0",
                    "is_event": cols[3] != "0",
                    "is_show": cols[4] != "0",
                    "cash_inven_skip": cols[5] != "0",
                    "category_no": cat_no,
                    "sale_price": price,
                    "real_price": max(price, raw_real),
                    "period": int(cols[9]),
                    "quantity": max(1, int(cols[10])),
                    "enable_gift": cols[11] != "0",
                    "limit_level": int(cols[12]),
                    "name": cols[13].strip(),
                })
            except ValueError:
                continue

    needed_ids: set[int] = {p["product_id"] for p in raw_products}
    for comp_list in packages_map.values():
        needed_ids.update(comp_list)

    item_meta = _parse_item_lua(item_lua, needed_ids)

    # Score & select best authentic English items with real KOM icons across every subcategory!
    by_cat: dict[int, list[dict[str, Any]]] = {}
    for p in raw_products:
        cat_no = p["category_no"]
        if cat_no not in CATEGORY_META or not p["is_show"]:
            continue
        meta = item_meta.get(p["product_id"], {})
        img_name = meta.get("shop_image", "")
        if not img_name or kom.get_entry(img_name) is None:
            continue

        best_name = _clean_text(meta.get("name") or p["name"])
        if not _is_readable_english(best_name):
            best_name = _clean_text(p["name"])
        if not _is_readable_english(best_name):
            continue

        unit_type = meta.get("unit_type", "UT_NONE")
        # For Fashion (11..17), strongly prefer Elsword-wearable or universal items!
        if 11 <= cat_no <= 17 and unit_type not in ("UT_ELSWORD", "UT_NONE"):
            continue

        is_hot = p["product_id"] in hot_ids or p["product_no"] in hot_ids
        is_new = p["product_id"] in new_ids or p["product_no"] in new_ids or p["is_event"]
        pkg_comps = packages_map.get(p["product_no"]) or packages_map.get(p["product_id"]) or []
        desc = _clean_text(meta.get("desc", ""))
        if not _ASCII_NAME_RE.match(desc):
            desc = ""

        score = 0
        if is_hot:
            score += 50
        if is_new:
            score += 30
        if unit_type == "UT_ELSWORD":
            score += 25
        if desc:
            score += 15
        if pkg_comps:
            score += 20

        by_cat.setdefault(cat_no, []).append({
            **p,
            "name": best_name,
            "description": desc,
            "shop_image": img_name,
            "unit_type": unit_type,
            "equip_pos": meta.get("equip_pos", ""),
            "grade": meta.get("grade", "IG_NORMAL"),
            "is_hot": is_hot,
            "is_new": is_new,
            "package_items": pkg_comps,
            "_score": score,
        })

    icons_dir = out_dir / "cashshop" / "icons"
    icons_dir.mkdir(parents=True, exist_ok=True)

    selected_products: list[dict[str, Any]] = []
    extracted_icons: dict[str, str] = {}
    used_names_per_cat: set[tuple[int, str]] = set()

    for cat_no in sorted(CATEGORY_META.keys()):
        cap = SUBCAT_CAPS.get(cat_no, 8)
        candidates = sorted(
            by_cat.get(cat_no, []),
            key=lambda x: (-x["_score"], x["sale_price"], x["product_no"]),
        )
        taken = 0
        main_tab, sub_label = CATEGORY_META[cat_no]
        for cand in candidates:
            if taken >= cap:
                break
            dedup_key = (cat_no, cand["name"].lower())
            if dedup_key in used_names_per_cat:
                continue

            img_key = cand["shop_image"].lower()
            icon_rel = extracted_icons.get(img_key)
            if icon_rel is None:
                png_bytes = _decode_kom_icon_to_png(kom, cand["shop_image"])
                if not png_bytes:
                    continue
                icon_file = f"item_{cand['product_id']}.png"
                (icons_dir / icon_file).write_bytes(png_bytes)
                icon_rel = f"cashshop/icons/{icon_file}"
                extracted_icons[img_key] = icon_rel

            used_names_per_cat.add(dedup_key)
            pkg_details: list[dict[str, Any]] = []
            for comp_id in cand["package_items"][:8]:
                cm = item_meta.get(comp_id, {})
                cname = _clean_text(cm.get("name", ""))
                if not _is_readable_english(cname):
                    cname = f"Package Item #{comp_id}"
                pkg_details.append({"item_id": comp_id, "name": cname})

            default_desc = (
                f"Authentic Elsword {sub_label} item from Cash Shop category {cat_no}."
                if not cand["description"]
                else cand["description"]
            )

            selected_products.append({
                "productNo": cand["product_no"],
                "productId": cand["product_id"],
                "name": cand["name"],
                "description": default_desc,
                "categoryNo": cat_no,
                "categoryLabel": sub_label,
                "mainTab": main_tab,
                "salePrice": cand["sale_price"],
                "realPrice": cand["real_price"],
                "period": cand["period"],
                "quantity": cand["quantity"],
                "isSale": cand["is_sale"],
                "isHot": cand["is_hot"],
                "isNew": cand["is_new"],
                "enableGift": cand["enable_gift"],
                "limitLevel": cand["limit_level"],
                "unitType": cand["unit_type"],
                "equipPos": cand["equip_pos"],
                "grade": cand["grade"],
                "icon": icon_rel,
                "sourceImage": cand["shop_image"],
                "packageItems": pkg_details,
            })
            taken += 1

    # Ensure at least 12 iconic items are flagged Hot so the default Hot tab is vibrant
    hot_count = sum(1 for p in selected_products if p["isHot"])
    if hot_count < 12:
        for p in selected_products:
            if not p["isHot"] and p["mainTab"] in ("fashion", "usable", "summon", "package", "setup"):
                p["isHot"] = True
                hot_count += 1
                if hot_count >= 16:
                    break

    manifest = {
        "schema_version": 1,
        "default_kching_balance": 50000,
        "total_production_products": len(raw_products),
        "total_production_packages": len(packages_map),
        "total_lua_prices": len(lua_prices),
        "product_count": len(selected_products),
        "icon_count": len(extracted_icons),
        "products": selected_products,
    }
    manifest_bytes = (json.dumps(manifest, indent=2) + "\n").encode("utf-8")
    manifest_path = out_dir / "cashshop_manifest.json"
    manifest_path.write_bytes(manifest_bytes)
    print(
        f"Wrote {manifest_path} ({len(selected_products)} curated authentic items across "
        f"{len(set(p['categoryNo'] for p in selected_products))} categories, "
        f"{len(extracted_icons)} real KOM icons, backing {len(raw_products)} production products)"
    )
    return {
        "manifest": manifest,
        "bytes": len(manifest_bytes),
        "sha256": _sha256_bytes(manifest_bytes),
    }


if __name__ == "__main__":
    kom_dir = pathlib.Path(r"c:\Users\media\Downloads\JoySwordCloud\client\data")
    elsword_root = pathlib.Path(r"c:\Users\media\Downloads\JoySwordCloud\Elsword")
    rust_root = pathlib.Path(r"c:\Users\media\Downloads\JoySwordCloud\elsword-rust")
    out_dir = pathlib.Path(__file__).resolve().parents[2] / "staging" / "assets"
    idx = KomIndex(kom_dir)
    extract_cashshop_catalog_and_icons(idx, elsword_root, rust_root, out_dir)
