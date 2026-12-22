/**
 * Shareable PNG Story Room Invite Card Generator (`storyInviteCard.ts`).
 *
 * Composes a crisp `1200×630` social-ready invitation card for any active
 * Roleplay / Story Room using the room's title, code, mood palette, theme,
 * stage name, and cast count — zero server dependency.
 */

export interface StoryInviteCardInput {
  title: string;
  roomCode: string;
  themeLabel: string;
  moodLabel: string;
  stageName: string;
  castCount: number;
  maxCast: number;
  accentHex?: string;
}

export function buildStoryInviteSummary(input: StoryInviteCardInput): string {
  const safeTitle = String(input.title || "Astral Gathering").trim().slice(0, 48);
  const safeCode = String(input.roomCode || "#H3-101").trim().slice(0, 16);
  return `${safeTitle} · ${safeCode} · ${input.moodLabel} (${input.castCount}/${input.maxCast})`;
}

export function downloadStoryInviteCardPng(input: StoryInviteCardInput): boolean {
  if (typeof document === "undefined") return false;
  const canvas = document.createElement("canvas");
  canvas.width = 1200;
  canvas.height = 630;
  const ctx = canvas.getContext("2d");
  if (!ctx) return false;

  const accent = input.accentHex || "#7dd3fc";

  const bg = ctx.createLinearGradient(0, 0, 1200, 630);
  bg.addColorStop(0, "#081229");
  bg.addColorStop(0.55, "#191542");
  bg.addColorStop(1, "#0b1f3a");
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, 1200, 630);

  // Soft celestial glow halo
  const glow = ctx.createRadialGradient(960, 150, 20, 960, 150, 440);
  glow.addColorStop(0, `${accent}44`);
  glow.addColorStop(1, "rgba(0,0,0,0)");
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, 1200, 630);

  // Outer gilded frame
  ctx.strokeStyle = "rgba(250, 204, 21, 0.55)";
  ctx.lineWidth = 4;
  ctx.strokeRect(36, 36, 1128, 558);
  ctx.strokeStyle = "rgba(125, 211, 252, 0.28)";
  ctx.lineWidth = 1.5;
  ctx.strokeRect(48, 48, 1104, 534);

  // Header kicker
  ctx.fillStyle = "#fde68a";
  ctx.font = '700 22px "Segoe UI", system-ui, sans-serif';
  ctx.fillText("✦ HEAV3NS · STORY ROOM INVITATION", 92, 124);

  // Room title
  ctx.fillStyle = "#f8fafc";
  ctx.font = '800 58px Georgia, "Times New Roman", serif';
  const title = String(input.title || "Astral Gathering").trim().slice(0, 28);
  ctx.fillText(title, 92, 232);

  // Subtitle / stage & mood
  ctx.fillStyle = "#bae6fd";
  ctx.font = '600 28px "Segoe UI", system-ui, sans-serif';
  ctx.fillText(`${input.stageName}  ·  ${input.themeLabel}  ·  ${input.moodLabel}`, 92, 294);

  // Invite code pill
  ctx.fillStyle = "rgba(15, 23, 42, 0.85)";
  ctx.fillRect(92, 356, 360, 96);
  ctx.strokeStyle = accent;
  ctx.lineWidth = 3;
  ctx.strokeRect(92, 356, 360, 96);
  ctx.fillStyle = "#94a3b8";
  ctx.font = '700 16px "Segoe UI", system-ui, sans-serif';
  ctx.fillText("ROOM CODE", 120, 390);
  ctx.fillStyle = "#fef9c3";
  ctx.font = '800 38px "Courier New", monospace';
  ctx.fillText(String(input.roomCode || "#H3-101").slice(0, 12), 120, 432);

  // Cast badge
  ctx.fillStyle = "#e2e8f0";
  ctx.font = '600 24px "Segoe UI", system-ui, sans-serif';
  ctx.fillText(`Cast Seats: ${input.castCount} / ${input.maxCast}`, 488, 412);

  // Footer
  ctx.fillStyle = "rgba(226, 232, 240, 0.72)";
  ctx.font = '500 20px "Segoe UI", system-ui, sans-serif';
  ctx.fillText("Open Story Rooms (T) in Astralyn and enter the room code to join the scene.", 92, 536);

  try {
    const a = document.createElement("a");
    a.href = canvas.toDataURL("image/png");
    a.download = `heav3ns_room_${String(input.roomCode || "invite").replace(/[^a-zA-Z0-9_-]/g, "")}.png`;
    a.click();
    return true;
  } catch {
    return false;
  }
}
