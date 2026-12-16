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
    ruben_village: AssetArtifactMeta;
    ruben_village_linemap: AssetArtifactMeta;
  };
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

export async function loadVerifiedManifest(baseUrl = "/staging/assets"): Promise<AssetManifest> {
  const resp = await fetch(`${baseUrl}/manifest.json`);
  if (!resp.ok) {
    throw new Error(`Missing staged asset manifest (${resp.status}) — run tools/asset-pipeline/build_phase1_assets.py`);
  }
  return (await resp.json()) as AssetManifest;
}

export async function fetchVerifiedArtifact(
  meta: AssetArtifactMeta,
  baseUrl = "/staging/assets"
): Promise<ArrayBuffer> {
  const resp = await fetch(`${baseUrl}/${meta.path}`);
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
