"use client";

import React, { useState, useEffect, useRef } from "react";
import { X, BookOpen, Trash2, Palette } from "lucide-react";
import { useTranslation } from "../../hooks/useTranslation";
import { DiaryTopic } from "../../types";
import { useAnimateExit } from "../../hooks/useAnimateExit";
import { DIARY_THEMES } from "./diaryThemes";
import ConfirmDeleteModal from "../ui/ConfirmDeleteModal";

interface DiaryTopicModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSubmit: (title: string, description?: string, category?: string, theme?: string) => void;
  onDelete?: (topicId: string) => void;
  initialTopic?: DiaryTopic | null;
}

export default function DiaryTopicModal({
  isOpen,
  onClose,
  onSubmit,
  onDelete,
  initialTopic,
}: DiaryTopicModalProps) {
  const { shouldRender, isExiting } = useAnimateExit(isOpen, 200);
  const { t } = useTranslation();
  const [title, setTitle] = useState("");
  const [theme, setTheme] = useState<string>("auto");
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const lastTopicRef = useRef<DiaryTopic | null | undefined>(initialTopic);

  if (initialTopic) {
    lastTopicRef.current = initialTopic;
  }

  useEffect(() => {
    if (isOpen) {
      setTitle(initialTopic?.title || "");
      setTheme(initialTopic?.theme || "auto");
      setTimeout(() => inputRef.current?.focus(), 50);
    }
  }, [isOpen, initialTopic]);

  if (!shouldRender) return null;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) return;
    const finalTheme = theme === "auto" ? undefined : theme;
    onSubmit(title.trim(), "", undefined, finalTheme);
    onClose();
  };

  const isEditing = !!(initialTopic || lastTopicRef.current);

  return (
    <div 
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-transparent"
      style={{
        animation: isExiting ? "app-fade-out 0.2s ease-in forwards" : "app-overlay-enter 0.2s ease-out both"
      }}
      onClick={onClose}
    >
      <div
        className={`w-full max-w-md rounded-3xl border p-6 shadow-none ${
          isExiting ? "motion-exit-reveal" : "motion-reveal"
        }`}
        onClick={(e) => e.stopPropagation()}
        style={{
          background: "var(--surface)",
          borderColor: "var(--border)",
        }}
      >
        {/* Header */}
        <div className="flex items-center justify-between pb-4 border-b border-[var(--border)]">
          <div className="flex items-center gap-2.5">
            <div>
              <h3 className="text-base font-bold" style={{ color: "var(--text)" }}>
                {isEditing
                  ? t.diary?.editTopic || "Edit Diary"
                  : t.diary?.createTopic || "Create Topic"}
              </h3>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-xl text-[var(--text-muted)] hover:text-[var(--text)] hover:bg-[var(--surface-muted)] transition-colors cursor-pointer"
          >
            <X size={18} />
          </button>
        </div>

        {/* Form */}
        <form onSubmit={handleSubmit} className="mt-4 space-y-4">
          {/* Title */}
          <div>
            <label
              className="block text-xs font-semibold mb-1.5"
              style={{ color: "var(--text)" }}
            >
              {t.diary?.topicTitle || "Topic Title"}
            </label>
            <input
              ref={inputRef}
              type="text"
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder={t.diary?.topicTitlePlaceholder || "e.g. Personal Thoughts, Daily Reflections..."}
              className="w-full px-3.5 py-2.5 rounded-xl border text-sm focus:outline-none focus:border-[var(--secondary)] transition-colors"
              style={{
                background: "var(--surface)",
                borderColor: "var(--border)",
                color: "var(--text)",
              }}
            />
          </div>

          {/* Cover Color Palette Picker */}
          <div>
            <label
              className="block text-xs font-semibold mb-2"
              style={{ color: "var(--text)" }}
            >
              Cover Theme
            </label>
            <div className="grid grid-cols-5 gap-2">
              <button
                type="button"
                onClick={() => setTheme("auto")}
                className={`flex flex-col items-center justify-center p-1.5 rounded-xl border transition-all cursor-pointer ${
                  theme === "auto" ? "border-[var(--secondary)] ring-2 ring-[var(--primary-soft)]" : "border-[var(--border)] hover:border-[var(--secondary)]"
                }`}
                title="Auto-assign theme"
              >
                <div className="w-6 h-6 rounded-lg bg-[var(--primary)] border border-[var(--secondary)] mb-1" />
                <span className="text-[10px] text-[var(--text-muted)]">Auto</span>
              </button>

              {Object.values(DIARY_THEMES).slice(0, 4).map((tDef) => (
                <button
                  key={tDef.id}
                  type="button"
                  onClick={() => setTheme(tDef.id)}
                  className={`flex flex-col items-center justify-center p-1.5 rounded-xl border transition-all cursor-pointer ${
                    theme === tDef.id ? "border-[var(--secondary)] ring-2 ring-[var(--primary-soft)]" : "border-[var(--border)] hover:border-[var(--secondary)]"
                  }`}
                  title={tDef.name}
                >
                  <div 
                    className="w-6 h-6 rounded-lg mb-1 border"
                    style={{ background: tDef.coverBg, borderColor: tDef.coverBorder }}
                  />
                  <span className="text-[10px] text-[var(--text-muted)] truncate max-w-[48px]">{tDef.name.split(" ")[0]}</span>
                </button>
              ))}
            </div>
          </div>

          <div className="flex items-center justify-between gap-2.5 pt-3">
            <div>
              {isEditing && initialTopic && onDelete && (
                <button
                  type="button"
                  onClick={() => setShowDeleteConfirm(true)}
                  className="flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold text-[var(--danger)] hover:bg-[var(--surface-muted)] transition-colors cursor-pointer"
                >
                  <Trash2 size={14} />
                  <span>{t.diary?.delete || "Delete"}</span>
                </button>
              )}
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2 rounded-xl text-xs font-semibold border hover:bg-[var(--surface-muted)] transition-colors cursor-pointer"
                style={{
                  borderColor: "var(--border)",
                  color: "var(--text)",
                }}
              >
                {t.diary?.cancel || "Cancel"}
              </button>
              <button
                type="submit"
                disabled={!title.trim()}
                className="btn-primary px-5 py-2 rounded-xl text-xs font-semibold bg-[var(--primary)] hover:bg-[var(--primary-hover)] text-[var(--on-primary)] disabled:opacity-50 disabled:cursor-not-allowed transition-all cursor-pointer"
              >
                {isEditing ? t.diary?.save || "Save" : t.diary?.createTopic || "Create Diary"}
              </button>
            </div>
          </div>
        </form>
      </div>

      {/* Custom Delete Confirmation Modal */}
      {isEditing && initialTopic && onDelete && (
        <ConfirmDeleteModal
          isOpen={showDeleteConfirm}
          onClose={() => setShowDeleteConfirm(false)}
          onConfirm={() => {
            setShowDeleteConfirm(false);
            onDelete(initialTopic.id);
            onClose();
          }}
          title={t.diary?.delete || "Delete Diary?"}
          message={
            t.diary?.deleteTopicConfirm ||
            "Are you sure you want to delete this diary and all its pages? This action cannot be undone."
          }
          confirmLabel={t.diary?.delete || "Delete"}
          cancelLabel={t.diary?.cancel || "Cancel"}
        />
      )}
    </div>
  );
}
