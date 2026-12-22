"use client";

import React, { useState, useEffect, useRef, useCallback } from "react";
import { DiaryEntry, DiaryImage } from "../../types";
import { useTranslation } from "../../hooks/useTranslation";
import DiaryVoiceInput from "./DiaryVoiceInput";
import { Check, Eraser, ImagePlus, Trash2 } from "lucide-react";
import Spinner from "../ui/Spinner";
import { storageService } from "../../services/storageService";
import { supabase } from "../../lib/supabaseClient";


interface DiaryEditorProps {
  entry: DiaryEntry;
  onSave: (title: string, content: string, images?: DiaryImage[]) => void;
  lang: "en" | "bn";
}

export type WritingStyle = "clean" | "classic" | "handwritten";

export default function DiaryEditor({ entry, onSave, lang }: DiaryEditorProps) {
  const { t } = useTranslation();
  const [content, setContent] = useState(entry.content || "");
  const [images, setImages] = useState<DiaryImage[]>(entry.images || []);
  const [saveStatus, setSaveStatus] = useState<"saved" | "saving">("saved");
  const [writingStyle, setWritingStyle] = useState<WritingStyle>("clean");
  const [isUploadingImage, setIsUploadingImage] = useState(false);
  const [viewingImage, setViewingImage] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const debounceTimerRef = useRef<NodeJS.Timeout | null>(null);
  const [ruleHeightPx, setRuleHeightPx] = useState<number>(36);

  // Sync whole-pixel --rule-height to actual computed font size (resilient to Android system font scaling)
  useEffect(() => {
    const syncRuleHeight = () => {
      const el = textareaRef.current;
      if (!el) return;
      const cs = getComputedStyle(el);
      const fs = parseFloat(cs.fontSize) || (writingStyle === "handwritten" ? 18 : 16);
      const ratio = writingStyle === "handwritten" ? 2.12 : 2.25;
      const next = Math.max(writingStyle === "handwritten" ? 38 : 36, Math.round(fs * ratio));
      setRuleHeightPx(next);
    };
    syncRuleHeight();
    const ro =
      typeof ResizeObserver !== "undefined" && textareaRef.current
        ? new ResizeObserver(syncRuleHeight)
        : null;
    if (ro && textareaRef.current) ro.observe(textareaRef.current);
    return () => ro?.disconnect();
  }, [writingStyle]);

  // Sync state when entry changes
  useEffect(() => {
    setContent(entry.content || "");
    setImages(entry.images || []);
    setSaveStatus("saved");
  }, [entry.id]);

  // Check if user accidentally created 3+ consecutive trailing empty lines
  const hasExcessiveBlankLines = /\n{3,}$/.test(content);

  // Debounced Autosave Trigger
  const triggerAutoSave = useCallback(
    (newContent: string, newImages?: DiaryImage[]) => {
      if (debounceTimerRef.current) {
        clearTimeout(debounceTimerRef.current);
      }

      debounceTimerRef.current = setTimeout(() => {
        onSave("", newContent, newImages !== undefined ? newImages : images);
      }, 400);
    },
    [onSave, images]
  );

  // Instant trim helper to remove accidental trailing Enters
  const handleTrimExcessiveLines = () => {
    const trimmed = content.replace(/\n{2,}$/, "\n");
    setContent(trimmed);
    triggerAutoSave(trimmed);
    setTimeout(() => {
      if (textareaRef.current) {
        textareaRef.current.selectionStart = trimmed.length;
        textareaRef.current.selectionEnd = trimmed.length;
        textareaRef.current.focus();
      }
    }, 0);
  };

  // Track cursor position reliably across renders
  const lastCursorPosRef = useRef<number | null>(null);

  // Update cursor position tracking whenever user interacts with textarea
  const updateCursorPosition = () => {
    if (textareaRef.current) {
      lastCursorPosRef.current = textareaRef.current.selectionStart;
    }
  };

  const handleContentChange = (e: React.ChangeEvent<HTMLTextAreaElement>) => {
    const val = e.target.value;
    setContent(val);
    triggerAutoSave(val, images);
    updateCursorPosition();
  };

  // Voice speech insertion: Cursor-aware insertion with clean spacing
  const handleSpeechInsert = useCallback((speechText: string) => {
    const cleanSpeech = speechText.trim();
    if (!cleanSpeech) return;

    setContent((currentContent) => {
      const doc = currentContent || "";
      const docLen = doc.length;

      // Determine insert position from active caret or tracked cursor position
      let insertPos =
        typeof lastCursorPosRef.current === "number" && lastCursorPosRef.current >= 0
          ? Math.min(lastCursorPosRef.current, docLen)
          : textareaRef.current
          ? textareaRef.current.selectionStart
          : docLen;

      if (insertPos < 0 || insertPos > docLen) {
        insertPos = docLen;
      }

      const before = doc.slice(0, insertPos);
      const after = doc.slice(insertPos);

      let leadSpace = "";
      if (before.length > 0 && !before.endsWith(" ") && !before.endsWith("\n")) {
        leadSpace = " ";
      }

      let trailSpace = "";
      if (after.length > 0 && !after.startsWith(" ") && !after.startsWith("\n")) {
        trailSpace = " ";
      }

      const updated = `${before}${leadSpace}${cleanSpeech}${trailSpace}${after}`;
      const newCursorPos = before.length + leadSpace.length + cleanSpeech.length;
      lastCursorPosRef.current = newCursorPos;

      triggerAutoSave(updated, images);

      // Keep cursor position synced exactly after inserted text
      setTimeout(() => {
        if (textareaRef.current) {
          textareaRef.current.selectionStart = newCursorPos;
          textareaRef.current.selectionEnd = newCursorPos;
          textareaRef.current.focus();
        }
      }, 0);

      return updated;
    });
  }, [images, triggerAutoSave]);
  // Image Upload Handler
  const handleImageUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    try {
      setIsUploadingImage(true);
      const { data: { session } } = await supabase.auth.getSession();
      const res = await storageService.uploadAttachment(file, session?.user?.id);

      const newImage: DiaryImage = {
        id: "img_" + Date.now() + "_" + Math.random().toString(36).substring(2, 7),
        url: res.url,
        size: "medium", // default size
        fileName: res.fileName,
        storagePath: res.storagePath,
      };

      const nextImages = [...images, newImage];
      setImages(nextImages);
      triggerAutoSave(content, nextImages);
    } catch (err) {
      console.error("[DiaryEditor] Image upload error:", err);
    } finally {
      setIsUploadingImage(false);
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  };

  const handleUpdateImageSize = (id: string, size: DiaryImage["size"]) => {
    const nextImages = images.map((img) => (img.id === id ? { ...img, size } : img));
    setImages(nextImages);
    triggerAutoSave(content, nextImages);
  };

  const handleDeleteImage = async (id: string) => {
    const imgToDelete = images.find((img) => img.id === id);
    const nextImages = images.filter((img) => img.id !== id);
    setImages(nextImages);
    triggerAutoSave(content, nextImages);

    if (imgToDelete?.storagePath) {
      try {
        await supabase.storage.from("note-attachments").remove([imgToDelete.storagePath]);
      } catch (err) {
        console.warn("[DiaryEditor] Error deleting image from storage:", err);
      }
    }
  };

  // Word and character count calculation
  const wordCount = content.trim() ? content.trim().split(/\s+/).length : 0;
  const charCount = content.length;

  const fontClass =
    writingStyle === "classic"
      ? "diary-font-classic"
      : writingStyle === "handwritten"
      ? "diary-font-handwritten"
      : "diary-font-clean";

  return (
    <div className="w-full flex flex-col">
      {/* Editor Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2 sm:gap-3 px-3 sm:px-6 py-2 sm:py-2.5 border-b border-black/5 dark:border-white/5 bg-black/[0.015] dark:bg-white/[0.015]">
        {/* Left: Voice Input, Image Upload & Style Selector */}
        <div className="flex items-center gap-1.5 sm:gap-2.5 flex-wrap">
          <DiaryVoiceInput 
            editorRef={textareaRef}
            value={content}
            onValueChange={(val) => {
              setContent(val);
              triggerAutoSave(val, images);
              updateCursorPosition();
            }}
          />

          {/* Add Image Button */}
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            disabled={isUploadingImage}
            className="flex items-center justify-center w-8 h-8 rounded-xl border border-[var(--border)] bg-[var(--secondary-soft)] text-[var(--secondary-ink)] hover:bg-[var(--primary-soft)] transition-all cursor-pointer disabled:opacity-50 shadow-none shrink-0"
            title={t.diary?.addImage || "Add Image"}
            aria-label="Add Image"
          >
            {isUploadingImage ? (
              <Spinner size={18} />
            ) : (
              <ImagePlus size={15} />
            )}
          </button>
          <input
            ref={fileInputRef}
            type="file"
            accept="image/*"
            onChange={handleImageUpload}
            className="hidden"
          />

          {/* Typography Style Pills - Segmented switch */}
          <div className="flex items-center gap-0.5 sm:gap-1 p-0.5 rounded-xl bg-[var(--primary-soft)] border border-[var(--border)] text-[11px] sm:text-xs">
            <button
              type="button"
              onClick={() => setWritingStyle("clean")}
              className={`px-2 py-1 rounded-lg transition-all ${
                writingStyle === "clean"
                  ? "bg-[var(--primary)] text-[var(--on-primary)] font-semibold shadow-none"
                  : "text-[var(--text)] hover:text-[var(--secondary-ink)]"
              }`}
            >
              {t.diary?.styleClean || "Clean"}
            </button>
            <button
              type="button"
              onClick={() => setWritingStyle("classic")}
              className={`px-2 py-1 rounded-lg transition-all ${
                writingStyle === "classic"
                  ? "bg-[var(--primary)] text-[var(--on-primary)] font-semibold shadow-none font-serif"
                  : "text-[var(--text)] hover:text-[var(--secondary-ink)]"
              }`}
            >
              {t.diary?.styleClassic || "Classic"}
            </button>
            <button
              type="button"
              onClick={() => setWritingStyle("handwritten")}
              className={`px-2 py-1 rounded-lg transition-all ${
                writingStyle === "handwritten"
                  ? "bg-[var(--primary)] text-[var(--on-primary)] font-semibold shadow-none"
                  : "text-[var(--text)] hover:text-[var(--secondary-ink)]"
              }`}
            >
              <span className="italic">{t.diary?.styleHandwritten || "Handwritten"}</span>
            </button>
          </div>
        </div>

        {/* Right: Autosave Status & Word Counter */}
        <div className="flex items-center gap-2 sm:gap-3 text-xs ml-auto sm:ml-0">
          {/* Smart Trim Button if user accidentally pressed Enter many times */}
          {hasExcessiveBlankLines && (
            <button
              type="button"
              onClick={handleTrimExcessiveLines}
              className="flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-semibold bg-[var(--surface-muted)] text-[var(--warning)] border border-[var(--border)] transition-all cursor-pointer shadow-none"
              title={t.diary?.trimExtraLines || "Trim empty lines"}
            >
              <Eraser size={12} />
              <span className="hidden xs:inline">{t.diary?.trimExtraLines || "Trim empty lines"}</span>
            </button>
          )}

          {/* Status Indicator */}
          <div className="flex items-center gap-1 font-medium transition-colors select-none text-[11px] sm:text-xs">
            <span className="flex items-center gap-1 text-[var(--success)]">
              <Check size={12} />
              <span>{t.diary?.saved || "Saved"}</span>
            </span>
          </div>
        </div>
      </div>

      {/* Main Ruled Writing Page */}
      <div className="relative px-3 xs:px-5 sm:px-10 md:px-14 pt-4 sm:pt-6 pb-10">
        {/* Decorative spine binding on the left edge */}
        <div className="diary-spine-binding" />

        {/* Attached Images with Size Controls */}
        {images && images.length > 0 && (
          <div className="diary-image-container">
            {images.map((img) => {
              const sizeClass =
                img.size === "small"
                  ? "diary-img-size-small"
                  : img.size === "large"
                  ? "diary-img-size-large"
                  : img.size === "full"
                  ? "diary-img-size-full"
                  : "diary-img-size-medium";

              return (
                <div key={img.id} className={`group relative diary-image-wrapper ${sizeClass}`}>
                  <img
                    src={img.url}
                    alt={img.fileName || "Diary image"}
                    onClick={() => setViewingImage(img.url)}
                    className="w-full h-auto block rounded-xl object-contain max-h-[500px] cursor-zoom-in"
                  />

                  {/* Floating Size Selector & Remove Button Overlay */}
                  <div className="absolute top-2 right-2 flex flex-wrap justify-end items-center gap-1 p-1 bg-black/80 backdrop-blur-md rounded-lg shadow-none opacity-90 sm:opacity-0 sm:group-hover:opacity-100 transition-opacity z-10 border border-white/10 max-w-[calc(100%-16px)]">
                    <span className="text-[10px] text-[var(--text-muted)] font-mono px-1 select-none hidden xs:inline shrink-0">
                      {t.diary?.imageSize || "Size"}:
                    </span>
                    <button
                      type="button"
                      onClick={() => handleUpdateImageSize(img.id, "small")}
                      className={`px-1.5 xs:px-2 py-0.5 rounded text-[10px] xs:text-[11px] font-semibold transition-all cursor-pointer shrink-0 ${
                        img.size === "small"
                          ? "bg-[var(--primary)] text-[var(--on-primary)] shadow-none"
                          : "text-[var(--text)] hover:bg-[var(--secondary-soft)]"
                      }`}
                      title={t.diary?.small || "Small (25%)"}
                    >
                      S
                    </button>
                    <button
                      type="button"
                      onClick={() => handleUpdateImageSize(img.id, "medium")}
                      className={`px-1.5 xs:px-2 py-0.5 rounded text-[10px] xs:text-[11px] font-semibold transition-all cursor-pointer shrink-0 ${
                        img.size === "medium" || !img.size
                          ? "bg-[var(--primary)] text-[var(--on-primary)] shadow-none"
                          : "text-[var(--text)] hover:bg-[var(--secondary-soft)]"
                      }`}
                      title={t.diary?.medium || "Medium (50%)"}
                    >
                      M
                    </button>
                    <button
                      type="button"
                      onClick={() => handleUpdateImageSize(img.id, "large")}
                      className={`px-1.5 xs:px-2 py-0.5 rounded text-[10px] xs:text-[11px] font-semibold transition-all cursor-pointer shrink-0 ${
                        img.size === "large"
                          ? "bg-[var(--primary)] text-[var(--on-primary)] shadow-none"
                          : "text-[var(--text)] hover:bg-[var(--secondary-soft)]"
                      }`}
                      title={t.diary?.large || "Large (75%)"}
                    >
                      L
                    </button>
                    <button
                      type="button"
                      onClick={() => handleUpdateImageSize(img.id, "full")}
                      className={`px-1.5 xs:px-2 py-0.5 rounded text-[10px] xs:text-[11px] font-semibold transition-all cursor-pointer shrink-0 ${
                        img.size === "full"
                          ? "bg-[var(--primary)] text-[var(--on-primary)] shadow-none"
                          : "text-[var(--text)] hover:bg-[var(--secondary-soft)]"
                      }`}
                      title={t.diary?.full || "Full (100%)"}
                    >
                      Full
                    </button>
                    <div className="w-px h-3 bg-white/20 mx-0.5 shrink-0" />
                    <button
                      type="button"
                      onClick={() => handleDeleteImage(img.id)}
                      className="p-1 rounded text-[var(--danger)] hover:bg-[var(--danger)]/15 transition-colors cursor-pointer shrink-0"
                      title={t.diary?.removeImage || "Delete image"}
                    >
                      <Trash2 size={13} />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {/* CSS Grid Auto-Sizing Notebook Surface (ruled lines directly on text element so lines & text stay 1:1) */}
        <div className="grid w-full relative mb-6">
          {/* Invisible shadow element matching exact font, padding and line-breaks to control grid height */}
          <div
            style={{ "--rule-height": `${ruleHeightPx}px` } as React.CSSProperties}
            className={`invisible col-start-1 row-start-1 w-full min-h-[360px] whitespace-pre-wrap break-words pointer-events-none select-none diary-lined-textarea ${fontClass}`}
            aria-hidden="true"
          >
            {content + "\n"}
          </div>

          {/* Real Textarea with ruled background drawn on itself (scrolls together with text) */}
          <textarea
            ref={textareaRef}
            value={content}
            lang={/[\u0980-\u09FF]/.test(content) ? "bn" : lang}
            onChange={handleContentChange}
            onClick={updateCursorPosition}
            onKeyUp={updateCursorPosition}
            onSelect={updateCursorPosition}
            onFocus={updateCursorPosition}
            placeholder={t.diary?.writeDiaryPlaceholder || "Dear Diary, today I was thinking about..."}
            style={{ "--rule-height": `${ruleHeightPx}px` } as React.CSSProperties}
            className={`col-start-1 row-start-1 w-full h-full min-h-[360px] resize-none overflow-hidden diary-ruled-surface diary-lined-textarea ${fontClass}`}
            spellCheck={false}
          />
        </div>
      </div>

      {/* Image Lightbox */}
      {viewingImage && (
        <div
          className="fixed inset-0 z-[100] bg-black/90 backdrop-blur-sm flex items-center justify-center p-2 sm:p-6 cursor-zoom-out"
          style={{ paddingTop: "var(--page-safe-top)" }}
          onClick={() => setViewingImage(null)}
        >
          <div className="relative max-w-full max-h-full">
            <img
              src={viewingImage}
              alt="Fullscreen view"
              className="max-w-full max-h-[90vh] object-contain rounded-lg shadow-none"
              onClick={(e) => e.stopPropagation()}
            />
            <button
              type="button"
              className="absolute -top-10 right-0 sm:-right-10 text-white/70 hover:text-white p-2"
              onClick={() => setViewingImage(null)}
            >
              Close
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
