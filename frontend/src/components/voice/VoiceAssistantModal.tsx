"use client";

import React, { useEffect, useState, useRef, useCallback } from "react";
import { createPortal } from "react-dom";
import { X, Mic, Square, Languages } from "lucide-react";
import { VoiceOrbCanvas } from "./VoiceOrbCanvas";
import { VoiceBottomArc } from "./VoiceBottomArc";
import { useAudioAnalyzer } from "./useAudioAnalyzer";
import { useVoiceInput } from "@/hooks/useVoiceInput";
import { getVoiceLangLabel } from "@/services/voice/voiceLang";
import VoiceStatusStrip from "./VoiceStatusStrip";
import { useAppContext } from "@/context/AppContext";
import { useTranslation } from "@/hooks/useTranslation";
import styles from "./voice-assistant.module.css";

interface VoiceAssistantModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSpeechResult?: (text: string) => void;
  language?: "bn" | "en" | "auto";
  themeMode?: "light" | "dark";
}

export const VoiceAssistantModal: React.FC<VoiceAssistantModalProps> = ({
  isOpen,
  onClose,
  onSpeechResult,
  language,
  themeMode,
}) => {
  const [mounted, setMounted] = useState(false);
  const [capturedText, setCapturedText] = useState("");
  const { state, showToast, isOnline } = useAppContext();
  const { lang } = useTranslation();
  const activeTheme = themeMode || (state?.theme?.mode === "light" ? "light" : "dark");
  const isLight = activeTheme === "light";

  const onSpeechResultRef = useRef(onSpeechResult);
  useEffect(() => {
    onSpeechResultRef.current = onSpeechResult;
  }, [onSpeechResult]);

  useEffect(() => {
    setMounted(true);
  }, []);

  const {
    voiceState,
    isListening,
    isTranscribing,
    hasError,
    error: speechError,
    errorKind,
    canRetry,
    languageMode,
    mediaStream,
    setLanguageMode,
    cycleLanguageMode,
    startListening,
    stopListening,
    retryTranscription,
    dismissError,
    abortListening,
    openMicPermissionSettings,
  } = useVoiceInput({
    uiLang: lang,
    onTranscript: (meta) => {
      const clean = (meta.text || "").trim();
      if (clean) {
        setCapturedText(clean);
        onSpeechResultRef.current?.(clean);
      }
      onClose();
    },
  });

  const { smoothedAmplitudeRef } = useAudioAnalyzer(
    isOpen && isOnline && isListening,
    false,
    mediaStream
  );

  const startRef = useRef(startListening);
  const stopRef = useRef(stopListening);
  const abortRef = useRef(abortListening);
  useEffect(() => {
    startRef.current = startListening;
    stopRef.current = stopListening;
    abortRef.current = abortListening;
  });

  useEffect(() => {
    if (!isOpen) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, [isOpen]);

  useEffect(() => {
    if (isOpen) {
      if (!isOnline) {
        showToast(
          lang === "bn" ? "আপনি বর্তমানে অফলাইনে আছেন।" : "You are currently offline.",
          "error"
        );
        onClose();
        return;
      }
      setCapturedText("");
      if (language) {
        setLanguageMode(language);
      }
      void startRef.current();
    } else {
      abortRef.current();
    }
    return () => {
      abortRef.current();
    };
  }, [isOpen, isOnline, onClose, showToast, lang, language, setLanguageMode]);

  const handleStopAndInsert = useCallback(async () => {
    if (isListening) {
      await stopRef.current();
    } else if (!isTranscribing) {
      onClose();
    }
  }, [isListening, isTranscribing, onClose]);

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        abortRef.current();
        onClose();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen || !mounted) return null;

  const isBn = lang === "bn" || languageMode === "bn";

  const modalContent = (
    <div
      className={styles.voiceOverlay}
      data-theme={activeTheme}
      role="dialog"
      aria-modal="true"
      aria-label="Voice Assistant"
    >
      <div className={styles.ambientGlowLeft} />
      <div className={styles.ambientGlowRight} />

      <div style={{ position: "absolute", top: 20, right: 24, zIndex: 30 }}>
        <button
          type="button"
          className={styles.closeButton}
          onClick={() => {
            abortListening();
            onClose();
          }}
          aria-label="Close voice interaction"
        >
          <X size={20} />
        </button>
      </div>

      <main className={styles.orbStage}>
        <div className={styles.orbCanvasWrapper}>
          <VoiceOrbCanvas
            amplitudeRef={smoothedAmplitudeRef}
            isListening={isListening}
            isSpeaking={false}
            isThinking={isTranscribing}
            isLight={isLight}
          />
        </div>
      </main>

      <VoiceBottomArc amplitudeRef={smoothedAmplitudeRef} isListening={isListening} isLight={isLight} />

      <footer className={styles.bottomControls}>
        {hasError ? (
          <VoiceStatusStrip
            voiceState={voiceState}
            error={speechError}
            errorKind={errorKind}
            canRetry={canRetry}
            isBn={isBn}
            onRetry={() => void retryTranscription()}
            onDismissError={dismissError}
            onOpenSettings={() => void openMicPermissionSettings()}
          />
        ) : isTranscribing ? (
          <VoiceStatusStrip
            voiceState={voiceState}
            error={null}
            errorKind={null}
            canRetry={false}
            isBn={isBn}
            onRetry={() => void retryTranscription()}
            onDismissError={dismissError}
          />
        ) : capturedText ? (
          <div className={styles.liveTranscript} aria-live="polite">
            {capturedText}
          </div>
        ) : (
          <div className={`${styles.liveTranscript} ${styles.listeningStateText}`}>
            <Mic className="w-4 h-4 inline-block mr-1.5 animate-pulse" />
            {isBn
              ? "বাংলা বা ইংরেজিতে কথা বলুন..."
              : "Speak naturally in Bengali or English..."}
          </div>
        )}

        <div className={styles.voiceControlBox} role="toolbar" aria-label="Voice controls">
          <button
            type="button"
            className={styles.voiceActionButton}
            onClick={cycleLanguageMode}
            disabled={isTranscribing}
            aria-label={`Voice language ${getVoiceLangLabel(languageMode)}`}
          >
            <Languages size={13} />
            <span>{getVoiceLangLabel(languageMode)}</span>
          </button>

          <span className={styles.boxDivider} aria-hidden="true" />

          <button
            type="button"
            className={styles.stopVoiceButton}
            onClick={handleStopAndInsert}
            disabled={isTranscribing}
            aria-label="Stop and insert voice text"
          >
            <Square size={11} className={styles.stopIcon} />
            <span>
              {isTranscribing
                ? isBn
                  ? "প্রসেস হচ্ছে..."
                  : "Transcribing..."
                : isBn
                ? "ভয়েস শেষ"
                : "Done"}
            </span>
          </button>
        </div>
      </footer>
    </div>
  );

  return createPortal(modalContent, document.body);
};
