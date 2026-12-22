export const FOCUS_PAUSE_MOTIVATIONS_EN = [
  "Stay a little longer. This focus is building your future.",
  "You are closer than you think. Finish this round.",
  "Small focus today, big result later.",
] as const;

export const FOCUS_PAUSE_MOTIVATIONS_BN = [
  "আর একটু থাকো। এই মনোযোগটাই তোমাকে সামনে নিয়ে যাচ্ছে।",
  "তুমি যতটা ভাবছ তার চেয়ে কাছে আছ। এই রাউন্ডটা শেষ করো।",
  "আজকের ছোট্ট মনোযোগই কাল বড় ফল দেবে।",
] as const;

export function getFocusPauseMotivation(lang: "en" | "bn", index: number): string {
  const pool = lang === "bn" ? FOCUS_PAUSE_MOTIVATIONS_BN : FOCUS_PAUSE_MOTIVATIONS_EN;
  const safeIndex = Math.abs(Math.floor(index)) % pool.length;
  return pool[safeIndex];
}
