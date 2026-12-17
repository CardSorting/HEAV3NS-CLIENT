/**
 * Persistent Bone-Attached Buff Controllers (`EffectSet` with `TRACE_MATRIX = TRUE`).
 *
 * Isolates long-lived skeleton-parented weapon auras (currently `EffectSet_ARMAGEDON_BLADE`
 * on `Dummy1_Rhand`, cleanly extensible to `Phantom Sword`, `Sword Enchant`, etc.).
 */
import * as THREE from "three";
import type { PlayerPose } from "../wasm/coreBridge.ts";
import { resolveKogTemplet } from "./kogCurves.ts";
import type { FxManifest } from "./types.ts";

export interface MeshCloneResult {
  obj: THREE.Object3D;
  mats: THREE.MeshBasicMaterial[];
  animations: THREE.AnimationClip[];
}

export interface PersistentBuffController {
  readonly id: string;
  readonly isActive: boolean;
  mount(bone: THREE.Object3D, cloneFn: (key: string) => MeshCloneResult | null): void;
  update(dt: number, pose: PlayerPose, manifest: FxManifest | null): void;
}

export class PersistentArmageddonBladeController implements PersistentBuffController {
  readonly id = "EffectSet_ARMAGEDON_BLADE";

  private bone: THREE.Object3D | null = null;
  private anchor: THREE.Group | null = null;
  private mixer: THREE.AnimationMixer | null = null;
  private mats: THREE.MeshBasicMaterial[] = [];
  private active = false;
  private remainingSecs = 0;

  dispose(): void {
    if (this.mixer) {
      this.mixer.stopAllAction();
      this.mixer.uncacheRoot(this.mixer.getRoot());
      this.mixer = null;
    }
    if (this.anchor) {
      this.anchor.removeFromParent();
      this.anchor = null;
    }
    for (const m of this.mats) {
      m.dispose();
    }
    this.mats = [];
    this.bone = null;
    this.active = false;
    this.remainingSecs = 0;
  }

  get isActive(): boolean {
    return this.active;
  }

  /**
   * Mounts `ArmageddonBlade.X` directly onto `Dummy1_Rhand` with literal identity transform
   * (0,0,0) pos / (0,0,0) rot / (1,1,1) scale — zero rotation hacks!
   */
  mount(bone: THREE.Object3D, cloneFn: (key: string) => MeshCloneResult | null): void {
    if (this.anchor && this.bone !== bone) {
      this.dispose();
    }
    this.bone = bone;
    if (this.anchor) return;
    const built = cloneFn("armageddon_blade");
    if (!built) return;

    const anchor = new THREE.Group();
    anchor.name = this.id;
    anchor.visible = false;
    anchor.add(built.obj);
    bone.add(anchor);

    let mixer: THREE.AnimationMixer | null = null;
    if (built.animations.length > 0) {
      mixer = new THREE.AnimationMixer(built.obj);
      const act = mixer.clipAction(built.animations[0]);
      // GameMajorXMeshPlayer.txt:2789: AniName = "Normal", XAP_LOOP, PlayCount = 999999
      act.setLoop(THREE.LoopRepeat, Infinity);
      act.play();
      mixer.update(0);
    }

    this.anchor = anchor;
    this.mixer = mixer;
    this.mats = built.mats;
  }

  update(dt: number, pose: PlayerPose, manifest: FxManifest | null): void {
    this.remainingSecs = pose.armageddon_secs;
    const anchor = this.anchor;
    if (!anchor) return;

    const buffActive = pose.armageddon_secs > 0;
    const castingArmageddon = pose.anim_clip === "SP3a_ArmageddonBlade" && !pose.anim_loop;

    if (!buffActive) {
      anchor.visible = false;
      this.active = false;
      return;
    }

    // During cast: stay invisible until 0.31s (Elsword_Armageddon_Blade1.ogg), then forge out 0.31s..0.975s
    if (castingArmageddon && pose.anim_time < 0.31) {
      anchor.visible = false;
      return;
    }

    anchor.visible = true;
    this.active = true;
    this.mixer?.update(dt);

    let lengthScale = 1.0;
    let alphaScale = 1.0;
    if (castingArmageddon && pose.anim_time < 0.975) {
      const u = Math.max(0, Math.min(1, (pose.anim_time - 0.31) / (0.975 - 0.31)));
      lengthScale = 0.08 + 0.92 * (1 - Math.pow(1 - u, 2.5));
      alphaScale = 0.4 + 0.6 * u;
    } else if (!castingArmageddon && pose.armageddon_secs < 0.4) {
      const u = Math.max(0, pose.armageddon_secs / 0.4);
      lengthScale = u;
      alphaScale = u;
    }

    const pulse = 1.0 + 0.03 * Math.sin(performance.now() * 0.014);
    anchor.scale.set(pulse, pulse, lengthScale * pulse);

    const tmpl = resolveKogTemplet(manifest, "ArmagedonBlade", pose.awakened_secs > 0, "ArmagedonBladeHyper");
    const col = tmpl?.initial_color ?? (pose.awakened_secs > 0 ? [1, 0.3, 0.3, 0.9] : [1, 1, 1, 0.8]);
    for (const m of this.mats) {
      m.color.setRGB(col[0], col[1], col[2]);
      m.opacity = col[3] * alphaScale;
    }
  }

  getDiagnosticState(manifest: FxManifest | null): {
    attachedBone: string | null;
    visible: boolean;
    remainingSecs: number;
    worldTip: [number, number, number] | null;
  } {
    let worldTip: [number, number, number] | null = null;
    if (this.bone && this.anchor && this.anchor.visible) {
      this.bone.updateWorldMatrix(true, false);
      const tipPt = manifest?.slash_trace?.armageddon_start ?? [0, 0, 633.3];
      const v = new THREE.Vector3(tipPt[0], tipPt[1], tipPt[2]);
      this.bone.localToWorld(v);
      worldTip = [v.x, v.y, v.z];
    }
    return {
      attachedBone: this.bone?.name ?? null,
      visible: Boolean(this.anchor?.visible),
      remainingSecs: this.remainingSecs,
      worldTip,
    };
  }
}
