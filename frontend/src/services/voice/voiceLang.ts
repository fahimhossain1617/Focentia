export type SupportedSpeechLang = "bn-BD" | "en-US" | "auto" | "bn" | "en";

/**
 * BCP-47 language code for UI and dictation state.
 */
export function resolveSpeechRecognitionLang(lang: SupportedSpeechLang | string | undefined): string {
  if (lang === "en" || lang === "en-US") {
    return "en-US";
  }
  return "bn-BD";
}

/**
 * ISO-639-1 language code for Groq Whisper (`whisper-large-v3`).
 * - Bangla selected -> "bn"
 * - English selected -> "en"
 * - "auto" -> undefined (let Whisper auto-detect)
 */
export function resolveGroqWhisperLang(
  lang: SupportedSpeechLang | string | undefined
): "bn" | "en" | undefined {
  if (!lang) return undefined;
  const normalized = String(lang).trim().toLowerCase();
  if (normalized === "bn" || normalized === "bn-bd" || normalized.startsWith("bn-")) {
    return "bn";
  }
  if (normalized === "en" || normalized === "en-us" || normalized.startsWith("en-")) {
    return "en";
  }
  return undefined;
}
