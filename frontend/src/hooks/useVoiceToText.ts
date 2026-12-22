"use client";

/**
 * Compatibility adapter over the single shared `useVoiceInput` hook.
 */
export {
  useVoiceInput as useVoiceToText,
  type UseVoiceInputOptions as UseVoiceToTextOptions,
  type VoiceState,
  type VoiceLangMode,
  type SupportedSpeechLang,
} from "@/hooks/useVoiceInput";
