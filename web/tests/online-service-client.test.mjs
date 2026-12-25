import assert from "node:assert/strict";
import test from "node:test";

import { OnlineServiceClient } from "../src/net/onlineServiceClient.ts";
import { OnlineSyncBridge } from "../src/net/onlineSyncBridge.ts";
import { WorldInstanceClient } from "../src/net/worldInstanceClient.ts";

test("OnlineServiceClient authenticates, syncs profile, and handles presence/chat cleanly", async () => {
  const calls = [];
  const fakeFetch = async (url, init = {}) => {
    calls.push({ url: String(url), method: init.method ?? "GET", headers: init.headers ?? {} });
    const u = String(url);
    if (u.endsWith("/v1/bootstrap")) {
      return Response.json({
        ok: true,
        service: "heav3ns-server",
        online_mode: true,
        asset_base_url: "/staging/assets",
        capabilities: {
          auth_sessions: true,
          cloud_profile_sync: true,
          knc_tcp_tunnel: "/v1/tcp-tunnel/9300",
          knc_udp_tunnel: "/v1/udp-tunnel/9401",
          live_sse_stream: "/v1/events/stream",
          guilds: true,
          sparring_rooms: true,
          pvp_queue: "/v1/pvp/arena/enqueue",
          dungeon_queue: "/api/dungeon/queue",
        },
      });
    }
    if (u.endsWith("/v1/auth/login")) {
      return Response.json({ ok: false, error: { message: "not found" } }, { status: 401 });
    }
    if (u.endsWith("/v1/auth/register")) {
      return Response.json(
        {
          ok: true,
          token: "hv_tok_test_123",
          account: {
            account_id: "acc_1",
            user_uid: 10001,
            username: "vael_online",
            status: "active",
            platform_role: "player",
          },
          profile: {
            account_id: "acc_1",
            user_uid: 10001,
            username: "vael_online",
            selected_unit_uid: 100001,
            selected_client_uid: "char_1",
            kching_balance: 100000,
            characters: [],
            inventory_json: { ed: 10000 },
            cashshop_json: {},
            economy_json: { wallet: { astrals: 1600 } },
            companions_json: {},
            skills_json: {},
            poses_json: {},
            worlds_favorites: ["ruben_village"],
            revision: 1,
            updated_at: "2026-12-22T00:00:00Z",
          },
        },
        { status: 201 }
      );
    }
    if (u.endsWith("/v1/profile/state")) {
      const body = JSON.parse(String(init.body ?? "{}"));
      return Response.json({
        ok: true,
        profile: {
          account_id: "acc_1",
          user_uid: 10001,
          username: "vael_online",
          selected_unit_uid: 100001,
          selected_client_uid: "char_1",
          kching_balance: 100000,
          characters: [],
          inventory_json: body.inventory_json ?? {},
          cashshop_json: {},
          economy_json: body.economy_json ?? {},
          companions_json: {},
          skills_json: {},
          poses_json: {},
          worlds_favorites: ["ruben_village"],
          revision: 2,
          updated_at: "2026-12-22T00:01:00Z",
        },
      });
    }
    if (u.endsWith("/v1/chat/send")) {
      return Response.json({ ok: true });
    }
    if (u.endsWith("/v1/presence/heartbeat")) {
      return Response.json({
        ok: true,
        peers: [
          {
            account_id: "acc_2",
            user_uid: 10002,
            unit_uid: 100002,
            nickname: "Astrid",
            hero_id: "elesis",
            second_class_id: "grand_master",
            world_slug: "ruben_village",
            map_id: 20000,
            pos: [100, 0, 0],
            is_right: true,
            pose_id: null,
            last_seen_ms: Date.now(),
          },
        ],
      });
    }
    return Response.json({ ok: false }, { status: 404 });
  };

  const client = new OnlineServiceClient("http://127.0.0.1:8080", fakeFetch, "");
  let hydratedRev = 0;
  const bridge = new OnlineSyncBridge(
    client,
    {
      collectPatch: () => ({ economy_json: { wallet: { astrals: 2000 } } }),
      onHydrateProfile: (p) => {
        hydratedRev = p.revision;
      },
    },
    10
  );

  const boot = await client.probeBootstrap();
  assert.equal(boot?.service, "heav3ns-server");
  assert.equal(client.serverReachable, true);

  const ok = await bridge.loginAndHydrate("vael_online", "TestPass!2026");
  assert.equal(ok, true);
  assert.equal(client.isAuthenticated(), true);
  assert.equal(hydratedRev, 1);

  const synced = await bridge.flushProfileSync();
  assert.equal(synced?.revision, 2);

  const peers = await client.sendPresenceHeartbeat({
    unit_uid: 100001,
    nickname: "Vael",
    hero_id: "elsword",
    second_class_id: "lord_knight",
    world_slug: "ruben_village",
    pos: [0, 0, 0],
  });
  assert.equal(peers.length, 1);
  assert.equal(peers[0].nickname, "Astrid");

  const chatSent = await client.sendOnlineChat({
    sender_nick: "Vael",
    message: "Online service active!",
  });
  assert.equal(chatSent, true);
  assert.ok(calls.some((c) => c.url.endsWith("/v1/auth/register")));
});

test("OnlineServiceClient falls back deterministically when server is offline", async () => {
  const failingFetch = async () => {
    throw new Error("ECONNREFUSED");
  };
  const client = new OnlineServiceClient("http://127.0.0.1:8080", failingFetch, "");
  const logs = [];
  const bridge = new OnlineSyncBridge(client, {
    collectPatch: () => ({}),
    onStatusLog: (line) => logs.push(line),
  });

  const autoOk = await bridge.initializeAutoConnect();
  assert.equal(autoOk, false);
  assert.equal(client.serverReachable, false);
  assert.ok(logs.some((l) => l.includes("offline")));

  const authRes = await client.registerOrLogin("offline_hero", "pass1234");
  assert.equal(authRes.ok, false);
  assert.equal(authRes.offline, true);
});

test("OnlineServiceClient enforces epoch fencing, single-flight dedup, 409 self-healing & idempotent settlement", async () => {
  let loginHits = 0;
  let releaseStaleLogin;
  const staleGate = new Promise((r) => {
    releaseStaleLogin = r;
  });
  let wishCalls = 0;

  const mockFetch = async (url, init = {}) => {
    const u = String(url);
    const hdrs = init.headers ?? {};
    if (u.endsWith("/v1/auth/login")) {
      loginHits += 1;
      await staleGate;
      return Response.json({
        ok: true,
        token: "hv_tok_stale_race",
        account: {
          account_id: "acc_race",
          user_uid: 10099,
          username: "race_hero",
          status: "active",
          platform_role: "player",
        },
        profile: {
          account_id: "acc_race",
          user_uid: 10099,
          username: "race_hero",
          selected_unit_uid: null,
          selected_client_uid: null,
          kching_balance: 50000,
          characters: [],
          inventory_json: {},
          cashshop_json: {},
          economy_json: {},
          companions_json: {},
          skills_json: {},
          poses_json: {},
          worlds_favorites: [],
          revision: 5,
          updated_at: "2026-12-22T00:00:00Z",
        },
      });
    }
    if (u.endsWith("/v1/profile/state")) {
      return Response.json(
        {
          ok: false,
          error: { code: "revision_conflict", message: "stale revision" },
          profile: {
            account_id: "acc_live",
            user_uid: 10050,
            username: "live_hero",
            selected_unit_uid: null,
            selected_client_uid: null,
            kching_balance: 99000,
            characters: [],
            inventory_json: {},
            cashshop_json: {},
            economy_json: {},
            companions_json: {},
            skills_json: {},
            poses_json: {},
            worlds_favorites: ["velder_village"],
            revision: 9,
            updated_at: "2026-12-22T00:05:00Z",
          },
        },
        { status: 409 }
      );
    }
    if (u.endsWith("/v1/economy/wish")) {
      wishCalls += 1;
      assert.ok(hdrs["Idempotency-Key"], "wish must send Idempotency-Key header");
      return Response.json({
        ok: true,
        tx_id: "tx_wish_1",
        receipt_hash: "a".repeat(64),
        deduplicated: false,
        revision: 10,
        drops: [{ pull_index: 1, rarity: 5, reward_id: "velder_r5_abc" }],
      });
    }
    return Response.json({ ok: true });
  };

  // 1. Single-flight deduplication + authEpoch fencing on concurrent login interrupted by logout
  const client = new OnlineServiceClient("http://127.0.0.1:8080", mockFetch, "");
  const p1 = client.registerOrLogin("race_hero", "pass1234");
  const p2 = client.registerOrLogin("race_hero", "pass1234");
  assert.equal(loginHits, 1, "concurrent registerOrLogin calls must coalesce into 1 flight");

  // Logout mid-flight bumps authEpoch so the late response CANNOT poison logged-out state
  await client.logout();
  releaseStaleLogin();
  const [r1, r2] = await Promise.all([p1, p2]);
  assert.equal(r1.ok, false);
  assert.equal(r2.ok, false);
  assert.equal(client.isAuthenticated(), false, "stale login response must not overwrite logout");

  // 2. Optimistic 409 Conflict self-healing updates local profile & notifies callback
  let healedToRev = 0;
  client.onProfileHealed = (p) => {
    healedToRev = p.revision;
  };
  client.setToken("hv_tok_live");
  client.account = {
    account_id: "acc_live",
    user_uid: 10050,
    username: "live_hero",
    status: "active",
    platform_role: "player",
  };
  const healed = await client.syncProfileState({ expected_revision: 1 });
  assert.equal(healed?.revision, 9);
  assert.equal(healedToRev, 9);

  // 3. Server-authoritative idempotent Gacha Wish
  const wish = await client.castGachaWish("velder_limited", 1, "idem-wish-42");
  assert.equal(wish.ok, true);
  assert.equal(wishCalls, 1);
  assert.equal(client.profile?.revision, 10);
});

test("OnlineSyncBridge drains offline outbox FIFO with stable Idempotency-Keys & respects ADR-0012 retry semantics", async () => {
  const seenKeys = [];
  let csAttempts = 0;
  let containmentCalls = 0;

  const mockFetch = async (url, init = {}) => {
    const u = String(url);
    const hdrs = init.headers ?? {};
    if (u.endsWith("/v1/auth/login")) {
      return Response.json({
        ok: true,
        token: "hv_tok_outbox",
        account: {
          account_id: "acc_ob",
          user_uid: 10100,
          username: "outbox_hero",
          status: "active",
          platform_role: "player",
        },
        profile: {
          account_id: "acc_ob",
          user_uid: 10100,
          username: "outbox_hero",
          selected_unit_uid: null,
          selected_client_uid: null,
          kching_balance: 50000,
          characters: [],
          inventory_json: {},
          cashshop_json: {},
          economy_json: {},
          companions_json: {},
          skills_json: {},
          poses_json: {},
          worlds_favorites: ["velder_village"],
          revision: 1,
          updated_at: "2026-12-22T00:00:00Z",
        },
      });
    }
    if (u.endsWith("/v1/cashshop/purchase")) {
      const body = JSON.parse(String(init.body ?? "{}"));
      if (body.item_id === "containment_blocked_item") {
        containmentCalls += 1;
        return Response.json(
          {
            ok: false,
            classification: "containment",
            retryable: false,
            error: { code: "service_unavailable", message: "kill-switch active" },
          },
          { status: 503 }
        );
      }
      csAttempts += 1;
      seenKeys.push(hdrs["Idempotency-Key"]);
      // First attempt returns retryable 409 settlement_in_flight -> client MUST retry once with SAME key
      if (csAttempts === 1) {
        return Response.json(
          {
            ok: false,
            retryable: true,
            error: { code: "settlement_in_flight", message: "in flight" },
          },
          { status: 409 }
        );
      }
      return Response.json({
        ok: true,
        tx_id: "tx_ob_1",
        receipt_hash: "b".repeat(64),
        kching_balance: 49500,
        revision: 2,
      });
    }
    if (u.endsWith("/v1/economy/wish")) {
      seenKeys.push(hdrs["Idempotency-Key"]);
      return Response.json({
        ok: true,
        tx_id: "tx_ob_wish_1",
        receipt_hash: "c".repeat(64),
        revision: 3,
        drops: [{ pull_index: 1, rarity: 4, reward_id: "velder_r4" }],
      });
    }
    return Response.json({ ok: true });
  };

  const client = new OnlineServiceClient("http://127.0.0.1:8080", mockFetch, "");
  let revokedReason = "";
  const bridge = new OnlineSyncBridge(client, {
    collectPatch: () => ({}),
    onSessionInvalidated: (r) => {
      revokedReason = r;
    },
  });

  // Queue 2 mutations while offline (not authenticated yet)
  await bridge.settleOrQueueCashShopPurchase("velder_wings", 500, 1, "idem-offline-cs-1");
  await bridge.settleOrQueueGachaWish("velder_standard", 1, "idem-offline-wish-1");
  assert.equal(bridge.getOutboxLength(), 2);

  // Login -> automatically drains outbox in FIFO order (and retries transient 409 with SAME Idempotency-Key!)
  const loggedIn = await bridge.loginAndHydrate("outbox_hero", "Pass!2026");
  assert.equal(loggedIn, true);
  // Wait briefly for async drainOutbox fired inside loginAndHydrate
  await new Promise((r) => setTimeout(r, 150));
  assert.equal(bridge.getOutboxLength(), 0);
  assert.deepEqual(seenKeys, [
    "idem-offline-cs-1",
    "idem-offline-cs-1",
    "idem-offline-wish-1",
  ]);
  assert.equal(client.profile?.revision, 3);

  // Containment kill-switch (503 classification=containment, retryable=false) MUST NOT retry!
  const blocked = await client.purchaseCashShopItem("containment_blocked_item", 100, 1, "idem-ks");
  assert.equal(blocked.ok, false);
  assert.equal(blocked.classification, "containment");
  assert.equal(containmentCalls, 1, "kill-switch 503 must never be blindly retried");

  // External security termination (CloseFrame 4001) clears session & fires onSessionInvalidated
  client.handleExternalRevocation("account_contained");
  assert.equal(client.isAuthenticated(), false);
  assert.equal(revokedReason, "account_contained");
});

test("WorldInstanceClient tracks multi-tenant realms, 20 Hz delta batches, stream_gap, whispers, RTT & CloseFrame 4001", () => {
  const sent = [];
  const listeners = new Map();
  const fakeWs = {
    readyState: 1,
    addEventListener(ev, fn) {
      listeners.set(ev, fn);
    },
    send(data) {
      sent.push(JSON.parse(String(data)));
    },
    close() {
      this.readyState = 3;
    },
  };

  let snapCount = 0;
  const movedPeers = [];
  let chatBubbleText = "";
  let whisperText = "";
  let gapReason = "";
  let terminatedReason = "";

  const wc = new WorldInstanceClient(
    {
      onSnapshot: ({ onlineCount }) => {
        snapCount = onlineCount;
      },
      onPlayerMove: (d) => {
        movedPeers.push(d.peer_id);
      },
      onWorldChat: (m) => {
        chatBubbleText = m.message;
      },
      onWorldWhisper: (w) => {
        whisperText = w.message;
      },
      onStreamGap: (g) => {
        gapReason = g.reason;
      },
      onSessionTerminated: (r) => {
        terminatedReason = r;
      },
    },
    "http://127.0.0.1:8080",
    () => fakeWs
  );

  wc.connect("ruben_village", {
    realm_id: "elrios-main",
    nickname: "Vael",
    hero_id: "elsword",
    second_class_id: "lord_knight",
  });
  listeners.get("open")();
  assert.equal(sent[0].type, "hello");
  assert.equal(sent[0].realm_id, "elrios-main");

  listeners.get("message")({
    data: JSON.stringify({
      type: "world_snapshot",
      self_peer_id: "peer_self",
      realm_id: "elrios-main",
      world_slug: "ruben_village",
      channel_id: "ch-1",
      generation_epoch: 1,
      room_seq: 10,
      online_count: 2,
      players: [
        { peer_id: "peer_self", nickname: "Vael", hero_id: "elsword", pos: [0, 0, 0], vel: [0, 0, 0] },
        { peer_id: "peer_other", nickname: "Astrid", hero_id: "elesis", pos: [100, 0, 0], vel: [0, 0, 0] },
      ],
    }),
  });
  assert.equal(snapCount, 2);
  assert.equal(wc.getRemotePlayers().length, 1);
  assert.equal(wc.lastRoomSeq, 10);

  // Coalesced 20 Hz world_delta_batch frame
  listeners.get("message")({
    data: JSON.stringify({
      type: "world_delta_batch",
      seq: 11,
      realm_id: "elrios-main",
      generation_epoch: 1,
      server_ms: Date.now(),
      deltas: [
        { peer_id: "peer_other", pos: [180, 0, 0], vel: [120, 0, 0], is_right: true, anim_state: "run" },
        { peer_id: "peer_self", pos: [0, 0, 0], vel: [0, 0, 0], is_right: true, anim_state: "wait" },
      ],
    }),
  });
  assert.deepEqual(movedPeers, ["peer_other"]);
  assert.equal(wc.getSyncStats().batchesReceived, 1);
  assert.equal(wc.getSyncStats().lastRoomSeq, 11);

  // Unknown peer in world_delta_batch triggers rate-limited in-band sync_request self-heal!
  listeners.get("message")({
    data: JSON.stringify({
      type: "world_delta_batch",
      seq: 12,
      deltas: [{ peer_id: "peer_unknown_aoi", pos: [300, 0, 0], vel: [0, 0, 0], is_right: true, anim_state: "wait" }],
    }),
  });
  assert.ok(sent.some((m) => m.type === "sync_request"));
  assert.equal(wc.getSyncStats().syncRequestsSent, 1);

  // Private whisper & town chat
  listeners.get("message")({
    data: JSON.stringify({
      type: "world_whisper",
      seq: 13,
      from_peer_id: "peer_other",
      from_nick: "Astrid",
      to_peer_id: "peer_self",
      message: "Secret raid invite!",
      realm_id: "elrios-main",
      world_slug: "ruben_village",
    }),
  });
  assert.equal(whisperText, "Secret raid invite!");
  wc.sendWhisper("peer_other", "On my way!");
  assert.ok(sent.some((m) => m.type === "whisper" && m.to_peer_id === "peer_other"));

  // stream_gap + pong EMA RTT / jitter / clock offset tracking
  listeners.get("message")({
    data: JSON.stringify({ type: "stream_gap", reason: "consumer_lagged", skipped: 5, current_seq: 17 }),
  });
  assert.equal(gapReason, "consumer_lagged");
  assert.equal(wc.getSyncStats().gapsRecovered, 1);

  listeners.get("message")({
    data: JSON.stringify({ type: "pong", ts: Date.now() - 25, server_ms: Date.now() + 100 }),
  });
  assert.ok(wc.rttMs !== null && wc.rttMs >= 0);
  assert.ok(Math.abs(wc.serverClockOffsetMs) >= 50);

  listeners.get("message")({
    data: JSON.stringify({
      type: "world_chat",
      seq: 18,
      peer_id: "peer_other",
      sender_nick: "Astrid",
      message: "See you in Velder!",
      realm_id: "elrios-main",
      world_slug: "ruben_village",
      channel_id: "ch-1",
    }),
  });
  assert.equal(chatBubbleText, "See you in Velder!");

  wc.transferRealm("rp-guild", "velder_village");
  assert.ok(
    sent.some(
      (m) =>
        m.type === "zone_transfer" &&
        m.target_world_slug === "velder_village" &&
        m.target_realm_id === "rp-guild"
    )
  );

  // Client-side Pong Watchdog: 2 missed pongs force-close stale socket (4009) and schedule reconnect!
  assert.equal(wc.checkHeartbeatWatchdogTick(), false); // sends ping 1 (awaitingPong = true)
  assert.equal(wc.checkHeartbeatWatchdogTick(), false); // missedPong 1
  assert.equal(wc.checkHeartbeatWatchdogTick(), true); // missedPong 2 -> force-close + reconnect!
  assert.equal(wc.getSyncStats().watchdogReconnects, 1);

  // Re-open and verify CloseFrame 4001 permanent termination
  wc.connect("ruben_village", {
    realm_id: "elrios-main",
    nickname: "Vael",
    hero_id: "elsword",
    second_class_id: "lord_knight",
  });
  listeners.get("open")();
  listeners.get("close")({ code: 4001, reason: "account_contained" });
  assert.equal(terminatedReason, "account_contained");
  assert.equal(wc.getRemotePlayers().length, 0);
  wc.disconnect();
});

test("RemotePlayerManager resolves canonical R2 hero field GLBs at 1.0x meter scale with frustumCulled=false", async () => {
  const fs = await import("node:fs");
  const path = await import("node:path");
  const src = fs.readFileSync(
    path.resolve(import.meta.dirname, "../src/scene/remotePlayerManager.ts"),
    "utf8"
  );

  // Must use real lobby/field_<hero>.glb paths (never non-existent characters/*_field_rig.glb)
  for (const hero of ["elsword", "aisha", "rena", "raven", "eve", "chung", "ara", "elesis"]) {
    assert.ok(
      src.includes(`${hero}: "lobby/field_${hero}.glb"`),
      `missing canonical field GLB mapping for ${hero}`
    );
  }
  assert.equal(src.includes("_field_rig.glb"), false, "stale _field_rig.glb path must be removed");

  // Must route GLB URLs through resolveCdnAssetUrl for production R2 delivery
  assert.ok(src.includes("resolveCdnAssetUrl("));

  // Must NOT apply double worldScale (0.01) to already-meter-scaled hero field GLBs
  assert.equal(
    src.includes(".scale.setScalar(this.worldScale)"),
    false,
    "remote hero GLBs are already in meters and must not be scaled by worldScale (0.01)"
  );

  // Must prevent skinned-mesh frustum culling & shared-geometry disposal bugs
  assert.ok(src.includes("obj.frustumCulled = false;"));
  assert.ok(src.includes("this.loader.parseAsync(buf.slice(0)"));
  assert.equal(src.includes("SkeletonUtils.clone"), false);
  assert.ok(src.includes("applyElswordCharacterShader(mesh, this.shaderGlobals, mesh.name"));
  assert.ok(src.includes("enableOutline: true"));
  assert.ok(src.includes("hashSenderHue(avatar.nickname)"));
  assert.ok(src.includes("ent.avatar.pose_id"));
});

test("OnlineSyncBridge settles atomic multi-item Cash Shop orders, blocks phantom grants on reject, and never drops concurrent profile flushes", async () => {
  const postedOrders = [];
  const postedClaims = [];
  const profilePuts = [];
  let rev = 1;
  let kc = 100_000;
  let releaseFirstPut = null;

  const mockFetch = async (url, init = {}) => {
    const u = String(url);
    const body = init.body ? JSON.parse(String(init.body)) : {};
    if (u.endsWith("/v1/auth/login")) {
      return Response.json({
        ok: true,
        token: "tok_order_test",
        account: { account_id: "acc_ord", user_uid: 10200, username: "wcruz3", status: "active", platform_role: "player" },
        profile: {
          account_id: "acc_ord",
          user_uid: 10200,
          username: "wcruz3",
          selected_unit_uid: null,
          selected_client_uid: null,
          kching_balance: kc,
          characters: [],
          inventory_json: {},
          cashshop_json: {},
          economy_json: {},
          companions_json: {},
          skills_json: {},
          poses_json: {},
          worlds_favorites: ["ruben_village"],
          revision: rev,
          updated_at: "2026-12-25T10:00:00Z",
        },
      });
    }
    if (u.endsWith("/v1/cashshop/purchase")) {
      postedOrders.push(body);
      if (body.items?.[0]?.item_id === "reject_broke") {
        return Response.json(
          { ok: false, retryable: false, error: { code: "insufficient_balance", message: "Insufficient K-Ching." } },
          { status: 400 }
        );
      }
      const total = (body.items ?? []).reduce((s, it) => s + it.price_kc * it.quantity, 0);
      kc -= total;
      rev += 1;
      return Response.json({
        ok: true,
        tx_id: `tx_ord_${rev}`,
        receipt_hash: "d".repeat(64),
        total_spent_kc: total,
        kching_balance: kc,
        revision: rev,
        locker_entries: (body.items ?? []).map((it, idx) => ({
          entry_id: `csl_${rev}_${idx + 1}`,
          product_no: it.product_no,
          claimed: body.delivery_mode !== "locker",
        })),
        owned_product_nos: (body.items ?? []).map((it) => it.product_no),
      });
    }
    if (u.endsWith("/v1/cashshop/locker/claim")) {
      postedClaims.push(body);
      rev += 1;
      return Response.json({ ok: true, claimed_count: 1, revision: rev });
    }
    if (u.endsWith("/v1/profile/state")) {
      profilePuts.push(body);
      if (profilePuts.length === 1) {
        await new Promise((r) => {
          releaseFirstPut = r;
        });
      }
      rev += 1;
      return Response.json({
        ok: true,
        profile: {
          account_id: "acc_ord",
          user_uid: 10200,
          username: "wcruz3",
          selected_unit_uid: null,
          selected_client_uid: null,
          kching_balance: kc,
          characters: [],
          inventory_json: body.inventory_json ?? {},
          cashshop_json: {},
          economy_json: {},
          companions_json: {},
          skills_json: {},
          poses_json: {},
          worlds_favorites: ["ruben_village"],
          revision: rev,
          updated_at: "2026-12-25T10:01:00Z",
        },
      });
    }
    return Response.json({ ok: true });
  };

  let invSeq = 1;
  const client = new OnlineServiceClient("http://127.0.0.1:8080", mockFetch, "");
  const bridge = new OnlineSyncBridge(client, {
    collectPatch: () => ({ inventory_json: { version: 2, seq: invSeq } }),
  });
  await bridge.loginAccount("wcruz3", "StrongPass!2026");

  // 1. Atomic multi-item checkout settles in 1 HTTP call & reconciles balance/revision
  const res = await bridge.settleOrQueueCashShopOrder({
    delivery_mode: "equip",
    idempotency_key: "cso_test_1",
    items: [
      { item_id: "246700", product_no: 246700, product_id: 246700, name: "Chung Package", category_label: "Costume Bundles", archetype: "package", hero_id: "chung", price_kc: 9100, quantity: 1 },
      { item_id: "117187", product_no: 117187, product_id: 117187, name: "Wyvern Claw", category_label: "Support", archetype: "accessory", hero_id: "all", price_kc: 2000, quantity: 1 },
    ],
  });
  assert.equal(res.ok, true);
  assert.equal(res.settledOnline, true);
  assert.equal(res.kching_balance, 88_900);
  assert.equal(postedOrders.length, 1);
  assert.equal(postedOrders[0].items.length, 2);

  // 2. Hard server rejection MUST return ok=false and NOT enqueue in offline outbox!
  const rej = await bridge.settleOrQueueCashShopOrder({
    delivery_mode: "equip",
    idempotency_key: "cso_test_rej",
    items: [
      { item_id: "reject_broke", product_no: 999, product_id: 999, name: "Expensive", category_label: "Weapon", archetype: "costume", hero_id: "chung", price_kc: 999999, quantity: 1 },
    ],
  });
  assert.equal(rej.ok, false);
  assert.equal(rej.settledOnline, false);
  assert.equal(bridge.getOutboxLength(), 0);

  // 3. Server-authoritative locker claim settles cleanly
  const clm = await bridge.settleOrQueueCashShopLockerClaim({
    entryId: "csl_2_1",
    idempotencyKey: "csl_test_1",
  });
  assert.equal(clm.ok, true);
  assert.equal(clm.settledOnline, true);
  assert.equal(postedClaims.length, 1);

  // 4. Follow-up profile flush coalescing: never drop a post-purchase inventory save while an older PUT is in flight!
  const firstFlush = bridge.flushProfileSync();
  await new Promise((r) => setTimeout(r, 10));
  invSeq = 2;
  await bridge.flushProfileSync(); // called while firstFlush is still in flight -> schedules follow-up!
  releaseFirstPut();
  await firstFlush;
  assert.equal(profilePuts.length, 2, "Must execute follow-up PUT with latest post-purchase inventory");
  assert.equal(profilePuts[1].inventory_json.seq, 2);
});

test("OnlineSyncBridge.settleGachaWishOrder flushes pending rewards first, reconciles wallet, and blocks phantom pulls on reject", async () => {
  const callOrder = [];
  let rev = 1;
  let astrals = 1600;
  let limitedVouchers = 2;

  const mockFetch = async (url, init = {}) => {
    const u = String(url);
    const body = init.body ? JSON.parse(String(init.body)) : {};
    if (u.endsWith("/v1/auth/login")) {
      return Response.json({
        ok: true,
        token: "tok_wish_test",
        account: { account_id: "acc_w", user_uid: 10300, username: "wcruz3", status: "active", platform_role: "player" },
        profile: {
          account_id: "acc_w",
          user_uid: 10300,
          username: "wcruz3",
          selected_unit_uid: null,
          selected_client_uid: null,
          kching_balance: 50_000,
          characters: [],
          inventory_json: {},
          cashshop_json: {},
          economy_json: { wallet: { astrals, limitedVouchers, standardTickets: 10 } },
          companions_json: {},
          skills_json: {},
          poses_json: {},
          worlds_favorites: ["ruben_village"],
          revision: rev,
          updated_at: "2026-12-25T11:00:00Z",
        },
      });
    }
    if (u.endsWith("/v1/profile/state")) {
      callOrder.push("profile_put");
      if (typeof body.economy_json?.wallet?.limitedVouchers === "number") {
        limitedVouchers = body.economy_json.wallet.limitedVouchers;
      }
      rev += 1;
      return Response.json({
        ok: true,
        profile: {
          account_id: "acc_w",
          user_uid: 10300,
          username: "wcruz3",
          selected_unit_uid: null,
          selected_client_uid: null,
          kching_balance: 50_000,
          characters: [],
          inventory_json: {},
          cashshop_json: {},
          economy_json: { wallet: { astrals, limitedVouchers, standardTickets: 10 } },
          companions_json: {},
          skills_json: {},
          poses_json: {},
          worlds_favorites: ["ruben_village"],
          revision: rev,
          updated_at: "2026-12-25T11:00:01Z",
        },
      });
    }
    if (u.endsWith("/v1/economy/wish")) {
      callOrder.push(`wish:${body.banner_id}:${body.count}`);
      if (body.banner_id === "reject_broke") {
        return Response.json(
          { ok: false, retryable: false, error: { code: "validation_error", message: "Insufficient wish currency." } },
          { status: 400 }
        );
      }
      const used = Math.min(limitedVouchers, body.count);
      limitedVouchers -= used;
      const spentAstrals = (body.count - used) * 160;
      astrals -= spentAstrals;
      rev += 1;
      return Response.json({
        ok: true,
        tx_id: `wish_tx_${rev}`,
        receipt_hash: "e".repeat(64),
        spent_tickets: used,
        spent_astrals: spentAstrals,
        wallet: { astrals, limitedVouchers, standardTickets: 10, radiantStardust: 2, lumenShards: 0 },
        pity: { fiveStarPity: body.count, fourStarPity: 0, totalPulls: body.count },
        drops: [{ pull_index: 1, rarity: 4, reward_id: "ib_r4_1" }],
        revision: rev,
      });
    }
    return Response.json({ ok: true });
  };

  let localLimited = 3; // Simulates claiming +1 Daily Free Voucher right before wishing!
  const client = new OnlineServiceClient("http://127.0.0.1:8080", mockFetch, "");
  const bridge = new OnlineSyncBridge(client, {
    collectPatch: () => ({
      economy_json: { wallet: { astrals, limitedVouchers: localLimited, standardTickets: 10 } },
    }),
  }, 5000);
  await bridge.loginAccount("wcruz3", "StrongPass!2026");

  // Schedule dirty profile (claimed free voucher) then immediately settle a 10-pull wish
  bridge.scheduleProfileSync();
  const res = await bridge.settleGachaWishOrder("ib_starlight_choir", 10, "idem-wish-order-1");
  assert.equal(res.ok, true);
  assert.equal(res.settledOnline, true);
  assert.deepEqual(callOrder, ["profile_put", "wish:ib_starlight_choir:10"], "Pending reward patch must flush BEFORE POST /v1/economy/wish");
  assert.equal(res.spent_tickets, 3, "Server must see the newly flushed 3rd limited voucher");
  assert.equal(res.spent_astrals, 7 * 160);
  assert.equal(res.wallet?.astrals, 1600 - 7 * 160);
  assert.equal(client.profile?.economy_json?.wallet?.astrals, 1600 - 7 * 160);

  // Hard server rejection MUST return ok=false and NOT enqueue in offline outbox
  const rej = await bridge.settleGachaWishOrder("reject_broke", 10, "idem-wish-order-rej");
  assert.equal(rej.ok, false);
  assert.equal(rej.settledOnline, false);
  assert.equal(bridge.getOutboxLength(), 0);
});
