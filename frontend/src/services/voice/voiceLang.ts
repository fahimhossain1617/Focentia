export type VoiceLangMode = "auto" | "bn" | "en";
export type SupportedSpeechLang = VoiceLangMode | "bn-BD" | "en-US";

const STORAGE_KEY = "focentia_voice_lang";
const LEGACY_STORAGE_KEY = "focusforge_speech_lang";

export function normalizeVoiceLangMode(raw: unknown): VoiceLangMode {
  if (typeof raw !== "string") return "auto";
  const val = raw.trim().toLowerCase();
  if (val === "bn" || val === "bn-bd" || val.startsWith("bn-")) return "bn";
  if (val === "en" || val === "en-us" || val.startsWith("en-")) return "en";
  return "auto";
}

export function loadSavedVoiceLangMode(fallback: VoiceLangMode = "auto"): VoiceLangMode {
  if (typeof window === "undefined") return fallback;
  try {
    const saved = localStorage.getItem(STORAGE_KEY) || localStorage.getItem(LEGACY_STORAGE_KEY);
    if (saved) {
      return normalizeVoiceLangMode(saved);
    }
  } catch {
    /* ignore */
  }
  return fallback;
}

export function saveVoiceLangMode(mode: VoiceLangMode): void {
  if (typeof window === "undefined") return;
  try {
    localStorage.setItem(STORAGE_KEY, mode);
  } catch {
    /* ignore */
  }
}

export function getNextVoiceLangMode(current: VoiceLangMode): VoiceLangMode {
  const order: VoiceLangMode[] = ["auto", "bn", "en"];
  const idx = order.indexOf(current);
  return order[(idx + 1) % order.length];
}

export function getVoiceLangLabel(mode: VoiceLangMode): string {
  switch (mode) {
    case "bn":
      return "বাংলা";
    case "en":
      return "EN";
    case "auto":
    default:
      return "Auto";
  }
}

/**
 * BCP-47 language code for legacy callers.
 */
export function resolveSpeechRecognitionLang(lang: SupportedSpeechLang | string | undefined): string {
  const mode = normalizeVoiceLangMode(lang);
  if (mode === "en") return "en-US";
  if (mode === "bn") return "bn-BD";
  return "auto";
}

export function resolveGroqWhisperLang(
  lang: SupportedSpeechLang | string | undefined
): "bn" | "en" | undefined {
  const mode = normalizeVoiceLangMode(lang);
  if (mode === "bn") return "bn";
  if (mode === "en") return "en";
  return undefined;
}
