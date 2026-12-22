"use client";

import React, { type RefObject } from "react";
import { Mic, Square, Languages } from "lucide-react";
import { useVoiceInput } from "@/hooks/useVoiceInput";
import { getVoiceLangLabel } from "@/services/voice/voiceLang";
import VoiceWaveform from "@/components/voice/VoiceWaveform";
import VoiceStatusStrip from "@/components/voice/VoiceStatusStrip";
import { useAppContext } from "../../context/AppContext";

interface DiaryVoiceInputProps {
  editorRef?: RefObject<HTMLTextAreaElement | null>;
  value?: string;
  onValueChange?: (next: string) => void;
  onInsertText?: (text: string) => void;
  onError?: (err: string) => void;
}

export default function DiaryVoiceInput({
  editorRef,
  value = "",
  onValueChange,
  onInsertText,
  onError,
}: DiaryVoiceInputProps) {
  const { showToast, isOnline, state } = useAppContext();
  const isSystemBn = state.lang === "bn";

  const {
    voiceState,
    isListening,
    isStarting,
    isTranscribing,
    hasError,
    error,
    errorKind,
    canRetry,
    isSupported,
    languageMode,
    analyserNode,
    startListening,
    stopListening,
    cycleLanguageMode,
    retryTranscription,
    dismissError,
    openMicPermissionSettings,
  } = useVoiceInput({
    uiLang: isSystemBn ? "bn" : "en",
    editorRef,
    currentValue: value,
    onValueChange: (nextVal) => {
      if (onValueChange) {
        onValueChange(nextVal);
      } else if (onInsertText) {
        onInsertText(nextVal);
      }
    },
    onError: (err) => {
      onError?.(err);
    },
  });

  const handleToggle = () => {
    if (isListening) {
      void stopListening();
      return;
    }
    if (isStarting || isTranscribing) return;
    if (!isOnline) {
      const msg = isSystemBn
        ? "আপনি বর্তমানে অফলাইনে আছেন। ভয়েস ইনপুটের জন্য ইন্টারনেট প্রয়োজন।"
        : "You are currently offline. Voice input needs internet.";
      showToast(msg, "error");
      onError?.(msg);
      return;
    }
    void startListening();
  };

  const isBn = isSystemBn || languageMode === "bn";
  const langLabel = getVoiceLangLabel(languageMode);

  if (!isSupported) return null;

  return (
    <div className={`voice-input flex flex-wrap items-center gap-1.5 relative ${isListening ? "is-listening" : ""}`}>
      {/* Mic / Stop / Transcribing Spinner Button */}
      <button
        type="button"
        onClick={handleToggle}
        aria-busy={isTranscribing}
        className={`w-8 h-8 sm:w-9 sm:h-9 rounded-xl flex items-center justify-center cursor-pointer shadow-xs ${
          isListening || isTranscribing
            ? "bg-[var(--primary)] text-[var(--on-primary)]"
            : "bg-[var(--surface-muted)] border border-[var(--border)] text-[var(--text-muted)] hover:bg-[var(--secondary-soft)] hover:text-[var(--text)]"
        }`}
        title={
          isTranscribing
            ? isBn
              ? "ট্রান্সক্রাইব হচ্ছে..."
              : "Transcribing..."
            : isListening
            ? isBn
              ? "ভয়েস থামান"
              : "Stop Voice"
            : isBn
            ? "ভয়েস ইনপুট"
            : "Voice Input"
        }
        aria-label={isTranscribing ? "Transcribing" : isListening ? "Stop voice dictation" : "Start voice dictation"}
      >
        {isTranscribing ? (
          <svg
            className="w-[18px] h-[18px] animate-spin"
            viewBox="0 0 24 24"
            fill="none"
            aria-hidden="true"
          >
            <circle
              cx="12"
              cy="12"
              r="9"
              stroke="rgba(255, 255, 255, 0.28)"
              strokeWidth="2.8"
            />
            <path
              d="M12 3a9 9 0 0 1 9 9"
              stroke="#FFFFFF"
              strokeWidth="2.8"
              strokeLinecap="round"
            />
          </svg>
        ) : isListening ? (
          <Square size={13} fill="currentColor" />
        ) : (
          <Mic size={16} strokeWidth={1.8} />
        )}
      </button>

      {/* Language Selector (Auto / বাংলা / EN) */}
      <button
        type="button"
        onClick={cycleLanguageMode}
        className="h-8 sm:h-9 px-2.5 rounded-xl border border-[var(--border)] bg-[var(--surface-muted)] hover:bg-[var(--secondary-soft)] text-[var(--text)] flex items-center gap-1.5 text-[13px] font-semibold transition-all cursor-pointer shadow-xs select-none"
        title={isBn ? `ভয়েস ভাষা: ${langLabel}` : `Voice language: ${langLabel}`}
        aria-label={`Voice language ${langLabel}`}
      >
        <Languages size={12} className="text-[var(--secondary-ink)] shrink-0" />
        <span>{langLabel}</span>
      </button>

      {isListening && (
        <div className="w-28 sm:w-36 h-[32px] flex items-center">
          <VoiceWaveform active={isListening} analyserNode={analyserNode} />
        </div>
      )}

      {hasError && (
        <VoiceStatusStrip
          voiceState={voiceState}
          error={error}
          errorKind={errorKind}
          canRetry={canRetry}
          isBn={isBn}
          onRetry={() => void retryTranscription()}
          onDismissError={dismissError}
          onOpenSettings={() => void openMicPermissionSettings()}
        />
      )}
    </div>
  );
}
