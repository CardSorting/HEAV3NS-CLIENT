"""Single Source of Truth for Verified Recovered Skills (Base + 1st/2nd-Job KAC Clips).

Strict zero-assumption recovery contract:
  - Every entry here maps an exact `NewSkillTempletVer2.lua` / Elesis `skill_id` to a
    verified `Motion_<hero>_<class>.x` archive and verified KAC clip name(s) inside KOM.
  - Both `lobby_extractor.py` (GLB KAC export + Lua SOUND_PLAY extraction) and
    `skill_tree_extractor.py` (manifest `recovery_status` provenance) consume this table
    so it is impossible for an unrecovered skill to falsely claim recovery or silently
    fall back onto another skill's animation/FX/voice.
"""
from __future__ import annotations

from typing import Any

# Base 8 recovered skills per hero -> (slot 1..8, canonical clip in field_<hero>.glb)
BASE_RECOVERED_BY_HERO: dict[str, dict[int, tuple[int, str]]] = {
    "elsword": {
        1200: (1, "SP1a_MegaSlash"),
        1201: (2, "SP1a_AssaultSlash"),
        1001: (3, "SP2a_FlameGeyser"),
        1002: (4, "SP3a_UnlimitedBlade"),
        1204: (5, "SI_A_ES_KICK"),
        1000: (6, "SP2a_FatalFury"),
        1005: (7, "SP3a_ArmageddonBlade"),
        1009: (8, "SP2a_RisingSlash"),
    },
    "aisha": {
        2200: (1, "SP1a_MegaSlash"),
        2201: (2, "SP1a_AssaultSlash"),
        2000: (3, "SP2a_FlameGeyser"),
        2008: (4, "SP3a_UnlimitedBlade"),
        2205: (5, "SI_A_ES_KICK"),
        2001: (6, "SP2a_FatalFury"),
        2002: (7, "SP3a_ArmageddonBlade"),
        2204: (8, "SP2a_RisingSlash"),
    },
    "rena": {
        3201: (1, "SP1a_MegaSlash"),
        3200: (2, "SP1a_AssaultSlash"),
        3001: (3, "SP2a_FlameGeyser"),
        3002: (4, "SP3a_UnlimitedBlade"),
        3202: (5, "SI_A_ES_KICK"),
        3000: (6, "SP2a_FatalFury"),
        3003: (7, "SP3a_ArmageddonBlade"),
        3204: (8, "SP2a_RisingSlash"),
    },
    "raven": {
        4200: (1, "SP1a_MegaSlash"),
        4201: (2, "SP1a_AssaultSlash"),
        4001: (3, "SP2a_FlameGeyser"),
        4002: (4, "SP3a_UnlimitedBlade"),
        4206: (5, "SI_A_ES_KICK"),
        4000: (6, "SP2a_FatalFury"),
        4006: (7, "SP3a_ArmageddonBlade"),
        4204: (8, "SP2a_RisingSlash"),
    },
    "eve": {
        5200: (1, "SP1a_MegaSlash"),
        5201: (2, "SP1a_AssaultSlash"),
        5000: (3, "SP2a_FlameGeyser"),
        5002: (4, "SP3a_UnlimitedBlade"),
        5204: (5, "SI_A_ES_KICK"),
        5001: (6, "SP2a_FatalFury"),
        5003: (7, "SP3a_ArmageddonBlade"),
        5207: (8, "SP2a_RisingSlash"),
    },
    "chung": {
        6200: (1, "SP1a_MegaSlash"),
        6203: (2, "SP1a_AssaultSlash"),
        6002: (3, "SP2a_FlameGeyser"),
        6003: (4, "SP3a_UnlimitedBlade"),
        6204: (5, "SI_A_ES_KICK"),
        6201: (6, "SP2a_FatalFury"),
        6000: (7, "SP3a_ArmageddonBlade"),
        6202: (8, "SP2a_RisingSlash"),
    },
    "ara": {
        7203: (1, "SP1a_MegaSlash"),
        7207: (2, "SP1a_AssaultSlash"),
        7200: (3, "SP2a_FlameGeyser"),
        7002: (4, "SP3a_UnlimitedBlade"),
        7204: (5, "SI_A_ES_KICK"),
        7001: (6, "SP2a_FatalFury"),
        7003: (7, "SP3a_ArmageddonBlade"),
        7201: (8, "SP2a_RisingSlash"),
    },
    "elesis": {
        8801: (1, "SP1a_MegaSlash"),
        8802: (2, "SP1a_AssaultSlash"),
        8803: (3, "SP2a_FlameGeyser"),
        8804: (4, "SP3a_UnlimitedBlade"),
        8805: (5, "SI_A_ES_KICK"),
        8806: (6, "SP2a_FatalFury"),
        8807: (7, "SP3a_ArmageddonBlade"),
        8808: (8, "SP2a_RisingSlash"),
    },
}

# Verified 1st/2nd-Job KAC animations extracted straight from skeleton-matched `Motion_<hero>_<class>.x` KOM files.
# Each tuple: (skill_id, motion_file, source_clip_names, exported_clip_name)
EXTRA_RECOVERED_2ND_JOB_CLIPS: dict[str, list[dict[str, Any]]] = {
    "elsword": [
        {"skill_id": 1006, "motion": "motion_elsword_sk.x", "clips": ["SI_SA_ESK_DOUBLE_SLASH"], "export_clip": "SK_1006"},
        {"skill_id": 1004, "motion": "motion_elsword_sk.x", "clips": ["SP2a_SpiralBlast"], "export_clip": "SK_1004"},
        {"skill_id": 1208, "motion": "motion_elsword_sk.x", "clips": ["SP1a_AirSlash1", "SP1a_AirSlash2"], "export_clip": "SK_1208"},
        {"skill_id": 1211, "motion": "motion_elsword_lk.x", "clips": ["SI_SA_ELK_SONIC_BLADE"], "export_clip": "SK_1211"},
        {"skill_id": 1008, "motion": "motion_elsword_lk.x", "clips": ["LK_SAND_STORM"], "export_clip": "SK_1008"},
        {"skill_id": 1011, "motion": "motion_elsword_mk.x", "clips": ["SI_SA_EMK_SWORD_FIRE"], "export_clip": "SK_1011"},
        {"skill_id": 1012, "motion": "motion_elsword_mk.x", "clips": ["SI_SA_EMK_PHOENIX_TALON"], "export_clip": "SK_1012"},
        {"skill_id": 1216, "motion": "motion_elsword_rs.x", "clips": ["SI_SA_ERS_SPLASH_EXPLOSION"], "export_clip": "SK_1216"},
        {"skill_id": 1019, "motion": "motion_elsword_is.x", "clips": ["SI_A_EIS_RAGE_CUTTER"], "export_clip": "SK_1019"},
        {"skill_id": 1225, "motion": "motion_elsword_is.x", "clips": ["SI_A_EIS_SWORD_BLASTING"], "export_clip": "SK_1225"},
        {"skill_id": 1226, "motion": "motion_elsword_is.x", "clips": ["SI_A_EIS_SPIRAL_STING"], "export_clip": "SK_1226"},
    ],
    "eve": [
        {"skill_id": 5215, "motion": "motion_eve_at.x", "clips": ["SI_A_EAT_OBERON_GUARD"], "export_clip": "SK_5215"},
        {"skill_id": 5012, "motion": "motion_eve_at.x", "clips": ["SI_SA_EAT_HEAVENS_FIST"], "export_clip": "SK_5012"},
        {"skill_id": 5011, "motion": "motion_eve_at.x", "clips": ["AT_SP3a_GenocideRipper"], "export_clip": "SK_5011"},
        {"skill_id": 5010, "motion": "motion_eve_at.x", "clips": ["AT_SP2a_SonicWave"], "export_clip": "SK_5010"},
        {"skill_id": 5214, "motion": "motion_eve_at.x", "clips": ["AT_SP1a_SurfaceCuting"], "export_clip": "SK_5214"},
        {"skill_id": 5014, "motion": "motion_eve_at.x", "clips": ["SI_SA_EAT_SPACE_WRENCH"], "export_clip": "SK_5014"},
        {"skill_id": 5218, "motion": "motion_eve_ep.x", "clips": ["SI_SA_EEP_ELECTRONIC_FIELD"], "export_clip": "SK_5218"},
        {"skill_id": 5216, "motion": "motion_eve_ep.x", "clips": ["SI_A_EEP_SPIT_FIRE"], "export_clip": "SK_5216"},
        {"skill_id": 5006, "motion": "motion_eve_eg.x", "clips": ["SI_SA_EEG_JUNK_BREAK"], "export_clip": "SK_5006"},
        {"skill_id": 5007, "motion": "motion_eve_eg.x", "clips": ["SI_SA_EEG_IRONSCRAPS"], "export_clip": "SK_5007"},
        {"skill_id": 5015, "motion": "motion_eve_ns.x", "clips": ["SI_SA_ENS_ASSAULT_SPEAR"], "export_clip": "SK_5015"},
        {"skill_id": 5211, "motion": "motion_eve_ns.x", "clips": ["SI_SA_ENS_ATOMIC_BLASTER"], "export_clip": "SK_5211"},
        {"skill_id": 5020, "motion": "motion_eve_pr.x", "clips": ["SI_SA_EPR_GIGA_STREAM"], "export_clip": "SK_5020"},
        {"skill_id": 5019, "motion": "motion_eve_pr.x", "clips": ["SI_SA_EPR_PHOTON_FLARE"], "export_clip": "SK_5019"},
        {"skill_id": 5022, "motion": "motion_eve_bs.x", "clips": ["SI_SA_EBS_ENERGY_NIDDLES"], "export_clip": "SK_5022"},
        {"skill_id": 5220, "motion": "motion_eve_bs.x", "clips": ["SI_A_EBS_TASER_PILUM"], "export_clip": "SK_5220"},
    ],
    "aisha": [
        {"skill_id": 2007, "motion": "motion_arme_hm.x", "clips": ["SI_SA_AHM_BLAZE_STEP"], "export_clip": "SK_2007"},
        {"skill_id": 2005, "motion": "motion_arme_hm.x", "clips": ["SI_SA_AHM_BLIZZARDSHOWER"], "export_clip": "SK_2005"},
        {"skill_id": 2207, "motion": "motion_arme_hm.x", "clips": ["SI_SA_AEM_CYCLONE"], "export_clip": "SK_2207"},
        {"skill_id": 2209, "motion": "motion_arme_hm.x", "clips": ["HM_SP1a_ChainBurst"], "export_clip": "SK_2209"},
        {"skill_id": 2213, "motion": "motion_arme_dm.x", "clips": ["SP1a_HellStone"], "export_clip": "SK_2213"},
        {"skill_id": 2011, "motion": "motion_arme_dm.x", "clips": ["SP3a_PlasmaCuter"], "export_clip": "SK_2011"},
        {"skill_id": 2221, "motion": "motion_arme_dw.x", "clips": ["SI_A_ADW_DISTORTION"], "export_clip": "SK_2221"},
        {"skill_id": 2020, "motion": "motion_arme_dw.x", "clips": ["SI_SA_ADW_SCREWDRIVER"], "export_clip": "SK_2020"},
    ],
    "rena": [
        {"skill_id": 3206, "motion": "motion_lire_cr.x", "clips": ["CR_SP1a_SpinningKick"], "export_clip": "SK_3206"},
        {"skill_id": 3004, "motion": "motion_lire_cr.x", "clips": ["CR_SP2a_CrescentKick"], "export_clip": "SK_3004"},
        {"skill_id": 3005, "motion": "motion_lire_cr.x", "clips": ["CR_SP3a_DiveKickBombing"], "export_clip": "SK_3005"},
        {"skill_id": 3008, "motion": "motion_lire_ws.x", "clips": ["SI_SA_LWS_AIRELINNA"], "export_clip": "SK_3008"},
        {"skill_id": 3013, "motion": "motion_lire_sr.x", "clips": ["SI_SA_LSR_GUNGNIR"], "export_clip": "SK_3013"},
        {"skill_id": 3216, "motion": "motion_lire_sr.x", "clips": ["SR_SP1a_HummingWind"], "export_clip": "SK_3216"},
        {"skill_id": 3218, "motion": "motion_lire_ga.x", "clips": ["SI_SA_LGA_FREEZING_ARROW"], "export_clip": "SK_3218"},
        {"skill_id": 3226, "motion": "motion_lire_nw.x", "clips": ["CSI_SI_SA_RNW_FURIOUS_ENGAGE"], "export_clip": "SK_3226"},
    ],
    "raven": [
        {"skill_id": 4207, "motion": "motion_raven_st.x", "clips": ["ST_SP1a_BerserkerBlade"], "export_clip": "SK_4207"},
        {"skill_id": 4003, "motion": "motion_raven_st.x", "clips": ["ST_SP3a_HypersonicStab"], "export_clip": "SK_4003"},
        {"skill_id": 4208, "motion": "motion_raven_st.x", "clips": ["SI_A_RST_CUT_TENDON"], "export_clip": "SK_4208"},
        {"skill_id": 4211, "motion": "motion_raven_bm.x", "clips": ["SI_SA_RBM_WOLF_FANG_Start", "SI_SA_RBM_WOLF_FANG_Hit"], "export_clip": "SK_4211"},
        {"skill_id": 4007, "motion": "motion_raven_ot.x", "clips": ["OT_SP2a_FlyingImpact"], "export_clip": "SK_4007"},
        {"skill_id": 4212, "motion": "motion_raven_ot.x", "clips": ["OT_SP1a_ChargedBolt"], "export_clip": "SK_4212"},
        {"skill_id": 4021, "motion": "motion_raven_vc.x", "clips": ["SI_SA_RVC_DEADLY_RAID_Start", "SI_SA_RVC_DEADLY_RAID_End"], "export_clip": "SK_4021"},
    ],
    "chung": [
        {"skill_id": 6214, "motion": "motion_chung_csg.x", "clips": ["SI_A_CSG_HEAD_SHOT"], "export_clip": "SK_6214"},
        {"skill_id": 6014, "motion": "motion_chung_csg.x", "clips": ["SI_SA_CSG_COMET_CRASHER_Radey", "SI_SA_CSG_COMET_CRASHER_Attack", "SI_SA_CSG_COMET_CRASHER_Finish"], "export_clip": "SK_6014"},
        {"skill_id": 6217, "motion": "motion_chung_cdc.x", "clips": ["SI_SA_CDC_BULLET_BLITZ"], "export_clip": "SK_6217"},
        {"skill_id": 6219, "motion": "motion_chung_cdc.x", "clips": ["SI_A_CDC_LEG_SHOT"], "export_clip": "SK_6219"},
    ],
    "ara": [
        {"skill_id": 7005, "motion": "motion_ara_lh.x", "clips": ["SI_SA_ALH_DESCENT_DRAGON"], "export_clip": "SK_7005"},
        {"skill_id": 7016, "motion": "motion_ara_yr.x", "clips": ["SI_SA_AYR_ENERGY_CANNON"], "export_clip": "SK_7016"},
        {"skill_id": 7216, "motion": "motion_ara_yr.x", "clips": ["SI_A_AYR_HIGH_SPEED_START", "SI_A_AYR_HIGH_SPEED_END"], "export_clip": "SK_7216"},
    ],
    "elesis": [
        {"skill_id": 8821, "motion": "motion_el_sk.x", "clips": ["SI_A_SSK_CROSS_SLASH"], "export_clip": "SK_8821"},
        {"skill_id": 8822, "motion": "motion_el_sk.x", "clips": ["SI_A_SSK_POWER_BREAK"], "export_clip": "SK_8822"},
        {"skill_id": 8824, "motion": "motion_el_sk.x", "clips": ["SI_SA_SSK_EXTINCTION_Start", "SI_SA_SSK_EXTINCTION_End"], "export_clip": "SK_8824"},
        {"skill_id": 8828, "motion": "motion_el_sk.x", "clips": ["SI_SA_SSK_JUDGEMENT_DRIVE"], "export_clip": "SK_8828"},
    ],
}
