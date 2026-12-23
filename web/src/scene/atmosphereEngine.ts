/**
 * Painted Sky Dome, Time-of-Day, Weather & Per-Biome Particle Engine (`atmosphereEngine.ts`).
 *
 * Transforms the existing 3D towns and sanctuaries into unmistakably original
 * **HEAV3NS** vistas WITHOUT modifying any town mesh geometry:
 *   - 5 curated **Time-of-Day / Mood Presets** (`dawn`, `daylight`, `golden`,
 *     `starlight`, `aurora`) backed by bespoke painted panoramic WebP sky domes
 *     (`/sky/sky_*.webp`), matched fog, hemisphere/key/rim light palettes.
 *   - 6 curated **Weather / Particle Presets** (`clear`, `blossom`, `rain`,
 *     `snow`, `embers`, `mist`) rendered with a lightweight recycled `THREE.Points`
 *     system (zero per-frame allocations).
 *   - Persisted user overrides (`heav3ns_atmosphere_v1`) with `auto` per-biome defaults.
 */
import * as THREE from "three";
import { resolveCdnAssetUrl } from "../net/cdnAssetUrl.ts";
import { getWorldDisplayIdentity } from "../branding/brandIdentity.ts";

export type AtmospherePresetId = "dawn" | "daylight" | "golden" | "starlight" | "aurora";
export type AtmosphereChoice = "auto" | AtmospherePresetId;
export type WeatherMode = "clear" | "blossom" | "rain" | "snow" | "embers" | "mist";
export type WeatherChoice = "auto" | WeatherMode;

export interface AtmospherePresetSpec {
  id: AtmospherePresetId;
  label: string;
  icon: string;
  skyUrl: string | null;
  backgroundHex: string;
  fogHex: string;
  fogNear: number;
  fogFar: number;
  hemiSkyHex: string;
  hemiGroundHex: string;
  hemiIntensity: number;
  dirHex: string;
  dirIntensity: number;
  rimHex: string;
  rimIntensity: number;
  skyTintHex: string;
}

export interface WeatherParticleSpec {
  id: WeatherMode;
  label: string;
  icon: string;
  count: number;
  colorHex: string;
  size: number;
  opacity: number;
  velocityY: number;
  driftX: number;
  driftZ: number;
  spreadX: number;
  spreadY: number;
  spreadZ: number;
  swayAmp: number;
  swayFreq: number;
}

export const ATMOSPHERE_PRESETS: Readonly<Record<AtmospherePresetId, AtmospherePresetSpec>> = Object.freeze({
  dawn: {
    id: "dawn",
    label: "Dawn",
    icon: "🌅",
    skyUrl: "/sky/sky_dawn.webp",
    backgroundHex: "#1d2748",
    fogHex: "#c99ab5",
    fogNear: 55,
    fogFar: 260,
    hemiSkyHex: "#ffd7e8",
    hemiGroundHex: "#49567d",
    hemiIntensity: 1.05,
    dirHex: "#ffe0c2",
    dirIntensity: 1.25,
    rimHex: "#93c5fd",
    rimIntensity: 0.72,
    skyTintHex: "#fff2f8",
  },
  daylight: {
    id: "daylight",
    label: "Daylight",
    icon: "☀️",
    skyUrl: "/sky/sky_dawn.webp",
    backgroundHex: "#3868b0",
    fogHex: "#b8d5f5",
    fogNear: 68,
    fogFar: 300,
    hemiSkyHex: "#e6f2ff",
    hemiGroundHex: "#5d6a7a",
    hemiIntensity: 1.18,
    dirHex: "#fff6e5",
    dirIntensity: 1.45,
    rimHex: "#bae6fd",
    rimIntensity: 0.65,
    skyTintHex: "#d8eeff",
  },
  golden: {
    id: "golden",
    label: "Golden Hour",
    icon: "🌇",
    skyUrl: "/sky/sky_golden.webp",
    backgroundHex: "#3d234a",
    fogHex: "#d49272",
    fogNear: 48,
    fogFar: 245,
    hemiSkyHex: "#ffd8a8",
    hemiGroundHex: "#4c3556",
    hemiIntensity: 1.02,
    dirHex: "#ffc582",
    dirIntensity: 1.42,
    rimHex: "#f472b6",
    rimIntensity: 0.78,
    skyTintHex: "#ffeedc",
  },
  starlight: {
    id: "starlight",
    label: "Starlight",
    icon: "🌙",
    skyUrl: "/sky/sky_starlight.webp",
    backgroundHex: "#081229",
    fogHex: "#17254a",
    fogNear: 42,
    fogFar: 225,
    hemiSkyHex: "#8cb4f5",
    hemiGroundHex: "#1f2442",
    hemiIntensity: 0.88,
    dirHex: "#c7dcff",
    dirIntensity: 1.08,
    rimHex: "#38bdf8",
    rimIntensity: 0.88,
    skyTintHex: "#e5efff",
  },
  aurora: {
    id: "aurora",
    label: "Aurora",
    icon: "🌌",
    skyUrl: "/sky/sky_aurora.webp",
    backgroundHex: "#071a2d",
    fogHex: "#143852",
    fogNear: 44,
    fogFar: 235,
    hemiSkyHex: "#7ee8fa",
    hemiGroundHex: "#1d2c4a",
    hemiIntensity: 0.94,
    dirHex: "#b8f2e6",
    dirIntensity: 1.12,
    rimHex: "#a78bfa",
    rimIntensity: 0.9,
    skyTintHex: "#ecfeff",
  },
});

export const WEATHER_SPECS: Readonly<Record<WeatherMode, WeatherParticleSpec>> = Object.freeze({
  clear: {
    id: "clear",
    label: "Clear",
    icon: "✨",
    count: 64,
    colorHex: "#fef08a",
    size: 0.11,
    opacity: 0.52,
    velocityY: 0.16,
    driftX: 0.12,
    driftZ: 0.04,
    spreadX: 38,
    spreadY: 14,
    spreadZ: 24,
    swayAmp: 0.35,
    swayFreq: 0.8,
  },
  blossom: {
    id: "blossom",
    label: "Blossoms",
    icon: "🌸",
    count: 140,
    colorHex: "#f9a8d4",
    size: 0.18,
    opacity: 0.82,
    velocityY: -0.78,
    driftX: 0.95,
    driftZ: 0.25,
    spreadX: 44,
    spreadY: 18,
    spreadZ: 28,
    swayAmp: 0.65,
    swayFreq: 1.15,
  },
  rain: {
    id: "rain",
    label: "Rain",
    icon: "🌧️",
    count: 340,
    colorHex: "#bae6fd",
    size: 0.13,
    opacity: 0.68,
    velocityY: -10.5,
    driftX: -1.1,
    driftZ: 0.2,
    spreadX: 42,
    spreadY: 22,
    spreadZ: 26,
    swayAmp: 0.05,
    swayFreq: 1.0,
  },
  snow: {
    id: "snow",
    label: "Snow",
    icon: "❄️",
    count: 220,
    colorHex: "#f0f9ff",
    size: 0.16,
    opacity: 0.86,
    velocityY: -1.15,
    driftX: 0.42,
    driftZ: 0.18,
    spreadX: 44,
    spreadY: 20,
    spreadZ: 28,
    swayAmp: 0.55,
    swayFreq: 0.72,
  },
  embers: {
    id: "embers",
    label: "Embers",
    icon: "🔥",
    count: 120,
    colorHex: "#fdba74",
    size: 0.14,
    opacity: 0.88,
    velocityY: 0.92,
    driftX: 0.48,
    driftZ: 0.15,
    spreadX: 40,
    spreadY: 16,
    spreadZ: 24,
    swayAmp: 0.55,
    swayFreq: 1.4,
  },
  mist: {
    id: "mist",
    label: "Sea Mist",
    icon: "🌫️",
    count: 130,
    colorHex: "#cbd5e1",
    size: 0.26,
    opacity: 0.44,
    velocityY: 0.08,
    driftX: 0.65,
    driftZ: 0.12,
    spreadX: 48,
    spreadY: 10,
    spreadZ: 28,
    swayAmp: 0.4,
    swayFreq: 0.5,
  },
});

export const ATMOSPHERE_CHOICES: readonly AtmosphereChoice[] = Object.freeze([
  "auto",
  "dawn",
  "daylight",
  "golden",
  "starlight",
  "aurora",
]);

export const WEATHER_CHOICES: readonly WeatherChoice[] = Object.freeze([
  "auto",
  "clear",
  "blossom",
  "rain",
  "snow",
  "embers",
  "mist",
]);

export interface AtmospherePrefs {
  timeChoice: AtmosphereChoice;
  weatherChoice: WeatherChoice;
  skyDomeEnabled: boolean;
}

const STORAGE_KEY = "heav3ns_atmosphere_v1";

export function resolveAtmosphereForZone(
  zoneSlug: string,
  choice: AtmosphereChoice
): AtmospherePresetId {
  if (choice !== "auto") return choice;
  return getWorldDisplayIdentity(zoneSlug)?.defaultAtmosphere ?? "golden";
}

export function resolveWeatherForZone(
  zoneSlug: string,
  choice: WeatherChoice
): WeatherMode {
  if (choice !== "auto") return choice;
  return getWorldDisplayIdentity(zoneSlug)?.defaultWeather ?? "blossom";
}

export function getPostcardForZone(zoneSlug: string): string {
  return getWorldDisplayIdentity(zoneSlug)?.postcardUrl ?? "/splash/splash-keyart-sky.webp";
}

export class AtmosphereEngine {
  private prefs: AtmospherePrefs = {
    timeChoice: "auto",
    weatherChoice: "auto",
    skyDomeEnabled: true,
  };
  private activeZone = "ruben_village";
  private activePreset: AtmospherePresetId = "daylight";
  private activeWeather: WeatherMode = "blossom";
  private elapsed = 0;

  private scene: THREE.Scene | null = null;
  private skyMesh: THREE.Mesh | null = null;
  private skyMat: THREE.MeshBasicMaterial | null = null;
  private readonly texCache = new Map<string, THREE.Texture>();
  private readonly texLoader = new THREE.TextureLoader();

  private particlePoints: THREE.Points | null = null;
  private particleGeom: THREE.BufferGeometry | null = null;
  private particleMat: THREE.PointsMaterial | null = null;
  private particleOffsets: Float32Array | null = null;

  private hemiLight: THREE.HemisphereLight | null = null;
  private dirLight: THREE.DirectionalLight | null = null;
  private rimLight: THREE.DirectionalLight | null = null;
  private gradeEl: HTMLElement | null = null;
  private enabledFlag = true;

  constructor(loadPrefs = true) {
    if (loadPrefs) this.hydratePrefs();
  }

  public getPrefs(): AtmospherePrefs {
    return { ...this.prefs };
  }

  public getActivePreset(): AtmospherePresetId {
    return this.activePreset;
  }

  public getActiveWeather(): WeatherMode {
    return this.activeWeather;
  }

  public getActiveZone(): string {
    return this.activeZone;
  }

  public setTimeChoice(choice: AtmosphereChoice): AtmospherePresetId {
    this.prefs.timeChoice = choice;
    this.persistPrefs();
    return this.refreshActive();
  }

  public setWeatherChoice(choice: WeatherChoice): WeatherMode {
    this.prefs.weatherChoice = choice;
    this.persistPrefs();
    this.refreshActive();
    return this.activeWeather;
  }

  public setSkyDomeEnabled(enabled: boolean): void {
    this.prefs.skyDomeEnabled = Boolean(enabled);
    if (this.skyMesh) this.skyMesh.visible = this.prefs.skyDomeEnabled;
    this.persistPrefs();
  }

  public setZone(zoneSlug: string): { preset: AtmospherePresetId; weather: WeatherMode } {
    this.activeZone = zoneSlug || "ruben_village";
    this.refreshActive();
    return { preset: this.activePreset, weather: this.activeWeather };
  }

  public attachScene(
    scene: THREE.Scene,
    lights?: {
      hemi?: THREE.HemisphereLight | null;
      dir?: THREE.DirectionalLight | null;
      rim?: THREE.DirectionalLight | null;
    }
  ): void {
    this.scene = scene;
    this.hemiLight = lights?.hemi ?? null;
    this.dirLight = lights?.dir ?? null;
    this.rimLight = lights?.rim ?? null;

    if (!this.skyMesh) {
      const geo = new THREE.SphereGeometry(220, 36, 20);
      const mat = new THREE.MeshBasicMaterial({
        color: new THREE.Color("#ffffff"),
        side: THREE.BackSide,
        depthWrite: false,
        fog: false,
        transparent: true,
        opacity: 0.92,
      });
      const mesh = new THREE.Mesh(geo, mat);
      mesh.name = "heav3ns_sky_dome";
      mesh.renderOrder = -100;
      mesh.frustumCulled = false;
      mesh.visible = this.prefs.skyDomeEnabled;
      this.skyMesh = mesh;
      this.skyMat = mat;
    }
    scene.add(this.skyMesh);
    this.refreshActive();
  }

  public attachGradeElement(el: HTMLElement | null): void {
    this.gradeEl = el;
    this.syncGradeElement();
  }

  private syncGradeElement(): void {
    if (!this.gradeEl) return;
    if (!this.enabledFlag) {
      this.gradeEl.setAttribute("data-grade", "off");
    } else {
      this.gradeEl.setAttribute("data-grade", this.activePreset);
    }
  }

  public setEnabled(enabled: boolean): void {
    this.enabledFlag = Boolean(enabled);
    if (this.skyMesh) this.skyMesh.visible = enabled && this.prefs.skyDomeEnabled;
    if (this.particlePoints) this.particlePoints.visible = enabled;
    this.syncGradeElement();
  }

  public update(dt: number, anchor?: THREE.Vector3): void {
    const safeDt = Math.max(0, Math.min(0.05, Number.isFinite(dt) ? dt : 0));
    this.elapsed += safeDt;

    if (this.skyMesh) {
      if (anchor) {
        this.skyMesh.position.set(anchor.x, anchor.y * 0.15, anchor.z);
      }
      this.skyMesh.rotation.y += safeDt * 0.008;
    }

    if (!this.particlePoints || !this.particleGeom || !this.particleOffsets) return;
    const spec = WEATHER_SPECS[this.activeWeather];
    const posAttr = this.particleGeom.getAttribute("position") as THREE.BufferAttribute;
    const arr = posAttr.array as Float32Array;
    const cx = anchor?.x ?? 0;
    const cy = anchor?.y ?? 0;
    const cz = anchor?.z ?? 0;
    const halfX = spec.spreadX * 0.5;
    const halfZ = spec.spreadZ * 0.5;

    for (let i = 0; i < spec.count; i++) {
      const i3 = i * 3;
      const phase = this.particleOffsets[i];
      let x = arr[i3] + (spec.driftX + Math.sin(this.elapsed * spec.swayFreq + phase) * spec.swayAmp) * safeDt;
      let y = arr[i3 + 1] + spec.velocityY * safeDt;
      let z = arr[i3 + 2] + spec.driftZ * safeDt;

      if (y < -2) y += spec.spreadY;
      else if (y > spec.spreadY) y -= spec.spreadY;

      if (x < -halfX) x += spec.spreadX;
      else if (x > halfX) x -= spec.spreadX;

      if (z < -halfZ) z += spec.spreadZ;
      else if (z > halfZ) z -= spec.spreadZ;

      arr[i3] = x;
      arr[i3 + 1] = y;
      arr[i3 + 2] = z;
    }
    posAttr.needsUpdate = true;
    this.particlePoints.position.set(cx, Math.max(-1, cy - 1), cz);
  }

  public dispose(): void {
    if (this.scene && this.skyMesh) this.scene.remove(this.skyMesh);
    if (this.scene && this.particlePoints) this.scene.remove(this.particlePoints);
    this.skyMesh?.geometry.dispose();
    this.skyMat?.dispose();
    this.particleGeom?.dispose();
    this.particleMat?.dispose();
    for (const tex of this.texCache.values()) tex.dispose();
    this.texCache.clear();
    this.skyMesh = null;
    this.skyMat = null;
    this.particlePoints = null;
    this.particleGeom = null;
    this.particleMat = null;
    this.particleOffsets = null;
    this.scene = null;
  }

  private refreshActive(): AtmospherePresetId {
    this.activePreset = resolveAtmosphereForZone(this.activeZone, this.prefs.timeChoice);
    this.activeWeather = resolveWeatherForZone(this.activeZone, this.prefs.weatherChoice);
    this.applyPresetToScene(ATMOSPHERE_PRESETS[this.activePreset]);
    this.rebuildParticles(WEATHER_SPECS[this.activeWeather]);
    this.syncGradeElement();
    return this.activePreset;
  }

  private applyPresetToScene(spec: AtmospherePresetSpec): void {
    if (!this.scene) return;
    this.scene.background = new THREE.Color(spec.backgroundHex);
    this.scene.fog = new THREE.Fog(spec.fogHex, spec.fogNear, spec.fogFar);

    if (this.hemiLight) {
      this.hemiLight.color.set(spec.hemiSkyHex);
      this.hemiLight.groundColor.set(spec.hemiGroundHex);
      this.hemiLight.intensity = spec.hemiIntensity;
    }
    if (this.dirLight) {
      this.dirLight.color.set(spec.dirHex);
      this.dirLight.intensity = spec.dirIntensity;
    }
    if (this.rimLight) {
      this.rimLight.color.set(spec.rimHex);
      this.rimLight.intensity = spec.rimIntensity;
    }
    if (this.skyMat && spec.skyUrl) {
      this.skyMat.color.set(spec.skyTintHex);
      const cached = this.texCache.get(spec.skyUrl);
      if (cached) {
        this.skyMat.map = cached;
        this.skyMat.needsUpdate = true;
      } else {
        this.texLoader.setCrossOrigin("anonymous");
        this.texLoader.load(
          resolveCdnAssetUrl(spec.skyUrl),
          (tex) => {
            tex.colorSpace = THREE.SRGBColorSpace;
            tex.wrapS = THREE.RepeatWrapping;
            this.texCache.set(spec.skyUrl!, tex);
            if (this.skyMat && ATMOSPHERE_PRESETS[this.activePreset].skyUrl === spec.skyUrl) {
              this.skyMat.map = tex;
              this.skyMat.needsUpdate = true;
            }
          },
          undefined,
          () => {
            // Gracefully keep background color if texture fails to load
          }
        );
      }
    }
  }

  private rebuildParticles(spec: WeatherParticleSpec): void {
    if (!this.scene) return;
    if (this.particlePoints) {
      this.scene.remove(this.particlePoints);
      this.particleGeom?.dispose();
      this.particleMat?.dispose();
    }

    const positions = new Float32Array(spec.count * 3);
    const offsets = new Float32Array(spec.count);
    for (let i = 0; i < spec.count; i++) {
      positions[i * 3] = (Math.random() - 0.5) * spec.spreadX;
      positions[i * 3 + 1] = Math.random() * spec.spreadY;
      positions[i * 3 + 2] = (Math.random() - 0.5) * spec.spreadZ;
      offsets[i] = Math.random() * Math.PI * 2;
    }

    const geom = new THREE.BufferGeometry();
    geom.setAttribute("position", new THREE.BufferAttribute(positions, 3));
    const mat = new THREE.PointsMaterial({
      color: new THREE.Color(spec.colorHex),
      size: spec.size,
      transparent: true,
      opacity: spec.opacity,
      depthWrite: false,
      blending:
        spec.id === "embers" || spec.id === "clear"
          ? THREE.AdditiveBlending
          : THREE.NormalBlending,
    });
    const pts = new THREE.Points(geom, mat);
    pts.name = `heav3ns_weather_${spec.id}`;
    pts.frustumCulled = false;

    this.particleGeom = geom;
    this.particleMat = mat;
    this.particleOffsets = offsets;
    this.particlePoints = pts;
    this.scene.add(pts);
  }

  private hydratePrefs(): void {
    if (typeof localStorage === "undefined") return;
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return;
      const p = JSON.parse(raw) as Partial<AtmospherePrefs>;
      if (p.timeChoice && ATMOSPHERE_CHOICES.includes(p.timeChoice)) this.prefs.timeChoice = p.timeChoice;
      if (p.weatherChoice && WEATHER_CHOICES.includes(p.weatherChoice)) this.prefs.weatherChoice = p.weatherChoice;
      if (typeof p.skyDomeEnabled === "boolean") this.prefs.skyDomeEnabled = p.skyDomeEnabled;
    } catch {
      // Ignore corrupt prefs
    }
  }

  private persistPrefs(): void {
    if (typeof localStorage === "undefined") return;
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(this.prefs));
    } catch {
      // Ignore quota errors
    }
  }
}
