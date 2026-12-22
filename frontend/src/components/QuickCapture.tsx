"use client";

import { useState, useRef, useEffect, KeyboardEvent } from "react";
import { useAppContext } from "../context/AppContext";
import { useAuth } from "../context/AuthContext";
import { useTranslation } from "../hooks/useTranslation";
import { useKeyboardShortcut } from "../hooks/useKeyboardShortcut";
import { useAnimateExit } from "../hooks/useAnimateExit";
import { useSubViewBack } from "../hooks/useSubViewBack";
import { Brain } from "lucide-react";
import VoiceInput, { type VoiceFeedbackSnapshot } from "./mymind/VoiceInput";
import VoiceWaveform from "./voice/VoiceWaveform";


export default function QuickCapture() {
  const [isOpen, setIsOpen] = useState(false);
  const [value, setValue] = useState("");
  const [isVoiceListening, setIsVoiceListening] = useState(false);
  const [voiceAnalyser, setVoiceAnalyser] = useState<AnalyserNode | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const { addMindItem, showToast, state } = useAppContext();
  const { requireAuth } = useAuth();
  const { t } = useTranslation();
  const { shouldRender, isExiting } = useAnimateExit({ isOpen, durationMs: 200 });

  useSubViewBack({
    active: isOpen,
    subViewName: "quick-capture",
    onBack: () => setIsOpen(false),
  });

  useKeyboardShortcut("Space", () => setIsOpen(true), { ctrl: true });

  useEffect(() => {
    if (isOpen) {
      setTimeout(() => textareaRef.current?.focus(), 50);
    }
  }, [isOpen]);

  const handleChange = (e: React.ChangeEvent<HTMLTextAreaElement>) => {
    setValue(e.target.value);
    
    // Auto-resize
    if (textareaRef.current) {
      textareaRef.current.style.height = "auto";
      const scrollH = textareaRef.current.scrollHeight;
      if (scrollH > 160) {
        textareaRef.current.style.height = "160px";
        textareaRef.current.style.overflowY = "auto";
      } else {
        textareaRef.current.style.height = `${Math.max(scrollH, 44)}px`;
        textareaRef.current.style.overflowY = "hidden";
      }
      textareaRef.current.scrollTop = textareaRef.current.scrollHeight;
    }
  };

  const handleSubmit = () => {
    if (!value.trim()) return;
    const text = value.trim();
    requireAuth(() => {
      addMindItem(text);
      showToast(t.myMind.toastChangesSaved || "Saved to My Mind", "success");
      setValue("");
      setIsOpen(false);
      
      if (textareaRef.current) {
        textareaRef.current.style.height = "auto";
      }
    }, 'mind');
  };

  const handleKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      handleSubmit();
    }
    if (e.key === "Escape") {
      setIsOpen(false);
      setValue("");
      
      if (textareaRef.current) {
        textareaRef.current.style.height = "auto";
      }
    }
  };

  if (!shouldRender) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Quick capture"
      className={`fixed inset-0 z-[95] flex items-start justify-center pt-[10vh] sm:pt-[18vh] p-3 sm:p-4 ${isExiting ? "motion-exit-fade" : "motion-overlay"}`}
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          setIsOpen(false);
          setValue("");
        }
      }}
    >
      {/* Overlay: Navy #223A5E at 38% opacity, light blur */}
      <div className="absolute inset-0 bg-[#223A5E]/38 backdrop-blur-sm" />
      <div className={`relative w-full max-w-lg mx-4 ${isExiting ? "motion-exit-reveal" : "motion-reveal"}`}>
        <div
          className="app-capture-modal rounded-[18px] p-1 bg-[var(--surface)] border border-[var(--secondary)] shadow-none relative"
        >
          <div className="flex items-start gap-3 p-4">
            <Brain className="w-5 h-5 text-[var(--secondary-ink)] shrink-0 mt-1" />
            <div className="flex-1 flex flex-col justify-center min-w-0 min-h-[44px]">
              {isVoiceListening ? (
                <div className="w-full min-h-[44px] flex items-center justify-center pointer-events-none py-1">
                  <VoiceWaveform active={isVoiceListening} analyserNode={voiceAnalyser} />
                </div>
              ) : (
                <textarea
                  ref={textareaRef}
                  value={value}
                  lang={/[\u0980-\u09FF]/.test(value) ? "bn" : state.lang === "bn" ? "bn" : "en"}
                  onChange={handleChange}
                  onKeyDown={handleKeyDown}
                  placeholder={
                    state.lang === 'bn' ? "আপনার মনে কী চলছে? (বাংলা বা ইংরেজিতে বলুন...)" : "What's on your mind? (Speak in বাংলা or English...)"
                  }
                  className="w-full py-1 text-[16px] leading-[1.6] font-normal bg-transparent !border-none !shadow-none focus:!shadow-none resize-none text-[var(--text)] placeholder:text-[var(--text-muted)]"
                  style={{
                    background: "transparent",
                    border: "none",
                    boxShadow: "none",
                    minHeight: "44px",
                    maxHeight: "160px",
                    height: "auto",
                    overflowY: "hidden",
                    letterSpacing: 0,
                  }}
                />
              )}
            </div>
          </div>
          <div className="px-4 pb-4 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 flex-1 min-w-0">
              <VoiceInput
                editorRef={textareaRef}
                currentValue={value} 
                onValueChange={(val) => {
                  setValue(val);
                }}
                onVoiceFeedback={(snap: VoiceFeedbackSnapshot) => {
                  setIsVoiceListening(snap.isListening);
                  setVoiceAnalyser(snap.analyserNode);
                }}
              />
            </div>
            <button
              onClick={handleSubmit}
              disabled={!value.trim()}
              className="px-5 py-2 rounded-xl text-xs font-bold transition-all duration-150 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed bg-[var(--primary)] hover:bg-[var(--primary-hover)] text-[var(--on-primary)] shadow-none"
            >
              {t.myMind.save || "Save"}
            </button>
          </div>
        </div>
        <p className="text-center mt-3 text-xs text-[var(--text-muted)]">
          Press <kbd className="font-mono bg-black/10 dark:bg-black/30 px-1 rounded">Enter</kbd> to save · <kbd className="font-mono bg-black/10 dark:bg-black/30 px-1 rounded">Shift + Enter</kbd> for new line · <kbd className="font-mono bg-black/10 dark:bg-black/30 px-1 rounded">Esc</kbd> to dismiss
        </p>
      </div>
    </div>
  );
}
