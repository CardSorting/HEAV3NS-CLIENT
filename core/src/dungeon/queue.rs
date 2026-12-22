//! Singular-Difficulty Co-op & Solo Dungeon Queue Hub.
//!
//! Mirrors `JoySwordCloud/elsword-rust/src/core/dungeon_queue_hub.rs` semantics while
//! collapsing legacy Normal/Hard/Expert tiers into one canonical singular difficulty (`0`),
//! eliminating queue fragmentation across regions!

use std::collections::{HashMap, HashSet};

use serde::{Deserialize, Serialize};

use super::types::{MAX_DUNGEON_PARTY_SIZE, SINGULAR_DIFFICULTY};

pub const MAX_QUEUE_TICKETS: usize = 4_096;
pub const STALE_TICKET_MS: i64 = 15 * 60 * 1_000;

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct DungeonQueueTicket {
    pub ticket_id: i64,
    pub dungeon_id: i32,
    pub difficulty: u8,
    pub leader_uid: i64,
    pub member_uids: Vec<i64>,
    pub enqueued_ms: i64,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct DungeonRoomSession {
    pub room_uid: i64,
    pub dungeon_id: i32,
    pub difficulty: u8,
    pub host_uid: i64,
    pub member_uids: Vec<i64>,
    pub ready_uids: HashSet<i64>,
    pub loaded_uids: HashSet<i64>,
}

/// Deterministic, lock-free-friendly singular-difficulty dungeon matchmaking hub.
#[derive(Debug, Default)]
pub struct SingularDungeonQueueHub {
    queue: Vec<DungeonQueueTicket>,
    rooms: HashMap<i64, DungeonRoomSession>,
    unit_room: HashMap<i64, i64>,
    next_id: i64,
}

impl SingularDungeonQueueHub {
    pub fn new() -> Self {
        Self {
            queue: Vec::new(),
            rooms: HashMap::new(),
            unit_room: HashMap::new(),
            next_id: 800_000_000,
        }
    }

    fn alloc_id(&mut self) -> i64 {
        let id = self.next_id;
        self.next_id += 1;
        id
    }

    /// Enqueues a solo player or pre-formed party for `dungeon_id` (always singular difficulty `0`).
    /// Returns `(waiting_players_for_dungeon, Option<DungeonRoomSession>)`.
    pub fn enqueue_and_try_match(
        &mut self,
        dungeon_id: i32,
        leader_uid: i64,
        member_uids: Vec<i64>,
        min_players: usize,
        now_ms: i64,
    ) -> (usize, Option<DungeonRoomSession>) {
        let min_players = min_players.clamp(1, MAX_DUNGEON_PARTY_SIZE);
        // Remove any prior ticket for any of these members
        self.queue
            .retain(|t| !t.member_uids.iter().any(|u| member_uids.contains(u)));

        if member_uids.is_empty() {
            return (0, None);
        }

        // Instant launch when party already satisfies min_players (e.g., Solo Start with min_players=1)
        if member_uids.len() >= min_players {
            let room = self.create_room(dungeon_id, leader_uid, member_uids);
            return (self.waiting_count(dungeon_id), Some(room));
        }

        // Evict stale tickets when queue grows
        if self.queue.len() >= 1_024 {
            let cutoff = now_ms.saturating_sub(STALE_TICKET_MS);
            self.queue.retain(|t| t.enqueued_ms >= cutoff);
        }
        if self.queue.len() >= MAX_QUEUE_TICKETS {
            let overflow = self.queue.len() + 1 - MAX_QUEUE_TICKETS;
            self.queue.drain(..overflow);
        }

        let ticket = DungeonQueueTicket {
            ticket_id: self.alloc_id(),
            dungeon_id,
            difficulty: SINGULAR_DIFFICULTY,
            leader_uid,
            member_uids,
            enqueued_ms: now_ms,
        };
        self.queue.push(ticket);

        // Match any compatible tickets for the same singular dungeon up to MAX_DUNGEON_PARTY_SIZE (4)
        let mut matched_indices = Vec::new();
        let mut combined_uids = Vec::new();
        for (idx, t) in self.queue.iter().enumerate() {
            if t.dungeon_id == dungeon_id
                && combined_uids.len() + t.member_uids.len() <= MAX_DUNGEON_PARTY_SIZE
            {
                matched_indices.push(idx);
                combined_uids.extend_from_slice(&t.member_uids);
                if combined_uids.len() >= min_players {
                    break;
                }
            }
        }

        if combined_uids.len() >= min_players {
            if let Some(&first_idx) = matched_indices.first() {
                let host_uid = self.queue[first_idx].leader_uid;
                for idx in matched_indices.into_iter().rev() {
                    self.queue.remove(idx);
                }
                let room = self.create_room(dungeon_id, host_uid, combined_uids);
                return (self.waiting_count(dungeon_id), Some(room));
            }
        }

        (self.waiting_count(dungeon_id), None)
    }

    pub fn waiting_count(&self, dungeon_id: i32) -> usize {
        self.queue
            .iter()
            .filter(|t| t.dungeon_id == dungeon_id)
            .map(|t| t.member_uids.len())
            .sum()
    }

    pub fn cancel_unit(&mut self, unit_uid: i64) -> Vec<i64> {
        let mut removed = Vec::new();
        self.queue.retain(|t| {
            if t.member_uids.contains(&unit_uid) {
                removed.extend_from_slice(&t.member_uids);
                false
            } else {
                true
            }
        });
        removed
    }

    pub fn create_room(
        &mut self,
        dungeon_id: i32,
        host_uid: i64,
        member_uids: Vec<i64>,
    ) -> DungeonRoomSession {
        let room_uid = self.alloc_id();
        let sess = DungeonRoomSession {
            room_uid,
            dungeon_id,
            difficulty: SINGULAR_DIFFICULTY,
            host_uid,
            member_uids: member_uids.clone(),
            ready_uids: HashSet::new(),
            loaded_uids: HashSet::new(),
        };
        for &uid in &member_uids {
            self.unit_room.insert(uid, room_uid);
        }
        self.rooms.insert(room_uid, sess.clone());
        sess
    }

    pub fn mark_ready(&mut self, room_uid: i64, unit_uid: i64) -> bool {
        let Some(room) = self.rooms.get_mut(&room_uid) else {
            return false;
        };
        if room.member_uids.contains(&unit_uid) {
            room.ready_uids.insert(unit_uid);
        }
        room.member_uids.iter().all(|u| room.ready_uids.contains(u))
    }

    pub fn mark_loaded(&mut self, room_uid: i64, unit_uid: i64) -> bool {
        let Some(room) = self.rooms.get_mut(&room_uid) else {
            return false;
        };
        if room.member_uids.contains(&unit_uid) {
            room.loaded_uids.insert(unit_uid);
        }
        room.member_uids.iter().all(|u| room.loaded_uids.contains(u))
    }

    pub fn leave_room(&mut self, unit_uid: i64) -> Option<DungeonRoomSession> {
        let room_uid = self.unit_room.remove(&unit_uid)?;
        let room = self.rooms.get_mut(&room_uid)?;
        room.member_uids.retain(|&u| u != unit_uid);
        room.ready_uids.remove(&unit_uid);
        room.loaded_uids.remove(&unit_uid);
        if room.member_uids.is_empty() {
            return self.rooms.remove(&room_uid);
        }
        if room.host_uid == unit_uid {
            room.host_uid = room.member_uids[0];
        }
        Some(room.clone())
    }

    pub fn room_for_unit(&self, unit_uid: i64) -> Option<&DungeonRoomSession> {
        let room_uid = self.unit_room.get(&unit_uid)?;
        self.rooms.get(room_uid)
    }
}
