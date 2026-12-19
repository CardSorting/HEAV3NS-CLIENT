import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

import {
  GUILD_LEVEL_EXP_TABLE,
  GuildState,
  computeGuildLevelFromExp,
  validateGuildName,
} from "../src/guild/guildState.ts";
import {
  SPARRING_BOT_PARTNERS,
  SparringRoomState,
  validateSparringTitle,
} from "../src/sparring/sparringRoomState.ts";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ASSETS_DIR = path.resolve(__dirname, "../../staging/assets");
const NPC_MANIFEST_PATH = path.join(ASSETS_DIR, "town_npcs_manifest.json");
const PVP_MANIFEST_PATH = path.join(ASSETS_DIR, "pvp_manifest.json");

test("town_npcs_manifest.json exports authentic animated 3D Town, Rest Area & Guild Hall NPCs with valid GLBs and OGG voices", () => {
  assert.ok(fs.existsSync(NPC_MANIFEST_PATH), "staging/assets/town_npcs_manifest.json must exist");
  const manifest = JSON.parse(fs.readFileSync(NPC_MANIFEST_PATH, "utf8"));

  assert.ok(manifest.model_count >= 35, `Expected >= 35 unique 3D NPC models, got ${manifest.model_count}`);
  assert.ok(manifest.placement_count >= 90, `Expected >= 90 town/rest/guild placements, got ${manifest.placement_count}`);
  assert.ok(manifest.sfx_count >= 50, `Expected >= 50 authentic OGG greetings, got ${manifest.sfx_count}`);

  // Every Town, Rest Area, and the 3D Guild Hall must have placed NPCs
  for (const worldSlug of [
    "ruben_village",
    "elder_village",
    "besma_village",
    "altera_village",
    "feita_village",
    "velder_village",
    "hamel_village",
    "sander_village",
    "elder_rest",
    "besma_rest",
    "altera_rest",
    "velder_rest",
    "hamel_rest",
    "sander_rest",
    "guild_hall",
  ]) {
    const list = manifest.worlds[worldSlug];
    assert.ok(Array.isArray(list) && list.length >= 2, `Expected >= 2 NPCs in ${worldSlug}`);
    for (const pl of list) {
      assert.ok(manifest.models[pl.npc_key], `Missing model '${pl.npc_key}' for ${pl.house_id} in ${worldSlug}`);
      if (pl.join_sfx) {
        assert.ok(fs.existsSync(path.join(ASSETS_DIR, pl.join_sfx)), `Missing NPC voice ${pl.join_sfx}`);
      }
    }
  }

  // Every unique 3D NPC model GLB must exist on disk, pass glTF magic header, and have real meshes & textures
  for (const [key, model] of Object.entries(manifest.models)) {
    const glbFile = path.join(ASSETS_DIR, model.glb_path);
    assert.ok(fs.existsSync(glbFile), `Missing NPC GLB: ${model.glb_path}`);
    const header = fs.readFileSync(glbFile).subarray(0, 4).toString("ascii");
    assert.equal(header, "glTF", `Invalid GLB header for NPC ${key}`);
    assert.ok(model.mesh_count >= 1, `NPC ${key} has zero meshes`);
    assert.ok(model.image_count >= 1, `NPC ${key} has zero embedded textures`);
  }

  // Strict reachability invariant: ALL 98 placed NPCs across ALL 16 worlds must be within
  // their join_area interaction radius of a walkable LineMap segment (zero unreachable NPCs!)
  const worldsManifest = JSON.parse(
    fs.readFileSync(path.join(ASSETS_DIR, "worlds_manifest.json"), "utf8")
  );
  const worldBySlug = Object.fromEntries(worldsManifest.worlds.map((w) => [w.slug, w]));
  for (const [slug, list] of Object.entries(manifest.worlds)) {
    const worldEntry = worldBySlug[slug];
    assert.ok(worldEntry, `NPC world '${slug}' must exist in worlds_manifest.json`);
    const lm = JSON.parse(
      fs.readFileSync(path.join(ASSETS_DIR, worldEntry.linemap_path), "utf8")
    );
    const walkSegs = lm.segments.filter((s) => s.line_type === 0);
    for (const pl of list) {
      let bestDist = Infinity;
      for (const s of walkSegs) {
        const vx = s.end[0] - s.start[0];
        const vy = s.end[1] - s.start[1];
        const vz = s.end[2] - s.start[2];
        const l2 = vx * vx + vz * vz || 1;
        const t = Math.max(
          0,
          Math.min(1, ((pl.pos[0] - s.start[0]) * vx + (pl.pos[2] - s.start[2]) * vz) / l2)
        );
        const px = s.start[0] + vx * t;
        const py = s.start[1] + vy * t;
        const pz = s.start[2] + vz * t;
        const d = Math.hypot(pl.pos[0] - px, (pl.pos[1] - py) * 0.5, pl.pos[2] - pz);
        if (d < bestDist) bestDist = d;
      }
      const radius = Math.max(360, pl.join_area || 450);
      assert.ok(
        bestDist <= radius,
        `NPC ${pl.name} in ${slug} is unreachable: ${bestDist.toFixed(1)}cm > radius ${radius}cm`
      );
    }
  }

  // Guild Hall promenade zero-overlap invariant: NPCs stand behind the X=9354 walkable rail
  for (const ghNpc of manifest.worlds.guild_hall) {
    assert.ok(
      ghNpc.pos[0] >= 9480,
      `Guild Hall NPC ${ghNpc.name} should stand behind X=9354 rail (got X=${ghNpc.pos[0]})`
    );
  }
});

test("GuildState enforces GuildData.lua Honor EXP curve, 6-tier ranks, Guild SP skills, Guild Board & Guild Chat", () => {
  assert.equal(GUILD_LEVEL_EXP_TABLE[0], 0);
  assert.equal(GUILD_LEVEL_EXP_TABLE[1], 70);
  assert.equal(computeGuildLevelFromExp(0).level, 1);
  assert.equal(computeGuildLevelFromExp(70).level, 2);
  assert.equal(computeGuildLevelFromExp(1557).level, 10);

  assert.equal(validateGuildName("A").ok, false);
  assert.equal(validateGuildName("Valid Guild 01").ok, true);

  const st = new GuildState(false);
  st.setPlayerIdentity("CrimsonRed", "Blazing Heart", 65);
  assert.equal(st.guild, null);

  const created = st.createGuild("HeavensKnights", "👑", "#facc15", "Meet in the Guild Hall!");
  assert.equal(created.ok, true);
  assert.equal(st.guild?.name, "HeavensKnights");
  assert.equal(st.getPlayerMember()?.grade, "GUG_MASTER");
  assert.equal(st.getAvailableSkillPoints(), 2);

  // Contribute Honor EXP -> level up guild and earn more SP
  st.contributeHonor(100);
  assert.ok((st.guild?.level ?? 0) >= 2);
  assert.ok(st.getAvailableSkillPoints() >= 4);

  // Upgrade & reset Guild Skills
  assert.equal(st.upgradeSkill("focused_strikes").ok, true);
  assert.equal(st.guild?.skillLevels["focused_strikes"], 1);
  assert.equal(st.resetSkills().ok, true);
  assert.equal(st.guild?.skillLevels["focused_strikes"], undefined);

  // Invite, promote, demote, kick member
  assert.equal(st.inviteMember("WindKick", "Wind Sneaker").ok, true);
  const invited = st.guild?.members.find((m) => m.nickname === "WindKick");
  assert.ok(invited);
  assert.equal(invited.grade, "GUG_NEW_USER");
  assert.equal(st.changeMemberGrade(invited.id, -1).ok, true);
  assert.equal(invited.grade, "GUG_NORMAL_USER");
  assert.equal(st.kickMember(invited.id).ok, true);
  assert.equal(st.guild?.members.some((m) => m.nickname === "WindKick"), false);

  // Post on Guild Board & Guild Chat
  assert.equal(st.postBoardAd("Recruiting active sparring heroes!").ok, true);
  assert.equal(st.boardAds[0].guildName, "HeavensKnights");
  assert.equal(st.postGuildChat("Heading to the 3D Guild Hall!").ok, true);
  assert.ok((st.guild?.chat.length ?? 0) >= 2);

  // Disband & join a seeded board guild
  assert.equal(st.leaveOrDisbandGuild().ok, true);
  assert.equal(st.guild, null);
  assert.equal(st.joinBoardGuild("ad_red_knights").ok, true);
  assert.equal(st.guild?.name, "Velder Vanguard");
});

test("SparringRoomState supports custom room creation, password lock, Red/Blue swap, Epic NPC partners & 13 stages", () => {
  assert.equal(validateSparringTitle("X").ok, false);
  assert.equal(validateSparringTitle("1v1 Wally Roof Spar").ok, true);

  const st = new SparringRoomState();
  const pvpManifest = JSON.parse(fs.readFileSync(PVP_MANIFEST_PATH, "utf8"));
  st.setStages(pvpManifest.stages);
  st.setPlayerIdentity("BladeArm", "Blade Master", 65);
  assert.equal(st.stages.length, 13);

  // Create password-protected custom Team Match room
  const created = st.createRoom({
    title: "Guild 2v2 Practice",
    mode: "team_match",
    stageSlug: "hope_bridge",
    maxPlayers: 4,
    killGoal: 5,
    timeLimitSecs: 300,
    password: "elrios",
    itemsEnabled: false,
    normalizedStats: true,
  });
  assert.equal(created.ok, true);
  assert.equal(st.view, "room");
  assert.equal(st.isPlayerHost(), true);
  assert.equal(st.getActiveRoom()?.password, "elrios");
  assert.equal(st.getActiveRoom()?.stageSlug, "hope_bridge");

  // Switch team & add Official Epic NPC sparring partner
  assert.equal(st.togglePlayerTeam().ok, true);
  assert.equal(st.getActiveRoom()?.participants.find((p) => p.isPlayer)?.team, "blue");

  const botSpec = SPARRING_BOT_PARTNERS[0];
  assert.equal(st.addBotPartner(botSpec.id).ok, true);
  assert.equal(st.getActiveRoom()?.participants.length, 2);

  // Host stage switch & room chat
  assert.equal(st.setRoomStage("wally_castle_roof").ok, true);
  assert.equal(st.getActiveRoom()?.stageSlug, "wally_castle_roof");
  assert.equal(st.postRoomChat("GL HF!").ok, true);

  // Leave room -> bot keeps room alive -> test wrong vs right password on rejoin
  const roomId = st.getActiveRoom().id;
  st.leaveActiveRoom();
  assert.equal(st.view, "browser");
  assert.equal(st.joinRoom(roomId, "wrong").ok, false);
  assert.equal(st.joinRoom(roomId, "elrios").ok, true);
  assert.equal(st.view, "room");
});
