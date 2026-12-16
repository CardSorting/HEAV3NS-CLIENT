/**
 * Shared Character Profile Builder (`baseCharacter.ts`).
 *
 * Hydrates a validated `CharacterRuntimeProfile` from a `CharacterModuleSpec`
 * and its extracted KOM `LobbyCharacterTemplate` record.
 */
import type { LobbyCharacterTemplate } from "../lobby/types.ts";
import type { EquippedSlotInfo } from "../ui/skillTreeUi.ts";
import type {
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
  const skillVoiceByClip: Record<string, string> = {};

  for (const sk of tpl.skills ?? []) {
    const iconUrl = sk.icon
      ? joinAssetUrl(baseUrl, sk.icon)
      : joinAssetUrl(baseUrl, "ui/icon_mega_slash.png");
    const voiceUrl = sk.voice ? joinAssetUrl(baseUrl, sk.voice) : "";
    const skillId = tpl.unitClass * 1000 + sk.slot;

    slots.push({
      slot: sk.slot,
      skillId,
      canonClip: sk.canonClip,
      name: sk.name,
      mpCost: sk.mpCost,
      cooldown: sk.cooldown,
      iconUrl,
      voiceUrl,
    });
    equippedSlots.push({
      hudSlotIndex: sk.slot - 1,
      skillId,
      playableSlot: sk.slot,
      name: sk.name,
      mpCost: sk.mpCost,
      iconUrl,
    });
    if (sk.canonClip) {
      clipToDisplayName[sk.canonClip] = sk.name;
      if (voiceUrl) {
        skillVoiceByClip[sk.canonClip] = voiceUrl;
      }
    }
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
    },
    voices: {
      useElswordTimeline: spec.useElswordAudioTimeline,
      awakeUrl: joinAssetUrl(baseUrl, tpl.voices?.awake),
      attackUrls: (tpl.voices?.attack ?? []).map((p) => joinAssetUrl(baseUrl, p)).filter(Boolean),
      skillVoiceByClip,
    },
    fx: {
      mode: spec.fxMode,
      accentHex,
      accentRgb,
      weaponAttachBone: spec.weaponAttachBone,
      supportsArmageddonBuff: spec.supportsArmageddonBuff,
    },
    capabilities: {
      playableInField: Boolean(tpl.playableInField && tpl.fieldGlb),
      supportsGearManifestSwap: spec.supportsGearManifestSwap,
      supportsSkillTreeCustomEquip: spec.supportsSkillTreeCustomEquip,
      supportsArmageddonBuff: spec.supportsArmageddonBuff,
      hasCustomCutinByClip: spec.hasCustomCutinByClip,
    },
  };
}
