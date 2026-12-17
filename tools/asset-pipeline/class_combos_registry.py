"""Single Source of Truth for Verified 1st/2nd-Job Class-Specific Combos (8 Iconic Classes: 5 PvP + 3 Town Showcase).

Every entry maps a 2nd-job class (`secondClassId`) and WASM combo slot key to an
empirically verified 1st/2nd-job `Motion_<hero>_<class>.x` KOM animation clip.

Supported WASM combo slot keys (24 total, extending the 14 base slots):
  Ground Z:  ComboZ1, ComboZ2, ComboZ3, ComboZ4, ComboZ4a (ZZZX), ComboZ5 (ZZZZZ / ZZZXZ),
             ComboZX (ZX / ZZX), ComboZXX (ZXX / ZZXX), ComboZXXX (ZXXX / ZZXXX)
  Ground X:  ComboX1, ComboX2, ComboX3, ComboX3a (XXZ), ComboX4 (XXXX / XXZZ),
             ComboXZ (XZ), ComboXZZ (XZZ), ComboXZZZ (XZZZ)
  Dash:      DashComboZ1, DashComboZ2, DashComboZ3, DashAttackX, DashAttackX2, DashAttackX3
  Air/Jump:  JumpAttackZ, JumpAttackZ2, JumpAttackX, JumpAttackX2
"""
from __future__ import annotations

from typing import Any

# Each entry:
#   slot: WASM CombatAction key
#   motion: verified KOM Motion_<hero>_<class>.x file
#   clips: list of exact KAC / XAnimSet clip names in that file
#   name: human-readable class combo label shown on HUD
#   next_z: optional override for next Z action key (or None to keep default)
#   next_x: optional override for next X action key (or None to keep default)
CLASS_COMBO_OVERRIDES: dict[str, dict[str, Any]] = {
    # ------------------------------------------------------------------
    # ELSWORD (Lord Knight)
    # ------------------------------------------------------------------
    "lord_knight": {
        "hero": "elsword",
        "combos": [
            {"slot": "ComboZ4", "motion": "motion_elsword_lk.x", "clips": ["LK_ComboZ4Front"], "name": "LK · Heavy Front Slash"},
            {"slot": "ComboX3", "motion": "motion_elsword_lk.x", "clips": ["LK_ComboX3"], "name": "LK · Great Sword Cleave", "next_x": "ComboX4"},
            {"slot": "ComboX4", "motion": "motion_elsword_lk.x", "clips": ["LK_ComboX4"], "name": "LK · Crushing Finisher"},
            {"slot": "DashComboZ2", "motion": "motion_elsword_sk.x", "clips": ["Knight_DashComboZ3a"], "name": "LK · Dash Shoulder Thrust", "next_z": "DashComboZ3"},
            {"slot": "DashComboZ3", "motion": "motion_elsword_lk.x", "clips": ["LK_ComboZ4Front"], "name": "LK · Dash Knight Breaker"},
            {"slot": "JumpAttackX", "motion": "motion_elsword_sk.x", "clips": ["Knight_DashJumpComboX3"], "name": "LK · Aerial Greatsword Slam"},
        ],
    },

    # ------------------------------------------------------------------
    # AISHA (Elemental Master — Town & Free-Roam Showcase)
    # ------------------------------------------------------------------
    "elemental_master": {
        "hero": "aisha",
        "combos": [
            {"slot": "ComboX1", "motion": "motion_arme.x", "clips": ["ComboX1"], "name": "EM · Arcane Bolt", "next_x": "ComboX2", "next_z": "ComboXZ"},
            {"slot": "ComboX2", "motion": "motion_arme_em.x", "clips": ["EM_Combo_X2F"], "name": "EM · Elemental Surge", "next_x": "ComboX3", "next_z": "ComboX3a"},
            {"slot": "ComboX3", "motion": "motion_arme_hm.x", "clips": ["HM_ComboX3"], "name": "EM · Double Fireball", "next_x": "ComboX4"},
            {"slot": "ComboX3a", "motion": "motion_arme_hm.x", "clips": ["ComboXXDownX"], "name": "EM · Lightning Drop", "next_x": "ComboX4"},
            {"slot": "ComboX4", "motion": "motion_arme_hm.x", "clips": ["ComboXXDownXX"], "name": "EM · Elemental Eruption"},
            {"slot": "ComboXZ", "motion": "motion_arme_em.x", "clips": ["EM_Combo_Xz"], "name": "EM · Ice Crystal Swing", "next_z": "ComboXZZ"},
            {"slot": "ComboXZZ", "motion": "motion_arme_em.x", "clips": ["EM_Combo_Xzz"], "name": "EM · Elemental Discharge"},
        ],
    },

    # ------------------------------------------------------------------
    # RENA (Wind Sneaker)
    # ------------------------------------------------------------------
    "wind_sneaker": {
        "hero": "rena",
        "combos": [
            {"slot": "ComboZ3", "motion": "motion_lire_ws.x", "clips": ["LWS_ComboZ3Front"], "name": "WS · Wind High Kick", "next_z": "ComboZ4", "next_x": "ComboZ4a"},
            {"slot": "ComboZ4", "motion": "motion_lire_ws.x", "clips": ["LWS_ComboZ4Front"], "name": "WS · Spinning Cyclone Kick", "next_z": "ComboZ5"},
            {"slot": "ComboZ5", "motion": "motion_lire_ws.x", "clips": ["LWS_ComboZ5Front", "LWS_ComboZ5Front_Landing"], "name": "WS · Nature's Dive Finisher"},
            {"slot": "DashAttackX", "motion": "motion_lire_ws.x", "clips": ["LWS_DashComboX2"], "name": "WS · Sliding Gale Kick", "next_x": "DashAttackX2"},
            {"slot": "DashAttackX2", "motion": "motion_lire_ws.x", "clips": ["LWS_DashComboX3"], "name": "WS · Tornado Somersault"},
            {"slot": "JumpAttackZ", "motion": "motion_lire_cr.x", "clips": ["CR_DashJumpComboZ1"], "name": "WS · Air Axe Kick", "next_z": "JumpAttackZ2"},
            {"slot": "JumpAttackZ2", "motion": "motion_lire_cr.x", "clips": ["CR_DashJumpComboZ2", "CR_DashJumpComboZ3"], "name": "WS · Aerial Triple Kick"},
        ],
    },
    # ------------------------------------------------------------------
    # RAVEN (Blade Master)
    # ------------------------------------------------------------------
    "blade_master": {
        "hero": "raven",
        "combos": [
            {"slot": "ComboZ4", "motion": "motion_raven_st.x", "clips": ["ST_ComboZ4Up"], "name": "BM · Sonic Blade Upper", "next_x": "ComboZ4a"},
            {"slot": "ComboZ4a", "motion": "motion_raven_bm.x", "clips": ["RBM_COMBO_ZZZX"], "name": "BM · Cross-Through Slash", "next_z": "ComboZ5"},
            {"slot": "ComboZ5", "motion": "motion_raven_bm.x", "clips": ["RBM_COMBO_ZZZXZ", "RBM_COMBO_ZZZX_EXPLOSION"], "name": "BM · Crimson Flash Finisher"},
            {"slot": "ComboX1", "motion": "motion_raven.x", "clips": ["ComboX1"], "name": "BM · Nasod Draw", "next_x": "ComboX2", "next_z": "ComboXZ"},
            {"slot": "ComboX3", "motion": "motion_raven_st.x", "clips": ["ST_ComboX3a"], "name": "BM · Flashing Blade 3", "next_x": "ComboX4"},
            {"slot": "ComboX4", "motion": "motion_raven_st.x", "clips": ["ST_ComboX4a", "ST_ComboX5a"], "name": "BM · Thousand Blade Finisher"},
            {"slot": "ComboXZ", "motion": "motion_raven_bm.x", "clips": ["RBM_COMBO_XZ"], "name": "BM · Quick Draw Slash", "next_z": "ComboXZZ"},
            {"slot": "ComboXZZ", "motion": "motion_raven_bm.x", "clips": ["RBM_COMBO_XZZ"], "name": "BM · Twin Blade Flurry", "next_z": "ComboXZZZ"},
            {"slot": "ComboXZZZ", "motion": "motion_raven_bm.x", "clips": ["RBM_COMBO_XZZZ"], "name": "BM · Sonic Cutter Finisher"},
            {"slot": "DashComboZ2", "motion": "motion_raven_st.x", "clips": ["ST_DashComboZ3"], "name": "BM · Shadow Pierce Dash"},
        ],
    },
    # ------------------------------------------------------------------
    # EVE (Code: Nemesis — Town & Free-Roam Showcase)
    # ------------------------------------------------------------------
    "code_nemesis": {
        "hero": "eve",
        "combos": [
            {"slot": "ComboZ4", "motion": "motion_eve_eg.x", "clips": ["EG_ComboZ4Down"], "name": "CN · Nasod Spear Impale", "next_z": "ComboZ5"},
            {"slot": "ComboZ5", "motion": "motion_eve_eg.x", "clips": ["EG_ComboZ5Down"], "name": "CN · Spear Storm Finisher"},
            {"slot": "ComboX1", "motion": "motion_eve.x", "clips": ["ComboX1"], "name": "CN · Electron Shot", "next_x": "ComboX2", "next_z": "ComboXZ"},
            {"slot": "ComboXZ", "motion": "motion_eve_ns.x", "clips": ["NS_ComboXRZ1"], "name": "CN · Throne Spear 1", "next_z": "ComboXZZ"},
            {"slot": "ComboXZZ", "motion": "motion_eve_ns.x", "clips": ["NS_ComboXRZ2"], "name": "CN · Throne Spear 2", "next_z": "ComboXZZZ"},
            {"slot": "ComboXZZZ", "motion": "motion_eve_ns.x", "clips": ["NS_ComboXRZ3"], "name": "CN · Queen's Spear Finisher"},
            {"slot": "DashComboZ1", "motion": "motion_eve_eg.x", "clips": ["EG_DashComboZ2"], "name": "CN · Nasod Blade Dash", "next_z": "DashComboZ2", "next_x": "DashComboZ3"},
            {"slot": "DashComboZ2", "motion": "motion_eve_eg.x", "clips": ["EG_DashComboZ3"], "name": "CN · Spear Sweep Dash", "next_x": "DashComboZ3"},
            {"slot": "DashComboZ3", "motion": "motion_eve_ns.x", "clips": ["NS_DashComboZX", "NS_DashComboZXX"], "name": "CN · Nemesis Spear Burst"},
            {"slot": "DashAttackX", "motion": "motion_eve_eg.x", "clips": ["EG_DashComboXa"], "name": "CN · Black Hole Dash Orb"},
        ],
    },
    # ------------------------------------------------------------------
    # CHUNG (Iron Paladin — Town & Free-Roam Showcase)
    # ------------------------------------------------------------------
    "iron_paladin": {
        "hero": "chung",
        "combos": [
            {"slot": "ComboZ2", "motion": "motion_chung.x", "clips": ["ComboZ2"], "name": "IP · Destroyer Swing 2", "next_z": "ComboZ3", "next_x": "ComboZX"},
            {"slot": "ComboZX", "motion": "motion_chung_cfg.x", "clips": ["CFG_COMBO_ZZX"], "name": "IP · Guard Cannon Smash"},
            {"slot": "DashComboZ1", "motion": "motion_chung_cfg.x", "clips": ["CFG_COMBO_DASH_ZZ"], "name": "IP · Heavy Charge Swing", "next_z": "DashComboZ2"},
            {"slot": "DashComboZ2", "motion": "motion_chung_cfg.x", "clips": ["CFG_COMBO_DASH_ZZZ"], "name": "IP · Paladin Quake Smash"},
            {"slot": "DashAttackX", "motion": "motion_chung_cip.x", "clips": ["CIP_COMBO_DASH_XX"], "name": "IP · Iron Ram 1", "next_x": "DashAttackX2"},
            {"slot": "DashAttackX2", "motion": "motion_chung_cip.x", "clips": ["CIP_COMBO_DASH_XXX"], "name": "IP · Iron Ram 2", "next_x": "DashAttackX3"},
            {"slot": "DashAttackX3", "motion": "motion_chung_cip.x", "clips": ["CIP_COMBO_DASH_XXXX"], "name": "IP · Iron Paladin Finisher"},
            {"slot": "JumpAttackZ", "motion": "motion_chung_cip.x", "clips": ["CIP_COMBO_powerlandingZ", "CIP_COMBO_powerlandingZZ"], "name": "IP · Quake Power Landing"},
            {"slot": "JumpAttackX", "motion": "motion_chung_cfg.x", "clips": ["CFG_COMBO_DASHJUMP_ZX", "CFG_COMBO_DASHJUMP_ZXX", "CFG_COMBO_DASHJUMP_ZXXLanding"], "name": "IP · Aerial Cannon Slam"},
        ],
    },
    # ------------------------------------------------------------------
    # ARA (Sakra Devanam)
    # ------------------------------------------------------------------
    "sakra_devanam": {
        "hero": "ara",
        "combos": [
            {"slot": "ComboZ2", "motion": "motion_ara.x", "clips": ["ComboZ2"], "name": "SD · Spear Sweep 2", "next_z": "ComboZ3", "next_x": "ComboZX"},
            {"slot": "ComboZX", "motion": "motion_ara_lh.x", "clips": ["ALH_ComboZZXX", "ALH_ComboZZXX_Landing"], "name": "SD · Dragon Spear Vault"},
            {"slot": "DashComboZ2", "motion": "motion_ara_lh.x", "clips": ["ALH_Dash_Combo_ZZ"], "name": "SD · Piercing Spear Dash"},
            {"slot": "JumpAttackZ", "motion": "motion_ara_sd.x", "clips": ["ASD_Double_Jump_Front_Combo_Z"], "name": "SD · Lotus Air Spin", "next_z": "JumpAttackZ2", "next_x": "JumpAttackX2"},
            {"slot": "JumpAttackZ2", "motion": "motion_ara_lh.x", "clips": ["ALH_Jump_Attack_ZZ"], "name": "SD · Aerial Spear Thrust"},
            {"slot": "JumpAttackX", "motion": "motion_ara_sd.x", "clips": ["ASD_Dashjump_Combo_ZX"], "name": "SD · Aerial Dragon Dive", "next_x": "JumpAttackX2"},
            {"slot": "JumpAttackX2", "motion": "motion_ara_sd.x", "clips": ["ASD_Dashjump_Combo_ZupX"], "name": "SD · Sakra Sky Smash"},
        ],
    },

    # ------------------------------------------------------------------
    # ELESIS (Blazing Heart)
    # ------------------------------------------------------------------
    "blazing_heart": {
        "hero": "elesis",
        "combos": [
            {"slot": "ComboX1", "motion": "motion_el.x", "clips": ["ComboX1"], "name": "BH · Flame Slash 1", "next_x": "ComboX2", "next_z": "ComboXZ"},
            {"slot": "ComboXZ", "motion": "motion_el_bh.x", "clips": ["Combo_XZ"], "name": "BH · Blazing Waltz 1", "next_z": "ComboXZZ"},
            {"slot": "ComboXZZ", "motion": "motion_el_bh.x", "clips": ["Combo_XZZ"], "name": "BH · Blazing Waltz 2", "next_z": "ComboXZZZ"},
            {"slot": "ComboXZZZ", "motion": "motion_el_bh.x", "clips": ["Combo_XZZZ"], "name": "BH · Crimson Lotus Finisher"},
            {"slot": "DashComboZ2", "motion": "motion_el_pk.x", "clips": ["SPK_Dash_Combo_ZZZ"], "name": "BH · Pyro Dash Flurry", "next_x": "DashComboZ3"},
            {"slot": "DashComboZ3", "motion": "motion_el_pk.x", "clips": ["SPK_Dash_Combo_ZX"], "name": "BH · Flame Dash Eruption"},
            {"slot": "DashAttackX", "motion": "motion_el_bh.x", "clips": ["SBH_Dash_Combo_X"], "name": "BH · Fireball Dash 1", "next_x": "DashAttackX2"},
            {"slot": "DashAttackX2", "motion": "motion_el_bh.x", "clips": ["SBH_Dash_Combo_XX"], "name": "BH · Fireball Dash 2", "next_x": "DashAttackX3"},
            {"slot": "DashAttackX3", "motion": "motion_el_bh.x", "clips": ["SBH_Dash_Combo_XXX", "SBH_Dash_Combo_XXXZ"], "name": "BH · Blazing Heart Finisher"},
            {"slot": "JumpAttackX", "motion": "motion_el_pk.x", "clips": ["SPK_DashJumpComboXZ"], "name": "BH · Aerial Fireball Dive"},
        ],
    },
}
