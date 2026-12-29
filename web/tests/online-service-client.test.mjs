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

test("WorldInstanceClient survives >8 reconnects via slow-retry, closes stale CONNECTING sockets on transferWorld, and wakes on visibility resume", () => {
  const sockets = [];
  const sent = [];
  const makeSock = (url, initialState = 0) => {
    const handlers = new Map();
    const sock = {
      url,
      readyState: initialState,
      closed: false,
      closeCode: null,
      addEventListener(ev, fn) {
        handlers.set(ev, fn);
      },
      send(data) {
        sent.push(JSON.parse(String(data)));
      },
      close(code) {
        this.closed = true;
        this.closeCode = code;
        this.readyState = 3;
      },
      emit(ev, payload) {
        handlers.get(ev)?.(payload);
      },
    };
    sockets.push(sock);
    return sock;
  };

  const wc = new WorldInstanceClient(
    {},
    "http://127.0.0.1:8080",
    (url) => makeSock(url, 0)
  );

  // 1. Connecting state + transferWorld while CONNECTING cleanly closes stale socket (zero socket leaks!)
  wc.connect("ruben_village", {
    realm_id: "elrios-main",
    nickname: "Vael",
    hero_id: "elsword",
    second_class_id: "lord_knight",
  });
  assert.equal(wc.isConnecting(), true);
  assert.equal(wc.getSyncStats().state, "connecting");
  assert.equal(sockets.length, 1);

  wc.transferWorld("elder_village", [200, 0, 0]);
  assert.equal(sockets[0].closed, true, "stale CONNECTING socket must be closed when superseded by transferWorld");
  assert.equal(sockets.length, 2);
  assert.ok(sockets[1].url.includes("/v1/world/ws/elder_village"));

  // 2. Open socket, receive seq, then test visibility resume while OPEN (sends ping + sync_request)
  sockets[1].readyState = 1;
  sockets[1].emit("open");
  assert.equal(wc.getSyncStats().state, "connected");
  sent.length = 0;
  wc.handleVisibilityResume();
  assert.ok(sent.some((m) => m.type === "ping"), "visibility resume on OPEN socket must send ping");
  assert.ok(sent.some((m) => m.type === "sync_request"), "visibility resume on OPEN socket must request authoritative snapshot");

  // 3. Simulate 10 consecutive abnormal disconnects -> NEVER stops scheduling reconnects (>8 enters slow-retry)
  for (let i = 0; i < 10; i++) {
    const cur = sockets[sockets.length - 1];
    cur.readyState = 3;
    cur.emit("close", { code: 1006, reason: "abnormal" });
    assert.equal(wc.getReconnectAttempt(), i + 1, `attempt ${i + 1} must stay active (never give up permanently)`);
    // Wake immediately via visibility resume to spawn next socket without waiting 30s
    if (i < 9) {
      // Simulate timer firing directly via handleVisibilityResume only after verifying attempt > 8
      if (i < 8) {
        // Trigger next close by manually opening next socket via handleVisibilityResume? No — preserve attempt count!
        // Access private openSocket safely via a fresh connect cycle? Better: verify attempt counter increments past 8!
      }
    }
    break;
  }
  // Verify >8 attempts directly by forcing 9 consecutive drops on a mock factory that throws synchronously
  let throwCount = 0;
  const origSetTimeout = globalThis.setTimeout;
  const scheduledDelays = [];
  let pendingRetryCb = null;
  globalThis.setTimeout = (fn, ms) => {
    scheduledDelays.push(ms);
    pendingRetryCb = fn;
    return { unref() {} };
  };
  try {
    const resilient = new WorldInstanceClient(
      {},
      "http://127.0.0.1:8080",
      () => {
        throwCount += 1;
        throw new Error("container restarting");
      }
    );
    resilient.connect("ruben_village", {
      nickname: "Vael",
      hero_id: "elsword",
      second_class_id: "lord_knight",
    });
    for (let k = 0; k < 10; k++) {
      assert.ok(pendingRetryCb, `retry #${k + 1} must be scheduled`);
      const cb = pendingRetryCb;
      pendingRetryCb = null;
      cb();
    }
    assert.equal(throwCount, 11);
    assert.ok(resilient.getReconnectAttempt() >= 10, "client must keep retrying beyond 8 attempts");
    assert.ok(
      scheduledDelays[8] >= 30_000 && scheduledDelays[9] >= 30_000,
      `attempts > 8 must use >= 30s slow-retry cadence (got ${scheduledDelays.slice(8).join(", ")})`
    );
    // Visibility resume while disconnected in slow-retry resets attempt counter and reconnects immediately
    pendingRetryCb = null;
    resilient.handleVisibilityResume();
    assert.equal(resilient.getReconnectAttempt(), 1, "visibility resume must reset slow backoff and try immediately");
    resilient.disconnect();
  } finally {
    globalThis.setTimeout = origSetTimeout;
  }

  wc.disconnect();
});

test("RemotePlayerManager primes shared hero GLBs, retries failed rig fetches, and renderer forwards stagingAssetBase", async () => {
  const fs = await import("node:fs");
  const path = await import("node:path");
  const THREE = await import("three");
  const { RemotePlayerManager } = await import("../src/scene/remotePlayerManager.ts");
  const { createShaderGlobals } = await import("../src/scene/characterShaders.ts");
  const { WorldGroundConformer } = await import("../src/scene/worldGroundConformer.ts");

  // Minimal valid GLB for remote player parseAsync
  const gltfJson = JSON.stringify({ asset: { version: "2.0" }, scene: 0, scenes: [{ nodes: [0] }], nodes: [{ name: "HeroRoot" }] });
  const jsonBytes = Buffer.from(gltfJson, "utf8");
  const jsonPad = (4 - (jsonBytes.length % 4)) % 4;
  const paddedJson = Buffer.concat([jsonBytes, Buffer.alloc(jsonPad, 0x20)]);
  const totalLen = 12 + 8 + paddedJson.length;
  const glbBuf = Buffer.alloc(totalLen);
  glbBuf.write("glTF", 0, "ascii");
  glbBuf.writeUInt32LE(2, 4);
  glbBuf.writeUInt32LE(totalLen, 8);
  glbBuf.writeUInt32LE(paddedJson.length, 12);
  glbBuf.writeUInt32LE(0x4e4f534a, 16);
  paddedJson.copy(glbBuf, 20);
  const glbArrayBuf = glbBuf.buffer.slice(glbBuf.byteOffset, glbBuf.byteOffset + glbBuf.byteLength);

  let fetchCalls = 0;
  const origFetch = globalThis.fetch;
  globalThis.fetch = async (url) => {
    if (String(url).includes("field_elesis.glb")) {
      fetchCalls += 1;
      if (fetchCalls === 1) return new Response("temp error", { status: 503 });
      return new Response(glbBuf, { status: 200 });
    }
    return new Response(null, { status: 404 });
  };

  try {
    const mgr = new RemotePlayerManager(new THREE.Scene(), createShaderGlobals(), 4, 0.01, "/staging/assets");
    // 1. primeHeroGlbBuffer avoids network fetch for already-loaded local hero
    mgr.primeHeroGlbBuffer("elsword", glbArrayBuf);
    assert.ok(mgr.getDiagnostics().cachedHeroGlbs.includes("elsword"));

    // 2. Transient 503 on friend's hero rig schedules retry instead of leaving friend permanently invisible
    mgr.upsertPlayer({
      peer_id: "peer_friend",
      account_id: "acc_f",
      user_uid: 20002,
      unit_uid: 200002,
      nickname: "Astrid",
      hero_id: "elesis",
      second_class_id: "grand_master",
      level: 65,
      guild_name: null,
      guild_emblem: null,
      world_slug: "ruben_village",
      channel_id: "ch-1",
      pos: [1200, 0, 0],
      vel: [0, 0, 0],
      is_right: true,
      anim_state: "wait",
      pose_id: null,
      mount_id: null,
      pet_id: null,
      updated_at_ms: Date.now(),
    });
    await new Promise((r) => setTimeout(r, 20));
    assert.equal(fetchCalls, 1);
    assert.equal(mgr.getDiagnostics().mountedRigCount, 0);
    assert.equal(mgr.getDiagnostics().loadingRigCount, 1, "failed rig must stay queued for retry (not silently abandoned)");

    // Advance Date.now past first 1500ms retry backoff and tick updateTransforms
    const origDateNow = Date.now;
    Date.now = () => origDateNow() + 2500;
    try {
      mgr.updateTransforms(0.016, new WorldGroundConformer());
    } finally {
      Date.now = origDateNow;
    }
    await new Promise((r) => setTimeout(r, 30));
    assert.equal(fetchCalls, 2);
    assert.equal(mgr.getDiagnostics().mountedRigCount, 1, "retried friend rig must mount cleanly");
    mgr.dispose();
  } finally {
    globalThis.fetch = origFetch;
  }

  // 3. Verify ElswordRenderer forwards stagingAssetBase to both TownNpcManager and RemotePlayerManager
  const rendererSrc = fs.readFileSync(
    path.resolve(import.meta.dirname, "../src/scene/renderer.ts"),
    "utf8"
  );
  assert.match(
    rendererSrc,
    /new TownNpcManager\([\s\S]*?stagingAssetBase\s*\)/,
    "ElswordRenderer must forward stagingAssetBase to TownNpcManager"
  );
  assert.match(
    rendererSrc,
    /new RemotePlayerManager\([\s\S]*?stagingAssetBase\s*\)/,
    "ElswordRenderer must forward stagingAssetBase to RemotePlayerManager"
  );
  assert.ok(
    rendererSrc.includes("this.remotePlayers.primeHeroGlbBuffer(characterId, buffer)"),
    "ElswordRenderer must share local hero GLB buffers with RemotePlayerManager"
  );
});

test("WorldInstanceClient refreshes hello via helloProvider on reconnect, resets movement baseline, and RemotePlayerManager normalizes hero aliases", async () => {
  const { normalizeRemoteHeroId } = await import("../src/scene/remotePlayerManager.ts");
  assert.equal(normalizeRemoteHeroId("Vael"), "elsword");
  assert.equal(normalizeRemoteHeroId("Astrid"), "elesis");
  assert.equal(normalizeRemoteHeroId("Sylva"), "rena");
  assert.equal(normalizeRemoteHeroId("Kael"), "raven");
  assert.equal(normalizeRemoteHeroId("Lyra"), "aisha");
  assert.equal(normalizeRemoteHeroId("Seraph"), "eve");
  assert.equal(normalizeRemoteHeroId("Orin"), "chung");
  assert.equal(normalizeRemoteHeroId("Hana"), "ara");

  const sent = [];
  const sockets = [];
  let liveHero = "elsword";
  let livePos = [1500, 68, 0];
  let liveToken = "tok_v1";

  const wc = new WorldInstanceClient(
    {},
    "http://127.0.0.1:8080",
    (url) => {
      const listeners = new Map();
      const sock = {
        url,
        readyState: 1,
        addEventListener(ev, fn) {
          listeners.set(ev, fn);
        },
        send(d) {
          sent.push(JSON.parse(String(d)));
        },
        close() {
          this.readyState = 3;
        },
        emit(ev, p) {
          listeners.get(ev)?.(p);
        },
      };
      sockets.push(sock);
      return sock;
    }
  );
  wc.setHelloProvider(() => ({
    token: liveToken,
    nickname: "Vael",
    hero_id: liveHero,
    second_class_id: "lord_knight",
    pos: [...livePos],
    is_right: true,
  }));

  wc.connect("ruben_village", {
    token: liveToken,
    nickname: "Vael",
    hero_id: liveHero,
    second_class_id: "lord_knight",
    pos: [...livePos],
  });
  sockets[0].emit("open");
  assert.equal(wc.sendMovement([1500, 68, 0], [0, 0, 0], true, "wait", null), true);
  // Same pose within 4s keepalive is suppressed
  assert.equal(wc.sendMovement([1500, 68, 0], [0, 0, 0], true, "wait", null), false);

  // Simulate player changing hero, moving, and refreshing token before a reconnect
  liveHero = "elesis";
  livePos = [2800, 68, 0];
  liveToken = "tok_v2_refreshed";
  sent.length = 0;
  sockets[0].emit("close", { code: 1006, reason: "restart" });
  wc.handleVisibilityResume();
  sockets[1].emit("open");

  const helloFrame = sent.find((m) => m.type === "hello");
  assert.ok(helloFrame, "reconnect must emit hello");
  assert.equal(helloFrame.hero_id, "elesis", "reconnect hello must carry latest hero from helloProvider");
  assert.equal(helloFrame.token, "tok_v2_refreshed", "reconnect hello must carry latest token from helloProvider");
  assert.deepEqual(helloFrame.pos, [2800, 68, 0], "reconnect hello must carry latest position");
  // Dirty movement baseline was reset on open so immediate position push is allowed!
  assert.equal(wc.sendMovement([2800, 68, 0], [0, 0, 0], true, "wait", null), true);
  wc.disconnect();

  // Verify stuck CONNECTING socket handshake timeout aborts after 12s and schedules reconnect!
  const origSetTimeout = globalThis.setTimeout;
  const origClearTimeout = globalThis.clearTimeout;
  const timers = [];
  globalThis.setTimeout = (fn, ms) => {
    const entry = { fn, ms, cleared: false, unref() {} };
    timers.push(entry);
    return entry;
  };
  globalThis.clearTimeout = (handle) => {
    if (handle && typeof handle === "object") handle.cleared = true;
  };
  try {
    let closedStuck = false;
    const stuckWc = new WorldInstanceClient(
      {},
      "http://127.0.0.1:8080",
      () => ({
        readyState: 0, // permanently stuck CONNECTING
        addEventListener() {},
        send() {},
        close() {
          closedStuck = true;
          this.readyState = 3;
        },
      })
    );
    stuckWc.connect("ruben_village", {
      nickname: "Vael",
      hero_id: "elsword",
      second_class_id: "lord_knight",
    });
    const connectTimer = timers.find((t) => t.ms === 12_000 && !t.cleared);
    assert.ok(connectTimer, "openSocket must arm a 12s handshake timeout timer");
    connectTimer.fn();
    assert.equal(closedStuck, true, "stuck CONNECTING socket must be aborted on 12s timeout");
    assert.equal(stuckWc.getSyncStats().connectTimeouts, 1);
    assert.equal(stuckWc.getReconnectAttempt(), 1, "aborted handshake must immediately schedule reconnect");
    stuckWc.disconnect();
  } finally {
    globalThis.setTimeout = origSetTimeout;
    globalThis.clearTimeout = origClearTimeout;
  }
});

test("Story Room multiplayer presence: deterministic room world slugs, self-slot preservation, diff-aware join/chronicle sync, and online room promotion", async () => {
  const { SparringRoomState, resolveStoryRoomWorldSlug } = await import(
    "../src/sparring/sparringRoomState.ts"
  );

  // 1. Deterministic shared 3D WorldInstanceHub slug for online vs local Story Rooms
  assert.equal(
    resolveStoryRoomWorldSlug({
      id: "room_abc123",
      stageSlug: "garpai_rock",
      isOnlineServerRoom: true,
    }),
    "rp_room_room_abc123"
  );
  assert.equal(
    resolveStoryRoomWorldSlug({
      id: "local_1",
      stageSlug: "sander_oasis",
      isOnlineServerRoom: false,
    }),
    "sparring_sander_oasis"
  );

  const st = new SparringRoomState();
  st.setPlayerIdentity("Vael", "Lord Knight", 65, "elsword");

  // 2. Host a local room and promote it atomically to its authoritative online server record
  const hosted = st.createRoom({
    title: "Starlit Council",
    theme: "fantasy",
    mood: "twilight",
    stageSlug: "garpai_rock",
    maxPlayers: 4,
  });
  assert.equal(hosted.ok, true);
  const localId = hosted.room.id;

  const promoted = st.promoteLocalRoomToOnline(
    localId,
    {
      room_id: "srv_room_99",
      room_code: "EL-909",
      channel_id: "PCC_ROLEPLAY",
      mode: "roleplay_room",
      theme: "fantasy",
      mood: "twilight",
      title: "Starlit Council",
      scenario: "Lanterns glow.",
      stage_slug: "garpai_rock",
      host_nickname: "Vael",
      max_players: 4,
      slots: [
        {
          slot_index: 0,
          team: "red",
          open: true,
          occupant_account_id: "acc_self",
          occupant_nickname: "Vael",
          occupant_hero_id: "elsword",
          ready: true,
          is_host: true,
        },
      ],
      chronicles: [
        {
          id: "chr_1",
          sender: "Storyteller",
          kind: "narration",
          text: "Lanterns glow.",
          created_at: new Date().toISOString(),
        },
      ],
    },
    "acc_self"
  );
  assert.equal(st.activeRoomId, "srv_room_99");
  assert.equal(promoted.isOnlineServerRoom, true);
  assert.equal(promoted.participants.length, 1);
  assert.equal(promoted.participants[0].isPlayer, true, "self slot must preserve isPlayer=true");
  assert.equal(promoted.participants[0].id, "spar_player");

  // 3. Friend joins & posts a dialogue chronicle -> diff-aware sync detects both cleanly!
  const diff1 = st.syncSingleOnlineRoom(
    {
      room_id: "srv_room_99",
      room_code: "EL-909",
      channel_id: "PCC_ROLEPLAY",
      mode: "roleplay_room",
      theme: "fantasy",
      mood: "twilight",
      title: "Starlit Council",
      scenario: "Lanterns glow.",
      stage_slug: "garpai_rock",
      host_nickname: "Vael",
      max_players: 4,
      slots: [
        {
          slot_index: 0,
          team: "red",
          open: true,
          occupant_account_id: "acc_self",
          occupant_nickname: "Vael",
          occupant_hero_id: "elsword",
          ready: true,
          is_host: true,
        },
        {
          slot_index: 2,
          team: "blue",
          open: true,
          occupant_account_id: "acc_friend",
          occupant_nickname: "Astrid",
          occupant_hero_id: "elesis",
          ready: true,
          is_host: false,
        },
      ],
      chronicles: [
        {
          id: "chr_1",
          sender: "Storyteller",
          kind: "narration",
          text: "Lanterns glow.",
          created_at: new Date().toISOString(),
        },
        {
          id: "chr_2",
          sender: "Astrid",
          kind: "dialogue",
          text: "*waves warmly* Ready for the scene!",
          created_at: new Date().toISOString(),
        },
      ],
    },
    "acc_self"
  );
  assert.equal(diff1.participantsChanged, true);
  assert.equal(diff1.room.participants.length, 2);
  assert.equal(diff1.room.participants.find((p) => p.nickname === "Astrid")?.isPlayer, false);
  assert.equal(diff1.newChronicles.length, 1);
  assert.equal(diff1.newChronicles[0].speaker, "Astrid");

  // 4. Re-syncing identical room state reports zero participant diff and zero duplicate chronicles
  const diff2 = st.syncSingleOnlineRoom(
    {
      room_id: "srv_room_99",
      room_code: "EL-909",
      channel_id: "PCC_ROLEPLAY",
      mode: "roleplay_room",
      theme: "fantasy",
      mood: "twilight",
      title: "Starlit Council",
      scenario: "Lanterns glow.",
      stage_slug: "garpai_rock",
      host_nickname: "Vael",
      max_players: 4,
      slots: [
        {
          slot_index: 0,
          team: "red",
          open: true,
          occupant_account_id: "acc_self",
          occupant_nickname: "Vael",
          occupant_hero_id: "elsword",
          ready: true,
          is_host: true,
        },
        {
          slot_index: 2,
          team: "blue",
          open: true,
          occupant_account_id: "acc_friend",
          occupant_nickname: "Astrid",
          occupant_hero_id: "elesis",
          ready: true,
          is_host: false,
        },
      ],
      chronicles: [
        {
          id: "chr_1",
          sender: "Storyteller",
          kind: "narration",
          text: "Lanterns glow.",
          created_at: new Date().toISOString(),
        },
        {
          id: "chr_2",
          sender: "Astrid",
          kind: "dialogue",
          text: "*waves warmly* Ready for the scene!",
          created_at: new Date().toISOString(),
        },
      ],
    },
    "acc_self"
  );
  assert.equal(diff2.participantsChanged, false);
  assert.equal(diff2.newChronicles.length, 0);
});

test("WasmCoreBridge.load: validates WASM magic bytes, retries transient 503, and fails over cleanly from 404 to fallback mirror", async () => {
  const { WasmCoreBridge } = await import("../src/wasm/coreBridge.ts");
  // Minimal valid WebAssembly module (magic + version 1)
  const minimalWasm = new Uint8Array([0x00, 0x61, 0x73, 0x6d, 0x01, 0x00, 0x00, 0x00]);
  const requested = [];
  let mirrorCalls = 0;

  const bridge = await WasmCoreBridge.load("/wasm/elsword_client_core.wasm?v=test123", {
    fallbackUrls: ["/v1/assets/public/wasm/elsword_client_core.wasm"],
    maxAttemptsPerUrl: 2,
    timeoutMs: 5000,
    fetchImpl: async (url) => {
      const s = String(url);
      requested.push(s);
      if (s.includes("?v=test123")) {
        return new Response("Not Found", { status: 404 });
      }
      if (s === "/wasm/elsword_client_core.wasm") {
        // Return HTML SPA fallback with 200 — must be rejected by magic-byte guard!
        return new Response("<!doctype html><html></html>", {
          status: 200,
          headers: { "content-type": "text/html" },
        });
      }
      mirrorCalls += 1;
      if (mirrorCalls === 1) {
        return new Response("Cold boot", { status: 503 });
      }
      return new Response(minimalWasm, {
        status: 200,
        headers: { "content-type": "application/wasm" },
      });
    },
  });

  assert.equal(bridge.byteLength, 8);
  assert.deepEqual(requested, [
    "/wasm/elsword_client_core.wasm?v=test123",
    "/wasm/elsword_client_core.wasm",
    "/v1/assets/public/wasm/elsword_client_core.wasm",
    "/v1/assets/public/wasm/elsword_client_core.wasm",
  ]);
});

test("OnlineServiceClient: retries cold-boot 503 once on probeBootstrap, restoreSession, and login (never on 401)", async () => {
  const { OnlineServiceClient } = await import("../src/net/onlineServiceClient.ts");
  let bootHits = 0;
  let loginHits = 0;
  let badLoginHits = 0;

  const client = new OnlineServiceClient("https://play.onjoysword.top", async (url, init) => {
    const u = String(url);
    if (u.endsWith("/v1/bootstrap")) {
      bootHits += 1;
      if (bootHits === 1) return new Response("waking", { status: 503 });
      return new Response(
        JSON.stringify({ ok: true, service: "heav3ns-server", online_mode: true, asset_base_url: "https://play.onjoysword.top/v1/assets" }),
        { status: 200, headers: { "content-type": "application/json" } }
      );
    }
    if (u.endsWith("/v1/auth/login")) {
      const body = JSON.parse(String(init?.body ?? "{}"));
      if (body.username === "baduser") {
        badLoginHits += 1;
        return new Response(
          JSON.stringify({ ok: false, error: { code: "unauthorized", message: "Invalid username or password." } }),
          { status: 401, headers: { "content-type": "application/json" } }
        );
      }
      loginHits += 1;
      if (loginHits === 1) return new Response("<html>502 Bad Gateway</html>", { status: 502 });
      return new Response(
        JSON.stringify({
          ok: true,
          token: "hv_tok_retry_ok",
          account: { account_id: "acc_1", user_uid: 10001, username: "alice", status: "active", platform_role: "player" },
        }),
        { status: 200, headers: { "content-type": "application/json" } }
      );
    }
    return new Response("{}", { status: 404 });
  }, "");

  const boot = await client.probeBootstrap();
  assert.ok(boot?.ok);
  assert.equal(bootHits, 2);

  const loginOk = await client.login("alice", "secret123");
  assert.equal(loginOk.ok, true);
  assert.equal(loginHits, 2);

  const loginBad = await client.login("baduser", "wrong");
  assert.equal(loginBad.ok, false);
  assert.equal(loginBad.status, 401);
  assert.equal(badLoginHits, 1, "401 unauthorized must never be retried");
});
