/**
 * Strict Automated Binary, Factory & Live WASM Invariant Suite (`hero-skills-fx.test.mjs`):
 *   1. All 8 heroes × 9 skill/awakening GLB clips = 72 binary KAC clips have duration >= 0.55s,
 *      keyframes >= 18, and real skeletal rotation energy >= 25.0 (zero stub/frozen clips!).
 *   2. All 70 real KOG 3D FX GLBs (15 Elsword + 55 Hero) exist on disk with valid glTF magic
 *      and meshes.length > 0.
 *   3. All 8 heroes × (8 skills + BoostPower + ComboZ1 + ComboX1) resolve in
 *      `SkillFactory.createRegistryForHero(id)`, spawn >= 1 real 3D FX per skill, and NEVER
 *      reference any nonexistent FX template key (catches bugs like `"hit_spark"`).
 *   4. Live compiled `elsword_client_core.wasm` executes `session_set_hero_skills` for all 8
 *      heroes, activates all 64 skills at their exact manifest `mpCost`, runs for their exact
 *      manifest `duration`, and triggers >= 1 hit per skill with zero silent MP rejections.
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

import { EVE_MODULE } from "../src/characters/characterModules.ts";
import { SkillFactory } from "../src/skills/skillRegistry.ts";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const STAGING_ASSETS = path.resolve(__dirname, "../../staging/assets");
const WASM_PATH = path.resolve(
  __dirname,
  "../../core/target/wasm32-unknown-unknown/release/elsword_client_core.wasm"
);

const SKILL_CLIPS = [
  "SP1a_MegaSlash",
  "SP1a_AssaultSlash",
  "SP2a_FlameGeyser",
  "SP3a_UnlimitedBlade",
  "SI_A_ES_KICK",
  "SP2a_FatalFury",
  "SP3a_ArmageddonBlade",
  "SP2a_RisingSlash",
];

function readGlb(filePath) {
  const buf = fs.readFileSync(filePath);
  assert.equal(buf.toString("ascii", 0, 4), "glTF", `Invalid GLB magic: ${filePath}`);
  const jLen = buf.readUInt32LE(12);
  const json = JSON.parse(buf.toString("utf8", 20, 20 + jLen));
  const binOff = 20 + jLen + 8;
  const bin = buf.subarray(binOff);
  return { json, bin };
}

function readAccessorFloats(json, bin, idx) {
  const acc = json.accessors[idx];
  const bv = json.bufferViews[acc.bufferView];
  const byteOff = (bv.byteOffset ?? 0) + (acc.byteOffset ?? 0);
  const comp = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 }[acc.type];
  const count = acc.count;
  const out = new Float32Array(count * comp);
  for (let i = 0; i < out.length; i++) {
    out[i] = bin.readFloatLE(byteOff + i * 4);
  }
  return { count, comp, out };
}

test("All 8 heroes × 9 skill/awakening GLB clips are full-length non-stub skeletal animations", () => {
  const lobbyManifest = JSON.parse(
    fs.readFileSync(path.join(STAGING_ASSETS, "lobby_manifest.json"), "utf8")
  );
  assert.equal(lobbyManifest.characters.length, 8);

  for (const ch of lobbyManifest.characters) {
    const glbPath = path.join(STAGING_ASSETS, ch.fieldGlb);
    assert.ok(fs.existsSync(glbPath), `Missing field GLB for ${ch.id}: ${glbPath}`);
    const { json, bin } = readGlb(glbPath);
    const byName = new Map((json.animations ?? []).map((a) => [a.name, a]));

    for (const clipName of [...SKILL_CLIPS, "BoostPower"]) {
      const anim = byName.get(clipName);
      assert.ok(anim, `${ch.id} missing required clip '${clipName}' in ${ch.fieldGlb}`);
      let maxTime = 0;
      let maxKf = 0;
      let rotEnergy = 0;
      for (const sampler of anim.samplers) {
        const { count, out } = readAccessorFloats(json, bin, sampler.input);
        if (count > maxKf) maxKf = count;
        if (count > 0 && out[count - 1] > maxTime) maxTime = out[count - 1];
      }
      for (const chn of anim.channels) {
        if (chn.target.path !== "rotation") continue;
        const sampler = anim.samplers[chn.sampler];
        const { count, comp, out } = readAccessorFloats(json, bin, sampler.output);
        for (let k = 1; k < count; k++) {
          for (let c = 0; c < comp; c++) {
            const d = out[k * comp + c] - out[c];
            rotEnergy += d * d;
          }
        }
      }
      assert.ok(
        maxTime >= 0.55,
        `${ch.id} clip '${clipName}' is a stub (${maxTime.toFixed(3)}s < 0.55s)`
      );
      assert.ok(maxKf >= 18, `${ch.id} clip '${clipName}' has too few keyframes (${maxKf} < 18)`);
      assert.ok(
        rotEnergy >= 25.0,
        `${ch.id} clip '${clipName}' has static/frozen rotation energy (${rotEnergy.toFixed(2)} < 25.0)`
      );
    }
  }
});

test("All 64 hero skills have unique verified KOG icons, authentic non-mismatched source clips, and multi-stage durations", () => {
  const lobbyManifest = JSON.parse(
    fs.readFileSync(path.join(STAGING_ASSETS, "lobby_manifest.json"), "utf8")
  );
  assert.equal(lobbyManifest.characters.length, 8);

  const FORBIDDEN_MISMATCHES = [
    ["aisha", "Meteor Call", "SI_SA_AV_GUST_STORM"],
    ["aisha", "Circle Flame", "SI_SA_AV_ICE_STORM"],
    ["raven", "Magnum Blaster", "SI_A_RF_MEGADRILL_BREAK"],
    ["eve", "Mega Electron Ball", "SI_A_EN_ILLUSION_RAY"],
    ["eve", "Photon Flash", "SI_A_EEG_METAL_DUST_AURA"],
  ];

  const STRICT_BASE_CLASS_ICON_PREFIX = {
    aisha: ["SI_A_AV_", "SI_SA_AV_"],
    rena: ["SI_A_LE_", "SI_SA_LE_"],
    raven: ["SI_A_RF_", "SI_SA_RF_"],
    eve: ["SI_A_EN_", "SI_SA_EN_"],
    chung: ["SI_A_CC_", "SI_SA_CC_"],
    ara: ["SI_A_AM_", "SI_SA_AM_"],
    elesis: ["SI_A_EL_", "SI_SA_EL_"],
  };

  for (const ch of lobbyManifest.characters) {
    assert.equal(ch.skills.length, 8, `${ch.id} must have 8 skills`);
    const seenKeys = new Set();
    const basePrefs = STRICT_BASE_CLASS_ICON_PREFIX[ch.id];
    for (const sk of ch.skills) {
      assert.ok(sk.icon && fs.existsSync(path.join(STAGING_ASSETS, sk.icon)), `${ch.id} missing icon file for ${sk.name}`);
      assert.ok(sk.iconKey, `${ch.id} missing iconKey provenance for ${sk.name}`);
      assert.ok(!seenKeys.has(sk.iconKey), `${ch.id} has duplicate iconKey '${sk.iconKey}' on ${sk.name}`);
      seenKeys.add(sk.iconKey);
      if (basePrefs) {
        assert.ok(
          basePrefs.some((p) => sk.iconKey.startsWith(p)),
          `${ch.id} skill '${sk.name}' (${sk.iconKey}) violates pure base-class isolation (${basePrefs.join("|")})`
        );
      }
      for (const [hid, sname, badKey] of FORBIDDEN_MISMATCHES) {
        if (ch.id === hid && sk.name === sname) {
          assert.notEqual(sk.iconKey, badKey, `${hid} ${sname} regressed to wrong icon ${badKey}`);
        }
      }
    }
  }

  const byId = Object.fromEntries(lobbyManifest.characters.map((c) => [c.id, c]));
  // Verify Eve base-class audio isolation (zero Code:Exotic IronScraps or Code:Electra ParticleRay bleed!)
  const eveMebVoices = (byId.eve.audioTimelines.SI_A_ES_KICK ?? []).map((c) => c.ogg.toLowerCase());
  assert.ok(!eveMebVoices.some((o) => o.includes("ironscraps")), `Eve Mega Electron Ball leaked IronScraps audio: ${eveMebVoices}`);
  const evePhotonVoices = (byId.eve.audioTimelines.SP2a_RisingSlash ?? []).map((c) => c.ogg.toLowerCase());
  assert.ok(!evePhotonVoices.some((o) => o.includes("particleray") || o.includes("spectro")), `Eve Photon Flash leaked Electra audio: ${evePhotonVoices}`);
  assert.equal(byId.eve.skills[7].name, "Photon Flash");
  assert.equal(byId.eve.skills[7].sourceClip, "SI_A_EVE_PHOTON_BLINK");
  // Verify exact clip fixes (Rena Rising Falcon, Ara Energy Absorption, Chung Aiming Shot & multi-stage clips)
  const renaFalcon = byId.rena.skills.find((s) => s.name === "Rising Falcon");
  assert.equal(renaFalcon.sourceClip, "LESI_SI_A_LE_RISING_FALCON");
  const araAbsorb = byId.ara.skills.find((s) => s.name === "Energy Absorption");
  assert.equal(araAbsorb.sourceClip, "SI_A_ARA_GAIN_FORCE");
  const chungAim = byId.chung.skills.find((s) => s.name === "Aiming Shot");
  assert.equal(chungAim.iconKey, "SI_A_CC_AIMMING_SHOT");

  // Verify all 8 multi-stage Chung & Ara skills include full concatenated Start+End choreography (>= 1.9s)
  for (const [hid, sname] of [
    ["chung", "Gigantic Impact"],
    ["chung", "Detonation"],
    ["chung", "Lunatic Blow"],
    ["chung", "Impact Detonation"],
    ["ara", "Wind Wedge"],
    ["ara", "Tempest Dance"],
    ["ara", "Shadoweave"],
    ["ara", "Shadow Press"],
  ]) {
    const sk = byId[hid].skills.find((s) => s.name === sname);
    assert.ok(sk && sk.sourceClip.includes("+"), `${hid} ${sname} must concatenate multi-stage clips`);
    assert.ok(sk.duration >= 1.9, `${hid} ${sname} multi-stage duration too short: ${sk.duration}s`);
  }
});

test("All 69 real KOG 3D skill FX GLBs have embedded textures (zero blank meshes) and compiled templets preserve KOG blend modes", () => {
  const fxManifest = JSON.parse(
    fs.readFileSync(path.join(STAGING_ASSETS, "fx_manifest.json"), "utf8")
  );
  const heroFxManifest = JSON.parse(
    fs.readFileSync(path.join(STAGING_ASSETS, "hero_fx_manifest.json"), "utf8")
  );

  const allEntries = [
    ...Object.entries(fxManifest.fx ?? {}),
    ...Object.entries(heroFxManifest.fx ?? {}),
  ];
  assert.ok(allEntries.length >= 65, `Expected >= 65 real 3D FX GLBs, found ${allEntries.length}`);

  for (const [key, meta] of allEntries) {
    const p = path.join(STAGING_ASSETS, meta.path);
    assert.ok(fs.existsSync(p), `Missing FX GLB '${key}': ${p}`);
    const { json } = readGlb(p);
    assert.ok(
      (json.meshes?.length ?? 0) > 0,
      `FX GLB '${key}' (${meta.source_mesh}) exported 0 meshes`
    );
    assert.ok(
      (json.images?.length ?? 0) > 0,
      `FX GLB '${key}' (${meta.source_mesh}) has 0 embedded textures (renders blank!)`
    );
  }

  // Verify compiled KOG templets preserve NormalBlending on solid/stone/black-hole/normal-fire meshes (no additive washout!)
  const heroTemplets = heroFxManifest.templets ?? {};
  assert.ok(Object.keys(heroTemplets).length >= 50, "Expected >= 50 compiled hero KOG templets");
  for (const normalTmpl of [
    "Mesh_Eve_Sp3aA_GBH01",
    "Mesh_Eve_Sp3aA_GBH02",
    "Mesh_Eve_Sp3aA_GBH03",
    "SI_SA_ALH_DESCENT_DRAGON_Stone_A",
    "SI_SA_ALH_DESCENT_DRAGON_Stone_B",
    "Raven_EarthBreaker01_Stone",
    "CHUNG_GIGANTIC_IMPACT04",
    "SA_EL_POWER_BURSTER_M02",
    "AeroTornado01",
  ]) {
    assert.ok(heroTemplets[normalTmpl], `Missing compiled KOG templet '${normalTmpl}'`);
    assert.equal(
      heroTemplets[normalTmpl].blend,
      "normal",
      `Templet '${normalTmpl}' must use KOG NormalBlending (never forced AdditiveBlending!)`
    );
  }
});

test("SkillFactory dispatches real existing KOG 3D FX templets/keys for ALL 8 heroes × 8 skills + Awakening + Combos", () => {
  const fxManifest = JSON.parse(
    fs.readFileSync(path.join(STAGING_ASSETS, "fx_manifest.json"), "utf8")
  );
  const heroFxManifest = JSON.parse(
    fs.readFileSync(path.join(STAGING_ASSETS, "hero_fx_manifest.json"), "utf8")
  );
  const validRawKeys = new Set([
    ...Object.keys(fxManifest.fx ?? {}),
    ...Object.keys(heroFxManifest.fx ?? {}),
  ]);
  const mergedTemplets = {
    ...(fxManifest.templets ?? {}),
    ...(heroFxManifest.templets ?? {}),
  };
  const validTemplets = new Set(Object.keys(mergedTemplets));
  const mergedManifest = { ...fxManifest, templets: mergedTemplets };

  const heroIds = SkillFactory.listSupportedHeroIds();
  assert.deepEqual(heroIds, ["elsword", "aisha", "rena", "raven", "eve", "chung", "ara", "elesis"]);

  for (const heroId of heroIds) {
    const reg = SkillFactory.createRegistryForHero(heroId);
    for (const clip of [...SKILL_CLIPS, "BoostPower", "ComboZ1", "ComboX1"]) {
      const handler = reg.resolve(clip);
      assert.ok(handler, `No SkillEffectHandler resolved for ${heroId}:${clip}`);

      const spawnedRaw = [];
      const spawnedTemplets = [];
      const scheduled = [];

      const host = {
        manifest: mergedManifest,
        spawnRaw(key) {
          spawnedRaw.push(key);
        },
        spawnTemplet(name) {
          spawnedTemplets.push(name);
        },
        scheduleAt(_seq, _t, fire) {
          scheduled.push(fire);
        },
      };

      const makeCtx = (animTime, hitCount = 1) => ({
        pose: {
          anim_clip: clip,
          anim_time: animTime,
          action_seq: 1,
          hit_count: hitCount,
          awakened_secs: 0,
          armageddon_secs: 0,
        },
        wx: 10,
        wy: 0.7,
        wz: 0,
        yaw: 0,
        tx: 1,
        tz: 0,
        awakened: false,
      });

      handler.onActionStart?.(host, makeCtx(0.0, 0));
      for (const fire of scheduled) {
        fire(makeCtx(0.8, 1));
      }
      handler.onHitTriggered?.(host, makeCtx(0.8, 1));
      handler.onHitTriggered?.(host, makeCtx(2.05, 7));

      const totalSpawned = spawnedRaw.length + spawnedTemplets.length;
      assert.ok(
        totalSpawned >= 1,
        `Hero '${heroId}' clip '${clip}' spawned 0 3D skill effects!`
      );

      for (const rawKey of spawnedRaw) {
        assert.ok(
          validRawKeys.has(rawKey),
          `Hero '${heroId}' clip '${clip}' spawned nonexistent FX key '${rawKey}'!`
        );
      }
      for (const tmplName of spawnedTemplets) {
        assert.ok(
          validTemplets.has(tmplName),
          `Hero '${heroId}' clip '${clip}' spawned nonexistent KOG templet '${tmplName}'!`
        );
      }
    }
  }

  // Verify Aisha fireball & Rena arrow projectiles launch forward with proper forward orientation!
  const aishaReg = SkillFactory.createRegistryForHero("aisha");
  const aishaSpawns = [];
  aishaReg.resolve("ComboX1")?.onHitTriggered?.(
    {
      manifest: mergedManifest,
      spawnRaw() {},
      spawnTemplet(name, opts) { aishaSpawns.push({ name, opts }); },
      scheduleAt() {},
    },
    { pose: { anim_clip: "ComboX1", anim_time: 0.25, action_seq: 1, hit_count: 1, awakened_secs: 0, armageddon_secs: 0 }, wx: 0, wy: 0, wz: 0, yaw: 0, tx: 1, tz: 0, awakened: false }
  );
  assert.equal(aishaSpawns.length, 1);
  assert.equal(aishaSpawns[0].name, "FireBallBig");
  assert.ok(aishaSpawns[0].opts.vel[0] > 5, "Aisha ComboX1 must launch forward fireball projectile");

  const renaReg = SkillFactory.createRegistryForHero("rena");
  const renaSpawns = [];
  renaReg.resolve("ComboX1")?.onHitTriggered?.(
    {
      manifest: mergedManifest,
      spawnRaw() {},
      spawnTemplet(name, opts) { renaSpawns.push({ name, opts }); },
      scheduleAt() {},
    },
    { pose: { anim_clip: "ComboX1", anim_time: 0.25, action_seq: 1, hit_count: 1, awakened_secs: 0, armageddon_secs: 0 }, wx: 0, wy: 0, wz: 0, yaw: 0, tx: 1, tz: 0, awakened: false }
  );
  assert.equal(renaSpawns.length, 1);
  assert.equal(renaSpawns[0].name, "Arrow");
  assert.ok(renaSpawns[0].opts.vel[0] > 5, "Rena ComboX1 must launch forward arrow projectile");
  assert.ok(Math.abs(renaSpawns[0].opts.rotY) < 1e-4, "Rena Arrow must match character yaw so arrowhead points forward");
});

test("Eve (Base Another Code) mounts dual Moby+Remy drones, disables Elsword SlashTrace, and fires pure Base Eve combo FX", () => {
  assert.equal(EVE_MODULE.supportsSlashTrace, false, "Eve must disable Elsword 1.6m greatsword SlashTraceRibbon");

  // 1. Both Lobby & Field Eve GLBs must mount Moby (Dummy1_Rhand -> Weapon) AND Remy (Dummy2_Lhand -> Weapon2) with zero empty node names
  for (const rel of ["lobby/char_eve.glb", "lobby/field_eve.glb"]) {
    const { json } = readGlb(path.join(STAGING_ASSETS, rel));
    const emptyNodes = json.nodes.filter((n) => !n.name);
    assert.equal(emptyNodes.length, 0, `${rel} contains unnamed nodes that can collide in AnimationMixer`);
    const rhand = json.nodes.find((n) => n.name === "Dummy1_Rhand");
    const lhand = json.nodes.find((n) => n.name === "Dummy2_Lhand");
    assert.ok(rhand, `${rel} missing Dummy1_Rhand`);
    assert.ok(lhand, `${rel} missing Dummy2_Lhand`);
    const rKids = (rhand.children ?? []).map((i) => json.nodes[i]?.name);
    const lKids = (lhand.children ?? []).map((i) => json.nodes[i]?.name);
    assert.ok(rKids.includes("Weapon"), `${rel} Dummy1_Rhand missing Moby drone ('Weapon'): ${rKids}`);
    assert.ok(lKids.includes("Weapon2"), `${rel} Dummy2_Lhand missing Remy drone ('Weapon2'): ${lKids}`);
  }

  // 2. All 14 Base Eve combos fire deterministic Base Eve FX (zero Illusion Strike/Stinger spears, forward Electron Balls on X1/X2/X3/DashX!)
  const fxManifest = JSON.parse(fs.readFileSync(path.join(STAGING_ASSETS, "fx_manifest.json"), "utf8"));
  const heroFxManifest = JSON.parse(fs.readFileSync(path.join(STAGING_ASSETS, "hero_fx_manifest.json"), "utf8"));
  const mergedManifest = { ...fxManifest, templets: { ...fxManifest.templets, ...heroFxManifest.templets } };
  const eveReg = SkillFactory.createRegistryForHero("eve");

  const baseCombos = [
    "ComboZ1", "ComboZ2", "ComboZ3", "ComboZ4", "ComboZ4a",
    "ComboX1", "ComboX2", "ComboX3", "ComboX3a",
    "DashComboZ1", "DashComboZ2", "DashAttackX",
    "JumpAttackZ", "JumpAttackX",
  ];
  for (const clip of baseCombos) {
    const handler = eveReg.resolve(clip);
    assert.ok(handler, `Eve missing handler for ${clip}`);
    const spawned = [];
    const scheduled = [];
    const host = {
      manifest: mergedManifest,
      spawnRaw(key, opts) { spawned.push({ kind: "raw", name: key, opts }); },
      spawnTemplet(name, opts) { spawned.push({ kind: "templet", name, opts }); },
      scheduleAt(_seq, _t, fire) { scheduled.push(fire); },
    };
    const ctx = {
      pose: { anim_clip: clip, anim_time: 0, action_seq: 1, hit_count: 1, awakened_secs: 0, armageddon_secs: 0 },
      wx: 0, wy: 0, wz: 0, yaw: 0, tx: 1, tz: 0, awakened: false,
    };
    handler.onActionStart?.(host, ctx);
    for (const fire of scheduled) fire({ ...ctx, pose: { ...ctx.pose, anim_time: 0.4 } });

    assert.ok(spawned.length >= 1, `Eve base combo '${clip}' spawned 0 FX!`);
    for (const s of spawned) {
      assert.equal(s.kind, "templet", `Eve base combo '${clip}' must use real compiled KOG templets (no null/raw shockwave!)`);
      assert.ok(
        !s.name.includes("IllusionStrike") && !s.name.includes("IllusionStinger"),
        `Eve base combo '${clip}' leaked Special Active spear FX '${s.name}'!`
      );
    }
    if (["ComboX1", "ComboX2", "ComboX3", "DashAttackX"].includes(clip)) {
      assert.ok(
        spawned.some((s) => (s.name === "Eve_ElectronBall_Small" || s.name === "Eve_ElectronBall_Mega") && Array.isArray(s.opts?.vel) && s.opts.vel[0] > 7),
        `Eve '${clip}' must fire real animated Electron Ball projectile!`
      );
    }
    if (clip === "ComboX3") {
      assert.ok(
        spawned.some((s) => s.name === "Mesh_Eve_AttackX3_Triangle01"),
        "Eve ComboX3 must spawn authentic Base Eve Mesh_Eve_AttackX3_Triangle01"
      );
    }
  }

  // 3. Verify all 3 Dimension Link Summon GLBs (Century, Blader, Guardian) & both Electron Ball GLBs are real textured animated 3D assets!
  const summonChecks = [
    ["fx/heroes/eve_summon_century.glb", "Attack_Eve", "Nasod_Watch_Body_Eve.tga", 2],
    ["fx/heroes/eve_summon_blader.glb", "SP_Rampage", "Wally_9th_Eve.tga", 2],
    ["fx/heroes/eve_summon_guardian.glb", "SP_IceWave", "Nasod_Element_Fire_Body_Eve.tga", 5],
  ];
  for (const [rel, clipName, expectedTex, minSkins] of summonChecks) {
    const { json } = readGlb(path.join(STAGING_ASSETS, rel));
    assert.ok((json.skins?.length ?? 0) >= minSkins, `${rel} missing skinned mesh bindings (${json.skins?.length})`);
    assert.ok((json.meshes?.length ?? 0) >= 2, `${rel} missing summon meshes`);
    assert.ok((json.images ?? []).some((i) => i.name === expectedTex), `${rel} missing authentic texture ${expectedTex}`);
    const anim = (json.animations ?? []).find((a) => a.name === clipName);
    assert.ok(anim && anim.channels.length >= 70, `${rel} missing real KAC skeletal animation '${clipName}' (channels=${anim?.channels?.length ?? 0})`);
  }

  for (const rel of ["fx/heroes/eve_electron_ball_small.glb", "fx/heroes/eve_electron_ball_mega.glb"]) {
    const { json } = readGlb(path.join(STAGING_ASSETS, rel));
    assert.equal(json.meshes?.length, 4, `${rel} must contain all 4 KOG GameMajorParticle2 Electron Ball layers`);
    assert.equal(json.images?.length, 4, `${rel} must embed all 4 KOM Electron Ball textures`);
    assert.equal(json.animations?.[0]?.name, "ElectronBall_Loop", `${rel} missing ElectronBall_Loop animation`);
  }

  // 4. Verify all 3 Dimension Link skills spawn their real animated 3D summon + compiled GameMajorXMeshPlayer attack FX (ZERO null/raw shockwave!)
  const dlChecks = [
    ["SP1a_AssaultSlash", "Eve_Summon_Century", ["Lightning01_Nasod_Watch", "Lightning02_Nasod_Watch", "Lightning03_Nasod_Watch"]],
    ["SP2a_FatalFury", "Eve_Summon_Blader", ["Wally_9th_RampageLaser01_Mesh"]],
    ["SP3a_ArmageddonBlade", "Eve_Summon_Guardian", ["Nasod_Element_Fire_PerfectStorm01", "Eve_Guardian_BladeWave01"]],
  ];
  for (const [clip, summonTmpl, attackTmpls] of dlChecks) {
    const handler = eveReg.resolve(clip);
    const spawned = [];
    const scheduled = [];
    const host = {
      manifest: mergedManifest,
      spawnRaw(key, opts) { spawned.push({ kind: "raw", name: key, opts }); },
      spawnTemplet(name, opts) { spawned.push({ kind: "templet", name, opts }); },
      scheduleAt(_seq, _t, fire) { scheduled.push(fire); },
    };
    const ctx = {
      pose: { anim_clip: clip, anim_time: 0, action_seq: 1, hit_count: 1, awakened_secs: 0, armageddon_secs: 0 },
      wx: 0, wy: 0, wz: 0, yaw: 0, tx: 1, tz: 0, awakened: false,
    };
    handler.onActionStart?.(host, ctx);
    for (const fire of scheduled) fire({ ...ctx, pose: { ...ctx.pose, anim_time: 1.0 } });
    assert.ok(spawned.every((s) => s.kind === "templet"), `Eve '${clip}' must never spawn null/raw shockwave`);
    assert.ok(spawned.some((s) => s.name === summonTmpl), `Eve '${clip}' missing real 3D summon '${summonTmpl}'`);
    for (const at of attackTmpls) {
      assert.ok(spawned.some((s) => s.name === at), `Eve '${clip}' missing real summon attack FX '${at}'`);
    }
  }

  // 5. Verify XY-plane Mesh_Eve_AttackX3_Triangle01 never gets spinY (prevents 90-deg edge-on disappearance!)
  for (const clip of ["ComboX3", "SI_A_ES_KICK", "DashAttackX", "JumpAttackX"]) {
    const handler = eveReg.resolve(clip);
    const spawned = [];
    const scheduled = [];
    const host = {
      manifest: mergedManifest,
      spawnRaw() {},
      spawnTemplet(name, opts) { spawned.push({ name, opts }); },
      scheduleAt(_seq, _t, fire) { scheduled.push(fire); },
    };
    const ctx = {
      pose: { anim_clip: clip, anim_time: 0, action_seq: 1, hit_count: 1, awakened_secs: 0, armageddon_secs: 0 },
      wx: 0, wy: 0, wz: 0, yaw: 0, tx: 1, tz: 0, awakened: false,
    };
    handler.onActionStart?.(host, ctx);
    for (const fire of scheduled) fire({ ...ctx, pose: { ...ctx.pose, anim_time: 0.5 } });
    const tris = spawned.filter((s) => s.name === "Mesh_Eve_AttackX3_Triangle01");
    assert.ok(tris.length >= 1, `Eve '${clip}' missing Mesh_Eve_AttackX3_Triangle01`);
    for (const t of tris) {
      assert.ok(!t.opts?.spinY, `Eve '${clip}' must NOT apply spinY to XY-plane Mesh_Eve_AttackX3_Triangle01`);
    }
  }
});

test("Compiled elsword_client_core.wasm honors exact per-hero MP costs & KAC durations for all 64 skills", async () => {
  const lobbyManifest = JSON.parse(
    fs.readFileSync(path.join(STAGING_ASSETS, "lobby_manifest.json"), "utf8")
  );
  const wasmBytes = fs.readFileSync(WASM_PATH);
  const { instance } = await WebAssembly.instantiate(wasmBytes, {});
  const ex = instance.exports;
  assert.equal(typeof ex.session_set_hero_skills, "function", "WASM missing session_set_hero_skills export");

  const enc = new TextEncoder();
  const dec = new TextDecoder();
  const callJson = (fn, payload) => {
    const bytes = enc.encode(JSON.stringify(payload));
    const ptr = ex.wasm_alloc(bytes.length || 1);
    new Uint8Array(ex.memory.buffer, ptr, bytes.length).set(bytes);
    try {
      fn(ptr, bytes.length);
      const outPtr = ex.wasm_last_out_ptr();
      const outLen = ex.wasm_last_out_len();
      return JSON.parse(dec.decode(new Uint8Array(ex.memory.buffer, outPtr, outLen).slice()));
    } finally {
      ex.wasm_free(ptr, bytes.length || 1);
    }
  };

  // Load minimal 2.5D walkable rail segment
  const segs = [
    { line_num: 0, line_type: 0, before_line: -1, next_line: -1, start: [0, 0, 0], end: [5000, 0, 0] },
  ];
  const segBytes = enc.encode(JSON.stringify(segs));
  const segPtr = ex.wasm_alloc(segBytes.length);
  new Uint8Array(ex.memory.buffer, segPtr, segBytes.length).set(segBytes);
  ex.session_load_linemap(20000, segPtr, segBytes.length, 1000, 0, 0);
  ex.wasm_free(segPtr, segBytes.length);

  for (const ch of lobbyManifest.characters) {
    const isElsword = ch.id === "elsword";
    const ok = callJson(ex.session_set_hero_skills, {
      slots: ch.skills.map((s) => ({
        slot: s.slot,
        name: s.name,
        mp_cost: s.mpCost,
        cooldown: s.cooldown,
        duration: s.duration,
        anim_start: isElsword && s.canonClip === "SP1a_AssaultSlash" ? 0.2 : 0.0,
        anim_speed: isElsword && s.canonClip === "SP3a_ArmageddonBlade" ? 1.3 : 1.0,
      })),
      awake_duration: ch.awakeDuration,
      supports_armageddon_buff: isElsword,
    });
    assert.equal(ok, true, `session_set_hero_skills failed for ${ch.id}`);

    for (const sk of ch.skills) {
      // Refill MP & reset cooldowns cleanly
      callJson(ex.session_step_player, { move_x: 0, sprint: false, jump: false, dt: 0.016, refill_mp: true });
      const first = callJson(ex.session_step_player, {
        move_x: 0,
        sprint: false,
        jump: false,
        dt: 0.016,
        skill_slot: sk.slot,
      });
      assert.equal(
        first.anim_clip,
        sk.canonClip,
        `${ch.id} slot ${sk.slot} (${sk.name}) failed to activate! notice='${first.activation_notice}'`
      );
      assert.equal(first.anim_loop, false);
      assert.equal(first.active_action_name, sk.name);
      assert.ok(
        Math.abs(300 - sk.mpCost - first.mp) <= 0.5,
        `${ch.id} slot ${sk.slot} (${sk.name}) deducted wrong MP: expected ${300 - sk.mpCost}, got ${first.mp}`
      );

      // Step through the skill and verify hit_triggered fires and duration matches real KAC clip
      let hits = first.hit_triggered ? 1 : 0;
      let elapsedReal = 0.016;
      const speed = isElsword && sk.canonClip === "SP3a_ArmageddonBlade" ? 1.3 : 1.0;
      const start = isElsword && sk.canonClip === "SP1a_AssaultSlash" ? 0.2 : 0.0;
      const expectedReal = (sk.duration - start) / speed;

      let pose = first;
      for (let step = 0; step < 450 && !pose.anim_loop; step++) {
        pose = callJson(ex.session_step_player, { move_x: 0, sprint: false, jump: false, dt: 0.016 });
        if (pose.hit_triggered) hits++;
        if (!pose.anim_loop) elapsedReal += 0.016;
      }
      assert.equal(pose.anim_loop, true, `${ch.id} ${sk.name} never returned to idle loop`);
      assert.ok(hits >= 1, `${ch.id} ${sk.name} fired 0 hit triggers`);
      assert.ok(
        Math.abs(elapsedReal - expectedReal) <= 0.06,
        `${ch.id} ${sk.name} duration drift: expected ${expectedReal.toFixed(3)}s, ran ${elapsedReal.toFixed(3)}s`
      );
    }
  }
});
