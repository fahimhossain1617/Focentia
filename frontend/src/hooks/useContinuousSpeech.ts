"use client";

/**
 * Compatibility adapter over the single shared `useVoiceInput` hook.
 * All voice entry points use `useVoiceInput`.
 */
export {
  useVoiceInput as useContinuousSpeech,
  type UseVoiceInputOptions as UseContinuousSpeechOptions,
  type VoiceState,
  type VoiceLangMode,
  type SupportedSpeechLang,
} from "@/hooks/useVoiceInput";
