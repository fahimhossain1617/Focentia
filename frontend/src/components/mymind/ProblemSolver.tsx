"use client";

import { useState, useRef, useEffect, useCallback } from "react";
import { ArrowLeft } from "lucide-react";
import { useAppContext } from "../../context/AppContext";
import { useTranslation } from "../../hooks/useTranslation";
import VoiceInput, { type VoiceFeedbackSnapshot } from "./VoiceInput";
import VoiceWaveform from "../voice/VoiceWaveform";


interface ProblemSolverProps {
  navigate: (view: string) => void;
}

export default function ProblemSolver({ navigate }: ProblemSolverProps) {
  const { addMindItem, showToast } = useAppContext();
  const { t, lang } = useTranslation();
  
  const [step, setStep] = useState(1);
  const [happened, setHappened] = useState("");
  const [bothering, setBothering] = useState("");
  const [options, setOptions] = useState("");
  const [nextStep, setNextStep] = useState("");
  
  const [isFocused, setIsFocused] = useState(false);
  const [isVoiceListening, setIsVoiceListening] = useState(false);
  const [voiceAnalyser, setVoiceAnalyser] = useState<AnalyserNode | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    textareaRef.current?.focus();
  }, [step]);

  const generateReflectionText = () => {
    let text = `${t.myMind.problemSolverReflection}\n\n`;
    if (happened.trim()) text += `${t.myMind.whatHappened}\n${happened}\n\n`;
    if (bothering.trim()) text += `${t.myMind.whyBothering}\n${bothering}\n\n`;
    if (options.trim()) text += `${t.myMind.whatOptions}\n${options}\n\n`;
    if (nextStep.trim()) text += `${t.myMind.smallestNextStep}\n${nextStep}`;
    return text.trim();
  };

  const handleSaveReflection = () => {
    addMindItem(generateReflectionText(), 'problem_solver');
    showToast(t.myMind.toastReflectionSaved, "success");
    navigate('home');
  };

  const currentVal = step === 1 ? happened : step === 2 ? bothering : step === 3 ? options : nextStep;
  const setCurrentVal = step === 1 ? setHappened : step === 2 ? setBothering : step === 3 ? setOptions : setNextStep;

  return (
    <div className="motion-page ff-page-safe-top max-w-2xl mx-auto pb-10 min-h-[70vh] flex flex-col">
      <div className="flex items-center justify-between mb-8">
        <button 
          type="button"
          onClick={() => navigate('home')}
          className="ff-glass-icon-btn w-10 h-10 shrink-0"
          aria-label={t.myMind.backToMyMind || "Back to Capture"}
          title={t.myMind.backToMyMind || "Back to Capture"}
        >
          <ArrowLeft className="w-5 h-5" strokeWidth={2} />
        </button>
        <span className="text-xs font-bold uppercase tracking-wider" style={{ color: "var(--text-muted)" }}>
          {t.myMind.stepStr} {step} {t.myMind.of4}
        </span>
        <div className="w-14"></div>
      </div>

      <div className="flex-1 flex flex-col justify-center">
        <div className="slide-up">
          <h2 className="text-lg md:text-xl font-semibold mb-6 text-center text-foreground">
            {step === 1 && t.myMind.whatHappened}
            {step === 2 && t.myMind.whyBothering}
            {step === 3 && t.myMind.whatOptions}
            {step === 4 && t.myMind.whatSmallestNextStep}
          </h2>
          
          <div
            className="rounded-2xl sm:rounded-3xl border border-[var(--border)] bg-[var(--surface)] relative w-full flex flex-col p-4 sm:p-5 gap-3 shadow-none transition-all focus-within:border-[var(--secondary)]"
          >
            <div className="w-full min-h-[90px] flex flex-col justify-center">
              {isVoiceListening ? (
                <div className="w-full min-h-[90px] flex items-center justify-center pointer-events-none py-3">
                  <VoiceWaveform active={isVoiceListening} analyserNode={voiceAnalyser} />
                </div>
              ) : (
                <textarea
                  ref={textareaRef}
                  value={currentVal}
                  lang={/[\u0980-\u09FF]/.test(currentVal) ? "bn" : lang === "bn" ? "bn" : "en"}
                  onChange={(e) => {
                    setCurrentVal(e.target.value);
                    const el = textareaRef.current;
                    if (el) {
                      el.style.height = "auto";
                      const scrollH = el.scrollHeight;
                      if (scrollH > 160) {
                        el.style.height = "160px";
                        el.style.overflowY = "auto";
                      } else {
                        el.style.height = `${Math.max(scrollH, 90)}px`;
                        el.style.overflowY = "hidden";
                      }
                      el.scrollTop = el.scrollHeight;
                    }
                  }}
                  onFocus={() => setIsFocused(true)}
                  onBlur={() => setIsFocused(false)}
                  placeholder={t.myMind.problemSolverPlaceholder || "What problem are you trying to break down?"}
                  className="w-full text-[16px] border-0 resize-none no-focus-ring bg-transparent composer-pill-textarea my-mind-textarea custom-mini-scrollbar placeholder:text-[var(--text-muted)] text-[var(--text)] font-normal leading-[1.6]"
                  style={{ 
                    background: "transparent", 
                    backgroundColor: "transparent",
                    border: "none", 
                    outline: "none", 
                    minHeight: "90px",
                    maxHeight: "160px",
                    overflowY: "hidden",
                    boxShadow: "none",
                    borderRadius: 0,
                    padding: "4px 0",
                    margin: 0,
                    letterSpacing: 0,
                  }}
                />
              )}
            </div>
            
            <div className="flex items-center justify-between w-full pt-1">
              <div className="flex items-center gap-2 w-full">
                <VoiceInput 
                  editorRef={textareaRef}
                  currentValue={currentVal}
                  onValueChange={(val) => setCurrentVal(val)}
                  onVoiceFeedback={(snap: VoiceFeedbackSnapshot) => {
                    setIsVoiceListening(snap.isListening);
                    setVoiceAnalyser(snap.analyserNode);
                  }}
                />
              </div>
            </div>
          </div>

          <div className="mt-8 flex justify-between items-center">
            {step > 1 ? (
              <button
                onClick={() => setStep(step - 1)}
                className="px-6 py-3 rounded-xl text-sm font-medium transition-colors hover:bg-[var(--surface-muted)]"
                style={{ color: "var(--text-muted)" }}
              >
                {t.myMind.backLeft}
              </button>
            ) : (
              <div></div>
            )}
            
            {step < 4 ? (
              <button
                onClick={() => setStep(step + 1)}
                className="px-6 py-3 rounded-xl text-sm font-medium transition-colors"
                style={{ 
                  background: currentVal.trim() ? "var(--primary)" : "var(--surface-muted)",
                  color: currentVal.trim() ? "var(--on-primary)" : "var(--text-muted)"
                }}
              >
                {t.myMind.nextRight}
              </button>
            ) : (
              <button
                onClick={handleSaveReflection}
                className="px-6 py-3 rounded-xl text-sm font-medium transition-colors"
                style={{ 
                  background: "var(--primary)",
                  color: "var(--on-primary)"
                }}
              >
                {t.myMind.saveReflection}
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
