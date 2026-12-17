/**
 * Shared Character Profile Builder (`baseCharacter.ts`).
 *
 * Hydrates a validated `CharacterRuntimeProfile` from a `CharacterModuleSpec`
 * and its extracted KOM `LobbyCharacterTemplate` record.
 */
import type { LobbyCharacterTemplate } from "../lobby/types.ts";
import type { EquippedSlotInfo } from "../ui/skillTreeUi.ts";
import type {
  CharacterAudioCue,
  CharacterModuleSpec,
  CharacterRuntimeProfile,
  CharacterSkillEntry,
} from "./types.ts";

export function parseHexRgb(hex: string): [number, number, number] {
  const clean = hex.replace(/^#/, "").trim();
  if (clean.length === 6) {
    const n = Number.parseInt(clean, 16);
    if (!Number.isNaN(n)) {
      return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
    }
  }
  return [0.99, 0.88, 0.28];
}

function joinAssetUrl(baseUrl: string, relPath?: string): string {
  if (!relPath) return "";
  if (relPath.startsWith("/") || relPath.startsWith("http")) return relPath;
  const trimmed = baseUrl.replace(/\/+$/, "");
  return `${trimmed}/${relPath.replace(/^\/+/, "")}`;
}

export function buildCharacterRuntimeProfile(
  spec: CharacterModuleSpec,
  tpl: LobbyCharacterTemplate,
  baseUrl = "/staging/assets"
): CharacterRuntimeProfile {
  const accentHex = tpl.accent || "#fde047";
  const accentRgb = parseHexRgb(accentHex);

  const slots: CharacterSkillEntry[] = [];
  const equippedSlots: EquippedSlotInfo[] = [];
  const clipToDisplayName: Record<string, string> = {};

  for (const sk of tpl.skills ?? []) {
    const iconUrl = sk.icon
      ? joinAssetUrl(baseUrl, sk.icon)
      : joinAssetUrl(baseUrl, "ui/icon_mega_slash.png");
    const voiceUrl = sk.voice ? joinAssetUrl(baseUrl, sk.voice) : "";
    const skillId = tpl.unitClass * 1000 + sk.slot;

    const duration = typeof sk.duration === "number" && sk.duration > 0.2 ? sk.duration : 1.5;

    slots.push({
      slot: sk.slot,
      skillId,
      canonClip: sk.canonClip,
      name: sk.name,
      mpCost: sk.mpCost,
      cooldown: sk.cooldown,
      duration,
      iconUrl,
      voiceUrl,
    });
    equippedSlots.push({
      hudSlotIndex: sk.slot - 1,
      skillId,
      playableSlot: sk.slot,
      name: sk.name,
      mpCost: sk.mpCost,
      cooldown: sk.cooldown,
      duration,
      iconUrl,
      recovered: true,
      recoveredClip: sk.canonClip,
    });
    if (sk.canonClip) {
      clipToDisplayName[sk.canonClip] = sk.name;
    }
  }

  const timelines: Record<string, CharacterAudioCue[]> = {};
  for (const [clipName, rawCues] of Object.entries(tpl.audioTimelines ?? {})) {
    timelines[clipName] = rawCues
      .filter((c) => Boolean(c.path))
      .map((c) => ({
        time: c.time,
        url: joinAssetUrl(baseUrl, c.path),
        ogg: c.ogg,
        isVoice: Boolean(c.isVoice),
        rate: typeof c.rate === "number" ? c.rate : 100,
      }));
  }

  const buttonUrl = joinAssetUrl(baseUrl, tpl.buttonImage);
  const portraitUrl = spec.portraitOverrideUrl
    ? joinAssetUrl(baseUrl, spec.portraitOverrideUrl)
    : buttonUrl || joinAssetUrl(baseUrl, "ui/portrait_elsword.png");

  return {
    id: tpl.id,
    archetype: spec.archetype,
    unitClass: tpl.unitClass,
    unitClassKey: tpl.unitClassKey,
    name: tpl.name,
    title: tpl.title,
    defaultClassTitle: spec.defaultClassTitle,
    weaponLabel: tpl.weaponLabel,
    accentHex,
    meshes: {
      lobbyGlbUrl: joinAssetUrl(baseUrl, tpl.lobbyGlb),
      fieldGlbUrl: joinAssetUrl(baseUrl, tpl.fieldGlb || "elsword_swordman.glb"),
      combatMetaUrl: tpl.combatMeta ? joinAssetUrl(baseUrl, tpl.combatMeta) : null,
      bgUrl: joinAssetUrl(baseUrl, tpl.bgImage),
      buttonUrl,
      buttonOverUrl: joinAssetUrl(baseUrl, tpl.buttonOverImage || tpl.buttonImage),
      portraitUrl,
      cutinUrl: tpl.cutinImage
        ? joinAssetUrl(baseUrl, tpl.cutinImage)
        : joinAssetUrl(baseUrl, "ui/cutin_elsword_1.png"),
      boneCount: tpl.bones,
      waitClip: tpl.waitClip,
      readyClip: tpl.readyClip,
    },
    skills: {
      slots,
      equippedSlots,
      clipToDisplayName,
      awakeDuration:
        typeof tpl.awakeDuration === "number" && tpl.awakeDuration > 0.4 ? tpl.awakeDuration : 1.2,
      baseComboPhysics: tpl.baseComboPhysics ?? {},
      skillPhysics: tpl.skillPhysics ?? {},
    },
    voices: {
      timelines,
    },
    fx: {
      mode: spec.fxMode,
      accentHex,
      accentRgb,
      weaponAttachBone: spec.weaponAttachBone,
      supportsArmageddonBuff: spec.supportsArmageddonBuff,
      supportsSlashTrace: spec.supportsSlashTrace,
    },
    capabilities: {
      playableInField: Boolean(tpl.playableInField && tpl.fieldGlb),
      combatEnabled: spec.combatEnabled !== undefined ? spec.combatEnabled : true,
      pvpEligible:
        spec.pvpEligible !== undefined
          ? spec.pvpEligible
          : tpl.pvpEligible !== false,
      pvpRestrictionReason:
        spec.pvpEligible === false || tpl.pvpEligible === false
          ? spec.pvpRestrictionReason ??
            tpl.pvpRestrictionReason ??
            "Visual Showcase Only — Z/X attacks, skills, and PvP Arena are disabled for this character."
          : null,
      supportsGearManifestSwap: spec.supportsGearManifestSwap,
      supportsSkillTreeCustomEquip: spec.supportsSkillTreeCustomEquip,
      supportsArmageddonBuff: spec.supportsArmageddonBuff,
      supportsSlashTrace: spec.supportsSlashTrace,
      hasCustomCutinByClip: spec.hasCustomCutinByClip,
    },
  };
}
