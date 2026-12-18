/**
 * Stylized 2nd-Order Spring-Damper Secondary Motion Rig (`secondarySpringPhysics.ts`).
 *
 * Drives real KOG secondary skeleton chains across heroes & costumes with coordinate-frame-invariant,
 * zero-accumulation spring-damper physics:
 *   - Bust / Chest secondary bones (`Bone13` on Rena; `Bone09` on Ara & Elesis)
 *   - Skirt / Coat-Tail 2-link chains (`Bone01..Bone08` on Rena, Ara, Elesis, Aisha, Eve;
 *     `Bone_Lowbody1/2` on Raven)
 *   - Ponytail / Flowing Hair 2-link chains (`Bone09..Bone12` on Rena)
 *
 * Core Engineering Guarantees:
 *   1. ZERO-ACCUMULATION BRACKET: `preMixerRestore()` undoes the exact prior-frame local delta
 *      quaternion BEFORE `AnimationMixer.update(dt)`, then `postMixerStep(dt)` applies the newly
 *      bounded spring-damper swing quaternion. Even on static/unkeyframed bones, unbounded drift
 *      or "Exorcist spin" is mathematically impossible (`||angle|| <= maxAngleRad` for all `t`).
 *   2. COORDINATE-FRAME INVARIANT: Simulates real 3D inertial acceleration in world space and
 *      maps the resulting swing quaternion cleanly into each bone's live local frame — works
 *      identically despite arbitrary 3ds Max Biped bind orientations across heroes.
 *   3. HYPERBOLIC SATURATION & SUB-STEPPING: Semi-implicit Euler at `dt <= 1/120s` with soft
 *      `tanh` saturation delivers weighty, buoyant follow-through and crisp damping without
 *      mesh distortion, clipping, or gelatinous oscillation.
 */
import * as THREE from "three";

export type SecondaryChainKind = "bust" | "skirt" | "hair";

export interface SecondarySpringParams {
  /** Natural angular frequency `omega_n` (rad/s). Higher = snappier bounce. */
  readonly omega: number;
  /** Damping ratio `zeta` (0.24..0.42 = pronounced stylized follow-through + clean settle). */
  readonly zeta: number;
  /** World-space parent acceleration -> spring force coupling gain. */
  readonly inertiaGain: number;
  /** Extra vertical bounce multiplier (emphasizes gravity, footfalls, jumps & landings). */
  readonly verticalWeight: number;
  /** Lateral/horizontal sway multiplier. */
  readonly lateralWeight: number;
  /** Hard hyperbolic saturation ceiling in radians (strictly prevents clipping/distortion). */
  readonly maxAngleRad: number;
  /** Optional micro vertical translation bounce ceiling in local bone units (0 for skirts/hair). */
  readonly maxBounceUnits: number;
  /** Subtle animated chest-rise resonance amplification for idle/showcase life. */
  readonly idleBreathGain: number;
}

export const SECONDARY_SPRING_PRESETS: Record<SecondaryChainKind, SecondarySpringParams> = {
  bust: {
    omega: 16.5, // ~2.6 Hz crisp stylized anime bounce
    zeta: 0.27, // Pronounced buoyant follow-through (~2.5 oscillations) -> clean natural settle
    inertiaGain: 0.048,
    verticalWeight: 1.32,
    lateralWeight: 0.62,
    maxAngleRad: 0.23, // ~13.2° max stylized arc — expressive yet strictly non-clipping!
    maxBounceUnits: 0.72, // <= 0.72cm subtle weighted vertical drop/rebound
    idleBreathGain: 0.34,
  },
  skirt: {
    omega: 12.2,
    zeta: 0.31,
    inertiaGain: 0.062,
    verticalWeight: 0.85,
    lateralWeight: 1.15,
    maxAngleRad: 0.29, // ~16.6° graceful hem swing & trail
    maxBounceUnits: 0,
    idleBreathGain: 0.14,
  },
  hair: {
    omega: 10.8,
    zeta: 0.29,
    inertiaGain: 0.070,
    verticalWeight: 1.05,
    lateralWeight: 1.10,
    maxAngleRad: 0.32, // ~18.3° flowing ponytail follow-through
    maxBounceUnits: 0,
    idleBreathGain: 0.18,
  },
};

interface HeroSecondaryBoneSpec {
  readonly boneName: string;
  readonly kind: SecondaryChainKind;
  readonly scale?: number;
}

const FEMALE_SKIRT_CHAIN: readonly HeroSecondaryBoneSpec[] = [
  { boneName: "Bone01", kind: "skirt", scale: 1.0 },
  { boneName: "Bone02", kind: "skirt", scale: 0.75 },
  { boneName: "Bone03", kind: "skirt", scale: 1.0 },
  { boneName: "Bone04", kind: "skirt", scale: 0.75 },
  { boneName: "Bone05", kind: "skirt", scale: 1.0 },
  { boneName: "Bone06", kind: "skirt", scale: 0.75 },
  { boneName: "Bone07", kind: "skirt", scale: 1.0 },
  { boneName: "Bone08", kind: "skirt", scale: 0.75 },
];

/** Empirically audited KOG secondary skeleton bone map across all playable heroes. */
export const HERO_SECONDARY_BONES: Record<string, readonly HeroSecondaryBoneSpec[]> = {
  rena: [
    { boneName: "Bone13", kind: "bust", scale: 1.08 },
    { boneName: "Bone09", kind: "hair", scale: 1.0 },
    { boneName: "Bone10", kind: "hair", scale: 0.75 },
    { boneName: "Bone11", kind: "hair", scale: 1.0 },
    { boneName: "Bone12", kind: "hair", scale: 0.75 },
    ...FEMALE_SKIRT_CHAIN,
  ],
  ara: [
    { boneName: "Bone09", kind: "bust", scale: 1.05 },
    ...FEMALE_SKIRT_CHAIN,
  ],
  elesis: [
    { boneName: "Bone09", kind: "bust", scale: 1.0 },
    ...FEMALE_SKIRT_CHAIN,
  ],
  aisha: [...FEMALE_SKIRT_CHAIN],
  eve: [...FEMALE_SKIRT_CHAIN],
  raven: [
    { boneName: "Bone_Lowbody1", kind: "skirt", scale: 0.85 },
    { boneName: "Bone_Lowbody2", kind: "skirt", scale: 0.85 },
  ],
};

/**
 * Pure 3D 2nd-Order Under-Damped Harmonic Oscillator with semi-implicit Euler sub-stepping
 * and smooth hyperbolic radial saturation (unit-testable without Three.js scene graph).
 */
export class SpringOscillator3D {
  public readonly pos = new THREE.Vector3();
  public readonly vel = new THREE.Vector3();

  public reset(): void {
    this.pos.set(0, 0, 0);
    this.vel.set(0, 0, 0);
  }

  /**
   * Advances the spring by `dt` seconds under external inertial forcing `force` (units/s²),
   * sub-stepping at `<= 1/120s` for unconditional stability and softly saturating magnitude via `tanh`.
   */
  public step(
    dt: number,
    forceX: number,
    forceY: number,
    forceZ: number,
    omega: number,
    zeta: number,
    maxRadius: number
  ): void {
    const safeDt = Math.max(0, Math.min(0.05, Number.isFinite(dt) ? dt : 0));
    if (safeDt <= 1e-6) return;

    const subSteps = Math.max(1, Math.ceil(safeDt / (1 / 120)));
    const h = safeDt / subSteps;
    const k = omega * omega;
    const c = 2 * zeta * omega;

    for (let s = 0; s < subSteps; s++) {
      const ax = -k * this.pos.x - c * this.vel.x + forceX;
      const ay = -k * this.pos.y - c * this.vel.y + forceY;
      const az = -k * this.pos.z - c * this.vel.z + forceZ;

      this.vel.x += ax * h;
      this.vel.y += ay * h;
      this.vel.z += az * h;

      this.pos.x += this.vel.x * h;
      this.pos.y += this.vel.y * h;
      this.pos.z += this.vel.z * h;
    }

    // Soft hyperbolic radial saturation prevents violent explosions or mesh clipping while keeping elasticity
    const len = this.pos.length();
    if (len > 1e-6 && maxRadius > 0) {
      const sat = maxRadius * Math.tanh(len / maxRadius);
      if (sat < len) {
        const ratio = sat / len;
        this.pos.multiplyScalar(ratio);
        // Gentle velocity bleed near the saturation envelope prevents jitter against the ceiling
        if (len > maxRadius * 0.85) {
          this.vel.multiplyScalar(0.88);
        }
      }
    }
  }
}

interface ActiveSpringNode {
  bone: THREE.Bone;
  kind: SecondaryChainKind;
  params: SecondarySpringParams;
  scale: number;
  osc: SpringOscillator3D;
  /** Exact bone-local forward direction pointing from pivot toward mesh mass (world-projected at step). */
  localDir: THREE.Vector3;
  /** Exact previous frame's applied local quaternion delta (inverted in preMixerRestore!). */
  lastDeltaQuat: THREE.Quaternion;
  /** Exact previous frame's applied local position offset (subtracted in preMixerRestore!). */
  lastDeltaPos: THREE.Vector3;
  hasApplied: boolean;
  /** Previous frame world position & velocity of this bone pivot for real inertial acceleration. */
  prevWorldPos: THREE.Vector3;
  prevWorldVel: THREE.Vector3;
  hasPrevSample: boolean;
}

/**
 * Per-Character Secondary Motion Spring Physics Controller.
 *
 * Usage per frame:
 *   1. `springRig.preMixerRestore();`
 *   2. `mixer.update(dt);`
 *   3. `springRig.postMixerStep(dt, { rootObject, ... });`
 */
export class SecondarySpringPhysicsRig {
  private nodes: ActiveSpringNode[] = [];
  private activeHeroId = "";
  private elapsed = 0;

  // Scratch math objects (zero per-frame heap allocations!)
  private readonly tmpWorldPos = new THREE.Vector3();
  private readonly tmpVel = new THREE.Vector3();
  private readonly tmpAccel = new THREE.Vector3();
  private readonly tmpWorldQuat = new THREE.Quaternion();
  private readonly tmpInvWorldQuat = new THREE.Quaternion();
  private readonly tmpWorldDir = new THREE.Vector3();
  private readonly tmpTargetDir = new THREE.Vector3();
  private readonly tmpWorldSwing = new THREE.Quaternion();
  private readonly tmpLocalDelta = new THREE.Quaternion();
  private readonly tmpInvDelta = new THREE.Quaternion();
  private readonly tmpWorldUp = new THREE.Vector3(0, 1, 0);
  private readonly tmpLocalUp = new THREE.Vector3();

  public attach(sceneRoot: THREE.Object3D, heroId: string): number {
    this.detach();
    this.activeHeroId = (heroId || "").trim().toLowerCase();
    this.elapsed = 0;

    const specs = HERO_SECONDARY_BONES[this.activeHeroId];
    if (!specs || specs.length === 0) return 0;

    const bonesByLower = new Map<string, THREE.Bone>();
    sceneRoot.traverse((obj) => {
      if ((obj as THREE.Bone).isBone) {
        bonesByLower.set(obj.name.toLowerCase(), obj as THREE.Bone);
      }
    });

    sceneRoot.updateMatrixWorld(true);

    for (const spec of specs) {
      const bone = bonesByLower.get(spec.boneName.toLowerCase());
      if (!bone) continue;

      // Determine bone's natural local direction toward its child tip (or local +X in 3ds Max Biped)
      const localDir = new THREE.Vector3(1, 0, 0);
      const childBone = bone.children.find((c) => (c as THREE.Bone).isBone) as THREE.Bone | undefined;
      if (childBone && childBone.position.lengthSq() > 1e-4) {
        localDir.copy(childBone.position).normalize();
      } else if (spec.kind === "bust") {
        // Fallback: orient bust tip vector forward (+Z in hero root space) transformed into bone local space
        bone.getWorldQuaternion(this.tmpWorldQuat);
        localDir.set(0, 0, 1).applyQuaternion(this.tmpWorldQuat.clone().invert()).normalize();
      }

      this.nodes.push({
        bone,
        kind: spec.kind,
        params: SECONDARY_SPRING_PRESETS[spec.kind],
        scale: spec.scale ?? 1.0,
        osc: new SpringOscillator3D(),
        localDir,
        lastDeltaQuat: new THREE.Quaternion(),
        lastDeltaPos: new THREE.Vector3(),
        hasApplied: false,
        prevWorldPos: new THREE.Vector3(),
        prevWorldVel: new THREE.Vector3(),
        hasPrevSample: false,
      });
    }

    return this.nodes.length;
  }

  public getNodeCount(): number {
    return this.nodes.length;
  }

  public getActiveKinds(): SecondaryChainKind[] {
    return Array.from(new Set(this.nodes.map((n) => n.kind)));
  }

  /**
   * MUST be called immediately BEFORE `AnimationMixer.update(dt)`.
   * Cleanly undoes the exact previous-frame spring offset so unkeyframed/static bones NEVER drift!
   */
  public preMixerRestore(): void {
    for (const node of this.nodes) {
      if (!node.hasApplied) continue;
      this.tmpInvDelta.copy(node.lastDeltaQuat).invert();
      node.bone.quaternion.multiply(this.tmpInvDelta).normalize();
      node.bone.position.sub(node.lastDeltaPos);
      node.lastDeltaQuat.identity();
      node.lastDeltaPos.set(0, 0, 0);
      node.hasApplied = false;
    }
  }

  /**
   * Call immediately AFTER `AnimationMixer.update(dt)` (and after root position/yaw updates).
   * Measures real 3D bone inertial acceleration, integrates each 2nd-order spring-damper,
   * and applies the strictly bounded, coordinate-frame-invariant follow-through offset!
   */
  public postMixerStep(
    dt: number,
    rootObject: THREE.Object3D | null,
    options?: {
      /** Optional extra vertical world impulse (e.g., landing impact / jump takeoff). */
      externalAccel?: THREE.Vector3;
      /** Global amplitude scale (1.0 normal). */
      intensity?: number;
    }
  ): void {
    if (this.nodes.length === 0 || !rootObject) return;
    const safeDt = Math.max(1 / 240, Math.min(0.05, Number.isFinite(dt) ? dt : 1 / 60));
    this.elapsed += safeDt;

    // Refresh animated bone world transforms BEFORE measuring real inertial acceleration
    rootObject.updateMatrixWorld(true);

    const intensity = Math.max(0, Math.min(1.5, options?.intensity ?? 1.0));
    const ext = options?.externalAccel;

    for (const node of this.nodes) {
      const { bone, params, scale, osc } = node;
      bone.getWorldPosition(this.tmpWorldPos);
      bone.getWorldQuaternion(this.tmpWorldQuat);

      if (!node.hasPrevSample) {
        node.prevWorldPos.copy(this.tmpWorldPos);
        node.prevWorldVel.set(0, 0, 0);
        node.hasPrevSample = true;
        continue;
      }

      // Compute true world-space velocity & inertial acceleration (with teleport guard!)
      this.tmpVel.subVectors(this.tmpWorldPos, node.prevWorldPos);
      if (this.tmpVel.lengthSq() > 0.64) {
        // Large single-frame teleport / hero switch -> reset smoothly without violent pop!
        node.prevWorldPos.copy(this.tmpWorldPos);
        node.prevWorldVel.set(0, 0, 0);
        osc.reset();
        continue;
      }
      this.tmpVel.divideScalar(safeDt);

      // Inertial force opposes parent acceleration: F_inertia = -a_parent
      this.tmpAccel.subVectors(this.tmpVel, node.prevWorldVel).divideScalar(safeDt);
      node.prevWorldPos.copy(this.tmpWorldPos);
      // Light low-pass filter on measured velocity removes micro-quantization jitter from 30Hz KAC keyframes
      node.prevWorldVel.lerp(this.tmpVel, Math.min(1, safeDt * 34));

      // Clamp measured acceleration to realistic peak (<= 48 m/s² ≈ 5G) so motion stays stylized, never chaotic
      const accLen = this.tmpAccel.length();
      if (accLen > 48) {
        this.tmpAccel.multiplyScalar(48 / accLen);
      }

      // Apply external impulse (e.g., landing bounce) + subtle rhythmic breathing cadence for alive idle feel
      const breathAccelY =
        Math.sin(this.elapsed * 3.1) * params.idleBreathGain * (node.kind === "bust" ? 1.8 : 0.9);

      const gain = params.inertiaGain * scale * intensity * params.omega * params.omega;
      const fx = (-this.tmpAccel.x + (ext?.x ?? 0)) * gain * params.lateralWeight;
      const fy = (-this.tmpAccel.y + (ext?.y ?? 0) + breathAccelY) * gain * params.verticalWeight;
      const fz = (-this.tmpAccel.z + (ext?.z ?? 0)) * gain * params.lateralWeight;

      const maxRad = params.maxAngleRad * scale;
      osc.step(safeDt, fx, fy, fz, params.omega, params.zeta, maxRad);

      // Convert bounded world-space angular displacement vector `osc.pos` into a coordinate-frame-invariant
      // swing rotation rotating `worldDir` toward `normalize(worldDir + osc.pos)`!
      this.tmpWorldDir.copy(node.localDir).applyQuaternion(this.tmpWorldQuat).normalize();
      this.tmpTargetDir.copy(this.tmpWorldDir).add(osc.pos).normalize();

      this.tmpWorldSwing.setFromUnitVectors(this.tmpWorldDir, this.tmpTargetDir);
      // Enforce strict hard ceiling on swing angle (belt-and-suspenders anti-clipping safety!)
      const dotW = Math.max(-1, Math.min(1, this.tmpWorldSwing.w));
      const angle = 2 * Math.acos(Math.abs(dotW));
      if (angle > maxRad && angle > 1e-5) {
        const s = maxRad / angle;
        this.tmpWorldSwing.slerpQuaternions(new THREE.Quaternion(), this.tmpWorldSwing, s);
      }

      // Transform world swing quaternion into bone's exact local space: q_local = q_world^-1 * q_swing * q_world
      this.tmpInvWorldQuat.copy(this.tmpWorldQuat).invert();
      this.tmpLocalDelta
        .copy(this.tmpInvWorldQuat)
        .multiply(this.tmpWorldSwing)
        .multiply(this.tmpWorldQuat)
        .normalize();

      bone.quaternion.multiply(this.tmpLocalDelta).normalize();
      node.lastDeltaQuat.copy(this.tmpLocalDelta);

      // Subtle weighted vertical rebound translation for bust bones (strictly clamped to <= maxBounceUnits cm!)
      if (params.maxBounceUnits > 0 && maxRad > 1e-4) {
        const normY = Math.max(-1, Math.min(1, osc.pos.y / maxRad));
        const bounceUnits = normY * params.maxBounceUnits * scale;
        this.tmpLocalUp.copy(this.tmpWorldUp).applyQuaternion(this.tmpInvWorldQuat).normalize();
        node.lastDeltaPos.copy(this.tmpLocalUp).multiplyScalar(bounceUnits);
        bone.position.add(node.lastDeltaPos);
      } else {
        node.lastDeltaPos.set(0, 0, 0);
      }

      node.hasApplied = true;
    }

    rootObject.updateMatrixWorld(true);
  }

  public detach(): void {
    this.preMixerRestore();
    this.nodes = [];
    this.activeHeroId = "";
  }
}
