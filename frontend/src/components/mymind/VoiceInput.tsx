'use client';

import React, { useEffect, useRef, useCallback } from 'react';
import { Mic, Square } from 'lucide-react';
import { useVoiceInput, type VoiceState } from '@/hooks/useVoiceInput';
import Spinner from '@/components/ui/Spinner';
import VoiceWaveform from '@/components/voice/VoiceWaveform';
import VoiceStatusStrip from '@/components/voice/VoiceStatusStrip';
import { useAppContext } from '@/context/AppContext';

export interface VoiceFeedbackSnapshot {
  isListening: boolean;
  analyserNode: AnalyserNode | null;
  voiceState: VoiceState;
}

interface VoiceInputProps {
  value?: string;
  onChange?: (val: string) => void;
  onSave?: (val: string) => void;
  currentValue?: string;
  onValueChange?: (val: string) => void;
  editorRef?: React.RefObject<HTMLTextAreaElement | null>;
  onError?: (err: string) => void;
  onListeningChange?: (isListening: boolean) => void;
  onVoiceFeedback?: (snapshot: VoiceFeedbackSnapshot) => void;
  showLangToggle?: boolean;
}

export default function VoiceInput({
  value: externalValue,
  onChange,
  onSave,
  currentValue,
  onValueChange,
  editorRef: externalTextareaRef,
  onError,
  onListeningChange,
  onVoiceFeedback,
}: VoiceInputProps) {
  const incomingValue =
    externalValue !== undefined
      ? externalValue
      : currentValue !== undefined
      ? currentValue
      : '';
  const localTextareaRef = useRef<HTMLTextAreaElement | null>(null);
  const textareaRef = externalTextareaRef || localTextareaRef;

  const handleTextChange = onChange || onValueChange;

  const adjustHeight = useCallback(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    const scrollH = el.scrollHeight;
    const maxHeight = 160; // ~6 lines at 16px / 1.6 line-height

    if (scrollH > maxHeight) {
      el.style.height = `${maxHeight}px`;
      el.style.overflowY = 'auto';
    } else {
      el.style.height = `${Math.max(scrollH, 64)}px`;
      el.style.overflowY = 'hidden';
    }
    el.scrollTop = el.scrollHeight;
  }, [textareaRef]);

  const { isOnline, showToast, state } = useAppContext();
  const isSystemBn = state?.lang === 'bn';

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
    analyserNode,
    startListening,
    stopListening,
    retryTranscription,
    dismissError,
    openMicPermissionSettings,
  } = useVoiceInput({
    uiLang: isSystemBn ? 'bn' : 'en',
    editorRef: textareaRef,
    currentValue: incomingValue,
    onValueChange: (nextVal) => {
      handleTextChange?.(nextVal);
      requestAnimationFrame(adjustHeight);
    },
    onError: (errMsg) => {
      onError?.(errMsg);
    },
  });

  useEffect(() => {
    adjustHeight();
  }, [incomingValue, adjustHeight]);

  useEffect(() => {
    onListeningChange?.(isListening);
    onVoiceFeedback?.({ isListening, analyserNode, voiceState });
  }, [isListening, analyserNode, voiceState, onListeningChange, onVoiceFeedback]);

  const handleToggle = () => {
    if (isListening) {
      void stopListening();
      return;
    }
    if (isStarting || isTranscribing) return;

    if (!isOnline) {
      const msg = isSystemBn
        ? 'আপনি বর্তমানে অফলাইনে আছেন। ভয়েস ইনপুটের জন্য ইন্টারনেট প্রয়োজন।'
        : 'You are currently offline. Voice input needs internet.';
      showToast(msg, 'error');
      onError?.(msg);
      return;
    }

    void startListening();
  };

  const isBn = isSystemBn;

  if (!isSupported) return null;

  return (
    <div className={externalTextareaRef ? 'flex flex-col gap-1.5 w-full' : 'w-full'}>
      {!externalTextareaRef && (
        <div className="relative w-full min-h-[64px] flex flex-col justify-center gap-1.5 mb-2">
          {isListening ? (
            <div className="w-full min-h-[64px] py-2 flex items-center justify-center pointer-events-none">
              <VoiceWaveform active={isListening} analyserNode={analyserNode} />
            </div>
          ) : (
            <textarea
              ref={textareaRef}
              value={incomingValue}
              lang={/[\u0980-\u09FF]/.test(incomingValue) ? 'bn' : isBn ? 'bn' : 'en'}
              onChange={(e) => {
                handleTextChange?.(e.target.value);
                adjustHeight();
              }}
              placeholder="Write whatever comes to mind..."
              className="w-full bg-transparent text-[var(--text)] placeholder:text-[var(--text-muted)] text-[16px] leading-[1.6] tracking-normal resize-none outline-none"
              style={{ minHeight: '64px', maxHeight: '160px', height: 'auto', overflowY: 'hidden' }}
            />
          )}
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

      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          {/* Mic / Stop / Transcribing Spinner Button */}
          <button
            type="button"
            onClick={handleToggle}
            aria-busy={isTranscribing}
            className={`w-9 h-9 rounded-xl flex items-center justify-center cursor-pointer shadow-none ${
              isListening || isTranscribing
                ? 'bg-[var(--primary)] text-[var(--on-primary)]'
                : 'bg-[var(--surface-muted)] border border-[var(--border)] text-[var(--text-muted)] hover:bg-[var(--secondary-soft)] hover:text-[var(--text)]'
            }`}
            title={
              isTranscribing
                ? isBn
                  ? 'ট্রান্সক্রাইব হচ্ছে...'
                  : 'Transcribing...'
                : isListening
                ? isBn
                  ? 'ভয়েস থামান'
                  : 'Stop Listening'
                : isBn
                ? 'ভয়েস ইনপুট'
                : 'Start Listening'
            }
            aria-label={isTranscribing ? 'Transcribing' : isListening ? 'Stop voice input' : 'Start voice input'}
          >
            {isTranscribing ? (
              <Spinner size={20} tone="current" label="Transcribing" />
            ) : isListening ? (
              <Square size={13} fill="currentColor" />
            ) : (
              <Mic size={16} strokeWidth={1.8} />
            )}
          </button>
        </div>

        {onSave && (
          <button
            type="button"
            onClick={() => onSave(incomingValue)}
            className="px-4 py-1.5 text-sm font-medium rounded-xl bg-[var(--primary)] hover:bg-[var(--primary-hover)] text-[var(--on-primary)] transition cursor-pointer"
          >
            Save
          </button>
        )}
      </div>
    </div>
  );
}

export { type VoiceInputProps };
