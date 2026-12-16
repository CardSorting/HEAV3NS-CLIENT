// [LAYER: UI]
//! KOG `KncSecurity` (DES-CBC + HMAC-MD5-80 + KOG padding) and `KSerializer` (`KEvent`) codec
//! for native `x2.exe` TCP protocol compatibility across Center, Login, Game, Channel, and Global.

use cbc::cipher::{block_padding::NoPadding, BlockDecryptMut, BlockEncryptMut, KeyIvInit};
use des::Des;
use flate2::read::ZlibDecoder;
use hmac::{Hmac, Mac};
use md5::Md5;
use std::io::Read;

type DesCbcEnc = cbc::Encryptor<Des>;
type DesCbcDec = cbc::Decryptor<Des>;
type HmacMd5 = Hmac<Md5>;

/// Default `SPI = 0` HMAC-MD5 auth key (`+0x00` in `KSecurityAssociation`, `0x3ba6f8`).
pub const DEFAULT_AUTH_KEY: [u8; 8] = [0xc0, 0xd3, 0xbd, 0xc3, 0xb7, 0xce, 0xb8, 0xb8];
/// Default `SPI = 0` DES-CBC crypto key (`+0x20` in `KSecurityAssociation`, `0x3ba6e4`).
pub const DEFAULT_CRYPTO_KEY: [u8; 8] = [0xc7, 0xd8, 0xc4, 0xbf, 0xb5, 0xe9, 0xc0, 0xfd];

pub const EVENT_HEART_BEAT: u16 = 0x0000;
pub const EVENT_ACCEPT_CONNECTION_NOT: u16 = 0x0001;
pub const EVENT_EGS_CONNECT_REQ: u16 = 0x001a;
pub const EVENT_EGS_CONNECT_ACK: u16 = 0x001b;
pub const EVENT_EGS_VERIFY_ACCOUNT_REQ: u16 = 0x001e;
pub const EVENT_EGS_VERIFY_ACCOUNT_ACK: u16 = 0x001f;
pub const EVENT_ECH_GET_CHANNEL_LIST_REQ: u16 = 0x003e;
pub const EVENT_ECH_GET_CHANNEL_LIST_ACK: u16 = 0x003f;
pub const EVENT_ECH_GET_CHANNEL_LIST_NOT: u16 = 0x0040;
pub const EVENT_ECH_DISCONNECT_REQ: u16 = 0x000b;
pub const EVENT_ECH_DISCONNECT_ACK: u16 = 0x000c;
pub const EVENT_ECH_GET_SERVER_TIME_REQ: u16 = 0x0243;
pub const EVENT_ECH_GET_SERVER_TIME_ACK: u16 = 0x0244;
pub const EVENT_ECH_VERIFY_ACCOUNT_REQ: u16 = 0x027f;
pub const EVENT_ECH_VERIFY_ACCOUNT_ACK: u16 = 0x0280;
pub const EVENT_ECH_SECURITY_AUTH_REQ: u16 = 0x0459;
pub const EVENT_ECH_SECURITY_AUTH_ACK: u16 = 0x045a;
pub const EVENT_ECH_GET_SERVERGROUP_LIST_REQ: u16 = 0x0486;
pub const EVENT_ECH_GET_SERVERGROUP_LIST_ACK: u16 = 0x0487;
pub const EVENT_ECH_GET_SERVERGROUP_LIST_NOT: u16 = 0x0488;
pub const EVENT_ENX_USER_LOGIN_NOT: u16 = 0x01a3;
pub const EVENT_EGS_MY_UNIT_AND_INVENTORY_INFO_LIST_REQ: u16 = 0x0022;
pub const EVENT_EGS_MY_UNIT_AND_INVENTORY_INFO_LIST_ACK: u16 = 0x0023;
pub const EVENT_EGS_CREATE_UNIT_REQ: u16 = 0x0024;
pub const EVENT_EGS_CREATE_UNIT_ACK: u16 = 0x0025;
pub const EVENT_EGS_DELETE_UNIT_REQ: u16 = 0x0026;
pub const EVENT_EGS_DELETE_UNIT_ACK: u16 = 0x0027;
pub const EVENT_EGS_SELECT_UNIT_REQ: u16 = 0x0028;
pub const EVENT_EGS_SELECT_UNIT_ACK: u16 = 0x0029;
pub const EVENT_EGS_SELECT_UNIT_1_NOT: u16 = 0x002a;
pub const EVENT_EGS_SELECT_UNIT_2_NOT: u16 = 0x002b;
pub const EVENT_EGS_SELECT_UNIT_3_NOT: u16 = 0x002c;
pub const EVENT_EGS_SELECT_UNIT_4_NOT: u16 = 0x002d;
pub const EVENT_EGS_SELECT_UNIT_5_NOT: u16 = 0x002e;
pub const EVENT_EGS_GET_MY_INVENTORY_REQ: u16 = 0x002f;
pub const EVENT_EGS_GET_MY_INVENTORY_ACK: u16 = 0x0030;
pub const EVENT_EGS_SELECT_UNIT_INVENTORY_INFO_NOT: u16 = 0x0031;
pub const EVENT_EGS_STATE_CHANGE_SERVER_SELECT_REQ: u16 = 0x0032;
pub const EVENT_EGS_STATE_CHANGE_SERVER_SELECT_ACK: u16 = 0x0033;
pub const EVENT_EGS_SELECT_SERVER_SET_REQ: u16 = 0x0036;
pub const EVENT_EGS_SELECT_SERVER_SET_ACK: u16 = 0x0037;
pub const EVENT_EGS_OPEN_PVP_ROOM_LIST_REQ: u16 = 0x0049;
pub const EVENT_EGS_OPEN_PVP_ROOM_LIST_ACK: u16 = 0x004a;
pub const EVENT_EGS_CHANGE_PVP_ROOM_LIST_REQ: u16 = 0x004b;
pub const EVENT_EGS_CHANGE_PVP_ROOM_LIST_ACK: u16 = 0x004c;
pub const EVENT_EGS_ROOM_LIST_REQ: u16 = 0x0050;
pub const EVENT_EGS_ROOM_LIST_ACK: u16 = 0x0051;
pub const EVENT_EGS_CREATE_ROOM_REQ: u16 = 0x005b;
pub const EVENT_EGS_CREATE_ROOM_ACK: u16 = 0x005c;
pub const EVENT_EGS_CREATE_TUTORIAL_ROOM_REQ: u16 = 0x005d;
pub const EVENT_EGS_CREATE_TUTORIAL_ROOM_ACK: u16 = 0x005e;
pub const EVENT_EGS_JOIN_ROOM_REQ: u16 = 0x005f;
pub const EVENT_EGS_JOIN_ROOM_ACK: u16 = 0x0060;
pub const EVENT_EGS_QUICK_JOIN_REQ: u16 = 0x0065;
pub const EVENT_EGS_QUICK_JOIN_ACK: u16 = 0x0066;
pub const EVENT_EGS_LEAVE_ROOM_REQ: u16 = 0x0067;
pub const EVENT_EGS_LEAVE_ROOM_ACK: u16 = 0x0068;
pub const EVENT_EGS_CHANGE_TEAM_REQ: u16 = 0x0073;
pub const EVENT_EGS_CHANGE_TEAM_ACK: u16 = 0x0074;
pub const EVENT_EGS_CHANGE_TEAM_NOT: u16 = 0x0075;
pub const EVENT_EGS_CHANGE_READY_REQ: u16 = 0x0076;
pub const EVENT_EGS_CHANGE_READY_ACK: u16 = 0x0077;
pub const EVENT_EGS_CHANGE_READY_NOT: u16 = 0x0078;
pub const EVENT_EGS_CHANGE_PITIN_REQ: u16 = 0x0079;
pub const EVENT_EGS_CHANGE_PITIN_ACK: u16 = 0x007a;
pub const EVENT_EGS_CHANGE_PITIN_NOT: u16 = 0x007b;
pub const EVENT_EGS_CHANGE_MAP_REQ: u16 = 0x007c;
pub const EVENT_EGS_CHANGE_MAP_ACK: u16 = 0x007d;
pub const EVENT_EGS_CHANGE_MAP_NOT: u16 = 0x007e;
pub const EVENT_EGS_CHANGE_SLOT_OPEN_REQ: u16 = 0x007f;
pub const EVENT_EGS_CHANGE_SLOT_OPEN_ACK: u16 = 0x0080;
pub const EVENT_EGS_CHANGE_SLOT_OPEN_NOT: u16 = 0x0081;
pub const EVENT_EGS_CHANGE_PLAY_TIME_LIMIT_REQ: u16 = 0x0082;
pub const EVENT_EGS_CHANGE_PLAY_TIME_LIMIT_ACK: u16 = 0x0083;
pub const EVENT_EGS_CHANGE_PLAY_TIME_LIMIT_NOT: u16 = 0x0084;
pub const EVENT_EGS_CHANGE_WINNING_NUM_KILL_REQ: u16 = 0x0085;
pub const EVENT_EGS_CHANGE_WINNING_NUM_KILL_ACK: u16 = 0x0086;
pub const EVENT_EGS_CHANGE_WINNING_NUM_KILL_NOT: u16 = 0x0087;
pub const EVENT_EGS_STATE_CHANGE_GAME_START_REQ: u16 = 0x008e;
pub const EVENT_EGS_STATE_CHANGE_GAME_START_ACK: u16 = 0x008f;
pub const EVENT_EGS_STATE_CHANGE_GAME_START_NOT: u16 = 0x0090;
pub const EVENT_EGS_CHAT_REQ: u16 = 0x0088;
pub const EVENT_EGS_CHAT_ACK: u16 = 0x0089;
pub const EVENT_EGS_CHAT_NOT: u16 = 0x008a;
pub const EVENT_EGS_GAME_LOADING_REQ: u16 = 0x0094;
pub const EVENT_EGS_GAME_LOADING_ACK: u16 = 0x0095;
pub const EVENT_EGS_GAME_LOADING_NOT: u16 = 0x0096;
pub const EVENT_EGS_GAME_LOADING_ALL_UNIT_OK_NOT: u16 = 0x0097;
pub const EVENT_EGS_GAME_P2P_CONNECT_RESULT_REQ: u16 = 0x0098;
pub const EVENT_EGS_GAME_P2P_CONNECT_RESULT_ACK: u16 = 0x0099;
pub const EVENT_EGS_PLAY_START_NOT: u16 = 0x009a;
pub const EVENT_EGS_CURRENT_TEAM_KILL_SCORE_NOT: u16 = 0x009f;
pub const EVENT_EGS_REMAINING_PLAY_TIME_NOT: u16 = 0x00a0;
pub const EVENT_EGS_MY_USER_UNIT_INFO_TO_SERVER_REQ: u16 = 0x00a2;
pub const EVENT_EGS_MY_USER_UNIT_INFO_TO_SERVER_ACK: u16 = 0x00a3;
pub const EVENT_EGS_DUNGEON_PLAY_INFO_TO_SERVER_NOT: u16 = 0x00a4;
pub const EVENT_EGS_USER_UNIT_RE_BIRTH_POS_REQ: u16 = 0x00a5;
pub const EVENT_EGS_USER_UNIT_RE_BIRTH_POS_ACK: u16 = 0x00a6;
pub const EVENT_EGS_USER_UNIT_RE_BIRTH_POS_NOT: u16 = 0x00a7;
pub const EVENT_EGS_USER_UNIT_DIE_REQ: u16 = 0x00ab;
pub const EVENT_EGS_USER_UNIT_DIE_ACK: u16 = 0x00ac;
pub const EVENT_EGS_USER_UNIT_DIE_NOT: u16 = 0x00ad;
pub const EVENT_EGS_USER_UNIT_DIE_COMPLETE_REQ: u16 = 0x00ae;
pub const EVENT_EGS_USER_UNIT_DIE_COMPLETE_ACK: u16 = 0x00af;
pub const EVENT_EGS_USER_UNIT_DIE_COMPLETE_NOT: u16 = 0x00b0;
pub const EVENT_EGS_NPC_UNIT_CREATE_REQ: u16 = 0x00b1;
pub const EVENT_EGS_NPC_UNIT_CREATE_ACK: u16 = 0x00b2;
pub const EVENT_EGS_NPC_UNIT_CREATE_NOT: u16 = 0x00b3;
pub const EVENT_EGS_NPC_UNIT_DIE_REQ: u16 = 0x00b4;
pub const EVENT_EGS_NPC_UNIT_DIE_ACK: u16 = 0x00b5;
pub const EVENT_EGS_NPC_UNIT_DIE_NOT: u16 = 0x00b6;
pub const EVENT_EGS_DUNGEON_STAGE_LOAD_REQ: u16 = 0x00b7;
pub const EVENT_EGS_DUNGEON_STAGE_LOAD_ACK: u16 = 0x00b8;
pub const EVENT_EGS_DUNGEON_STAGE_LOAD_NOT: u16 = 0x00b9;
pub const EVENT_EGS_DUNGEON_STAGE_LOAD_COMPLETE_REQ: u16 = 0x00ba;
pub const EVENT_EGS_DUNGEON_STAGE_LOAD_COMPLETE_ACK: u16 = 0x00bb;
pub const EVENT_EGS_DUNGEON_STAGE_LOAD_COMPLETE_NOT: u16 = 0x00bc;
pub const EVENT_EGS_DUNGEON_STAGE_START_NOT: u16 = 0x00bd;
pub const EVENT_EGS_DUNGEON_SUB_STAGE_OPEN_REQ: u16 = 0x00be;
pub const EVENT_EGS_DUNGEON_SUB_STAGE_OPEN_ACK: u16 = 0x00bf;
pub const EVENT_EGS_DUNGEON_SUB_STAGE_OPEN_NOT: u16 = 0x00c0;
pub const EVENT_EGS_DUNGEON_SUB_STAGE_GO_NEXT_REQ: u16 = 0x00c1;
pub const EVENT_EGS_DUNGEON_SUB_STAGE_GO_NEXT_ACK: u16 = 0x00c2;
pub const EVENT_EGS_DUNGEON_SUB_STAGE_GO_NEXT_ALL_NOT: u16 = 0x00c3;
pub const EVENT_EGS_DUNGEON_SUB_STAGE_LOAD_COMPLETE_REQ: u16 = 0x00c4;
pub const EVENT_EGS_DUNGEON_SUB_STAGE_LOAD_COMPLETE_ACK: u16 = 0x00c5;
pub const EVENT_EGS_DUNGEON_SUB_STAGE_START_NOT: u16 = 0x00c6;
pub const EVENT_EGS_END_GAME_REQ: u16 = 0x00c7;
pub const EVENT_EGS_END_GAME_ACK: u16 = 0x00c8;
pub const EVENT_EGS_END_GAME_DUNGEON_RESULT_DATA_NOT: u16 = 0x00ca;
pub const EVENT_EGS_END_GAME_PVP_RESULT_DATA_NOT: u16 = 0x00cb;
pub const EVENT_EGS_STATE_CHANGE_RESULT_REQ: u16 = 0x00cc;
pub const EVENT_EGS_STATE_CHANGE_RESULT_ACK: u16 = 0x00cd;
pub const EVENT_EGS_STATE_CHANGE_RESULT_NOT: u16 = 0x00ce;
pub const EVENT_EGS_START_REWARD_BOX_SELECT_REQ: u16 = 0x00cf;
pub const EVENT_EGS_START_REWARD_BOX_SELECT_ACK: u16 = 0x00d0;
pub const EVENT_EGS_START_REWARD_BOX_SELECT_NOT: u16 = 0x00d1;
pub const EVENT_EGS_SELECT_REWARD_BOX_REQ: u16 = 0x00d2;
pub const EVENT_EGS_SELECT_REWARD_BOX_ACK: u16 = 0x00d3;
pub const EVENT_EGS_SELECT_REWARD_BOX_NOT: u16 = 0x00d4;
pub const EVENT_EGS_DROP_ITEM_NOT: u16 = 0x00d8;
pub const EVENT_EGS_GET_ITEM_REQ: u16 = 0x00d9;
pub const EVENT_EGS_GET_ITEM_ACK: u16 = 0x00da;
pub const EVENT_EGS_GET_ITEM_NOT: u16 = 0x00db;
pub const EVENT_EGS_GET_ITEM_REALTIME_NOT: u16 = 0x00dc;
pub const EVENT_EGS_GET_ITEM_TEMP_INVENTORY_NOT: u16 = 0x00dd;
pub const EVENT_EGS_CHANGE_DUNGEON_DIFFICULTY_REQ: u16 = 0x00d5;
pub const EVENT_EGS_CHANGE_DUNGEON_DIFFICULTY_ACK: u16 = 0x00d6;
pub const EVENT_EGS_CHANGE_DUNGEON_DIFFICULTY_NOT: u16 = 0x00d7;
pub const EVENT_EGS_UPDATE_UNIT_INFO_NOT: u16 = 0x00e2;
pub const EVENT_EGS_CLIENT_QUIT_REQ: u16 = 0x00e9;
pub const EVENT_EGS_CLIENT_QUIT_ACK: u16 = 0x00ea;
pub const EVENT_EGS_CHANGE_WINDOW_ACTIVE_NOT: u16 = 0x00ed;
pub const EVENT_EGS_BUY_ED_ITEM_REQ: u16 = 0x00ef;
pub const EVENT_EGS_BUY_ED_ITEM_ACK: u16 = 0x00f0;
pub const EVENT_EGS_SELL_ED_ITEM_REQ: u16 = 0x00f1;
pub const EVENT_EGS_SELL_ED_ITEM_ACK: u16 = 0x00f2;
pub const EVENT_EGS_QUEST_REQ: u16 = 0x00f3;
pub const EVENT_EGS_QUEST_ACK: u16 = 0x00f4;
pub const EVENT_EGS_NEW_QUEST_NOT: u16 = 0x00f5;
pub const EVENT_EGS_UPDATE_QUEST_NOT: u16 = 0x00f8;
pub const EVENT_EGS_QUEST_COMPLETE_REQ: u16 = 0x00f9;
pub const EVENT_EGS_QUEST_COMPLETE_ACK: u16 = 0x00fa;
pub const EVENT_EGS_QUEST_ADMIN_COMPLETE_REQ: u16 = 0x00fb;
pub const EVENT_EGS_ALL_COMPLETED_QUEST_COMPLETE_REQ: u16 = 0x00fd;
pub const EVENT_EGS_ALL_COMPLETED_QUEST_COMPLETE_ACK: u16 = 0x00fe;
pub const EVENT_EGS_GIVE_UP_QUEST_REQ: u16 = 0x00ff;
pub const EVENT_EGS_GATHER_GIVE_UP_QUEST_REQ: u16 = 0x0100;
pub const EVENT_EGS_GIVE_UP_QUEST_ACK: u16 = 0x0101;
pub const EVENT_EGS_TALK_WITH_NPC_REQ: u16 = 0x0102;
pub const EVENT_EGS_TALK_WITH_NPC_ACK: u16 = 0x0103;
pub const EVENT_EGS_CHANGE_INVENTORY_SLOT_ITEM_REQ: u16 = 0x0109;
pub const EVENT_EGS_CHANGE_INVENTORY_SLOT_ITEM_ACK: u16 = 0x010a;
pub const EVENT_EGS_DELETE_ITEM_REQ: u16 = 0x010f;
pub const EVENT_EGS_DELETE_ITEM_ACK: u16 = 0x0110;
pub const EVENT_EGS_RESULT_SUCCESS_REQ: u16 = 0x0116;
pub const EVENT_EGS_RESULT_SUCCESS_ACK: u16 = 0x0117;
pub const EVENT_EGS_RESULT_ALL_UNIT_SUCCESS_NOT: u16 = 0x0118;
/// Quick-slot consumable use (`x2.exe 0x32ff27b0 -> 0x32ff2800 / 0x32aa7eb0` + `0x32ff07e0 / 0x32a937b0`;
/// `GameServer.exe 0x99dc30`, `0x9953ed`, `0xb5bc00`).
pub const EVENT_EGS_USE_QUICK_SLOT_REQ: u16 = 0x0119;
pub const EVENT_EGS_USE_QUICK_SLOT_ACK: u16 = 0x011a;
pub const EVENT_EGS_USE_QUICK_SLOT_NOT: u16 = 0x011b;
pub const EVENT_EGS_GET_SKILL_REQ: u16 = 0x0126;
pub const EVENT_EGS_GET_SKILL_ACK: u16 = 0x0127;
pub const EVENT_EGS_CHANGE_SKILL_SLOT_REQ: u16 = 0x0128;
pub const EVENT_EGS_CHANGE_SKILL_SLOT_ACK: u16 = 0x0129;
pub const EVENT_EGS_INIT_SKILL_TREE_REQ: u16 = 0x012f;
pub const EVENT_EGS_INIT_SKILL_TREE_ACK: u16 = 0x0130;
pub const EVENT_EGS_RESET_SKILL_REQ: u16 = 0x0131;
pub const EVENT_EGS_RESET_SKILL_ACK: u16 = 0x0132;
/// Party / Quick Start / Auto Party dungeon launch (`x2.exe 0x32d4fd10`): saves Village/BattleField
/// return position and unconditionally transitions to `XS_DUNGEON_GAME` (`0xb`) without `0x03ed`'s
/// dungeon-only fade-to-black screen trap.
pub const EVENT_EGS_PARTY_GAME_START_NOT: u16 = 0x0150;
pub const EVENT_EGS_PARTY_GAME_START_OPINION_CHECK_REPLY_NOT: u16 = 0x0152;
pub const EVENT_EGS_PARTY_CHANGE_GET_ITEM_TYPE_REQ: u16 = 0x015a;
pub const EVENT_EGS_PARTY_CHANGE_GET_ITEM_TYPE_ACK: u16 = 0x015b;
pub const EVENT_EGS_PARTY_CHANGE_GET_ITEM_TYPE_NOT: u16 = 0x015c;
pub const EVENT_EGS_PARTY_CHANGE_NUM_OF_PER_REQ: u16 = 0x015d;
pub const EVENT_EGS_PARTY_CHANGE_NUM_OF_PER_ACK: u16 = 0x015e;
pub const EVENT_EGS_PARTY_CHANGE_NUM_OF_PER_NOT: u16 = 0x015f;
pub const EVENT_EGS_RESURRECT_TO_CONTINUE_DUNGEON_REQ: u16 = 0x0166;
pub const EVENT_EGS_RESURRECT_TO_CONTINUE_DUNGEON_ACK: u16 = 0x0167;
pub const EVENT_EGS_RESURRECT_TO_CONTINUE_DUNGEON_NOT: u16 = 0x0168;
pub const EVENT_EGS_NEW_BLACKLIST_USER_REQ: u16 = 0x0169;
pub const EVENT_EGS_NEW_BLACKLIST_USER_ACK: u16 = 0x016a;
pub const EVENT_EGS_DEL_BLACKLIST_USER_REQ: u16 = 0x016b;
pub const EVENT_EGS_DEL_BLACKLIST_USER_ACK: u16 = 0x016c;
pub const EVENT_EGS_KNM_REQUEST_NEW_FRIEND_INFO_REQ: u16 = 0x0172;
pub const EVENT_EGS_KNM_REQUEST_NEW_FRIEND_INFO_ACK: u16 = 0x0173;
pub const EVENT_EGS_KNM_INVITE_REQ: u16 = 0x0174;
pub const EVENT_EGS_KNM_INVITE_ACK: u16 = 0x0175;
pub const EVENT_EGS_KNM_INVITE_NOT: u16 = 0x0176;
pub const EVENT_EGS_KNM_INVITE_RESULT_NOT: u16 = 0x0177;
pub const EVENT_EGS_KNM_TOGETHER_REQ: u16 = 0x0178;
pub const EVENT_EGS_KNM_TOGETHER_ACK: u16 = 0x0179;
pub const EVENT_EGS_REPAIR_ITEM_REQ: u16 = 0x0192;
pub const EVENT_EGS_REPAIR_ITEM_ACK: u16 = 0x0193;
pub const EVENT_EGS_REPAIR_ITEM_NOT: u16 = 0x0194;
pub const EVENT_EGS_CREATE_TC_ROOM_REQ: u16 = 0x0195;
pub const EVENT_EGS_CREATE_TC_ROOM_ACK: u16 = 0x0196;
pub const EVENT_EGS_END_TC_GAME_REQ: u16 = 0x0197;
pub const EVENT_EGS_END_TC_GAME_ACK: u16 = 0x0198;
pub const EVENT_EGS_SET_TC_REMAINING_TIME_REQ: u16 = 0x0199;
pub const EVENT_EGS_SET_TC_REMAINING_TIME_ACK: u16 = 0x019a;
pub const EVENT_EGS_OPEN_RANDOM_ITEM_REQ: u16 = 0x019d;
pub const EVENT_EGS_OPEN_RANDOM_ITEM_ACK: u16 = 0x019e;
pub const EVENT_EGS_ITEM_MANUFACTURE_REQ: u16 = 0x019f;
pub const EVENT_EGS_ITEM_MANUFACTURE_ACK: u16 = 0x01a0;
pub const EVENT_EGS_FRAME_AVERAGE_REQ: u16 = 0x01ad;
pub const EVENT_EGS_FRAME_AVERAGE_ACK: u16 = 0x01ae;
pub const EVENT_EGS_CHECK_BALANCE_REQ: u16 = 0x01b7;
pub const EVENT_EGS_CHECK_BALANCE_ACK: u16 = 0x01b8;
pub const EVENT_EGS_RESOLVE_ITEM_REQ: u16 = 0x01cc;
pub const EVENT_EGS_RESOLVE_ITEM_ACK: u16 = 0x01cd;
pub const EVENT_EGS_RECOMMEND_USER_REQ: u16 = 0x01d3;
pub const EVENT_EGS_RECOMMEND_USER_ACK: u16 = 0x01d4;
pub const EVENT_EGS_GET_POST_LETTER_LIST_REQ: u16 = 0x01d8;
pub const EVENT_EGS_GET_POST_LETTER_LIST_ACK: u16 = 0x01d9;
pub const EVENT_EGS_NEW_POST_LETTER_INFO_NOT: u16 = 0x01da;
pub const EVENT_EGS_SEND_LETTER_REQ: u16 = 0x01db;
pub const EVENT_EGS_SEND_LETTER_ACK: u16 = 0x01dc;
pub const EVENT_EGS_RECEIVE_LETTER_NOT: u16 = 0x01dd;
pub const EVENT_EGS_READ_LETTER_REQ: u16 = 0x01de;
pub const EVENT_EGS_READ_LETTER_ACK: u16 = 0x01df;
pub const EVENT_EGS_GET_ITEM_FROM_LETTER_REQ: u16 = 0x01e0;
pub const EVENT_EGS_GET_ITEM_FROM_LETTER_ACK: u16 = 0x01e1;
pub const EVENT_EGS_DELETE_LETTER_REQ: u16 = 0x01e2;
pub const EVENT_EGS_DELETE_LETTER_ACK: u16 = 0x01e3;
pub const EVENT_EGS_RENEWAL_LETTER_REQ: u16 = 0x01e4;
pub const EVENT_EGS_RENEWAL_LETTER_ACK: u16 = 0x01e5;
pub const EVENT_EGS_RESTORE_SPIRIT_NOT: u16 = 0x01e6;
pub const EVENT_EGS_BUY_CASH_ITEM_REQ: u16 = 0x01e9;
pub const EVENT_EGS_BUY_CASH_ITEM_ACK: u16 = 0x01ea;
pub const EVENT_EGS_PRESENT_CASH_ITEM_REQ: u16 = 0x01eb;
pub const EVENT_EGS_PRESENT_CASH_ITEM_ACK: u16 = 0x01ec;
/// Legacy compatibility aliases (0x01e9..0x01ec are BUY/PRESENT in x2.exe).
pub const EVENT_EGS_CASH_SHOP_WISH_LIST_REQ: u16 = EVENT_EGS_BUY_CASH_ITEM_REQ;
pub const EVENT_EGS_CASH_SHOP_WISH_LIST_ACK: u16 = EVENT_EGS_BUY_CASH_ITEM_ACK;
pub const EVENT_EGS_CASH_SHOP_WISH_LIST_EDIT_REQ: u16 = EVENT_EGS_PRESENT_CASH_ITEM_REQ;
pub const EVENT_EGS_CASH_SHOP_WISH_LIST_EDIT_ACK: u16 = EVENT_EGS_PRESENT_CASH_ITEM_ACK;
pub const EVENT_EGS_CURRENT_TIME_REQ: u16 = 0x01fb;
pub const EVENT_EGS_CURRENT_TIME_ACK: u16 = 0x01fc;
pub const EVENT_EGS_GET_WISH_LIST_REQ: u16 = 0x01fd;
pub const EVENT_EGS_GET_WISH_LIST_ACK: u16 = 0x01fe;
pub const EVENT_EGS_MODIFY_WISH_LIST_REQ: u16 = 0x01ff;
pub const EVENT_EGS_MODIFY_WISH_LIST_ACK: u16 = 0x0200;
pub const EVENT_EGS_CASH_SHOP_HOT_LIST_REQ: u16 = EVENT_EGS_GET_WISH_LIST_REQ;
pub const EVENT_EGS_CASH_SHOP_HOT_LIST_ACK: u16 = EVENT_EGS_GET_WISH_LIST_ACK;
pub const EVENT_EGS_CASH_SHOP_RECOMMEND_LIST_REQ: u16 = EVENT_EGS_MODIFY_WISH_LIST_REQ;
pub const EVENT_EGS_CASH_SHOP_RECOMMEND_LIST_ACK: u16 = EVENT_EGS_MODIFY_WISH_LIST_ACK;
pub const EVENT_EGS_GET_PURCHASED_PACKAGE_CASH_ITEM_REQ: u16 = 0x0205;
pub const EVENT_EGS_GET_PURCHASED_PACKAGE_CASH_ITEM_ACK: u16 = 0x0206;
pub const EVENT_EGS_EQUIP_TITLE_REQ: u16 = 0x021f;
pub const EVENT_EGS_EQUIP_TITLE_ACK: u16 = 0x0220;
pub const EVENT_EGS_TITLE_EXPIRATION_NOT: u16 = 0x0221;
pub const EVENT_EGS_NEW_MISSION_NOT: u16 = 0x0222;
pub const EVENT_EGS_UPDATE_MISSION_INFO_NOT: u16 = 0x0223;
pub const EVENT_EGS_REWARD_TITLE_NOT: u16 = 0x0224;
pub const EVENT_EGS_CASH_SHOP_COUPON_LIST_REQ: u16 = EVENT_EGS_GET_PURCHASED_PACKAGE_CASH_ITEM_REQ;
pub const EVENT_EGS_CASH_SHOP_COUPON_LIST_ACK: u16 = EVENT_EGS_GET_PURCHASED_PACKAGE_CASH_ITEM_ACK;
pub const EVENT_EGS_STOP_DUNGEON_CONTINUE_TIME_REQ: u16 = 0x0207;
pub const EVENT_EGS_STOP_DUNGEON_CONTINUE_TIME_ACK: u16 = 0x0208;
/// Ranking board query (`x2.exe 0x3306f320`, `0x32a965f0`: `i32 m_iRankingType, u32 m_uiViewPage`).
pub const EVENT_EGS_GET_RANKING_INFO_REQ: u16 = 0x020e;
/// Ranking board response (`x2.exe 0x32aad5d0`, `0x32a89e10`: Henir/Dungeon/PvP ranking pages).
pub const EVENT_EGS_GET_RANKING_INFO_ACK: u16 = 0x020f;
pub const EVENT_EGS_USE_ITEM_IN_INVENTORY_REQ: u16 = 0x0225;
pub const EVENT_EGS_USE_ITEM_IN_INVENTORY_ACK: u16 = 0x0226;
pub const EVENT_EGS_ITEM_EXCHANGE_REQ: u16 = 0x022f;
pub const EVENT_EGS_ITEM_EXCHANGE_ACK: u16 = 0x0230;
pub const EVENT_EGS_STATE_CHANGE_FIELD_REQ: u16 = 0x0231;
pub const EVENT_EGS_STATE_CHANGE_FIELD_ACK: u16 = 0x0232;
pub const EVENT_EGS_FIELD_LOADING_COMPLETE_REQ: u16 = 0x0233;
pub const EVENT_EGS_FIELD_LOADING_COMPLETE_ACK: u16 = 0x0234;
pub const EVENT_EGS_FIELD_UNIT_SYNC_DATA_NOT: u16 = 0x0237;
pub const EVENT_EGS_COMMUNITY_USER_LIST_REQ: u16 = 0x023b;
pub const EVENT_EGS_COMMUNITY_USER_LIST_ACK: u16 = 0x023c;
pub const EVENT_EGS_OPTION_UPDATE_REQ: u16 = 0x023d;
pub const EVENT_EGS_OPTION_UPDATE_ACK: u16 = 0x023e;
pub const EVENT_EGS_DISCONNECT_FOR_SERVER_SELECT_REQ: u16 = 0x023f;
pub const EVENT_EGS_DISCONNECT_FOR_SERVER_SELECT_ACK: u16 = 0x0240;
pub const EVENT_EGS_UPDATE_FRIEND_INFO_REQ: u16 = 0x0245;
pub const EVENT_EGS_UPDATE_FRIEND_INFO_ACK: u16 = 0x0246;
pub const EVENT_EGS_GET_MY_MESSENGER_SN_REQ: u16 = 0x0248;
pub const EVENT_EGS_GET_MY_MESSENGER_SN_ACK: u16 = 0x0249;
pub const EVENT_EGS_DECREASE_SPIRIT_NOT: u16 = 0x024d;
pub const EVENT_EGS_USE_MEGAPHONE_REQ: u16 = 0x024e;
pub const EVENT_EGS_USE_MEGAPHONE_ACK: u16 = 0x024f;
pub const EVENT_EGS_MEGAPHONE_MESSAGE_NOT: u16 = 0x0250;
pub const EVENT_EGS_REQUEST_FRIEND_REQ: u16 = 0x0254;
pub const EVENT_EGS_REQUEST_FRIEND_ACK: u16 = 0x0255;
pub const EVENT_EGS_REQUEST_FRIEND_NOT: u16 = 0x0256;
pub const EVENT_EGS_ACCEPT_FRIEND_REQ: u16 = 0x0257;
pub const EVENT_EGS_ACCEPT_FRIEND_ACK: u16 = 0x0258;
pub const EVENT_EGS_ACCEPT_FRIEND_NOT: u16 = 0x0259;
pub const EVENT_EGS_DENY_FRIEND_REQ: u16 = 0x025a;
pub const EVENT_EGS_DENY_FRIEND_ACK: u16 = 0x025b;
pub const EVENT_EGS_DENY_FRIEND_NOT: u16 = 0x025c;
pub const EVENT_EGS_BLOCK_FRIEND_REQ: u16 = 0x025d;
pub const EVENT_EGS_BLOCK_FRIEND_ACK: u16 = 0x025e;
pub const EVENT_EGS_BLOCK_FRIEND_NOT: u16 = 0x025f;
pub const EVENT_EGS_UNBLOCK_FRIEND_REQ: u16 = 0x0260;
pub const EVENT_EGS_UNBLOCK_FRIEND_ACK: u16 = 0x0261;
pub const EVENT_EGS_UNBLOCK_FRIEND_NOT: u16 = 0x0262;
pub const EVENT_EGS_DELETE_FRIEND_REQ: u16 = 0x0263;
pub const EVENT_EGS_DELETE_FRIEND_ACK: u16 = 0x0264;
pub const EVENT_EGS_DELETE_FRIEND_NOT: u16 = 0x0265;
pub const EVENT_EGS_MOVE_FRIEND_REQ: u16 = 0x0266;
pub const EVENT_EGS_MOVE_FRIEND_ACK: u16 = 0x0267;
pub const EVENT_EGS_MAKE_FRIEND_GROUP_REQ: u16 = 0x0268;
pub const EVENT_EGS_MAKE_FRIEND_GROUP_ACK: u16 = 0x0269;
pub const EVENT_EGS_RENAME_FRIEND_GROUP_REQ: u16 = 0x026a;
pub const EVENT_EGS_RENAME_FRIEND_GROUP_ACK: u16 = 0x026b;
pub const EVENT_EGS_DELETE_FRIEND_GROUP_REQ: u16 = 0x026c;
pub const EVENT_EGS_DELETE_FRIEND_GROUP_ACK: u16 = 0x026d;
pub const EVENT_EGS_FRIEND_POSITION_UPDATE_NOT: u16 = 0x026e;
pub const EVENT_EGS_DUNGEON_SECRET_STAGE_REQ: u16 = 0x026f;
pub const EVENT_EGS_DUNGEON_SECRET_STAGE_ACK: u16 = 0x0270;
pub const EVENT_EGS_DUNGEON_SECRET_STAGE_ENTER_CHECK_NOT: u16 = 0x0271;
pub const EVENT_EGS_DUNGEON_SECRET_STAGE_ENTER_SELECT_NOT: u16 = 0x0272;
pub const EVENT_EGS_DUNGEON_SECRET_STAGE_ENTER_RESULT_NOT: u16 = 0x0273;
pub const EVENT_EGS_CHANGE_INVENTORY_SLOT_NOT: u16 = 0x027e;
pub const EVENT_EGS_CREATE_GUILD_REQ: u16 = 0x0281;
pub const EVENT_EGS_CREATE_GUILD_ACK: u16 = 0x0282;
pub const EVENT_EGS_GUILD_INFO_NOT: u16 = 0x0283;
pub const EVENT_EGS_GET_GUILD_USER_LIST_REQ: u16 = 0x0284;
pub const EVENT_EGS_GET_GUILD_USER_LIST_ACK: u16 = 0x0285;
pub const EVENT_EGS_GUILD_MEMBER_INFO_NOT: u16 = 0x0286;
pub const EVENT_EGS_GUILD_MESSAGE_NOT: u16 = 0x0287;
pub const EVENT_EGS_INVITE_GUILD_REQ: u16 = 0x0288;
pub const EVENT_EGS_INVITE_GUILD_ACK: u16 = 0x0289;
pub const EVENT_EGS_INVITE_GUILD_NOT: u16 = 0x028a;
pub const EVENT_EGS_INVITE_GUILD_REPLY_REQ: u16 = 0x028b;
pub const EVENT_EGS_INVITE_GUILD_REPLY_ACK: u16 = 0x028c;
pub const EVENT_EGS_INVITE_GUILD_REPLY_DENY_NOT: u16 = 0x028d;
pub const EVENT_EGS_JOIN_GUILD_SUCCESS_NOT: u16 = 0x028e;
pub const EVENT_EGS_CHANGE_GUILD_MEMBER_GRADE_REQ: u16 = 0x028f;
pub const EVENT_EGS_CHANGE_GUILD_MEMBER_GRADE_ACK: u16 = 0x0290;
pub const EVENT_EGS_CHANGE_GUILD_MESSAGE_REQ: u16 = 0x0291;
pub const EVENT_EGS_CHANGE_GUILD_MESSAGE_ACK: u16 = 0x0292;
pub const EVENT_EGS_KICK_GUILD_MEMBER_REQ: u16 = 0x0293;
pub const EVENT_EGS_KICK_GUILD_MEMBER_ACK: u16 = 0x0294;
pub const EVENT_EGS_CHANGE_GUILD_MEMBER_MESSAGE_REQ: u16 = 0x0295;
pub const EVENT_EGS_CHANGE_GUILD_MEMBER_MESSAGE_ACK: u16 = 0x0296;
pub const EVENT_EGS_DISBAND_GUILD_REQ: u16 = 0x0297;
pub const EVENT_EGS_DISBAND_GUILD_ACK: u16 = 0x0298;
pub const EVENT_EGS_DUNGEON_CLEAR_ALL_NPC_KILL_REQ: u16 = 0x02c0;
pub const EVENT_EGS_DUNGEON_CLEAR_ALL_NPC_KILL_ACK: u16 = 0x02c1;
pub const EVENT_EGS_GET_PET_LIST_REQ: u16 = 0x02e9;
pub const EVENT_EGS_GET_PET_LIST_ACK: u16 = 0x02ea;
/// Gate of Darkness World Mission update (`x2.exe 0x32f75f50`, 17B: `bool active, 4 x i32`).
pub const EVENT_EGS_WORLD_MISSION_UPDATE_NOT: u16 = 0x030f;
pub const EVENT_EGS_SECOND_SECURITY_INFO_NOT: u16 = 0x0326;
pub const EVENT_EGS_MATCH_MAKING_OPT_REQ: u16 = 0x0333;
pub const EVENT_EGS_MATCH_MAKING_OPT_ACK: u16 = 0x0334;
pub const EVENT_EGS_MATCH_MAKING_MODE_REQ: u16 = 0x033c;
pub const EVENT_EGS_MATCH_MAKING_MODE_ACK: u16 = 0x033d;
pub const EVENT_EGS_REQUEST_MATCH_MAKING_REQ: u16 = 0x033f;
pub const EVENT_EGS_REQUEST_MATCH_MAKING_ACK: u16 = 0x0340;
pub const EVENT_EGS_REG_MATCH_WAIT_LIST_SUCCESS_NOT: u16 = 0x0341;
pub const EVENT_EGS_CANCEL_MATCH_MAKING_REQ: u16 = 0x0342;
pub const EVENT_EGS_CANCEL_MATCH_MAKING_ACK: u16 = 0x0343;
pub const EVENT_EGS_UNREG_MATCH_WAIT_LIST_NOT: u16 = 0x0344;
pub const EVENT_EGS_MATCH_CLOSE_NOT: u16 = 0x0345;
pub const EVENT_EGS_MATCH_MAKING_SUCCESS_NOT: u16 = 0x0346;
pub const EVENT_EGS_MATCH_MAKING_SUCCESS_REPLY_NOT: u16 = 0x0347;
pub const EVENT_EGS_MATCH_MAKING_GAME_START_NOT: u16 = 0x0348;
pub const EVENT_EGS_PVP_NPC_UNIT_RE_BIRTH_POS_REQ: u16 = 0x0349;
pub const EVENT_EGS_PVP_NPC_UNIT_RE_BIRTH_POS_ACK: u16 = 0x034a;
pub const EVENT_EGS_PVP_NPC_UNIT_INFO_TO_SERVER_REQ: u16 = 0x034b;
pub const EVENT_EGS_PVP_NPC_UNIT_INFO_TO_SERVER_ACK: u16 = 0x034c;
pub const EVENT_EGS_CHECK_MACHINE_ID_REQ: u16 = 0x0354;
pub const EVENT_EGS_CHECK_MACHINE_ID_ACK: u16 = 0x0355;
/// Henir's Time and Space reward count update (`x2.exe 0x329e5a10`, 21B `KHenirRewardCountInfo`).
pub const EVENT_EGS_HENIR_REWARD_COUNT_NOT: u16 = 0x0358;
pub const EVENT_EGS_SORT_CATEGORY_ITEM_REQ: u16 = 0x036d;
pub const EVENT_EGS_SORT_CATEGORY_ITEM_ACK: u16 = 0x036e;
pub const EVENT_EGS_JOIN_BATTLE_FIELD_REQ: u16 = 0x036f;
pub const EVENT_EGS_JOIN_BATTLE_FIELD_ACK: u16 = 0x0370;
pub const EVENT_EGS_BATTLE_FIELD_JOIN_USER_LOAD_COMPLETE_NOT: u16 = 0x0373;
pub const EVENT_EGS_BATTLE_FIELD_NPC_LOAD_NOT: u16 = 0x0374;
pub const EVENT_EGS_BATTLE_FIELD_NPC_LOAD_COMPLETE_REQ: u16 = 0x0375;
pub const EVENT_EGS_BATTLE_FIELD_NPC_LOAD_COMPLETE_ACK: u16 = 0x0376;
pub const EVENT_EGS_UPDATE_BATTLE_FIELD_USER_POS_NOT: u16 = 0x0379;
/// Verified against `x2.exe` EventID table (`0x3346b560`):
/// - `0x037a` / `0x037b` = `EGS_QUICK_START_DUNGEON_GAME_REQ` / `_ACK` (`i32 ok, i64 party_uid, wstring nick`)
/// - `0x037d` / `0x037e` = `EGS_AUTO_PARTY_DUNGEON_GAME_REQ` / `_ACK` (`i32 ok, wstring nick`)
pub const EVENT_EGS_QUICK_START_DUNGEON_GAME_REQ: u16 = 0x037a;
pub const EVENT_EGS_QUICK_START_DUNGEON_GAME_ACK: u16 = 0x037b;
pub const EVENT_EGS_AUTO_PARTY_DUNGEON_GAME_REQ: u16 = 0x037d;
pub const EVENT_EGS_AUTO_PARTY_DUNGEON_GAME_ACK: u16 = 0x037e;
pub const EVENT_EGS_CANCEL_AUTO_PARTY_DUNGEON_GAME_REQ: u16 = 0x0380;
pub const EVENT_EGS_CANCEL_AUTO_PARTY_DUNGEON_GAME_ACK: u16 = 0x0381;
/// Auto-Party ready confirmation reply (`x2.exe 0x32d4bf90`: 1B `bool bAccept`).
pub const EVENT_EGS_AUTO_PARTY_MAKING_SUCCESS_REPLY_NOT: u16 = 0x0384;
/// Auto-Party close notification (`x2.exe 0x32a9a2e0`: 12B `i32 m_iReason, i64 m_iAutoPartyUID`).
pub const EVENT_EGS_AUTO_PARTY_CLOSE_NOT: u16 = 0x0385;
pub const EVENT_EGS_GET_AUTO_PARTY_BONUS_INFO_REQ: u16 = 0x0387;
pub const EVENT_EGS_GET_AUTO_PARTY_BONUS_INFO_NOT: u16 = 0x0388;
pub const EVENT_EGS_UPDATE_PLAY_STATUS_NOT: u16 = 0x0389;
pub const EVENT_EGS_KEYBOARD_MAPPING_INFO_WRITE_REQ: u16 = 0x0392;
pub const EVENT_EGS_KEYBOARD_MAPPING_INFO_WRITE_ACK: u16 = 0x0393;
pub const EVENT_EGS_CHAT_OPTION_INFO_WRITE_REQ: u16 = 0x0395;
pub const EVENT_EGS_CHAT_OPTION_INFO_WRITE_ACK: u16 = 0x0396;
pub const EVENT_EGS_CHAT_OPTION_INFO_NOT: u16 = 0x0397;
pub const EVENT_EGS_SKILL_TREE_OPTION_REQ: u16 = 0x0398;
pub const EVENT_EGS_SKILL_TREE_OPTION_ACK: u16 = 0x0399;
pub const EVENT_EGS_UDP_PING_SCORE_NOT: u16 = 0x03b8;
/// Gate of Darkness wave progression notification (`x2.exe 0x32cc90d2`: `i32 wave_id`).
pub const EVENT_EGS_DEFENCE_DUNGEON_WAVE_ID_NOT: u16 = 0x03c9;
pub const EVENT_EGS_SYNC_DUNGEON_TIMER_NOT: u16 = 0x03cb;
pub const EVENT_EGS_BATTLE_FIELD_USER_POS_REQ: u16 = 0x03ce;
pub const EVENT_EGS_BATTLE_FIELD_USER_POS_ACK: u16 = 0x03cf;
pub const EVENT_EGS_BATTLE_FIELD_NPC_INSTANT_CREATE_NOT: u16 = 0x03d0;
pub const EVENT_EGS_BATTLE_FIELD_REVIVE_REQ: u16 = 0x03d3;
pub const EVENT_EGS_BATTLE_FIELD_REVIVE_ACK: u16 = 0x03d4;
/// Gate of Darkness entry decision / start (`x2.exe 0x32b652cd`, `0x32d4fb50`).
pub const EVENT_EGS_DECISION_ENTER_DEFENCE_DUNGEON_NOT: u16 = 0x03ec;
pub const EVENT_EGS_DEFENCE_DUNGEON_GAME_START_NOT: u16 = 0x03ed;
/// Gate of Darkness quick-slot item use (`x2.exe 0x32ff2b20` -> `0x32ff22f0` / `0x32aa7f40`).
pub const EVENT_EGS_USE_DEFENCE_DUNGEON_QUICK_SLOT_REQ: u16 = 0x03ef;
pub const EVENT_EGS_USE_DEFENCE_DUNGEON_QUICK_SLOT_ACK: u16 = 0x03f0;
pub const EVENT_EGS_USE_DEFENCE_DUNGEON_QUICK_SLOT_NOT: u16 = 0x03f1;
pub const EVENT_EGS_GET_RIDING_PET_LIST_REQ: u16 = 0x0424;
pub const EVENT_EGS_GET_RIDING_PET_LIST_ACK: u16 = 0x0425;
/// Gate of Darkness enter popup / reply / pre-start leave (`x2.exe 0x32ba0060`).
pub const EVENT_EGS_ENTER_DEFENCE_DUNGEON_POPUP_NOT: u16 = 0x0438;
pub const EVENT_EGS_ENTER_DEFENCE_DUNGEON_POPUP_REPLY_NOT: u16 = 0x0439;
pub const EVENT_EGS_LEAVE_ROOM_BEFORE_DEFENCE_DUNGEON_START_NOT: u16 = 0x043a;
/// Broadcast after `0x02c0`/`0x02c1` (`x2.exe 0x32ba8753 -> 0x32b9c310 -> 0x32cd31e0`): sets
/// `CX2DungeonSubStage::m_fEndGameDelayTime = 7.0f` and starts the Clear Banner that triggers `0x00c7`.
pub const EVENT_EGS_DUNGEON_KILLALLNPC_CHECK_NOT: u16 = 0x043f;
pub const EVENT_EGS_BILL_PRODUCT_INFO_REQ: u16 = 0x0461;
pub const EVENT_EGS_BILL_PRODUCT_INFO_ACK: u16 = 0x0462;
pub const EVENT_EGS_BILL_INVENTORY_INQUIRY_REQ: u16 = 0x0463;
pub const EVENT_EGS_BILL_INVENTORY_INQUIRY_ACK: u16 = 0x0464;
pub const EVENT_EGS_BILL_GET_PURCHASED_CASH_ITEM_REQ: u16 = 0x0465;
pub const EVENT_EGS_BILL_GET_PURCHASED_CASH_ITEM_ACK: u16 = 0x0466;
pub const EVENT_EGS_FINAL_DELETE_UNIT_REQ: u16 = 0x047e;
pub const EVENT_EGS_FINAL_DELETE_UNIT_ACK: u16 = 0x047f;
/// CoBo Express town-to-town warp button request (`x2.exe 0x32d3b070 -> 0x32a9cf70`:
/// `i32 m_iVillageMapID, bool m_bFree`).
pub const EVENT_EGS_WARP_BY_BUTTON_REQ: u16 = 0x0499;
/// CoBo Express town-to-town warp button ACK (`x2.exe 0x32d37c50 -> 0x32a9d040`:
/// `i32 m_iOK, i32 m_iED, i32 m_iVillageMapID`).
pub const EVENT_EGS_WARP_BY_BUTTON_ACK: u16 = 0x049a;
/// Dungeon open/closed status map (`x2.exe 0x32d4c600`, `std::map<i32, bool>`).
pub const EVENT_EGS_UPDATE_DUNGEON_STATUS_NOT: u16 = 0x049c;
/// CoBo Express VIP expiration update (`x2.exe 0x32d37de0 -> 0x32a9d100`:
/// `i32 m_iOK, i64 m_tEndDate`).
pub const EVENT_EGS_UPDATE_WARP_VIP_NOT: u16 = 0x049e;
/// Dungeon sub-stage clear condition resolution (`x2.exe 0x32cc8bb0 -> 0x32a9d290`,
/// ACK `0x32ba9990 -> 0x32a9d320 -> 0x32cc4150 -> 0x32cd3350`).
pub const EVENT_EGS_DUNGEON_SUB_STAGE_CLEAR_REQ: u16 = 0x04ab;
pub const EVENT_EGS_DUNGEON_SUB_STAGE_CLEAR_ACK: u16 = 0x04ac;
/// Secret/Extra stage load request (`x2.exe 0x32b9ffd0`, `i32 stage_type`, expects `0x00b8` + `0x00b9`).
pub const EVENT_EGS_SECRET_STAGE_LOAD_REQ: u16 = 0x04ad;
pub const EVENT_ELG_VERIFY_ACCOUNT_REQ: u16 = 0x0b6c;
pub const EVENT_ELG_VERIFY_ACCOUNT_ACK: u16 = 0x0b6d;

#[derive(Clone, Debug)]
pub struct SecurityAssociation {
    pub spi: u16,
    pub crypto_key: [u8; 8],
    pub auth_key: [u8; 8],
    pub send_seq: u32,
}

impl SecurityAssociation {
    pub fn default_sa0() -> Self {
        Self {
            spi: 0,
            crypto_key: DEFAULT_CRYPTO_KEY,
            auth_key: DEFAULT_AUTH_KEY,
            send_seq: 0,
        }
    }

    pub fn new_session(spi: u16, crypto_key: [u8; 8], auth_key: [u8; 8]) -> Self {
        Self {
            spi,
            crypto_key,
            auth_key,
            send_seq: 0,
        }
    }
}

/// Exact DES-CBC padded byte length produced by `kog_pad(payload)` (`x2.exe 0x331d8375`):
/// `pad_len = 8 - ((len + 1) & 7)` in `1..=8`, plus 1 trailing length byte.
/// Note: when `plaintext_len % 8 == 7`, `pad_len == 8` so padded length is `plaintext_len + 9`.
pub const fn kog_padded_len(plaintext_len: usize) -> usize {
    let pad_len = 8 - ((plaintext_len + 1) & 7);
    plaintext_len + pad_len + 1
}

/// Overflow-safe variant of `kog_padded_len`.
pub const fn checked_kog_padded_len(plaintext_len: usize) -> Option<usize> {
    let Some(plus_one) = plaintext_len.checked_add(1) else {
        return None;
    };
    let pad_len = 8 - (plus_one & 7);
    plus_one.checked_add(pad_len)
}

/// Applies KOG `KSecureBuffer` padding: `[1, 2, ..., pad_len, pad_len]` (`x2.exe 0x331d8375`).
pub fn kog_pad(payload: &[u8]) -> Vec<u8> {
    let pad_len = 8 - ((payload.len() + 1) & 7);
    let mut out = Vec::with_capacity(payload.len() + pad_len + 1);
    out.extend_from_slice(payload);
    for i in 1..=pad_len {
        out.push(i as u8);
    }
    out.push(pad_len as u8);
    out
}

/// Validates and strips KOG `KSecureBuffer` padding (`x2.exe 0x331d7f50`).
pub fn kog_unpad(padded: &[u8]) -> Option<&[u8]> {
    let &pad_len_byte = padded.last()?;
    let pad_len = pad_len_byte as usize;
    if pad_len > 8 || padded.len() < pad_len + 1 {
        return None;
    }
    let split = padded.len() - pad_len - 1;
    for (idx, &b) in padded[split..padded.len() - 1].iter().enumerate() {
        if b != (idx + 1) as u8 {
            return None;
        }
    }
    Some(&padded[..split])
}

/// Generates a fresh random 8-byte DES-CBC IV from OS CSPRNG entropy.
/// [WASM DIVERGENCE #1]: On `wasm32`, browser host provides CSPRNG IV bytes via `crypto.getRandomValues`
/// directly to `try_encrypt_frame`; this helper is native-only.
#[cfg(not(target_arch = "wasm32"))]
pub fn random_iv() -> [u8; 8] {
    let u = uuid::Uuid::new_v4();
    u.as_bytes()[..8].try_into().expect("8-byte IV")
}

/// Generates a fresh CSPRNG 8-byte ASCII-safe session key (valid UTF-8 for KSerializer string codecs).
#[cfg(not(target_arch = "wasm32"))]
pub fn random_ascii_key() -> [u8; 8] {
    let mut out = [0u8; 8];
    let mut idx = 0;
    while idx < 8 {
        let u = uuid::Uuid::new_v4();
        for &b in u.as_bytes() {
            if (0x21..=0x7e).contains(&b) {
                out[idx] = b;
                idx += 1;
                if idx == 8 {
                    break;
                }
            }
        }
    }
    out
}

/// Fallible variant of `encrypt_frame` that never panics on oversized payloads.
/// Performs single-allocation in-place KOG padding and DES-CBC encryption directly in the output frame.
pub fn try_encrypt_frame(
    sa: &mut SecurityAssociation,
    iv: [u8; 8],
    plaintext: &[u8],
) -> Result<Vec<u8>, &'static str> {
    let padded_len =
        checked_kog_padded_len(plaintext.len()).ok_or("KNC frame length exceeds u16::MAX")?;
    let inner_len = 2usize
        .saturating_add(4)
        .saturating_add(8)
        .saturating_add(padded_len)
        .saturating_add(10);
    let total_len = u16::try_from(2usize.saturating_add(inner_len))
        .map_err(|_| "KNC frame length exceeds u16::MAX")?;

    let next_seq = sa.send_seq.wrapping_add(1);
    let mut frame = Vec::with_capacity(total_len as usize);
    frame.extend_from_slice(&total_len.to_le_bytes());
    frame.extend_from_slice(&sa.spi.to_le_bytes());
    frame.extend_from_slice(&next_seq.to_le_bytes());
    frame.extend_from_slice(&iv);

    let cipher_start = frame.len();
    let pad_len = 8 - ((plaintext.len() + 1) & 7);
    frame.extend_from_slice(plaintext);
    for i in 1..=pad_len {
        frame.push(i as u8);
    }
    frame.push(pad_len as u8);
    let cipher_len = frame.len() - cipher_start;
    if cipher_len != padded_len {
        return Err("KNC padding length invariant violated");
    }

    let enc = DesCbcEnc::new(&sa.crypto_key.into(), &iv.into());
    enc.encrypt_padded_mut::<NoPadding>(&mut frame[cipher_start..], cipher_len)
        .map_err(|_| "KNC encryption alignment error")?;

    let mut mac = <HmacMd5 as Mac>::new_from_slice(&sa.auth_key).map_err(|_| "HMAC key error")?;
    mac.update(&frame[2..]);
    let tag = mac.finalize().into_bytes();
    frame.extend_from_slice(&tag[..10]);
    if frame.len() != total_len as usize {
        return Err("KNC wire frame length invariant violated");
    }
    sa.send_seq = next_seq;
    Ok(frame)
}

/// Encrypts a serialized `KEvent` into a complete `[u16 LE total_len][KSecureBuffer]` wire frame.
pub fn encrypt_frame(sa: &mut SecurityAssociation, iv: [u8; 8], plaintext: &[u8]) -> Vec<u8> {
    try_encrypt_frame(sa, iv, plaintext).expect("KNC frame length exceeds u16::MAX")
}

/// Decrypts the body of a wire frame (`inner` = bytes after the 2-byte LE length prefix).
/// Returns `(spi, seq, plaintext)` if ICV, DES-CBC, and KOG padding are valid.
pub fn decrypt_inner(
    inner: &[u8],
    sa0: &SecurityAssociation,
    session_sa: Option<&SecurityAssociation>,
) -> Option<(u16, u32, Vec<u8>)> {
    if inner.len() < 24 {
        return None;
    }
    let spi = u16::from_le_bytes([inner[0], inner[1]]);
    let seq = u32::from_le_bytes([inner[2], inner[3], inner[4], inner[5]]);
    let sa = if spi == 0 { sa0 } else { session_sa? };

    let data_end = inner.len() - 10;
    let mut mac = <HmacMd5 as Mac>::new_from_slice(&sa.auth_key).ok()?;
    mac.update(&inner[..data_end]);
    let expected = mac.finalize().into_bytes();
    let tag = &inner[data_end..];
    let mut diff = 0u8;
    for i in 0..10 {
        diff |= expected[i] ^ tag[i];
    }
    if diff != 0 {
        return None;
    }

    let iv: [u8; 8] = inner[6..14].try_into().ok()?;
    let mut buf = inner[14..data_end].to_vec();
    #[allow(clippy::manual_is_multiple_of)]
    if buf.is_empty() || buf.len() % 8 != 0 {
        return None;
    }
    let dec = DesCbcDec::new(&sa.crypto_key.into(), &iv.into());
    dec.decrypt_padded_mut::<NoPadding>(&mut buf).ok()?;
    let unpadded_len = kog_unpad(&buf)?.len();
    buf.truncate(unpadded_len);
    Some((spi, seq, buf))
}

/// Big-endian `KSerializer` writer (`tagChecking = false`).
#[derive(Default)]
pub struct KWriter {
    pub buf: Vec<u8>,
}

impl KWriter {
    pub fn write_u8(&mut self, v: u8) {
        self.buf.push(v);
    }
    pub fn write_bool(&mut self, v: bool) {
        self.buf.push(u8::from(v));
    }
    pub fn write_i16(&mut self, v: i16) {
        self.buf.extend_from_slice(&v.to_be_bytes());
    }
    pub fn write_u16(&mut self, v: u16) {
        self.buf.extend_from_slice(&v.to_be_bytes());
    }
    pub fn write_i32(&mut self, v: i32) {
        self.buf.extend_from_slice(&v.to_be_bytes());
    }
    pub fn write_u32(&mut self, v: u32) {
        self.buf.extend_from_slice(&v.to_be_bytes());
    }
    pub fn write_f32(&mut self, v: f32) {
        self.write_u32(v.to_bits());
    }
    pub fn write_i64(&mut self, v: i64) {
        self.buf.extend_from_slice(&v.to_be_bytes());
    }
    pub fn write_bytes_str(&mut self, b: &[u8]) {
        self.write_u32(b.len() as u32);
        self.buf.extend_from_slice(b);
    }
    pub fn write_wstring(&mut self, s: &str) {
        let byte_len = s.encode_utf16().count().saturating_mul(2);
        self.write_u32(byte_len as u32);
        self.buf.reserve(byte_len);
        for u in s.encode_utf16() {
            self.buf.extend_from_slice(&u.to_le_bytes());
        }
    }
}

/// Big-endian `KSerializer` reader (`tagChecking = false`).
pub struct KReader<'a> {
    data: &'a [u8],
    pos: usize,
}

impl<'a> KReader<'a> {
    pub fn new(data: &'a [u8]) -> Self {
        Self { data, pos: 0 }
    }
    pub fn position(&self) -> usize {
        self.pos
    }
    pub fn read_u8(&mut self) -> Option<u8> {
        let b = *self.data.get(self.pos)?;
        self.pos += 1;
        Some(b)
    }
    pub fn read_bool(&mut self) -> Option<bool> {
        Some(self.read_u8()? != 0)
    }
    pub fn read_u16(&mut self) -> Option<u16> {
        let end = self.pos.checked_add(2)?;
        let s: [u8; 2] = self.data.get(self.pos..end)?.try_into().ok()?;
        self.pos = end;
        Some(u16::from_be_bytes(s))
    }
    pub fn read_i16(&mut self) -> Option<i16> {
        Some(self.read_u16()? as i16)
    }
    pub fn read_u32(&mut self) -> Option<u32> {
        let end = self.pos.checked_add(4)?;
        let s: [u8; 4] = self.data.get(self.pos..end)?.try_into().ok()?;
        self.pos = end;
        Some(u32::from_be_bytes(s))
    }
    pub fn read_i32(&mut self) -> Option<i32> {
        Some(self.read_u32()? as i32)
    }
    pub fn read_f32(&mut self) -> Option<f32> {
        Some(f32::from_bits(self.read_u32()?))
    }
    pub fn read_i64(&mut self) -> Option<i64> {
        let end = self.pos.checked_add(8)?;
        let s: [u8; 8] = self.data.get(self.pos..end)?.try_into().ok()?;
        self.pos = end;
        Some(i64::from_be_bytes(s))
    }
    pub fn read_bytes(&mut self, len: usize) -> Option<&'a [u8]> {
        let end = self.pos.checked_add(len)?;
        let s = self.data.get(self.pos..end)?;
        self.pos = end;
        Some(s)
    }
    pub fn read_string(&mut self) -> Option<String> {
        let len = self.read_u32()? as usize;
        let bytes = self.read_bytes(len)?;
        Some(String::from_utf8_lossy(bytes).into_owned())
    }
    pub fn read_wstring(&mut self) -> Option<String> {
        let byte_len = self.read_u32()? as usize;
        #[allow(clippy::manual_is_multiple_of)]
        if byte_len % 2 != 0 {
            return None;
        }
        let bytes = self.read_bytes(byte_len)?;
        #[allow(clippy::chunks_exact_to_as_chunks)]
        let units: Vec<u16> = bytes
            .chunks_exact(2)
            .map(|c| u16::from_le_bytes([c[0], c[1]]))
            .collect();
        Some(String::from_utf16_lossy(&units))
    }
}

/// Serializes a `KEvent` envelope (`sender=0`, `destPerformer=0`, `from=0`, `to=0`, `event_id`, `KSerBuffer`).
pub fn serialize_event(event_id: u16, payload: &[u8]) -> Vec<u8> {
    let extra = if payload.is_empty() {
        0
    } else {
        1 + payload.len()
    };
    let mut w = KWriter {
        buf: Vec::with_capacity(30 + extra),
    };
    w.write_u32(0); // m_kDestPerformer.m_dwPerformerID
    w.write_u32(0); // m_kDestPerformer.m_setUID.size()
    w.write_i64(0); // m_nFrom
    w.write_i64(0); // m_nTo
    w.write_u16(event_id);
    w.write_u32(payload.len() as u32);
    if !payload.is_empty() {
        w.write_bool(false); // bCompressed = false
        w.buf.extend_from_slice(payload);
    }
    w.buf
}

/// Upper bound on decoded `KEvent` payload size to block oversized frames and zlib bombs.
pub const MAX_EVENT_PAYLOAD_BYTES: usize = 256 * 1024;

/// Deserializes a `KEvent` envelope into `(event_id, payload)`.
pub fn deserialize_event(raw: &[u8]) -> Option<(u16, Vec<u8>)> {
    let mut r = KReader::new(raw);
    let _performer_id = r.read_u32()?;
    let uid_count = r.read_u32()? as usize;
    if uid_count > 1_024 {
        return None;
    }
    for _ in 0..uid_count {
        let _ = r.read_i64()?;
    }
    let _from = r.read_i64()?;
    let _to = r.read_i64()?;
    let event_id = r.read_u16()?;
    let buf_len = r.read_u32()? as usize;
    if buf_len == 0 {
        return Some((event_id, Vec::new()));
    }
    if buf_len > MAX_EVENT_PAYLOAD_BYTES {
        return None;
    }
    let compressed = r.read_bool()?;
    let body = r.read_bytes(buf_len)?;
    if compressed {
        let dec = ZlibDecoder::new(body);
        let mut out = Vec::new();
        dec.take((MAX_EVENT_PAYLOAD_BYTES + 1) as u64)
            .read_to_end(&mut out)
            .ok()?;
        if out.len() > MAX_EVENT_PAYLOAD_BYTES {
            return None;
        }
        Some((event_id, out))
    } else {
        Some((event_id, body.to_vec()))
    }
}

/// Builds the initial `E_ACCEPT_CONNECTION_NOT` (`0x0001`) `KEvent` payload.
/// `KSecurityAssociation::Serialize` writes `auth_key` (`+0x00`) first, then `crypto_key` (`+0x20`).
pub fn build_accept_connection_not(spi: u16, crypto_key: &[u8; 8], auth_key: &[u8; 8]) -> Vec<u8> {
    let mut w = KWriter::default();
    w.write_u16(spi);
    w.write_bytes_str(auth_key);
    w.write_bytes_str(crypto_key);
    w.write_u32(0); // seq_id
    w.write_u32(0); // replay_window
    w.write_u32(0); // window_size
    serialize_event(EVENT_ACCEPT_CONNECTION_NOT, &w.buf)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn knc_security_roundtrip_and_accept_not() {
        let mut sa0 = SecurityAssociation::default_sa0();
        let iv = [0x11, 0x22, 0x33, 0x44, 0x55, 0x66, 0x77, 0x88];
        let crypto = [0x01, 0x02, 0x03, 0x04, 0x05, 0x06, 0x07, 0x08];
        let auth = [0x11, 0x12, 0x13, 0x14, 0x15, 0x16, 0x17, 0x18];
        let ev = build_accept_connection_not(1, &crypto, &auth);
        let frame = encrypt_frame(&mut sa0, iv, &ev);
        let total = u16::from_le_bytes([frame[0], frame[1]]) as usize;
        assert_eq!(total, frame.len());
        let (spi, seq, plain) =
            decrypt_inner(&frame[2..], &SecurityAssociation::default_sa0(), None).unwrap();
        assert_eq!(spi, 0);
        assert_eq!(seq, 1);
        let (event_id, payload) = deserialize_event(&plain).unwrap();
        assert_eq!(event_id, EVENT_ACCEPT_CONNECTION_NOT);
        let mut r = KReader::new(&payload);
        assert_eq!(r.read_u16().unwrap(), 1);
        assert_eq!(r.read_string().unwrap().as_bytes(), &auth);
        assert_eq!(r.read_string().unwrap().as_bytes(), &crypto);

        // Client may assign its own local SPI (e.g. 0xd091) while using the session keys.
        let mut client_sa = SecurityAssociation::new_session(0xd091, crypto, auth);
        let req_ev = serialize_event(EVENT_ECH_VERIFY_ACCOUNT_REQ, &[1, 2, 3]);
        let req_frame = encrypt_frame(&mut client_sa, iv, &req_ev);
        let server_sa = SecurityAssociation::new_session(1, crypto, auth);
        let (r_spi, _r_seq, r_plain) = decrypt_inner(
            &req_frame[2..],
            &SecurityAssociation::default_sa0(),
            Some(&server_sa),
        )
        .unwrap();
        assert_eq!(r_spi, 0xd091);
        let (r_ev, r_payload) = deserialize_event(&r_plain).unwrap();
        assert_eq!(r_ev, EVENT_ECH_VERIFY_ACCOUNT_REQ);
        assert_eq!(r_payload, vec![1, 2, 3]);
    }

    #[test]
    fn try_encrypt_frame_exact_length_across_all_mod8_residues_and_u16_boundary() {
        let mut tx_sa = SecurityAssociation::new_session(1, *b"Crypto01", *b"AuthKey1");
        let rx_sa = tx_sa.clone();
        let sa0 = SecurityAssociation::default_sa0();
        let iv = [0xaa, 0xbb, 0xcc, 0xdd, 0x11, 0x22, 0x33, 0x44];

        // Regression for plaintext.len() % 8 == 7 (where kog_pad adds 9 bytes, not 1):
        // every length 0..=256 must emit header == frame.len() and pass strict x2.exe slicing.
        for len in 0usize..=256 {
            let plain: Vec<u8> = (0..len).map(|i| (i & 0xff) as u8).collect();
            let frame = try_encrypt_frame(&mut tx_sa, iv, &plain).expect("valid frame");
            let declared_len = u16::from_le_bytes([frame[0], frame[1]]) as usize;
            assert_eq!(
                declared_len,
                frame.len(),
                "declared wire total_len mismatch for plaintext len={len} (mod 8 = {})",
                len % 8
            );
            assert_eq!(frame.len(), 26 + kog_padded_len(len));
            let (spi, seq, decoded) =
                decrypt_inner(&frame[2..declared_len], &sa0, Some(&rx_sa)).expect("valid icv+pad");
            assert_eq!(spi, 1);
            assert_eq!(seq, (len + 1) as u32);
            assert_eq!(decoded, plain);
        }

        // Exact u16::MAX boundary: 65_502 -> padded 65_504 -> total 65_530 (Ok);
        // 65_503 (% 8 == 7) -> padded 65_512 -> total 65_538 > 65_535 (Err, send_seq unchanged).
        let max_ok = vec![0x5au8; 65_502];
        let f_ok = try_encrypt_frame(&mut tx_sa, iv, &max_ok).expect("65502 fits u16::MAX");
        assert_eq!(u16::from_le_bytes([f_ok[0], f_ok[1]]) as usize, f_ok.len());
        let seq_before_err = tx_sa.send_seq;
        let first_err = vec![0x5au8; 65_503];
        assert!(try_encrypt_frame(&mut tx_sa, iv, &first_err).is_err());
        assert_eq!(tx_sa.send_seq, seq_before_err);
        assert!(kog_unpad(&[0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 9]).is_none());
    }
}
