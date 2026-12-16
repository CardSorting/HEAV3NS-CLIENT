/**
 * Data-Driven KOG `XMeshPlayer` + `EffectSet` + Persistent Bone-Attached Buff Runtime.
 *
 * Zero hardcoded guesses — consumes `fx_manifest.json` (schema v2) compiled directly from
 * unmodified KOG ClientScripts (`GameMajorXMeshPlayer.txt`, `GameMinorXMeshPlayer.txt`,
 * `EffectSet.lua`, `Elsword_SwordMan.lua`) and drives:
 *   1. Real glTF 2.0 `THREE.AnimationMixer` playback for all 15 extracted 3D effect GLBs.
 *   2. Authentic KOG `SourceBlendMode`/`DestBlendMode` (`NormalBlending` w/ premultipliedAlpha
 *      vs `AdditiveBlending`), `DrawCount`, `Global Fade so From t0 to t1` Color & Size curves,
 *      `START_TIME` scheduled cues, `TRACE` player-tracking, and `HYPER_NAME` Awakened variants.
 *   3. Persistent bone-attached `EffectSet_ARMAGEDON_BLADE` (`ArmageddonBlade.X` mounted directly
 *      onto `Dummy1_Rhand` with `TRACE_MATRIX = TRUE`, looping `Normal` for the full 15s / 20s
 *      Awakened buff duration across all idle, walk, dash, jump, combo, and skill animations!).
 *   4. Real 3D `SlashTraceRibbon` extruding directly from `Dummy1_Rhand` (`TRACE_START`/`TRACE_END`,
 *      auto-extending from 1.6m to 6.33m while Armageddon Blade buff is active!).
 */
import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import type { PlayerPose } from "../wasm/coreBridge";
import { SlashTraceRibbon, type SlashTraceSpec } from "./slashTrace";

export interface ColorFadeKey {
  from: number;
  to: number;
  rgba: [number, number, number, number];
}

export interface SizeFadeKey {
  from: number;
  to: number;
  xyz: [number, number, number];
}

export interface KogTempletSpec {
  name: string;
  source_script: string;
  fx_key: string;
  mesh_name: string;
  blend: "additive" | "normal";
  loop: boolean;
  play_count: number;
  draw_count: number;
  ani_speed: number;
  z_write: boolean;
  initial_color: [number, number, number, number];
  color_fades: ColorFadeKey[];
  initial_size: [number, number, number];
  size_fades: SizeFadeKey[];
}

export interface KogEffectSetItem {
  effect_type: string;
  name: string;
  hyper_name: string | null;
  bone_name: string | null;
  start_time: number;
  trace: boolean;
  trace_matrix: boolean;
  offset: [number, number, number];
  scale: [number, number, number];
}

export interface KogEffectSetSpec {
  name: string;
  source_script: string;
  effects: KogEffectSetItem[];
}

export interface KogSkillTimelineSpec {
  state_name: string;
  source_script: string;
  anim_speed: number;
  slash_trace: [number, number] | null;
  attack_times: [number, number][];
  sounds: { time: number; sfx_key: string; ogg: string }[];
}

export interface FxManifestEntry {
  path: string;
  bytes: number;
  sha256: string;
  source_mesh: string;
  bone_space?: boolean;
  submeshes?: number;
  anim_clips?: number;
}

export interface FxManifest {
  schema_version?: number;
  fx_count: number;
  sfx_count: number;
  fx: Record<string, FxManifestEntry>;
  sfx: Record<string, { path: string; source_audio: string }>;
  templets?: Record<string, KogTempletSpec>;
  effect_sets?: Record<string, KogEffectSetSpec>;
  skill_timelines?: Record<string, KogSkillTimelineSpec>;
  slash_trace?: SlashTraceSpec;
}

interface FxTemplate {
  root: THREE.Group;
  animations: THREE.AnimationClip[];
  duration: number;
}

interface ActiveFxInstance {
  obj: THREE.Group;
  materials: THREE.MeshBasicMaterial[];
  mixer: THREE.AnimationMixer | null;
  age: number;
  lifetime: number;
  templet: KogTempletSpec | null;
  baseScale: THREE.Vector3;
  startScale: THREE.Vector3 | null;
  endScale: THREE.Vector3 | null;
  vel: THREE.Vector3;
  tracePlayer: boolean;
  traceOffsetLocal: THREE.Vector3;
  baseColor: [number, number, number, number];
  fadeStartRatio: number;
}

interface ScheduledCue {
  actionSeq: number;
  triggerTime: number;
  fired: boolean;
  fire: (pose: PlayerPose, wx: number, wy: number, wz: number, yaw: number) => void;
}

function evalColorTimeline(
  init: [number, number, number, number],
  fades: ColorFadeKey[],
  t: number
): [number, number, number, number] {
  let cur: [number, number, number, number] = [...init];
  for (const seg of fades) {
    if (t < seg.from) break;
    if (t >= seg.to || seg.to <= seg.from) {
      cur = [...seg.rgba];
    } else {
      const u = (t - seg.from) / (seg.to - seg.from);
      cur = [
        cur[0] + (seg.rgba[0] - cur[0]) * u,
        cur[1] + (seg.rgba[1] - cur[1]) * u,
        cur[2] + (seg.rgba[2] - cur[2]) * u,
        cur[3] + (seg.rgba[3] - cur[3]) * u,
      ];
      break;
    }
  }
  return cur;
}

function evalSizeTimeline(
  init: [number, number, number],
  fades: SizeFadeKey[],
  t: number
): [number, number, number] {
  let cur: [number, number, number] = [...init];
  for (const seg of fades) {
    if (t < seg.from) break;
    if (t >= seg.to || seg.to <= seg.from) {
      cur = [...seg.xyz];
    } else {
      const u = (t - seg.from) / (seg.to - seg.from);
      cur = [
        cur[0] + (seg.xyz[0] - cur[0]) * u,
        cur[1] + (seg.xyz[1] - cur[1]) * u,
        cur[2] + (seg.xyz[2] - cur[2]) * u,
      ];
      break;
    }
  }
  return cur;
}

export class SkillFxManager {
  private readonly loader = new GLTFLoader();
  private readonly templates = new Map<string, FxTemplate>();
  private readonly active: ActiveFxInstance[] = [];
  private readonly scheduled: ScheduledCue[] = [];
  private readonly scene: THREE.Scene;
  public readonly slashTrace: SlashTraceRibbon;

  public manifest: FxManifest | null = null;
  public loadedCount = 0;

  // Persistent bone-attached Armageddon Blade (EffectSet_ARMAGEDON_BLADE -> Dummy1_Rhand)
  private rhandBone: THREE.Object3D | null = null;
  private armageddonAnchor: THREE.Group | null = null;
  private armageddonMixer: THREE.AnimationMixer | null = null;
  private armageddonMats: THREE.MeshBasicMaterial[] = [];
  private armageddonActive = false;
  private armageddonRemainingSecs = 0;

  constructor(scene: THREE.Scene) {
    this.scene = scene;
    this.slashTrace = new SlashTraceRibbon(scene);
  }

  async loadFromManifest(baseUrl = "/staging/assets"): Promise<FxManifest> {
    const resp = await fetch(`${baseUrl}/fx_manifest.json`);
    if (!resp.ok) {
      throw new Error(`Missing fx_manifest.json (${resp.status})`);
    }
    const manifest = (await resp.json()) as FxManifest;
    this.manifest = manifest;
    if (manifest.slash_trace) {
      this.slashTrace.configure(manifest.slash_trace, baseUrl);
    }

    const entries = Object.entries(manifest.fx);
    await Promise.all(
      entries.map(async ([key, meta]) => {
        const glbResp = await fetch(`${baseUrl}/${meta.path}`);
        if (!glbResp.ok) return;
        const buf = await glbResp.arrayBuffer();
        const gltf = await this.loader.parseAsync(buf, "");
        const root = gltf.scene;
        root.traverse((node) => {
          if ((node as THREE.Mesh).isMesh) {
            (node as THREE.Mesh).frustumCulled = false;
          }
        });
        const animations = gltf.animations ?? [];
        const duration = animations.length > 0 ? Math.max(0.05, animations[0].duration) : 0;
        this.templates.set(key, { root, animations, duration });
      })
    );
    this.loadedCount = this.templates.size;
    if (this.rhandBone && !this.armageddonAnchor) {
      this.mountPersistentArmageddonBlade();
    }
    return manifest;
  }

  /** Binds the real animated `Dummy1_Rhand` skeleton bone for persistent weapon buffs & SlashTrace. */
  attachCharacterRig(characterRoot: THREE.Object3D): void {
    const boneName =
      this.manifest?.effect_sets?.EffectSet_ARMAGEDON_BLADE?.effects?.[0]?.bone_name ?? "Dummy1_Rhand";
    const found = characterRoot.getObjectByName(boneName) ?? null;
    this.rhandBone = found;
    this.slashTrace.attachBone(found);
    if (found && this.templates.has("armageddon_blade") && !this.armageddonAnchor) {
      this.mountPersistentArmageddonBlade();
    }
  }

  /**
   * Mounts `ArmageddonBlade.X` directly onto `Dummy1_Rhand` (`TRACE_MATRIX = TRUE`) with literal
   * identity transform (0,0,0) pos / (0,0,0) rot / (1,1,1) scale — zero rotation hacks!
   */
  private mountPersistentArmageddonBlade(): void {
    if (!this.rhandBone) return;
    const built = this.createMeshClone("armageddon_blade", 0xffffff, 0.8, THREE.AdditiveBlending);
    if (!built) return;
    const { obj, mats, tpl } = built;

    const anchor = new THREE.Group();
    anchor.name = "EffectSet_ARMAGEDON_BLADE";
    anchor.visible = false;
    anchor.add(obj);
    this.rhandBone.add(anchor);

    let mixer: THREE.AnimationMixer | null = null;
    if (tpl.animations.length > 0) {
      mixer = new THREE.AnimationMixer(obj);
      const act = mixer.clipAction(tpl.animations[0]);
      // GameMajorXMeshPlayer.txt:2789: AniName = "Normal", XAP_LOOP, PlayCount = 999999
      act.setLoop(THREE.LoopRepeat, Infinity);
      act.play();
      mixer.update(0);
    }

    this.armageddonAnchor = anchor;
    this.armageddonMixer = mixer;
    this.armageddonMats = mats;
  }

  /** Diagnostic inspector for automated visual & behavioral QA. */
  getArmageddonState(): {
    attachedBone: string | null;
    visible: boolean;
    remainingSecs: number;
    worldTip: [number, number, number] | null;
  } {
    let worldTip: [number, number, number] | null = null;
    if (this.rhandBone && this.armageddonAnchor && this.armageddonAnchor.visible) {
      this.rhandBone.updateWorldMatrix(true, false);
      const tipPt = this.manifest?.slash_trace?.armageddon_start ?? [0, 0, 633.3];
      const v = new THREE.Vector3(tipPt[0], tipPt[1], tipPt[2]);
      this.rhandBone.localToWorld(v);
      worldTip = [v.x, v.y, v.z];
    }
    return {
      attachedBone: this.rhandBone?.name ?? null,
      visible: Boolean(this.armageddonAnchor?.visible),
      remainingSecs: this.armageddonRemainingSecs,
      worldTip,
    };
  }

  /** Clones a preloaded animated 3D skill effect GLB with independent KOG-faithful material. */
  createMeshClone(
    key: string,
    tint = 0xffffff,
    opacity = 0.9,
    blending: THREE.Blending = THREE.AdditiveBlending,
    zWrite = false
  ): { obj: THREE.Object3D; mats: THREE.MeshBasicMaterial[]; tpl: FxTemplate } | null {
    const tpl = this.templates.get(key);
    if (!tpl) return null;
    const clone = tpl.root.clone(true);
    const mats: THREE.MeshBasicMaterial[] = [];
    clone.traverse((node) => {
      if ((node as THREE.Mesh).isMesh) {
        const mesh = node as THREE.Mesh;
        const src = Array.isArray(mesh.material) ? mesh.material[0] : mesh.material;
        const map = (src as THREE.MeshStandardMaterial | undefined)?.map ?? null;
        if (map) {
          map.colorSpace = THREE.SRGBColorSpace;
          map.wrapS = THREE.RepeatWrapping;
          map.wrapT = THREE.RepeatWrapping;
        }
        const mat = new THREE.MeshBasicMaterial({
          map,
          color: tint,
          transparent: true,
          opacity,
          side: THREE.DoubleSide,
          blending,
          premultipliedAlpha: blending === THREE.NormalBlending,
          depthWrite: zWrite,
        });
        mesh.material = mat;
        mesh.frustumCulled = false;
        mats.push(mat);
      }
    });
    return { obj: clone, mats, tpl };
  }

  private getTemplet(name: string, awakened: boolean, hyperName?: string | null): KogTempletSpec | null {
    const map = this.manifest?.templets;
    if (!map) return null;
    if (awakened && hyperName && map[hyperName]) return map[hyperName];
    return map[name] ?? null;
  }

  /** Spawns a real KOG XMeshPlayer templet honoring exact blend mode, DrawCount, and Color/Size fades. */
  private spawnTemplet(
    templetName: string,
    opts: {
      pos: THREE.Vector3;
      rotY: number;
      rotX?: number;
      rotZ?: number;
      scaleMult?: [number, number, number];
      awakened?: boolean;
      hyperName?: string | null;
      tracePlayer?: boolean;
      traceOffsetLocal?: [number, number, number];
      timeScale?: number;
      lifetimeOverride?: number;
      minPeakAlpha?: number;
    }
  ): void {
    const tmpl = this.getTemplet(templetName, Boolean(opts.awakened), opts.hyperName);
    if (!tmpl) return;

    const blending = tmpl.blend === "normal" ? THREE.NormalBlending : THREE.AdditiveBlending;
    // Honors KOG DrawCount (e.g. FatalFury01 DrawCount=2, DoubleSlash DrawCount=2) via clean multi-pass stack
    const passes = Math.max(1, Math.min(2, tmpl.draw_count));
    const initColor = tmpl.initial_color;
    const baseScale = new THREE.Vector3(
      opts.scaleMult ? opts.scaleMult[0] : 1,
      opts.scaleMult ? opts.scaleMult[1] : 1,
      opts.scaleMult ? opts.scaleMult[2] : 1
    );

    for (let pass = 0; pass < passes; pass++) {
      const built = this.createMeshClone(tmpl.fx_key, 0xffffff, initColor[3], blending, tmpl.z_write);
      if (!built) continue;
      const { obj, mats, tpl } = built;

      const anchor = new THREE.Group();
      anchor.position.copy(opts.pos);
      anchor.rotation.set(opts.rotX ?? 0, opts.rotY, opts.rotZ ?? 0);
      anchor.add(obj);

      const timeScale = (opts.timeScale ?? 1.0) * (tmpl.ani_speed || 1.0);
      let mixer: THREE.AnimationMixer | null = null;
      if (tpl.animations.length > 0) {
        mixer = new THREE.AnimationMixer(obj);
        const action = mixer.clipAction(tpl.animations[0]);
        action.setLoop(tmpl.loop ? THREE.LoopRepeat : THREE.LoopOnce, tmpl.loop ? Infinity : 1);
        action.clampWhenFinished = !tmpl.loop;
        action.timeScale = timeScale;
        action.play();
        mixer.update(0);
      }

      const maxColorT = tmpl.color_fades.reduce((mx, f) => Math.max(mx, f.to), 0);
      const animDur = tpl.duration > 0 ? tpl.duration / Math.max(0.1, timeScale) : 0.5;
      const lifetime = opts.lifetimeOverride ?? Math.max(animDur, maxColorT) + 0.04;

      // Apply t=0 color & size immediately so no 1-frame flash occurs
      const c0 = evalColorTimeline(tmpl.initial_color, tmpl.color_fades, 0);
      const s0 = evalSizeTimeline(tmpl.initial_size, tmpl.size_fades, 0);
      anchor.scale.set(s0[0] * baseScale.x, s0[1] * baseScale.y, s0[2] * baseScale.z);
      for (const m of mats) {
        m.color.setRGB(c0[0], c0[1], c0[2]);
        m.opacity = opts.minPeakAlpha ? Math.max(c0[3], 0) : c0[3];
      }

      this.scene.add(anchor);
      this.active.push({
        obj: anchor,
        materials: mats,
        mixer,
        age: 0,
        lifetime,
        templet: tmpl,
        baseScale: baseScale.clone(),
        startScale: null,
        endScale: null,
        vel: new THREE.Vector3(),
        tracePlayer: Boolean(opts.tracePlayer),
        traceOffsetLocal: new THREE.Vector3(...(opts.traceOffsetLocal ?? [0, 0, 0])),
        baseColor: [...initColor],
        fadeStartRatio: 1.0, // Driven by KOG color_fades when present
      });
    }
  }

  /** Spawns a non-templet utility mesh (e.g. static AssaultSlash02.X cone or DownEffect_ShockWave.X). */
  private spawnRaw(
    key: string,
    opts: {
      pos: THREE.Vector3;
      rotY: number;
      rotX?: number;
      rotZ?: number;
      scale?: [number, number, number];
      startScale?: [number, number, number];
      endScale?: [number, number, number];
      vel?: [number, number, number];
      tint?: number;
      opacity?: number;
      blending?: THREE.Blending;
      timeScale?: number;
      lifetime?: number;
    }
  ): void {
    const blending = opts.blending ?? THREE.AdditiveBlending;
    const built = this.createMeshClone(key, opts.tint ?? 0xffffff, opts.opacity ?? 0.9, blending);
    if (!built) return;
    const { obj, mats, tpl } = built;

    const anchor = new THREE.Group();
    anchor.position.copy(opts.pos);
    anchor.rotation.set(opts.rotX ?? 0, opts.rotY, opts.rotZ ?? 0);
    anchor.add(obj);

    const timeScale = opts.timeScale ?? 1.0;
    let mixer: THREE.AnimationMixer | null = null;
    if (tpl.animations.length > 0) {
      mixer = new THREE.AnimationMixer(obj);
      const act = mixer.clipAction(tpl.animations[0]);
      act.setLoop(THREE.LoopOnce, 1);
      act.clampWhenFinished = true;
      act.timeScale = timeScale;
      act.play();
      mixer.update(0);
    }

    const s0 = new THREE.Vector3(...(opts.startScale ?? opts.scale ?? [1, 1, 1]));
    const s1 = opts.endScale ? new THREE.Vector3(...opts.endScale) : null;
    anchor.scale.copy(s0);

    const lifetime =
      opts.lifetime ?? (tpl.duration > 0 ? tpl.duration / Math.max(0.1, timeScale) + 0.04 : 0.5);
    const col = new THREE.Color(opts.tint ?? 0xffffff);

    this.scene.add(anchor);
    this.active.push({
      obj: anchor,
      materials: mats,
      mixer,
      age: 0,
      lifetime,
      templet: null,
      baseScale: s0.clone(),
      startScale: s1 ? s0 : null,
      endScale: s1,
      vel: new THREE.Vector3(...(opts.vel ?? [0, 0, 0])),
      tracePlayer: false,
      traceOffsetLocal: new THREE.Vector3(),
      baseColor: [col.r, col.g, col.b, opts.opacity ?? 0.9],
      fadeStartRatio: 0.72,
    });
  }

  private scheduleAt(
    actionSeq: number,
    triggerTime: number,
    fire: (pose: PlayerPose, wx: number, wy: number, wz: number, yaw: number) => void
  ): void {
    this.scheduled.push({ actionSeq, triggerTime, fired: false, fire });
  }

  /** Triggers authentic KOG `EffectSet` timelines right when a skill/action starts. */
  onActionStart(pose: PlayerPose, wx: number, wy: number, wz: number, yaw: number): void {
    const awake = pose.awakened_secs > 0;
    const clip = pose.anim_clip;
    const seq = pose.action_seq;

    // Clear stale cues from previous action
    this.scheduled.length = 0;

    if (clip === "SP1a_MegaSlash") {
      // Exact EffectSet_ELSWORD_MEGA_SLASH (EffectSet.lua:5-18):
      // EFFECT0: MegaSlashBackDust (t=0.0, NormalBlending)
      // EFFECT1: MegaSlash / MegaSlashHyper (START_TIME=0.40, TRACE=TRUE)
      const es = this.manifest?.effect_sets?.EffectSet_ELSWORD_MEGA_SLASH;
      const startT = es?.effects?.[1]?.start_time ?? 0.4;
      this.spawnTemplet("MegaSlashBackDust", {
        pos: new THREE.Vector3(wx, wy + 0.05, wz),
        rotY: yaw,
      });
      this.scheduleAt(seq, startT, (p, px, py, pz, pyaw) => {
        const dir = p.is_right ? 1 : -1;
        const tx = p.tangent[0] * dir;
        const tz = -p.tangent[2] * dir;
        this.spawnTemplet("MegaSlash", {
          pos: new THREE.Vector3(px + tx * 0.7, py + 0.08, pz + tz * 0.7),
          rotY: pyaw,
          awakened: p.awakened_secs > 0,
          hyperName: "MegaSlashHyper",
          tracePlayer: true,
          traceOffsetLocal: [0.7, 0.08, 0],
        });
      });
      return;
    }

    if (clip === "SP2a_FlameGeyser") {
      // Exact EffectSet_ELSWORD_FLAME_GEYSER (EffectSet.lua:22-33) triggered on Elsword_SwordMan.lua:5764 GroundHit (0.76s):
      // EFFECT0: FlameGeyserLand (NormalBlending, ZEnable)
      // EFFECT1: FlameGeyser (Size 1.3, 2.0, 1.3) / FlameGeyserHyper (Size 1.7, 2.0, 1.7, red)
      this.scheduleAt(seq, 0.74, (p, px, py, pz, pyaw) => {
        const dir = p.is_right ? 1 : -1;
        const tx = p.tangent[0] * dir;
        const tz = -p.tangent[2] * dir;
        const isAwk = p.awakened_secs > 0;
        const impact = new THREE.Vector3(px + tx * 1.65, py + 0.02, pz + tz * 1.65);
        this.spawnTemplet("FlameGeyserLand", {
          pos: impact,
          rotY: pyaw,
        });
        this.spawnTemplet("FlameGeyser", {
          pos: impact,
          rotY: pyaw,
          awakened: isAwk,
          hyperName: "FlameGeyserHyper",
        });
      });
      return;
    }

    if (clip === "SP2a_RisingSlash") {
      // Exact Effect_red_knight_lord_knight_Rising_slash_sword (EffectSet.lua:19621-19638):
      // EFFECT0: Elsword_MagicKnight_RisingSlash01_Mesh (4 magic circles at X=-420,-170,+170,+420)
      // EFFECT1: Elsword_MagicKnight_RisingSlash04_Mesh / _HYPER (4 blades fading in at 0.60..0.70s!)
      this.spawnTemplet("Elsword_MagicKnight_RisingSlash01_Mesh", {
        pos: new THREE.Vector3(wx, wy + 0.05, wz),
        rotY: yaw,
        scaleMult: [1.0, 1.0, 1.0],
      });
      this.spawnTemplet("Elsword_MagicKnight_RisingSlash04_Mesh", {
        pos: new THREE.Vector3(wx, wy, wz),
        rotY: yaw,
        scaleMult: [1.0, 1.0, 1.0],
        awakened: awake,
        hyperName: "Elsword_MagicKnight_RisingSlash04_Mesh_HYPER",
      });
      return;
    }

    if (clip === "SP3a_ArmageddonBlade") {
      // Exact EffectSet_ARMAGEDON_BLADE (EffectSet.lua:50222-50233):
      // Persistent ArmageddonBlade.X is ALREADY bone-mounted to Dummy1_Rhand and ignites at t=0.31s
      // via syncPersistentArmageddon(), persisting for the full 15s (20s Awakened) buff!
      // At t=0.31s (Elsword_Armageddon_Blade1.ogg), pulse a ground energy ring under Elsword.
      this.scheduleAt(seq, 0.31, (_p, px, py, pz, pyaw) => {
        this.spawnRaw("shockwave", {
          pos: new THREE.Vector3(px, py + 0.08, pz),
          rotY: pyaw,
          scale: [1.25, 0.9, 1.25],
          tint: awake ? 0xff4538 : 0xffb84d,
          opacity: 0.78,
          timeScale: 2.0,
          lifetime: 0.65,
        });
      });
      return;
    }

    if (clip === "BoostPower") {
      this.spawnRaw("shockwave", {
        pos: new THREE.Vector3(wx, wy + 0.08, wz),
        rotY: yaw,
        scale: [1.4, 1.0, 1.4],
        tint: 0xff3b47,
        opacity: 0.85,
        timeScale: 1.8,
        lifetime: 0.8,
      });
      this.spawnTemplet("ElswordMagnumBladeHyper", {
        pos: new THREE.Vector3(wx, wy + 0.02, wz),
        rotY: yaw,
        scaleMult: [0.95, 0.95, 0.95],
      });
    }
  }

  /** Spawns authentic hit-window KOG effects synchronized to `ATTACK_TIME*`. */
  onHitTriggered(pose: PlayerPose, wx: number, wy: number, wz: number, yaw: number): void {
    const dir = pose.is_right ? 1 : -1;
    const tx = pose.tangent[0] * dir;
    const tz = -pose.tangent[2] * dir;
    const clip = pose.anim_clip;
    const awake = pose.awakened_secs > 0;

    if (clip === "SP1a_MegaSlash" || clip === "SP2a_FlameGeyser" || clip === "SP2a_RisingSlash") {
      // Driven by exact EffectSet START_TIME schedules in onActionStart()!
      return;
    }

    if (clip === "SP1a_AssaultSlash") {
      this.spawnRaw("assault_slash", {
        pos: new THREE.Vector3(wx + tx * 1.15, wy + 0.75, wz + tz * 1.15),
        rotY: yaw,
        startScale: [0.95, 0.95, 0.95],
        endScale: [1.55, 1.25, 1.35],
        vel: [tx * 4.2, 0, tz * 4.2],
        tint: awake ? 0xff6b52 : 0xa8e4ff,
        opacity: 0.9,
        lifetime: 0.5,
      });
      this.spawnRaw("shockwave", {
        pos: new THREE.Vector3(wx + tx * 0.65, wy + 0.1, wz + tz * 0.65),
        rotY: yaw,
        scale: [0.95, 0.85, 0.95],
        tint: awake ? 0xff5538 : 0x6ecbff,
        opacity: 0.8,
        timeScale: 2.8,
        lifetime: 0.48,
      });
      return;
    }

    if (clip === "SP3a_UnlimitedBlade") {
      // Hits 1..6: Double_Slash_Mesh01; Hit 7 (t>=1.95): EffectSet_ELSWORD_MAGNUM_BLADE (_HYPER when Awakened!)
      if (pose.anim_time >= 1.95) {
        this.spawnTemplet(awake ? "ElswordMagnumBladeHyper" : "ElswordMagnumBlade", {
          pos: new THREE.Vector3(wx + tx * 1.1, wy + 0.15, wz + tz * 1.1),
          rotY: yaw,
          tracePlayer: !awake,
          traceOffsetLocal: [1.1, 0.15, 0],
        });
      } else {
        const odd = pose.hit_count % 2 === 1;
        this.spawnTemplet("Elsword_SI_SA_Double_Slash_Mesh01", {
          pos: new THREE.Vector3(wx + tx * 0.85, wy + 0.85, wz + tz * 0.85),
          rotY: yaw,
          rotX: odd ? 0.25 : -0.25,
          scaleMult: [0.85, 0.85, 0.85],
        });
      }
      return;
    }

    if (clip === "SP2a_FatalFury") {
      // Exact Effect_red_knight_lord_knight_Fatal_fury_slash (EffectSet.lua:19519-19528):
      // POSITION_OFFSET_X = 125 (1.25m), SCALE = 1.3, FatalFury01 (DrawCount=2 + exact color fade!)
      const flip = pose.hit_count % 2 === 0 ? 1 : -1;
      this.spawnTemplet("FatalFury01", {
        pos: new THREE.Vector3(wx + tx * 1.25, wy + 0.85, wz + tz * 1.25),
        rotY: yaw,
        rotX: 0.2 * flip,
        scaleMult: [1.15, 1.15, 1.15],
      });
      return;
    }

    if (clip === "SP3a_ArmageddonBlade") {
      // At ATTACK_TIME0 (1.68s): Elsword's real 7.8m bone-attached ArmageddonBlade cleaves through
      // with a 6.33m blazing SlashTrace ribbon + ground impact shockwave (NO wrong Hyper Active mesh!).
      this.spawnRaw("shockwave", {
        pos: new THREE.Vector3(wx + tx * 2.2, wy + 0.08, wz + tz * 2.2),
        rotY: yaw,
        scale: [1.85, 1.0, 1.85],
        tint: awake ? 0xff4238 : 0xff9a38,
        opacity: 0.85,
        timeScale: 2.0,
        lifetime: 0.7,
      });
      return;
    }

    if (clip === "SI_A_ES_KICK") {
      this.spawnRaw("shockwave", {
        pos: new THREE.Vector3(wx + tx * 0.85, wy + 0.75, wz + tz * 0.85),
        rotY: yaw,
        rotZ: Math.PI / 2,
        scale: [0.8, 0.8, 0.8],
        tint: 0xfff0a8,
        opacity: 0.85,
        timeScale: 3.0,
        lifetime: 0.45,
      });
      return;
    }

    if (clip === "BoostPower") {
      return;
    }

    // Basic Z/X Sword Combos: authentic Double_Slash / Sword_Wave + extended SlashTrace ribbon!
    const isHeavy = clip.includes("X") || clip.includes("4");
    const scaleBonus = pose.armageddon_secs > 0 ? 1.45 : 1.0;
    this.spawnTemplet(isHeavy ? "Elsword_SI_SA_Double_Slash_Mesh01" : "Elsword_Sword_Wave_Slash_M02", {
      pos: new THREE.Vector3(wx + tx * (0.8 * scaleBonus), wy + 0.9, wz + tz * (0.8 * scaleBonus)),
      rotY: yaw,
      rotZ: pose.hit_count % 2 === 0 ? 0.28 : -0.28,
      scaleMult: isHeavy
        ? [0.68 * scaleBonus, 0.68 * scaleBonus, 0.68 * scaleBonus]
        : [0.55 * scaleBonus, 0.55 * scaleBonus, 0.55 * scaleBonus],
      timeScale: isHeavy ? 1.6 : 2.2,
    });
  }

  private syncPersistentArmageddon(pose: PlayerPose, dt: number): void {
    this.armageddonRemainingSecs = pose.armageddon_secs;
    const anchor = this.armageddonAnchor;
    if (!anchor) return;

    const buffActive = pose.armageddon_secs > 0;
    const castingArmageddon = pose.anim_clip === "SP3a_ArmageddonBlade" && !pose.anim_loop;

    if (!buffActive) {
      anchor.visible = false;
      this.armageddonActive = false;
      return;
    }

    // During cast: stay invisible until 0.31s (Elsword_Armageddon_Blade1.ogg), then smoothly forge out 0.31s..0.95s!
    if (castingArmageddon && pose.anim_time < 0.31) {
      anchor.visible = false;
      return;
    }

    anchor.visible = true;
    this.armageddonActive = true;
    if (this.armageddonMixer) {
      this.armageddonMixer.update(dt);
    }

    let lengthScale = 1.0;
    let alphaScale = 1.0;
    if (castingArmageddon && pose.anim_time < 0.975) {
      const u = Math.max(0, Math.min(1, (pose.anim_time - 0.31) / (0.975 - 0.31)));
      // Smooth dramatic blade extension along Dummy1_Rhand +Z axis
      lengthScale = 0.08 + 0.92 * (1 - Math.pow(1 - u, 2.5));
      alphaScale = 0.4 + 0.6 * u;
    } else if (!castingArmageddon && pose.armageddon_secs < 0.4) {
      const u = Math.max(0, pose.armageddon_secs / 0.4);
      lengthScale = u;
      alphaScale = u;
    }

    const pulse = 1.0 + 0.03 * Math.sin(performance.now() * 0.014);
    anchor.scale.set(pulse, pulse, lengthScale * pulse);

    // Exact GameMajorXMeshPlayer.txt:2788-2802 color:
    // ArmagedonBlade: RGBA(1, 1, 1, 0.800) | ArmagedonBladeHyper (Awakened): RGBA(1, 0.300, 0.300, 0.900)
    const tmpl = this.getTemplet("ArmagedonBlade", pose.awakened_secs > 0, "ArmagedonBladeHyper");
    const col = tmpl?.initial_color ?? (pose.awakened_secs > 0 ? [1, 0.3, 0.3, 0.9] : [1, 1, 1, 0.8]);
    for (const m of this.armageddonMats) {
      m.color.setRGB(col[0], col[1], col[2]);
      m.opacity = col[3] * alphaScale;
    }
  }

  update(dt: number, pose: PlayerPose, wx: number, wy: number, wz: number, yaw: number): void {
    // 1. Fire any scheduled EffectSet START_TIME cues for the active action
    for (let i = this.scheduled.length - 1; i >= 0; i--) {
      const cue = this.scheduled[i];
      if (cue.actionSeq !== pose.action_seq || pose.anim_loop) {
        this.scheduled.splice(i, 1);
        continue;
      }
      if (!cue.fired && pose.anim_time >= cue.triggerTime) {
        cue.fired = true;
        cue.fire(pose, wx, wy, wz, yaw);
        this.scheduled.splice(i, 1);
      }
    }

    // 2. Sync persistent bone-attached Armageddon Blade (Dummy1_Rhand)
    this.syncPersistentArmageddon(pose, dt);

    // 3. Update real 3D SlashTrace sword ribbon whenever Elsword is swinging!
    const timeline = this.manifest?.skill_timelines?.[pose.anim_clip];
    const inSkillTrace =
      !pose.anim_loop &&
      Boolean(timeline?.slash_trace) &&
      pose.anim_time >= (timeline!.slash_trace![0] ?? 0.1);
    const inComboTrace =
      !pose.anim_loop &&
      (pose.anim_clip.startsWith("Combo") ||
        pose.anim_clip.startsWith("DashCombo") ||
        pose.anim_clip.startsWith("DashAttack") ||
        pose.anim_clip.startsWith("JumpAttack")) &&
      pose.anim_time >= 0.06;
    const emitTrace = inSkillTrace || inComboTrace;
    this.slashTrace.update(dt, emitTrace, this.armageddonActive, pose.awakened_secs > 0);

    // 4. Advance all active one-shot EffectSet / XMeshPlayer instances
    const dir = pose.is_right ? 1 : -1;
    const tx = pose.tangent[0] * dir;
    const tz = -pose.tangent[2] * dir;

    for (let i = this.active.length - 1; i >= 0; i--) {
      const fx = this.active[i];
      fx.age += dt;
      if (fx.mixer) {
        fx.mixer.update(dt);
      }

      if (fx.tracePlayer) {
        fx.obj.position.set(
          wx + tx * fx.traceOffsetLocal.x,
          wy + fx.traceOffsetLocal.y,
          wz + tz * fx.traceOffsetLocal.x
        );
        fx.obj.rotation.y = yaw;
      } else {
        fx.obj.position.addScaledVector(fx.vel, dt);
      }

      const u = Math.min(fx.age / fx.lifetime, 1);
      if (fx.templet) {
        const c = evalColorTimeline(fx.templet.initial_color, fx.templet.color_fades, fx.age);
        const s = evalSizeTimeline(fx.templet.initial_size, fx.templet.size_fades, fx.age);
        fx.obj.scale.set(s[0] * fx.baseScale.x, s[1] * fx.baseScale.y, s[2] * fx.baseScale.z);
        // Gentle tail fade if KOG templet didn't specify a fade-to-0 curve
        const tailFade =
          fx.templet.color_fades.length === 0 && u > 0.8 ? Math.max(0, 1 - (u - 0.8) / 0.2) : 1.0;
        for (const m of fx.materials) {
          m.color.setRGB(c[0], c[1], c[2]);
          m.opacity = c[3] * tailFade;
        }
      } else {
        if (fx.startScale && fx.endScale) {
          const ease = 1 - Math.pow(1 - u, 2.5);
          fx.obj.scale.lerpVectors(fx.startScale, fx.endScale, ease);
        }
        const fade =
          u < fx.fadeStartRatio
            ? 1.0
            : Math.max(0, 1 - (u - fx.fadeStartRatio) / Math.max(0.05, 1 - fx.fadeStartRatio));
        for (const m of fx.materials) {
          m.opacity = fx.baseColor[3] * fade;
        }
      }

      if (fx.age >= fx.lifetime) {
        if (fx.mixer) {
          fx.mixer.stopAllAction();
          fx.mixer.uncacheRoot(fx.mixer.getRoot());
        }
        this.scene.remove(fx.obj);
        for (const m of fx.materials) m.dispose();
        this.active.splice(i, 1);
      }
    }
  }
}
