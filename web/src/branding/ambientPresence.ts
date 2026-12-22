/**
 * Time-Reactive Welcome & Session Greeting Helper (`ambientPresence.ts`).
 *
 * Personalizes the player's arrival in Astralyn with warm, time-of-day
 * greetings and subtle atmosphere suggestions matched to their local clock.
 */

export function getSessionMoodLabel(hour: number): string {
  const h = ((Math.floor(Number.isFinite(hour) ? hour : 12) % 24) + 24) % 24;
  if (h >= 5 && h < 11) return "Dawn Horizon";
  if (h >= 11 && h < 17) return "Sunlit Skies";
  if (h >= 17 && h < 21) return "Golden Dusk";
  return "Starlight Watch";
}

export function getTimeOfDayGreeting(
  hour: number,
  nickname: string,
  realmName: string
): string {
  const h = ((Math.floor(Number.isFinite(hour) ? hour : 12) % 24) + 24) % 24;
  const safeName = String(nickname || "Traveler").trim() || "Traveler";
  const safeRealm = String(realmName || "Sylphwood Haven").trim() || "Sylphwood Haven";
  if (h >= 5 && h < 12) {
    return `Good morning, ${safeName} — early light drifts across ${safeRealm}.`;
  }
  if (h >= 12 && h < 17) {
    return `Good afternoon, ${safeName} — the breezes of ${safeRealm} welcome you.`;
  }
  if (h >= 17 && h < 21) {
    return `Good evening, ${safeName} — lanterns are waking along ${safeRealm}.`;
  }
  return `Starlight greets you, ${safeName} — ${safeRealm} is calm tonight.`;
}
