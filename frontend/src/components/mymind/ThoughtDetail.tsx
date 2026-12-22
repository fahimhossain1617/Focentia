"use client";

import { useState, useRef, useEffect, useCallback } from "react";
import { ArrowLeft, Trash2 } from "lucide-react";
import { useAppContext } from "../../context/AppContext";
import { useTranslation } from "../../hooks/useTranslation";
import VoiceInput, { type VoiceFeedbackSnapshot } from "./VoiceInput";
import VoiceWaveform from "../voice/VoiceWaveform";
import { getMindSourceInfo, formatMindDate } from "../../utils/mindUtils";
import ConfirmDeleteModal from "../ui/ConfirmDeleteModal";

interface ThoughtDetailProps {
  thoughtId: string;
  navigate: (view: string) => void;
  previousView?: string;
}

export default function ThoughtDetail({ thoughtId, navigate, previousView }: ThoughtDetailProps) {
  const { state, updateMindItem, deleteMindItem, showToast } = useAppContext();
  const { t, lang } = useTranslation();
  
  const thought = (state.mindItems || []).find(item => item && item.id === thoughtId);
  
  const [content, setContent] = useState(thought?.content || "");
  const [isFocused, setIsFocused] = useState(false);
  const [isEditing, setIsEditing] = useState(false);
  const [showDeleteModal, setShowDeleteModal] = useState(false);
  const [isVoiceListening, setIsVoiceListening] = useState(false);
  const [voiceAnalyser, setVoiceAnalyser] = useState<AnalyserNode | null>(null);
  
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const contentRef = useRef(content);
  contentRef.current = content;
  const isEditingRef = useRef(isEditing);
  isEditingRef.current = isEditing;


  useEffect(() => {
    if (!thought) {
      navigate('home');
      return;
    }
    setContent(thought.content);
  }, [thought, navigate]);

  useEffect(() => {
    if (textareaRef.current) {
      textareaRef.current.style.height = "auto";
      const newHeight = Math.min(Math.max(textareaRef.current.scrollHeight, 220), 380);
      textareaRef.current.style.height = `${newHeight}px`;
      textareaRef.current.scrollTop = textareaRef.current.scrollHeight;
    }
  }, [content]);



  // Save on unmount to prevent data loss when switching pages or exiting
  useEffect(() => {
    return () => {
      if (isEditingRef.current && contentRef.current.trim() && thoughtId) {
        updateMindItem(thoughtId, contentRef.current.trim());
      }
    };
  }, [thoughtId, updateMindItem]);

  const handleSave = () => {
    if (!content.trim()) return;
    updateMindItem(thoughtId, content.trim());
    setIsEditing(false);
    showToast(t.myMind.toastChangesSaved, "success");
  };

  const handleBack = () => {
    if (isEditing && content.trim()) {
      updateMindItem(thoughtId, content.trim());
      setIsEditing(false);
    }
    navigate(previousView === 'home' ? 'home' : 'review_all');
  };

  const handleConfirmDelete = () => {
    deleteMindItem(thoughtId);
    setShowDeleteModal(false);
    navigate('review_all');
    showToast(t.myMind.toastThoughtDeleted, "success");
  };

  if (!thought) return null;

  const sourceInfo = getMindSourceInfo(thought, t);

  return (
    <div className="motion-page ff-page-safe-top max-w-6xl mx-auto w-full pb-14">
      <div className="flex items-center justify-between gap-3 mb-4">
        <button 
          type="button"
          onClick={handleBack}
          className="ff-glass-icon-btn w-10 h-10 shrink-0"
          aria-label={(t.myMind.backText || t.myMind.backLeft || "Back").replace(/^[←\s]+/, "")}
          title={(t.myMind.backText || t.myMind.backLeft || "Back").replace(/^[←\s]+/, "")}
        >
          <ArrowLeft className="w-5 h-5" strokeWidth={2} />
        </button>
        <div className="flex items-center gap-2">
          <button 
            type="button" 
            onClick={() => setShowDeleteModal(true)}
            title={t.myMind.deleteText || "Delete Thought"}
            className="p-2 rounded-xl text-[var(--danger)] hover:bg-[var(--danger)]/10 border border-transparent hover:border-[var(--danger)]/20 transition-all cursor-pointer shrink-0"
          >
            <Trash2 className="w-4 h-4" />
          </button>
        </div>
      </div>

      <div className="mb-3 flex flex-wrap items-center gap-2">
        {sourceInfo.label && (
          <span 
            className="px-2.5 py-0.5 text-xs font-semibold rounded-lg bg-[var(--secondary-soft)] text-[var(--secondary-ink)]"
          >
            {sourceInfo.label}
          </span>
        )}
        <span className="text-xs font-medium text-[var(--text-muted)]">
          {formatMindDate(thought.createdAt, lang)}
        </span>
      </div>

      <div
        className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] relative pb-16 flex flex-col shadow-none"
      >
        {isVoiceListening && (
          <div className="w-full px-5 sm:px-7 pt-3 pb-1 flex items-center h-[34px] overflow-hidden pointer-events-none">
            <VoiceWaveform active={isVoiceListening} analyserNode={voiceAnalyser} />
          </div>
        )}

        <textarea
          ref={textareaRef}
          value={content}
          lang={/[\u0980-\u09FF]/.test(content) ? "bn" : lang === "bn" ? "bn" : "en"}
          onChange={(e) => {
            setContent(e.target.value);
            setIsEditing(true);
            const el = textareaRef.current;
            if (el) {
              el.style.height = "auto";
              const scrollH = el.scrollHeight;
              if (scrollH > 180) {
                el.style.height = "180px";
                el.style.overflowY = "auto";
              } else {
                el.style.height = `${Math.max(scrollH, 120)}px`;
                el.style.overflowY = "hidden";
              }
              el.scrollTop = el.scrollHeight;
            }
          }}
          onFocus={() => setIsFocused(true)}
          onBlur={() => {
            setIsFocused(false);
            if (isEditing && content.trim() && thought) {
              updateMindItem(thoughtId, content.trim());
              setIsEditing(false);
            }
          }}
          placeholder={
            isVoiceListening
              ? (lang === 'bn' ? "বলুন, কথা শোনা হচ্ছে..." : "Listening, speak freely...")
              : t.myMind.writeFreely
          }
          className="w-full text-[16px] border-0 resize-none no-focus-ring leading-[1.6] bg-transparent my-mind-textarea custom-mini-scrollbar text-[var(--text)]"
          style={{ 
            background: "transparent", 
            backgroundColor: "transparent",
            border: "none", 
            outline: "none", 
            minHeight: "130px",
            maxHeight: "180px",
            height: "auto",
            padding: "18px 22px",
            overflowY: "hidden",
            boxShadow: "none",
            borderRadius: 0,
            lineHeight: 1.6,
            letterSpacing: 0,
          }}
        />
        
        <div className="absolute bottom-4 left-4 right-4 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 flex-1 min-w-0">
            <VoiceInput 
              editorRef={textareaRef}
              currentValue={content}
              onValueChange={(val) => {
                setContent(val);
                setIsEditing(true);
              }}
              onVoiceFeedback={(snap: VoiceFeedbackSnapshot) => {
                setIsVoiceListening(snap.isListening);
                setVoiceAnalyser(snap.analyserNode);
              }}
            />
          </div>
          
          <div className="flex items-center gap-3">
            <button
              onClick={() => {
                setContent(thought.content);
                setIsEditing(false);
              }}
              className="px-4 py-2 rounded-xl text-sm font-medium transition-colors hover:bg-[var(--surface-muted)] cursor-pointer"
              style={{ 
                color: "var(--text-muted)",
                opacity: (content !== thought.content) ? 1 : 0.5,
                pointerEvents: (content !== thought.content) ? 'auto' : 'none'
              }}
            >
              {t.myMind.cancelCancel}
            </button>
            <button
              onClick={handleSave}
              disabled={content === thought.content}
              className="px-4 py-2 rounded-xl text-sm font-medium transition-colors"
              style={{ 
                background: (content !== thought.content) ? "var(--primary)" : "var(--surface-muted)",
                color: (content !== thought.content) ? "var(--on-primary)" : "var(--text-muted)",
                cursor: (content !== thought.content) ? "pointer" : "not-allowed"
              }}
            >
              {lang === "bn" ? "সেভ" : "Save"}
            </button>
          </div>
        </div>
      </div>

      {/* Custom Delete Confirmation Modal */}
      <ConfirmDeleteModal
        isOpen={showDeleteModal}
        onClose={() => setShowDeleteModal(false)}
        onConfirm={handleConfirmDelete}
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
