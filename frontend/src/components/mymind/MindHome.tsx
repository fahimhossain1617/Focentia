"use client";

import { useState, useRef, useEffect, useCallback, useMemo } from "react";
import { ArrowRight, Inbox } from "lucide-react";
import { useAppContext } from "../../context/AppContext";
import { useAuth } from "../../context/AuthContext";
import { useTranslation } from "../../hooks/useTranslation";
import VoiceInput, { type VoiceFeedbackSnapshot } from "./VoiceInput";
import ThoughtPaperCard from "./ThoughtPaperCard";
import VoiceWaveform from "../voice/VoiceWaveform";
import ConfirmDeleteModal from "../ui/ConfirmDeleteModal";

interface MindHomeProps {
  navigate: (view: string) => void;
  setActiveThoughtId: (id: string) => void;
}

export default function MindHome({ navigate, setActiveThoughtId }: MindHomeProps) {
  const { state, addMindItem, deleteMindItem, showToast } = useAppContext();
  const { requireAuth } = useAuth();
  const { t, lang } = useTranslation();
  const [deleteTargetId, setDeleteTargetId] = useState<string | null>(null);
  const [input, setInput] = useState("");
  const [isFocused, setIsFocused] = useState(false);
  const [isVoiceListening, setIsVoiceListening] = useState(false);
  const [voiceAnalyser, setVoiceAnalyser] = useState<AnalyserNode | null>(null);
  const [activeMode, setActiveMode] = useState<'mind' | 'idea' | 'problem'>('mind');
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const isUserScrolledUpRef = useRef(false);

  useEffect(() => {
    textareaRef.current?.focus();
  }, []);

  const adjustTextareaHeight = useCallback(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = "auto";
    const minHeight = 36;
    const maxHeight = 160; // ~6 lines at 16px / 1.6 line-height
    const scrollH = el.scrollHeight;
    if (scrollH >= maxHeight) {
      el.style.height = `${maxHeight}px`;
      el.style.overflowY = "auto";
    } else {
      el.style.height = `${Math.max(minHeight, scrollH)}px`;
      el.style.overflowY = "hidden";
    }
    if (!isUserScrolledUpRef.current) {
      el.scrollTop = el.scrollHeight;
    }
  }, []);

  const handleScroll = (e: React.UIEvent<HTMLTextAreaElement>) => {
    const el = e.currentTarget;
    const isAtBottom = el.scrollHeight - el.scrollTop - el.clientHeight < 30;
    isUserScrolledUpRef.current = !isAtBottom;
  };

  const handleValueChange = (newVal: string) => {
    setInput(newVal);
    requestAnimationFrame(adjustTextareaHeight);
  };

  const handleChange = (e: React.ChangeEvent<HTMLTextAreaElement>) => {
    handleValueChange(e.target.value);
  };

  const handleSubmit = (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!input.trim()) return;
    
    requireAuth(() => {
      let source: 'home' | 'idea_capture' | 'problem_solver' = 'home';
      if (activeMode === 'idea') source = 'idea_capture';
      if (activeMode === 'problem') source = 'problem_solver';
      
      addMindItem(input.trim(), source);
      setInput("");
      
      if (textareaRef.current) {
        textareaRef.current.style.height = "auto";
      }
      
      showToast(t.myMind.toastChangesSaved, "success");
    }, 'mind');
  };

  const openDetail = (id: string) => {
    setActiveThoughtId(id);
    navigate('detail');
  };

  // Smart dashboard preview sorting & filtering:
  // - Sorted newest first
  // - Prioritize thoughts from the last 1-2 days (48 hours)
  // - Gracefully fall back to most recent available thoughts if none from last 2 days
  // - Never exceeds 6 cards
  const sortedThoughts = useMemo(() => {
    return [...(state.mindItems || [])].filter(Boolean).sort(
      (a, b) => new Date(b?.createdAt || 0).getTime() - new Date(a?.createdAt || 0).getTime()
    );
  }, [state.mindItems]);

  const previewThoughts = useMemo(() => {
    if (sortedThoughts.length === 0) return [];
    const twoDaysAgo = Date.now() - 2 * 24 * 60 * 60 * 1000;
    const recentWithin2Days = sortedThoughts.filter(
      (item) => new Date(item.createdAt).getTime() >= twoDaysAgo
    );
    if (recentWithin2Days.length > 0) {
      return recentWithin2Days.slice(0, 6);
    }
    return sortedThoughts.slice(0, 6);
  }, [sortedThoughts]);


  return (
    <div className="motion-page w-full max-w-3xl mx-auto px-4 sm:px-6 pt-1 pb-16">
      {/* ── Top Section: Heading, Category Buttons, Writing Box ── */}
      <div className="w-full mb-6 isolate">
        <div className="mb-3.5 text-center mt-0">
          <h1 className="compact-page-heading text-xl sm:text-2xl font-semibold tracking-tight text-foreground mb-1">
            {t.myMind.title}
          </h1>
          <p className="text-xs sm:text-sm font-normal text-muted-foreground">
            {t.myMind.subtitle}
          </p>
        </div>

        {/* Category Tabs - Centered row with smooth horizontal scroll if needed */}
        <div className="flex items-center justify-center gap-2 sm:gap-2.5 mb-4 overflow-x-auto no-scrollbar py-1 whitespace-nowrap">
          <button 
            type="button"
            onClick={() => setActiveMode('mind')} 
            className={`px-3 sm:px-4 py-1.5 sm:py-2 text-xs font-semibold rounded-xl border transition-all shadow-none cursor-pointer shrink-0 ${
              activeMode === 'mind' 
                ? 'bg-[var(--primary)] text-[var(--on-primary)] border-[var(--primary)]' 
                : 'border-[var(--border)] bg-[var(--surface)] text-[var(--text-muted)] hover:border-[var(--secondary)] hover:text-[var(--text)] hover:bg-[var(--secondary-soft)]'
            }`}
          >
            {t.myMind.freeFlow || "Free Flow"}
          </button>
          <button 
            type="button"
            onClick={() => setActiveMode('idea')} 
            className={`px-3 sm:px-4 py-1.5 sm:py-2 text-xs font-semibold rounded-xl border transition-all shadow-none cursor-pointer shrink-0 ${
              activeMode === 'idea' 
                ? 'bg-[var(--primary)] text-[var(--on-primary)] border-[var(--primary)]' 
                : 'border-[var(--border)] bg-[var(--surface)] text-[var(--text-muted)] hover:border-[var(--secondary)] hover:text-[var(--text)] hover:bg-[var(--secondary-soft)]'
            }`}
          >
            {t.myMind.captureAnIdea || "Idea Vault"}
          </button>
          <button 
            type="button"
            onClick={() => setActiveMode('problem')} 
            className={`px-3 sm:px-4 py-1.5 sm:py-2 text-xs font-semibold rounded-xl border transition-all shadow-none cursor-pointer shrink-0 ${
              activeMode === 'problem' 
                ? 'bg-[var(--primary)] text-[var(--on-primary)] border-[var(--primary)]' 
                : 'border-[var(--border)] bg-[var(--surface)] text-[var(--text-muted)] hover:border-[var(--secondary)] hover:text-[var(--text)] hover:bg-[var(--secondary-soft)]'
            }`}
          >
            {t.myMind.problemSolver || "Problem Solver"}
          </button>
        </div>

        {/* Unified Mind Space Writing Area */}
        <div
          className="mind-space-glow-box rounded-2xl sm:rounded-3xl border border-[var(--border)] bg-[var(--surface)] relative w-full flex flex-col px-4 py-3 sm:px-5 sm:py-3.5 gap-2 shadow-none transition-colors"
        >
          {/* Top/Center: Text Entry Area or Centered Voice Waveform */}
          <div className="w-full min-h-[36px] flex flex-col justify-center">
            {isVoiceListening ? (
              <div className="w-full min-h-[36px] flex items-center justify-center pointer-events-none py-1">
                <VoiceWaveform active={isVoiceListening} analyserNode={voiceAnalyser} />
              </div>
            ) : (
              <textarea
                ref={textareaRef}
                value={input}
                lang={/[\u0980-\u09FF]/.test(input) ? "bn" : state.lang === "bn" ? "bn" : "en"}
                onChange={handleChange}
                onScroll={handleScroll}
                onKeyDown={(e) => {
                  if ((e.ctrlKey || e.metaKey) && e.key === "Enter") {
                    e.preventDefault();
                    handleSubmit();
                  }
                }}
                onFocus={() => setIsFocused(true)}
                onBlur={() => setIsFocused(false)}
                placeholder={
                  activeMode === 'idea' 
                    ? (t.myMind.ideaVaultPlaceholder || "What's the core idea or spark?")
                    : activeMode === 'problem'
                    ? (t.myMind.problemSolverPlaceholder || "What problem are you trying to break down?")
                    : (t.myMind.writeFreely || "Write whatever comes to mind...")
                }
                className="w-full text-[16px] border-0 resize-none no-focus-ring bg-transparent composer-pill-textarea my-mind-textarea custom-mini-scrollbar placeholder:text-[var(--text-muted)] text-[var(--text)] font-normal leading-[1.6]"
                style={{ 
                  background: "transparent", 
                  backgroundColor: "transparent",
                  border: "none", 
                  borderWidth: 0,
                  borderStyle: "none",
                  borderColor: "transparent",
                  outline: "none", 
                  minHeight: "36px",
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
          
          {/* Bottom Action Row: Controls integrated into the same main container */}
          <div className="flex items-center justify-between w-full pt-0.5">
            <div className="flex items-center gap-2">
              <VoiceInput 
                editorRef={textareaRef}
                currentValue={input}
                onValueChange={handleValueChange}
                onVoiceFeedback={(snap: VoiceFeedbackSnapshot) => {
                  setIsVoiceListening(snap.isListening);
                  setVoiceAnalyser(snap.analyserNode);
                }}
                onError={(err) => showToast(err, 'error')}
              />
            </div>
            
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={() => handleSubmit()}
                disabled={!input.trim()}
                className={`px-4 sm:px-5 py-2 rounded-xl text-xs sm:text-sm font-semibold transition-all cursor-pointer shadow-none ${
                  input.trim()
                    ? 'bg-[var(--primary)] hover:bg-[var(--primary-hover)] text-[var(--on-primary)]'
                    : 'bg-[var(--surface-muted)] text-[var(--text-muted)] border border-[var(--border)] cursor-not-allowed opacity-60'
                }`}
              >
                {t.myMind.save}
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* ── Recent Thoughts Section (Perfect Alignment with Textarea) ── */}
      <section className="w-full" aria-labelledby="recent-thoughts-heading">
        <div className="flex justify-between items-center mb-5 px-0.5">
          <div className="flex items-center gap-2">
            <h2 id="recent-thoughts-heading" className="text-base sm:text-lg font-bold tracking-tight text-foreground">
              {t.myMind.recentThoughts}
            </h2>
            {previewThoughts.length > 0 && (
              <span className="text-xs font-semibold px-2 py-0.5 rounded-full bg-[var(--secondary-soft)] text-[var(--secondary-ink)]">
                {previewThoughts.length}
              </span>
            )}
          </div>
          <button 
            type="button"
            onClick={() => navigate('review_all')} 
            className="inline-flex items-center gap-1.5 text-xs sm:text-sm font-semibold cursor-pointer text-[var(--secondary-ink)]"
          >
            <span>{t.myMind.reviewAll}</span>
            <ArrowRight size={14} />
          </button>
        </div>

        {previewThoughts.length > 0 ? (
          <div className="grid grid-cols-2 md:grid-cols-3 gap-3 sm:gap-4.5">
            {previewThoughts.map((item, index) => (
              <ThoughtPaperCard
                key={item.id}
                item={item}
                index={index}
                onOpenDetail={() => openDetail(item.id)}
                onDelete={(id) => setDeleteTargetId(id)}
              />
            ))}
          </div>
        ) : (
          /* Clean, unboxed empty state */
          <button
            type="button"
            onClick={() => textareaRef.current?.focus()}
            className="w-full flex flex-col items-center justify-center py-10 sm:py-14 cursor-pointer group text-center bg-transparent border-0"
          >
            <div className="w-14 h-14 rounded-2xl bg-[var(--secondary-soft)] flex items-center justify-center text-[var(--secondary-ink)] mb-3.5">
              <Inbox size={26} />
            </div>
            <p className="text-base font-semibold text-foreground mb-1">
              {t.myMind.mindEmpty}
            </p>
            <p className="text-xs sm:text-sm text-muted-foreground text-center max-w-sm">
              {t.myMind.writeYourFirstThought || "Capture your first thought to see it here."}
            </p>
          </button>
        )}
      </section>

      <ConfirmDeleteModal
        isOpen={Boolean(deleteTargetId)}
        onClose={() => setDeleteTargetId(null)}
        onConfirm={() => {
          if (deleteTargetId) {
            deleteMindItem(deleteTargetId);
            showToast(t.myMind.toastThoughtDeleted || (lang === "bn" ? "চিন্তা মুছে ফেলা হয়েছে" : "Thought deleted"), "success");
          }
          setDeleteTargetId(null);
        }}
        title={lang === "bn" ? "চিন্তাটি মুছে ফেলতে চান?" : "Delete this thought?"}
        message={
          lang === "bn"
            ? "আপনি কি নিশ্চিত যে এই চিন্তাটি মুছে ফেলতে চান? এটি আর ফিরিয়ে আনা যাবে না।"
            : "Are you sure you want to delete this thought? This action cannot be undone."
        }
        confirmLabel={lang === "bn" ? "মুছুন" : "Delete"}
        cancelLabel={lang === "bn" ? "বাতিল" : "Cancel"}
      />
    </div>
  );
}
