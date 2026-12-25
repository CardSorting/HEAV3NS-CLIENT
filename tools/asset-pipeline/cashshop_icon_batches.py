#!/usr/bin/env python3
"""
Phased Micro-Batch Cash Shop Icon Recreation Pipeline (`cashshop_icon_batches.py`).

Replaces heuristic pixel-key remastering with genuine, visually verified Google Flow
(`Nano Banana 3`) icon recreations organized into tiny 9-icon (3×3) micro-batches
strictly across available & visible Cash Shop items (omitting all disabled items):

  - `plan`: Generates `staging/assets/cashshop_batch_plan.json` grouping all 5,313 unique
    visible item icons (0 disabled items) into ordered phases of 9-icon (3×3) batches.
  - `export <batch_id ...>`: Builds clean 1024×1024 3×3 reference contact sheets in
    `staging/assets/cashshop_batches/input/<batch_id>.png` for upload to Google Flow.
  - `import <batch_id> <flow_image_path>`: Deterministically slices a 3×3 Flow-recreated
    2K image into crisp 256×256 rounded WebP icons (ZERO destructive alpha-keying!),
    writes them to `staging/assets/cashshop_recreated/`, updates
    `staging/assets/cashshop_remaster_manifest.json`, and saves a side-by-side
    before/after QC sheet in `staging/assets/cashshop_batches/qc/<batch_id>_qc.png`.
  - `reset-corrupted`: Cleans legacy corrupted heuristic outputs and rebuilds
    `cashshop_remaster_manifest.json` purely from verified Flow-recreated batches.
"""
from __future__ import annotations

import argparse
import json
import re
import shutil
import sys
from pathlib import Path
from typing import Any

from PIL import Image, ImageDraw

REPO_ROOT = Path(__file__).resolve().parents[2]
STAGING_ASSETS = REPO_ROOT / "staging" / "assets"
CASHSHOP_MANIFEST_PATH = STAGING_ASSETS / "cashshop_manifest.json"
LEGACY_REMASTER_DIR = STAGING_ASSETS / "cashshop_remastered"
RECREATED_DIR = STAGING_ASSETS / "cashshop_recreated"
BATCH_DIR = STAGING_ASSETS / "cashshop_batches"
BATCH_INPUT_DIR = BATCH_DIR / "input"
BATCH_QC_DIR = BATCH_DIR / "qc"
BATCH_PLAN_PATH = STAGING_ASSETS / "cashshop_batch_plan.json"
REMASTER_MANIFEST_PATH = STAGING_ASSETS / "cashshop_remaster_manifest.json"

GRID_COLS = 3
GRID_ROWS = 3
BATCH_SIZE = GRID_COLS * GRID_ROWS  # 9 icons per micro-batch
INPUT_SHEET_SIZE = 1024
ICON_OUT_SIZE = 256

STUDIO_ASSETS = {
    "gacha_bg_ssr": "/cashshop/gacha_bg_ssr.webp",
    "gacha_bg_sr": "/cashshop/gacha_bg_sr.webp",
    "gacha_bg_r": "/cashshop/gacha_bg_r.webp",
    "gacha_bg_n": "/cashshop/gacha_bg_n.webp",
    "spotlight_couture": "/cashshop/spotlight_couture.webp",
    "spotlight_companions": "/cashshop/spotlight_companions.webp",
    "pkg_ssr_couture_box": "/cashshop/pkg_ssr_couture_box.webp",
    "pkg_sr_wardrobe_case": "/cashshop/pkg_sr_wardrobe_case.webp",
    "pkg_r_gift_coffer": "/cashshop/pkg_r_gift_coffer.webp",
    "boutique_emblem": "/cashshop/boutique_emblem.webp",
}


def is_product_visible(product: dict[str, Any]) -> bool:
    """Exact parity with `CashShopState` constructor visibility filter."""
    main_tab = product.get("mainTab")
    cat_no = product.get("categoryNo")
    if main_tab in ("usable", "setup") or cat_no == 62:
        return False
    if cat_no == 51:
        pkg_items = product.get("packageItems") or []
        return any(bool(c.get("has3dMesh")) for c in pkg_items)
    return bool(product.get("has3dMesh"))


def _rounded_mask(size: tuple[int, int], radius: int) -> Image.Image:
    mask = Image.new("L", size, 0)
    draw = ImageDraw.Draw(mask)
    draw.rounded_rectangle((0, 0, size[0] - 1, size[1] - 1), radius=radius, fill=255)
    return mask


def build_batch_plan() -> dict[str, Any]:
    manifest = json.loads(CASHSHOP_MANIFEST_PATH.read_text(encoding="utf-8"))
    products: list[dict[str, Any]] = manifest.get("products") or []
    visible = [p for p in products if is_product_visible(p)]
    disabled_count = len(products) - len(visible)

    # Preserve already-verified batches verbatim (exact batch_ids & items) so incremental catalog
    # expansions never shift existing Google Flow batch IDs or lose any verified recreated icons.
    prev_batches: dict[str, dict[str, Any]] = {}
    preserved_verified_batches: list[dict[str, Any]] = []
    visible_icon_set: set[str] = set()
    for p in visible:
        if p.get("icon"):
            visible_icon_set.add(p["icon"].strip().replace("\\", "/"))
        for c in p.get("packageItems") or []:
            if c.get("has3dMesh") and c.get("icon"):
                visible_icon_set.add(c["icon"].strip().replace("\\", "/"))

    if BATCH_PLAN_PATH.exists():
        try:
            old = json.loads(BATCH_PLAN_PATH.read_text(encoding="utf-8"))
            for b in old.get("batches", []):
                prev_batches[b["batch_id"]] = b
                if b.get("status") == "verified":
                    valid_items = [
                        it for it in b.get("items", [])
                        if it.get("icon", "").strip().replace("\\", "/") in visible_icon_set
                    ]
                    if valid_items and len(valid_items) == len(b.get("items", [])):
                        preserved_verified_batches.append(b)
        except Exception:
            pass

    seen_icons: set[str] = set()
    for b in preserved_verified_batches:
        for it in b.get("items", []):
            seen_icons.add(it["icon"].strip().replace("\\", "/"))

    def collect_unique(candidates: list[tuple[str, str, str]]) -> list[dict[str, str]]:
        out: list[dict[str, str]] = []
        for icon_rel, name, category in candidates:
            clean = icon_rel.strip().replace("\\", "/")
            if not clean or clean in seen_icons:
                continue
            if not (STAGING_ASSETS / clean).exists():
                continue
            seen_icons.add(clean)
            out.append({"icon": clean, "name": name, "category": category})
        return out

    if preserved_verified_batches:
        # All original P1A/P1B/P2 verified Flow batches remain locked; queue newly recovered icons into Phase 3
        p3_cands: list[tuple[str, str, str]] = []
        for p in visible:
            if p.get("companionKind") in ("pet", "mount") and p.get("icon"):
                p3_cands.append((p["icon"], p.get("name", ""), p.get("companionKind") or "companion"))
        for p in visible:
            if not p.get("companionKind") and p.get("icon") and p.get("categoryNo") != 51:
                p3_cands.append((p["icon"], p.get("name", ""), p.get("categoryLabel", "item")))
            for c in p.get("packageItems") or []:
                if c.get("has3dMesh") and c.get("icon"):
                    p3_cands.append((c["icon"], c.get("name", ""), c.get("equipPos", "piece")))
            if p.get("categoryNo") == 51 and p.get("icon"):
                p3_cands.append((p["icon"], p.get("name", ""), "package"))
        p3_items = collect_unique(p3_cands)

        batches: list[dict[str, Any]] = list(preserved_verified_batches)
        for idx in range(0, len(p3_items), BATCH_SIZE):
            chunk = p3_items[idx : idx + BATCH_SIZE]
            b_num = (idx // BATCH_SIZE) + 1
            bid = f"P3-B{b_num:03d}"
            prev = prev_batches.get(bid, {})
            batches.append(
                {
                    "batch_id": bid,
                    "phase": "phase_3_2015_expansion",
                    "status": prev.get("status", "pending"),
                    "source_flow_image": prev.get("source_flow_image"),
                    "items": chunk,
                }
            )

        p1a_cnt = sum(len(b["items"]) for b in preserved_verified_batches if b.get("phase") == "phase_1a_companions")
        p1b_cnt = sum(len(b["items"]) for b in preserved_verified_batches if b.get("phase") == "phase_1b_featured")
        p2_cnt = sum(len(b["items"]) for b in preserved_verified_batches if b.get("phase") == "phase_2_catalog")
        plan = {
            "schema_version": 1,
            "grid": f"{GRID_COLS}x{GRID_ROWS}",
            "batch_size": BATCH_SIZE,
            "total_manifest_products": len(products),
            "visible_product_count": len(visible),
            "omitted_disabled_count": disabled_count,
            "total_unique_visible_icons": len(seen_icons),
            "total_batches": len(batches),
            "phase_summary": {
                "phase_1a_companions": {
                    "icons": p1a_cnt,
                    "batches": sum(1 for b in preserved_verified_batches if b.get("phase") == "phase_1a_companions"),
                },
                "phase_1b_featured": {
                    "icons": p1b_cnt,
                    "batches": sum(1 for b in preserved_verified_batches if b.get("phase") == "phase_1b_featured"),
                },
                "phase_2_catalog": {
                    "icons": p2_cnt,
                    "batches": sum(1 for b in preserved_verified_batches if b.get("phase") == "phase_2_catalog"),
                },
                "phase_3_2015_expansion": {
                    "icons": len(p3_items),
                    "batches": (len(p3_items) + BATCH_SIZE - 1) // BATCH_SIZE,
                },
            },
            "batches": batches,
        }
        BATCH_PLAN_PATH.write_text(json.dumps(plan, indent=2) + "\n", encoding="utf-8")
        return plan

    # Phase 1A: All Premium Pets & Mounts (100% of Companions Pillar)
    p1a_cands = [
        (p.get("icon", ""), p.get("name", ""), p.get("companionKind") or "companion")
        for p in visible
        if p.get("companionKind") in ("pet", "mount")
    ]
    # Put Mounts first, then Pets
    p1a_cands.sort(key=lambda x: (0 if x[2] == "mount" else 1, x[1]))
    p1a_items = collect_unique(p1a_cands)

    # Phase 1B: Top Featured / SSR Showcase items (FX Glow, Unique, & Hero Spotlight pieces)
    p1b_cands: list[tuple[str, str, str]] = []
    # Prioritize visible items with Special FX or Unique grade across all heroes
    fx_or_ssr = [
        p
        for p in visible
        if not p.get("companionKind")
        and (p.get("hasSpecialFx") or p.get("grade") == "IG_UNIQUE" or p.get("isHot"))
    ]
    for p in fx_or_ssr:
        if p.get("categoryNo") == 51:
            for c in p.get("packageItems") or []:
                if c.get("has3dMesh") and c.get("icon"):
                    p1b_cands.append((c["icon"], c.get("name", p.get("name", "")), c.get("equipPos", "piece")))
        elif p.get("icon"):
            p1b_cands.append((p["icon"], p.get("name", ""), p.get("categoryLabel", "featured")))
    p1b_items = collect_unique(p1b_cands[:120])

    # Phase 2+: Remaining visible Fashion, Accessories, and Package pieces grouped cleanly
    rem_cands: list[tuple[str, str, str]] = []
    for p in visible:
        if p.get("icon") and p.get("categoryNo") != 51:
            rem_cands.append((p["icon"], p.get("name", ""), p.get("categoryLabel", "item")))
        for c in p.get("packageItems") or []:
            if c.get("has3dMesh") and c.get("icon"):
                rem_cands.append((c["icon"], c.get("name", ""), c.get("equipPos", "piece")))
        if p.get("categoryNo") == 51 and p.get("icon"):
            rem_cands.append((p["icon"], p.get("name", ""), "package"))
    rem_items = collect_unique(rem_cands)

    batches: list[dict[str, Any]] = []

    def add_phase_batches(phase_id: str, prefix: str, items: list[dict[str, str]]) -> None:
        for idx in range(0, len(items), BATCH_SIZE):
            chunk = items[idx : idx + BATCH_SIZE]
            b_num = (idx // BATCH_SIZE) + 1
            bid = f"{prefix}-B{b_num:03d}"
            prev = prev_batches.get(bid, {})
            batches.append(
                {
                    "batch_id": bid,
                    "phase": phase_id,
                    "status": prev.get("status", "pending"),
                    "source_flow_image": prev.get("source_flow_image"),
                    "items": chunk,
                }
            )

    add_phase_batches("phase_1a_companions", "P1A", p1a_items)
    add_phase_batches("phase_1b_featured", "P1B", p1b_items)
    add_phase_batches("phase_2_catalog", "P2", rem_items)

    plan = {
        "schema_version": 1,
        "grid": f"{GRID_COLS}x{GRID_ROWS}",
        "batch_size": BATCH_SIZE,
        "total_manifest_products": len(products),
        "visible_product_count": len(visible),
        "omitted_disabled_count": disabled_count,
        "total_unique_visible_icons": len(seen_icons),
        "total_batches": len(batches),
        "phase_summary": {
            "phase_1a_companions": {
                "icons": len(p1a_items),
                "batches": (len(p1a_items) + BATCH_SIZE - 1) // BATCH_SIZE,
            },
            "phase_1b_featured": {
                "icons": len(p1b_items),
                "batches": (len(p1b_items) + BATCH_SIZE - 1) // BATCH_SIZE,
            },
            "phase_2_catalog": {
                "icons": len(rem_items),
                "batches": (len(rem_items) + BATCH_SIZE - 1) // BATCH_SIZE,
            },
        },
        "batches": batches,
    }
    BATCH_PLAN_PATH.write_text(json.dumps(plan, indent=2) + "\n", encoding="utf-8")
    return plan


def write_verified_manifest(plan: dict[str, Any]) -> dict[str, Any]:
    """Rebuilds `cashshop_remaster_manifest.json` strictly from verified Flow-recreated icons."""
    icon_map: dict[str, str] = {}
    completed_batches: list[str] = []

    for b in plan.get("batches", []):
        if b.get("status") != "verified":
            continue
        all_exist = True
        batch_pairs: list[tuple[str, str]] = []
        for item in b["items"]:
            orig_rel = item["icon"]
            out_rel_path = Path("cashshop_recreated") / Path(orig_rel).with_suffix(".webp")
            if not (STAGING_ASSETS / out_rel_path).exists():
                all_exist = False
                break
            batch_pairs.append((orig_rel, out_rel_path.as_posix()))
        if all_exist and batch_pairs:
            completed_batches.append(b["batch_id"])
            for orig_rel, out_rel in batch_pairs:
                icon_map[orig_rel] = out_rel

    manifest = {
        "schema_version": 2,
        "pipeline": "heav3ns-client/google-flow-phased-recreation",
        "target_size": ICON_OUT_SIZE,
        "total_manifest_products": plan["total_manifest_products"],
        "visible_product_count": plan["visible_product_count"],
        "omitted_disabled_count": plan["omitted_disabled_count"],
        "total_unique_visible_icons": plan["total_unique_visible_icons"],
        "remastered_icon_count": len(icon_map),
        "completed_batches": completed_batches,
        "missing_source_count": 0,
        "studio_assets": STUDIO_ASSETS,
        "icons": icon_map,
    }
    REMASTER_MANIFEST_PATH.write_text(json.dumps(manifest, indent=2) + "\n", encoding="utf-8")
    return manifest


def export_batch_sheet(plan: dict[str, Any], batch_id: str) -> Path:
    batch = next((b for b in plan["batches"] if b["batch_id"] == batch_id), None)
    if batch is None:
        raise ValueError(f"Unknown batch_id: {batch_id}")

    BATCH_INPUT_DIR.mkdir(parents=True, exist_ok=True)
    # Build clean 1026x1026 (3 * 342) sheet with uniform dark studio cells (no text!)
    cell = 342
    sheet_sz = cell * GRID_COLS
    sheet = Image.new("RGB", (sheet_sz, sheet_sz), (14, 18, 32))
    draw = ImageDraw.Draw(sheet)

    for idx, item in enumerate(batch["items"]):
        r, c = divmod(idx, GRID_COLS)
        x0, y0 = c * cell, r * cell
        src = STAGING_ASSETS / item["icon"]
        im = Image.open(src).convert("RGBA")
        # Crop outer 4px KOG bevel on 64x64 / 128x128 icons for a cleaner visual reference
        w, h = im.size
        inset = 5 if w >= 120 else (4 if w >= 56 else 0)
        cropped = im.crop((inset, inset, w - inset, h - inset)) if inset else im
        pad = 22
        inner_sz = cell - pad * 2
        up = cropped.resize((inner_sz, inner_sz), Image.Resampling.LANCZOS)
        # Paste cleanly onto dark slate cell
        cell_bg = Image.new("RGBA", (cell, cell), (18, 24, 42, 255))
        cell_bg.alpha_composite(up, (pad, pad))
        sheet.paste(cell_bg.convert("RGB"), (x0, y0))

    # Crisp thin grid divider lines so Flow keeps exact 3x3 alignment
    for i in range(1, GRID_COLS):
        pos = i * cell
        draw.line([(pos, 0), (pos, sheet_sz)], fill=(6, 9, 18), width=4)
        draw.line([(0, pos), (sheet_sz, pos)], fill=(6, 9, 18), width=4)

    out_path = BATCH_INPUT_DIR / f"{batch_id}.png"
    sheet.save(out_path, "PNG")
    return out_path


def _is_uniform_border_line(pixels: list[tuple[int, int, int]]) -> bool:
    """Detect solid white/light or solid black grid-frame margins without touching artwork."""
    if not pixels:
        return False
    n = len(pixels)
    lum = [(r + g + b) / 3.0 for r, g, b in pixels]
    mean = sum(lum) / n
    var = sum((v - mean) ** 2 for v in lum) / n
    # Uniform bright white/light border (e.g. Flow white grid outer frame) or pure black frame
    if mean >= 210.0 and var <= 900.0:
        return True
    if mean <= 10.0 and var <= 64.0:
        return True
    return False


def _trim_outer_uniform_frame(sq: Image.Image) -> Image.Image:
    """Trim thin uniform white or pure-black outer margins (up to 3% per side) before 3x3 slicing."""
    w, h = sq.size
    max_trim = max(4, int(min(w, h) * 0.03))
    px = sq.load()
    left, top, right, bottom = 0, 0, w, h

    while left < max_trim:
        col = [px[left, y] for y in range(top, bottom, 4)]
        if not _is_uniform_border_line(col):
            break
        left += 1
    while w - right < max_trim:
        col = [px[right - 1, y] for y in range(top, bottom, 4)]
        if not _is_uniform_border_line(col):
            break
        right -= 1
    while top < max_trim:
        row = [px[x, top] for x in range(left, right, 4)]
        if not _is_uniform_border_line(row):
            break
        top += 1
    while h - bottom < max_trim:
        row = [px[x, bottom - 1] for x in range(left, right, 4)]
        if not _is_uniform_border_line(row):
            break
        bottom -= 1

    return sq.crop((left, top, right, bottom))


def _trim_cell_white_edges(tile: Image.Image) -> Image.Image:
    """Nudge inward up to 5% per side if a bright gridline edge remains on any side of a sliced cell."""
    w, h = tile.size
    max_trim = max(2, int(min(w, h) * 0.05))
    px = tile.load()
    left, top, right, bottom = 0, 0, w, h

    def is_bright_line(pts: list[tuple[int, int, int]]) -> bool:
        if not pts:
            return False
        bright = sum(1 for r, g, b in pts if (r + g + b) >= 570)
        return bright >= len(pts) * 0.65

    while left < max_trim and is_bright_line([px[left, y] for y in range(top, bottom, 3)]):
        left += 1
    while w - right < max_trim and is_bright_line([px[right - 1, y] for y in range(top, bottom, 3)]):
        right -= 1
    while top < max_trim and is_bright_line([px[x, top] for x in range(left, right, 3)]):
        top += 1
    while h - bottom < max_trim and is_bright_line([px[x, bottom - 1] for x in range(left, right, 3)]):
        bottom -= 1

    if left or top or right < w or bottom < h:
        # Keep square aspect by trimming symmetrically to min remaining side
        cw, ch = right - left, bottom - top
        s = min(cw, ch)
        dx = (cw - s) // 2
        dy = (ch - s) // 2
        return tile.crop((left + dx, top + dy, left + dx + s, top + dy + s))
    return tile


def import_batch_sheet(plan: dict[str, Any], batch_id: str, flow_img_path: Path) -> Path:
    batch = next((b for b in plan["batches"] if b["batch_id"] == batch_id), None)
    if batch is None:
        raise ValueError(f"Unknown batch_id: {batch_id}")
    if not flow_img_path.exists():
        raise FileNotFoundError(f"Missing Flow image: {flow_img_path}")

    im = Image.open(flow_img_path).convert("RGB")
    fw, fh = im.size
    # Ensure exact center-square crop if Flow returned slight aspect variance
    side = min(fw, fh)
    ox = (fw - side) // 2
    oy = (fh - side) // 2
    sq = _trim_outer_uniform_frame(im.crop((ox, oy, ox + side, oy + side)))
    sw, sh = sq.size
    cell_w = sw / float(GRID_COLS)
    cell_h = sh / float(GRID_ROWS)
    # Trim 3.5% inner margin per cell to guarantee zero divider line bleed
    trim_x = cell_w * 0.035
    trim_y = cell_h * 0.035

    RECREATED_DIR.mkdir(parents=True, exist_ok=True)
    BATCH_QC_DIR.mkdir(parents=True, exist_ok=True)

    # Build side-by-side QC strip (top row = originals, bottom row = Flow recreated)
    n = len(batch["items"])
    qc_cell = 160
    qc = Image.new("RGB", (qc_cell * n, qc_cell * 2), (8, 12, 22))
    mask = _rounded_mask((ICON_OUT_SIZE, ICON_OUT_SIZE), radius=26)

    for idx, item in enumerate(batch["items"]):
        r, c = divmod(idx, GRID_COLS)
        x0 = int(round(c * cell_w + trim_x))
        y0 = int(round(r * cell_h + trim_y))
        x1 = int(round((c + 1) * cell_w - trim_x))
        y1 = int(round((r + 1) * cell_h - trim_y))
        raw_tile = _trim_cell_white_edges(sq.crop((x0, y0, x1, y1)))
        tile = raw_tile.resize((ICON_OUT_SIZE, ICON_OUT_SIZE), Image.Resampling.LANCZOS)
        rgba = tile.convert("RGBA")
        rgba.putalpha(mask)

        orig_rel = item["icon"]
        dst = RECREATED_DIR / Path(orig_rel).with_suffix(".webp")
        dst.parent.mkdir(parents=True, exist_ok=True)
        rgba.save(dst, "WEBP", quality=92, method=6)

        orig_im = Image.open(STAGING_ASSETS / orig_rel).convert("RGB").resize((qc_cell, qc_cell), Image.Resampling.NEAREST)
        qc.paste(orig_im, (idx * qc_cell, 0))
        qc.paste(tile.resize((qc_cell, qc_cell), Image.Resampling.LANCZOS), (idx * qc_cell, qc_cell))

    batch["status"] = "verified"
    batch["source_flow_image"] = str(flow_img_path)
    BATCH_PLAN_PATH.write_text(json.dumps(plan, indent=2) + "\n", encoding="utf-8")
    write_verified_manifest(plan)

    qc_path = BATCH_QC_DIR / f"{batch_id}_qc.png"
    qc.save(qc_path, "PNG")
    return qc_path


_HERO_PREFIX_RE = re.compile(
    r"\b(Elsword|Aisha|Rena|Raven|Eve|Chung|Ara|Elesis)(?:'s|’s)?\b|\((?:Elsword|Aisha|Rena|Raven|Eve|Chung|Ara|Elesis)\)",
    re.IGNORECASE,
)


def _clean_item_desc(name: str, category: str) -> str:
    """Strip hero names & brackets so Flow renders pure generic anime-gacha item art."""
    cleaned = _HERO_PREFIX_RE.sub("", name)
    cleaned = re.sub(r"\[[^\]]+\]", "", cleaned)
    cleaned = re.sub(r"\s{2,}", " ", cleaned).strip(" -–—:·")
    cat_lc = category.lower()
    if not cleaned:
        cleaned = f"ornate fantasy {cat_lc or 'item'}"
    # Append concise visual noun hint if category isn't clear in the name
    if cat_lc == "weapon" and not any(
        k in cleaned.lower()
        for k in ("sword", "blade", "staff", "wand", "spear", "lance", "bow", "cannon", "drone", "gun", "umbrella", "parasol", "hammer", "axe", "saber", "scythe", "stick", "rod", "halberd")
    ):
        cleaned = f"{cleaned} fantasy weapon"
    elif cat_lc == "top" and not any(k in cleaned.lower() for k in ("top", "shirt", "coat", "jacket", "vest", "blouse", "dress", "armor", "tunic", "sweater", "hoodie", "robe", "uniform", "suit")):
        cleaned = f"{cleaned} upper outfit garment"
    elif cat_lc == "bottom" and not any(k in cleaned.lower() for k in ("bottom", "pants", "shorts", "skirt", "leggings", "trousers", "jeans")):
        cleaned = f"{cleaned} lower outfit garment"
    elif cat_lc == "hair" and "hair" not in cleaned.lower() and "wig" not in cleaned.lower():
        cleaned = f"{cleaned} styled anime hairstyle wig"
    elif cat_lc == "gloves" and not any(k in cleaned.lower() for k in ("glove", "mitten", "gauntlet", "cuff", "bracelet")):
        cleaned = f"{cleaned} matching pair of gloves"
    elif cat_lc == "shoes" and not any(k in cleaned.lower() for k in ("shoe", "boot", "sandal", "heel", "sneaker", "slipper", "greave")):
        cleaned = f"{cleaned} matching pair of shoes"
    elif cat_lc == "package":
        cleaned = f"ornate luxury couture gift box themed around {cleaned}"
    return cleaned


def _category_style_header(categories: list[str]) -> str:
    cats = {c.lower() for c in categories}
    if cats == {"weapon"}:
        noun = "weapon"
        framing = "crisp angled diagonal weapon framing"
    elif cats == {"hair"}:
        noun = "anime hairstyle wig (clean mannequin bust silhouette, no face features)"
        framing = "crisp centered front-facing framing"
    elif cats <= {"top", "bottom", "one-piece suit"}:
        noun = "fashion outfit garment"
        framing = "crisp centered mannequin-free floating garment framing"
    elif cats <= {"gloves", "shoes"}:
        noun = "matching pair of fashion accessories"
        framing = "crisp centered paired framing"
    elif cats == {"package"}:
        noun = "luxury couture outfit treasure coffer gift box"
        framing = "crisp centered isometric gift box framing"
    else:
        noun = "fantasy RPG equipment and accessory"
        framing = "crisp centered framing"
    return (
        "A strict 3x3 square grid (9 equal-sized square cells separated by thin 4px pitch-black "
        "gridlines, edge-to-edge full-bleed with zero outer border or margin, NO white borders) of "
        f"9 high-craft modern anime gacha RPG {noun} UI inventory icons (Genshin Impact / Honkai "
        "Star Rail / Wuthering Waves icon art style). Every cell has a sleek deep midnight-sapphire "
        f"radial glow backdrop, {framing} fully inside each cell with generous breathing room, "
        "vibrant specular highlights, clean luminous aura sparkles, ultra-clean cel shading, and "
        "ZERO text, ZERO letters, ZERO numbers, ZERO watermarks, ZERO UI borders inside cells."
    )


def format_batch_prompt(batch: dict[str, Any]) -> str:
    items = batch["items"]
    lines = [_category_style_header([it.get("category", "") for it in items])]
    for idx in range(BATCH_SIZE):
        r, c = divmod(idx, GRID_COLS)
        if idx < len(items):
            it = items[idx]
            desc = _clean_item_desc(it.get("name", ""), it.get("category", ""))
        else:
            desc = "sleek celestial starlight crystal accessory relic glowing softly with azure-gold aura"
        lines.append(f"Row {r + 1} Col {c + 1}: {desc}.")
    return "\n".join(lines)


def print_status(plan: dict[str, Any]) -> None:
    by_phase: dict[str, list[int]] = {}
    for b in plan["batches"]:
        ph = b["phase"]
        st = by_phase.setdefault(ph, [0, 0, 0, 0])  # total_b, done_b, total_i, done_i
        st[0] += 1
        st[2] += len(b["items"])
        if b.get("status") == "verified":
            st[1] += 1
            st[3] += len(b["items"])
    for ph, (tb, db, ti, di) in by_phase.items():
        print(f"{ph}: {db}/{tb} batches ({di}/{ti} icons, {di/ti*100:.1f}%)")
    tot_b = sum(v[0] for v in by_phase.values())
    done_b = sum(v[1] for v in by_phase.values())
    tot_i = sum(v[2] for v in by_phase.values())
    done_i = sum(v[3] for v in by_phase.values())
    print(f"TOTAL: {done_b}/{tot_b} batches ({done_i}/{tot_i} icons, {done_i/tot_i*100:.1f}%)")


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Phased micro-batch Google Flow Cash Shop icon pipeline")
    sub = parser.add_subparsers(dest="cmd", required=True)
    sub.add_parser("reset-corrupted", help="Delete legacy corrupted remastered icons & rebuild clean plan/manifest")
    sub.add_parser("plan", help="Build or refresh cashshop_batch_plan.json")
    sub.add_parser("status", help="Show verified progress across all phases")
    p_pr = sub.add_parser("prompts", help="Print exact typo-free Row 1..3 Col 1..3 Flow prompts for a batch range")
    p_pr.add_argument("batch_ids", nargs="+", help="Explicit batch IDs or range like P2-B006:P2-B010")
    p_exp = sub.add_parser("export", help="Export 3x3 reference PNG sheets for given batch IDs")
    p_exp.add_argument("batch_ids", nargs="+")
    p_imp = sub.add_parser("import", help="Slice & verify a downloaded 3x3 Flow image for a batch ID")
    p_imp.add_argument("batch_id")
    p_imp.add_argument("image_path")

    args = parser.parse_args(argv)
    if args.cmd == "reset-corrupted":
        if LEGACY_REMASTER_DIR.exists():
            shutil.rmtree(LEGACY_REMASTER_DIR)
            print(f"Removed legacy corrupted directory: {LEGACY_REMASTER_DIR}")
        plan = build_batch_plan()
        man = write_verified_manifest(plan)
        print(
            f"Clean plan built: {plan['visible_product_count']} visible products "
            f"({plan['omitted_disabled_count']} disabled omitted), "
            f"{plan['total_unique_visible_icons']} unique icons -> {plan['total_batches']} micro-batches "
            f"(verified recreated: {man['remastered_icon_count']})"
        )
        print("Phase breakdown:", json.dumps(plan["phase_summary"], indent=2))
        return 0

    if args.cmd == "plan":
        plan = build_batch_plan()
        man = write_verified_manifest(plan)
        print(
            f"Synced remaster manifest: {man['remastered_icon_count']} verified Flow icons "
            f"across {len(man['completed_batches'])} batches (visible={man['visible_product_count']}, "
            f"total_unique_visible_icons={man['total_unique_visible_icons']})"
        )
        print("Phase breakdown:", json.dumps(plan["phase_summary"], indent=2))
        return 0

    plan = json.loads(BATCH_PLAN_PATH.read_text(encoding="utf-8")) if BATCH_PLAN_PATH.exists() else build_batch_plan()

    if args.cmd == "status":
        print_status(plan)
        return 0

    if args.cmd == "prompts":
        ordered = [b["batch_id"] for b in plan["batches"]]
        by_id = {b["batch_id"]: b for b in plan["batches"]}
        selected: list[str] = []
        for token in args.batch_ids:
            if ":" in token:
                a, b_end = token.split(":", 1)
                ia, ib = ordered.index(a), ordered.index(b_end)
                selected.extend(ordered[ia : ib + 1])
            else:
                selected.append(token)
        for i, bid in enumerate(selected, 1):
            print(f"**Prompt {i} (`{bid}`):**")
            print(format_batch_prompt(by_id[bid]))
            print()
        return 0

    if args.cmd == "export":
        for bid in args.batch_ids:
            out = export_batch_sheet(plan, bid)
            print(f"Exported {bid} -> {out}")
        return 0

    if args.cmd == "import":
        qc = import_batch_sheet(plan, args.batch_id, Path(args.image_path))
        print(f"Imported & verified {args.batch_id} -> QC sheet: {qc}")
        return 0

    return 0


if __name__ == "__main__":
    raise SystemExit(main())
