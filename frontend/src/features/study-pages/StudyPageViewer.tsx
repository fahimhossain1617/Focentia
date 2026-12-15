"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  AlertTriangle,
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  Camera,
  Check,
  CheckSquare,
  Crop,
  FileText,
  Image as ImageIcon,
  Loader2,
  Pencil,
  Plus,
  RotateCw,
  ScanLine,
  ShieldCheck,
  Sparkles,
  Square,
  Trash2,
  Undo2,
  X,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import { isNativePlatform } from "../../lib/backendUrl";
import { useSubViewBack } from "../../hooks/useSubViewBack";
import {
  captureCameraPhotoNative,
  pickGalleryPhotosNative,
  scanDocumentPagesNative,
} from "./studyPagesCapture";
import { requestDiagramRedraw, requestStudyPageOcr } from "./studyPagesOcrClient";
import {
  cropDiagramFromPage,
  isQuotaExceededError,
  pageBlobToRotatedJpegDataUrl,
  studyPagesService,
} from "./studyPagesService";
import PdfPreviewModal from "./PdfPreviewModal";
import type { StudyDiagramItem, StudyNoteRecord, StudyPageRecord } from "./types";

interface StudyPageViewerProps {
  note: StudyNoteRecord;
  userId?: string | null;
  lang: "en" | "bn";
  onBack: () => void;
  onNoteRenamed: (updated: StudyNoteRecord) => void;
  onShowToast: (msg: string, type?: "success" | "error" | "info") => void;
}

export default function StudyPageViewer({
  note,
  userId,
  lang,
  onBack,
  onNoteRenamed,
  onShowToast,
}: StudyPageViewerProps) {
  const isBn = lang === "bn";
  const isNative = isNativePlatform();

  const [pages, setPages] = useState<StudyPageRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [isAdding, setIsAdding] = useState(false);

  // Add Page bottom sheet + ML Kit fallback banner
  const [isAddSheetOpen, setIsAddSheetOpen] = useState(false);
  const [scannerFallbackMsg, setScannerFallbackMsg] = useState<string | null>(null);

  // Rename note state
  const [isRenaming, setIsRenaming] = useState(false);
  const [renameDraft, setRenameDraft] = useState(note.title);

  // Multi-select mode
  const [selectMode, setSelectMode] = useState(false);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);

  // Per-page view mode: original image vs typed text
  const [pageViewMode, setPageViewMode] = useState<Record<string, "original" | "typed">>({});
  const [typedDrafts, setTypedDrafts] = useState<Record<string, string>>({});

  // Fullscreen Zoom viewer
  const [zoomPage, setZoomPage] = useState<StudyPageRecord | null>(null);
  const [zoomScale, setZoomScale] = useState(1);

  // Undo delete banner
  const [undoSnapshot, setUndoSnapshot] = useState<StudyPageRecord | null>(null);
  const undoTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // PDF Preview Modal
  const [isPdfModalOpen, setIsPdfModalOpen] = useState(false);

  // AI OCR state + first-time consent modal
  const [isConsentModalOpen, setIsConsentModalOpen] = useState(false);
  const [pendingOcrPageIds, setPendingOcrPageIds] = useState<string[] | null>(null);
  const [isConvertingOcr, setIsConvertingOcr] = useState(false);
  const [ocrProgressText, setOcrProgressText] = useState<string | null>(null);

  // Diagram manual crop & AI redraw review modal
  const [redrawReview, setRedrawReview] = useState<{
    pageId: string;
    diagramId: string;
    originalUrl: string;
    svg: string;
  } | null>(null);
  const [redrawLoadingId, setRedrawLoadingId] = useState<string | null>(null);
  const [cropTargetPage, setCropTargetPage] = useState<StudyPageRecord | null>(null);
  const [cropBox, setCropBox] = useState({ x: 0.1, y: 0.2, width: 0.8, height: 0.4 });

  // Web file inputs
  const galleryInputRef = useRef<HTMLInputElement>(null);
  const cameraInputRef = useRef<HTMLInputElement>(null);

  const loadPages = useCallback(async () => {
    setLoading(true);
    try {
      const list = await studyPagesService.listPagesForNote(note.id, userId);
      setPages(list);
      const nextDrafts: Record<string, string> = {};
      for (const p of list) {
        if (typeof p.typedText === "string") {
          nextDrafts[p.id] = p.typedText;
        }
      }
      setTypedDrafts(nextDrafts);
    } finally {
      setLoading(false);
    }
  }, [note.id, userId]);

  useEffect(() => {
    loadPages();
  }, [loadPages]);

  useEffect(() => {
    setRenameDraft(note.title);
  }, [note.title]);

  useSubViewBack({
    active: Boolean(zoomPage),
    subViewName: "study-pages-zoom",
    page: "learning",
    onBack: () => setZoomPage(null),
  });

  useSubViewBack({
    active: isPdfModalOpen,
    subViewName: "study-pages-pdf",
    page: "learning",
    onBack: () => setIsPdfModalOpen(false),
  });

  useSubViewBack({
    active: isAddSheetOpen,
    subViewName: "study-pages-add-sheet",
    page: "learning",
    onBack: () => setIsAddSheetOpen(false),
  });

  // Create/revoke object URLs for page images cleanly
  const pageUrlMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const p of pages) {
      map.set(p.id, URL.createObjectURL(p.imageBlob));
    }
    return map;
  }, [pages]);

  useEffect(() => {
    return () => {
      pageUrlMap.forEach((url) => URL.revokeObjectURL(url));
    };
  }, [pageUrlMap]);

  useEffect(() => {
    return () => {
      if (undoTimerRef.current) clearTimeout(undoTimerRef.current);
    };
  }, []);

  const persistNewBlobs = async (
    blobs: Blob[],
    source: "scan" | "camera" | "gallery"
  ) => {
    if (blobs.length === 0) return;
    setIsAdding(true);
    try {
      await studyPagesService.addPages(
        {
          folderId: note.folderId,
          noteId: note.id,
          inputs: blobs,
          source,
        },
        userId
      );
      await loadPages();
      onShowToast(
        isBn
          ? `${blobs.length}টি পৃষ্ঠা যোগ হয়েছে`
          : `Added ${blobs.length} ${blobs.length === 1 ? "page" : "pages"}`,
        "success"
      );
    } catch (err: unknown) {
      if (isQuotaExceededError(err)) {
        onShowToast(
          isBn
            ? "ফোনে স্টোরেজ কম। কিছু জায়গা খালি করে আবার চেষ্টা করুন — আগের পেজগুলো নিরাপদ আছে।"
            : "Device storage is low. Free up space and try again — your saved pages are safe.",
          "error"
        );
      } else {
        onShowToast(
          isBn ? "ছবি সেভ করা যায়নি। আবার চেষ্টা করুন।" : "Could not save photo. Please try again.",
          "error"
        );
      }
    } finally {
      setIsAdding(false);
    }
  };

  // ── Capture Actions ───────────────────────────────────────────────────────
  const handleScanNative = async () => {
    setScannerFallbackMsg(null);
    const outcome = await scanDocumentPagesNative();
    if (outcome.status === "ok") {
      setIsAddSheetOpen(false);
      await persistNewBlobs(outcome.blobs, "scan");
      return;
    }
    if (outcome.status === "cancelled") {
      return;
    }
    if (outcome.status === "denied") {
      onShowToast(
        isBn
          ? "ক্যামেরা পারমিশন দেওয়া হয়নি। সেটিংস থেকে অনুমতি দিন।"
          : "Camera access was denied. You can enable it in Settings.",
        "error"
      );
      return;
    }
    if (outcome.status === "scanner_downloading") {
      setScannerFallbackMsg(
        isBn
          ? "ডকুমেন্ট স্ক্যানার এখনো ডাউনলোড হচ্ছে। এখন চাইলে নিচের ক্যামেরা দিয়ে ছবি তুলতে পারেন।"
          : "The document scanner is still downloading. You can use Camera right now instead."
      );
      return;
    }
    if (outcome.status === "scanner_unavailable") {
      setScannerFallbackMsg(
        isBn
          ? "এই ফোনে স্ক্যানার চালু করা যায়নি। এখন ক্যামেরা দিয়ে সরাসরি ছবি তুলুন।"
          : "Document scanner is unavailable on this device. Use Camera to take a photo instead."
      );
      return;
    }
    setScannerFallbackMsg(
      isBn
        ? "স্ক্যানার চালু করতে সমস্যা হয়েছে। ক্যামেরা দিয়ে ছবি তুলতে পারেন।"
        : "Could not open scanner. You can use Camera instead."
    );
  };

  const handleCameraCapture = async () => {
    setScannerFallbackMsg(null);
    if (!isNative) {
      cameraInputRef.current?.click();
      return;
    }
    setIsAddSheetOpen(false);
    const outcome = await captureCameraPhotoNative();
    if (outcome.status === "ok") {
      await persistNewBlobs(outcome.blobs, "camera");
    } else if (outcome.status === "denied") {
      onShowToast(
        isBn
          ? "ক্যামেরা পারমিশন দেওয়া হয়নি। আগের পেজগুলো নিরাপদ আছে।"
          : "Camera permission was denied. Your pages are safe.",
        "error"
      );
    } else if (outcome.status === "error") {
      onShowToast(
        isBn ? "ক্যামেরা খোলা যায়নি।" : outcome.message,
        "error"
      );
    }
  };

  const handleGalleryPick = async () => {
    setScannerFallbackMsg(null);
    if (!isNative) {
      galleryInputRef.current?.click();
      return;
    }
    setIsAddSheetOpen(false);
    const outcome = await pickGalleryPhotosNative();
    if (outcome.status === "ok") {
      await persistNewBlobs(outcome.blobs, "gallery");
    } else if (outcome.status === "denied") {
      onShowToast(
        isBn
          ? "গ্যালারি অ্যাক্সেস পাওয়া যায়নি।"
          : "Gallery access was denied.",
        "error"
      );
    } else if (outcome.status === "error") {
      onShowToast(
        isBn ? "গ্যালারি থেকে ছবি নেওয়া যায়নি।" : outcome.message,
        "error"
      );
    }
  };

  const handleWebFileInput = async (
    e: React.ChangeEvent<HTMLInputElement>,
    source: "camera" | "gallery"
  ) => {
    const files = Array.from(e.target.files || []);
    e.target.value = "";
    if (files.length === 0) return;
    setIsAddSheetOpen(false);
    await persistNewBlobs(files, source);
  };

  // ── Page Mutations ────────────────────────────────────────────────────────
  const handleRenameSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = renameDraft.trim();
    if (!trimmed) return;
    const updated = await studyPagesService.renameNote(note.id, trimmed, userId);
    if (updated) {
      onNoteRenamed(updated);
      setIsRenaming(false);
      onShowToast(isBn ? "নোটের নাম বদলানো হয়েছে" : "Note renamed", "success");
    }
  };

  const handleRotate = async (pageId: string) => {
    const updated = await studyPagesService.rotatePage(pageId, userId);
    if (updated) {
      setPages((prev) => prev.map((p) => (p.id === pageId ? updated : p)));
    }
  };

  const handleMove = async (index: number, direction: -1 | 1) => {
    const targetIdx = index + direction;
    if (targetIdx < 0 || targetIdx >= pages.length) return;
    const reordered = [...pages];
    const [moved] = reordered.splice(index, 1);
    reordered.splice(targetIdx, 0, moved);
    const updated = await studyPagesService.reorderPages(
      note.id,
      reordered.map((p) => p.id),
      userId
    );
    setPages(updated);
  };

  const handleDeleteWithUndo = async (pageId: string) => {
    const { deleted, remaining } = await studyPagesService.deletePageWithUndo(
      pageId,
      note.id,
      userId
    );
    setPages(remaining);
    setSelectedIds((prev) => prev.filter((id) => id !== pageId));

    if (deleted) {
      setUndoSnapshot(deleted);
      if (undoTimerRef.current) clearTimeout(undoTimerRef.current);
      undoTimerRef.current = setTimeout(() => {
        setUndoSnapshot(null);
      }, 6500);
    }
  };

  const handleUndoDelete = async () => {
    if (!undoSnapshot) return;
    const snap = undoSnapshot;
    setUndoSnapshot(null);
    if (undoTimerRef.current) clearTimeout(undoTimerRef.current);
    const restored = await studyPagesService.restoreDeletedPage(snap, userId);
    setPages(restored);
    onShowToast(isBn ? "পৃষ্ঠা ফিরিয়ে আনা হয়েছে" : "Page restored", "success");
  };

  const toggleSelectPage = (pageId: string) => {
    setSelectedIds((prev) =>
      prev.includes(pageId) ? prev.filter((id) => id !== pageId) : [...prev, pageId]
    );
  };

  // ── Typed Text (AI OCR) ───────────────────────────────────────────────────
  const runOcrForPages = async (targetIds: string[]) => {
    const targets = pages.filter((p) => targetIds.includes(p.id));
    if (targets.length === 0) return;

    setIsConvertingOcr(true);
    let convertedCount = 0;

    try {
      for (let i = 0; i < targets.length; i++) {
        const page = targets[i];
        setOcrProgressText(
          isBn
            ? `পৃষ্ঠা ${page.pageOrder + 1} টেক্সটে রূপান্তর হচ্ছে (${i + 1}/${targets.length})...`
            : `Converting page ${page.pageOrder + 1} (${i + 1}/${targets.length})...`
        );

        const dataUrl = await pageBlobToRotatedJpegDataUrl(
          page.imageBlob,
          page.rotation,
          1500,
          0.82
        );
        const ocrRes = await requestStudyPageOcr({
          imageDataUrl: dataUrl,
          lang,
          userId,
        });

        // Crop any detected diagrams from the original page by default
        const croppedDiagrams: StudyDiagramItem[] = [];
        for (const diag of ocrRes.diagrams || []) {
          try {
            const croppedDataUrl = await cropDiagramFromPage(
              page.imageBlob,
              page.rotation,
              diag.box
            );
            croppedDiagrams.push({
              id: `diag_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
              label: diag.label,
              box: diag.box,
              croppedDataUrl,
            });
          } catch {
            // Skip invalid crop silently
          }
        }

        const mergedDiagrams =
          croppedDiagrams.length > 0 ? croppedDiagrams : page.diagrams;

        const saved = await studyPagesService.saveTypedTextAndDiagrams(
          page.id,
          {
            typedText: ocrRes.text,
            diagrams: mergedDiagrams,
          },
          userId
        );

        if (saved) {
          convertedCount++;
          setPages((prev) => prev.map((p) => (p.id === saved.id ? saved : p)));
          setTypedDrafts((prev) => ({ ...prev, [saved.id]: saved.typedText || "" }));
          setPageViewMode((prev) => ({ ...prev, [saved.id]: "typed" }));
        }
      }

      if (convertedCount > 0) {
        onShowToast(
          isBn
            ? `${convertedCount}টি পৃষ্ঠা টেক্সটে রূপান্তর হয়েছে`
            : `Converted ${convertedCount} ${convertedCount === 1 ? "page" : "pages"} to text`,
          "success"
        );
      }
    } catch (err: unknown) {
      const message =
        (err as { message?: string })?.message ||
        (isBn ? "টেক্সটে রূপান্তর করা যায়নি।" : "Could not convert page to text.");
      onShowToast(message, "error");
    } finally {
      setIsConvertingOcr(false);
      setOcrProgressText(null);
    }
  };

  const handleTurnIntoTextClick = (specificPageIds?: string[]) => {
    const targetIds =
      specificPageIds && specificPageIds.length > 0
        ? specificPageIds
        : selectedIds.length > 0
        ? selectedIds
        : pages.map((p) => p.id);

    if (targetIds.length === 0) return;

    if (!studyPagesService.hasAiConsent(userId)) {
      setPendingOcrPageIds(targetIds);
      setIsConsentModalOpen(true);
      return;
    }

    runOcrForPages(targetIds);
  };

  const handleSaveTypedEdit = async (pageId: string) => {
    const text = typedDrafts[pageId] ?? "";
    const saved = await studyPagesService.saveTypedTextAndDiagrams(
      pageId,
      { typedText: text },
      userId
    );
    if (saved) {
      setPages((prev) => prev.map((p) => (p.id === saved.id ? saved : p)));
      onShowToast(isBn ? "টেক্সট সেভ হয়েছে" : "Text saved", "success");
    }
  };

  // ── Manual Diagram Crop & Optional AI Redraw ──────────────────────────────
  const handleConfirmManualCrop = async () => {
    if (!cropTargetPage) return;
    try {
      const croppedDataUrl = await cropDiagramFromPage(
        cropTargetPage.imageBlob,
        cropTargetPage.rotation,
        cropBox
      );
      const newDiagram: StudyDiagramItem = {
        id: `diag_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        label: isBn ? "চিত্র" : "Figure",
        box: { ...cropBox },
        croppedDataUrl,
      };
      const nextDiagrams = [...(cropTargetPage.diagrams || []), newDiagram];
      const saved = await studyPagesService.saveTypedTextAndDiagrams(
        cropTargetPage.id,
        { diagrams: nextDiagrams },
        userId
      );
      if (saved) {
        setPages((prev) => prev.map((p) => (p.id === saved.id ? saved : p)));
        setPageViewMode((prev) => ({ ...prev, [saved.id]: "typed" }));
      }
      setCropTargetPage(null);
      onShowToast(isBn ? "চিত্র যোগ হয়েছে" : "Figure cropped and added", "success");
    } catch {
      onShowToast(isBn ? "চিত্র ক্রপ করা যায়নি" : "Could not crop figure", "error");
    }
  };

  const handleRedrawDiagram = async (pageId: string, diagram: StudyDiagramItem) => {
    if (!studyPagesService.hasAiConsent(userId)) {
      onShowToast(
        isBn ? "আগে AI কনসেন্ট দিন।" : "Please accept AI consent first.",
        "info"
      );
      return;
    }
    setRedrawLoadingId(diagram.id);
    try {
      const res = await requestDiagramRedraw({
        croppedDataUrl: diagram.croppedDataUrl,
        lang,
        userId,
      });
      setRedrawReview({
        pageId,
        diagramId: diagram.id,
        originalUrl: diagram.croppedDataUrl,
        svg: res.svg,
      });
    } catch (err: unknown) {
      onShowToast(
        (err as { message?: string })?.message ||
          (isBn ? "AI চিত্র আঁকতে পারেনি।" : "Could not redraw diagram."),
        "error"
      );
    } finally {
      setRedrawLoadingId(null);
    }
  };

  const handleApproveRedraw = async () => {
    if (!redrawReview) return;
    const targetPage = pages.find((p) => p.id === redrawReview.pageId);
    if (!targetPage) return;
    const nextDiagrams = (targetPage.diagrams || []).map((d) =>
      d.id === redrawReview.diagramId
        ? { ...d, aiRedrawSvg: redrawReview.svg, aiRedrawApproved: true }
        : d
    );
    const saved = await studyPagesService.saveTypedTextAndDiagrams(
      targetPage.id,
      { diagrams: nextDiagrams },
      userId
    );
    if (saved) {
      setPages((prev) => prev.map((p) => (p.id === saved.id ? saved : p)));
    }
    setRedrawReview(null);
    onShowToast(isBn ? "নতুন চিত্র অনুমোদিত হয়েছে" : "Redrawn figure approved", "success");
  };

  const handleRemoveDiagram = async (pageId: string, diagramId: string) => {
    const targetPage = pages.find((p) => p.id === pageId);
    if (!targetPage) return;
    const nextDiagrams = (targetPage.diagrams || []).filter((d) => d.id !== diagramId);
    const saved = await studyPagesService.saveTypedTextAndDiagrams(
      pageId,
      { diagrams: nextDiagrams },
      userId
    );
    if (saved) {
      setPages((prev) => prev.map((p) => (p.id === saved.id ? saved : p)));
    }
  };

  const formatDateAdded = (iso: string) => {
    try {
      return new Date(iso).toLocaleDateString(isBn ? "bn-BD" : "en-US", {
        day: "numeric",
        month: "short",
        year: "numeric",
      });
    } catch {
      return iso.slice(0, 10);
    }
  };

  return (
    <div className="flex flex-col gap-4 pb-28">
      {/* Hidden Web File Inputs */}
      <input
        ref={galleryInputRef}
        type="file"
        accept="image/*"
        multiple
        className="hidden"
        onChange={(e) => handleWebFileInput(e, "gallery")}
      />
      <input
        ref={cameraInputRef}
        type="file"
        accept="image/*"
        capture="environment"
        className="hidden"
        onChange={(e) => handleWebFileInput(e, "camera")}
      />

      {/* Top Note Header */}
      <div className="rounded-2xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#111827] p-3.5 sm:p-4 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0 flex-1">
            <button
              type="button"
              onClick={onBack}
              aria-label={isBn ? "ফিরে যান" : "Back"}
              className="p-2 -ml-1 rounded-xl text-muted-foreground hover:text-foreground hover:bg-black/5 dark:hover:bg-white/5 cursor-pointer shrink-0"
            >
              <ArrowLeft className="w-5 h-5" />
            </button>

            {isRenaming ? (
              <form onSubmit={handleRenameSubmit} className="flex items-center gap-1.5 flex-1 min-w-0">
                <input
                  type="text"
                  value={renameDraft}
                  onChange={(e) => setRenameDraft(e.target.value)}
                  className="input-field flex-1 min-w-0 text-sm py-1.5 px-2.5 rounded-lg"
                  autoFocus
                />
                <button
                  type="submit"
                  className="p-1.5 rounded-lg bg-blue-600 text-white cursor-pointer"
                  aria-label={isBn ? "সেভ" : "Save"}
                >
                  <Check className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setIsRenaming(false);
                    setRenameDraft(note.title);
                  }}
                  className="p-1.5 rounded-lg text-muted-foreground hover:bg-black/5 dark:hover:bg-white/5 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </form>
            ) : (
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1.5">
                  <h2 className="text-base sm:text-lg font-bold text-foreground truncate">
                    {note.title}
                  </h2>
                  <button
                    type="button"
                    onClick={() => setIsRenaming(true)}
                    title={isBn ? "নাম বদলান" : "Rename note"}
                    className="p-1 rounded-lg text-muted-foreground hover:text-foreground hover:bg-black/5 dark:hover:bg-white/5 cursor-pointer shrink-0"
                  >
                    <Pencil className="w-3.5 h-3.5" />
                  </button>
                </div>
                <p className="text-xs text-muted-foreground">
                  {isBn
                    ? `মোট ${pages.length} পৃষ্ঠা`
                    : `${pages.length} ${pages.length === 1 ? "page" : "pages"}`}
                  {selectMode && selectedIds.length > 0 && (
                    <span className="ml-1.5 text-blue-600 dark:text-blue-400 font-semibold">
                      •{" "}
                      {isBn
                        ? `${selectedIds.length}টি বাছাই করা`
                        : `${selectedIds.length} selected`}
                    </span>
                  )}
                </p>
              </div>
            )}
          </div>

          {/* Primary Actions */}
          {pages.length > 0 && (
            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={() => {
                  setSelectMode((v) => !v);
                  if (selectMode) setSelectedIds([]);
                }}
                className={`px-2.5 py-2 rounded-xl text-xs font-semibold border transition-all cursor-pointer ${
                  selectMode
                    ? "bg-blue-600 text-white border-blue-600"
                    : "border-slate-200 dark:border-white/10 text-muted-foreground hover:text-foreground"
                }`}
              >
                {selectMode
                  ? isBn
                    ? "বাছাই শেষ"
                    : "Done"
                  : isBn
                  ? "বাছাই"
                  : "Select"}
              </button>
            </div>
          )}
        </div>

        {/* Action Row: Turn into Text + Make PDF */}
        {pages.length > 0 && (
          <div className="grid grid-cols-2 gap-2.5 pt-1">
            <button
              type="button"
              disabled={isConvertingOcr}
              onClick={() => handleTurnIntoTextClick()}
              className="py-2.5 px-3 rounded-xl text-xs sm:text-sm font-semibold flex items-center justify-center gap-1.5 bg-indigo-500/10 hover:bg-indigo-500/20 text-indigo-700 dark:text-indigo-300 border border-indigo-500/25 disabled:opacity-50 transition-all cursor-pointer"
            >
              {isConvertingOcr ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Sparkles className="w-4 h-4" />
              )}
              <span>
                {isBn ? "টেক্সট বানান" : "Turn into Text"}
                {selectedIds.length > 0 ? ` (${selectedIds.length})` : ""}
              </span>
            </button>

            <button
              type="button"
              onClick={() => setIsPdfModalOpen(true)}
              className="py-2.5 px-3 rounded-xl text-xs sm:text-sm font-semibold flex items-center justify-center gap-1.5 bg-blue-600 hover:bg-blue-500 text-white transition-all cursor-pointer"
            >
              <FileText className="w-4 h-4" />
              <span>
                {isBn ? "PDF বানান" : "Make PDF"}
                {selectedIds.length > 0 ? ` (${selectedIds.length})` : ""}
              </span>
            </button>
          </div>
        )}

        {/* OCR Progress Bar */}
        {ocrProgressText && (
          <div className="flex items-center gap-2 px-3 py-2 rounded-xl bg-indigo-500/10 text-indigo-700 dark:text-indigo-300 text-xs font-medium">
            <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
            <span>{ocrProgressText}</span>
          </div>
        )}
      </div>

      {/* Device-only Privacy Reminder */}
      <div className="flex items-center gap-2 px-3.5 py-2.5 rounded-xl bg-slate-100/80 dark:bg-white/[0.04] border border-slate-200/70 dark:border-white/[0.06] text-xs text-muted-foreground">
        <ShieldCheck className="w-4 h-4 text-emerald-500 shrink-0" />
        <span>
          {isBn
            ? "এই ছবিগুলো শুধু আপনার ফোনেই থাকে — সার্ভারে সিঙ্ক হয় না।"
            : "Photos stay on your device only — not synced to the server."}
        </span>
      </div>

      {/* Undo Delete Banner */}
      {undoSnapshot && (
        <div className="flex items-center justify-between gap-3 px-4 py-3 rounded-2xl bg-slate-900 dark:bg-slate-800 text-white text-xs sm:text-sm">
          <span>
            {isBn
              ? `পৃষ্ঠা ${undoSnapshot.pageOrder + 1} মুছে ফেলা হয়েছে`
              : `Page ${undoSnapshot.pageOrder + 1} deleted`}
          </span>
          <button
            type="button"
            onClick={handleUndoDelete}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-blue-500 hover:bg-blue-400 text-white font-semibold cursor-pointer"
          >
            <Undo2 className="w-3.5 h-3.5" />
            <span>{isBn ? "ফিরিয়ে আনুন" : "Undo"}</span>
          </button>
        </div>
      )}

      {/* Large "+ Add Page" CTA (Always Easy to Reach, No Overlap with Bottom Nav) */}
      <button
        type="button"
        disabled={isAdding}
        onClick={() => {
          setScannerFallbackMsg(null);
          setIsAddSheetOpen(true);
        }}
        className="w-full py-3.5 px-5 rounded-2xl bg-blue-600 hover:bg-blue-500 active:scale-[0.99] text-white font-bold text-sm sm:text-base flex items-center justify-center gap-2 transition-all cursor-pointer disabled:opacity-60"
      >
        {isAdding ? (
          <Loader2 className="w-5 h-5 animate-spin" />
        ) : (
          <Plus className="w-5 h-5" strokeWidth={2.5} />
        )}
        <span>{isBn ? "+ নতুন পৃষ্ঠা যোগ করুন" : "+ Add Page"}</span>
      </button>

      {/* Pages Vertical List */}
      {loading ? (
        <div className="py-12 flex flex-col items-center justify-center gap-2 text-muted-foreground">
          <Loader2 className="w-6 h-6 animate-spin text-blue-500" />
          <p className="text-xs">{isBn ? "লোড হচ্ছে..." : "Loading pages..."}</p>
        </div>
      ) : pages.length === 0 ? (
        <div className="py-14 px-5 rounded-2xl border border-dashed border-slate-200 dark:border-white/10 bg-white/60 dark:bg-[#111827]/40 text-center flex flex-col items-center">
          <div className="w-14 h-14 rounded-2xl bg-blue-500/10 text-blue-500 flex items-center justify-center mb-3">
            <ImageIcon className="w-7 h-7" />
          </div>
          <h3 className="text-sm sm:text-base font-bold text-foreground">
            {isBn ? "এখনো কোনো পৃষ্ঠা যোগ করা হয়নি" : "No pages yet"}
          </h3>
          <p className="text-xs sm:text-sm text-muted-foreground mt-1 max-w-xs">
            {isBn
              ? "খাতা বা বইয়ের ছবি স্ক্যান করুন, ক্যামেরায় তুলুন বা গ্যালারি থেকে যোগ করুন। পরে যেকোনো দিন আরও পৃষ্ঠা যোগ করতে পারবেন।"
              : "Scan pages, take a photo, or pick from your gallery. You can add more pages on any later day."}
          </p>
        </div>
      ) : (
        <div className="flex flex-col gap-4">
          {pages.map((page, index) => {
            const pageNum = index + 1;
            const imgUrl = pageUrlMap.get(page.id) || "";
            const isSelected = selectedIds.includes(page.id);
            const hasTyped = Boolean(page.typedText && page.typedText.trim().length > 0);
            const activeView = pageViewMode[page.id] || "original";

            return (
              <div
                key={page.id}
                className={`rounded-2xl border transition-all bg-white dark:bg-[#111827] overflow-hidden ${
                  isSelected
                    ? "border-blue-500 ring-2 ring-blue-500/20"
                    : "border-slate-200 dark:border-white/10"
                }`}
              >
                {/* Page Card Header */}
                <div className="flex items-center justify-between gap-2 px-3.5 py-2.5 border-b border-slate-100 dark:border-white/5">
                  <div className="flex items-center gap-2 min-w-0">
                    {selectMode && (
                      <button
                        type="button"
                        onClick={() => toggleSelectPage(page.id)}
                        className="text-blue-600 dark:text-blue-400 cursor-pointer shrink-0"
                        aria-label={isBn ? "পৃষ্ঠা বাছাই করুন" : "Select page"}
                      >
                        {isSelected ? (
                          <CheckSquare className="w-5 h-5" />
                        ) : (
                          <Square className="w-5 h-5 text-muted-foreground" />
                        )}
                      </button>
                    )}
                    <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-bold bg-blue-500/10 text-blue-600 dark:text-blue-400">
                      {isBn ? `পৃষ্ঠা ${pageNum}` : `Page ${pageNum}`}
                    </span>
                    <span className="text-[11px] text-muted-foreground truncate">
                      {isBn ? "যোগ করা হয়েছে" : "Added"} {formatDateAdded(page.addedAt)}
                    </span>
                  </div>

                  {/* Page Controls: Reorder, Rotate, Zoom, Delete */}
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      disabled={index === 0}
                      onClick={() => handleMove(index, -1)}
                      title={isBn ? "উপরে নিন" : "Move up"}
                      className="p-1.5 rounded-lg text-muted-foreground hover:text-foreground hover:bg-black/5 dark:hover:bg-white/5 disabled:opacity-30 cursor-pointer"
                    >
                      <ArrowUp className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      disabled={index === pages.length - 1}
                      onClick={() => handleMove(index, 1)}
                      title={isBn ? "নিচে নিন" : "Move down"}
                      className="p-1.5 rounded-lg text-muted-foreground hover:text-foreground hover:bg-black/5 dark:hover:bg-white/5 disabled:opacity-30 cursor-pointer"
                    >
                      <ArrowDown className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => handleRotate(page.id)}
                      title={isBn ? "ঘোরান" : "Rotate"}
                      className="p-1.5 rounded-lg text-muted-foreground hover:text-foreground hover:bg-black/5 dark:hover:bg-white/5 cursor-pointer"
                    >
                      <RotateCw className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setZoomPage(page);
                        setZoomScale(1);
                      }}
                      title={isBn ? "বড় করে দেখুন" : "Zoom"}
                      className="p-1.5 rounded-lg text-muted-foreground hover:text-foreground hover:bg-black/5 dark:hover:bg-white/5 cursor-pointer"
                    >
                      <ZoomIn className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDeleteWithUndo(page.id)}
                      title={isBn ? "মুছুন" : "Delete"}
                      className="p-1.5 rounded-lg text-muted-foreground hover:text-rose-500 hover:bg-rose-500/10 cursor-pointer"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>

                {/* Original vs Typed Toggle (shown when typed text or diagrams exist) */}
                {(hasTyped || (page.diagrams && page.diagrams.length > 0)) && (
                  <div className="px-3.5 pt-2.5 flex items-center justify-between gap-2">
                    <div className="inline-flex p-0.5 rounded-xl bg-slate-100 dark:bg-white/5">
                      <button
                        type="button"
                        onClick={() =>
                          setPageViewMode((prev) => ({ ...prev, [page.id]: "original" }))
                        }
                        className={`px-3 py-1 rounded-lg text-xs font-semibold cursor-pointer ${
                          activeView === "original"
                            ? "bg-white dark:bg-[#1e293b] text-foreground shadow-xs"
                            : "text-muted-foreground"
                        }`}
                      >
                        {isBn ? "মূল ছবি" : "Original"}
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          setPageViewMode((prev) => ({ ...prev, [page.id]: "typed" }))
                        }
                        className={`px-3 py-1 rounded-lg text-xs font-semibold cursor-pointer ${
                          activeView === "typed"
                            ? "bg-white dark:bg-[#1e293b] text-foreground shadow-xs"
                            : "text-muted-foreground"
                        }`}
                      >
                        {isBn ? "টাইপ করা টেক্সট" : "Typed Text"}
                      </button>
                    </div>

                    <button
                      type="button"
                      onClick={() => {
                        setCropTargetPage(page);
                        setCropBox({ x: 0.1, y: 0.2, width: 0.8, height: 0.4 });
                      }}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-semibold text-blue-600 dark:text-blue-400 bg-blue-500/10 hover:bg-blue-500/20 cursor-pointer"
                    >
                      <Crop className="w-3.5 h-3.5" />
                      <span>{isBn ? "চিত্র ক্রপ" : "Crop Figure"}</span>
                    </button>
                  </div>
                )}

                {/* Page Content: Original Image OR Editable Typed Text + Diagrams */}
                {activeView === "original" ? (
                  <div
                    className="p-3 flex justify-center bg-slate-50/70 dark:bg-black/20 cursor-pointer"
                    onClick={() => {
                      if (selectMode) {
                        toggleSelectPage(page.id);
                      } else {
                        setZoomPage(page);
                        setZoomScale(1);
                      }
                    }}
                  >
                    {imgUrl && (
                      <img
                        src={imgUrl}
                        alt={`Page ${pageNum}`}
                        className="max-h-[460px] w-auto object-contain rounded-xl transition-transform"
                        style={{ transform: `rotate(${page.rotation}deg)` }}
                      />
                    )}
                  </div>
                ) : (
                  <div className="p-3.5 space-y-3">
                    <textarea
                      value={typedDrafts[page.id] ?? page.typedText ?? ""}
                      onChange={(e) =>
                        setTypedDrafts((prev) => ({ ...prev, [page.id]: e.target.value }))
                      }
                      rows={8}
                      placeholder={
                        isBn
                          ? "টাইপ করা টেক্সট এখানে এডিট করতে পারবেন..."
                          : "Edit your typed text here..."
                      }
                      className="input-field w-full text-sm leading-relaxed p-3 rounded-xl resize-y"
                    />
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] text-muted-foreground">
                        {isBn
                          ? "মূল ছবিটি অক্ষত আছে — আলাদাভাবে সেভ করা থাকে"
                          : "Original photo is never overwritten"}
                      </span>
                      <button
                        type="button"
                        onClick={() => handleSaveTypedEdit(page.id)}
                        className="px-3.5 py-1.5 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold cursor-pointer"
                      >
                        {isBn ? "সেভ করুন" : "Save"}
                      </button>
                    </div>

                    {/* Diagrams Section */}
                    {page.diagrams && page.diagrams.length > 0 && (
                      <div className="pt-2 border-t border-slate-100 dark:border-white/10 space-y-2.5">
                        <p className="text-xs font-bold text-foreground">
                          {isBn ? "চিত্রসমূহ (মূল ছবি থেকে ক্রপ করা)" : "Figures (Cropped from original)"}
                        </p>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                          {page.diagrams.map((diag) => (
                            <div
                              key={diag.id}
                              className="rounded-xl border border-slate-200 dark:border-white/10 p-2.5 bg-slate-50 dark:bg-white/[0.02] space-y-2"
                            >
                              {diag.aiRedrawApproved && diag.aiRedrawSvg ? (
                                <div
                                  className="bg-white rounded-lg p-2 flex items-center justify-center [&>svg]:max-h-44 [&>svg]:w-auto"
                                  dangerouslySetInnerHTML={{ __html: diag.aiRedrawSvg }}
                                />
                              ) : (
                                <img
                                  src={diag.croppedDataUrl}
                                  alt={diag.label || "Figure"}
                                  className="max-h-44 w-full object-contain rounded-lg bg-white"
                                />
                              )}
                              <div className="flex items-center justify-between gap-1.5">
                                <button
                                  type="button"
                                  disabled={redrawLoadingId === diag.id}
                                  onClick={() => handleRedrawDiagram(page.id, diag)}
                                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-semibold bg-indigo-500/10 text-indigo-700 dark:text-indigo-300 hover:bg-indigo-500/20 disabled:opacity-50 cursor-pointer"
                                >
                                  {redrawLoadingId === diag.id ? (
                                    <Loader2 className="w-3 h-3 animate-spin" />
                                  ) : (
                                    <Sparkles className="w-3 h-3" />
                                  )}
                                  <span>{isBn ? "AI দিয়ে আঁকুন" : "Redraw with AI"}</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleRemoveDiagram(page.id, diag.id)}
                                  className="p-1 rounded-lg text-muted-foreground hover:text-rose-500 cursor-pointer"
                                  aria-label={isBn ? "মুছুন" : "Remove"}
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* ── ADD PAGE BOTTOM SHEET ─────────────────────────────────────────── */}
      {isAddSheetOpen &&
        typeof document !== "undefined" &&
        createPortal(
          <div
            className="fixed inset-0 z-[10000] flex items-end sm:items-center justify-center bg-black/60 backdrop-blur-xs"
            onClick={() => setIsAddSheetOpen(false)}
          >
            <div
              className="w-full sm:max-w-md rounded-t-3xl sm:rounded-3xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#111827] p-5 pb-[max(1.5rem,env(safe-area-inset-bottom))] space-y-3"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-center justify-between pb-1">
                <h3 className="text-base font-bold text-foreground">
                  {isBn ? "নতুন পৃষ্ঠা যোগ করুন" : "Add Page"}
                </h3>
                <button
                  type="button"
                  onClick={() => setIsAddSheetOpen(false)}
                  className="p-1.5 rounded-xl text-muted-foreground hover:bg-black/5 dark:hover:bg-white/5 cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              {scannerFallbackMsg && (
                <div className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/25 text-amber-800 dark:text-amber-200 text-xs flex items-start gap-2">
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{scannerFallbackMsg}</span>
                </div>
              )}

              {/* 1. Scan (Android Native Only) */}
              {isNative && (
                <button
                  type="button"
                  onClick={handleScanNative}
                  className="w-full p-4 rounded-2xl border border-blue-500/25 bg-blue-500/10 hover:bg-blue-500/15 flex items-center gap-3.5 text-left transition-all cursor-pointer"
                >
                  <div className="w-11 h-11 rounded-xl bg-blue-600 text-white flex items-center justify-center shrink-0">
                    <ScanLine className="w-5 h-5" />
                  </div>
                  <div>
                    <p className="text-sm font-bold text-foreground">
                      {isBn ? "স্ক্যান করুন" : "Scan"}
                    </p>
                    <p className="text-xs text-muted-foreground">
                      {isBn
                        ? "পরিষ্কার স্ক্যান লুক, একসাথে একাধিক পৃষ্ঠা"
                        : "Clean scanned look, multi-page"}
                    </p>
                  </div>
                </button>
              )}

              {/* 2. Camera */}
              <button
                type="button"
                onClick={handleCameraCapture}
                className="w-full p-4 rounded-2xl border border-slate-200 dark:border-white/10 bg-slate-50 dark:bg-white/[0.04] hover:bg-slate-100 dark:hover:bg-white/[0.07] flex items-center gap-3.5 text-left transition-all cursor-pointer"
              >
                <div className="w-11 h-11 rounded-xl bg-emerald-600 text-white flex items-center justify-center shrink-0">
                  <Camera className="w-5 h-5" />
                </div>
                <div>
                  <p className="text-sm font-bold text-foreground">
                    {isBn ? "ক্যামেরা" : "Camera"}
                  </p>
                  <p className="text-xs text-muted-foreground">
                    {isBn
                      ? "সরাসরি ক্যামেরা খুলবে, আসল ছবি থাকবে"
                      : "Open camera directly, keep original photo"}
                  </p>
                </div>
              </button>

              {/* 3. Gallery */}
              <button
                type="button"
                onClick={handleGalleryPick}
                className="w-full p-4 rounded-2xl border border-slate-200 dark:border-white/10 bg-slate-50 dark:bg-white/[0.04] hover:bg-slate-100 dark:hover:bg-white/[0.07] flex items-center gap-3.5 text-left transition-all cursor-pointer"
              >
                <div className="w-11 h-11 rounded-xl bg-indigo-600 text-white flex items-center justify-center shrink-0">
                  <ImageIcon className="w-5 h-5" />
                </div>
                <div>
                  <p className="text-sm font-bold text-foreground">
                    {isBn ? "গ্যালারি" : "Gallery"}
                  </p>
                  <p className="text-xs text-muted-foreground">
                    {isBn
                      ? "ফোনের গ্যালারি বা Google Photos থেকে একাধিক ছবি বাছাই"
                      : "Pick one or multiple photos from gallery"}
                  </p>
                </div>
              </button>
            </div>
          </div>,
          document.body
        )}

      {/* ── FIRST-TIME AI CONSENT MODAL ───────────────────────────────────── */}
      {isConsentModalOpen &&
        typeof document !== "undefined" &&
        createPortal(
          <div
            className="fixed inset-0 z-[10001] flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs"
            onClick={() => setIsConsentModalOpen(false)}
          >
            <div
              className="w-full max-w-md rounded-3xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#111827] p-6 space-y-4"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="w-12 h-12 rounded-2xl bg-indigo-500/10 text-indigo-600 dark:text-indigo-400 flex items-center justify-center">
                <Sparkles className="w-6 h-6" />
              </div>
              <div>
                <h3 className="text-base font-bold text-foreground">
                  {isBn ? "ছবি AI সার্ভিসে পাঠানো হবে" : "Send page photo to AI?"}
                </h3>
                <p className="text-xs sm:text-sm text-muted-foreground mt-1.5 leading-relaxed">
                  {isBn
                    ? "টেক্সট বের করার জন্য আপনার বাছাই করা পৃষ্ঠার ছবি একটি AI সার্ভিসে পাঠানো হবে। আপনার মূল ছবি ফোনেই নিরাপদ থাকবে এবং বদলাবে না।"
                    : "To turn your page into editable text, the selected page image will be sent to an AI service. Your original photo stays safe on your device."}
                </p>
              </div>
              <div className="flex items-center justify-end gap-2.5 pt-2">
                <button
                  type="button"
                  onClick={() => {
                    setIsConsentModalOpen(false);
                    setPendingOcrPageIds(null);
                  }}
                  className="px-4 py-2.5 rounded-xl text-xs sm:text-sm font-semibold text-muted-foreground hover:bg-black/5 dark:hover:bg-white/5 cursor-pointer"
                >
                  {isBn ? "বাতিল" : "Cancel"}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    studyPagesService.setAiConsent(userId);
                    setIsConsentModalOpen(false);
                    const ids = pendingOcrPageIds;
                    setPendingOcrPageIds(null);
                    if (ids && ids.length > 0) {
                      runOcrForPages(ids);
                    }
                  }}
                  className="px-4 py-2.5 rounded-xl text-xs sm:text-sm font-bold bg-blue-600 hover:bg-blue-500 text-white cursor-pointer"
                >
                  {isBn ? "ঠিক আছে, চালিয়ে যান" : "I Agree, Continue"}
                </button>
              </div>
            </div>
          </div>,
          document.body
        )}

      {/* ── FULLSCREEN ZOOM MODAL ─────────────────────────────────────────── */}
      {zoomPage &&
        typeof document !== "undefined" &&
        createPortal(
          <div
            className="fixed inset-0 z-[10002] bg-black/95 flex flex-col"
            onClick={() => setZoomPage(null)}
          >
            <div
              className="flex items-center justify-between px-4 py-3 text-white shrink-0"
              onClick={(e) => e.stopPropagation()}
            >
              <span className="text-sm font-semibold">
                {isBn ? `পৃষ্ঠা ${zoomPage.pageOrder + 1}` : `Page ${zoomPage.pageOrder + 1}`}
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setZoomScale((s) => Math.max(1, Number((s - 0.5).toFixed(1))))}
                  className="p-2 rounded-xl bg-white/10 hover:bg-white/20 cursor-pointer"
                  aria-label="Zoom out"
                >
                  <ZoomOut className="w-4 h-4" />
                </button>
                <span className="text-xs font-mono min-w-10 text-center">
                  {Math.round(zoomScale * 100)}%
                </span>
                <button
                  type="button"
                  onClick={() => setZoomScale((s) => Math.min(3, Number((s + 0.5).toFixed(1))))}
                  className="p-2 rounded-xl bg-white/10 hover:bg-white/20 cursor-pointer"
                  aria-label="Zoom in"
                >
                  <ZoomIn className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => setZoomPage(null)}
                  className="p-2 rounded-xl bg-white/10 hover:bg-white/20 cursor-pointer"
                  aria-label="Close"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>
            <div
              className="flex-1 overflow-auto flex items-center justify-center p-4"
              onClick={(e) => e.stopPropagation()}
            >
              <img
                src={pageUrlMap.get(zoomPage.id) || ""}
                alt={`Page ${zoomPage.pageOrder + 1}`}
                className="max-w-full max-h-full object-contain transition-transform origin-center"
                style={{
                  transform: `scale(${zoomScale}) rotate(${zoomPage.rotation}deg)`,
                }}
              />
            </div>
          </div>,
          document.body
        )}

      {/* ── MANUAL FIGURE CROP MODAL ──────────────────────────────────────── */}
      {cropTargetPage &&
        typeof document !== "undefined" &&
        createPortal(
          <div
            className="fixed inset-0 z-[10002] flex items-center justify-center p-4 bg-black/70 backdrop-blur-xs"
            onClick={() => setCropTargetPage(null)}
          >
            <div
              className="w-full max-w-md rounded-3xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#111827] p-5 space-y-4 max-h-[90vh] overflow-y-auto"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-bold text-foreground">
                  {isBn ? "মূল পৃষ্ঠা থেকে চিত্র ক্রপ করুন" : "Crop Figure from Original Page"}
                </h3>
                <button
                  type="button"
                  onClick={() => setCropTargetPage(null)}
                  className="p-1.5 rounded-lg text-muted-foreground cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="relative rounded-xl overflow-hidden bg-slate-100 dark:bg-black/30">
                <img
                  src={pageUrlMap.get(cropTargetPage.id) || ""}
                  alt="Crop preview"
                  className="w-full max-h-64 object-contain"
                />
                <div
                  className="absolute border-2 border-blue-500 bg-blue-500/15 pointer-events-none"
                  style={{
                    left: `${cropBox.x * 100}%`,
                    top: `${cropBox.y * 100}%`,
                    width: `${cropBox.width * 100}%`,
                    height: `${cropBox.height * 100}%`,
                  }}
                />
              </div>

              <div className="grid grid-cols-2 gap-3 text-xs">
                <label className="space-y-1">
                  <span className="text-muted-foreground">{isBn ? "বাম থেকে" : "Left"}</span>
                  <input
                    type="range"
                    min={0}
                    max={0.8}
                    step={0.02}
                    value={cropBox.x}
                    onChange={(e) => {
                      const x = Number(e.target.value);
                      setCropBox((b) => ({ ...b, x, width: Math.min(b.width, 1 - x) }));
                    }}
                    className="w-full"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-muted-foreground">{isBn ? "উপর থেকে" : "Top"}</span>
                  <input
                    type="range"
                    min={0}
                    max={0.8}
                    step={0.02}
                    value={cropBox.y}
                    onChange={(e) => {
                      const y = Number(e.target.value);
                      setCropBox((b) => ({ ...b, y, height: Math.min(b.height, 1 - y) }));
                    }}
                    className="w-full"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-muted-foreground">{isBn ? "প্রস্থ" : "Width"}</span>
                  <input
                    type="range"
                    min={0.15}
                    max={1 - cropBox.x}
                    step={0.02}
                    value={cropBox.width}
                    onChange={(e) => setCropBox((b) => ({ ...b, width: Number(e.target.value) }))}
                    className="w-full"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-muted-foreground">{isBn ? "উচ্চতা" : "Height"}</span>
                  <input
                    type="range"
                    min={0.15}
                    max={1 - cropBox.y}
                    step={0.02}
                    value={cropBox.height}
                    onChange={(e) => setCropBox((b) => ({ ...b, height: Number(e.target.value) }))}
                    className="w-full"
                  />
                </label>
              </div>

              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setCropTargetPage(null)}
                  className="px-4 py-2 rounded-xl text-xs font-semibold text-muted-foreground cursor-pointer"
                >
                  {isBn ? "বাতিল" : "Cancel"}
                </button>
                <button
                  type="button"
                  onClick={handleConfirmManualCrop}
                  className="px-4 py-2 rounded-xl text-xs font-bold bg-blue-600 text-white cursor-pointer"
                >
                  {isBn ? "চিত্র যোগ করুন" : "Add Figure"}
                </button>
              </div>
            </div>
          </div>,
          document.body
        )}

      {/* ── SIDE-BY-SIDE AI REDRAW APPROVAL MODAL ──────────────────────────── */}
      {redrawReview &&
        typeof document !== "undefined" &&
        createPortal(
          <div
            className="fixed inset-0 z-[10002] flex items-center justify-center p-4 bg-black/70 backdrop-blur-xs"
            onClick={() => setRedrawReview(null)}
          >
            <div
              className="w-full max-w-lg rounded-3xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#111827] p-5 space-y-4 max-h-[90vh] overflow-y-auto"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-center justify-between">
                <h3 className="text-base font-bold text-foreground">
                  {isBn ? "আসল ও AI চিত্র মিলিয়ে দেখুন" : "Compare Original & AI Redraw"}
                </h3>
                <button
                  type="button"
                  onClick={() => setRedrawReview(null)}
                  className="p-1.5 rounded-lg text-muted-foreground cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/25 text-amber-800 dark:text-amber-200 text-xs flex items-start gap-2">
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>
                  {isBn
                    ? "সতর্কতা: AI আঁকা চিত্রে কোণ বা লেবেল ভুল হতে পারে। ভালো করে মিলিয়ে তবেই অনুমোদন করুন।"
                    : "Warning: Angles or labels in AI redraws can be wrong. Check carefully before approving."}
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="rounded-xl border border-slate-200 dark:border-white/10 p-2.5 bg-slate-50 dark:bg-white/[0.02]">
                  <p className="text-[11px] font-semibold text-muted-foreground mb-1.5">
                    {isBn ? "আসল চিত্র" : "Original"}
                  </p>
                  <img
                    src={redrawReview.originalUrl}
                    alt="Original figure"
                    className="max-h-52 w-full object-contain rounded-lg bg-white"
                  />
                </div>
                <div className="rounded-xl border border-slate-200 dark:border-white/10 p-2.5 bg-slate-50 dark:bg-white/[0.02]">
                  <p className="text-[11px] font-semibold text-muted-foreground mb-1.5">
                    {isBn ? "AI আঁকা চিত্র" : "AI Redraw"}
                  </p>
                  <div
                    className="max-h-52 bg-white rounded-lg p-2 flex items-center justify-center [&>svg]:max-h-48 [&>svg]:w-auto"
                    dangerouslySetInnerHTML={{ __html: redrawReview.svg }}
                  />
                </div>
              </div>

              <div className="flex justify-end gap-2.5">
                <button
                  type="button"
                  onClick={() => setRedrawReview(null)}
                  className="px-4 py-2.5 rounded-xl text-xs sm:text-sm font-semibold text-muted-foreground hover:bg-black/5 dark:hover:bg-white/5 cursor-pointer"
                >
                  {isBn ? "আসলটিই রাখুন" : "Keep Original"}
                </button>
                <button
                  type="button"
                  onClick={handleApproveRedraw}
                  className="px-4 py-2.5 rounded-xl text-xs sm:text-sm font-bold bg-blue-600 hover:bg-blue-500 text-white cursor-pointer"
                >
                  {isBn ? "অনুমোদন করুন" : "Approve Redraw"}
                </button>
              </div>
            </div>
          </div>,
          document.body
        )}

      {/* ── PDF PREVIEW, SHARE & DOWNLOAD MODAL ───────────────────────────── */}
      <PdfPreviewModal
        isOpen={isPdfModalOpen}
        onClose={() => setIsPdfModalOpen(false)}
        noteTitle={note.title}
        allPages={pages}
        selectedPageIds={selectedIds}
        lang={lang}
      />
    </div>
  );
}
