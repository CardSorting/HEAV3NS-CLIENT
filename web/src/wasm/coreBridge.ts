/**
 * Pure WebAssembly.instantiate bridge for `elsword_client_core.wasm`.
 * Zero external WASM glue dependencies; uses browser `crypto.getRandomValues` for DES-CBC IVs.
 */

export interface UnitSummary {
  owner_user_uid: number;
  unit_uid: number;
  unit_class: number;
  nickname: string;
  ed: number;
  level: number;
  exp: number;
  base_hp: number;
  total_hp: number;
  last_map_id: number;
}

export type ServerEvent =
  | { type: "AcceptConnection"; spi: number }
  | { type: "ConnectAck"; ok: number; udp_port: number }
  | { type: "VerifyAccountAck"; ok: number; user_uid: number }
  | { type: "UnitList"; ok: number; max_slots: number; units: UnitSummary[] }
  | { type: "CreateUnitAck"; ok: number; owner_uid: number; unit_uid: number }
  | { type: "SelectUnitInfo"; ok: number; unit: UnitSummary }
  | { type: "SelectUnitPlayStatus"; ok: number }
  | { type: "SelectUnitAck"; ok: number }
  | { type: "StateChangeFieldAck"; ok: number }
  | { type: "FieldLoadingCompleteAck"; ok: number }
  | { type: "ChatAck"; ok: number }
  | {
      type: "ChatNot";
      packet_type: number;
      sender_uid: number;
      sender_nick: string;
      receiver_nick: string;
      receiver_uid: number;
      chat_type: number;
      message: string;
    }
  | { type: "JoinBattleFieldAck"; ok: number }
  | { type: "OtherEvent"; event_id: number; payload_len: number }
  | { type: "ProtocolError"; reason: string };

export type UdpEvent =
  | { type: "NatEchoAck"; port: number }
  | { type: "RelayConnectAck"; unit_uid: number; seq: number }
  | { type: "SetPeersAck"; unit_uid: number; seq: number }
  | {
      type: "RemoteUserPose";
      unit_uid: number;
      now_state: number | null;
      pos_x: number | null;
      pos_y: number | null;
      pos_z: number | null;
      line_index: number | null;
      hp: number | null;
      mp: number | null;
      is_right: boolean | null;
    }
  | { type: "RemoteNpcSync"; npc_uid: number; pos: [number, number, number]; hp: number; now_state: number }
  | { type: "OtherUdp"; opcode: number; len: number };

export interface LineSegmentInput {
  line_num: number;
  line_type: number;
  before_line: number;
  next_line: number;
  start: [number, number, number];
  end: [number, number, number];
  can_down?: boolean;
  teleport_line?: number;
  potal_group?: number;
}

export interface PlayerInput {
  move_x: -1 | 0 | 1;
  sprint: boolean;
  jump: boolean;
  dt: number;
  drop_down?: boolean;
  attack_z?: boolean;
  attack_x?: boolean;
  skill_slot?: number;
  awake?: boolean;
  refill_mp?: boolean;
  mp_delta?: number;
  root_motion_dx?: number;
}

export type HitReactionKind =
  | "flinch"
  | "heavy"
  | "launch"
  | "air_juggle"
  | "fly_knockdown"
  | "knockdown";

export interface HitReactionInput {
  kind: HitReactionKind;
  dir_x: number;
  vx?: number;
  vy?: number;
  stun_secs?: number;
  kd_add?: number;
}

export interface PlayerPose {
  pos: [number, number, number];
  vel: [number, number, number];
  line_index: number;
  on_ground: boolean;
  is_right: boolean;
  anim_clip: string;
  anim_time: number;
  anim_speed: number;
  anim_loop: boolean;
  action_seq: number;
  tangent: [number, number, number];
  udp_state: number;
  mp: number;
  max_mp: number;
  cooldowns: [number, number, number, number, number, number, number, number];
  awakened_secs: number;
  armageddon_secs: number;
  armageddon_max_secs: number;
  attack_active: boolean;
  hit_window_index?: number;
  hit_triggered: boolean;
  hit_count: number;
  camera_shake: number;
  active_action_name: string;
  is_special_active: boolean;
  activation_notice: string;
  in_hitstun?: boolean;
  hit_reaction_phase?: string;
  invulnerable_secs?: number;
  kd_gauge?: number;
  juggle_count?: number;
  ground_slammed?: boolean;
}

export interface HeroSkillSlotOverride {
  slot: number;
  name: string;
  mp_cost: number;
  cooldown: number;
  duration: number;
  clip_name?: string;
  recovered?: boolean;
  anim_start?: number;
  anim_speed?: number;
  apply_anim_move?: boolean;
  speed_events?: [number, number, number, number][];
  hit_windows?: [number, number][];
  air_speed_y?: number;
}

export interface ClassComboOverride {
  slot: string;
  clip_name: string;
  name: string;
  duration: number;
  cancel_start?: number;
  cancel_end?: number;
  next_z?: string | null;
  next_x?: string | null;
  anim_speed?: number;
  apply_anim_move?: boolean;
  speed_events?: [number, number, number, number][];
  hit_windows?: [number, number][];
  air_speed_y?: number;
}

export interface BaseComboPhysicsOverride {
  slot: string;
  anim_speed?: number;
  apply_anim_move: boolean;
  speed_events: [number, number, number, number][];
  hit_windows?: [number, number][];
  air_speed_y?: number;
}

export interface HeroSkillProfileInput {
  slots: HeroSkillSlotOverride[];
  awake_duration?: number;
  supports_armageddon_buff?: boolean;
  combos?: ClassComboOverride[];
  base_combo_physics?: BaseComboPhysicsOverride[];
}

interface WasmExports {
  memory: WebAssembly.Memory;
  wasm_alloc(len: number): number;
  wasm_free(ptr: number, len: number): void;
  wasm_last_out_ptr(): number;
  wasm_last_out_len(): number;
  session_reset(): void;
  session_feed_tcp(ptr: number, len: number): number;
  session_build_tcp(jsonPtr: number, jsonLen: number, ivPtr: number): number;
  session_build_udp(jsonPtr: number, jsonLen: number): number;
  session_feed_udp(ptr: number, len: number): number;
  session_load_linemap(worldId: number, ptr: number, len: number, sx: number, sy: number, sz: number): number;
  session_step_player(ptr: number, len: number): number;
  session_set_hero_skills?(ptr: number, len: number): number;
  session_apply_hit_reaction?(ptr: number, len: number): number;
  session_reset_hit_reaction?(): void;
}

const enc = new TextEncoder();
const dec = new TextDecoder();

export interface WasmLoadOptions {
  fallbackUrls?: string[];
  maxAttemptsPerUrl?: number;
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
}

function isValidWasmMagic(bytes: Uint8Array): boolean {
  return (
    bytes.byteLength >= 8 &&
    bytes[0] === 0x00 &&
    bytes[1] === 0x61 &&
    bytes[2] === 0x73 &&
    bytes[3] === 0x6d
  );
}

async function fetchWasmBytesWithTimeout(
  url: string,
  timeoutMs: number,
  fetchImpl: typeof fetch
): Promise<{ status: number; buffer?: ArrayBuffer; error?: string }> {
  const controller = typeof AbortController !== "undefined" ? new AbortController() : null;
  const timer =
    controller && timeoutMs > 0
      ? setTimeout(() => controller.abort(), timeoutMs)
      : null;
  try {
    const resp = await fetchImpl(url, {
      cache: "default",
      signal: controller?.signal,
    });
    if (!resp.ok) {
      return { status: resp.status, error: `HTTP ${resp.status}` };
    }
    const buf = await resp.arrayBuffer();
    const bytes = new Uint8Array(buf);
    if (!isValidWasmMagic(bytes)) {
      return {
        status: resp.status,
        error: `Invalid WASM header (got ${bytes.byteLength} bytes, content-type=${resp.headers.get("content-type") ?? "unknown"})`,
      };
    }
    return { status: resp.status, buffer: buf };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    return { status: 0, error: msg };
  } finally {
    if (timer !== null) clearTimeout(timer);
  }
}

export class WasmCoreBridge {
  private readonly ex: WasmExports;
  public readonly byteLength: number;

  private constructor(ex: WasmExports, byteLength: number) {
    this.ex = ex;
    this.byteLength = byteLength;
  }

  static async load(
    url = "/wasm/elsword_client_core.wasm",
    options?: WasmLoadOptions
  ): Promise<WasmCoreBridge> {
    const fetchImpl = options?.fetchImpl ?? globalThis.fetch.bind(globalThis);
    const maxAttempts = Math.max(1, Math.min(4, options?.maxAttemptsPerUrl ?? 3));
    const timeoutMs = Math.max(2000, options?.timeoutMs ?? 15_000);

    const candidates: string[] = [url];
    const bareUrl = url.split("?")[0];
    if (bareUrl && bareUrl !== url) {
      candidates.push(bareUrl);
    }
    for (const fb of options?.fallbackUrls ?? []) {
      const clean = fb.trim();
      if (clean && !candidates.includes(clean)) {
        candidates.push(clean);
      }
    }

    const failures: string[] = [];
    for (const candidate of candidates) {
      for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
        const res = await fetchWasmBytesWithTimeout(candidate, timeoutMs, fetchImpl);
        if (res.buffer) {
          const { instance } = await WebAssembly.instantiate(res.buffer, {});
          return new WasmCoreBridge(
            instance.exports as unknown as WasmExports,
            res.buffer.byteLength
          );
        }
        failures.push(`${candidate} [${res.error ?? `status ${res.status}`}]`);
        // Fail fast to next mirror on deterministic 404/403/410; retry transient 5xx/network/timeout
        const isTransient = res.status === 0 || res.status === 408 || res.status === 429 || res.status >= 500;
        if (!isTransient || attempt >= maxAttempts) {
          break;
        }
        const backoffMs = 200 * attempt + Math.floor(Math.random() * 140);
        await new Promise((r) => setTimeout(r, backoffMs));
      }
    }

    throw new Error(`Failed to load WASM core (${failures.join("; ")})`);
  }

  private writeBytes(bytes: Uint8Array): number {
    const ptr = this.ex.wasm_alloc(bytes.length || 1);
    new Uint8Array(this.ex.memory.buffer, ptr, bytes.length).set(bytes);
    return ptr;
  }

  private readLastOut(): Uint8Array {
    const ptr = this.ex.wasm_last_out_ptr();
    const len = this.ex.wasm_last_out_len();
    return new Uint8Array(this.ex.memory.buffer, ptr, len).slice();
  }

  reset(): void {
    this.ex.session_reset();
  }

  feedTcpBytes(bytes: Uint8Array): ServerEvent[] {
    const ptr = this.writeBytes(bytes);
    try {
      this.ex.session_feed_tcp(ptr, bytes.length);
      return JSON.parse(dec.decode(this.readLastOut())) as ServerEvent[];
    } finally {
      this.ex.wasm_free(ptr, bytes.length || 1);
    }
  }

  buildTcpCommand(cmd: Record<string, unknown>): Uint8Array {
    const jsonBytes = enc.encode(JSON.stringify(cmd));
    const iv = new Uint8Array(8);
    crypto.getRandomValues(iv);
    const jPtr = this.writeBytes(jsonBytes);
    const ivPtr = this.writeBytes(iv);
    try {
      this.ex.session_build_tcp(jPtr, jsonBytes.length, ivPtr);
      return this.readLastOut();
    } finally {
      this.ex.wasm_free(jPtr, jsonBytes.length || 1);
      this.ex.wasm_free(ivPtr, 8);
    }
  }

  buildUdpCommand(cmd: Record<string, unknown>): Uint8Array {
    const jsonBytes = enc.encode(JSON.stringify(cmd));
    const ptr = this.writeBytes(jsonBytes);
    try {
      this.ex.session_build_udp(ptr, jsonBytes.length);
      return this.readLastOut();
    } finally {
      this.ex.wasm_free(ptr, jsonBytes.length || 1);
    }
  }

  feedUdpDatagram(bytes: Uint8Array): UdpEvent[] {
    const ptr = this.writeBytes(bytes);
    try {
      this.ex.session_feed_udp(ptr, bytes.length);
      return JSON.parse(dec.decode(this.readLastOut())) as UdpEvent[];
    } finally {
      this.ex.wasm_free(ptr, bytes.length || 1);
    }
  }

  loadLineMap(worldId: number, segments: LineSegmentInput[], spawn: [number, number, number]): PlayerPose {
    const jsonBytes = enc.encode(JSON.stringify(segments));
    const ptr = this.writeBytes(jsonBytes);
    try {
      this.ex.session_load_linemap(worldId, ptr, jsonBytes.length, spawn[0], spawn[1], spawn[2]);
      return JSON.parse(dec.decode(this.readLastOut())) as PlayerPose;
    } finally {
      this.ex.wasm_free(ptr, jsonBytes.length || 1);
    }
  }

  stepPlayer(input: PlayerInput): PlayerPose | null {
    const jsonBytes = enc.encode(JSON.stringify(input));
    const ptr = this.writeBytes(jsonBytes);
    try {
      this.ex.session_step_player(ptr, jsonBytes.length);
      return JSON.parse(dec.decode(this.readLastOut())) as PlayerPose | null;
    } finally {
      this.ex.wasm_free(ptr, jsonBytes.length || 1);
    }
  }

  setHeroSkills(profile: HeroSkillProfileInput): boolean {
    if (typeof this.ex.session_set_hero_skills !== "function") {
      return false;
    }
    const jsonBytes = enc.encode(JSON.stringify(profile));
    const ptr = this.writeBytes(jsonBytes);
    try {
      this.ex.session_set_hero_skills(ptr, jsonBytes.length);
      return JSON.parse(dec.decode(this.readLastOut())) === true;
    } finally {
      this.ex.wasm_free(ptr, jsonBytes.length || 1);
    }
  }

  applyHitReaction(req: HitReactionInput): PlayerPose | null {
    if (typeof this.ex.session_apply_hit_reaction !== "function") {
      return null;
    }
    const jsonBytes = enc.encode(JSON.stringify(req));
    const ptr = this.writeBytes(jsonBytes);
    try {
      this.ex.session_apply_hit_reaction(ptr, jsonBytes.length);
      return JSON.parse(dec.decode(this.readLastOut())) as PlayerPose | null;
    } finally {
      this.ex.wasm_free(ptr, jsonBytes.length || 1);
    }
  }

  resetHitReaction(): void {
    this.ex.session_reset_hit_reaction?.();
  }
}
