"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  AlertCircle,
  Bookmark,
  BookOpen,
  Check,
  Download,
  FileText,
  FolderOpen,
  RotateCcw,
  X,
} from "lucide-react";
import { backNavigationStack } from "@/lib/backNavigationStack";
import { formatRealFileSize } from "@/lib/ai/attachmentStorage";
import type { PdfDestination, PdfJob } from "@/types/glory";
import styles from "./GloryPdfProgressCard.module.css";

export interface GloryPdfProgressCardProps {
  job: PdfJob;
  lang: "bn" | "en";
  onDownload: (job: PdfJob) => void | Promise<void>;
  onSaveToDestination: (job: PdfJob, destination: PdfDestination) => void | Promise<void>;
  onRetry: () => void;
}

function clampPercent(val: number): number {
  if (!Number.isFinite(val)) return 0;
  return Math.max(0, Math.min(100, Math.round(val)));
}

function toBnDigits(input: string | number): string {
  const map = ["০", "১", "২", "৩", "৪", "৫", "৬", "৭", "৮", "৯"];
  return String(input).replace(/\d/g, (d) => map[Number(d)] ?? d);
}

function formatNum(val: number, isBn: boolean): string {
  return isBn ? toBnDigits(val) : String(val);
}

function getStatusLabel(job: PdfJob, isBn: boolean): string {
  switch (job.stage) {
    case "queued":
      return isBn ? "প্রস্তুত হচ্ছে..." : "Queued...";
    case "outlining":
      return isBn ? "আউটলাইন তৈরি হচ্ছে..." : "Building outline...";
    case "writing_sections": {
      const done = formatNum(job.completedSections, isBn);
      const total = formatNum(Math.max(1, job.totalSections), isBn);
      return isBn
        ? `সেকশন লেখা হচ্ছে (${done}/${total})`
        : `Writing section ${done} of ${total}`;
    }
    case "rendering_pages": {
      const done = formatNum(job.renderedPages, isBn);
      const total = formatNum(Math.max(1, job.totalPages), isBn);
      return isBn
        ? `পৃষ্ঠা রেন্ডার হচ্ছে (${done}/${total})`
        : `Rendering page ${done} of ${total}`;
    }
    case "saving":
      return isBn ? "PDF তৈরি হচ্ছে..." : "Finalizing PDF...";
    case "done": {
      const pages = formatNum(Math.max(1, job.totalPages), isBn);
      const sizeStr = job.fileSize && job.fileSize > 0 ? ` · ${formatRealFileSize(job.fileSize)}` : "";
      return isBn ? `${pages} পৃষ্ঠা${sizeStr}` : `${pages} pages${sizeStr}`;
    }
    case "failed":
      return isBn ? "তৈরি সম্পন্ন হয়নি" : "Generation stopped";
    default:
      return "";
  }
}

function dataUrlToObjectUrl(dataUrl?: string): string | null {
  if (!dataUrl || typeof window === "undefined") return null;
  try {
    const commaIdx = dataUrl.indexOf(",");
    if (commaIdx === -1) return null;
    const header = dataUrl.slice(5, commaIdx);
    const semiIdx = header.indexOf(";");
    const mime = semiIdx > 0 ? header.slice(0, semiIdx) : "application/pdf";
    const binary = atob(dataUrl.slice(commaIdx + 1));
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
      bytes[i] = binary.charCodeAt(i);
    }
    return URL.createObjectURL(new Blob([bytes], { type: mime }));
  } catch {
    return null;
  }
}

export default function GloryPdfProgressCard({
  job,
  lang,
  onDownload,
  onSaveToDestination,
  onRetry,
}: GloryPdfProgressCardProps) {
  const isBn = lang === "bn";
  const pct =
    job.stage === "failed"
      ? Math.min(99, clampPercent(job.progressPercent))
      : clampPercent(job.progressPercent);
  const isDone = job.stage === "done";
  const isFailed = job.stage === "failed";
  const isActive = !isDone && !isFailed;
  const isLandscape = job.orientation === "landscape";

  const [mounted, setMounted] = useState(false);
  const [previewOpen, setPreviewOpen] = useState(false);
  const [cardSaveOpen, setCardSaveOpen] = useState(false);
  const [modalSaveOpen, setModalSaveOpen] = useState(false);
  const [savingDest, setSavingDest] = useState<PdfDestination | null>(null);

  const cardSaveWrapRef = useRef<HTMLDivElement | null>(null);
  const modalSaveWrapRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    setMounted(true);
  }, []);

  const blobUrl = useMemo(
    () => (previewOpen && job.pdfDataUrl ? dataUrlToObjectUrl(job.pdfDataUrl) : null),
    [previewOpen, job.pdfDataUrl]
  );

  useEffect(() => {
    return () => {
      if (blobUrl) {
        try {
          URL.revokeObjectURL(blobUrl);
        } catch {}
      }
    };
  }, [blobUrl]);

  // Close save menus on outside click
  useEffect(() => {
    if (!cardSaveOpen && !modalSaveOpen) return undefined;
    const onDown = (e: PointerEvent) => {
      const t = e.target as Node | null;
      if (!t) return;
      if (cardSaveOpen && !cardSaveWrapRef.current?.contains(t)) {
        setCardSaveOpen(false);
      }
      if (modalSaveOpen && !modalSaveWrapRef.current?.contains(t)) {
        setModalSaveOpen(false);
      }
    };
    document.addEventListener("pointerdown", onDown);
    return () => document.removeEventListener("pointerdown", onDown);
  }, [cardSaveOpen, modalSaveOpen]);

  // Preview modal Escape + Android Back stack
  useEffect(() => {
    if (!previewOpen) return undefined;
    let closedByBack = false;
    const token = backNavigationStack.push({
      subViewName: "glory_pdf_preview",
      onBack: () => {
        closedByBack = true;
        setModalSaveOpen(false);
        setPreviewOpen(false);
      },
    });
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        setModalSaveOpen(false);
        setPreviewOpen(false);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
      if (!closedByBack) {
        backNavigationStack.remove(token);
      }
    };
  }, [previewOpen]);

  const savedSet = new Set<PdfDestination>([
    ...(job.savedDestinations || []),
    ...(job.destination ? [job.destination] : []),
  ]);

  const handleSaveChoice = async (dest: PdfDestination) => {
    setCardSaveOpen(false);
    setModalSaveOpen(false);
    setSavingDest(dest);
    try {
      await onSaveToDestination(job, dest);
    } finally {
      setSavingDest(null);
    }
  };

  // Smooth blur interpolation: 12px at 0% -> 0px at 100%
  const blurPx = isDone ? 0 : Number((12 * (1 - pct / 100)).toFixed(2));

  const renderSaveMenu = (destOpen: boolean) =>
    destOpen ? (
      <div className={styles.saveMenu} role="menu">
        <button
          type="button"
          role="menuitem"
          className={styles.saveMenuItem}
          onClick={() => void handleSaveChoice("notes")}
        >
          <FolderOpen size={14} aria-hidden="true" />
          <span>{isBn ? "নোটস ও ফাইলস" : "Notes & Files"}</span>
          {savedSet.has("notes") ? <Check size={13} className={styles.savedCheck} aria-hidden="true" /> : null}
        </button>
        <button
          type="button"
          role="menuitem"
          className={styles.saveMenuItem}
          onClick={() => void handleSaveChoice("pdf_section")}
        >
          <BookOpen size={14} aria-hidden="true" />
          <span>{isBn ? "PDF সেকশন" : "PDF section"}</span>
          {savedSet.has("pdf_section") ? <Check size={13} className={styles.savedCheck} aria-hidden="true" /> : null}
        </button>
      </div>
    ) : null;

  return (
    <>
      <div
        className={styles.card}
        role="region"
        aria-label={isBn ? "PDF কার্ড" : "PDF card"}
      >
        {/* TOP controls on finished card: Download + Save (NOT at bottom) */}
        {isDone ? (
          <div className={styles.topControls}>
            <button
              type="button"
              className={styles.topBtnPrimary}
              onClick={() => void onDownload(job)}
            >
              <Download size={13} aria-hidden="true" />
              <span>{isBn ? "ডাউনলোড" : "Download"}</span>
            </button>

            <div className={styles.saveWrap} ref={cardSaveWrapRef}>
              <button
                type="button"
                className={styles.topBtnSecondary}
                disabled={savingDest !== null}
                aria-haspopup="menu"
                aria-expanded={cardSaveOpen}
                onClick={() => setCardSaveOpen((prev) => !prev)}
              >
                <Bookmark size={13} aria-hidden="true" />
                <span>
                  {savingDest
                    ? isBn
                      ? "সেভ হচ্ছে..."
                      : "Saving..."
                    : isBn
                      ? "সেভ"
                      : "Save"}
                </span>
              </button>
              {renderSaveMenu(cardSaveOpen)}
            </div>
          </div>
        ) : null}

        <div className={styles.header}>
          <div className={styles.iconBadge} aria-hidden="true">
            {isFailed ? <AlertCircle size={17} /> : <FileText size={17} />}
          </div>
          <div className={styles.headerText}>
            <p className={styles.kicker}>{isBn ? "গ্লোরি PDF" : "Glory PDF"}</p>
            <h4 className={styles.title}>{job.title}</h4>
          </div>
        </div>

        <div className={styles.previewSection}>
          {isDone ? (
            <button
              type="button"
              className={`${styles.previewFrame} ${styles.previewFrameBtn} ${
                isLandscape ? styles.previewFrameLandscape : ""
              }`}
              aria-label={isBn ? "PDF প্রিভিউ খুলুন" : "Open PDF preview"}
              onClick={() => {
                setCardSaveOpen(false);
                setPreviewOpen(true);
              }}
            >
              {job.previewDataUrl ? (
                <img
                  src={job.previewDataUrl}
                  alt={job.title}
                  className={styles.previewImage}
                  style={{ filter: "blur(0px)" }}
                  draggable={false}
                />
              ) : (
                <div className={styles.skeletonSheet} aria-hidden="true">
                  <div className={styles.skelBar} />
                  <div className={styles.skelTitle} />
                  <div className={styles.skelLine} />
                  <div className={styles.skelLineShort} />
                </div>
              )}
            </button>
          ) : (
            <div
              className={`${styles.previewFrame} ${
                isLandscape ? styles.previewFrameLandscape : ""
              }`}
            >
              {job.previewDataUrl ? (
                <img
                  src={job.previewDataUrl}
                  alt={job.title}
                  className={styles.previewImage}
                  style={{ filter: `blur(${blurPx}px)` }}
                  draggable={false}
                />
              ) : (
                <div
                  className={styles.skeletonSheet}
                  style={{ filter: `blur(${Math.max(1, Math.min(8, blurPx * 0.5))}px)` }}
                  aria-hidden="true"
                >
                  <div className={styles.skelBar} />
                  <div className={styles.skelTitle} />
                  <div className={styles.skelLine} />
                  <div className={styles.skelLine} />
                  <div className={styles.skelLineShort} />
                  <div className={styles.skelLine} />
                  <div className={styles.skelLineShort} />
                  <div className={styles.skelBox} />
                </div>
              )}

              {isActive ? (
                <div className={styles.scanLine} aria-hidden="true">
                  <div className={styles.scanWash} />
                </div>
              ) : null}

              <span
                className={`${styles.percentPill} ${
                  isFailed ? styles.percentPillFailed : ""
                }`}
                aria-live="polite"
              >
                {formatNum(pct, isBn)}%
              </span>

              <div className={styles.progressTrack} aria-hidden="true">
                <div
                  className={`${styles.progressFill} ${
                    isFailed ? styles.progressFillFailed : ""
                  }`}
                  style={{ width: `${pct}%` }}
                />
              </div>
            </div>
          )}

          <div className={styles.statusRow}>
            <p className={styles.statusLabel} aria-live="polite">
              {getStatusLabel(job, isBn)}
            </p>
            {isDone && savedSet.size > 0 ? (
              <span className={styles.destChip}>
                {savedSet.has("pdf_section") && savedSet.has("notes")
                  ? isBn
                    ? "সেভ হয়েছে"
                    : "Saved"
                  : savedSet.has("pdf_section")
                    ? isBn
                      ? "PDF সেকশন"
                      : "PDF section"
                    : isBn
                      ? "নোটস ও ফাইলস"
                      : "Notes & Files"}
              </span>
            ) : null}
          </div>

          {isFailed && job.error ? (
            <p className={styles.errorText} role="alert">
              {job.error}
            </p>
          ) : null}

          {isFailed ? (
            <button type="button" className={styles.retryBtn} onClick={onRetry}>
              <RotateCcw size={14} aria-hidden="true" />
              <span>{isBn ? "আবার চেষ্টা করো" : "Retry"}</span>
            </button>
          ) : null}
        </div>
      </div>

      {/* PDF Preview Modal with Download + Save at the TOP */}
      {mounted && previewOpen
        ? createPortal(
            <div
              className={styles.modalBackdrop}
              role="dialog"
              aria-modal="true"
              aria-label={job.title}
              onClick={(e) => {
                if (e.target === e.currentTarget) {
                  setModalSaveOpen(false);
                  setPreviewOpen(false);
                }
              }}
            >
              <div className={styles.modalPanel}>
                <div className={styles.modalHeader}>
                  <h3 className={styles.modalTitle}>{job.title}</h3>

                  <div className={styles.modalTopActions}>
                    <button
                      type="button"
                      className={styles.topBtnPrimary}
                      onClick={() => void onDownload(job)}
                    >
                      <Download size={13} aria-hidden="true" />
                      <span>{isBn ? "ডাউনলোড" : "Download"}</span>
                    </button>

                    <div className={styles.saveWrap} ref={modalSaveWrapRef}>
                      <button
                        type="button"
                        className={styles.topBtnSecondary}
                        disabled={savingDest !== null}
                        aria-haspopup="menu"
                        aria-expanded={modalSaveOpen}
                        onClick={() => setModalSaveOpen((prev) => !prev)}
                      >
                        <Bookmark size={13} aria-hidden="true" />
                        <span>
                          {savingDest
                            ? isBn
                              ? "সেভ হচ্ছে..."
                              : "Saving..."
                            : isBn
                              ? "সেভ"
                              : "Save"}
                        </span>
                      </button>
                      {renderSaveMenu(modalSaveOpen)}
                    </div>

                    <button
                      type="button"
                      className={styles.modalCloseBtn}
                      aria-label={isBn ? "বন্ধ করো" : "Close preview"}
                      onClick={() => {
                        setModalSaveOpen(false);
                        setPreviewOpen(false);
                      }}
                    >
                      <X size={16} aria-hidden="true" />
                    </button>
                  </div>
                </div>

                <div className={styles.modalBody}>
                  {blobUrl ? (
                    <iframe
                      src={blobUrl}
                      title={job.title}
                      className={styles.modalIframe}
                    />
                  ) : job.previewDataUrl ? (
                    <img
                      src={job.previewDataUrl}
                      alt={job.title}
                      className={styles.modalFallbackImg}
                    />
                  ) : (
                    <p className={styles.statusLabel}>
                      {isBn ? "প্রিভিউ লোড করা যায়নি।" : "Could not load preview."}
                    </p>
                  )}
                </div>
              </div>
            </div>,
            document.body
          )
        : null}
    </>
  );
}
