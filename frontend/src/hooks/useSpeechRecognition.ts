"use client";

/**
 * Compatibility adapter over the single shared `useVoiceInput` hook.
 */
export {
  useVoiceInput as useSpeechRecognition,
  type UseVoiceInputOptions as UseSpeechRecognitionProps,
  type VoiceState,
  type VoiceLangMode,
  type SupportedSpeechLang as SpeechLanguage,
} from "@/hooks/useVoiceInput";
