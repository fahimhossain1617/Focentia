"use client";

import React, { useState, useEffect, useMemo, useRef } from "react";
import { ArrowLeft, Edit3, Trash2, Calendar, BookOpen, ClipboardPenLine } from "lucide-react";
import { useTranslation } from "../../hooks/useTranslation";
import { DiaryTopic, DiaryEntry, DiaryImage } from "../../types";
import { formatDiaryDate } from "../../services/diaryStorageService";
import DiaryEditor from "./DiaryEditor";
import DiaryTopicModal from "./DiaryTopicModal";
import ConfirmDeleteModal from "../ui/ConfirmDeleteModal";
import { useDiaryLineMetrics } from "./useDiaryLineMetrics";

interface DiaryTopicViewProps {
  topic: DiaryTopic;
  initialMode?: "read" | "edit";
  onBackToTOC: () => void;
  onSaveEntry: (
    topicId: string,
    entryId: string,
    title: string,
    content: string,
    images?: DiaryImage[]
  ) => void;
  onUpdateTopic: (topicId: string, title: string, description?: string, category?: string, theme?: string) => void;
  onDeleteTopic: (topicId: string) => void;
  onOpenSearch: () => void;
  lang: "en" | "bn";
}

export default function DiaryTopicView({
  topic,
  initialMode = "read",
  onBackToTOC,
  onSaveEntry,
  onUpdateTopic,
  onDeleteTopic,
  onOpenSearch,
  lang,
}: DiaryTopicViewProps) {
  const { t } = useTranslation();
  const [mode, setMode] = useState<"read" | "edit">(initialMode);
  const [isEditModalOpen, setIsEditModalOpen] = useState(false);
  const [showDeleteModal, setShowDeleteModal] = useState(false);
  const [viewingImage, setViewingImage] = useState<string | null>(null);
  const readSurfaceRef = useRef<HTMLDivElement>(null);
  const readProbeRef = useRef<HTMLDivElement>(null);
  const { linePitchPx: readLinePitchPx, probeText: readProbeText } = useDiaryLineMetrics(
    readProbeRef,
    readSurfaceRef,
    `${mode}:${topic.id}:${lang}`,
    36
  );

  // Sync mode whenever topic or initialMode changes
  useEffect(() => {
    setMode(initialMode);
  }, [initialMode, topic.id]);

  // Single continuous infinite document for this topic
  const continuousEntry: DiaryEntry = useMemo(() => {
    if (!topic.entries || topic.entries.length === 0) {
      return {
        id: "entry_" + topic.id,
        title: "",
        content: "",
        images: [],
        createdAt: topic.createdAt,
        updatedAt: topic.updatedAt,
      };
    }
    if (topic.entries.length === 1) {
      return topic.entries[0];
    }
    // If legacy entries exist, smoothly merge their contents into a continuous document
    const combinedContent = topic.entries
      .map((e) => e.content)
      .filter(Boolean)
      .join("\n\n");
    const combinedImages = topic.entries.flatMap((e) => e.images || []);
    return {
      ...topic.entries[0],
      content: combinedContent,
      images: combinedImages,
    };
  }, [topic]);

  const handleDeleteEntireTopic = () => {
    setShowDeleteModal(true);
  };

  const handleConfirmDelete = () => {
    setShowDeleteModal(false);
    onDeleteTopic(topic.id);
    onBackToTOC();
  };

  const wordCount = continuousEntry.content
    ? continuousEntry.content.trim().split(/\s+/).filter(Boolean).length
    : 0;

  return (
    <div className="motion-page ff-page-safe-top max-w-6xl mx-auto w-full pb-14">
      {/* Top Header Controls */}
      <div className="flex items-center justify-between gap-3 mb-4">
        {/* Back Button */}
        <button
          type="button"
          onClick={onBackToTOC}
          className="ff-glass-icon-btn w-10 h-10 shrink-0"
          aria-label={t.diary?.backToTOC || "Table of Contents"}
          title={t.diary?.backToTOC || "Table of Contents"}
        >
          <ArrowLeft className="w-5 h-5" strokeWidth={2} />
        </button>

        {/* Right Actions: Mode Toggle, Edit Topic Details & Delete */}
        <div className="flex items-center gap-1.5 sm:gap-2 justify-end">
          {/* Mode Switcher: Read vs Edit */}
          {mode === "read" ? (
            <button
              type="button"
              onClick={() => setMode("edit")}
              className="p-1.5 sm:p-2 rounded-xl text-[var(--text-muted)] hover:text-[var(--secondary-ink)] hover:bg-[var(--secondary-soft)] border border-transparent hover:border-[var(--border)] transition-colors cursor-pointer shrink-0"
              title={t.diary?.edit || "Edit"}
              aria-label={t.diary?.edit || "Edit"}
            >
              <Edit3 size={16} />
            </button>
          ) : (
            <button
              type="button"
              onClick={() => setMode("read")}
              className="p-1.5 sm:p-2 rounded-xl text-[var(--text-muted)] hover:text-[var(--secondary-ink)] hover:bg-[var(--secondary-soft)] border border-transparent hover:border-[var(--border)] transition-colors cursor-pointer shrink-0"
              title={t.diary?.readMode || "Read"}
              aria-label={t.diary?.readMode || "Read"}
            >
              <BookOpen size={16} />
            </button>
          )}

          {/* Edit Topic Details Modal */}
          <button
            type="button"
            onClick={() => setIsEditModalOpen(true)}
            className="p-1.5 sm:p-2 rounded-xl text-[var(--text-muted)] hover:text-[var(--secondary-ink)] hover:bg-[var(--secondary-soft)] border border-transparent hover:border-[var(--border)] transition-colors cursor-pointer shrink-0"
            title={t.diary?.editTopic || "Edit Topic Details"}
            aria-label={t.diary?.editTopic || "Edit Topic Details"}
          >
            <ClipboardPenLine size={16} />
          </button>

          {/* Delete Topic */}
          <button
            type="button"
            onClick={handleDeleteEntireTopic}
            className="p-1.5 sm:p-2 rounded-xl text-[var(--text-muted)] hover:text-[var(--danger)] hover:bg-[var(--surface-muted)] border border-transparent transition-colors cursor-pointer shrink-0"
            title={t.diary?.delete || "Delete Topic"}
            aria-label="Delete Topic"
          >
            <Trash2 size={16} />
          </button>
        </div>
      </div>

      {/* Topic Title & Date Info Banner */}
      <div className="mb-4 sm:mb-6 px-1">
        <h1
          className="text-2xl md:text-3xl lg:text-4xl font-bold tracking-tight text-foreground"
        >
          {topic.title}
        </h1>

        {/* Entry Human Timestamp & Word Count */}
        <div className="flex items-center gap-2 mt-2 text-xs font-medium text-[var(--text-muted)] flex-wrap">
          <div className="flex items-center gap-1.5">
            <Calendar size={13} className="text-[var(--secondary-ink)]" />
            <span>{formatDiaryDate(continuousEntry.createdAt, lang)}</span>
          </div>
          <span className="text-[var(--border)] select-none">•</span>
          <span className="text-[var(--text-muted)] text-[11px] font-medium">
            {wordCount} {t.diary?.words || "words"}
          </span>
        </div>
      </div>

      {/* Realistic Ruled Notebook Surface */}
      <div className="diary-notebook-paper">
        {mode === "edit" ? (
          <DiaryEditor
            key={continuousEntry.id}
            entry={continuousEntry}
            onSave={(newTitle, newContent, newImages) =>
              onSaveEntry(topic.id, continuousEntry.id, newTitle, newContent, newImages)
            }
            lang={lang}
          />
        ) : (
          /* Clean Read View */
          <div className="relative px-5 sm:px-14 pt-6 pb-12">
            {/* Left spine binding decor */}
            <div className="diary-spine-binding" />

            {/* Attached Images in Read Mode */}
            {continuousEntry.images && continuousEntry.images.length > 0 && (
              <div
                className="diary-image-container"
                style={{ "--diary-line-pitch": `${readLinePitchPx}px` } as React.CSSProperties}
              >
                {continuousEntry.images.map((img) => {
                  const sizeClass =
                    img.size === "small"
                      ? "diary-img-size-small"
                      : img.size === "large"
                      ? "diary-img-size-large"
                      : img.size === "full"
                      ? "diary-img-size-full"
                      : "diary-img-size-medium";

                  return (
                    <div key={img.id} className={`diary-image-wrapper ${sizeClass}`}>
                      <img
                        src={img.url}
                        alt={img.fileName || "Diary photo"}
                        onClick={() => setViewingImage(img.url)}
                        className="w-full h-auto block rounded-xl object-contain max-h-[550px] cursor-zoom-in"
                      />
                    </div>
                  );
                })}
              </div>
            )}

            {/* Hidden 20-line calibration probe measuring actual rendered WebView line pitch in Read mode */}
            <div
              ref={readProbeRef}
              aria-hidden="true"
              className="diary-line-probe diary-font-clean"
              style={{ "--diary-line": "36px" } as React.CSSProperties}
            >
              {readProbeText}
            </div>

            {/* Text Content in Read Mode */}
            {continuousEntry.content && continuousEntry.content.trim() ? (
              <div
                ref={readSurfaceRef}
                lang={/[\u0980-\u09FF]/.test(continuousEntry.content) ? "bn" : lang}
                className="w-full whitespace-pre-wrap break-words diary-ruled-surface diary-lined-textarea diary-font-clean select-text"
                style={
                  {
                    minHeight: "360px",
                    color: "var(--text)",
                    "--diary-line": "36px",
                    "--diary-line-pitch": `${readLinePitchPx}px`,
                  } as React.CSSProperties
                }
              >
                {continuousEntry.content}
              </div>
            ) : (
              (!continuousEntry.images || continuousEntry.images.length === 0) && (
                <div className="pt-20 pb-16 text-center">
                  <p className="text-sm text-[var(--text-muted)] mb-4 pt-2">
                    {t.diary?.blankPagePrompt || "This page is currently blank."}
                  </p>
                  <button
                    type="button"
                    onClick={() => setMode("edit")}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-semibold bg-[var(--primary)] hover:bg-[var(--primary-hover)] text-[var(--on-primary)] transition-all cursor-pointer shadow-none"
                  >
                    <Edit3 size={14} />
                    <span>{t.diary?.startWriting || "Start Writing"}</span>
                  </button>
                </div>
              )
            )}
          </div>
        )}
      </div>

      {/* Edit Topic Modal */}
      <DiaryTopicModal
        isOpen={isEditModalOpen}
        onClose={() => setIsEditModalOpen(false)}
        onSubmit={(newTitle, newDesc, newCat, newTheme) =>
          onUpdateTopic(topic.id, newTitle, newDesc, newCat, newTheme)
        }
        onDelete={() => {
          onDeleteTopic(topic.id);
          onBackToTOC();
        }}
        initialTopic={topic}
      />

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

      {/* Custom Delete Confirmation Modal */}
      <ConfirmDeleteModal
        isOpen={showDeleteModal}
        onClose={() => setShowDeleteModal(false)}
        onConfirm={handleConfirmDelete}
        title={lang === "bn" ? "ডায়েরি টপিক মুছে ফেলতে চান?" : "Delete Diary Topic?"}
        message={
          lang === "bn"
            ? "আপনি কি নিশ্চিত যে এই টপিক এবং এর সমস্ত পৃষ্ঠা মুছে ফেলতে চান? এটি আর ফিরিয়ে আনা যাবে না।"
            : "Are you sure you want to delete this topic and all its contents? This action cannot be undone."
        }
        confirmLabel={lang === "bn" ? "মুছুন" : "Delete"}
        cancelLabel={lang === "bn" ? "বাতিল" : "Cancel"}
      />
    </div>
  );
}
