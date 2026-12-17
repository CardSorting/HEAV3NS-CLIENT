"""Single Source of Truth for Verified 1st/2nd-Job Class-Specific Combos (All 22 Classes).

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
    # ELSWORD (Lord Knight, Rune Slayer, Infinity Sword)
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
    "rune_slayer": {
        "hero": "elsword",
        "combos": [
            {"slot": "ComboX2", "motion": "motion_elsword_rs.x", "clips": ["RS_ComboX2a"], "name": "RS · Rune Cast Slash", "next_x": "ComboX3", "next_z": "ComboX3a"},
            {"slot": "ComboX3", "motion": "motion_elsword_rs.x", "clips": ["RS_ComboX3a"], "name": "RS · Triple Rune Burst"},
            {"slot": "DashComboZ2", "motion": "motion_elsword_mk.x", "clips": ["Knight_DashComboZ3"], "name": "RS · Flame Dash Cut", "next_z": "DashComboZ3"},
            {"slot": "DashComboZ3", "motion": "motion_elsword_mk.x", "clips": ["MagicKnight_DashComboZ3a"], "name": "RS · Rune Dash Explosion"},
            {"slot": "JumpAttackX", "motion": "motion_elsword_mk.x", "clips": ["MagicKnight_DashJumpComboX2"], "name": "RS · Air Fireball Slash", "next_x": "JumpAttackX2"},
            {"slot": "JumpAttackX2", "motion": "motion_elsword_rs.x", "clips": ["RS_DashJumpComboXa1", "RS_DashJumpComboXa2"], "name": "RS · Aerial Twin Runes"},
        ],
    },
    "infinity_sword": {
        "hero": "elsword",
        "combos": [
            {"slot": "ComboZ3", "motion": "motion_elsword_tk.x", "clips": ["ESSI_COMBO_ETK_ZZZ"], "name": "IS · Conwell Dual Slash", "next_z": "ComboZ4", "next_x": "ComboZ4a"},
            {"slot": "ComboZ4", "motion": "motion_elsword_tk.x", "clips": ["ESSI_COMBO_ETK_ZZZZ"], "name": "IS · Twin Blade Flurry", "next_z": "ComboZ5"},
            {"slot": "ComboZ5", "motion": "motion_elsword_tk.x", "clips": ["ESSI_COMBO_ETK_ZZZZZ"], "name": "IS · Infinity Cross Finisher"},
            {"slot": "ComboX2", "motion": "motion_elsword_tk.x", "clips": ["ESSI_COMBO_ETK_XX"], "name": "IS · Phantom Sheath Thrust", "next_x": "ComboX3", "next_z": "ComboX3a"},
            {"slot": "ComboX3", "motion": "motion_elsword_tk.x", "clips": ["ESSI_COMBO_ETK_XXX_Loop", "ESSI_COMBO_ETK_XXX_End"], "name": "IS · Conwell Rapid Pierce", "next_z": "ComboX3a"},
            {"slot": "ComboX3a", "motion": "motion_elsword_tk.x", "clips": ["ESSI_COMBO_ETK_XXXZ"], "name": "IS · Phantom Ambush Cut"},
            {"slot": "DashComboZ2", "motion": "motion_elsword_tk.x", "clips": ["ESSI_DASH_COMBO_ETK_ZZ"], "name": "IS · Conwell Dash Ambush"},
            {"slot": "DashAttackX", "motion": "motion_elsword_is.x", "clips": ["EIS_DASH_COMBO_XX"], "name": "IS · Phantom Dash Slash", "next_x": "DashAttackX2"},
            {"slot": "DashAttackX2", "motion": "motion_elsword_is.x", "clips": ["EIS_DASH_COMBO_XXX"], "name": "IS · Infinity Dash Barrage"},
            {"slot": "JumpAttackX", "motion": "motion_elsword_is.x", "clips": ["EIS_DASHJUMP_COMBO_XXX"], "name": "IS · Aerial Conwell Rain"},
        ],
    },

    # ------------------------------------------------------------------
    # AISHA (Elemental Master, Void Princess, Dimension Witch)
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
    "void_princess": {
        "hero": "aisha",
        "combos": [
            {"slot": "ComboZ3", "motion": "motion_arme_vp.x", "clips": ["VP_ComboZ3"], "name": "VP · Angkor Dark Swing", "next_z": "ComboZ4", "next_x": "ComboZ4a"},
            {"slot": "ComboZ4", "motion": "motion_arme_vp.x", "clips": ["VP_ComboZ4"], "name": "VP · Void Hammer Slam"},
            {"slot": "ComboX3", "motion": "motion_arme_dm.x", "clips": ["DM_ComboX4Upa"], "name": "VP · Dark Plasma Launch"},
            {"slot": "DashComboZ2", "motion": "motion_arme_dm.x", "clips": ["DM_DashComboZ3a"], "name": "VP · Dark Orb Dash"},
        ],
    },
    "dimension_witch": {
        "hero": "aisha",
        "combos": [
            {"slot": "ComboZ1", "motion": "motion_arme_bm.x", "clips": ["ABM_ComboZ"], "name": "DW · Magical Rod Strike 1", "next_z": "ComboZ2"},
            {"slot": "ComboZ2", "motion": "motion_arme_bm.x", "clips": ["ABM_ComboZZ"], "name": "DW · Magical Rod Strike 2", "next_z": "ComboZ3"},
            {"slot": "ComboZ3", "motion": "motion_arme_bm.x", "clips": ["ABM_ComboZZZ"], "name": "DW · Star Spin Kick", "next_z": "ComboZ4", "next_x": "ComboZ4a"},
            {"slot": "ComboZ4", "motion": "motion_arme_bm.x", "clips": ["ABM_ComboZZZZ"], "name": "DW · Spatial Rod Smash"},
            {"slot": "ComboX3", "motion": "motion_arme_dw.x", "clips": ["ADW_ComboX3UpX"], "name": "DW · Spatial Warp Orb", "next_x": "ComboX4"},
            {"slot": "ComboX4", "motion": "motion_arme_dw.x", "clips": ["ADW_ComboX3UpX2"], "name": "DW · Dimension Collapse"},
            {"slot": "DashComboZ2", "motion": "motion_arme_bm.x", "clips": ["ABM_DashComboZxx"], "name": "DW · Starlight Dash Launch", "next_x": "DashComboZ3"},
            {"slot": "DashComboZ3", "motion": "motion_arme_bm.x", "clips": ["ABM_DashComboZxxx"], "name": "DW · Spatial Meteor Kick"},
            {"slot": "DashAttackX", "motion": "motion_arme_dw.x", "clips": ["ADW_DashComboXX"], "name": "DW · Warp Star Burst"},
            {"slot": "JumpAttackX", "motion": "motion_arme_bm.x", "clips": ["ABM_DashJumpComboX"], "name": "DW · Aerial Rod Slam"},
        ],
    },

    # ------------------------------------------------------------------
    # RENA (Wind Sneaker, Grand Archer, Night Watcher)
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
    "grand_archer": {
        "hero": "rena",
        "combos": [
            {"slot": "ComboZ3", "motion": "motion_lire_ga.x", "clips": ["LGA_ComboZ3a"], "name": "GA · Spirit Shot Kick", "next_z": "ComboZ4", "next_x": "ComboZ4a"},
            {"slot": "ComboZ4", "motion": "motion_lire_ga.x", "clips": ["LGA_ComboZ5a"], "name": "GA · Freezing Bolt Finisher"},
            {"slot": "ComboX2", "motion": "motion_lire_sr.x", "clips": ["LSR_COMBO_XX"], "name": "GA · Sniping Arrow 2", "next_x": "ComboX3", "next_z": "ComboX3a"},
            {"slot": "ComboX3", "motion": "motion_lire_sr.x", "clips": ["LSR_COMBO_XXX"], "name": "GA · Pierce Arrow Volley", "next_x": "ComboX4"},
            {"slot": "ComboX4", "motion": "motion_lire_sr.x", "clips": ["LSR_COMBO_XXXX"], "name": "GA · Grand Spirit Snipe"},
            {"slot": "ComboX3a", "motion": "motion_lire_ga.x", "clips": ["LGA_Cryotron_Bolt_Attack"], "name": "GA · Cryotron Frost Bolt"},
            {"slot": "DashAttackX", "motion": "motion_lire_sr.x", "clips": ["SR_DashAttackX2"], "name": "GA · Quick-Draw Dash Shot"},
            {"slot": "JumpAttackZ", "motion": "motion_lire_ga.x", "clips": ["LGA_DashJumpAttackZ2"], "name": "GA · Aerial Arrow Kick"},
            {"slot": "JumpAttackX", "motion": "motion_lire_sr.x", "clips": ["SR_DoubleJumpAttackX"], "name": "GA · Aerial Multi-Shot"},
        ],
    },
    "night_watcher": {
        "hero": "rena",
        "combos": [
            {"slot": "ComboZ1", "motion": "motion_lire.x", "clips": ["ComboZ1"], "name": "NW · Erendil Slash 1", "next_z": "ComboZ2", "next_x": "ComboZX"},
            {"slot": "ComboZ3", "motion": "motion_lire_rtr.x", "clips": ["LESI_COMBO_RTR_ZZZ"], "name": "NW · Erendil Crescent Cut", "next_z": "ComboZ4", "next_x": "ComboZ4a"},
            {"slot": "ComboZ4", "motion": "motion_lire_rtr.x", "clips": ["LESI_COMBO_RTR_ZZZZ"], "name": "NW · Erendil Twin Slice", "next_z": "ComboZ5"},
            {"slot": "ComboZ5", "motion": "motion_lire_rtr.x", "clips": ["LESI_COMBO_RTR_ZZZZZ"], "name": "NW · Night Watcher Finisher"},
            {"slot": "ComboZX", "motion": "motion_lire_nw.x", "clips": ["LESI_COMBO_RNW_ZX"], "name": "NW · Twig Trap Slash", "next_x": "ComboZXX"},
            {"slot": "ComboZXX", "motion": "motion_lire_nw.x", "clips": ["LESI_COMBO_RNW_ZXX"], "name": "NW · Exploding Twig Shot", "next_x": "ComboZXXX"},
            {"slot": "ComboZXXX", "motion": "motion_lire_nw.x", "clips": ["LESI_COMBO_RNW_ZXXX"], "name": "NW · Eldrasil Detonation"},
            {"slot": "DashComboZ1", "motion": "motion_lire_nw.x", "clips": ["Quick_Dash_Attack_Z"], "name": "NW · Shadow Dash Cut", "next_z": "DashComboZ2", "next_x": "DashComboZ3"},
            {"slot": "DashComboZ2", "motion": "motion_lire_nw.x", "clips": ["Quick_Dash_Attack_ZZ"], "name": "NW · Erendil Cross Dash", "next_x": "DashComboZ3"},
            {"slot": "DashComboZ3", "motion": "motion_lire_rtr.x", "clips": ["LESI_DASH_COMBO_RTR_ZX"], "name": "NW · Ambush Trap Burst"},
            {"slot": "JumpAttackZ", "motion": "motion_lire_rtr.x", "clips": ["LESI_DASH_JUMP_ATTACK_RTR_Z"], "name": "NW · Aerial Erendil Cut", "next_z": "JumpAttackZ2"},
            {"slot": "JumpAttackZ2", "motion": "motion_lire_rtr.x", "clips": ["LESI_DASH_JUMP_ATTACK_RTR_ZZ"], "name": "NW · Aerial Double Slice"},
        ],
    },

    # ------------------------------------------------------------------
    # RAVEN (Blade Master, Reckless Fist, Veteran Commander)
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
    "reckless_fist": {
        "hero": "raven",
        "combos": [
            {"slot": "ComboZ2", "motion": "motion_raven.x", "clips": ["ComboZ2"], "name": "RF · Blade Swing 2", "next_z": "ComboZ3", "next_x": "ComboZX"},
            {"slot": "ComboZX", "motion": "motion_raven_rf.x", "clips": ["RRF_COMBO_ZZXfrontX"], "name": "RF · Nasod Fist Slam", "next_x": "ComboZXX"},
            {"slot": "ComboZXX", "motion": "motion_raven_rf.x", "clips": ["RRF_COMBO_ZZXfrontXX"], "name": "RF · Volcanic Core Eruption"},
            {"slot": "ComboX3", "motion": "motion_raven_ot.x", "clips": ["OT_ComboX3Front"], "name": "RF · Nasod Spear Drive", "next_x": "ComboX4", "next_z": "ComboX3a"},
            {"slot": "ComboX3a", "motion": "motion_raven_ot.x", "clips": ["OT_ComboX3Down"], "name": "RF · Seismic Claw Smash", "next_x": "ComboX4"},
            {"slot": "ComboX4", "motion": "motion_raven_ot.x", "clips": ["OT_ComboX4Down", "OT_ComboX5Down"], "name": "RF · Overheated Core Blast"},
            {"slot": "JumpAttackZ", "motion": "motion_raven_ot.x", "clips": ["OT_DashJumpComboZ2a", "OT_DashJumpComboZ2aLanding"], "name": "RF · Aerial Claw Slam", "next_z": "JumpAttackZ2"},
            {"slot": "JumpAttackZ2", "motion": "motion_raven_ot.x", "clips": ["OT_DashJumpComboZ3a"], "name": "RF · Ground Shatter Finisher"},
            {"slot": "JumpAttackX", "motion": "motion_raven_rf.x", "clips": ["RRF_DASH_JUMP_COMBO_X"], "name": "RF · Aerial Nasod Dive", "next_x": "JumpAttackX2"},
            {"slot": "JumpAttackX2", "motion": "motion_raven_rf.x", "clips": ["RRF_DASH_JUMP_COMBO_XX", "RRF_DASH_JUMP_COMBO_XX_Landing"], "name": "RF · Reckless Meteor Slam"},
        ],
    },
    "veteran_commander": {
        "hero": "raven",
        "combos": [
            {"slot": "ComboZ4a", "motion": "motion_raven_wt.x", "clips": ["WT_ComboZ3FrontX", "WT_ComboZ3FrontX2"], "name": "VC · Overheat Flame Slash"},
            {"slot": "ComboX1", "motion": "motion_raven_wt.x", "clips": ["WT_ComboX"], "name": "VC · Incendiary Blade 1", "next_x": "ComboX2"},
            {"slot": "ComboX2", "motion": "motion_raven_wt.x", "clips": ["WT_ComboX2"], "name": "VC · Flame Sweep 2", "next_x": "ComboX3", "next_z": "ComboX3a"},
            {"slot": "ComboX3", "motion": "motion_raven_wt.x", "clips": ["WT_ComboX3", "WT_ComboX3_Finish"], "name": "VC · Overheat Ignition Blast"},
            {"slot": "ComboX3a", "motion": "motion_raven_wt.x", "clips": ["WT_ComboZ3BackX", "WT_ComboZ3BackX2"], "name": "VC · Backstep Grenade Cut"},
            {"slot": "DashComboZ2", "motion": "motion_raven_vc.x", "clips": ["VC_DashCombo_ZZZ"], "name": "VC · Crow Dash Rush", "next_z": "DashComboZ3"},
            {"slot": "DashComboZ3", "motion": "motion_raven_vc.x", "clips": ["VC_DashCombo_ZZZZ", "VC_DashCombo_ZZZZ_Over_Finish"], "name": "VC · Overheat Crow Finisher"},
            {"slot": "JumpAttackZ", "motion": "motion_raven_wt.x", "clips": ["WT_DashJumpComboZX", "WT_DashJumpComboZX2"], "name": "VC · Aerial Napalm Drop"},
            {"slot": "JumpAttackX", "motion": "motion_raven_vc.x", "clips": ["VC_DashJump_Combo_XX_Loop", "VC_DashJump_Combo_XX_Finish"], "name": "VC · Aerial Crow Barrage"},
        ],
    },

    # ------------------------------------------------------------------
    # EVE (Code: Nemesis, Code: Empress, Battle Seraph)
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
    "code_empress": {
        "hero": "eve",
        "combos": [
            {"slot": "ComboZ4", "motion": "motion_eve_at.x", "clips": ["AT_ComboZ5a"], "name": "CE · Oberon Twin Slash"},
            {"slot": "ComboX3", "motion": "motion_eve_at.x", "clips": ["AT_ComboX3a"], "name": "CE · Ophelia Electron Blast", "next_z": "ComboX3a"},
            {"slot": "ComboX3a", "motion": "motion_eve_ep.x", "clips": ["EP_ComboX2DownX"], "name": "CE · Royal Servant Ambush"},
            {"slot": "DashComboZ1", "motion": "motion_eve_ep.x", "clips": ["EP_DashComboZ2"], "name": "CE · Oberon Dash Cut", "next_z": "DashComboZ2"},
            {"slot": "DashComboZ2", "motion": "motion_eve_ep.x", "clips": ["EP_DashComboZ3"], "name": "CE · Ophelia Dash Wave"},
            {"slot": "JumpAttackZ", "motion": "motion_eve_ep.x", "clips": ["EP_JumpAttackZx"], "name": "CE · Aerial Oberon Dive"},
            {"slot": "JumpAttackX", "motion": "motion_eve_at.x", "clips": ["AT_DashJumpComboXa"], "name": "CE · Aerial Electron Volley"},
        ],
    },
    "battle_seraph": {
        "hero": "eve",
        "combos": [
            {"slot": "ComboZ4", "motion": "motion_eve_pr.x", "clips": ["EPR_COMBO_ZZZfrontZ"], "name": "BS · Spectrum Photon Slash"},
            {"slot": "ComboX3a", "motion": "motion_eve_pr.x", "clips": ["EPR_COMBO_XXpushZ"], "name": "BS · Prism Beam Barrage"},
            {"slot": "DashComboZ1", "motion": "motion_eve_pr.x", "clips": ["EPR_DASH_COMBO_ZZ"], "name": "BS · Photon Booster Cut", "next_z": "DashComboZ2"},
            {"slot": "DashComboZ2", "motion": "motion_eve_pr.x", "clips": ["EPR_DASH_COMBO_ZZZ"], "name": "BS · Spectrum Laser Dash"},
            {"slot": "DashAttackX", "motion": "motion_eve_bs.x", "clips": ["EBS_BOOSTERDASH_UP", "EBS_BOOSTERDASH_AIR"], "name": "BS · Seraph Booster Glide"},
            {"slot": "JumpAttackX", "motion": "motion_eve_bs.x", "clips": ["EBS_DASHJUMP_COMBO_XpushX"], "name": "BS · Aerial Prism Overdrive"},
        ],
    },

    # ------------------------------------------------------------------
    # CHUNG (Iron Paladin, Deadly Chaser, Tactical Trooper)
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
    "deadly_chaser": {
        "hero": "chung",
        "combos": [
            {"slot": "ComboZ2", "motion": "motion_chung.x", "clips": ["ComboZ2"], "name": "DC · Destroyer Swing 2", "next_z": "ComboZ3", "next_x": "ComboZX"},
            {"slot": "ComboZX", "motion": "motion_chung_cdc.x", "clips": ["CDC_COMBO_ZZX"], "name": "DC · Silver Shooter Quickdraw", "next_x": "ComboZXX"},
            {"slot": "ComboZXX", "motion": "motion_chung_cdc.x", "clips": ["CDC_COMBO_ZZXX"], "name": "DC · Dual Pistol Barrage", "next_x": "ComboZXXX"},
            {"slot": "ComboZXXX", "motion": "motion_chung_cdc.x", "clips": ["CDC_COMBO_ZZXXX"], "name": "DC · Deadly Execution Shot"},
            {"slot": "ComboX1", "motion": "motion_chung_cdc.x", "clips": ["CDC_COMBO_X"], "name": "DC · Silver Shooter 1", "next_x": "ComboX2", "next_z": "ComboXZ"},
            {"slot": "ComboX2", "motion": "motion_chung_cdc.x", "clips": ["CDC_COMBO_XX"], "name": "DC · Silver Shooter 2", "next_x": "ComboX3", "next_z": "ComboX3a"},
            {"slot": "ComboX3", "motion": "motion_chung_csg.x", "clips": ["CSG_COMBO_XFRONTX_PULL_SUBWEAPON", "CSG_COMBO_XFRONTX_FIRE", "CSG_COMBO_XFRONTXX"], "name": "DC · Phantom Shooter Finisher"},
            {"slot": "ComboXZ", "motion": "motion_chung_cdc.x", "clips": ["CDC_COMBO_XZ"], "name": "DC · Gun-Fu Kick", "next_z": "ComboXZZ"},
            {"slot": "ComboXZZ", "motion": "motion_chung_cdc.x", "clips": ["CDC_COMBO_XZZ"], "name": "DC · Silver Shooter Finisher"},
            {"slot": "DashAttackX", "motion": "motion_chung_csg.x", "clips": ["CSG_COMBO_DASH_XX"], "name": "DC · Dash Pistol Shot", "next_x": "DashAttackX2"},
            {"slot": "DashAttackX2", "motion": "motion_chung_csg.x", "clips": ["CSG_COMBO_DASH_XXX"], "name": "DC · Dash Rapid Fire"},
            {"slot": "JumpAttackX", "motion": "motion_chung_csg.x", "clips": ["CSG_COMBO_DASHJUMP_X", "CSG_COMBO_DASHJUMP_XX"], "name": "DC · Aerial Silver Rain"},
        ],
    },
    "tactical_trooper": {
        "hero": "chung",
        "combos": [
            {"slot": "ComboZ2", "motion": "motion_chung.x", "clips": ["ComboZ2"], "name": "TT · Cannon Strike 2", "next_z": "ComboZ3", "next_x": "ComboZX"},
            {"slot": "ComboZX", "motion": "motion_chung_ctt.x", "clips": ["CSI_CTT_COMBO_ZZX"], "name": "TT · Tactical Shell Shot", "next_x": "ComboZXX"},
            {"slot": "ComboZXX", "motion": "motion_chung_ctt.x", "clips": ["CSI_CTT_COMBO_ZZXX"], "name": "TT · Red Cannon Artillery"},
            {"slot": "ComboX1", "motion": "motion_chung_chg.x", "clips": ["CSI_CHG_COMBO_X"], "name": "TT · Mortar Shell 1", "next_x": "ComboX2"},
            {"slot": "ComboX2", "motion": "motion_chung_chg.x", "clips": ["CSI_CHG_COMBO_XX"], "name": "TT · Heavy Siege Shell 2", "next_x": "ComboX3", "next_z": "ComboX3a"},
            {"slot": "DashComboZ1", "motion": "motion_chung_chg.x", "clips": ["CSI_CHG_DASH_COMBO_Z"], "name": "TT · Trooper Dash Swing", "next_z": "DashComboZ2"},
            {"slot": "DashComboZ2", "motion": "motion_chung_chg.x", "clips": ["CSI_CHG_DASH_COMBO_ZZ"], "name": "TT · Dash Siege Reload", "next_x": "DashComboZ3", "next_z": "DashComboZ3"},
            {"slot": "DashComboZ3", "motion": "motion_chung_chg.x", "clips": ["CSI_CHG_DASH_COMBO_ZZX"], "name": "TT · Tactical Bombard Shot"},
            {"slot": "DashAttackX", "motion": "motion_chung_ctt.x", "clips": ["CSI_CTT_DASH_COMBO_XX"], "name": "TT · Mortar Dash Blast"},
            {"slot": "JumpAttackZ", "motion": "motion_chung_chg.x", "clips": ["CSI_CHG_DASH_JUMP_COMBO_ZX"], "name": "TT · Aerial Shell Drop"},
        ],
    },

    # ------------------------------------------------------------------
    # ARA (Sakra Devanam, Yama Raja)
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
    "yama_raja": {
        "hero": "ara",
        "combos": [
            {"slot": "ComboZ2", "motion": "motion_ara.x", "clips": ["ComboZ2"], "name": "YR · Spirit Spear 2", "next_z": "ComboZ3", "next_x": "ComboZX"},
            {"slot": "ComboZX", "motion": "motion_ara_ld.x", "clips": ["MOTION_ALD_ComboZZXX"], "name": "YR · Rakshasa Spirit Orb"},
            {"slot": "ComboZ4", "motion": "motion_ara_ld.x", "clips": ["MOTION_ALD_ComboZZZfrontZ"], "name": "YR · Demon Spear Finisher"},
            {"slot": "DashComboZ2", "motion": "motion_ara_yr.x", "clips": ["AYR_Dash_Combo_ZZ"], "name": "YR · Phantom Fox Dash"},
            {"slot": "JumpAttackZ", "motion": "motion_ara_ld.x", "clips": ["MOTION_ALD_DashjumpComboZX"], "name": "YR · Aerial Spirit Sphere"},
            {"slot": "JumpAttackX", "motion": "motion_ara_yr.x", "clips": ["AYR_Dash_Jump_Combo_XZ"], "name": "YR · Aerial Rakshasa Strike", "next_z": "JumpAttackX2", "next_x": "JumpAttackX2"},
            {"slot": "JumpAttackX2", "motion": "motion_ara_yr.x", "clips": ["AYR_Dash_Jump_Combo_XZZ"], "name": "YR · Yama Raja Soul Dive"},
        ],
    },

    # ------------------------------------------------------------------
    # ELESIS (Grand Master, Blazing Heart)
    # ------------------------------------------------------------------
    "grand_master": {
        "hero": "elesis",
        "combos": [
            {"slot": "ComboX3", "motion": "motion_el_gm.x", "clips": ["SGM_COMBO_XXDOWNX_LOOP", "SGM_COMBO_XXDOWNX_END"], "name": "GM · Claymore Heavy Cleave"},
            {"slot": "DashComboZ2", "motion": "motion_el_sk.x", "clips": ["SSK_Dash_Combo_ZZZ"], "name": "GM · Knight Dash Slash", "next_x": "DashComboZ3"},
            {"slot": "DashComboZ3", "motion": "motion_el_sk.x", "clips": ["SSK_Dash_Combo_ZZX"], "name": "GM · Grand Master Pierce"},
            {"slot": "JumpAttackZ", "motion": "motion_el_gm.x", "clips": ["SGM_DASH_JUMP_COMBO_XZ_READY", "SGM_DASH_JUMP_COMBO_XZ_LANDING"], "name": "GM · Aerial Victory Slam"},
            {"slot": "JumpAttackX", "motion": "motion_el_sk.x", "clips": ["SSK_DashJumpCombo_XXX"], "name": "GM · Aerial Claymore Barrage"},
        ],
    },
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
