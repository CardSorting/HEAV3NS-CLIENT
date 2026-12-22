#![allow(dead_code)]

pub mod client_session;
pub mod combat;
pub mod domain;
pub mod dungeon;
pub mod knc_security;
pub mod udp_relay;

// ---------------------------------------------------------------------------
// Zero-dependency WebAssembly C-ABI exports (pure `WebAssembly.instantiate`)
// ---------------------------------------------------------------------------
#[cfg(target_arch = "wasm32")]
mod wasm_abi {
    use std::cell::RefCell;

    use crate::client_session::{
        ClientSession, ClientTcpCommand, ClientUdpCommand, LineSegmentInput, PlayerInput,
    };
    use crate::combat::{HeroSkillProfileInput, HitReactionInput};

    thread_local! {
        static SESSION: RefCell<ClientSession> = RefCell::new(ClientSession::new());
        static LAST_OUT: RefCell<Vec<u8>> = const { RefCell::new(Vec::new()) };
    }

    #[no_mangle]
    pub extern "C" fn wasm_alloc(len: usize) -> *mut u8 {
        let mut buf = Vec::<u8>::with_capacity(len);
        let ptr = buf.as_mut_ptr();
        std::mem::forget(buf);
        ptr
    }

    #[no_mangle]
    pub extern "C" fn wasm_free(ptr: *mut u8, len: usize) {
        if !ptr.is_null() {
            unsafe {
                let _ = Vec::from_raw_parts(ptr, 0, len);
            }
        }
    }

    #[no_mangle]
    pub extern "C" fn wasm_last_out_ptr() -> *const u8 {
        LAST_OUT.with(|b| b.borrow().as_ptr())
    }

    #[no_mangle]
    pub extern "C" fn wasm_last_out_len() -> usize {
        LAST_OUT.with(|b| b.borrow().len())
    }

    fn set_out(bytes: Vec<u8>) -> usize {
        let len = bytes.len();
        LAST_OUT.with(|b| *b.borrow_mut() = bytes);
        len
    }

    #[no_mangle]
    pub extern "C" fn session_reset() {
        SESSION.with(|s| s.borrow_mut().reset_network());
    }

    #[no_mangle]
    pub extern "C" fn session_feed_tcp(ptr: *const u8, len: usize) -> usize {
        let slice = unsafe { std::slice::from_raw_parts(ptr, len) };
        let events = SESSION.with(|s| s.borrow_mut().feed_tcp_bytes(slice));
        set_out(serde_json::to_vec(&events).unwrap_or_else(|_| b"[]".to_vec()))
    }

    #[no_mangle]
    pub extern "C" fn session_build_tcp(
        json_ptr: *const u8,
        json_len: usize,
        iv_ptr: *const u8,
    ) -> usize {
        let json_bytes = unsafe { std::slice::from_raw_parts(json_ptr, json_len) };
        let iv_slice = unsafe { std::slice::from_raw_parts(iv_ptr, 8) };
        let mut iv = [0u8; 8];
        iv.copy_from_slice(iv_slice);
        let Ok(cmd) = serde_json::from_slice::<ClientTcpCommand>(json_bytes) else {
            return set_out(Vec::new());
        };
        let frame = SESSION.with(|s| s.borrow_mut().build_tcp_command(&cmd, iv).unwrap_or_default());
        set_out(frame)
    }

    #[no_mangle]
    pub extern "C" fn session_build_udp(json_ptr: *const u8, json_len: usize) -> usize {
        let json_bytes = unsafe { std::slice::from_raw_parts(json_ptr, json_len) };
        let Ok(cmd) = serde_json::from_slice::<ClientUdpCommand>(json_bytes) else {
            return set_out(Vec::new());
        };
        let dgram = SESSION.with(|s| s.borrow_mut().build_udp_command(&cmd));
        set_out(dgram)
    }

    #[no_mangle]
    pub extern "C" fn session_feed_udp(ptr: *const u8, len: usize) -> usize {
        let slice = unsafe { std::slice::from_raw_parts(ptr, len) };
        let events = SESSION.with(|s| s.borrow().feed_udp_datagram(slice));
        set_out(serde_json::to_vec(&events).unwrap_or_else(|_| b"[]".to_vec()))
    }

    #[no_mangle]
    pub extern "C" fn session_load_linemap(
        world_id: i32,
        json_ptr: *const u8,
        json_len: usize,
        sx: f32,
        sy: f32,
        sz: f32,
    ) -> usize {
        let json_bytes = unsafe { std::slice::from_raw_parts(json_ptr, json_len) };
        let Ok(segs) = serde_json::from_slice::<Vec<LineSegmentInput>>(json_bytes) else {
            return set_out(b"null".to_vec());
        };
        let pose = SESSION.with(|s| s.borrow_mut().load_linemap(world_id, &segs, [sx, sy, sz]));
        set_out(serde_json::to_vec(&pose).unwrap_or_else(|_| b"null".to_vec()))
    }

    #[no_mangle]
    pub extern "C" fn session_step_player(json_ptr: *const u8, json_len: usize) -> usize {
        let json_bytes = unsafe { std::slice::from_raw_parts(json_ptr, json_len) };
        let Ok(input) = serde_json::from_slice::<PlayerInput>(json_bytes) else {
            return set_out(b"null".to_vec());
        };
        let pose = SESSION.with(|s| s.borrow_mut().step_player(&input));
        set_out(serde_json::to_vec(&pose).unwrap_or_else(|_| b"null".to_vec()))
    }

    #[no_mangle]
    pub extern "C" fn session_set_hero_skills(json_ptr: *const u8, json_len: usize) -> usize {
        let json_bytes = unsafe { std::slice::from_raw_parts(json_ptr, json_len) };
        let Ok(profile) = serde_json::from_slice::<HeroSkillProfileInput>(json_bytes) else {
            return set_out(b"false".to_vec());
        };
        SESSION.with(|s| s.borrow_mut().set_hero_skills(profile));
        set_out(b"true".to_vec())
    }

    #[no_mangle]
    pub extern "C" fn session_apply_hit_reaction(json_ptr: *const u8, json_len: usize) -> usize {
        let json_bytes = unsafe { std::slice::from_raw_parts(json_ptr, json_len) };
        let Ok(req) = serde_json::from_slice::<HitReactionInput>(json_bytes) else {
            return set_out(b"null".to_vec());
        };
        let pose = SESSION.with(|s| s.borrow_mut().apply_hit_reaction(&req));
        set_out(serde_json::to_vec(&pose).unwrap_or_else(|_| b"null".to_vec()))
    }

    #[no_mangle]
    pub extern "C" fn session_reset_hit_reaction() {
        SESSION.with(|s| s.borrow_mut().reset_hit_reaction());
    }
}
