"""Competitive PvP Skill Scope Reduction & Curated 10-Skill Package Policy.

Single source of truth governing which Elsword active skills are exported into
`field_<hero>.glb` and `skill_tree_manifest.json` for HEAV3NS Competitive PvP.

Objective Curation Rules (Zero Arbitrary Cuts):
  1. Fixed 10-Skill Competitive Package per Fighter (5 heroes × 1 iconic PvP class = 50 unique skills):
       - Slots 0..7: Balanced Lv.65 PvP Default Deck (`A S D C / Q W E R`)
       - Slots 8..9: 2 Tactical Matchup Swaps in the `K` Skill Deck
       - Active Roster: Lord Knight, Wind Sneaker, Blade Master, Sakra Devanam, Blazing Heart.
  2. HARD BAN — Zero 300 MP Full-Screen PvE Boss-Clear Room-Wipers:
       Strict PvP ceiling: `mp_cost <= 250` across all 5 classes.
  3. HARD BAN — Zero A/B Twin-Node Clones (23 duplicate families collapsed to 1):
       Keeps only the single most skill-expressive PvP variant per family.
  4. HARD BAN — Zero Passive Aura-Stacking, Stealth, Mana-Burn, or Stall Cheese:
       Removes Power/Wisdom/Tolerance/Blessed/Success/Destruction/Acceleration
       Auras, Mana Shield, Meditation, Cloaking, Mana Conversion, Mana Steal,
       Vitality/Energy Drain, Wonder Wall, Atomic Shield, Guard, Block,
       Counter Attack, Airelinna, Tactical Field, Steel Body, Life/Mana Swap.
"""
from __future__ import annotations

CURATION_POLICY_ID = "pvp-curated-10-per-class"
MAX_PVP_MP_COST = 250

# Heroes & 2nd-job classes playable in Town / Free-Roam / Fashion / Skill Preview,
# but strictly blocked from PvP Matchmaking & PvP Arena Stages until combat rework lands.
PVP_RESTRICTED_HERO_IDS: frozenset[str] = frozenset({"aisha", "chung", "eve"})
PVP_RESTRICTED_CLASS_IDS: frozenset[str] = frozenset({
    "elemental_master",
    "iron_paladin",
    "code_nemesis",
})
PVP_RESTRICTION_REASON = (
    "PvP Arena is disabled for this character (Town & Free-Roam Showcase only). "
    "Switch to Elsword, Rena, Raven, Ara, or Elesis in Lobby to enter PvP."
)

# Exact 10 curated skills per 2nd-job class (8 iconic heroes × 1 class = 80 unique skills):
#   index 0..7 = default_equipped (A, S, D, C, Q, W, E, R)
#   index 8..9 = tactical matchup swaps
CURATED_PVP_CLASS_PACKAGES: dict[str, list[int]] = {
    # ── Elsword (Lord Knight) — PvP Eligible ─────────────────────────────────
    "lord_knight": [
        1212, 1211, 1004, 1005,  # A: Rolling Smash, S: Sonic Blade, D: Spiral Blast, C: Armageddon Blade
        1205, 1209, 1007, 1008,  # Q: Roll, W: Armor Break, E: Windmill, R: Sandstorm
        1213, 1208,              # Swaps: Impact Smash, Air Slash
    ],
    # ── Aisha (Elemental Master) — Town & Free-Roam Only (PvP Disabled) ──────
    "elemental_master": [
        2200, 2206, 2001, 2004,  # A: Chain Fireball, S: Icicle Wave, D: Lightning Bolt, C: Magic Missile
        2202, 2201, 2207, 2006,  # Q: Teleport, W: Binding Circle, E: Cyclone, R: Chain Lightning
        2209, 2211,              # Swaps: Chain Burst, Water Cannon
    ],
    # ── Rena (Wind Sneaker) — PvP Eligible ───────────────────────────────────
    "wind_sneaker": [
        3207, 3206, 3004, 3005,  # A: Low Kick, S: Spinning Kick, D: Crescent Kick, C: Dive Kick Bombing
        3203, 3210, 3007, 3211,  # Q: Reflective Kick, W: Slide Double Kick, E: Sharp Fall, R: Assault Impact
        3208, 3212,              # Swaps: Middle Kick, Back Kick
    ],
    # ── Raven (Blade Master) — PvP Eligible ──────────────────────────────────
    "blade_master": [
        4209, 4207, 4005, 4007,  # A: Finishing Slash, S: Berserker Blade, D: Shockwave - Cutter, C: Flying Impact
        4205, 4211, 4009, 4000,  # Q: Shadow Step, W: Wolf Fang, E: Giga Drive - Seismic Tremor, R: Power Assault
        4208, 4210,              # Swaps: Cut Tendon, Sonic Slash
    ],
    # ── Eve (Code: Nemesis) — Town & Free-Roam Only (PvP Disabled) ───────────
    "code_nemesis": [
        5213, 5208, 5004, 5007,  # A: Spear Burst, S: Hornet Sting - Explosion, D: Explosion Impact, C: Iron Scraps
        5207, 5206, 5211, 5009,  # Q: Photon Flash, W: Tesla Shock, E: Atomic Blaster - Plasma Gun, R: Assault Spear - Judgement
        5204, 5000,              # Swaps: Mega Electron Ball, Illusion Stinger
    ],
    # ── Chung (Iron Paladin) — Town & Free-Roam Only (PvP Disabled) ──────────
    "iron_paladin": [
        6208, 6206, 6005, 6010,  # A: Leap Attack, S: Steel Edge, D: Pandemonium - Chaos, C: Land Demolisher - Earthquake
        6209, 6211, 6008, 6000,  # Q: Sudden Burster, W: Burst Wolf, E: Iron Howling, R: Lunatic Blow
        6210, 6001,              # Swaps: Artillery Nova, Scare Chase
    ],
    # ── Ara (Sakra Devanam) — PvP Eligible ───────────────────────────────────
    "sakra_devanam": [
        7208, 7210, 7004, 7006,  # A: Tiger 1 Rock Smash, S: Dragon 3 Eight Trigram Palm, D: Dragon 4 Moonlight Slash, C: Fierce Tiger Strike
        7209, 7212, 7005, 7007,  # Q: Counter Switch, W: Tiger 4 Raging Wave, E: Matchless Truth, R: Flying Kite
        7213, 7000,              # Swaps: Tiger 3 Earth Axis, Dragon 2 Pulling Thrust
    ],
    # ── Elesis (Blazing Heart) — PvP Eligible ────────────────────────────────
    "blazing_heart": [
        8841, 8842, 8843, 8848,  # A: Sword Eruption, S: Scaldic Sword, D: Burst Wave, C: Infernal Blade
        8809, 8846, 8847, 8844,  # Q: Dodge & Slash, W: Big Burst, E: Burst Rising, R: Sword Fire
        8849, 8807,              # Swaps: Leap Crash, Mega Burster
    ],
}

# Competitive PvP MP Normalization Overrides (enforcing hard <= 250 MP cap!)
# Armageddon Blade (1005) is a melee blade-extension stance (parity with Sword of Victory @ 250 MP).
PVP_MP_OVERRIDES: dict[int, int] = {
    1005: 250,
}

# Explicitly banned skill families audited & removed for Competitive PvP balance
BANNED_PVP_CATEGORIES: dict[str, list[int]] = {
    "pve_screen_wipe_nukes": [
        1003, 1006, 1011, 1015,
        2002, 2003, 2005, 2007, 2011, 2013, 2017,
        3002, 3006, 3013, 3018, 3019,
        4002, 4003, 4006, 4011, 4013, 4020,
        5002, 5003, 5005, 5006, 5011, 5012, 5013, 5020, 5024,
        6002, 6003, 6004, 6007, 6011, 6013, 6018, 6019,
        7003,
        8828, 8845,
    ],
    "ab_variant_clones": [
        1010, 2015, 2217, 2020, 3008, 3009, 3218, 3017,
        4004, 4008, 4213, 4016, 4022, 5209, 5212, 5216,
        5017, 6006, 6009, 6222, 6021, 6022,
    ],
    "pvp_stall_aura_cheese": [
        200, 201, 202, 203, 204, 205, 206,
        1202, 1203, 1207, 1218,
        2203, 2208, 2212, 2215, 2218, 2219, 2220, 2222,
        3209,
        5202, 5203, 5210, 5008, 5023,
        6207, 6224,
        7206, 7215, 7217,
        8810,
    ],
}

CURATED_PVP_SKILL_IDS: set[int] = {
    sid for pkg in CURATED_PVP_CLASS_PACKAGES.values() for sid in pkg
}

BANNED_PVP_SKILL_IDS: set[int] = {
    sid for ids in BANNED_PVP_CATEGORIES.values() for sid in ids
}

# Self-check invariants at import time (fail-fast if a curated list violates policy!)
assert len(CURATED_PVP_CLASS_PACKAGES) == 8, f"Expected 8 iconic classes (1 per hero), got {len(CURATED_PVP_CLASS_PACKAGES)}"
for _cls_id, _pkg in CURATED_PVP_CLASS_PACKAGES.items():
    assert len(_pkg) == 10, f"Class {_cls_id} must have exactly 10 curated skills (got {len(_pkg)})"
    assert len(set(_pkg)) == 10, f"Class {_cls_id} contains duplicate skill IDs!"
    _overlap = set(_pkg) & BANNED_PVP_SKILL_IDS
    assert not _overlap, f"Class {_cls_id} contains banned PvP skill(s): {_overlap}"
