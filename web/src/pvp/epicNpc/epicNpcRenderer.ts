/**
 * Three.js 3D Visual Presentation Controller for Official Epic PvP Hero NPCs.
 *
 * Loads extracted `staging/assets/pvp/epic_npcs/epic_<id>.glb`, applies our exact
 * graphic-novel matte cel shader & KOG BlackEdge outlines (`applyElswordCharacterShader`),
 * renders a Blue-Team underfoot ring + grounded contact shadow, plays all 22 real KAC clips,
 * and disposes cleanly with zero GPU leaks on Arena exit.
 */
import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import {
  applyElswordCharacterShader,
  createContactShadowMesh,
  disposeShadedObjectTree,
  type ElswordShaderGlobals,
} from "../../scene/characterShaders.ts";
import { compute25DCharacterYaw } from "../../scene/orientation.ts";
import { SlashTraceRibbon, type SlashTraceSpec } from "../../scene/slashTrace.ts";
import type { EpicNpcEntry, EpicNpcPose } from "./types.ts";

export class EpicNpcVisualController {
  private readonly scene: THREE.Scene;
  private readonly shaderGlobals: ElswordShaderGlobals;
  private readonly maxAnisotropy: number;
  private readonly worldScale: number;
  private readonly loader = new GLTFLoader();
  private readonly glbCache = new Map<string, ArrayBuffer>();

  private root: THREE.Group | null = null;
  private contactShadow: THREE.Mesh | null = null;
  private teamRing: THREE.Mesh | null = null;
  private hitLight: THREE.PointLight | null = null;
  private readonly slashTrace: SlashTraceRibbon;
  private mixer: THREE.AnimationMixer | null = null;
  private actions = new Map<string, THREE.AnimationAction>();
  private activeClip = "";
  private activeActionSeq = -1;
  private loadSeq = 0;
  private lastGroundY = 0;
  public activeNpcId = "";
  public clipNames: string[] = [];

  constructor(
    scene: THREE.Scene,
    shaderGlobals: ElswordShaderGlobals,
    maxAnisotropy = 4,
    worldScale = 0.01
  ) {
    this.scene = scene;
    this.shaderGlobals = shaderGlobals;
    this.maxAnisotropy = maxAnisotropy;
    this.worldScale = worldScale;
    this.slashTrace = new SlashTraceRibbon(scene);
  }

  public configureSlashTrace(spec: SlashTraceSpec, baseUrl = "/staging/assets"): void {
    this.slashTrace.configure(spec, baseUrl);
  }

  public async spawn(spec: EpicNpcEntry, assetBase = "/staging/assets"): Promise<string[]> {
    const seq = ++this.loadSeq;
    const url = `${assetBase.replace(/\/+$/, "")}/${spec.glb_path}`;
    let buf = this.glbCache.get(spec.id);
    if (!buf) {
      const resp = await fetch(url);
      if (!resp.ok) {
        throw new Error(`Failed to fetch Epic NPC GLB '${spec.id}': ${url} (${resp.status})`);
      }
      buf = await resp.arrayBuffer();
      this.glbCache.set(spec.id, buf);
    }
    if (seq !== this.loadSeq) return this.clipNames;

    const gltf = await this.loader.parseAsync(buf.slice(0), "");
    if (seq !== this.loadSeq) return this.clipNames;

    this.despawn();
    this.activeNpcId = spec.id;

    const wrapper = new THREE.Group();
    wrapper.name = `EpicNpc_${spec.id}`;

    const meshes: (THREE.Mesh | THREE.SkinnedMesh)[] = [];
    gltf.scene.traverse((obj) => {
      if ((obj as THREE.SkinnedMesh).isSkinnedMesh || (obj as THREE.Mesh).isMesh) {
        obj.frustumCulled = false;
        meshes.push(obj as THREE.Mesh | THREE.SkinnedMesh);
      }
    });
    for (const m of meshes) {
      const mat = Array.isArray(m.material) ? m.material[0] : m.material;
      const matHint = mat?.name || "";
      applyElswordCharacterShader(m, this.shaderGlobals, `${m.name} ${matHint}`, this.maxAnisotropy);
    }
    wrapper.add(gltf.scene);

    // Subtle Blue-Team arena ring beneath feet so player immediately reads Opponent vs Self
    const ringGeo = new THREE.RingGeometry(0.42, 0.56, 28);
    ringGeo.rotateX(-Math.PI / 2);
    const ringMat = new THREE.MeshBasicMaterial({
      color: 0x3b82f6,
      transparent: true,
      opacity: 0.72,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const ring = new THREE.Mesh(ringGeo, ringMat);
    ring.position.y = 0.04;
    wrapper.add(ring);
    this.teamRing = ring;

    const light = new THREE.PointLight(0x60a5fa, 0, 5.0);
    light.position.set(0, 1.15, 0.4);
    wrapper.add(light);
    this.hitLight = light;

    const shadow = createContactShadowMesh();
    this.scene.add(shadow);
    this.contactShadow = shadow;

    this.scene.add(wrapper);
    this.root = wrapper;

    const rhand =
      gltf.scene.getObjectByName("Dummy1_Rhand") ??
      gltf.scene.getObjectByName("Bip01_R_Hand") ??
      null;
    this.slashTrace.attachBone(rhand);

    this.mixer = new THREE.AnimationMixer(gltf.scene);
    this.actions.clear();
    this.clipNames = [];
    for (const clip of gltf.animations) {
      const act = this.mixer.clipAction(clip);
      act.setLoop(THREE.LoopRepeat, Infinity);
      this.actions.set(clip.name, act);
      this.clipNames.push(clip.name);
    }
    const startClip = this.actions.has("Start") ? "Start" : "Wait";
    this.playClip(startClip, startClip === "Wait", true);
    return this.clipNames;
  }

  public despawn(): void {
    this.loadSeq += 1;
    if (this.mixer) {
      this.mixer.stopAllAction();
      this.mixer.uncacheRoot(this.mixer.getRoot());
      this.mixer = null;
    }
    if (this.root) {
      disposeShadedObjectTree(this.root);
      this.root = null;
    }
    if (this.contactShadow) {
      this.scene.remove(this.contactShadow);
      this.contactShadow.geometry.dispose();
      (this.contactShadow.material as THREE.Material).dispose();
      this.contactShadow = null;
    }
    this.teamRing = null;
    this.hitLight = null;
    this.slashTrace.attachBone(null);
    this.actions.clear();
    this.clipNames = [];
    this.activeClip = "";
    this.activeActionSeq = -1;
    this.activeNpcId = "";
  }

  public isSpawned(): boolean {
    return this.root !== null;
  }

  private playClip(name: string, loop: boolean, forceRestart: boolean): void {
    const resolved = this.actions.has(name) ? name : this.actions.has("Wait") ? "Wait" : this.clipNames[0];
    if (!resolved) return;
    if (!forceRestart && this.activeClip === resolved) return;
    const next = this.actions.get(resolved);
    if (!next) return;
    const prev = this.actions.get(this.activeClip);
    for (const act of this.actions.values()) {
      if (act !== next && act !== prev && act.isRunning()) act.stop();
    }
    next.reset();
    next.enabled = true;
    next.setEffectiveWeight(1.0);
    next.setLoop(loop ? THREE.LoopRepeat : THREE.LoopOnce, loop ? Infinity : 1);
    next.clampWhenFinished = !loop;
    if (prev && prev !== next) {
      prev.fadeOut(loop ? 0.08 : 0.03);
      next.fadeIn(loop ? 0.08 : 0.03).play();
    } else {
      next.play();
    }
    this.activeClip = resolved;
  }

  public update(pose: EpicNpcPose, dt: number): void {
    if (!this.root) return;
    const wx = pose.pos[0] * this.worldScale;
    const wy = pose.pos[1] * this.worldScale;
    const wz = -pose.pos[2] * this.worldScale;
    const yaw = compute25DCharacterYaw(pose.tangent, pose.isRight);

    const restarted = pose.actionSeq !== this.activeActionSeq;
    if (restarted || pose.animClip !== this.activeClip) {
      this.activeActionSeq = pose.actionSeq;
      this.playClip(pose.animClip, pose.animLoop, restarted);
    }

    if (this.mixer) {
      this.mixer.update(dt);
    }

    this.root.position.set(wx, wy, wz);
    this.root.rotation.y = yaw;
    this.root.updateMatrixWorld(true);

    // Emit authentic KOG 3D weapon SlashTrace ribbon during Epic NPC melee combos & signature skills!
    const emittingTrace =
      (pose.aiState === "attack" || pose.aiState === "skill") && pose.animTime >= 0.06;
    const rivalBladeTint: [number, number, number] =
      pose.aiState === "skill" ? [1.0, 0.35, 0.25] : [0.35, 0.72, 1.0];
    this.slashTrace.update(dt, emittingTrace, false, pose.aiState === "skill", rivalBladeTint);

    if (pose.onGround) {
      this.lastGroundY = wy;
    }
    if (this.contactShadow) {
      const airH = Math.max(0, wy - this.lastGroundY);
      const scale = Math.max(0.45, 1.0 - airH * 0.16);
      this.contactShadow.position.set(wx, this.lastGroundY + 0.025, wz);
      this.contactShadow.scale.set(scale, 1, scale);
    }

    // Visual flash feedback: crimson flash when struck, golden-blue flare when casting Signature Skill!
    if (this.hitLight && this.teamRing) {
      const ringMat = this.teamRing.material as THREE.MeshBasicMaterial;
      if (pose.hitFlashSecs > 0) {
        this.hitLight.color.setHex(0xff2a3c);
        this.hitLight.intensity = 3.2;
        ringMat.color.setHex(0xff3b3b);
        ringMat.opacity = 0.95;
      } else if (pose.aiState === "skill") {
        this.hitLight.color.setHex(0xfacc15);
        this.hitLight.intensity = 2.6;
        ringMat.color.setHex(0xfacc15);
        ringMat.opacity = 0.95;
      } else if (pose.aiState === "standup" || pose.invulnerableSecs > 0) {
        this.hitLight.color.setHex(0xfef08a);
        this.hitLight.intensity = 1.4 + 0.7 * Math.sin(performance.now() * 0.028);
        ringMat.color.setHex(0xfef08a);
        ringMat.opacity = 0.52;
      } else {
        this.hitLight.intensity = 0;
        ringMat.color.setHex(0x3b82f6);
        ringMat.opacity = 0.72;
      }
    }
  }
}
