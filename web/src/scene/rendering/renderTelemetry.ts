/**
 * Zero-Allocation Rolling Frame Telemetry & Shader Diagnostics Tracker (`renderTelemetry.ts`).
 *
 * Records a fixed 120-frame circular window of frame times (`Float32Array`) alongside
 * live `THREE.WebGLRenderer.info` counters, quality tier state, world batching reduction,
 * and non-silent WebGL shader compilation errors.
 */
import * as THREE from "three";
import type {
  AdaptiveResolutionSnapshot,
  RenderQualityProfile,
  WebGLDeviceCaps,
} from "./qualityProfile";

export interface WorldBuildStats {
  rawMeshCount: number;
  finalMeshCount: number;
  batchedSourceMeshes: number;
  batchedOutputMeshes: number;
  filteredDummyMeshes: number;
  npcMeshesUpgraded: number;
  waterMeshesConfigured: number;
}

export interface ShaderErrorRecord {
  timestamp: number;
  stage: string;
  message: string;
}

export interface RenderTelemetrySnapshot {
  qualityTier: RenderQualityProfile["tier"];
  dpr: number;
  canvasSize: [number, number];
  webgl: Pick<WebGLDeviceCaps, "isWebGL2" | "version" | "unmaskedRenderer" | "maxTextureSize" | "precision">;
  render: {
    calls: number;
    triangles: number;
    lines: number;
    points: number;
  };
  memory: {
    geometries: number;
    textures: number;
    programs: number;
  };
  frameTiming: {
    samples: number;
    avgMs: number;
    p95Ms: number;
    maxMs: number;
    fps: number;
  };
  shadow: {
    mapSize: number;
    texelSizeMeters: number;
    texelSnapping: boolean;
  };
  world: WorldBuildStats | null;
  activeFxCount: number;
  maxActiveFx: number;
  adaptiveResolution: {
    enabled: boolean;
    dprScale: number;
    scaleStepsDown: number;
    scaleStepsUp: number;
  };
  contextLost: boolean;
  contextLostCount: number;
  shaderErrorCount: number;
  shaderErrors: ShaderErrorRecord[];
}

const FRAME_WINDOW = 120;

export class RenderTelemetryTracker {
  private readonly frameTimes = new Float32Array(FRAME_WINDOW);
  private readonly sortedScratch = new Float32Array(FRAME_WINDOW);
  private writeIdx = 0;
  private sampleCount = 0;
  private readonly shaderErrors: ShaderErrorRecord[] = [];
  private worldStats: WorldBuildStats | null = null;

  /** Hooks Three.js WebGLRenderer shader compilation diagnostics so shader errors are never silent. */
  attachShaderDiagnostics(renderer: THREE.WebGLRenderer): void {
    renderer.debug.checkShaderErrors = true;
    renderer.debug.onShaderError = (_gl, _program, glVertexShader, glFragmentShader) => {
      const gl = renderer.getContext();
      const vLog = glVertexShader ? gl.getShaderInfoLog(glVertexShader) : "";
      const fLog = glFragmentShader ? gl.getShaderInfoLog(glFragmentShader) : "";
      const msg = [vLog?.trim(), fLog?.trim()].filter(Boolean).join(" | ") || "WebGL shader compile/link failure";
      this.recordShaderError("webgl-compile", msg);
      console.error("[HEAV3NS-SHADER-ERROR]", msg);
    };
  }

  recordShaderError(stage: string, message: string): void {
    if (this.shaderErrors.length >= 32) {
      this.shaderErrors.shift();
    }
    this.shaderErrors.push({ timestamp: Date.now(), stage, message });
  }

  recordWorldStats(stats: WorldBuildStats): void {
    this.worldStats = stats;
  }

  recordFrameDeltaMs(ms: number): void {
    // Ignore invalid values and tab-resume outlier spikes (>250ms) so backgrounding never poisons p95/DPR governor
    if (!Number.isFinite(ms) || ms <= 0 || ms > 250) return;
    this.frameTimes[this.writeIdx] = ms;
    this.writeIdx = (this.writeIdx + 1) % FRAME_WINDOW;
    if (this.sampleCount < FRAME_WINDOW) {
      this.sampleCount += 1;
    }
  }

  getShaderErrorCount(): number {
    return this.shaderErrors.length;
  }

  getSampleCount(): number {
    return this.sampleCount;
  }

  getP95FrameMs(): number {
    const n = this.sampleCount;
    if (n === 0) return 16.67;
    for (let i = 0; i < n; i++) {
      this.sortedScratch[i] = this.frameTimes[i];
    }
    const slice = this.sortedScratch.subarray(0, n);
    slice.sort();
    return slice[Math.min(n - 1, Math.floor(n * 0.95))];
  }

  getSnapshot(
    renderer: THREE.WebGLRenderer,
    caps: WebGLDeviceCaps,
    profile: RenderQualityProfile,
    shadowTexelSizeMeters: number,
    activeFxCount: number,
    extras?: {
      adaptiveResolution?: AdaptiveResolutionSnapshot;
      contextLost?: boolean;
      contextLostCount?: number;
    }
  ): RenderTelemetrySnapshot {
    const n = this.sampleCount;
    let sum = 0;
    let maxMs = 0;
    for (let i = 0; i < n; i++) {
      const v = this.frameTimes[i];
      this.sortedScratch[i] = v;
      sum += v;
      if (v > maxMs) maxMs = v;
    }
    const slice = this.sortedScratch.subarray(0, n);
    slice.sort();
    const avgMs = n > 0 ? sum / n : 16.67;
    const p95Ms = n > 0 ? slice[Math.min(n - 1, Math.floor(n * 0.95))] : 16.67;
    const ar = extras?.adaptiveResolution;

    return {
      qualityTier: profile.tier,
      dpr: renderer.getPixelRatio(),
      canvasSize: [renderer.domElement.width, renderer.domElement.height],
      webgl: {
        isWebGL2: caps.isWebGL2,
        version: caps.version,
        unmaskedRenderer: caps.unmaskedRenderer,
        maxTextureSize: caps.maxTextureSize,
        precision: caps.precision,
      },
      render: {
        calls: renderer.info.render.calls,
        triangles: renderer.info.render.triangles,
        lines: renderer.info.render.lines,
        points: renderer.info.render.points,
      },
      memory: {
        geometries: renderer.info.memory.geometries,
        textures: renderer.info.memory.textures,
        programs: renderer.info.programs?.length ?? 0,
      },
      frameTiming: {
        samples: n,
        avgMs: Number(avgMs.toFixed(2)),
        p95Ms: Number(p95Ms.toFixed(2)),
        maxMs: Number(maxMs.toFixed(2)),
        fps: avgMs > 0 ? Math.round(1000 / avgMs) : 0,
      },
      shadow: {
        mapSize: profile.shadowMapSize,
        texelSizeMeters: Number(shadowTexelSizeMeters.toFixed(5)),
        texelSnapping: true,
      },
      world: this.worldStats,
      activeFxCount,
      maxActiveFx: profile.maxActiveFx,
      adaptiveResolution: {
        enabled: ar?.enabled ?? true,
        dprScale: ar?.dprScale ?? 1.0,
        scaleStepsDown: ar?.scaleStepsDown ?? 0,
        scaleStepsUp: ar?.scaleStepsUp ?? 0,
      },
      contextLost: extras?.contextLost ?? false,
      contextLostCount: extras?.contextLostCount ?? 0,
      shaderErrorCount: this.shaderErrors.length,
      shaderErrors: [...this.shaderErrors],
    };
  }
}
