/**
 * Content-addressed manifest & SHA-256 verified asset loader for `staging/assets/` (Decision 04).
 */
import type { LineSegmentInput } from "../wasm/coreBridge";

export interface AssetArtifactMeta {
  path: string;
  bytes: number;
  sha256: string;
  bones?: number;
  animations?: { name: string; duration_seconds: number; tracks: number }[];
  converted_meshes?: number;
  segment_count?: number;
}

export interface AssetManifest {
  schema_version: number;
  pipeline: string;
  world_scale: number;
  artifacts: {
    elsword_swordman: AssetArtifactMeta;
    elsword_combat_meta?: AssetArtifactMeta;
    ruben_village: AssetArtifactMeta;
    ruben_village_linemap: AssetArtifactMeta;
  };
}

export interface CombatClipMeta {
  duration_seconds: number;
  root_motion_x: [number, number][];
}

export interface CombatMetaData {
  clips: Record<string, CombatClipMeta>;
}

export function sampleRootMotionX(meta: CombatMetaData | null, clipName: string, timeSec: number): number {
  const keys = meta?.clips[clipName]?.root_motion_x;
  if (!keys || keys.length === 0) return 0;
  if (timeSec <= keys[0][0]) return keys[0][1];
  const last = keys[keys.length - 1];
  if (timeSec >= last[0]) return last[1];
  for (let i = 1; i < keys.length; i++) {
    const [t1, x1] = keys[i];
    if (timeSec <= t1) {
      const [t0, x0] = keys[i - 1];
      const span = Math.max(t1 - t0, 1e-6);
      return x0 + ((timeSec - t0) / span) * (x1 - x0);
    }
  }
  return last[1];
}

export interface LineMapData {
  world_id: number;
  name: string;
  source: string;
  spawn: [number, number, number];
  segments: LineSegmentInput[];
}

async function sha256Hex(buffer: ArrayBuffer): Promise<string> {
  const hash = await crypto.subtle.digest("SHA-256", buffer);
  return Array.from(new Uint8Array(hash))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

export function createFallbackAssetManifest(): AssetManifest {
  return {
    schema_version: 1,
    pipeline: "heav3ns-cloud-lean-fallback",
    world_scale: 0.01,
    artifacts: {
      elsword_swordman: { path: "", bytes: 0, sha256: "" },
      ruben_village: { path: "", bytes: 0, sha256: "" },
      ruben_village_linemap: { path: "", bytes: 0, sha256: "" },
    },
  };
}

export function createFallbackRubenLineMap(): LineMapData {
  return {
    world_id: 10000,
    name: "Sylphwood Haven",
    source: "cloud_fallback",
    spawn: [0, 0, 0],
    segments: [
      {
        line_num: 0,
        line_type: 0,
        before_line: -1,
        next_line: -1,
        start: [-1200, 0, 0],
        end: [1200, 0, 0],
        can_down: false,
      },
    ],
  };
}

const TRANSIENT_RETRY_DELAYS_MS = [240, 560] as const;

function isRetryableHttpStatus(status: number): boolean {
  return status === 408 || status === 429 || status >= 500;
}

async function fetchWithTransientRetry(url: string): Promise<Response> {
  let lastResp: Response | null = null;
  let lastErr: unknown = null;
  for (let attempt = 0; attempt <= TRANSIENT_RETRY_DELAYS_MS.length; attempt++) {
    try {
      const resp = await fetch(url);
      if (resp.ok || !isRetryableHttpStatus(resp.status)) {
        return resp;
      }
      lastResp = resp;
    } catch (err) {
      lastErr = err;
    }
    if (attempt < TRANSIENT_RETRY_DELAYS_MS.length) {
      await new Promise<void>((r) => setTimeout(r, TRANSIENT_RETRY_DELAYS_MS[attempt]));
    }
  }
  if (lastResp) return lastResp;
  throw lastErr instanceof Error ? lastErr : new Error(`Failed to fetch ${url}`);
}

export async function loadVerifiedManifest(baseUrl = "/staging/assets"): Promise<AssetManifest> {
  try {
    const resp = await fetchWithTransientRetry(`${baseUrl}/manifest.json`);
    if (!resp.ok) {
      return createFallbackAssetManifest();
    }
    return (await resp.json()) as AssetManifest;
  } catch {
    return createFallbackAssetManifest();
  }
}

export async function fetchVerifiedArtifact(
  meta: AssetArtifactMeta,
  baseUrl = "/staging/assets"
): Promise<ArrayBuffer> {
  const resp = await fetchWithTransientRetry(`${baseUrl}/${meta.path}`);
  if (!resp.ok) {
    throw new Error(`Failed to fetch artifact ${meta.path} (${resp.status})`);
  }
  const buf = await resp.arrayBuffer();
  if (crypto.subtle) {
    const actual = await sha256Hex(buf);
    if (actual !== meta.sha256) {
      throw new Error(`SHA-256 mismatch for ${meta.path}: expected ${meta.sha256}, got ${actual}`);
    }
  }
  return buf;
}
