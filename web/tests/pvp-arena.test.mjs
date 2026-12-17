import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

import {
  getCharacterPvpRestrictionReason,
  isCharacterPvpEligible,
} from "../src/characters/heroes/index.ts";
import { PvpQueueClient } from "../src/pvp/pvpQueueClient.ts";
import {
  MAX_MAP_BANS,
  OFFICIAL_PVP_MODES,
  PvpState,
  computeMatchType,
  resolveRankFromRating,
} from "../src/pvp/pvpState.ts";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ASSETS_DIR = path.resolve(__dirname, "../../staging/assets");
const MANIFEST_PATH = path.join(ASSETS_DIR, "pvp_manifest.json");

// Exact JoySwordCloud `SEASON2_ARENA_MAP_IDS` from elsword-rust/src/core/pvp/matchmaking/rules.rs
const EXPECTED_SEASON2_WORLD_IDS = [1, 2, 34, 67, 73, 162, 169, 243, 292, 293, 346, 347];

test("pvp_manifest.json has all 12 official Season 2 PvP Arenas + Training Room with valid GLBs, LineMaps, and KOM UI sprites", () => {
  assert.ok(fs.existsSync(MANIFEST_PATH), "staging/assets/pvp_manifest.json must exist");
  const manifest = JSON.parse(fs.readFileSync(MANIFEST_PATH, "utf8"));

  assert.equal(manifest.official_stage_count, 12, "Must export all 12 official Season 2 PvP Arena stages");
  assert.equal(manifest.stage_count, 13, "Must export 12 official stages + Free Training Room");

  const officialIds = manifest.stages
    .filter((s) => s.official_rotation)
    .map((s) => s.world_id)
    .sort((a, b) => a - b);
  assert.deepEqual(officialIds, EXPECTED_SEASON2_WORLD_IDS, "Official PvP stage world_ids must match JoySwordCloud rules.rs");

  for (const stage of manifest.stages) {
    const glbFile = path.join(ASSETS_DIR, stage.glb_path);
    assert.ok(fs.existsSync(glbFile), `Missing stage GLB: ${stage.glb_path}`);
    const glbHeader = fs.readFileSync(glbFile).subarray(0, 4).toString("ascii");
    assert.equal(glbHeader, "glTF", `Invalid GLB magic header for ${stage.slug}`);
    assert.ok(stage.glb_bytes > 50_000, `Stage GLB unexpectedly tiny for ${stage.slug}: ${stage.glb_bytes}`);

    const lmFile = path.join(ASSETS_DIR, stage.linemap_path);
    assert.ok(fs.existsSync(lmFile), `Missing stage LineMap: ${stage.linemap_path}`);
    const lm = JSON.parse(fs.readFileSync(lmFile, "utf8"));
    assert.ok(lm.segments.length >= 3, `Stage ${stage.slug} must have >= 3 LineMap segments`);
    assert.ok(lm.red_spawns.length >= 4, `Stage ${stage.slug} must have >= 4 Red Team spawns`);
    assert.ok(lm.blue_spawns.length >= 1, `Stage ${stage.slug} must have >= 1 Blue Team spawn`);
    assert.ok(["flat", "tiered", "vertical"].includes(stage.metrics.layout_tag));

    const thumbFile = path.join(ASSETS_DIR, stage.thumbnail_path);
    assert.ok(fs.existsSync(thumbFile), `Missing KOM thumbnail: ${stage.thumbnail_path}`);
    const pngMagic = fs.readFileSync(thumbFile).subarray(0, 4);
    assert.deepEqual([...pngMagic], [0x89, 0x50, 0x4e, 0x47], `Invalid PNG thumbnail for ${stage.slug}`);
  }

  for (const key of ["minimap_arena", "rank_f", "rank_e", "rank_d", "rank_c", "rank_b", "rank_a", "rank_s", "rank_ss"]) {
    const sprite = manifest.ui_sprites[key];
    assert.ok(sprite, `Missing UI sprite record: ${key}`);
    assert.ok(fs.existsSync(path.join(ASSETS_DIR, sprite.path)), `Missing UI PNG on disk: ${sprite.path}`);
  }
});

test("PvpState enforces Season 2 mode rules, 3-map veto cap, unbanned rotation, and full queue->ready->arena lifecycle", () => {
  const manifest = JSON.parse(fs.readFileSync(MANIFEST_PATH, "utf8"));
  const state = new PvpState(manifest, false);

  // 1. Verify match_type 0..5 exact parity with JoySwordCloud rules.rs
  assert.equal(computeMatchType(1, "team"), 0);
  assert.equal(computeMatchType(2, "team"), 1);
  assert.equal(computeMatchType(3, "team"), 2);
  assert.equal(computeMatchType(1, "deathmatch"), 3);
  assert.equal(computeMatchType(2, "deathmatch"), 4);
  assert.equal(computeMatchType(3, "deathmatch"), 5);
  assert.deepEqual(
    OFFICIAL_PVP_MODES.map((m) => [m.match_type, m.win_kills, m.time_limit_secs]),
    [
      [0, 3, 300],
      [1, 4, 300],
      [2, 6, 300],
      [3, 5, 420],
      [4, 8, 420],
      [5, 12, 420],
    ]
  );

  // 2. Map Veto cap (max 3) & Training Room exclusion
  assert.equal(state.toggleBanStage("training_room").ok, false);
  const banTargets = ["forest_of_el", "banthus_cave", "eleos_bay"];
  for (const slug of banTargets) {
    const res = state.toggleBanStage(slug);
    assert.equal(res.ok, true);
    assert.equal(res.banned, true);
  }
  assert.equal(state.getSnapshot().bannedSlugs.length, MAX_MAP_BANS);
  assert.equal(state.toggleBanStage("winter_velder").ok, false, "4th ban must be rejected");

  // 3. Queue map selection never picks a vetoed map across 100 seeds
  for (let seed = 0; seed < 100; seed++) {
    const picked = state.selectQueueStage(seed);
    assert.equal(picked.official_rotation, true);
    assert.equal(banTargets.includes(picked.slug), false, `Picked vetoed stage ${picked.slug}`);
  }

  // 4. Full Queue -> Searching -> Match Found -> Accept -> In Arena -> Leave Arena lifecycle
  state.setTeamSize(2);
  state.setFormat("deathmatch");
  assert.equal(state.getMatchType(), 4);
  assert.equal(state.startQueue({ serverBacked: false }), true);
  assert.equal(state.getSnapshot().phase, "searching");

  const ev = state.tick(4.0, 42);
  assert.equal(ev, "match_found");
  assert.equal(state.getSnapshot().phase, "match_found");
  assert.ok(state.getSnapshot().pendingMatch !== null);

  const accepted = state.acceptMatch();
  assert.ok(accepted !== null);
  assert.equal(accepted.mode.win_kills, 8);
  assert.equal(state.getSnapshot().phase, "loading");

  state.markArenaLoaded();
  assert.equal(state.getSnapshot().phase, "in_arena");
  state.recordScore("red", 2);
  assert.equal(state.getSnapshot().activeMatch.redScore, 2);

  state.leaveArena();
  assert.equal(state.getSnapshot().phase, "idle");
  assert.equal(state.getSnapshot().activeLocationName, "Ruben Village");

  // 5. Ready timeout cancels cleanly
  state.startQueue({ serverBacked: false });
  state.tick(4.0, 7);
  assert.equal(state.getSnapshot().phase, "match_found");
  assert.equal(state.tick(20.0), "ready_timeout");
  assert.equal(state.getSnapshot().phase, "idle");

  // 6. Direct stage entry & rank tiers
  const direct = state.enterStageDirectly("hope_bridge");
  assert.ok(direct !== null);
  assert.equal(direct.stage.world_id, 346);
  assert.equal(resolveRankFromRating(2450), "ss");
  assert.equal(resolveRankFromRating(1850), "a");
});

test("PvpQueueClient targets exact JoySwordCloud /v1/pvp/arena/* HTTP endpoints and falls back cleanly when offline", async () => {
  const calls = [];
  const mockFetch = async (url, init = {}) => {
    calls.push({ url: String(url), method: init.method ?? "GET", body: init.body ? JSON.parse(String(init.body)) : null });
    if (String(url).endsWith("/enqueue")) {
      return {
        ok: true,
        status: 200,
        json: async () => ({ queued: true, queue_depth: 5, estimated_wait_ms: 9000 }),
      };
    }
    if (String(url).includes("/queue/777") && (init.method ?? "GET") === "GET") {
      return {
        ok: true,
        status: 200,
        json: async () => ({ queued: false, in_match: true, match_id: 99, world_id: 346 }),
      };
    }
    return { ok: true, status: 200, json: async () => ({ ok: true }) };
  };

  const client = new PvpQueueClient("http://127.0.0.1:8080", mockFetch);
  const enq = await client.enqueue("hero_pvp", 777, 3);
  assert.equal(enq.serverBacked, true);
  assert.equal(enq.queueDepth, 5);
  assert.equal(enq.estimatedWaitSecs, 9);

  const poll = await client.pollStatus(777);
  assert.equal(poll.matched, true);
  assert.equal(poll.mapWorldId, 346);

  await client.sendHeartbeat(777);
  await client.cancel(777);

  assert.deepEqual(
    calls.map((c) => `${c.method} ${c.url}`),
    [
      "POST http://127.0.0.1:8080/v1/pvp/arena/enqueue",
      "GET http://127.0.0.1:8080/v1/pvp/arena/queue/777",
      "POST http://127.0.0.1:8080/v1/pvp/arena/heartbeat/777",
      "DELETE http://127.0.0.1:8080/v1/pvp/arena/queue/777",
    ]
  );

  // Offline network failure falls back gracefully to instant practice arena queue
  const offlineClient = new PvpQueueClient("http://127.0.0.1:8080", async () => {
    throw new Error("ECONNREFUSED");
  });
  const fb = await offlineClient.enqueue("hero_pvp", 777, 0);
  assert.equal(fb.serverBacked, false);
  assert.equal(fb.queued, true);
});

test("PvpState strictly blocks Aisha (Elemental Master), Chung (Iron Paladin), and Eve (Code: Nemesis) from PvP Queue & Arenas and prevents queue smuggling", () => {
  const manifest = JSON.parse(fs.readFileSync(MANIFEST_PATH, "utf8"));
  const state = new PvpState(manifest, false);

  for (const [heroId, classId] of [
    ["aisha", "elemental_master"],
    ["chung", "iron_paladin"],
    ["eve", "code_nemesis"],
  ]) {
    assert.equal(isCharacterPvpEligible(heroId, classId), false);
    const reason = getCharacterPvpRestrictionReason(heroId, classId);
    assert.ok(reason && reason.length > 10);

    // 1. Direct lock on all 4 PvP entry paths when restricted hero is active
    state.setFighterEligibility(false, reason);
    assert.equal(state.isFighterPvpEligible(), false);
    assert.equal(state.getSnapshot().pvpEligible, false);
    assert.equal(state.getSnapshot().pvpRestrictionReason, reason);
    assert.equal(state.startQueue({ serverBacked: false }), false, `${heroId}/${classId} must be blocked from startQueue`);
    assert.equal(state.getSnapshot().phase, "idle");
    assert.equal(state.triggerMatchFound({ source: "practice", seed: 1 }), null, `${heroId}/${classId} must be blocked from triggerMatchFound`);
    assert.equal(state.acceptMatch(), null, `${heroId}/${classId} must be blocked from acceptMatch`);
    assert.equal(state.enterStageDirectly("training_room"), null, `${heroId}/${classId} must be blocked from Training Room / direct arena entry`);
    assert.equal(state.enterStageDirectly("wally_castle_roof"), null, `${heroId}/${classId} must be blocked from Wally's Castle Roof`);
    assert.equal(state.getSnapshot().activeMatch, null);

    // 2. Anti-smuggling: queue on eligible Elsword -> swap to restricted hero mid-search OR mid-match_found -> auto-cancels!
    state.setFighterEligibility(true);
    assert.equal(state.startQueue({ serverBacked: false }), true);
    assert.equal(state.getSnapshot().phase, "searching");
    state.setFighterEligibility(false, reason);
    assert.equal(state.getSnapshot().phase, "idle", `Switching to ${heroId} mid-search MUST cancel queue`);

    state.setFighterEligibility(true);
    assert.equal(state.startQueue({ serverBacked: false }), true);
    assert.equal(state.tick(4.0, 99), "match_found");
    assert.equal(state.getSnapshot().phase, "match_found");
    state.setFighterEligibility(false, reason);
    assert.equal(state.getSnapshot().phase, "idle", `Switching to ${heroId} during Ready Check MUST cancel pending match`);
    assert.equal(state.getSnapshot().pendingMatch, null);
    assert.equal(state.acceptMatch(), null);
  }

  // 3. Switching back to PvP-eligible fighter (Elsword / Lord Knight) cleanly restores full PvP access
  assert.equal(isCharacterPvpEligible("elsword", "lord_knight"), true);
  state.setFighterEligibility(true);
  assert.equal(state.getSnapshot().pvpEligible, true);
  assert.equal(state.getSnapshot().pvpRestrictionReason, null);
  assert.equal(state.startQueue({ serverBacked: false }), true);
  assert.equal(state.getSnapshot().phase, "searching");
  assert.equal(state.cancelQueue(), true);
  assert.ok(state.enterStageDirectly("training_room") !== null);
});
