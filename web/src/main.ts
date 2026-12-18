/**
 * HEAV3NS-CLIENT Entry Point:
 * Independent browser-native Elsword client — zero x2.exe, zero BROCWIN runtime.
 * Authentic Elsword PvP default controls (←/→/↑, Z/X, A/S/D/C + Q/W/E/R + Space swap + Ctrl Awaken),
 * Level 65 PvP start with all skills unlocked, 2nd-class creation lobby, Item Bag (I), Character (U),
 * Skill Tree (K), Cash Shop (M), and live production KNC/UDP networking.
 */
import "./ui/elswordHud.css";
import { SkillAudioPlayer } from "./audio/skillAudio";
import { createDefaultCharacterFactory } from "./characters/characterFactory";
import { createDefaultClassFactory } from "./characters/classes/classFactory";
import {
  getCharacterPvpRestrictionReason,
  isCharacterCombatEnabled,
  isCharacterPvpEligible,
} from "./characters/heroes/index";
import type { CharacterRuntimeProfile } from "./characters/types";
import { InputController } from "./input/inputController";
import { MobileTouchControls } from "./input/touchControls";
import { ProductionWsTransport } from "./net/wsTransport";
import { IdlePoseController } from "./poses/idlePoseController";
import {
  combatFrameData,
  enrichWasmSkillProfileWithFrameData,
} from "./pvp/combatFrameData";
import { CombatDamageOverlay } from "./pvp/damageNumbers";
import { EpicNpcBrain } from "./pvp/epicNpc/epicNpcBrain";
import {
  fetchVerifiedArtifact,
  loadVerifiedManifest,
  sampleRootMotionX,
  type CombatMetaData,
  type LineMapData,
} from "./scene/assetLoader";
import { ElswordRenderer } from "./scene/renderer";
import { createDefaultClassSkillFactory } from "./skills/classSkillFactory";
import { CashShopController } from "./ui/cashShopUi";
import { ElswordHud } from "./ui/elswordHud";
import { InventoryController } from "./ui/inventoryUi";
import { LobbyController } from "./ui/lobbyUi";
import { PosePickerUi } from "./ui/posePickerUi";
import { PvpArenaController } from "./ui/pvpUi";
import { SkillTreeController, type EquippedSlotInfo } from "./ui/skillTreeUi";
import { WasmCoreBridge, type PlayerPose } from "./wasm/coreBridge";

const bootStart = performance.now();

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const bootBadge = $<HTMLSpanElement>("boot-badge");
const netBadge = $<HTMLButtonElement>("net-badge");
const poseLine = $<HTMLSpanElement>("pose-line");
const perfLine = $<HTMLSpanElement>("perf-line");
const sysMeta = $<HTMLSpanElement>("el-sys-meta");
const netStats = $<HTMLDivElement>("net-stats");
const clipBar = $<HTMLDivElement>("clip-bar");
const inpUser = $<HTMLInputElement>("inp-user");
const inpPass = $<HTMLInputElement>("inp-pass");
const inpChat = $<HTMLInputElement>("inp-chat");

async function bootstrap(): Promise<void> {
  const input = new InputController();
  const touchControls = new MobileTouchControls(input);
  const viewportEl = $<HTMLCanvasElement>("viewport");
  const renderer = new ElswordRenderer(viewportEl, 0.01);
  const poseController = new IdlePoseController();
  renderer.attachPoseController(poseController);
  let posePickerRef: PosePickerUi | null = null;

  let inLobby = true;
  let modalBlocked = false;
  let portraitLocked = touchControls.isPortraitLocked();
  const syncCombatBlock = () => {
    input.setCombatBlocked(inLobby || modalBlocked || portraitLocked);
  };
  touchControls.setPortraitLockHandler((locked) => {
    portraitLocked = locked;
    if (locked) {
      posePickerRef?.close();
    }
    syncCombatBlock();
  });
  syncCombatBlock();

  const hud = new ElswordHud({
    onSkill: (hudSlot) => input.triggerHudSlot(hudSlot),
    onAwake: () => input.queueAwake(),
    onSwapSkillBar: () => input.swapSkillBar(),
    onRefillMp: () => input.queueRefillMp(),
    onMpDelta: (delta) => input.queueMpDelta(delta),
    onToggleRail: () => {
      const on = renderer.toggleLineMap();
      hud.appendChat(`[DEBUG] Ruben LineMap rail overlay: ${on ? "ON" : "OFF"}`, "system");
    },
    onWindowChange: (openWinId) => {
      const shopOpen = openWinId === "win-shop";
      modalBlocked =
        openWinId === "win-pvp" ||
        openWinId === "win-skill" ||
        shopOpen ||
        openWinId === "win-bag";
      renderer.setBoutiqueMode(shopOpen);
      document.body.classList.toggle("boutique-open", shopOpen);
      if (!shopOpen) {
        cashShopRef?.clearPreview3d();
        posePickerRef?.close();
        poseController.clearStudioPreview();
      }
      syncCombatBlock();
    },
  });

  // Modular Mobile-First + Desktop Item Bag & Live Equipment Controller (I)
  const inventory = new InventoryController($<HTMLDivElement>("inventory-mount"), {
    onStatsChanged(stats) {
      hud.applyCharacterStats(stats);
    },
    onEquipmentChanged(equipped) {
      void renderer.syncEquippedVisuals(equipped);
    },
    onItemConsumed(res) {
      hud.applyConsumableResult(res);
    },
    onLog(msg) {
      hud.appendChat(msg, "system");
    },
    onOpenShop() {
      hud.toggleWindow("win-shop");
    },
    onClose() {
      hud.closeWindows();
    },
  });
  hud.attachInventory(inventory);

  touchControls.setWindowOpener((winId) => hud.toggleWindow(winId));

  input.onSwapSkillBar = (bar) => {
    hud.syncSkillBarDisplay(bar);
    touchControls.syncActiveBar(bar);
    hud.appendChat(`[SKILL] Switched primary A·S·D·C keys to Skill Slot ${bar}`, "system");
  };
  let lastVisualBlockNoticeAt = 0;
  input.onCombatActionBlocked = () => {
    const now = performance.now();
    if (now - lastVisualBlockNoticeAt < 3000) return;
    lastVisualBlockNoticeAt = now;
    const label = activeCharacterProfile?.defaultClassTitle ?? "this character";
    hud.appendChat(
      `[VISUALS ONLY] Z/X attacks and skills are disabled for ${label}. Switch hero in Lobby for combat & PvP.`,
      "system"
    );
  };

  let skillTreeRef: SkillTreeController | null = null;
  let pvpArenaRef: PvpArenaController | null = null;
  let cashShopRef: CashShopController | null = null;
  const characterFactory = createDefaultCharacterFactory();
  const classFactory = createDefaultClassFactory();
  const classSkillFactory = createDefaultClassSkillFactory();
  const skillAudio = new SkillAudioPlayer();
  const combatMetaCache = new Map<string, CombatMetaData | null>();
  let activeCombatMeta: CombatMetaData | null = null;
  let activeCharacterProfile: CharacterRuntimeProfile | null = null;

  async function loadHeroCombatMeta(profile: CharacterRuntimeProfile): Promise<CombatMetaData | null> {
    if (combatMetaCache.has(profile.id)) return combatMetaCache.get(profile.id) ?? null;
    if (!profile.meshes.combatMetaUrl) {
      combatMetaCache.set(profile.id, null);
      return null;
    }
    try {
      const resp = await fetch(profile.meshes.combatMetaUrl);
      if (!resp.ok) {
        combatMetaCache.set(profile.id, null);
        return null;
      }
      const data = (await resp.json()) as CombatMetaData;
      combatMetaCache.set(profile.id, data);
      return data;
    } catch {
      combatMetaCache.set(profile.id, null);
      return null;
    }
  }

  let resolveWorldReady!: () => void;
  const worldReadyPromise = new Promise<void>((res) => {
    resolveWorldReady = res;
  });

  document.getElementById("btn-toggle-touch")?.addEventListener("click", () => {
    const on = touchControls.toggleForceTouchMode();
    skillTreeRef?.syncLayoutMode();
    inventory.syncLayoutMode();
    hud.appendChat(`[UI] Mobile touch gamepad overlay: ${on ? "PINNED ON" : "AUTO"}`, "system");
  });
  document.getElementById("btn-mobile-chat")?.addEventListener("click", () => {
    const open = document.getElementById("el-chat")?.classList.toggle("mob-open") ?? false;
    document.getElementById("btn-mobile-chat")?.classList.toggle("active", open);
  });

  hud.appendChat("[BOOT] Initializing HEAV3NS-CLIENT (WebGL2 + elsword_client_core.wasm)...", "system");

  let coreRef: WasmCoreBridge | null = null;
  let activeSecondClassId: string | undefined;

  function resolveActiveClassProfile(heroId: string, secondClassId?: string) {
    if (secondClassId && classFactory.has(secondClassId)) {
      return classFactory.create(secondClassId);
    }
    const forHero = classFactory.getForHero(heroId);
    return forHero[0] ?? null;
  }

  function syncCoreHeroSkills(
    profile: CharacterRuntimeProfile,
    equippedOverrides?: EquippedSlotInfo[],
    secondClassId: string | undefined = activeSecondClassId
  ): void {
    if (!coreRef) return;
    const classProfile = resolveActiveClassProfile(profile.id, secondClassId);
    if (equippedOverrides && equippedOverrides.length === 8) {
      coreRef.setHeroSkills(
        enrichWasmSkillProfileWithFrameData(
          profile.id,
          classSkillFactory.buildWasmSkillProfile(profile, equippedOverrides, classProfile)
        )
      );
      return;
    }
    const isElsword = profile.id === "elsword";
    coreRef.setHeroSkills(
      enrichWasmSkillProfileWithFrameData(profile.id, {
        slots: profile.skills.slots.map((s) => {
          const skPhys = profile.skills.skillPhysics?.[s.canonClip];
          return {
            slot: s.slot,
            name: s.name,
            mp_cost: s.mpCost,
            cooldown: s.cooldown,
            duration: s.duration,
            clip_name: s.canonClip,
            recovered: true,
            anim_start: isElsword && s.canonClip === "SP1a_AssaultSlash" ? 0.2 : 0.0,
            anim_speed:
              skPhys?.animSpeed && Math.abs(skPhys.animSpeed - 1.0) > 0.01
                ? skPhys.animSpeed
                : isElsword && s.canonClip === "SP3a_ArmageddonBlade"
                  ? 1.3
                  : 1.0,
            apply_anim_move: skPhys ? skPhys.applyAnimMove : true,
            speed_events: skPhys ? skPhys.speedEvents : [],
          };
        }),
        awake_duration: profile.skills.awakeDuration,
        supports_armageddon_buff: profile.capabilities.supportsArmageddonBuff,
        combos: (classProfile?.combos ?? []).map((c) => ({
          slot: c.slot,
          clip_name: c.clipName,
          name: c.name,
          duration: c.duration,
          cancel_start: c.cancelStart,
          cancel_end: c.cancelEnd,
          next_z: c.nextZ ?? null,
          next_x: c.nextX ?? null,
          anim_speed: c.animSpeed ?? 1.0,
          apply_anim_move: c.applyAnimMove ?? true,
          speed_events: c.speedEvents ?? [],
        })),
        base_combo_physics: Object.entries(profile.skills.baseComboPhysics ?? {}).map(
          ([slot, phys]) => ({
            slot,
            anim_speed: phys.animSpeed ?? 1.0,
            apply_anim_move: phys.applyAnimMove,
            speed_events: phys.speedEvents ?? [],
          })
        ),
      })
    );
  }

  function applyLiveEquippedSlots(slots: EquippedSlotInfo[]): void {
    if (slots.length !== 8) return;
    const combatEnabled = activeCharacterProfile ? activeCharacterProfile.capabilities.combatEnabled : true;
    hud.applyEquippedSlots(slots);
    touchControls.applyEquippedSlots(slots);
    // Strict zero-fallback binding: visual-only heroes bind [0..0]; playable heroes bind only recovered skills!
    input.setSlotBindings(
      combatEnabled
        ? slots.map((s, idx) => (s.recovered && s.recoveredClip ? idx + 1 : 0))
        : [0, 0, 0, 0, 0, 0, 0, 0]
    );
    if (activeCharacterProfile) {
      syncCoreHeroSkills(activeCharacterProfile, slots);
    }
  }

  function rebuildClipBar(clips: string[]): void {
    clipBar.innerHTML = "";
    clips
      .filter((n) => Boolean(n && n !== "null"))
      .slice(0, 7)
      .forEach((name) => {
        const btn = document.createElement("button");
        btn.className = "el-btn sec";
        btn.textContent = name;
        btn.onclick = () => {
          renderer.forceClipPreview(name);
          hud.appendChat(`[KAC] Previewing clip '${name}'`, "system");
        };
        clipBar.appendChild(btn);
      });
  }

  // Original Elsword Character Select & Create Character Lobby (opens first; 0 dual-GPU cost in world)
  const lobby = new LobbyController($<HTMLDivElement>("el-lobby-root"), {
    onModeChanged(mode) {
      inLobby = mode !== "world";
      if (inLobby) {
        hud.closeWindows();
        touchControls.setMenuDrawerOpen(false);
      }
      syncCombatBlock();
    },
    async onEnterWorld(char) {
      // Single source of truth: build full hero profile via CharacterFactory
      const profile = characterFactory.create(char.characterId);
      activeCharacterProfile = profile;
      activeSecondClassId = char.secondClassId;
      const combatEnabled =
        profile.capabilities.combatEnabled &&
        isCharacterCombatEnabled(char.characterId, char.secondClassId);
      const pvpEligible =
        profile.capabilities.pvpEligible &&
        isCharacterPvpEligible(char.characterId, char.secondClassId);
      const pvpRestrictionReason =
        profile.capabilities.pvpRestrictionReason ??
        getCharacterPvpRestrictionReason(char.characterId, char.secondClassId);

      // Visual-only showcase lock: disable Z/X attacks, skills & awakening while preserving walk/dash/jump,
      // and completely hide the skill bar, skill menu, and PvP button on restricted characters!
      input.setAttacksAndSkillsDisabled(!combatEnabled);
      hud.setCombatActionsEnabled(combatEnabled, char.classTitle);
      hud.setPvpAccessEnabled(pvpEligible);
      touchControls.setCombatActionsEnabled(combatEnabled);

      // Anti-smuggling guard: if player was in a PvP Arena and switched to a Town-Only hero in Lobby,
      // forcibly evacuate back to Ruben Village before spawning the restricted character!
      if (!pvpEligible && pvpArenaRef?.getSnapshot()?.phase === "in_arena") {
        await pvpArenaRef.returnToVillage();
      }

      // Switch per-hero wardrobe, Cash Shop hero filter, and Hero/Class Idle Pose catalog before mounting the 3D rig
      const heroEquipped = inventory.setActiveHero(profile.id);
      cashShopRef?.setActiveHero(profile.id);
      poseController.setActiveHeroAndClass(profile.id, char.secondClassId);
      posePickerRef?.close();

      // Strictly await world + selected hero's 3D field GLB & root-motion BEFORE closing Lobby!
      const [, heroClips, heroMeta] = await Promise.all([
        worldReadyPromise,
        renderer.switchPlayableCharacter(profile, char.secondClassId),
        loadHeroCombatMeta(profile),
      ]);
      activeCombatMeta = heroMeta;
      rebuildClipBar(heroClips);

      if (profile.capabilities.supportsGearManifestSwap) {
        void renderer.syncEquippedVisuals(heroEquipped);
      }

      skillAudio.setActiveCharacterProfile(profile);
      const cutinOverride = char.cutinImage ? `/staging/assets/${char.cutinImage}` : undefined;
      hud.applyCharacterProfile(profile, char.nickname, char.classTitle, char.level, cutinOverride);
      pvpArenaRef?.setFighterIdentity(char.nickname, char.classTitle, {
        pvpEligible,
        restrictionReason: pvpRestrictionReason,
      });

      const deckSlots = skillTreeRef
        ? skillTreeRef.setActiveClass(char.characterId, char.secondClassId)
        : [];
      const slotsToApply = deckSlots.length === 8 ? deckSlots : profile.skills.equippedSlots;
      if (slotsToApply.length === 8) {
        applyLiveEquippedSlots(slotsToApply);
      } else {
        syncCoreHeroSkills(profile);
      }

      hud.appendChat(
        pvpEligible
          ? `[PVP] Entered Ruben Village as Lv.${char.level} ${char.nickname} (${char.classTitle}) — PvP Arena Ready`
          : `[VISUALS ONLY] Entered Ruben Village as Lv.${char.level} ${char.nickname} (${char.classTitle}) — Visual Showcase Only (Z/X, Skills & PvP Disabled)`,
        "system"
      );
    },
    onOpenServerModal() {
      hud.toggleWindow("win-server");
    },
    onLog(msg) {
      hud.appendChat(msg, "system");
    },
  });

  document.getElementById("menu-lobby")?.addEventListener("click", () => {
    posePickerRef?.close();
    hud.closeWindows();
    lobby.openScreen("select");
  });
  document.getElementById("mob-btn-lobby")?.addEventListener("click", () => {
    touchControls.setMenuDrawerOpen(false);
    posePickerRef?.close();
    hud.closeWindows();
    lobby.openScreen("select");
  });

  lobby.setPoseController(poseController);
  const lobbyManifestPromise = lobby.load("/staging/assets");
  const poseManifestPromise = poseController.loadManifest("/staging/assets");

  const [core, manifest, lobbyManifest, poseManifest] = await Promise.all([
    WasmCoreBridge.load("/wasm/elsword_client_core.wasm"),
    loadVerifiedManifest("/staging/assets"),
    lobbyManifestPromise,
    poseManifestPromise,
    combatFrameData.loadFromUrl("/staging/assets/combat_framedata_manifest.json"),
  ]);
  coreRef = core;

  // Hydrate CharacterFactory with all 8 extracted KOM heroes
  characterFactory.loadManifest(lobbyManifest, "/staging/assets");

  // Preload the CURRENTLY SELECTED roster hero via CharacterFactory (zero blind Elsword preload!)
  const initialSelected = lobby.state?.getSelectedCharacter();
  activeSecondClassId = initialSelected?.secondClassId;
  const initialProfile = characterFactory.create(
    initialSelected?.characterId ?? lobbyManifest.characters[0]?.id ?? "elsword"
  );
  activeCharacterProfile = initialProfile;

  const [worldBuf, linemapBuf] = await Promise.all([
    fetchVerifiedArtifact(manifest.artifacts.ruben_village),
    fetchVerifiedArtifact(manifest.artifacts.ruben_village_linemap),
  ]);

  const linemap = JSON.parse(new TextDecoder().decode(linemapBuf)) as LineMapData;
  activeCombatMeta = await loadHeroCombatMeta(initialProfile);

  const initialEquipped = inventory.setActiveHero(initialProfile.id);
  poseController.setActiveHeroAndClass(initialProfile.id, initialSelected?.secondClassId);
  const posePicker = new PosePickerUi($<HTMLDivElement>("pose-picker-mount"), poseController, {
    onLog(msg) {
      hud.appendChat(msg, "system");
    },
    getAnchor() {
      return renderer.getPlayerScreenAnchor();
    },
  });
  posePickerRef = posePicker;
  document.getElementById("menu-pose")?.addEventListener("click", () => {
    if (pvpArenaRef?.getSnapshot()?.phase === "in_arena") return;
    const mode = document.body.classList.contains("boutique-open") ? "studio" : "village";
    posePicker.toggle(mode, renderer.getPlayerScreenAnchor());
  });
  document.getElementById("mob-btn-pose")?.addEventListener("click", () => {
    touchControls.setMenuDrawerOpen(false);
    if (pvpArenaRef?.getSnapshot()?.phase === "in_arena") return;
    const mode = document.body.classList.contains("boutique-open") ? "studio" : "village";
    posePicker.toggle(mode, renderer.getPlayerScreenAnchor());
  });
  // Gesture-First Field-of-View Zoom (Zero Visible Buttons! Strictly Disabled & Locked in PvP!)
  const fovWhisperEl = document.getElementById("el-fov-whisper");
  let fovWhisperTimer: number | null = null;
  const isFieldZoomContextAllowed = (): boolean => {
    if (inLobby || modalBlocked || portraitLocked) return false;
    if (document.body.classList.contains("pvp-active")) return false;
    if (document.body.classList.contains("boutique-open")) return false;
    if (pvpArenaRef?.getSnapshot()?.phase === "in_arena") return false;
    return renderer.fieldZoom.isAllowed();
  };
  const syncFieldZoomWhisper = (showToast = false): void => {
    const snap = renderer.fieldZoom.getSnapshot();
    if (!fovWhisperEl) return;
    fovWhisperEl.dataset.fov = snap.fovDeg.toFixed(1);
    fovWhisperEl.dataset.zoom = snap.zoomFactor.toFixed(2);
    fovWhisperEl.dataset.allowed = snap.allowed ? "1" : "0";
    if (!snap.allowed) {
      fovWhisperEl.classList.remove("visible");
      if (fovWhisperTimer !== null) {
        window.clearTimeout(fovWhisperTimer);
        fovWhisperTimer = null;
      }
      return;
    }
    if (showToast) {
      fovWhisperEl.textContent = `${snap.zoomFactor.toFixed(2)}×`;
      fovWhisperEl.classList.add("visible");
      if (fovWhisperTimer !== null) window.clearTimeout(fovWhisperTimer);
      fovWhisperTimer = window.setTimeout(() => {
        fovWhisperEl.classList.remove("visible");
        fovWhisperTimer = null;
      }, 850);
    }
  };
  renderer.fieldZoom.onChange(() => syncFieldZoomWhisper(true));
  syncFieldZoomWhisper(false);

  // Desktop Mouse-Wheel + Laptop Trackpad Pinch (`ctrlKey`) FOV Zoom on 3D Canvas ONLY!
  // Never hijacks scrollable Chat, Item Bag, Skill Tree, or Boutique drawers.
  viewportEl.addEventListener(
    "wheel",
    (e) => {
      if (!isFieldZoomContextAllowed()) {
        if (
          e.ctrlKey &&
          (document.body.classList.contains("pvp-active") ||
            pvpArenaRef?.getSnapshot()?.phase === "in_arena")
        ) {
          e.preventDefault();
        }
        return;
      }
      e.preventDefault();
      renderer.fieldZoom.nudgeWheel(e.deltaY, e.deltaMode, e.ctrlKey);
    },
    { passive: false }
  );

  // Desktop Middle-Click on 3D Canvas smoothly resets Field of View to canonical 1.00×
  viewportEl.addEventListener("pointerdown", (e) => {
    if (e.pointerType === "mouse" && e.button === 1 && isFieldZoomContextAllowed()) {
      e.preventDefault();
      renderer.fieldZoom.reset();
    }
  });

  // Mobile Two-Finger Pinch-to-Zoom on 3D Canvas ONLY (zero conflict with joystick, combat buttons, or hero tap!)
  const activePinchPointers = new Map<number, { x: number; y: number }>();
  let lastPinchDist: number | null = null;
  let suppressHeroTapUntil = 0;

  viewportEl.addEventListener("pointerdown", (e) => {
    if (e.pointerType === "mouse") return;
    activePinchPointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (activePinchPointers.size === 2) {
      const pts = Array.from(activePinchPointers.values());
      lastPinchDist = Math.hypot(pts[1]!.x - pts[0]!.x, pts[1]!.y - pts[0]!.y);
      charTapDown = null;
      suppressHeroTapUntil = performance.now() + 300;
    }
  });
  viewportEl.addEventListener("pointermove", (e) => {
    if (!activePinchPointers.has(e.pointerId)) return;
    activePinchPointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (activePinchPointers.size === 2 && isFieldZoomContextAllowed()) {
      const pts = Array.from(activePinchPointers.values());
      const dist = Math.hypot(pts[1]!.x - pts[0]!.x, pts[1]!.y - pts[0]!.y);
      if (lastPinchDist !== null && Math.abs(dist - lastPinchDist) > 1.5) {
        renderer.fieldZoom.applyPinch(lastPinchDist, dist);
        lastPinchDist = dist;
        suppressHeroTapUntil = performance.now() + 300;
      }
    }
  });
  const releasePinchPointer = (pointerId: number): void => {
    if (!activePinchPointers.delete(pointerId)) return;
    if (activePinchPointers.size < 2) {
      if (lastPinchDist !== null) {
        suppressHeroTapUntil = performance.now() + 260;
      }
      lastPinchDist = null;
    }
  };
  window.addEventListener("pointerup", (e) => releasePinchPointer(e.pointerId), true);
  window.addEventListener("pointercancel", (e) => releasePinchPointer(e.pointerId), true);

  window.addEventListener("keydown", (e) => {
    if (inLobby) return;
    const tag = (e.target as HTMLElement | null)?.tagName;
    if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
    if ((e.key === "b" || e.key === "B") && !e.ctrlKey && !e.metaKey && !e.altKey) {
      if (pvpArenaRef?.getSnapshot()?.phase === "in_arena") return;
      const mode = document.body.classList.contains("boutique-open") ? "studio" : "village";
      posePicker.toggle(mode, renderer.getPlayerScreenAnchor());
      return;
    }
    if (!e.ctrlKey && !e.metaKey && !e.altKey && isFieldZoomContextAllowed()) {
      if (e.key === "=" || e.key === "+" || e.code === "NumpadAdd") {
        e.preventDefault();
        renderer.fieldZoom.stepIn();
      } else if (e.key === "-" || e.key === "_" || e.code === "NumpadSubtract") {
        e.preventDefault();
        renderer.fieldZoom.stepOut();
      } else if (e.key === "0" || e.code === "Numpad0") {
        e.preventDefault();
        renderer.fieldZoom.reset();
      }
    }
  });

  // Direct Click / Tap on the 3D Hero (in Village or Cash Shop 3D Runway) toggles the Semicircular Pose Wheel!
  // Uses strict pointerdown->pointerup tap discrimination (<=10px travel, <=420ms) so 360° turntable spin drags never misfire.
  let charTapDown: { id: number; x: number; y: number; t: number } | null = null;
  const isCharacterTapSurface = (target: EventTarget | null): boolean => {
    const el = target as HTMLElement | null;
    if (!el) return false;
    if (el === viewportEl || el.closest("#viewport")) return true;
    if (el.closest('[data-spin-pad="1"]')) return true;
    return false;
  };
  window.addEventListener(
    "pointerdown",
    (e) => {
      if (inLobby) return;
      if (e.button !== 0 && e.pointerType === "mouse") return;
      if (pvpArenaRef?.getSnapshot()?.phase === "in_arena") return;
      if (activePinchPointers.size >= 2 || performance.now() < suppressHeroTapUntil) {
        charTapDown = null;
        return;
      }
      if (!isCharacterTapSurface(e.target)) {
        charTapDown = null;
        return;
      }
      if (!renderer.hitTestPlayerAtClientPoint(e.clientX, e.clientY)) {
        charTapDown = null;
        return;
      }
      charTapDown = { id: e.pointerId, x: e.clientX, y: e.clientY, t: performance.now() };
    },
    true
  );
  window.addEventListener(
    "pointerup",
    (e) => {
      const down = charTapDown;
      if (!down || down.id !== e.pointerId) return;
      charTapDown = null;
      if (inLobby || pvpArenaRef?.getSnapshot()?.phase === "in_arena") return;
      if (activePinchPointers.size >= 2 || performance.now() < suppressHeroTapUntil) return;
      const dist = Math.hypot(e.clientX - down.x, e.clientY - down.y);
      const elapsed = performance.now() - down.t;
      if (dist > 10 || elapsed > 420) return;
      if (!renderer.hitTestPlayerAtClientPoint(e.clientX, e.clientY)) return;
      const mode = document.body.classList.contains("boutique-open") ? "studio" : "village";
      posePicker.toggle(mode, renderer.getPlayerScreenAnchor());
    },
    true
  );
  window.addEventListener(
    "pointercancel",
    (e) => {
      if (charTapDown && charTapDown.id === e.pointerId) {
        charTapDown = null;
      }
    },
    true
  );
  const [worldMeshes, clipNames, fxManifest] = await Promise.all([
    renderer.loadWorldGlb(worldBuf),
    renderer.switchPlayableCharacter(initialProfile, initialSelected?.secondClassId),
    renderer.loadSkillEffects("/staging/assets"),
    renderer.loadGearManifest("/staging/assets"),
  ]);
  if (initialProfile.capabilities.supportsGearManifestSwap) {
    void renderer.syncEquippedVisuals(initialEquipped);
  }
  skillAudio.setActiveCharacterProfile(initialProfile);
  syncCoreHeroSkills(initialProfile);
  if (initialProfile.skills.equippedSlots.length === 8) {
    hud.applyEquippedSlots(initialProfile.skills.equippedSlots);
    touchControls.applyEquippedSlots(initialProfile.skills.equippedSlots);
    input.setSlotBindings(initialProfile.skills.equippedSlots.map((s) => s.playableSlot));
  }
  renderer.buildLineMapOverlay(linemap.segments);
  resolveWorldReady();

  // Unified SP-Free Show-Don't-Tell PvP Skill Deck (Identical on Desktop & Mobile, Strictly Class-Scoped)
  const skillTree = new SkillTreeController($<HTMLDivElement>("skill-tree-mount"), {
    onEquipChanged(slots) {
      applyLiveEquippedSlots(slots);
    },
    onLog(msg) {
      hud.appendChat(msg, "system");
    },
    onClose() {
      hud.closeWindows();
    },
  });
  skillTreeRef = skillTree;
  const stManifest = await skillTree.load(
    "/staging/assets",
    initialSelected?.characterId ?? initialProfile.id,
    initialSelected?.secondClassId
  );
  classFactory.loadManifests(stManifest, lobbyManifest, "/staging/assets");
  // Re-sync initial hero's 2nd-class combo overrides & equipped deck now that ClassFactory is hydrated
  applyLiveEquippedSlots(skillTree.getActiveEquipSnapshot());

  // Modular Modern Gacha & 3D Dress-Up Boutique Cash Shop (M) synced live to Bag (I) & 8-Hero 3D Rig
  const cashShop = new CashShopController($<HTMLDivElement>("cashshop-mount"), {
    onDeliverToBag(items) {
      hud.addPurchasedBagItems(items);
    },
    onBuyAndEquip(items) {
      return inventory.addAndEquipDeliveredItems(items);
    },
    onPreview3d(preview) {
      void renderer.setEquipmentPreviewOverlay(preview);
    },
    onSpinRunway(deltaRad) {
      renderer.spinBoutiqueCharacter(deltaRad);
    },
    onCameraZoom(zoom) {
      renderer.setBoutiqueZoom(zoom);
    },
    onAwakenPreview(awakened) {
      renderer.setBoutiqueAwakened(awakened);
    },
    onPosePreview(mode) {
      renderer.forceClipPreview(mode === "action" ? "ComboZ1" : null);
    },
    onOpenPosePicker() {
      posePicker.toggle("studio", renderer.getPlayerScreenAnchor());
    },
    onClosePosePicker() {
      posePicker.close();
      poseController.clearStudioPreview();
    },
    onResetCamera() {
      renderer.resetBoutiqueCamera();
    },
    onLog(msg) {
      hud.appendChat(msg, "system");
    },
    onOpenBag() {
      hud.toggleWindow("win-bag");
    },
    onClose() {
      hud.closeWindows();
    },
  });
  cashShopRef = cashShop;
  cashShop.setActiveHero(initialProfile.id);
  const csManifest = await cashShop.load("/staging/assets");
  input.onUnboundSkillKey = (idx) => {
    const keys = ["A", "S", "D", "C", "Q", "W", "E", "R"];
    hud.appendChat(
      `[SKILL] Slot [${keys[idx]}] has no recovered original-client skill — activation blocked (zero fallback).`,
      "system"
    );
  };

  let pose: PlayerPose = core.loadLineMap(linemap.world_id, linemap.segments, linemap.spawn);
  let activeStageLandHeight = -400;
  let activeStageSpawn: [number, number, number] = [...linemap.spawn];
  let activeStageLineMap = linemap.segments;
  let activeStageWorldId = linemap.world_id;
  let activeEpicBrain: EpicNpcBrain | null = null;
  let playerHitstunSecs = 0;
  let arenaHitstopSecs = 0;
  let lastEpicHpUiSync = 0;
  const damageOverlay = new CombatDamageOverlay(0.01);
  const mmTitleEl = document.getElementById("el-mm-title-text");
  const mobMapNameEl = document.getElementById("mob-map-name");

  function syncPlayerArenaHpBar(hp: number, maxHp: number): void {
    hud.setPlayerHp(hp, maxHp);
  }

  function setStageHeaderLabels(fullName: string, shortName: string): void {
    if (mmTitleEl) mmTitleEl.textContent = fullName;
    if (mobMapNameEl) mobMapNameEl.textContent = shortName;
  }

  const bootMs = Math.round(performance.now() - bootStart);

  bootBadge.textContent = "READY";
  bootBadge.className = "el-status-pill ok";
  sysMeta.textContent = `WASM ${(core.byteLength / 1024).toFixed(0)} KB · ${renderer.skillFx.loadedCount} 3D FX · Zero x2.exe`;
  hud.appendChat(
    `[BOOT] Ruben Village (${worldMeshes} meshes) + ${initialProfile.name} (${clipNames.length} KAC clips, ${renderer.skillFx.loadedCount} real 3D skill FX, ${fxManifest.sfx_count} voice/SFX) ready in ${bootMs} ms`,
    "system"
  );

  // Field KAC clip preview buttons inside Key Config & Options window (H)
  rebuildClipBar(clipNames);

  const net = new ProductionWsTransport(core, {
    onStatus(state, detail) {
      netBadge.textContent = state === "online" ? "ONLINE" : state === "connecting" ? "CONNECTING" : "OFFLINE";
      netBadge.className =
        state === "online"
          ? "el-status-pill ok"
          : state === "connecting"
            ? "el-status-pill warn"
            : "el-status-pill";
      touchControls.syncNetworkState(state);
      lobby.setServerStatus(state === "online" ? "online" : state === "connecting" ? "connecting" : "disconnected");
      hud.appendChat(`[STATUS] ${detail}`, "system");
    },
    onLog: (msg) => hud.appendChat(msg, "system"),
    onUnitSelected(u) {
      hud.setUnitInfo(u);
    },
    onChat(sender, message) {
      hud.appendChat(`[${sender}]: ${message}`, "normal");
    },
    onUdpEvent(ev) {
      hud.appendChat(`[UDP] ${JSON.stringify(ev)}`, "system");
    },
    onStats(tx, rx, udp) {
      netStats.innerHTML = `TX: <b>${tx}</b> | RX: <b>${rx}</b> | UDP: <b>${udp}</b>`;
    },
  });

  // Official Season 2 PvP Queue & 13-Stage Arena Controller (P)
  const pvpArena = new PvpArenaController(
    $<HTMLDivElement>("pvp-mount"),
    $<HTMLDivElement>("pvp-overlays"),
    {
      async onEnterArenaStage(stage, stageLineMap, match) {
        // Immediately lock PvP competitive FOV & hide non-PvP field zoom UI before loading stage
        document.body.classList.add("pvp-active");
        posePicker.close();
        renderer.setPvpCombatMode(true);
        const spawnMarkers = [
          ...stageLineMap.red_spawns.map((s) => ({ pos: s.pos, team: "red" as const })),
          ...stageLineMap.blue_spawns.map((s) => ({ pos: s.pos, team: "blue" as const })),
        ];
        await renderer.switchWorldStage(
          stage.slug,
          `/staging/assets/${stage.glb_path}`,
          stageLineMap.segments,
          {
            atmosphere: {
              skyColor: stage.atmosphere.sky_color,
              fogColor: stage.atmosphere.fog_color,
              fogNear: stage.atmosphere.fog_near,
              fogFar: stage.atmosphere.fog_far,
            },
            spawnMarkers,
          }
        );
        activeStageWorldId = stageLineMap.world_id;
        activeStageLineMap = stageLineMap.segments;
        activeStageSpawn = [...stageLineMap.spawn];
        activeStageLandHeight = stageLineMap.land_height;
        pose = core.loadLineMap(activeStageWorldId, activeStageLineMap, activeStageSpawn);
        setStageHeaderLabels(stage.name, stage.name.split(" ")[0] ?? "Arena");

        // Spawn Official Epic PvP Hero NPC on Solo Queue / Arena Match at Blue Team spawn!
        posePicker.close();
        renderer.setPvpCombatMode(true);
        activeEpicBrain = null;
        playerHitstunSecs = 0;
        arenaHitstopSecs = 0;
        core.resetHitReaction();
        renderer.setPlayerHitstun(null, -1);
        renderer.epicNpc.despawn();
        const stats = inventory.state.computeStats();
        syncPlayerArenaHpBar(stats.maxHp, stats.maxHp);

        if (match.epicNpc) {
          const blueSpawn = stageLineMap.blue_spawns[0]?.pos ?? [
            stageLineMap.spawn[0] + 650,
            stageLineMap.spawn[1],
            stageLineMap.spawn[2],
          ];
          const brain = new EpicNpcBrain({
            spec: match.epicNpc,
            segments: stageLineMap.segments,
            spawnPos: [blueSpawn[0], blueSpawn[1], blueSpawn[2]],
            landHeight: stageLineMap.land_height,
            winKills: match.winKills,
            playerMaxHp: stats.maxHp,
          });
          await renderer.epicNpc.spawn(match.epicNpc, "/staging/assets");
          activeEpicBrain = brain;
          const initialNpcPose = brain.getPose();
          renderer.epicNpc.update(initialNpcPose, 0.016);
          pvpArena.syncEpicNpcClash(initialNpcPose, 0, 0, null);
          hud.appendChat(
            `[EPIC NPC] Lv.${match.epicNpc.level} ${match.epicNpc.name} (${match.epicNpc.title} · ${match.epicNpc.class_title} · Rank ${match.epicNpc.rank_code.toUpperCase()}) spawned on Blue Team!`,
            "combat"
          );
        }
      },
      async onReturnToVillage() {
        activeEpicBrain = null;
        playerHitstunSecs = 0;
        arenaHitstopSecs = 0;
        core.resetHitReaction();
        renderer.setPlayerHitstun(null, -1);
        renderer.epicNpc.despawn();
        renderer.updateCombatDebugBoxes(null);
        damageOverlay.clear();
        const stats = inventory.state.computeStats();
        syncPlayerArenaHpBar(stats.maxHp, stats.maxHp);
        await renderer.switchWorldStage(
          "ruben_village",
          `/staging/assets/${manifest.artifacts.ruben_village.path}`,
          linemap.segments,
          {
            atmosphere: {
              skyColor: "#9be2e8",
              fogColor: "#c1f2e6",
              fogNear: 58.0,
              fogFar: 265.0,
            },
          }
        );
        document.body.classList.remove("pvp-active");
        renderer.setPvpCombatMode(false);
        activeStageWorldId = linemap.world_id;
        activeStageLineMap = linemap.segments;
        activeStageSpawn = [...linemap.spawn];
        activeStageLandHeight = -400;
        pose = core.loadLineMap(activeStageWorldId, activeStageLineMap, activeStageSpawn);
        setStageHeaderLabels("Ruben Village", "Ruben");
      },
      onOpenLobby() {
        hud.closeWindows();
        touchControls.setMenuDrawerOpen(false);
        lobby.openScreen("select");
      },
      onOpenWindow() {
        if (!inLobby) hud.toggleWindow("win-pvp");
      },
      onCloseWindow() {
        hud.closeWindows();
      },
      onLog(msg) {
        hud.appendChat(msg, "system");
      },
      getOnlineSession() {
        if (!net.activeUnit) return null;
        return { username: inpUser.value.trim(), unitUid: net.activeUnit.unit_uid };
      },
    }
  );
  pvpArenaRef = pvpArena;
  const pvpManifest = await pvpArena.load();
  if (initialSelected) {
    const initEligible = isCharacterPvpEligible(
      initialSelected.characterId,
      initialSelected.secondClassId
    );
    pvpArena.setFighterIdentity(initialSelected.nickname, initialSelected.classTitle, {
      pvpEligible: initEligible,
      restrictionReason: getCharacterPvpRestrictionReason(
        initialSelected.characterId,
        initialSelected.secondClassId
      ),
    });
  }
  document.getElementById("mob-btn-pvp")?.addEventListener("click", () => {
    if (inLobby) return;
    if (activeCharacterProfile && !activeCharacterProfile.capabilities.pvpEligible) return;
    hud.toggleWindow("win-pvp");
  });

  input.onToggleLineMap = () => {
    const on = renderer.toggleLineMap();
    hud.appendChat(`[DEBUG] Ruben LineMap rail overlay: ${on ? "ON" : "OFF"}`, "system");
  };
  input.onFocusChat = () => {
    if (!inLobby) inpChat.focus();
  };
  input.onToggleWindow = (winId) => {
    if (inLobby && winId !== "win-server") return;
    if (winId === "win-skill" && activeCharacterProfile && !activeCharacterProfile.capabilities.combatEnabled) {
      return;
    }
    if (winId === "win-pvp" && activeCharacterProfile && !activeCharacterProfile.capabilities.pvpEligible) {
      return;
    }
    hud.toggleWindow(winId);
  };
  input.onCloseWindows = () => {
    posePicker.close();
    hud.closeWindows();
  };

  $<HTMLButtonElement>("btn-connect").onclick = () => {
    net.connectAndLogin(inpUser.value.trim(), inpPass.value);
  };
  $<HTMLButtonElement>("btn-bf").onclick = () => {
    net.joinRubenBattleField();
  };
  $<HTMLButtonElement>("btn-udp").onclick = () => {
    net.connectUdpTunnel();
  };
  const submitChat = () => {
    const rawMsg = inpChat.value.trim();
    if (rawMsg.startsWith("/")) {
      void poseController.triggerSlashCommand(rawMsg, "village").then((matched) => {
        if (matched) {
          hud.appendChat(`[POSE] Executed ${rawMsg}`, "system");
          inpChat.value = "";
        } else if (net.sendChat(rawMsg)) {
          inpChat.value = "";
        } else {
          hud.appendChat(`[POSE] Unknown emote '${rawMsg}'. Try /sit, /stand, /hello, /laugh, /angry, /cry, /no, /bow, /dance.`, "system");
        }
      });
      return;
    }
    if (net.sendChat(inpChat.value)) {
      inpChat.value = "";
    } else {
      hud.appendChat("[CHAT] Open Net (O) and connect to send live KNC 0x0088 chat.", "system");
    }
  };
  $<HTMLButtonElement>("btn-chat").onclick = submitChat;
  inpChat.addEventListener("keydown", (e) => {
    if (e.key === "Enter") {
      submitChat();
      inpChat.blur();
    }
  });

  // Diagnostic handle for automated verification & telemetry inspection
  (window as any).__HEAV3NS__ = {
    bootMs,
    wasmBytes: core.byteLength,
    worldMeshes,
    clipNames,
    fxCount: fxManifest.fx_count,
    sfxCount: fxManifest.sfx_count,
    skillTreeCount: stManifest.skill_count,
    cashShopCount: csManifest.product_count,
    pvpStageCount: pvpManifest?.stage_count ?? 0,
    poseCount: poseManifest?.total_poses ?? 0,
    lobbyCharacterCount: lobbyManifest.character_count,
    getPose: () => pose,
    getPlayerHp: () => hud.getPlayerHp(),
    getPlayerHitstun: () => ({
      secs: playerHitstunSecs,
      inHitstun: Boolean(pose.in_hitstun),
      phase: pose.hit_reaction_phase ?? "none",
      kdGauge: pose.kd_gauge ?? 0,
      juggleCount: pose.juggle_count ?? 0,
      invulnerableSecs: pose.invulnerable_secs ?? 0,
      hitstopSecs: arenaHitstopSecs,
      activeAnimClip: renderer.getAnimationDiagnostics().activeClip,
    }),
    applyPlayerHitReaction: (req: import("./wasm/coreBridge.ts").HitReactionInput) => {
      const next = core.applyHitReaction(req);
      if (next) pose = next;
      return next;
    },
    getEpicNpcPose: () => activeEpicBrain?.getPose() ?? null,
    getCombatFrameDataStats: () => ({
      loaded: combatFrameData.isLoaded(),
      totalClips: combatFrameData.getManifest()?.total_clips ?? 0,
      activeFxCount: renderer.skillFx.getActiveFxCount(),
    }),
    getActiveWorldKey: () => renderer.getActiveWorldKey(),
    getRenderTelemetry: () => renderer.getTelemetry(),
    setQualityTier: (tier?: "high" | "balanced" | "mobile-lite") => renderer.setQualityTier(tier),
    hud,
    input,
    touchControls,
    net,
    renderer,
    skillAudio,
    skillTree,
    cashShop,
    pvpArena,
    inventory,
    lobby,
    poseController,
    posePicker,
    characterFactory,
    classFactory,
    classSkillFactory,
  };

  let lastT = performance.now();
  let frames = 0;
  let fps = 0;
  let fpsWindow = lastT;
  let lastNetSync = 0;

  function frame(now: number): void {
    const dt = Math.min((now - lastT) / 1000, 0.05);
    lastT = now;

    // Suspend 3D world loop while in Character Select / Create Lobby so only LobbyStage3D renders
    if (inLobby) {
      requestAnimationFrame(frame);
      return;
    }

    // Hitstop freeze frames: hold both fighters cleanly on contact so impacts feel weighty with zero sliding!
    const inHitstop = Boolean(activeEpicBrain && arenaHitstopSecs > 0);
    if (!inHitstop) {
      // Sample authentic per-frame Bip01.x forward root-motion delta along the 2.5D rail for the active hero
      const animDt = dt * (pose.anim_speed || 1.0);
      const rmDx =
        !pose.anim_loop && !pose.in_hitstun
          ? sampleRootMotionX(activeCombatMeta, pose.anim_clip, pose.anim_time + animDt) -
            sampleRootMotionX(activeCombatMeta, pose.anim_clip, pose.anim_time)
          : 0;

      const sampled = input.sample(dt, rmDx);
      // Defense-in-depth WASM sanitizer: visual-only heroes can never dispatch Z/X, skills, or awakening.
      if (activeCharacterProfile && !activeCharacterProfile.capabilities.combatEnabled) {
        sampled.attack_z = false;
        sampled.attack_x = false;
        sampled.skill_slot = 0;
        sampled.awake = false;
      }

      // Authoritative Rust WASM `stepPlayer` owns hitstun lockout, ballistic aerial launch, air-juggle,
      // single ground bounce, dead-stop knockdown, and wake-up standup!
      if (!pose.in_hitstun && activeEpicBrain) {
        // Elevation-aware anti-slide body pushbox: prevents grounded body overlap while allowing overhead launches & jump-overs!
        const npcP = activeEpicBrain.getPose();
        const npcDown =
          npcP.aiState === "ko" ||
          npcP.aiState === "down_landing" ||
          npcP.aiState === "down_ground" ||
          npcP.aiState === "standup";
        if (!npcDown && Math.abs(npcP.pos[1] - pose.pos[1]) < 95) {
          const dxToNpc = npcP.pos[0] - pose.pos[0];
          const absDx = Math.abs(dxToNpc);
          const npcDir = dxToNpc >= 0 ? 1 : -1;
          if (absDx <= 86) {
            if (sampled.move_x === npcDir) {
              sampled.move_x = 0;
              sampled.sprint = false;
            }
            if ((pose.is_right ? 1 : -1) === npcDir && (sampled.root_motion_dx ?? 0) > 0) {
              sampled.root_motion_dx = 0;
            }
          }
        }
      }

      if (
        !pose.in_hitstun &&
        (sampled.move_x !== 0 ||
          sampled.jump ||
          sampled.attack_z ||
          sampled.attack_x ||
          sampled.awake ||
          (sampled.skill_slot ?? 0) > 0)
      ) {
        renderer.forceClipPreview(null);
      }
      const nextPose = core.stepPlayer(sampled);
      if (nextPose) {
        pose = nextPose;
        if (pose.ground_slammed) {
          renderer.skillFx.spawnCombatImpactFx(pose.pos, "ground_slam", "HT_GROUND_HIT", pose.is_right);
          renderer.triggerImpactFeedback(0.14, false);
        }
        // Arena bungee/pit safety respawn when falling below stage SetLandHeight
        if (pose.pos[1] < activeStageLandHeight - 180) {
          pose = core.loadLineMap(activeStageWorldId, activeStageLineMap, activeStageSpawn);
          core.resetHitReaction();
          hud.appendChat("[ARENA] Ring-out! Respawned at Red Team spawn.", "combat");
        }
      }
    }

    // Step live Epic PvP Hero NPC AI & bidirectional 2.5D Hitbox/Hurtbox clash when in Arena!
    if (activeEpicBrain) {
      const clash = activeEpicBrain.step(
        dt,
        pose,
        activeCharacterProfile?.id,
        renderer.getPlayerWeaponTipWorldPosCm()
      );
      if (clash.playerHitReaction) {
        const hitPose = core.applyHitReaction(clash.playerHitReaction);
        if (hitPose) {
          pose = hitPose;
        }
      }
      if (clash.npcGroundSlammed) {
        renderer.skillFx.spawnCombatImpactFx(
          clash.npcPose.pos,
          "ground_slam",
          "HT_GROUND_HIT",
          clash.npcPose.isRight
        );
        renderer.triggerImpactFeedback(0.12, false);
      }
      playerHitstunSecs = pose.in_hitstun ? Math.max(0.05, clash.playerHitstunSecs) : 0;
      arenaHitstopSecs = clash.hitstopSecs;
      renderer.setPlayerHitstun(null, -1);
      renderer.epicNpc.update(clash.npcPose, inHitstop ? 0 : dt);
      renderer.updateCombatDebugBoxes(clash.debugBoxes);
      if (clash.npcTookDamage > 0) {
        const hitPos = clash.npcImpactPos ?? clash.npcPose.pos;
        const isBig = pose.is_special_active || clash.npcTookDamage >= 700;
        const impactKind =
          clash.npcReactionApplied === "launch"
            ? "launch"
            : clash.npcReactionApplied === "air_juggle"
              ? "air_juggle"
              : clash.npcReactionApplied === "knockdown" || clash.npcReactionApplied === "fly_knockdown"
                ? "knockdown"
                : clash.npcReactionApplied === "heavy"
                  ? "heavy"
                  : "hit";
        renderer.skillFx.spawnCombatImpactFx(
          hitPos,
          impactKind,
          clash.npcHitType ?? "HT_SWORD_SLASH",
          pose.is_right
        );
        damageOverlay.spawnAtWorld(
          hitPos,
          `${clash.npcTookDamage.toLocaleString()}${isBig ? "!" : ""}`,
          isBig ? "player-crit" : "player-hit",
          renderer.camera
        );
        if (clash.npcReactionCallout) {
          damageOverlay.spawnAtWorld(
            [hitPos[0], hitPos[1] + 58, hitPos[2]],
            clash.npcReactionCallout,
            "callout",
            renderer.camera
          );
        }
        renderer.triggerImpactFeedback(isBig ? 0.14 : 0.06, false);
        hud.appendChat(
          `[HIT] Dealt ${clash.npcTookDamage.toLocaleString()} DMG to ${clash.npcPose.name} (${clash.npcPose.hp.toLocaleString()}/${clash.npcPose.maxHp.toLocaleString()} HP)${clash.npcReactionCallout ? ` · ${clash.npcReactionCallout}` : ""}`,
          "combat"
        );
      }
      if (clash.playerTookDamage > 0) {
        syncPlayerArenaHpBar(clash.playerHp, clash.playerMaxHp);
        const hitPos = clash.playerImpactPos ?? pose.pos;
        const pKind =
          clash.playerHitReaction?.kind === "launch"
            ? "launch"
            : clash.playerHitReaction?.kind === "air_juggle"
              ? "air_juggle"
              : clash.playerHitReaction?.kind === "knockdown" ||
                  clash.playerHitReaction?.kind === "fly_knockdown"
                ? "knockdown"
                : clash.playerHitReaction?.kind === "heavy"
                  ? "heavy"
                  : "hit";
        renderer.skillFx.spawnCombatImpactFx(
          hitPos,
          pKind,
          clash.playerHitType ?? "HT_SWORD_SLASH",
          clash.npcPose.isRight
        );
        damageOverlay.spawnAtWorld(
          hitPos,
          `-${clash.playerTookDamage.toLocaleString()}`,
          "npc-hit",
          renderer.camera
        );
        if (clash.playerReactionCallout) {
          damageOverlay.spawnAtWorld(
            [hitPos[0], hitPos[1] + 58, hitPos[2]],
            clash.playerReactionCallout,
            "callout",
            renderer.camera
          );
        }
        damageOverlay.flashPlayerHit();
        renderer.triggerImpactFeedback(clash.playerTookDamage >= 600 ? 0.2 : 0.1, true);
        hud.appendChat(
          `[DAMAGE] ${clash.npcPose.name} hit you for ${clash.playerTookDamage.toLocaleString()} DMG! (${clash.playerHp.toLocaleString()}/${clash.playerMaxHp.toLocaleString()} HP)${clash.playerReactionCallout ? ` · ${clash.playerReactionCallout}` : ""}`,
          "combat"
        );
      }
      if (clash.npcCastSkillName) {
        if (clash.npcCastFxAction) {
          renderer.skillFx.spawnNpcSkillFx(
            clash.npcCastFxAction,
            clash.npcPose.pos,
            clash.npcPose.tangent,
            clash.npcPose.isRight
          );
        }
        hud.appendChat(
          `[EPIC NPC] ${clash.npcPose.name} activates ${clash.npcCastSkillName}!`,
          "combat"
        );
      }
      if (clash.npcKoTriggered) {
        damageOverlay.spawnAtWorld(clash.npcPose.pos, "KO!", "ko", renderer.camera);
        hud.appendChat(
          `[KO] You defeated ${clash.npcPose.name}! Score: RED ${activeEpicBrain.redScore} - ${activeEpicBrain.blueScore} BLUE`,
          "combat"
        );
      }
      if (clash.playerKoTriggered) {
        damageOverlay.spawnAtWorld(pose.pos, "K.O.!", "ko", renderer.camera);
        pose = core.loadLineMap(activeStageWorldId, activeStageLineMap, activeStageSpawn);
        core.resetHitReaction();
        playerHitstunSecs = 0;
        arenaHitstopSecs = 0;
        renderer.setPlayerHitstun(null, -1);
        syncPlayerArenaHpBar(clash.playerMaxHp, clash.playerMaxHp);
        hud.appendChat(
          `[KO] ${clash.npcPose.name} scored a KO! Respawned at Red Team spawn (RED ${activeEpicBrain.redScore} - ${activeEpicBrain.blueScore} BLUE)`,
          "combat"
        );
      }
      if (clash.matchWinner || clash.npcTookDamage > 0 || clash.playerTookDamage > 0 || now - lastEpicHpUiSync >= 140) {
        lastEpicHpUiSync = now;
        pvpArena.syncEpicNpcClash(
          clash.npcPose,
          activeEpicBrain.redScore,
          activeEpicBrain.blueScore,
          clash.matchWinner
        );
      }
    }

    renderer.update(pose, dt, inHitstop);
    if (posePicker.isVisible()) {
      const studioOpen = document.body.classList.contains("boutique-open");
      if (!studioOpen && (Math.abs(pose.vel[0]) > 15 || !pose.on_ground || !pose.anim_loop)) {
        posePicker.close();
      } else {
        posePicker.syncAnchor(renderer.getPlayerScreenAnchor());
      }
    }
    skillAudio.update(pose);
    hud.update(pose, dt);
    touchControls.update(pose);

    if (now - lastNetSync >= 200) {
      lastNetSync = now;
      if (net.inBattleField) {
        net.sendBattleFieldPos(pose.pos[0], pose.pos[1], pose.pos[2]);
      }
      if (net.activeUnit) {
        net.sendUdp({
          cmd: "BroadcastPose",
          unit_uid: net.activeUnit.unit_uid,
          now_state: pose.udp_state,
          sub_state: 0,
          pos: pose.pos,
          line_index: pose.line_index,
          hp: net.activeUnit.total_hp,
          mp: pose.mp,
          is_right: pose.is_right,
        });
      }
    }

    frames += 1;
    if (now - fpsWindow >= 500) {
      fps = Math.round((frames * 1000) / (now - fpsWindow));
      frames = 0;
      fpsWindow = now;
      poseLine.innerHTML = `Line <b>#${pose.line_index}</b> · <b>${pose.anim_clip}</b>`;
      perfLine.innerHTML = `<b>${fps}</b> FPS`;
    }

    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
}

bootstrap().catch((err) => {
  bootBadge.textContent = "ERROR";
  bootBadge.className = "el-status-pill";
  console.error(err);
});
