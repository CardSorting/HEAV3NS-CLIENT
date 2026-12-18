"""Deterministic offline extractor for swappable Hero & Class Idle Poses, Stances, Sit State Machines,
Core Emotes, Victory/Intro Poses, and Optional Lazy Event Dances across all 8 Elsword heroes.

Reads strictly read-only from local KOM archives (`Motion_<Hero>_*.x` KSM+KAC & DirectX `xof`).
Writes lightweight Animation-Only GLBs (0 meshes, 0 textures, 0 skins; 87-90.5% keyframe-pruned):
  - `staging/assets/poses/poses_<hero>.glb`        (Core pack: Class Stances + Hero Idles + Sit + Emotes + Victory)
  - `staging/assets/poses/poses_<hero>_dance.glb`  (Lazy Dance pack: Deep Bow + Event Dances + Hero Exclusives)
  - `staging/assets/poses/pose_manifest.json`      (Schema v1 metadata + SHA-256 + playback/weapon/drift flags)
"""
from __future__ import annotations

import hashlib
import json
import math
import pathlib
from typing import Any

from directx_x import XAnimSet, parse_directx_scene
from glb_writer import export_pose_pack_glb
from kac import KacClip, KacTrack
from kom import KomIndex
from ksm import KsmFile, parse_ksm

HERO_FIELD_KSM: dict[str, str] = {
    "elsword": "Motion_Elsword_Field.x",
    "aisha": "Motion_Arme_Field.x",
    "rena": "Motion_Lire_Field.x",
    "raven": "Motion_Raven_Field.x",
    "eve": "Motion_EVE_Field.x",
    "chung": "Motion_CHUNG_Field.x",
    "ara": "Motion_ARA_Field.x",
    "elesis": "Motion_EL_Field.x",
}

HERO_ACTIVE_CLASS: dict[str, tuple[str, str]] = {
    "elsword": ("lord_knight", "Lord Knight"),
    "aisha": ("elemental_master", "Elemental Master"),
    "rena": ("wind_sneaker", "Wind Sneaker"),
    "raven": ("blade_master", "Blade Master"),
    "eve": ("code_nemesis", "Code: Nemesis"),
    "chung": ("iron_paladin", "Iron Paladin"),
    "ara": ("sakra_devanam", "Sakra Devanam"),
    "elesis": ("blazing_heart", "Blazing Heart"),
}

# Tuple format:
#   (pose_id, label, icon, category, class_id, class_badge, pack, playback_mode,
#    hide_weapon, slash_cmd, src_file, src_clip, intro_spec, exit_spec)
# where intro_spec / exit_spec are optional `(src_file, src_clip)` for 3-phase `intro_loop_exit` poses (e.g. Sit).
PoseSpec = tuple[
    str, str, str, str, str, str, str, str, bool, str, str, str,
    tuple[str, str] | None, tuple[str, str] | None
]


def _std_emotions(hero: str, emo_file: str, deepbow_file: str | None, dance_files: list[tuple[str, str, str, str, str]]) -> list[PoseSpec]:
    """Builds canonical Sit (3-phase) + Core Emotes + Lazy Dance specs for a hero."""
    specs: list[PoseSpec] = [
        (
            f"{hero}_sit", "Sit & Rest", "🪑", "sit_emote", "all", "Emote", "core", "intro_loop_exit",
            True, "/sit", emo_file, "Emotion_SitWait",
            (emo_file, "Emotion_SitReady"), (emo_file, "Emotion_StandUp"),
        ),
        (
            f"{hero}_hello", "Wave Hello", "👋", "sit_emote", "all", "Emote", "core", "oneshot_hold",
            True, "/hello", emo_file, "Emotion_Hello", None, None,
        ),
        (
            f"{hero}_smile", "Cheerful Laugh", "😄", "sit_emote", "all", "Emote", "core", "oneshot_hold",
            True, "/laugh", emo_file, "Emotion_Smile", None, None,
        ),
        (
            f"{hero}_angry", "Furious Taunt", "😤", "sit_emote", "all", "Emote", "core", "oneshot_hold",
            True, "/angry", emo_file, "Emotion_Angry", None, None,
        ),
        (
            f"{hero}_sad", "Dramatic Cry", "😢", "sit_emote", "all", "Emote", "core", "oneshot_hold",
            True, "/cry", emo_file, "Emotion_Sad", None, None,
        ),
        (
            f"{hero}_no", "Disagree", "🙅", "sit_emote", "all", "Emote", "core", "oneshot_hold",
            True, "/no", emo_file, "Emotion_No", None, None,
        ),
    ]
    if deepbow_file:
        specs.append((
            f"{hero}_deepbow", "Noble Bow", "🙇", "dance", "all", "Gesture", "dance", "oneshot_hold",
            True, "/bow", deepbow_file, "Emotion_DeepBow", None, None,
        ))
    for pid, lbl, ico, slash, df, dc in dance_files:
        specs.append((
            f"{hero}_{pid}", lbl, ico, "dance", "all", "Dance", "dance", "oneshot_hold",
            True, slash, df, dc, None, None,
        ))
    return specs


HERO_POSE_CATALOG: dict[str, list[PoseSpec]] = {
    "elsword": [
        # Active 2nd-Job Class (Lord Knight)
        ("elsword_lk_wait", "Lord Knight Stance", "👑", "class_stance", "lord_knight", "Lord Knight", "core", "closed_loop", False, "", "motion_elsword_common.x", "LK_LobbyWait", None, None),
        ("elsword_lk_ready", "Lord Knight Salute", "⚔️", "class_stance", "lord_knight", "Lord Knight", "core", "oneshot_hold", False, "", "motion_elsword_lobby.x", "LK_LobbyReadyAction", None, None),
        ("elsword_lk_win", "Lord Knight Victory", "🏆", "victory", "lord_knight", "Lord Knight", "core", "oneshot_hold", False, "", "motion_elsword_lk.x", "LK_Win", None, None),
        ("elsword_lk_start", "Lord Knight Intro", "🔥", "victory", "lord_knight", "Lord Knight", "core", "oneshot_hold", False, "", "motion_elsword_lk.x", "LK_Start", None, None),
        # Alternate Elsword Class Stances
        ("elsword_is_wait", "Infinity Sword Stance", "🗡️", "class_stance", "infinity_sword", "Infinity Sword", "core", "closed_loop", False, "", "motion_elsword_common.x", "EIS_LobbyWait", None, None),
        ("elsword_rs_wait", "Rune Slayer Stance", "✨", "class_stance", "rune_slayer", "Rune Slayer", "core", "closed_loop", False, "", "motion_elsword_common.x", "RS_LobbyWait", None, None),
        ("elsword_sk_wait", "Sword Knight Stance", "🛡️", "class_stance", "sword_knight", "Sword Knight", "core", "closed_loop", False, "", "motion_elsword_common.x", "Knight_LobbyWait", None, None),
        ("elsword_mk_wait", "Magic Knight Stance", "🔮", "class_stance", "magic_knight", "Magic Knight", "core", "closed_loop", False, "", "motion_elsword_common.x", "MagicKnight_LobbyWait", None, None),
        ("elsword_tk_wait", "Sheath Knight Stance", "⚡", "class_stance", "sheath_knight", "Sheath Knight", "core", "closed_loop", False, "", "motion_elsword_common.x", "ETK_LobbyWait", None, None),
        # Hero Showcase Idles
        ("elsword_lobby1", "Heroic Rest", "🌟", "idle", "base", "Elsword", "core", "closed_loop", False, "", "motion_elsword_lobby.x", "LobbyWait1", None, None),
        ("elsword_lobby2", "Blade Flourish", "💫", "idle", "base", "Elsword", "core", "closed_loop", False, "", "motion_elsword_lobby.x", "LobbyWait2", None, None),
        ("elsword_is_win", "Infinity Victory", "🏆", "victory", "infinity_sword", "Infinity Sword", "core", "oneshot_hold", False, "", "motion_elsword_is.x", "EIS_Win", None, None),
        *_std_emotions("elsword", "motion_elsword_emotion.x", "motion_elsword_emotion_deepbow.x", [
            ("crayonpop", "Jump Pop Dance", "🕺", "/dance", "motion_elsword_emotion_crayonpop_sorted.x", "Emotion_CRAYONPOP"),
            ("bigbang", "Stage Groove", "🎵", "/dance2", "motion_elsword_emotion_bigbang.x", "Emotion_BIGBANG"),
            ("apink", "Idol Step", "🎶", "/dance3", "motion_elsword_emotion_apink.x", "Emotion_APINK"),
            ("apink_love", "Heart Pose", "💖", "/love", "motion_elsword_emotion_apink_love.x", "Emotion_APINK_LOVE"),
        ]),
    ],
    "aisha": [
        ("aisha_em_wait", "Elemental Master Stance", "👑", "class_stance", "elemental_master", "Elemental Master", "core", "closed_loop", False, "", "motion_arme_common.x", "EM_LobbyWait", None, None),
        ("aisha_em_ready", "Elemental Flourish", "🔮", "class_stance", "elemental_master", "Elemental Master", "core", "oneshot_hold", False, "", "motion_arme_lobby.x", "EM_LobbyReadyAction", None, None),
        ("aisha_em_win", "Elemental Victory", "🏆", "victory", "elemental_master", "Elemental Master", "core", "oneshot_hold", False, "", "motion_arme_em.x", "EM_Win", None, None),
        ("aisha_em_start", "Elemental Intro", "🔥", "victory", "elemental_master", "Elemental Master", "core", "oneshot_hold", False, "", "motion_arme_em.x", "EM_Start", None, None),
        ("aisha_vp_wait", "Void Princess Stance", "🦇", "class_stance", "void_princess", "Void Princess", "core", "closed_loop", False, "", "motion_arme_common.x", "VP_LobbyWait", None, None),
        ("aisha_dw_wait", "Dimension Witch Stance", "⭐", "class_stance", "dimension_witch", "Dimension Witch", "core", "closed_loop", False, "", "motion_arme_common.x", "DW_LobbyWait", None, None),
        ("aisha_hm_wait", "High Magician Stance", "✨", "class_stance", "high_magician", "High Magician", "core", "closed_loop", False, "", "motion_arme_common.x", "HM_LobbyWait", None, None),
        ("aisha_dm_wait", "Dark Magician Stance", "🌙", "class_stance", "dark_magician", "Dark Magician", "core", "closed_loop", False, "", "motion_arme_common.x", "DM_LobbyWait", None, None),
        ("aisha_bm_wait", "Battle Magician Stance", "💫", "class_stance", "battle_magician", "Battle Magician", "core", "closed_loop", False, "", "motion_arme_common.x", "BM_LobbyWait", None, None),
        ("aisha_lobby1", "Mage Poise", "🌟", "idle", "base", "Aisha", "core", "closed_loop", False, "", "motion_arme_lobby.x", "LobbyWait1", None, None),
        ("aisha_lobby2", "Arcane Rest", "🪄", "idle", "base", "Aisha", "core", "closed_loop", False, "", "motion_arme_lobby.x", "LobbyWait2", None, None),
        *_std_emotions("aisha", "motion_arme_emotion.x", "motion_arme_emotion_deepbow.x", [
            ("dance", "Classic Dance", "💃", "/dance", "motion_arme_emotion.x", "Emotion_Dance"),
            ("crayonpop", "Jump Pop Dance", "🕺", "/dance2", "motion_arme_emotion_crayonpop_sorted.x", "Emotion_CRAYONPOP"),
            ("bigbang", "Stage Groove", "🎵", "/dance3", "motion_arme_emotion_bigbang.x", "Emotion_BIGBANG"),
            ("apink", "Idol Step", "🎶", "/dance4", "motion_arme_emotion_apink.x", "Emotion_APINK"),
            ("apink_love", "Heart Pose", "💖", "/love", "motion_arme_emotion_apink_love.x", "Emotion_APINK_LOVE"),
        ]),
    ],
    "rena": [
        ("rena_ws_wait", "Wind Sneaker Stance", "👑", "class_stance", "wind_sneaker", "Wind Sneaker", "core", "closed_loop", False, "", "motion_lire_common.x", "LWS_LobbyWait", None, None),
        ("rena_ws_ready", "Wind Sneaker Ready", "🍃", "class_stance", "wind_sneaker", "Wind Sneaker", "core", "oneshot_hold", False, "", "motion_lire_lobby.x", "LWS_LobbyReadyAction", None, None),
        ("rena_ws_win", "Wind Sneaker Victory", "🏆", "victory", "wind_sneaker", "Wind Sneaker", "core", "oneshot_hold", False, "", "motion_lire_ws.x", "LWS_Win", None, None),
        ("rena_ws_start", "Wind Sneaker Intro", "🌪️", "victory", "wind_sneaker", "Wind Sneaker", "core", "oneshot_hold", False, "", "motion_lire_ws.x", "LWS_Start", None, None),
        ("rena_nw_wait", "Night Watcher Stance", "🌿", "class_stance", "night_watcher", "Night Watcher", "core", "closed_loop", False, "", "motion_lire_common.x", "RNW_LobbyWait", None, None),
        ("rena_ga_wait", "Grand Archer Stance", "🏹", "class_stance", "grand_archer", "Grand Archer", "core", "closed_loop", False, "", "motion_lire_common.x", "LGA_LobbyWait", None, None),
        ("rena_cr_wait", "Combat Ranger Stance", "⚡", "class_stance", "combat_ranger", "Combat Ranger", "core", "closed_loop", False, "", "motion_lire_common.x", "CR_LobbyWait", None, None),
        ("rena_sr_wait", "Sniping Ranger Stance", "🎯", "class_stance", "sniping_ranger", "Sniping Ranger", "core", "closed_loop", False, "", "motion_lire_common.x", "SR_LobbyWait", None, None),
        ("rena_lobby1", "Elven Grace", "🌟", "idle", "base", "Rena", "core", "closed_loop", False, "", "motion_lire_lobby.x", "LobbyWait1", None, None),
        ("rena_lobby2", "Ranger Poise", "✨", "idle", "base", "Rena", "core", "closed_loop", False, "", "motion_lire_lobby.x", "LobbyWait2", None, None),
        ("rena_nw_win", "Night Watcher Victory", "🏆", "victory", "night_watcher", "Night Watcher", "core", "oneshot_hold", False, "", "motion_lire_nw.x", "RNW_Win", None, None),
        *_std_emotions("rena", "motion_lire_emotion.x", "motion_lire_emotion_deepbow.x", [
            ("kiss", "Blow Kiss", "😘", "/kiss", "motion_lire_emotion.x", "Emotion_Kiss"),
            ("dance", "Classic Dance", "💃", "/dance", "motion_lire_emotion.x", "Emotion_Dance"),
            ("crayonpop", "Jump Pop Dance", "🕺", "/dance2", "motion_lire_emotion_crayonpop_sorted.x", "Emotion_CRAYONPOP"),
            ("bigbang", "Stage Groove", "🎵", "/dance3", "motion_lire_emotion_bigbang.x", "Emotion_BIGBANG"),
            ("apink", "Idol Step", "🎶", "/dance4", "motion_lire_emotion_apink.x", "Emotion_APINK"),
            ("apink_love", "Heart Pose", "💖", "/love", "motion_lire_emotion_apink_love.x", "Emotion_APINK_LOVE"),
        ]),
    ],
    "raven": [
        ("raven_bm_wait", "Blade Master Stance", "👑", "class_stance", "blade_master", "Blade Master", "core", "closed_loop", False, "", "motion_raven_common.x", "RBM_LobbyWait", None, None),
        ("raven_bm_ready", "Blade Master Draw", "⚔️", "class_stance", "blade_master", "Blade Master", "core", "oneshot_hold", False, "", "motion_raven_lobby.x", "RBM_LobbyReadyAction", None, None),
        ("raven_bm_win", "Blade Master Victory", "🏆", "victory", "blade_master", "Blade Master", "core", "oneshot_hold", False, "", "motion_raven_bm.x", "RBM_Win", None, None),
        ("raven_bm_start", "Blade Master Intro", "⚡", "victory", "blade_master", "Blade Master", "core", "oneshot_hold", False, "", "motion_raven_bm.x", "RBM_Start", None, None),
        ("raven_vc_wait", "Veteran Commander Stance", "🔥", "class_stance", "veteran_commander", "Veteran Commander", "core", "closed_loop", False, "", "motion_raven_common.x", "RVC_LobbyWait", None, None),
        ("raven_rf_wait", "Reckless Fist Stance", "💥", "class_stance", "reckless_fist", "Reckless Fist", "core", "closed_loop", False, "", "motion_raven_common.x", "RRF_LobbyWait", None, None),
        ("raven_st_wait", "Sword Taker Stance", "🗡️", "class_stance", "sword_taker", "Sword Taker", "core", "closed_loop", False, "", "motion_raven_common.x", "ST_LobbyWait", None, None),
        ("raven_ot_wait", "Over Taker Stance", "🦾", "class_stance", "over_taker", "Over Taker", "core", "closed_loop", False, "", "motion_raven_common.x", "OT_LobbyWait", None, None),
        ("raven_lobby1", "Crow Commander", "🌟", "idle", "base", "Raven", "core", "closed_loop", False, "", "motion_raven_common.x", "LobbyWait", None, None),
        ("raven_lobby2", "Silent Blade", "🌙", "idle", "base", "Raven", "core", "closed_loop", False, "", "motion_raven_lobby.x", "LobbyWait2", None, None),
        ("raven_vc_win", "Veteran Victory", "🏆", "victory", "veteran_commander", "Veteran Commander", "core", "oneshot_hold", False, "", "motion_raven_vc.x", "RVC_Win", None, None),
        *_std_emotions("raven", "motion_raven_emotion.x", "motion_raven_emotion_deepbow.x", [
            ("dance", "Classic Dance", "🕺", "/dance", "motion_raven_emotion.x", "Emotion_Dance"),
            ("crayonpop", "Jump Pop Dance", "🎵", "/dance2", "motion_raven_emotion_crayonpop_sorted.x", "Emotion_CRAYONPOP"),
            ("bigbang", "Stage Groove", "🎶", "/dance3", "motion_raven_emotion_bigbang.x", "Emotion_BIGBANG"),
            ("apink", "Idol Step", "💫", "/dance4", "motion_raven_emotion_apink.x", "Emotion_APINK"),
            ("apink_love", "Heart Pose", "💖", "/love", "motion_raven_emotion_apink_love.x", "Emotion_APINK_LOVE"),
        ]),
    ],
    "eve": [
        ("eve_ns_wait", "Code: Nemesis Stance", "👑", "class_stance", "code_nemesis", "Code: Nemesis", "core", "closed_loop", False, "", "motion_eve_common.x", "NS_LobbyWait", None, None),
        ("eve_ns_ready", "Nemesis Protocol", "⚡", "class_stance", "code_nemesis", "Code: Nemesis", "core", "oneshot_hold", False, "", "motion_eve_lobby.x", "NS_LobbyReadyAction", None, None),
        ("eve_ns_win", "Nemesis Victory", "🏆", "victory", "code_nemesis", "Code: Nemesis", "core", "oneshot_hold", False, "", "motion_eve_ns.x", "NS_Win", None, None),
        ("eve_ns_start", "Nemesis Intro", "💠", "victory", "code_nemesis", "Code: Nemesis", "core", "oneshot_hold", False, "", "motion_eve_ns.x", "NS_Start", None, None),
        ("eve_eg_wait", "Code: Exotic Stance", "🗡️", "class_stance", "code_exotic", "Code: Exotic", "core", "closed_loop", False, "", "motion_eve_common.x", "EG_LobbyWait", None, None),
        ("eve_at_wait", "Code: Architecture Stance", "🛡️", "class_stance", "code_architecture", "Code: Architecture", "core", "closed_loop", False, "", "motion_eve_common.x", "AT_LobbyWait", None, None),
        ("eve_bs_wait", "Battle Seraph Stance", "✨", "class_stance", "code_battle_seraph", "Battle Seraph", "core", "closed_loop", False, "", "motion_eve_common.x", "BS_LobbyWait", None, None),
        ("eve_pr_wait", "Code: Empress Stance", "👸", "class_stance", "code_empress", "Code: Empress", "core", "closed_loop", False, "", "motion_eve_common.x", "PR_LobbyWait", None, None),
        ("eve_lobby1", "Nasod Queen Hover", "🌟", "idle", "base", "Eve", "core", "closed_loop", False, "", "motion_eve_lobby.x", "LobbyWait1", None, None),
        ("eve_lobby0", "Royal Hover", "💠", "idle", "base", "Eve", "core", "closed_loop", False, "", "motion_eve_common.x", "LobbyWait", None, None),
        *_std_emotions("eve", "motion_eve_emotion.x", "motion_eve_emotion_deepbow.x", [
            ("crayonpop", "Jump Pop Dance", "🕺", "/dance", "motion_eve_emotion_crayonpop_sorted.x", "Emotion_CRAYONPOP"),
            ("bigbang", "Stage Groove", "🎵", "/dance2", "motion_eve_emotion_bigbang.x", "Emotion_BIGBANG"),
            ("apink", "Idol Step", "🎶", "/dance3", "motion_eve_emotion_apink.x", "Emotion_APINK"),
            ("apink_love", "Heart Pose", "💖", "/love", "motion_eve_emotion_apink_love.x", "Emotion_APINK_LOVE"),
        ]),
    ],
    "chung": [
        ("chung_ip_wait", "Iron Paladin Stance", "👑", "class_stance", "iron_paladin", "Iron Paladin", "core", "closed_loop", False, "", "motion_chung_common.x", "CIP_LobbyWait", None, None),
        ("chung_ip_ready", "Paladin Bastion", "🛡️", "class_stance", "iron_paladin", "Iron Paladin", "core", "oneshot_hold", False, "", "motion_chung_lobby.x", "CIP_LobbyReadyAction", None, None),
        ("chung_ip_win", "Iron Paladin Victory", "🏆", "victory", "iron_paladin", "Iron Paladin", "core", "oneshot_hold", False, "", "motion_chung_cip.x", "CIP_Win", None, None),
        ("chung_ip_start", "Iron Paladin Intro", "⚡", "victory", "iron_paladin", "Iron Paladin", "core", "oneshot_hold", False, "", "motion_chung_cip.x", "CIP_Start", None, None),
        ("chung_dc_wait", "Deadly Chaser Stance", "🔫", "class_stance", "deadly_chaser", "Deadly Chaser", "core", "closed_loop", False, "", "motion_chung_common.x", "CDC_LobbyWait", None, None),
        ("chung_tt_wait", "Tactical Trooper Stance", "💣", "class_stance", "tactical_trooper", "Tactical Trooper", "core", "closed_loop", False, "", "motion_chung_common.x", "CTT_LobbyWait", None, None),
        ("chung_fg_wait", "Fury Guardian Stance", "🔨", "class_stance", "fury_guardian", "Fury Guardian", "core", "closed_loop", False, "", "motion_chung_common.x", "CFG_LobbyWait", None, None),
        ("chung_sg_wait", "Shooting Guardian Stance", "🎯", "class_stance", "shooting_guardian", "Shooting Guardian", "core", "closed_loop", False, "", "motion_chung_common.x", "CSG_LobbyWait", None, None),
        ("chung_lobby1", "Guardian Rest", "🌟", "idle", "base", "Chung", "core", "closed_loop", False, "", "motion_chung_lobby.x", "Wait1", None, None),
        ("chung_lobby0", "Hamel Watch", "🛡️", "idle", "base", "Chung", "core", "closed_loop", False, "", "motion_chung_common.x", "LobbyWait", None, None),
        *_std_emotions("chung", "motion_chung_emotion.x", "motion_chung_emotion_deepbow.x", [
            ("crayonpop", "Jump Pop Dance", "🕺", "/dance", "motion_chung_emotion_crayonpop_sorted.x", "Emotion_CRAYONPOP"),
            ("bigbang", "Stage Groove", "🎵", "/dance2", "motion_chung_emotion_bigbang.x", "Emotion_BIGBANG"),
            ("apink", "Idol Step", "🎶", "/dance3", "motion_chung_emotion_apink.x", "Emotion_APINK"),
            ("apink_love", "Heart Pose", "💖", "/love", "motion_chung_emotion_apink_love.x", "Emotion_APINK_LOVE"),
        ]),
    ],
    "ara": [
        ("ara_sd_wait", "Sakra Devanam Stance", "👑", "class_stance", "sakra_devanam", "Sakra Devanam", "core", "closed_loop", False, "", "motion_ara_common.x", "ASD_LobbyWait", None, None),
        ("ara_sd_ready", "Spear Arts Ready", "🐉", "class_stance", "sakra_devanam", "Sakra Devanam", "core", "oneshot_hold", False, "", "motion_ara_lobby.x", "ASD_LobbyReadyAction", None, None),
        ("ara_sd_win", "Sakra Devanam Victory", "🏆", "victory", "sakra_devanam", "Sakra Devanam", "core", "oneshot_hold", False, "", "motion_ara_sd.x", "ASD_Win", None, None),
        ("ara_sd_start", "Sakra Devanam Intro", "🔥", "victory", "sakra_devanam", "Sakra Devanam", "core", "oneshot_hold", False, "", "motion_ara_sd.x", "ASD_Start", None, None),
        ("ara_yr_wait", "Yama Raja Stance", "🦊", "class_stance", "yama_raja", "Yama Raja", "core", "closed_loop", False, "", "motion_ara_common.x", "AYR_LobbyWait", None, None),
        ("ara_lh_wait", "Little Hsien Stance", "✨", "class_stance", "little_hsien", "Little Hsien", "core", "closed_loop", False, "", "motion_ara_common.x", "ALH_LobbyWait", None, None),
        ("ara_ld_wait", "Little Devil Stance", "🌙", "class_stance", "little_devil", "Little Devil", "core", "closed_loop", False, "", "motion_ara_common.x", "ALD_lobbyWait", None, None),
        ("ara_lobby0", "Martial Poise", "🌟", "idle", "base", "Ara", "core", "closed_loop", False, "", "motion_ara_common.x", "LobbyWait", None, None),
        ("ara_boost", "Eun Spirit Stance", "🦊", "idle", "base", "Ara", "core", "closed_loop", False, "", "motion_ara.x", "BoostPowerWait", None, None),
        ("ara_lobby_ready", "Spear Salute", "🏮", "victory", "base", "Ara", "core", "oneshot_hold", False, "", "motion_ara_lobby.x", "LobbyReadyAction", None, None),
        *_std_emotions("ara", "motion_ara_emotion.x", "motion_ara_emotion_deepbow.x", [
            ("crayonpop", "Jump Pop Dance", "🕺", "/dance", "motion_ara_emotion_crayonpop_sorted.x", "Emotion_CRAYONPOP"),
        ]),
    ],
    "elesis": [
        ("elesis_bh_wait", "Blazing Heart Stance", "👑", "class_stance", "blazing_heart", "Blazing Heart", "core", "closed_loop", False, "", "motion_el_common.x", "SPK_LobbyWait", None, None),
        ("elesis_bh_ready", "Pyro Flame Ready", "🔥", "class_stance", "blazing_heart", "Blazing Heart", "core", "oneshot_hold", False, "", "motion_el_lobby.x", "SPK_LobbyReadyaction", None, None),
        ("elesis_bh_win", "Blazing Victory", "🏆", "victory", "blazing_heart", "Blazing Heart", "core", "oneshot_hold", False, "", "motion_el_pk.x", "SPK_Win", None, None),
        ("elesis_bh_start", "Blazing Intro", "💥", "victory", "blazing_heart", "Blazing Heart", "core", "oneshot_hold", False, "", "motion_el_pk.x", "SPK_Start", None, None),
        ("elesis_gm_wait", "Saber / GM Stance", "⚔️", "class_stance", "grand_master", "Grand Master", "core", "closed_loop", False, "", "motion_el_common.x", "SSK_LobbyWait", None, None),
        ("elesis_gm_ready", "Royal Knight Salute", "🛡️", "class_stance", "grand_master", "Grand Master", "core", "oneshot_hold", False, "", "motion_el_lobby.x", "SSK_LobbyReadyaction", None, None),
        ("elesis_gm_win", "Grand Master Victory", "🏆", "victory", "grand_master", "Grand Master", "core", "oneshot_hold", False, "", "motion_el_gm.x", "Win", None, None),
        ("elesis_gm_start", "Grand Master Intro", "🌟", "victory", "grand_master", "Grand Master", "core", "oneshot_hold", False, "", "motion_el_gm.x", "Start", None, None),
        ("elesis_lobby1", "Red Knight Rest", "🌟", "idle", "base", "Elesis", "core", "closed_loop", False, "", "motion_el_lobby.x", "LobbyWait1", None, None),
        ("elesis_w0", "Claymore Guard", "🗡️", "idle", "base", "Elesis", "core", "closed_loop", False, "", "motion_el.x", "Wait_W0", None, None),
        ("elesis_w1", "Crimson Focus", "✨", "idle", "base", "Elesis", "core", "closed_loop", False, "", "motion_el.x", "Wait_W1", None, None),
        *_std_emotions("elesis", "motion_el_emotion.x", None, []),
    ],
}


def _remap_kac_clip_by_bone_name(
    src_clip: KacClip,
    src_ksm: KsmFile,
    field_idx_by_name: dict[str, int],
    export_name: str,
) -> KacClip:
    """Remaps a KSM+KAC clip strictly by lowercased bone name onto `Motion_<Hero>_Field.x` bone indices.
    Eliminates permuted-index corruption across class & emotion motion files (`idxPermDiffs = 10..85`)."""
    src_name_by_idx = {b.index: (b.name or "").lower() for b in src_ksm.bones}
    remapped_tracks: list[KacTrack] = []
    seen_targets: set[int] = set()
    for trk in src_clip.tracks:
        bname = src_name_by_idx.get(trk.bone_index, "")
        dst_idx = field_idx_by_name.get(bname)
        if dst_idx is None or dst_idx in seen_targets:
            continue
        seen_targets.add(dst_idx)
        remapped_tracks.append(
            KacTrack(
                bone_index=dst_idx,
                scale_keys=trk.scale_keys,
                trans_keys=trk.trans_keys,
                rot_keys=trk.rot_keys,
            )
        )
    return KacClip(
        name=export_name,
        clip_type=src_clip.clip_type,
        ticks_per_second=src_clip.ticks_per_second,
        playback_type=src_clip.playback_type,
        tracks=remapped_tracks,
    )


def _xanimset_to_field_kac(
    aset: XAnimSet,
    field_idx_by_name: dict[str, int],
    export_name: str,
) -> KacClip:
    """Converts a DirectX `xof` XAnimSet (e.g. Elesis `motion_el_emotion.x`) into a field-indexed KacClip."""
    tracks: list[KacTrack] = []
    seen_targets: set[int] = set()
    for tr in aset.tracks:
        dst_idx = field_idx_by_name.get((tr.frame_name or "").lower())
        if dst_idx is None or dst_idx in seen_targets:
            continue
        s_keys = [(float(t), v) for t, v in tr.scale_keys]
        t_keys = [(float(t), v) for t, v in tr.trans_keys]
        r_keys = [(float(t), v) for t, v in tr.rot_keys]
        if s_keys or t_keys or r_keys:
            seen_targets.add(dst_idx)
            tracks.append(KacTrack(bone_index=dst_idx, scale_keys=s_keys, trans_keys=t_keys, rot_keys=r_keys))
    tps = aset.ticks_per_second if aset.ticks_per_second > 0 else 4800.0
    return KacClip(name=export_name, clip_type=0, ticks_per_second=tps, playback_type=0, tracks=tracks)


def _measure_clip_xz_drift(clip: KacClip, field_ksm: KsmFile) -> float:
    name_by_idx = {b.index: (b.name or "").lower() for b in field_ksm.bones}
    drift = 0.0
    for trk in clip.tracks:
        if name_by_idx.get(trk.bone_index) in ("bip01", "bip01_pelvis") and trk.trans_keys:
            t0 = trk.trans_keys[0][1]
            for _, tv in trk.trans_keys:
                d = math.hypot(tv[0] - t0[0], tv[2] - t0[2])
                if d > drift:
                    drift = d
    return round(drift, 1)


def extract_all_hero_poses(kom: KomIndex, out_dir: pathlib.Path) -> dict[str, Any]:
    poses_dir = out_dir / "poses"
    poses_dir.mkdir(parents=True, exist_ok=True)

    # Cache parsed KOM motion files per filename
    file_cache: dict[str, tuple[str, Any, dict[str, Any]]] = {}

    def load_motion_clip(filename: str, clip_name: str, field_idx_by_name: dict[str, int], export_name: str) -> KacClip | None:
        fk = filename.lower()
        if fk not in file_cache:
            raw = kom.read_bytes(filename)
            if not raw:
                file_cache[fk] = ("none", None, {})
            elif raw[:4] == b"KSM ":
                k = parse_ksm(raw)
                file_cache[fk] = ("ksm", k, {c.name.lower(): c for c in k.clips})
            elif raw[:4] == b"xof ":
                sc = parse_directx_scene(raw)
                file_cache[fk] = ("xof", sc, {a.name.lower(): a for a in sc.anim_sets})
            else:
                file_cache[fk] = ("none", None, {})
        kind, obj, cmap = file_cache[fk]
        raw_clip = cmap.get(clip_name.lower())
        if raw_clip is None:
            return None
        if kind == "ksm":
            return _remap_kac_clip_by_bone_name(raw_clip, obj, field_idx_by_name, export_name)
        if kind == "xof":
            return _xanimset_to_field_kac(raw_clip, field_idx_by_name, export_name)
        return None

    heroes_manifest: dict[str, Any] = {}
    total_poses = 0
    total_glbs = 0

    for hero_id, field_file in HERO_FIELD_KSM.items():
        field_raw = kom.read_bytes(field_file)
        assert field_raw is not None, f"Missing {field_file}"
        field_ksm = parse_ksm(field_raw)
        field_idx_by_name = {b.name.lower(): b.index for b in field_ksm.bones if b.name}

        core_clips: list[KacClip] = []
        dance_clips: list[KacClip] = []
        loop_close_core: set[str] = set()
        loop_close_dance: set[str] = set()
        strip_xz_core: set[str] = set()
        strip_xz_dance: set[str] = set()
        exported_clip_names: set[str] = set()

        hero_poses: list[dict[str, Any]] = [
            # Built-in instant-load clips already embedded inside field_<hero>.glb
            {
                "id": f"{hero_id}_builtin_wait",
                "heroId": hero_id,
                "classId": "base",
                "classBadge": "Default",
                "category": "idle",
                "label": "Combat Stance",
                "icon": "⚔️",
                "clipName": "Wait",
                "pack": "builtin",
                "playbackMode": "seamless_loop",
                "hideWeapon": False,
                "lockRootXZ": False,
                "durationSec": 1.0,
                "xzDriftCm": 0.0,
            },
            {
                "id": f"{hero_id}_builtin_wait2",
                "heroId": hero_id,
                "classId": "base",
                "classBadge": "Town",
                "category": "idle",
                "label": "Village Relaxed",
                "icon": "🌿",
                "clipName": "Wait2",
                "pack": "builtin",
                "playbackMode": "seamless_loop",
                "hideWeapon": False,
                "lockRootXZ": False,
                "durationSec": 1.0,
                "xzDriftCm": 0.0,
            },
        ]

        for spec in HERO_POSE_CATALOG[hero_id]:
            (
                pid, label, icon, cat, class_id, class_badge, pack, pb_mode,
                hide_wep, slash_cmd, src_file, src_clip, intro_spec, exit_spec
            ) = spec

            export_name = f"Pose_{pid}"
            main_clip = load_motion_clip(src_file, src_clip, field_idx_by_name, export_name)
            if main_clip is None or main_clip.duration_seconds < 0.25 or len(main_clip.tracks) < 10:
                print(f"  [WARN] Skipped missing/stub pose {pid} ({src_file}:{src_clip})")
                continue

            target_list = core_clips if pack == "core" else dance_clips
            target_loop = loop_close_core if pack == "core" else loop_close_dance
            target_strip = strip_xz_core if pack == "core" else strip_xz_dance

            drift_cm = _measure_clip_xz_drift(main_clip, field_ksm)
            lock_xz = drift_cm > 20.0
            if export_name not in exported_clip_names:
                exported_clip_names.add(export_name)
                target_list.append(main_clip)
                if pb_mode in ("seamless_loop", "closed_loop", "intro_loop_exit"):
                    target_loop.add(export_name)
                if lock_xz:
                    target_strip.add(export_name)

            intro_clip_name: str | None = None
            exit_clip_name: str | None = None
            if intro_spec:
                iname = f"Pose_{pid}_Intro"
                iclip = load_motion_clip(intro_spec[0], intro_spec[1], field_idx_by_name, iname)
                if iclip and iclip.duration_seconds >= 0.20:
                    intro_clip_name = iname
                    if iname not in exported_clip_names:
                        exported_clip_names.add(iname)
                        target_list.append(iclip)
                        if _measure_clip_xz_drift(iclip, field_ksm) > 20.0:
                            target_strip.add(iname)
            if exit_spec:
                ename = f"Pose_{pid}_Exit"
                eclip = load_motion_clip(exit_spec[0], exit_spec[1], field_idx_by_name, ename)
                if eclip and eclip.duration_seconds >= 0.20:
                    exit_clip_name = ename
                    if ename not in exported_clip_names:
                        exported_clip_names.add(ename)
                        target_list.append(eclip)
                        if _measure_clip_xz_drift(eclip, field_ksm) > 20.0:
                            target_strip.add(ename)

            entry: dict[str, Any] = {
                "id": pid,
                "heroId": hero_id,
                "classId": class_id,
                "classBadge": class_badge,
                "category": cat,
                "label": label,
                "icon": icon,
                "clipName": export_name,
                "pack": pack,
                "playbackMode": pb_mode,
                "hideWeapon": hide_wep,
                "lockRootXZ": lock_xz,
                "durationSec": round(main_clip.duration_seconds, 2),
                "xzDriftCm": drift_cm,
            }
            if intro_clip_name:
                entry["introClip"] = intro_clip_name
            if exit_clip_name:
                entry["exitClip"] = exit_clip_name
            if slash_cmd:
                entry["slashCommand"] = slash_cmd
            hero_poses.append(entry)

        # Write Core Animation-Only GLB
        core_rel = ""
        core_bytes = 0
        core_sha = ""
        if core_clips:
            glb_bytes = export_pose_pack_glb(
                field_ksm,
                core_clips,
                strip_root_xz_clips=strip_xz_core,
                loop_close_clips=loop_close_core,
            )
            core_rel = f"poses/poses_{hero_id}.glb"
            (out_dir / core_rel).write_bytes(glb_bytes)
            core_bytes = len(glb_bytes)
            core_sha = hashlib.sha256(glb_bytes).hexdigest()
            total_glbs += 1

        # Write Optional Lazy Dance Animation-Only GLB
        dance_rel = ""
        dance_bytes = 0
        dance_sha = ""
        if dance_clips:
            d_bytes = export_pose_pack_glb(
                field_ksm,
                dance_clips,
                strip_root_xz_clips=strip_xz_dance,
                loop_close_clips=loop_close_dance,
            )
            dance_rel = f"poses/poses_{hero_id}_dance.glb"
            (out_dir / dance_rel).write_bytes(d_bytes)
            dance_bytes = len(d_bytes)
            dance_sha = hashlib.sha256(d_bytes).hexdigest()
            total_glbs += 1

        active_cls_id, active_cls_title = HERO_ACTIVE_CLASS[hero_id]
        default_class_pose = next(
            (p["id"] for p in hero_poses if p["classId"] == active_cls_id and p["category"] == "class_stance"),
            f"{hero_id}_builtin_wait2",
        )
        heroes_manifest[hero_id] = {
            "heroId": hero_id,
            "activeClassId": active_cls_id,
            "activeClassTitle": active_cls_title,
            "defaultLobbyPoseId": default_class_pose,
            "corePackPath": core_rel,
            "corePackBytes": core_bytes,
            "corePackSha256": core_sha,
            "dancePackPath": dance_rel,
            "dancePackBytes": dance_bytes,
            "dancePackSha256": dance_sha,
            "poseCount": len(hero_poses),
            "poses": hero_poses,
        }
        total_poses += len(hero_poses)
        print(
            f"  [{hero_id:7s}] {len(hero_poses):2d} poses | "
            f"core={core_bytes/1024:5.1f} KB ({len(core_clips):2d} clips) | "
            f"dance={dance_bytes/1024:5.1f} KB ({len(dance_clips):2d} clips)"
        )

    manifest = {
        "schema_version": 1,
        "hero_count": len(heroes_manifest),
        "total_poses": total_poses,
        "total_pose_glbs": total_glbs,
        "heroes": heroes_manifest,
    }
    manifest_path = poses_dir / "pose_manifest.json"
    manifest_path.write_text(json.dumps(manifest, separators=(",", ":")) + "\n", encoding="utf-8")
    print(f"Wrote {manifest_path} ({total_poses} verified poses across {len(heroes_manifest)} heroes, {total_glbs} lazy Animation-Only GLBs)")
    return manifest


if __name__ == "__main__":
    kom_dir = pathlib.Path(r"c:\Users\media\Downloads\JoySwordCloud\client\data")
    assets_dir = pathlib.Path(__file__).resolve().parents[2] / "staging" / "assets"
    extract_all_hero_poses(KomIndex(kom_dir), assets_dir)
