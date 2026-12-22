"use client";

import { useState, useRef, useEffect, useCallback } from "react";
import { ArrowLeft } from "lucide-react";
import { useAppContext } from "../../context/AppContext";
import { useTranslation } from "../../hooks/useTranslation";
import VoiceInput, { type VoiceFeedbackSnapshot } from "./VoiceInput";
import VoiceWaveform from "../voice/VoiceWaveform";


interface IdeaCaptureProps {
  navigate: (view: string) => void;
}

export default function IdeaCapture({ navigate }: IdeaCaptureProps) {
  const { addMindItem, showToast } = useAppContext();
  const { t, lang } = useTranslation();
  
  const [step, setStep] = useState(1);
  const [idea, setIdea] = useState("");
  const [interesting, setInteresting] = useState("");
  const [whoFor, setWhoFor] = useState("");
  const [problem, setProblem] = useState("");
  const [nextStep, setNextStep] = useState("");
  
  const [isFocused, setIsFocused] = useState(false);
  const [isVoiceListening, setIsVoiceListening] = useState(false);
  const [voiceAnalyser, setVoiceAnalyser] = useState<AnalyserNode | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    textareaRef.current?.focus();
  }, [step]);

  const generateIdeaText = () => {
    let text = `${t.myMind.ideaCaptureHeader}\n\n`;
    text += `${t.myMind.whatIsTheIdea}\n${idea}\n\n`;
    
    if (interesting.trim()) text += `${t.myMind.whyInteresting}\n${interesting}\n\n`;
    if (whoFor.trim()) text += `${t.myMind.whoIsItFor}\n${whoFor}\n\n`;
    if (problem.trim()) text += `${t.myMind.whatProblemSolve}\n${problem}\n\n`;
    if (nextStep.trim()) text += `${t.myMind.nextStepStr}\n${nextStep}`;
    
    return text.trim();
  };

  const handleSaveIdea = () => {
    addMindItem(generateIdeaText(), 'idea_capture');
    showToast(t.myMind.toastIdeaSaved, "success");
    navigate('home');
  };

  const currentVal = step === 1 ? idea : step === 2 ? interesting : step === 3 ? whoFor : step === 4 ? problem : nextStep;
  const setCurrentVal = step === 1 ? setIdea : step === 2 ? setInteresting : step === 3 ? setWhoFor : step === 4 ? setProblem : setNextStep;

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
          {t.myMind.stepStr} {step} {t.myMind.of5}
        </span>
        <div className="w-14"></div>
      </div>

      <div className="flex-1 flex flex-col justify-center">
        <div className="slide-up">
          <h2 className="text-lg md:text-xl font-semibold mb-2 text-center text-foreground">
            {step === 1 && t.myMind.whatIsIdea}
            {step === 2 && t.myMind.whyInteresting}
            {step === 3 && t.myMind.whoIsItFor}
            {step === 4 && t.myMind.whatProblemSolve}
            {step === 5 && t.myMind.whatCouldBeNextStep}
          </h2>
          {step > 1 && (
            <p className="text-center text-sm mb-6 text-muted-foreground">
              {t.myMind.optionalStr}
            </p>
          )}
          {step === 1 && <div className="mb-6"></div>}
          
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
                  placeholder={t.myMind.ideaVaultPlaceholder || "What's the core idea or spark?"}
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
            
            {step < 5 ? (
              <button
                onClick={() => setStep(step + 1)}
                className="px-6 py-3 rounded-xl text-sm font-medium transition-colors"
                style={{ 
                  background: (step > 1 || currentVal.trim()) ? "var(--primary)" : "var(--surface-muted)",
                  color: (step > 1 || currentVal.trim()) ? "var(--on-primary)" : "var(--text-muted)"
                }}
                disabled={step === 1 && !currentVal.trim()}
              >
                {t.myMind.nextRight}
              </button>
            ) : (
              <button
                onClick={handleSaveIdea}
                className="px-6 py-3 rounded-xl text-sm font-medium transition-colors"
                style={{ 
                  background: "var(--primary)",
                  color: "var(--on-primary)"
                }}
              >
                {t.myMind.saveIdea}
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
