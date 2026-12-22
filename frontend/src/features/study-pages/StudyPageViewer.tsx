"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { motion } from "framer-motion";
import {
  AlertTriangle,
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  Check,
  ChevronRight,
  Crop,
  Download,
  Globe,
  Image as ImageIcon,
  Link2,
  Lock,
  MoreVertical,
  Pencil,
  Plus,
  Printer,
  RefreshCw,
  RotateCw,
  ScanLine,
  Sparkles,
  SquarePen,
  Trash2,
  Undo2,
  X,
} from "lucide-react";
import ConfirmDeleteModal from "../../components/ui/ConfirmDeleteModal";
import Spinner from "../../components/ui/Spinner";
import { isNativePlatform, resolveApiUrl } from "../../lib/backendUrl";
import { shareLink } from "../../lib/shareLink";
import { supabase } from "../../lib/supabaseClient";
import { useAuth } from "../../context/AuthContext";
import { useSubViewBack } from "../../hooks/useSubViewBack";
import { buildEncryptedShareBundle, SHARE_MAX_PAGES } from "./studyShareCrypto";
import {
  pickGalleryPhotosNative,
  scanDocumentPagesNative,
} from "./studyPagesCapture";
import { requestStudyPageOcr } from "./studyPagesOcrClient";
import {
  downloadGeneratedStudyPdf,
  generateStudyPdf,
} from "./studyPagesPdf";
import {
  cropDiagramFromPage,
  isQuotaExceededError,
  pageBlobToRotatedJpegDataUrl,
  studyPagesService,
} from "./studyPagesService";
import {
  enhanceDocumentToScanBlob,
  getEffectiveScanRotation,
  renderCroppedRotatedCanvas,
} from "./scanEnhancer";
import { cropFigureFromCleanCanvas, type NormalizedBbox } from "./figureCropper";
import { computeDensePageSlices, mergeSectionedOcrResults } from "./densePageSlicer";
import { debugLogOcrStage } from "./latexValidation";
import AnimatedOverflowMenu from "./AnimatedOverflowMenu";
import CaptureReviewModal from "./CaptureReviewModal";
import CropPageModal from "./CropPageModal";
import FullscreenPageReader from "./FullscreenPageReader";
import AiTypingLoader from "./AiTypingLoader";
import MultiFileLoadingOverlay from "../../components/ui/MultiFileLoadingOverlay";
import PrintNoteSheet from "./PrintNoteSheet";
import TypedPageSheet from "./TypedPageSheet";
import TypedBlocksEditorModal from "./TypedBlocksEditorModal";
import { legacyTextToTypedBlocks } from "./typedPageRenderer";
import type {
  PageAnnotation,
  StructuredPage,
  StudyDiagramBox,
  StudyNoteRecord,
  StudyPageRecord,
  StudyPageSource,
  StudyTypedBlock,
} from "./types";

interface StudyPageViewerProps {
  note: StudyNoteRecord;
  userId?: string | null;
  lang: "en" | "bn";
  onBack: () => void;
  onNoteRenamed: (updated: StudyNoteRecord) => void;
  onNoteDeleted?: (deletedNote: StudyNoteRecord) => void;
  onShowToast: (msg: string, type?: "success" | "error" | "info") => void;
}

export default function StudyPageViewer({
  note,
  userId,
  lang,
  onBack,
  onNoteRenamed,
  onNoteDeleted,
  onShowToast,
}: StudyPageViewerProps) {
  const isBn = lang === "bn";
  const isNative = isNativePlatform();
  const { user, openAuth } = useAuth();

  const cachedPages = studyPagesService.getCachedPagesForNote(note.id, userId);
  const [pages, setPages] = useState<StudyPageRecord[]>(() => cachedPages ?? []);
  const [loading, setLoading] = useState<boolean>(() => cachedPages === null);

  // Fullscreen Reader — stores page index + whether annotation/edit mode opens immediately
  const [readerState, setReaderState] = useState<{
    index: number;
    openEdit: boolean;
  } | null>(null);

  // Anchored three-dot menu + secondary AI page-picker popup
  const [isMenuOpen, setIsMenuOpen] = useState(false);
  const [isAiScopeMenuOpen, setIsAiScopeMenuOpen] = useState(false);
  const [selectedAiPageNum, setSelectedAiPageNum] = useState(1);
  const menuAnchorRef = useRef<HTMLDivElement>(null);

  // Delete note confirmation dialog
  const [isDeleteNoteConfirmOpen, setIsDeleteNoteConfirmOpen] = useState(false);

  // Rename sheet
  const [isRenameSheetOpen, setIsRenameSheetOpen] = useState(false);
  const [renameDraft, setRenameDraft] = useState(note.title);

  // Add Page bottom sheet (Scan + Gallery only)
  const [isAddSheetOpen, setIsAddSheetOpen] = useState(false);
  const [scannerFallbackMsg, setScannerFallbackMsg] = useState<string | null>(null);
  const [showFirstUseLocalHint, setShowFirstUseLocalHint] = useState(false);

  // Capture review screen: pending blobs + source
  const [pendingCapture, setPendingCapture] = useState<{
    blobs: Blob[];
    source: StudyPageSource;
  } | null>(null);
  const [isSavingCapture, setIsSavingCapture] = useState(false);
  const [addProgress, setAddProgress] = useState<{ current: number; total: number } | null>(null);
  const isAddingRef = useRef(false);
  const pendingFailedCountRef = useRef(0);

  // PDF centered popup modal state
  const [pdfModalState, setPdfModalState] = useState<
    "idle" | "creating" | { error: string }
  >("idle");
  const [isPrintSheetOpen, setIsPrintSheetOpen] = useState(false);

  // AI OCR per-page particle loader & per-page errors
  const [isConsentModalOpen, setIsConsentModalOpen] = useState(false);
  const [pendingOcrTargets, setPendingOcrTargets] = useState<StudyPageRecord[] | null>(null);
  const [convertingPageIds, setConvertingPageIds] = useState<string[]>([]);
  const [pageOcrErrors, setPageOcrErrors] = useState<Record<string, string>>({});
  const [editingTypedPage, setEditingTypedPage] = useState<StudyPageRecord | null>(null);
  const [editingOptionsPageId, setEditingOptionsPageId] = useState<string | null>(null);
  const [deleteConfirmPageId, setDeleteConfirmPageId] = useState<string | null>(null);
  const [croppingPageId, setCroppingPageId] = useState<string | null>(null);
  const [isCropBusy, setIsCropBusy] = useState(false);
  const [undoDeletedPage, setUndoDeletedPage] = useState<StudyPageRecord | null>(null);
  const undoPageTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const appendToPendingRef = useRef(false);
  const inFlightOcrIdsRef = useRef<Set<string>>(new Set());
  const retryOnReconnectIdsRef = useRef<Set<string>>(new Set());

  // Share Link popup modal (Public link vs Only me)
  const [isShareModalOpen, setIsShareModalOpen] = useState(false);
  const [shareModalBusy, setShareModalBusy] = useState<"public" | "private" | null>(null);
  const [shareCopiedConfirm, setShareCopiedConfirm] = useState(false);
  const [shareModalError, setShareModalError] = useState<string | null>(null);
  const shareInFlightRef = useRef(false);

  const isConvertingOcr = convertingPageIds.length > 0;

  // Web file input (Gallery / Web scan fallback)
  const galleryInputRef = useRef<HTMLInputElement>(null);

  const loadPages = useCallback(async () => {
    const cached = studyPagesService.getCachedPagesForNote(note.id, userId);
    if (cached !== null) {
      setPages(cached);
      setLoading(false);
    } else {
      setLoading(true);
    }
    try {
      const list = await studyPagesService.listPagesForNote(note.id, userId);
      setPages(list);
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

  useEffect(() => {
    setSelectedAiPageNum((prev) => Math.max(1, Math.min(Math.max(1, pages.length), prev)));
  }, [pages.length]);

  // Close anchored 3-dot popup on outside click or Escape
  useEffect(() => {
    if (!isMenuOpen && !isAiScopeMenuOpen) return;
    const onDown = (e: MouseEvent) => {
      if (menuAnchorRef.current && !menuAnchorRef.current.contains(e.target as Node)) {
        setIsMenuOpen(false);
        setIsAiScopeMenuOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setIsMenuOpen(false);
        setIsAiScopeMenuOpen(false);
      }
    };
    document.addEventListener("mousedown", onDown);
    window.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      window.removeEventListener("keydown", onKey);
    };
  }, [isMenuOpen, isAiScopeMenuOpen]);

  // ── LIFO Back Navigation for every sheet / menu / dialog ──────────────────
  useSubViewBack({
    active: isMenuOpen || isAiScopeMenuOpen,
    subViewName: "study-pages-menu",
    page: "pdf",
    onBack: () => {
      setIsMenuOpen(false);
      setIsAiScopeMenuOpen(false);
    },
  });

  useSubViewBack({
    active: isAddSheetOpen,
    subViewName: "study-pages-add-sheet",
    page: "pdf",
    onBack: () => {
      appendToPendingRef.current = false;
      setIsAddSheetOpen(false);
    },
  });

  useSubViewBack({
    active: Boolean(editingOptionsPageId),
    subViewName: "study-pages-page-options",
    page: "pdf",
    onBack: () => setEditingOptionsPageId(null),
  });

  useEffect(() => {
    return () => {
      if (undoPageTimerRef.current) clearTimeout(undoPageTimerRef.current);
    };
  }, []);

  useSubViewBack({
    active: isRenameSheetOpen,
    subViewName: "study-pages-rename-inline",
    page: "pdf",
    onBack: () => setIsRenameSheetOpen(false),
  });

  useSubViewBack({
    active: isConsentModalOpen,
    subViewName: "study-pages-consent",
    page: "pdf",
    onBack: () => setIsConsentModalOpen(false),
  });

  useSubViewBack({
    active: isShareModalOpen,
    subViewName: "study-pages-share-modal",
    page: "pdf",
    onBack: () => {
      if (!shareModalBusy) setIsShareModalOpen(false);
    },
  });

  // Object URLs for grid thumbnails (respects displayMode: scan vs original + instant rotation delta)
  const thumbMap = useMemo(() => {
    const map = new Map<string, { url: string; rotation: number }>();
    for (const p of pages) {
      const useScan = p.displayMode === "scan" && Boolean(p.scanBlob);
      const blob = useScan && p.scanBlob ? p.scanBlob : p.imageBlob;
      map.set(p.id, {
        url: URL.createObjectURL(blob),
        rotation: useScan ? getEffectiveScanRotation(p) : p.rotation || 0,
      });
    }
    return map;
  }, [pages]);

  useEffect(() => {
    return () => {
      thumbMap.forEach((v) => URL.revokeObjectURL(v.url));
    };
  }, [thumbMap]);

  const cropModalSourceUrl = useMemo(() => {
    if (!croppingPageId) return null;
    const p = pages.find((item) => item.id === croppingPageId);
    if (!p) return null;
    return URL.createObjectURL(p.imageBlob);
  }, [croppingPageId, pages]);

  useEffect(() => {
    return () => {
      if (cropModalSourceUrl) URL.revokeObjectURL(cropModalSourceUrl);
    };
  }, [cropModalSourceUrl]);

  const nextAnimationFrame = () =>
    new Promise<void>((resolve) => {
      if (typeof requestAnimationFrame !== "undefined") {
        requestAnimationFrame(() => resolve());
      } else {
        setTimeout(resolve, 16);
      }
    });

  // ── Part 6: Open Add Sheet + Capture Triggers ─────────────────────────────
  const openAddSheet = () => {
    if (isAddingRef.current) return;
    appendToPendingRef.current = false;
    setScannerFallbackMsg(null);
    if (!studyPagesService.hasSeenLocalNotice()) {
      setShowFirstUseLocalHint(true);
      studyPagesService.markLocalNoticeSeen();
    } else {
      setShowFirstUseLocalHint(false);
    }
    setIsAddSheetOpen(true);
  };

  const openAppendCaptureSheet = () => {
    if (isAddingRef.current) return;
    appendToPendingRef.current = true;
    setScannerFallbackMsg(null);
    setShowFirstUseLocalHint(false);
    setIsAddSheetOpen(true);
  };

  const commitCapturedBlobs = (incomingBlobs: Blob[], source: StudyPageSource) => {
    const shouldAppend = appendToPendingRef.current;
    appendToPendingRef.current = false;
    setPendingCapture((prev) =>
      shouldAppend && prev
        ? { blobs: [...prev.blobs, ...incomingBlobs], source: prev.source }
        : { blobs: incomingBlobs, source }
    );
  };

  const handleScanAction = async () => {
    if (isAddingRef.current) return;
    setScannerFallbackMsg(null);
    if (!isNative) {
      // On web, open file picker and route through our on-device Scan enhancement review
      setIsAddSheetOpen(false);
      galleryInputRef.current?.click();
      return;
    }
    isAddingRef.current = true;
    try {
      const outcome = await scanDocumentPagesNative({
        onFilesSelected: (total) => {
          setIsAddSheetOpen(false);
          setAddProgress({ current: 1, total });
        },
        onProgress: (current, total) => {
          setAddProgress({ current, total });
        },
      });
      if (outcome.status === "ok") {
        pendingFailedCountRef.current += outcome.failedCount || 0;
        commitCapturedBlobs(outcome.blobs, "scan");
        return;
      }
      if (outcome.status === "cancelled") {
        appendToPendingRef.current = false;
        return;
      }
      if (outcome.status === "denied") {
        onShowToast(
          isBn
            ? "ক্যামেরা পারমিশন দেওয়া হয়নি।"
            : "Camera permission was denied.",
          "error"
        );
        return;
      }
      if (outcome.status === "scanner_downloading") {
        setScannerFallbackMsg(
          isBn
            ? "স্ক্যানার মডিউল ডাউনলোড হচ্ছে। কিছুক্ষণ পর আবার চেষ্টা করুন বা গ্যালারি থেকে নিন।"
            : "Scanner module is downloading. Try again in a moment or pick from Gallery."
        );
        return;
      }
      if (outcome.status === "scanner_unavailable") {
        setScannerFallbackMsg(
          isBn
            ? "এই ডিভাইসে ML Kit স্ক্যানার পাওয়া যায়নি। গ্যালারি থেকে ছবি নিন — আমরা পরিষ্কার স্ক্যান করে দেব।"
            : "Document scanner is unavailable on this device. Pick from Gallery — we will create a clean scan."
        );
        return;
      }
      onShowToast(outcome.message || (isBn ? "স্ক্যান করা যায়নি।" : "Scan failed."), "error");
    } finally {
      setAddProgress(null);
      isAddingRef.current = false;
    }
  };

  const handleGalleryAction = async () => {
    if (isAddingRef.current) return;
    if (isNative) {
      isAddingRef.current = true;
      try {
        const outcome = await pickGalleryPhotosNative({
          onFilesSelected: (total) => {
            setIsAddSheetOpen(false);
            setAddProgress({ current: 1, total });
          },
          onProgress: (current, total) => {
            setAddProgress({ current, total });
          },
        });
        setIsAddSheetOpen(false);
        if (outcome.status === "ok") {
          pendingFailedCountRef.current += outcome.failedCount || 0;
          commitCapturedBlobs(outcome.blobs, "gallery");
        } else {
          appendToPendingRef.current = false;
          if (outcome.status === "denied") {
            onShowToast(
              isBn ? "গ্যালারি পারমিশন দেওয়া হয়নি।" : "Gallery access was denied.",
              "error"
            );
          } else if (outcome.status === "error") {
            onShowToast(outcome.message, "error");
          }
        }
      } finally {
        setAddProgress(null);
        isAddingRef.current = false;
      }
      return;
    }
    setIsAddSheetOpen(false);
    galleryInputRef.current?.click();
  };

  const handleWebFileInput = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    e.target.value = "";
    if (files.length === 0) {
      appendToPendingRef.current = false;
      return;
    }
    setIsAddSheetOpen(false);
    commitCapturedBlobs(files, "gallery");
  };

  const handleConfirmCapture = async (
    displayMode: "scan" | "original",
    scanBlobs: Array<Blob | undefined>,
    options?: { convertToTyped?: boolean }
  ) => {
    if (!pendingCapture || isAddingRef.current) return;
    isAddingRef.current = true;
    const capture = pendingCapture;
    const total = capture.blobs.length;
    setIsSavingCapture(true);
    setPendingCapture(null);
    setAddProgress({ current: 1, total });

    try {
      // Paint the centered spinner over the soft dimmed layer before heavy image work starts
      await nextAnimationFrame();

      const { created, failedCount } = await studyPagesService.addPagesBatch(
        {
          folderId: note.folderId,
          noteId: note.id,
          inputs: capture.blobs,
          source: capture.source,
          displayMode,
          scanBlobs,
          onProgress: (current, totalItems) => {
            setAddProgress({ current, total: totalItems });
          },
        },
        userId
      );

      await loadPages();
      await nextAnimationFrame();

      const totalFailed = failedCount + pendingFailedCountRef.current;
      pendingFailedCountRef.current = 0;
      if (totalFailed > 0) {
        onShowToast(
          isBn
            ? `${totalFailed}টি ছবি যোগ করা যায়নি।`
            : `${totalFailed} ${totalFailed === 1 ? "image" : "images"} could not be added.`,
          "error"
        );
      }

      if (options?.convertToTyped && created.length > 0) {
        startOcrWithConsent(created);
      }
    } catch (err: unknown) {
      pendingFailedCountRef.current = 0;
      if (isQuotaExceededError(err)) {
        onShowToast(
          isBn
            ? "ফোনে স্টোরেজ কম। জায়গা খালি করে আবার চেষ্টা করুন।"
            : "Device storage is low. Free up space and try again.",
          "error"
        );
      } else {
        onShowToast(
          isBn ? "পৃষ্ঠা সেভ করা যায়নি।" : "Could not save page.",
          "error"
        );
      }
    } finally {
      setIsSavingCapture(false);
      setAddProgress(null);
      isAddingRef.current = false;
    }
  };

  const handleRetakeCapture = () => {
    const prevSource = pendingCapture?.source;
    setPendingCapture(null);
    if (prevSource === "scan") void handleScanAction();
    else void handleGalleryAction();
  };

  // ── Direct Download PDF (Fast parallel + centered modern popup modal) ─────
  const handleDownloadPdfDirect = async () => {
    setIsMenuOpen(false);
    setIsAiScopeMenuOpen(false);
    if (pages.length === 0) {
      onShowToast(isBn ? "আগে অন্তত একটি পৃষ্ঠা যোগ করুন" : "Add at least one page first", "info");
      return;
    }

    const hasActiveTyped = pages.some(
      (p) =>
        ((p.typedBlocks && p.typedBlocks.length > 0) || Boolean(p.typedText?.trim())) &&
        (p.activeVersion || "typed") === "typed"
    );

    setPdfModalState("creating");
    try {
      const generated = await generateStudyPdf({
        noteTitle: note.title,
        pages,
        mode: hasActiveTyped ? "typed" : "images",
        lang,
      });
      const res = await downloadGeneratedStudyPdf(generated, generated.suggestedFileName);
      if (generated.objectUrl) {
        setTimeout(() => URL.revokeObjectURL(generated.objectUrl!), 3000);
      }
      if (res.saved) {
        setPdfModalState("idle");
        onShowToast(isBn ? "PDF ডাউনলোড হয়েছে" : "PDF downloaded", "success");
      } else if (res.cancelled) {
        setPdfModalState("idle");
      } else {
        setPdfModalState({
          error: res.error || (isBn ? "PDF সেভ করা যায়নি।" : "Could not save PDF."),
        });
      }
    } catch {
      setPdfModalState({
        error: isBn ? "PDF তৈরি করা যায়নি। আবার চেষ্টা করুন।" : "Could not generate PDF. Please try again.",
      });
    }
  };

  // ── AI Typed Version: 2000px JPEG @ 0.85, parallel (concurrency=3), idempotent + auto-resume ──
  const convertSinglePage = useCallback(async (p: StudyPageRecord) => {
    // Idempotency guard: never run duplicate concurrent OCR for the same page
    if (inFlightOcrIdsRef.current.has(p.id)) {
      return false;
    }
    inFlightOcrIdsRef.current.add(p.id);
    retryOnReconnectIdsRef.current.delete(p.id);

    // Clear previous error for this page and mark converting
    setPageOcrErrors((prev) => {
      if (!prev[p.id]) return prev;
      const next = { ...prev };
      delete next[p.id];
      return next;
    });

    try {
      // Problem 2 & 3: Always send the CLEAN color-preserving processed page (2000-2400px, JPEG @ 0.85)
      let cleanBlob = p.scanBlob;
      let cleanRotation = p.scanBlob ? getEffectiveScanRotation(p) : p.rotation;
      if (!cleanBlob) {
        try {
          cleanBlob = await enhanceDocumentToScanBlob(p.imageBlob, p.rotation, p.cropRect, 2400);
          cleanRotation = 0;
        } catch {
          cleanBlob = p.imageBlob;
          cleanRotation = p.rotation;
        }
      }

      const cleanCanvas = await renderCroppedRotatedCanvas(cleanBlob, cleanRotation, null, 2400);
      const dataUrl = cleanCanvas.toDataURL("image/jpeg", 0.85);

      let result: Awaited<ReturnType<typeof requestStudyPageOcr>>;
      try {
        result = await requestStudyPageOcr({
          imageDataUrl: dataUrl,
          lang,
          userId,
          langHint: "auto",
        });
      } catch (primaryErr: unknown) {
        const errCode = (primaryErr as { code?: string })?.code;
        if (
          errCode !== "OCR_DENSE_TRUNCATED" &&
          errCode !== "OCR_TIMEOUT" &&
          errCode !== "OCR_PARSE_ERROR" &&
          errCode !== "OCR_UPSTREAM_ERROR"
        ) {
          throw primaryErr;
        }
        // Very dense page: detect 2-column / header / clean whitespace sections in reading order
        const cctx = cleanCanvas.getContext("2d", { willReadFrequently: true });
        const imgData = cctx?.getImageData(0, 0, cleanCanvas.width, cleanCanvas.height);
        const slices = imgData
          ? computeDensePageSlices({
              rgba: imgData.data,
              width: cleanCanvas.width,
              height: cleanCanvas.height,
            })
          : [
              {
                label: "top" as const,
                x: 0,
                y: 0,
                width: cleanCanvas.width,
                height: Math.floor(cleanCanvas.height / 2),
              },
              {
                label: "bottom" as const,
                x: 0,
                y: Math.floor(cleanCanvas.height / 2),
                width: cleanCanvas.width,
                height: cleanCanvas.height - Math.floor(cleanCanvas.height / 2),
              },
            ];

        const sliceToDataUrl = (s: (typeof slices)[number]) => {
          const partCanvas = document.createElement("canvas");
          partCanvas.width = s.width;
          partCanvas.height = s.height;
          const pctx = partCanvas.getContext("2d");
          if (pctx) {
            pctx.fillStyle = "#FFFFFF";
            pctx.fillRect(0, 0, partCanvas.width, partCanvas.height);
            pctx.drawImage(cleanCanvas, s.x, s.y, s.width, s.height, 0, 0, s.width, s.height);
          }
          return partCanvas.toDataURL("image/jpeg", 0.85);
        };

        const sectionResponses = await Promise.all(
          slices.map((s) =>
            requestStudyPageOcr({
              imageDataUrl: sliceToDataUrl(s),
              lang,
              userId,
              langHint: "auto",
            })
          )
        );

        result = mergeSectionedOcrResults(
          slices.map((s, idx) => ({
            slice: s,
            fullWidth: cleanCanvas.width,
            fullHeight: cleanCanvas.height,
            response: sectionResponses[idx],
          }))
        );
      }

      debugLogOcrStage("client_received_response", result);

      const nowIso = new Date().toISOString();

      if (result.page && Array.isArray(result.page.blocks) && result.page.blocks.length > 0) {
        // Collect all text block bboxes so figures exclude >30% overlapping transcribed text
        const textBboxes: NormalizedBbox[] = result.page.blocks
          .filter((b) => b.type !== "figure" && b.type !== "crop" && Array.isArray(b.bbox))
          .map((b) => b.bbox as NormalizedBbox);

        // Hydrate figure & crop blocks at FULL resolution from the clean processed canvas
        const hydratedStructuredPage: StructuredPage = {
          pageLanguage: result.page.pageLanguage,
          blocks: result.page.blocks.map((blk) => {
            if ((blk.type === "figure" || blk.type === "crop") && Array.isArray(blk.bbox)) {
              try {
                const cropped = cropFigureFromCleanCanvas({
                  canvas: cleanCanvas,
                  bbox: blk.bbox as NormalizedBbox,
                  textBboxes,
                  isFigure: blk.type === "figure",
                });
                return {
                  ...blk,
                  croppedDataUrl: cropped.dataUrl,
                  cropNaturalWidth: cropped.naturalWidth,
                  cropNaturalHeight: cropped.naturalHeight,
                };
              } catch {
                return blk;
              }
            }
            return blk;
          }),
        };

        await studyPagesService.saveTypedTextAndDiagrams(
          p.id,
          {
            structuredPage: hydratedStructuredPage,
            typedText: result.text || "",
            activeVersion: "typed",
          },
          userId
        );

        debugLogOcrStage("after_dexie_save", hydratedStructuredPage);

        setPages((prev) =>
          prev.map((item) =>
            item.id === p.id
              ? {
                  ...item,
                  structuredPage: hydratedStructuredPage,
                  typedText: result.text || "",
                  activeVersion: "typed",
                  typedUpdatedAt: nowIso,
                  updatedAt: nowIso,
                }
              : item
          )
        );
        return true;
      }

      // Legacy fallback if an older backend returned blocks[] only
      const rawBlocks =
        result.blocks && result.blocks.length > 0
          ? result.blocks
          : result.text?.trim()
          ? legacyTextToTypedBlocks(result.text)
          : [];

      const hydratedBlocks: StudyTypedBlock[] = await Promise.all(
        rawBlocks.map(async (blk) => {
          if (blk.type === "figure" && blk.box) {
            try {
              const croppedDataUrl = await cropDiagramFromPage(p.imageBlob, p.rotation, blk.box);
              return { ...blk, croppedDataUrl };
            } catch {
              return blk;
            }
          }
          return blk;
        })
      );

      await studyPagesService.saveTypedTextAndDiagrams(
        p.id,
        {
          typedBlocks: hydratedBlocks,
          typedText: result.text || "",
          activeVersion: "typed",
        },
        userId
      );

      setPages((prev) =>
        prev.map((item) =>
          item.id === p.id
            ? {
                ...item,
                typedBlocks: hydratedBlocks,
                typedText: result.text || "",
                activeVersion: "typed",
                typedUpdatedAt: nowIso,
                updatedAt: nowIso,
              }
            : item
        )
      );
      return true;
    } catch (err: unknown) {
      const errObj = err as { message?: string; code?: string; retryable?: boolean };
      const errMsg =
        String(errObj?.message || "") ||
        (isBn ? "পৃষ্ঠাটি রূপান্তর করা যায়নি। আবার চেষ্টা করুন।" : "Could not convert this page right now.");
      setPageOcrErrors((prev) => ({ ...prev, [p.id]: errMsg }));
      // Queue for automatic resume if network dropped or app was backgrounded
      if (
        errObj?.retryable ||
        errObj?.code === "NETWORK_ERROR" ||
        errObj?.code === "OCR_TIMEOUT"
      ) {
        retryOnReconnectIdsRef.current.add(p.id);
      }
      return false;
    } finally {
      inFlightOcrIdsRef.current.delete(p.id);
      setConvertingPageIds((prev) => prev.filter((id) => id !== p.id));
    }
  }, [isBn, lang, userId]);

  const runOcrForPages = useCallback(async (targetList: StudyPageRecord[]) => {
    const uniqueTargets = targetList.filter((p) => !inFlightOcrIdsRef.current.has(p.id));
    if (uniqueTargets.length === 0) return;
    const ids = uniqueTargets.map((p) => p.id);
    setConvertingPageIds((prev) => Array.from(new Set([...prev, ...ids])));

    // Process up to 3 pages in parallel for fast turnaround
    const concurrency = 3;
    let cursor = 0;
    let successCount = 0;

    const worker = async () => {
      while (cursor < uniqueTargets.length) {
        const idx = cursor++;
        const ok = await convertSinglePage(uniqueTargets[idx]);
        if (ok) successCount += 1;
      }
    };

    await Promise.all(Array.from({ length: Math.min(concurrency, uniqueTargets.length) }, worker));

    if (successCount > 0 && successCount === uniqueTargets.length) {
      onShowToast(isBn ? "টাইপড ভার্সন তৈরি হয়েছে" : "Typed version ready", "success");
    }
  }, [convertSinglePage, isBn, onShowToast]);

  // Auto-resume pages that failed due to network drop or backgrounding when connectivity/visibility returns
  useEffect(() => {
    const resumePending = () => {
      if (typeof navigator !== "undefined" && navigator.onLine === false) return;
      if (typeof document !== "undefined" && document.visibilityState !== "visible") return;
      if (retryOnReconnectIdsRef.current.size === 0) return;

      const idsToRetry = Array.from(retryOnReconnectIdsRef.current);
      const targets = pages.filter((p) => idsToRetry.includes(p.id));
      if (targets.length > 0) {
        void runOcrForPages(targets);
      }
    };

    window.addEventListener("online", resumePending);
    document.addEventListener("visibilitychange", resumePending);
    return () => {
      window.removeEventListener("online", resumePending);
      document.removeEventListener("visibilitychange", resumePending);
    };
  }, [pages, runOcrForPages]);

  const handleChangePageVersionFromReader = useCallback(
    async (pageId: string, version: "original" | "typed") => {
      await studyPagesService.setPageActiveVersion(pageId, version, userId);
      setPages((prev) =>
        prev.map((p) => (p.id === pageId ? { ...p, activeVersion: version } : p))
      );
    },
    [userId]
  );

  const handleSaveEditedTypedBlocks = async (updatedBlocks: StudyTypedBlock[]) => {
    if (!editingTypedPage) return;
    const plain = updatedBlocks
      .map((b) => b.text || b.label || "")
      .filter(Boolean)
      .join("\n\n");
    await studyPagesService.saveTypedTextAndDiagrams(
      editingTypedPage.id,
      { structuredPage: null, typedBlocks: updatedBlocks, typedText: plain, activeVersion: "typed" },
      userId
    );
    await loadPages();
    onShowToast(isBn ? "আপডেট সেভ হয়েছে" : "Changes saved", "success");
  };

  const handleSaveAnnotationsFromReader = useCallback(
    async (pageId: string, annotations: PageAnnotation[]) => {
      setPages((prev) =>
        prev.map((p) => (p.id === pageId ? { ...p, annotations } : p))
      );
      await studyPagesService.savePageAnnotations(pageId, annotations, userId);
    },
    [userId]
  );

  const handleMovePageOrder = async (pageId: string, delta: -1 | 1) => {
    const idx = pages.findIndex((p) => p.id === pageId);
    const targetIdx = idx + delta;
    if (idx < 0 || targetIdx < 0 || targetIdx >= pages.length) return;
    const ids = pages.map((p) => p.id);
    const [moved] = ids.splice(idx, 1);
    ids.splice(targetIdx, 0, moved);
    const updated = await studyPagesService.reorderPages(note.id, ids, userId);
    setPages(updated);
  };

  const handleRotateOptionPage = async (pageId: string) => {
    const updated = await studyPagesService.rotatePage(pageId, userId);
    if (updated) {
      setPages((prev) => prev.map((p) => (p.id === updated.id ? updated : p)));
    }
  };

  const handleToggleOptionDisplayMode = async (pageId: string, mode: "scan" | "original") => {
    const updated = await studyPagesService.setPageDisplayMode(pageId, mode, userId);
    if (updated) {
      setPages((prev) => prev.map((p) => (p.id === updated.id ? updated : p)));
    }
  };

  const handleDeleteOptionPage = async (pageId: string) => {
    setEditingOptionsPageId(null);
    const { deleted, remaining } = await studyPagesService.deletePageWithUndo(pageId, note.id, userId);
    setPages(remaining);
    if (deleted) {
      setUndoDeletedPage(deleted);
      if (undoPageTimerRef.current) clearTimeout(undoPageTimerRef.current);
      undoPageTimerRef.current = setTimeout(() => setUndoDeletedPage(null), 5500);
    }
  };

  const handleUndoDeleteOptionPage = async () => {
    if (!undoDeletedPage) return;
    if (undoPageTimerRef.current) clearTimeout(undoPageTimerRef.current);
    const snap = undoDeletedPage;
    setUndoDeletedPage(null);
    const restored = await studyPagesService.restoreDeletedPage(snap, userId);
    setPages(restored);
    onShowToast(isBn ? "পৃষ্ঠা ফিরিয়ে আনা হয়েছে" : "Page restored", "success");
  };

  const startOcrWithConsent = (targetList: StudyPageRecord[]) => {
    if (targetList.length === 0) return;
    if (!studyPagesService.hasAiConsent(userId)) {
      setPendingOcrTargets(targetList);
      setIsConsentModalOpen(true);
      return;
    }
    void runOcrForPages(targetList);
  };

  const handleSaveRename = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = renameDraft.trim();
    if (!trimmed || trimmed === note.title) {
      setIsRenameSheetOpen(false);
      return;
    }
    const updated = await studyPagesService.renameNote(note.id, trimmed, userId);
    if (updated) {
      onNoteRenamed(updated);
      onShowToast(isBn ? "নাম বদলানো হয়েছে" : "Note renamed", "success");
    }
    setIsRenameSheetOpen(false);
  };

  const handleDeleteNoteFromMenu = () => {
    setIsMenuOpen(false);
    setIsAiScopeMenuOpen(false);
    setIsDeleteNoteConfirmOpen(true);
  };

  const handleConfirmDeleteNote = () => {
    setIsDeleteNoteConfirmOpen(false);
    if (onNoteDeleted) {
      onNoteDeleted(note);
    }
  };

  // ── Share Link Popup: Public link (E2EE) vs Only me (revokes public access) ──
  const dispatchShareUrl = async (shareUrl: string): Promise<"copied" | "shared" | "cancelled"> => {
    return shareLink({
      kind: "study_note",
      url: shareUrl,
      lang,
      onCopied: (msg) => onShowToast(msg, "success"),
    });
  };

  const handleShareLinkMenuTap = () => {
    setIsMenuOpen(false);
    setIsAiScopeMenuOpen(false);
    if (pages.length === 0) return;

    if (!user?.id) {
      onShowToast(
        isBn ? "লিংক শেয়ার করতে আগে লগইন করুন" : "Log in first to share a link",
        "info"
      );
      openAuth();
      return;
    }

    if (pages.length > SHARE_MAX_PAGES) {
      onShowToast(
        isBn
          ? `একটি লিংকে সর্বোচ্চ ${SHARE_MAX_PAGES}টি পৃষ্ঠা শেয়ার করা যায়`
          : `A share link supports up to ${SHARE_MAX_PAGES} pages`,
        "error"
      );
      return;
    }

    setShareCopiedConfirm(false);
    setShareModalError(null);
    setIsShareModalOpen(true);
  };

  const hasActiveShare = Boolean(
    note.shareId &&
      note.shareUrl &&
      (!note.shareExpiresAt || new Date(note.shareExpiresAt).getTime() > Date.now())
  );

  const handleSelectPublicLink = async () => {
    if (shareModalBusy || shareInFlightRef.current) return;
    setShareModalError(null);
    setShareCopiedConfirm(false);

    // Reuse existing active link immediately if already created
    if (hasActiveShare && note.shareUrl) {
      shareInFlightRef.current = true;
      try {
        const outcome = await dispatchShareUrl(note.shareUrl);
        if (outcome !== "cancelled") {
          setShareCopiedConfirm(true);
        }
      } finally {
        shareInFlightRef.current = false;
      }
      return;
    }

    shareInFlightRef.current = true;
    setShareModalBusy("public");
    try {
      const [sessionRes, encryptedBundle] = await Promise.all([
        supabase.auth.getSession(),
        buildEncryptedShareBundle({
          noteTitle: note.title,
          noteCreatedAt: note.createdAt,
          pages,
        }),
      ]);

      const token = sessionRes.data?.session?.access_token;
      if (!token) {
        setIsShareModalOpen(false);
        onShowToast(isBn ? "আগে লগইন করুন" : "Please log in first", "error");
        openAuth();
        return;
      }

      const { encryptedBytes, fragmentKey, pageCount } = encryptedBundle;

      const res = await fetch(resolveApiUrl("/api/study-pages/share"), {
        method: "POST",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/octet-stream",
          "x-share-page-count": String(pageCount),
          "x-share-expiry-days": "30",
        },
        body: encryptedBytes.buffer as ArrayBuffer,
      });

      const body = (await res.json().catch(() => ({}))) as {
        id?: string;
        sharePath?: string;
        expiresAt?: string;
        error?: string;
      };

      if (!res.ok || !body.id) {
        throw new Error(body.error || (isBn ? "লিংক তৈরি করা যায়নি।" : "Could not create link."));
      }

      const origin = isNative
        ? "https://focentia.vercel.app"
        : typeof window !== "undefined"
        ? window.location.origin
        : "https://focentia.vercel.app";
      const shareUrl = `${origin}/s/${body.id}#${fragmentKey}`;

      const updated = await studyPagesService.saveNoteShareInfo(
        note.id,
        {
          shareId: body.id,
          shareUrl,
          shareExpiresAt: body.expiresAt || "",
        },
        userId
      );
      if (updated) onNoteRenamed(updated);

      const outcome = await dispatchShareUrl(shareUrl);
      if (outcome !== "cancelled") {
        setShareCopiedConfirm(true);
      }
    } catch (err: unknown) {
      setShareModalError(
        (err as Error)?.message || (isBn ? "লিংক তৈরি করা যায়নি।" : "Could not create link.")
      );
    } finally {
      shareInFlightRef.current = false;
      setShareModalBusy(null);
    }
  };

  const handleSelectOnlyMe = async () => {
    if (shareModalBusy) return;
    setShareModalError(null);
    setShareCopiedConfirm(false);

    if (!note.shareId) {
      setIsShareModalOpen(false);
      onShowToast(isBn ? "শুধু আপনিই দেখতে পারবেন" : "Only you can view this note", "info");
      return;
    }

    setShareModalBusy("private");
    try {
      const { data: sessionData } = await supabase.auth.getSession();
      const token = sessionData?.session?.access_token;
      if (token) {
        await fetch(resolveApiUrl(`/api/study-pages/share/${encodeURIComponent(note.shareId)}`), {
          method: "DELETE",
          headers: { Authorization: `Bearer ${token}` },
        });
      }
      const updated = await studyPagesService.saveNoteShareInfo(note.id, null, userId);
      if (updated) onNoteRenamed(updated);
      setIsShareModalOpen(false);
      onShowToast(isBn ? "শুধু আপনিই দেখতে পারবেন (পাবলিক লিংক বন্ধ)" : "Set to Only me", "success");
    } catch {
      setShareModalError(isBn ? "শেয়ার বন্ধ করা যায়নি।" : "Could not update sharing.");
    } finally {
      setShareModalBusy(null);
    }
  };

  return (
    <div className="flex flex-col gap-3 pb-36">
      {/* Hidden Web File Input (Gallery / Web scan fallback) */}
      <input
        ref={galleryInputRef}
        type="file"
        accept="image/*"
        multiple
        className="hidden"
        onChange={handleWebFileInput}
      />

      {/* ── NOTE HEADER: Back arrow | Note name | Smooth ⋮ menu (44dp touch targets) ── */}
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1 min-w-0 flex-1">
          <button
            type="button"
            onClick={onBack}
            aria-label={isBn ? "ফিরে যান" : "Back"}
            className="ff-glass-icon-btn w-10 h-10 shrink-0"
          >
            <ArrowLeft className="w-5 h-5" strokeWidth={2} />
          </button>

          <button
            type="button"
            onClick={() => {
              setRenameDraft(note.title);
              setIsRenameSheetOpen(true);
            }}
            className="min-w-0 text-left truncate text-lg font-bold tracking-tight text-foreground hover:opacity-80 cursor-pointer ml-1"
            title={isBn ? "নাম বদলাতে ট্যাপ করুন" : "Tap to rename"}
          >
            {note.title}
          </button>
        </div>

        {/* Three-dot "⋮" button + smooth anchored popover */}
        <div ref={menuAnchorRef} className="relative shrink-0">
          <button
            type="button"
            onClick={() => {
              setIsMenuOpen((v) => !v);
              setIsAiScopeMenuOpen(false);
            }}
            aria-label={isBn ? "মেনু" : "More options"}
            aria-expanded={isMenuOpen}
            className="ff-glass-icon-btn w-10 h-10"
          >
            <MoreVertical className="w-5 h-5" />
          </button>

          {/* Compact Animated 3-Dot Popup Menu */}
          <AnimatedOverflowMenu open={isMenuOpen} className="w-56 space-y-0.5">
              {/* 1. Print (Problem 6: direct print / save as PDF bottom sheet) */}
              <button
                type="button"
                role="menuitem"
                disabled={pages.length === 0}
                onClick={() => {
                  setIsMenuOpen(false);
                  setIsAiScopeMenuOpen(false);
                  setIsPrintSheetOpen(true);
                }}
                className="w-full flex items-center gap-2.5 px-3 py-2.5 rounded-xl text-xs font-medium text-[var(--text)] hover:bg-[var(--surface-muted)] disabled:opacity-40 cursor-pointer"
              >
                <Printer className="w-4 h-4 text-[var(--secondary-ink)] shrink-0" />
                <span>{isBn ? "প্রিন্ট" : "Print"}</span>
              </button>

              {/* 2. Download PDF */}
              <button
                type="button"
                role="menuitem"
                disabled={pages.length === 0 || pdfModalState === "creating"}
                onClick={handleDownloadPdfDirect}
                className="w-full flex items-center gap-2.5 px-3 py-2.5 rounded-xl text-xs font-medium text-[var(--text)] hover:bg-[var(--surface-muted)] disabled:opacity-40 cursor-pointer"
              >
                <Download className="w-4 h-4 text-[var(--secondary-ink)] shrink-0" />
                <span>{isBn ? "PDF ডাউনলোড করুন" : "Download PDF"}</span>
              </button>

              {/* 2. Share link (opens centered Public link / Only me modal) */}
              <button
                type="button"
                role="menuitem"
                disabled={pages.length === 0}
                onClick={handleShareLinkMenuTap}
                className="w-full flex items-center gap-2.5 px-3 py-2.5 rounded-xl text-xs font-medium text-[var(--text)] hover:bg-[var(--surface-muted)] disabled:opacity-40 cursor-pointer"
              >
                <Link2 className="w-4 h-4 text-[var(--text-muted)] shrink-0" />
                <span>{isBn ? "লিংক শেয়ার" : "Share link"}</span>
              </button>

              {/* 3. Rename note */}
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setIsMenuOpen(false);
                  setIsAiScopeMenuOpen(false);
                  setRenameDraft(note.title);
                  setIsRenameSheetOpen(true);
                }}
                className="w-full flex items-center gap-2.5 px-3 py-2.5 rounded-xl text-xs font-medium text-[var(--text)] hover:bg-[var(--surface-muted)] cursor-pointer"
              >
                <Pencil className="w-4 h-4 text-[var(--text-muted)] shrink-0" />
                <span>{isBn ? "নাম পরিবর্তন" : "Rename note"}</span>
              </button>

              {/* 4. Make typed version (AI) -> opens compact secondary popup */}
              <button
                type="button"
                role="menuitem"
                disabled={pages.length === 0 || isConvertingOcr}
                onClick={() => setIsAiScopeMenuOpen((v) => !v)}
                className={`w-full flex items-center justify-between gap-2 px-3 py-2.5 rounded-xl text-xs font-medium transition-colors disabled:opacity-40 cursor-pointer ${
                  isAiScopeMenuOpen
                    ? "bg-[var(--primary-soft)] text-[var(--secondary-ink)]"
                    : "text-[var(--text)] hover:bg-[var(--surface-muted)]"
                }`}
              >
                <span className="inline-flex items-center gap-2.5">
                  <Sparkles className="w-4 h-4 text-[var(--secondary-ink)] shrink-0" />
                  <span>{isBn ? "টাইপড ভার্সন (AI)" : "Make typed version (AI)"}</span>
                </span>
                <ChevronRight className="w-3.5 h-3.5 opacity-60 shrink-0" />
              </button>

              {/* 5. Delete note (red, asks confirmation) */}
              {onNoteDeleted && (
                <button
                  type="button"
                  role="menuitem"
                  onClick={handleDeleteNoteFromMenu}
                  className="w-full flex items-center gap-2.5 px-3 py-2.5 rounded-xl text-xs font-semibold text-[var(--danger)] hover:bg-[var(--surface-muted)] cursor-pointer"
                >
                  <Trash2 className="w-4 h-4 shrink-0" />
                  <span>{isBn ? "নোট মুছুন" : "Delete note"}</span>
                </button>
              )}
          </AnimatedOverflowMenu>

          {/* Secondary Compact Popup next to 3-dot menu: "This page only" vs "All pages" */}
          <AnimatedOverflowMenu
            open={isMenuOpen && isAiScopeMenuOpen && pages.length > 0}
            role="dialog"
            ariaLabel={isBn ? "কোন পৃষ্ঠা রূপান্তর করবেন?" : "Choose pages to convert"}
            className="sm:right-[14.5rem] top-[calc(100%+12.5rem)] sm:top-[calc(100%+6.5rem)] w-56 p-2.5 space-y-2"
          >
              <p className="text-[11px] font-semibold text-[var(--text-muted)] px-1">
                {isBn ? "AI টাইপড ভার্সন" : "Make typed version (AI)"}
              </p>

              {/* Option 1: This page only (with page number selector) */}
              <div className="p-2 rounded-xl bg-[var(--surface-muted)] space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-medium text-[var(--text)]">
                    {isBn ? "শুধু এই পৃষ্ঠা" : "This page only"}
                  </span>
                  <select
                    aria-label={isBn ? "পৃষ্ঠা নম্বর" : "Page number"}
                    value={selectedAiPageNum}
                    onChange={(e) => setSelectedAiPageNum(Number(e.target.value))}
                    className="h-7 px-2 rounded-lg text-xs font-semibold bg-[var(--surface)] border border-[var(--border)] text-[var(--text)] outline-none cursor-pointer"
                  >
                    {pages.map((_, i) => (
                      <option key={i} value={i + 1}>
                        {isBn ? `পৃষ্ঠা ${i + 1}` : `Page ${i + 1}`}
                      </option>
                    ))}
                  </select>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    const target = pages[selectedAiPageNum - 1];
                    setIsMenuOpen(false);
                    setIsAiScopeMenuOpen(false);
                    if (target) startOcrWithConsent([target]);
                  }}
                  className="w-full h-8 rounded-lg text-xs font-semibold bg-[var(--primary)] hover:bg-[var(--primary-hover)] text-[var(--on-primary)] cursor-pointer"
                >
                  {isBn ? `পৃষ্ঠা ${selectedAiPageNum} কনভার্ট করুন` : `Convert page ${selectedAiPageNum}`}
                </button>
              </div>

              {/* Option 2: All pages */}
              <button
                type="button"
                onClick={() => {
                  setIsMenuOpen(false);
                  setIsAiScopeMenuOpen(false);
                  startOcrWithConsent(pages);
                }}
                className="w-full h-9 px-3 rounded-xl text-xs font-semibold border border-[var(--border)] bg-[var(--surface)] hover:bg-[var(--surface-muted)] text-[var(--text)] flex items-center justify-between cursor-pointer"
              >
                <span>{isBn ? "সব পৃষ্ঠা" : "All pages"}</span>
                <span className="text-[11px] text-[var(--text-muted)] tabular-nums">
                  {pages.length}
                </span>
              </button>
          </AnimatedOverflowMenu>
        </div>
      </div>

      {/* ── PAGE COUNT SUB-ROW (Never show "0 pages" before data has loaded) ── */}
      {!loading && (
        <div className="flex items-center justify-end">
          <span className="text-xs font-medium text-[var(--text-muted)] tabular-nums">
            {isBn
              ? `${pages.length} পৃষ্ঠা`
              : `${pages.length} ${pages.length === 1 ? "page" : "pages"}`}
          </span>
        </div>
      )}

      {/* ── PAGE GRID: 2 per row, A4 ratio, per-page loader & top-right edit icon ── */}
      {loading && pages.length === 0 ? (
        <div className="py-16 flex items-center justify-center">
          <Spinner size={48} label={isBn ? "পৃষ্ঠা লোড হচ্ছে" : "Loading pages"} />
        </div>
      ) : (
        <div className="grid grid-cols-2 gap-3 pt-0.5">
          {pages.map((page, idx) => {
            const media = thumbMap.get(page.id);
            const hasStructured = Boolean(
              page.structuredPage && page.structuredPage.blocks.length > 0
            );
            const pageBlocks =
              page.typedBlocks && page.typedBlocks.length > 0
                ? page.typedBlocks
                : page.typedText?.trim()
                ? legacyTextToTypedBlocks(page.typedText)
                : [];
            const hasTyped = hasStructured || pageBlocks.length > 0;
            const showTypedThumb = hasTyped && (page.activeVersion || "typed") === "typed";
            const isPageConverting = convertingPageIds.includes(page.id);
            const pageError = pageOcrErrors[page.id];

            return (
              <motion.div
                key={page.id}
                layout
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{
                  duration: 0.2,
                  delay: Math.min(idx * 0.025, 0.2),
                  ease: [0.22, 1, 0.36, 1],
                }}
                role="button"
                tabIndex={0}
                onClick={() => setReaderState({ index: idx, openEdit: false })}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    setReaderState({ index: idx, openEdit: false });
                  }
                }}
                className="relative aspect-[210/297] w-full rounded-[16px] overflow-hidden bg-white border border-[var(--border)] shadow-none transition-colors duration-150 cursor-pointer text-left"
              >
                <div
                  className={`w-full h-full overflow-hidden bg-white transition-opacity duration-250 ${
                    isPageConverting ? "opacity-0" : "opacity-100"
                  }`}
                >
                  {showTypedThumb ? (
                    <TypedPageSheet
                      structuredPage={page.structuredPage}
                      blocks={pageBlocks}
                      lang={lang}
                      variant="thumbnail"
                    />
                  ) : (
                    media && (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={media.url}
                        alt={isBn ? `পৃষ্ঠা ${idx + 1}` : `Page ${idx + 1}`}
                        loading="lazy"
                        className="w-full h-full object-contain bg-white transition-transform duration-150"
                        style={{
                          transform: media.rotation ? `rotate(${media.rotation}deg)` : undefined,
                        }}
                      />
                    )
                  )}
                </div>

                {/* Per-page Ordered Dot-Matrix Loader during AI Typed conversion (Task 5) */}
                <AiTypingLoader active={isPageConverting} pageSeed={page.id} />

                {/* Per-page OCR error overlay with Retry button */}
                {pageError && !isPageConverting && (
                  <div
                    onClick={(e) => e.stopPropagation()}
                    className="absolute inset-0 z-20 flex flex-col items-center justify-center gap-2 p-3 bg-[var(--background)]/90 backdrop-blur-xs text-center"
                  >
                    <AlertTriangle className="w-5 h-5 text-[var(--warning)] shrink-0" />
                    <p className="text-[11px] font-medium text-[var(--text)] leading-snug line-clamp-3">
                      {pageError}
                    </p>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        void runOcrForPages([page]);
                      }}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-semibold bg-[var(--primary)] hover:bg-[var(--primary-hover)] text-[var(--on-primary)] cursor-pointer"
                    >
                      <RefreshCw className="w-3 h-3" />
                      <span>{isBn ? "আবার চেষ্টা করো" : "Retry"}</span>
                    </button>
                  </div>
                )}

                {/* Overlaid page number on bottom-left (theme navy, no circle, subtle readability shadow) */}
                <span
                  className="absolute bottom-1.5 left-2 z-10 text-[12px] font-bold leading-none tabular-nums pointer-events-none select-none"
                  style={{
                    color: "#223A5E",
                    textShadow: "0 0 4px rgba(255,255,255,0.9), 0 1px 2px rgba(17,24,39,0.22)",
                  }}
                >
                  {idx + 1}
                </span>

                {/* Overlaid edit pencil on top-right (>=40x40px touch area, no circle, theme navy) */}
                {!isPageConverting && !pageError && (
                  <button
                    type="button"
                    aria-label={isBn ? `পৃষ্ঠা ${idx + 1} ম্যানেজ করুন` : `Manage page ${idx + 1}`}
                    onClick={(e) => {
                      e.stopPropagation();
                      setEditingOptionsPageId(page.id);
                    }}
                    className="absolute top-0 right-0 z-10 w-10 h-10 flex items-start justify-end pt-2 pr-2 bg-transparent border-0 shadow-none transition-opacity hover:opacity-80 cursor-pointer"
                    style={{
                      color: "#223A5E",
                      filter: "drop-shadow(0 0 2px rgba(255,255,255,0.9)) drop-shadow(0 1px 1px rgba(17,24,39,0.2))",
                    }}
                  >
                    <Pencil className="w-4 h-4" strokeWidth={2.2} />
                  </button>
                )}
              </motion.div>
            );
          })}

          {/* Last tile: elegant dashed "+" tile matching thumbnails */}
          <button
            type="button"
            onClick={openAddSheet}
            aria-label={isBn ? "পৃষ্ঠা যোগ করুন" : "Add page"}
            className="aspect-[210/297] w-full rounded-[16px] border-2 border-dashed border-[var(--border)] hover:border-[var(--secondary)] bg-[var(--surface)] hover:bg-[var(--surface-muted)] flex flex-col items-center justify-center gap-2 text-[var(--text-muted)] hover:text-[var(--secondary-ink)] transition-colors cursor-pointer"
          >
            <Plus className="w-6 h-6" strokeWidth={1.8} />
            <span className="text-xs font-medium">
              {isBn ? "পৃষ্ঠা যোগ" : "Add page"}
            </span>
          </button>
        </div>
      )}

      {/* ── ADD PAGE COMPACT SHEET: 2 stacked square-ish cards (Scan & Gallery only) ── */}
      {isAddSheetOpen &&
        typeof document !== "undefined" &&
        createPortal(
          <div
            className="fixed inset-0 z-[10004] flex items-end sm:items-center justify-center bg-black/55 backdrop-blur-xs"
            style={{ paddingTop: "var(--page-safe-top)" }}
            onClick={() => {
              appendToPendingRef.current = false;
              setIsAddSheetOpen(false);
            }}
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="w-full sm:max-w-[300px] rounded-t-[24px] sm:rounded-[24px] border border-[var(--border)] bg-[var(--surface)] p-5 pb-[max(1.25rem,var(--safe-area-bottom,env(safe-area-inset-bottom,0px)))] space-y-3"
            >
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-bold text-[var(--text)]">
                  {isBn ? "পৃষ্ঠা যোগ করুন" : "Add page"}
                </h3>
                <button
                  type="button"
                  onClick={() => {
                    appendToPendingRef.current = false;
                    setIsAddSheetOpen(false);
                  }}
                  className="p-1.5 rounded-full text-[var(--text-muted)] hover:bg-[var(--surface-muted)] cursor-pointer"
                  aria-label="Close"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {scannerFallbackMsg && (
                <div className="p-2.5 rounded-xl bg-[var(--surface-muted)] border border-[var(--warning)] text-[var(--warning)] text-xs flex items-start gap-2">
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{scannerFallbackMsg}</span>
                </div>
              )}

              {/* Two stacked square-ish cards with softly rounded corners (16px radius) */}
              <div className="flex flex-col items-center gap-3 pt-1">
                <button
                  type="button"
                  onClick={handleScanAction}
                  className="w-44 h-28 rounded-[16px] border border-[var(--border)] bg-[var(--surface-muted)] hover:border-[var(--secondary)] hover:bg-[var(--secondary-soft)] flex flex-col items-center justify-center gap-2 transition-colors cursor-pointer"
                >
                  <div className="w-10 h-10 rounded-xl bg-[var(--secondary-soft)] text-[var(--secondary-ink)] flex items-center justify-center">
                    <ScanLine className="w-5 h-5" strokeWidth={2} />
                  </div>
                  <span className="text-sm font-semibold text-[var(--text)]">
                    {isBn ? "স্ক্যান" : "Scan"}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={handleGalleryAction}
                  className="w-44 h-28 rounded-[16px] border border-[var(--border)] bg-[var(--surface-muted)] hover:border-[var(--secondary)] hover:bg-[var(--secondary-soft)] flex flex-col items-center justify-center gap-2 transition-colors cursor-pointer"
                >
                  <div className="w-10 h-10 rounded-xl bg-[var(--secondary-soft)] text-[var(--secondary-ink)] flex items-center justify-center">
                    <ImageIcon className="w-5 h-5" strokeWidth={2} />
                  </div>
                  <span className="text-sm font-semibold text-[var(--text)]">
                    {isBn ? "গ্যালারি" : "Gallery"}
                  </span>
                </button>
              </div>

              {showFirstUseLocalHint && (
                <p className="text-[11px] text-muted-foreground text-center pt-1">
                  {isBn
                    ? "আপনার পৃষ্ঠাগুলো শুধু এই ডিভাইসেই সেভ থাকে।"
                    : "Pages are stored locally on this device only."}
                </p>
              )}
            </div>
          </div>,
          document.body
        )}

      {/* ── PART 6 CAPTURE REVIEW SCREEN (Scan | Original, + Add pages, Retake, Add) ───── */}
      {pendingCapture && (
        <CaptureReviewModal
          blobs={pendingCapture.blobs}
          lang={lang}
          isSaving={isSavingCapture}
          onAddMore={openAppendCaptureSheet}
          onRetake={handleRetakeCapture}
          onAdd={handleConfirmCapture}
          onCancel={() => {
            appendToPendingRef.current = false;
            setPendingCapture(null);
          }}
        />
      )}

      {/* ── PAGE EDIT / MANAGEMENT OPTIONS SHEET (Card Edit Icon) ─────────── */}
      {editingOptionsPageId &&
        typeof document !== "undefined" &&
        (() => {
          const optIdx = pages.findIndex((p) => p.id === editingOptionsPageId);
          const optPage = optIdx >= 0 ? pages[optIdx] : null;
          if (!optPage) return null;
          const optHasTyped = Boolean(
            (optPage.structuredPage && optPage.structuredPage.blocks.length > 0) ||
              (optPage.typedBlocks && optPage.typedBlocks.length > 0) ||
              optPage.typedText?.trim()
          );
          const optDisplay = optPage.displayMode === "original" ? "original" : "scan";
          const optVersion =
            optHasTyped && optPage.activeVersion !== "original" ? "typed" : "original";
          return createPortal(
            <div
              className="fixed inset-0 z-[10001] flex items-end sm:items-center justify-center bg-black/55 backdrop-blur-xs"
              style={{ paddingTop: "var(--page-safe-top)" }}
              onClick={() => setEditingOptionsPageId(null)}
            >
              <div
                onClick={(e) => e.stopPropagation()}
                className="w-full sm:max-w-sm rounded-t-[24px] sm:rounded-[24px] border border-[var(--border)] bg-[var(--surface)] p-5 pb-[max(1.25rem,var(--safe-area-bottom,env(safe-area-inset-bottom,0px)))] space-y-3"
              >
                <div className="flex items-center justify-between">
                  <div>
                    <h3 className="text-sm font-bold text-foreground">
                      {isBn ? `পৃষ্ঠা ${optIdx + 1} অপশন` : `Page ${optIdx + 1} options`}
                    </h3>
                    <p className="text-[11px] text-muted-foreground">
                      {isBn
                        ? "ক্রম, রোটেশন, ক্রপ, স্ক্যান বা টাইপড ভার্সন ম্যানেজ করুন"
                        : "Reorder, rotate, crop, switch scan look, or manage typed version"}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setEditingOptionsPageId(null)}
                    aria-label="Close"
                    className="p-1.5 rounded-full text-[var(--text-muted)] hover:bg-[var(--surface-muted)] cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                {/* Scan display mode toggle */}
                <div className="grid grid-cols-2 gap-1.5 p-1 rounded-xl bg-[var(--primary-soft)]">
                  <button
                    type="button"
                    onClick={() => void handleToggleOptionDisplayMode(optPage.id, "scan")}
                    className={`h-8 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                      optDisplay === "scan"
                        ? "bg-[var(--primary)] text-[var(--on-primary)]"
                        : "text-[var(--text)]"
                    }`}
                  >
                    {isBn ? "পরিষ্কার স্ক্যান" : "Clean scan"}
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleToggleOptionDisplayMode(optPage.id, "original")}
                    className={`h-8 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                      optDisplay === "original"
                        ? "bg-[var(--primary)] text-[var(--on-primary)]"
                        : "text-[var(--text)]"
                    }`}
                  >
                    {isBn ? "আসল ছবি" : "Original"}
                  </button>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    disabled={optIdx <= 0}
                    onClick={() => void handleMovePageOrder(optPage.id, -1)}
                    className="flex items-center justify-center gap-1.5 h-10 rounded-xl border border-[var(--border)] text-xs font-semibold text-[var(--text)] hover:bg-[var(--surface-muted)] disabled:opacity-40 cursor-pointer"
                  >
                    <ArrowUp className="w-3.5 h-3.5" />
                    <span>{isBn ? "আগে নিন" : "Move earlier"}</span>
                  </button>
                  <button
                    type="button"
                    disabled={optIdx >= pages.length - 1}
                    onClick={() => void handleMovePageOrder(optPage.id, 1)}
                    className="flex items-center justify-center gap-1.5 h-10 rounded-xl border border-[var(--border)] text-xs font-semibold text-[var(--text)] hover:bg-[var(--surface-muted)] disabled:opacity-40 cursor-pointer"
                  >
                    <ArrowDown className="w-3.5 h-3.5" />
                    <span>{isBn ? "পরে নিন" : "Move later"}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleRotateOptionPage(optPage.id)}
                    className="flex items-center justify-center gap-1.5 h-10 rounded-xl border border-[var(--border)] text-xs font-semibold text-[var(--text)] hover:bg-[var(--surface-muted)] cursor-pointer"
                  >
                    <RotateCw className="w-3.5 h-3.5" />
                    <span>{isBn ? "ঘোরান (৯০°)" : "Rotate 90°"}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const targetId = optPage.id;
                      setEditingOptionsPageId(null);
                      setCroppingPageId(targetId);
                    }}
                    className="flex items-center justify-center gap-1.5 h-10 rounded-xl border border-[var(--border)] text-xs font-semibold text-[var(--text)] hover:bg-[var(--surface-muted)] cursor-pointer"
                  >
                    <Crop className="w-3.5 h-3.5" />
                    <span>{isBn ? "ক্রপ করুন" : "Crop"}</span>
                  </button>
                </div>

                {/* Typed version options */}
                <div className="space-y-1.5 pt-1 border-t border-[var(--border)]">
                  {optHasTyped ? (
                    <>
                      <button
                        type="button"
                        onClick={() => {
                          const nextVer = optVersion === "typed" ? "original" : "typed";
                          void handleChangePageVersionFromReader(optPage.id, nextVer);
                        }}
                        className="w-full flex items-center justify-between px-3 h-10 rounded-xl border border-[var(--border)] text-xs font-semibold text-[var(--text)] hover:bg-[var(--surface-muted)] cursor-pointer"
                      >
                        <span className="inline-flex items-center gap-2">
                          <Sparkles className="w-3.5 h-3.5 text-[var(--secondary-ink)]" />
                          {optVersion === "typed"
                            ? isBn
                              ? "কার্ডে আসল ছবি দেখান"
                              : "Show Original on page"
                            : isBn
                            ? "কার্ডে টাইপড ভার্সন দেখান"
                            : "Show Typed on page"}
                        </span>
                      </button>
                      {(optPage.typedBlocks?.length || optPage.typedText?.trim()) && (
                        <button
                          type="button"
                          onClick={() => {
                            setEditingOptionsPageId(null);
                            setEditingTypedPage(optPage);
                          }}
                          className="w-full flex items-center justify-between px-3 h-10 rounded-xl border border-[var(--border)] text-xs font-semibold text-[var(--text)] hover:bg-[var(--surface-muted)] cursor-pointer"
                        >
                          <span className="inline-flex items-center gap-2">
                            <SquarePen className="w-3.5 h-3.5 text-[var(--secondary-ink)]" />
                            {isBn ? "টাইপড টেক্সট এডিট করুন" : "Edit typed text"}
                          </span>
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => {
                          setEditingOptionsPageId(null);
                          startOcrWithConsent([optPage]);
                        }}
                        className="w-full flex items-center justify-between px-3 h-10 rounded-xl border border-[var(--border)] text-xs font-semibold text-[var(--text)] hover:bg-[var(--surface-muted)] cursor-pointer"
                      >
                        <span className="inline-flex items-center gap-2">
                          <RefreshCw className="w-3.5 h-3.5 text-[var(--secondary-ink)]" />
                          {isBn ? "আবার AI টাইপ করুন" : "Re-convert with AI"}
                        </span>
                      </button>
                    </>
                  ) : (
                    <button
                      type="button"
                      onClick={() => {
                        setEditingOptionsPageId(null);
                        startOcrWithConsent([optPage]);
                      }}
                      className="w-full flex items-center justify-center gap-2 h-10 rounded-xl bg-[var(--primary)] hover:bg-[var(--primary-hover)] text-[var(--on-primary)] text-xs font-semibold cursor-pointer"
                    >
                      <Sparkles className="w-3.5 h-3.5" />
                      <span>{isBn ? "AI টাইপড ভার্সন তৈরি করুন" : "Convert to AI typed version"}</span>
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => {
                      setEditingOptionsPageId(null);
                      setDeleteConfirmPageId(optPage.id);
                    }}
                    className="w-full flex items-center justify-center gap-2 h-10 rounded-xl text-xs font-semibold text-[var(--danger)] bg-[var(--surface-muted)] border border-[var(--border)] cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>{isBn ? "পৃষ্ঠা মুছুন" : "Delete page"}</span>
                  </button>
                </div>
              </div>
            </div>,
            document.body
          );
        })()}

      {/* ── INTERACTIVE CROP MODAL (Triggered from Page Options sheet) ────── */}
      {croppingPageId &&
        cropModalSourceUrl &&
        (() => {
          const cropPage = pages.find((p) => p.id === croppingPageId);
          if (!cropPage) return null;
          return (
            <CropPageModal
              imageUrl={cropModalSourceUrl}
              rotation={cropPage.rotation}
              initialCrop={cropPage.cropRect}
              lang={lang}
              isBusy={isCropBusy}
              onApply={async (cropRect: StudyDiagramBox) => {
                setIsCropBusy(true);
                try {
                  const updated = await studyPagesService.updatePageCrop(
                    cropPage.id,
                    cropRect,
                    userId
                  );
                  if (updated) {
                    setPages((prev) => prev.map((p) => (p.id === updated.id ? updated : p)));
                  }
                  setCroppingPageId(null);
                } finally {
                  setIsCropBusy(false);
                }
              }}
              onReset={async () => {
                setIsCropBusy(true);
                try {
                  const updated = await studyPagesService.updatePageCrop(
                    cropPage.id,
                    undefined,
                    userId
                  );
                  if (updated) {
                    setPages((prev) => prev.map((p) => (p.id === updated.id ? updated : p)));
                  }
                  setCroppingPageId(null);
                } finally {
                  setIsCropBusy(false);
                }
              }}
              onCancel={() => setCroppingPageId(null)}
            />
          );
        })()}

      {/* ── UNDO SINGLE PAGE DELETE TOAST ──────────────────────────────────── */}
      {undoDeletedPage &&
        typeof document !== "undefined" &&
        createPortal(
          <div className="fixed left-4 right-4 sm:left-1/2 sm:-translate-x-1/2 sm:w-full sm:max-w-sm bottom-[calc(5.75rem+var(--safe-area-bottom,env(safe-area-inset-bottom,0px)))] md:bottom-6 z-[10002] flex items-center justify-between gap-3 px-4 py-3 rounded-2xl bg-[var(--surface)] text-[var(--text)] border border-[var(--border)] shadow-lg">
            <span className="text-xs font-medium truncate">
              {isBn ? "পৃষ্ঠাটি মুছে ফেলা হয়েছে" : "Page deleted"}
            </span>
            <button
              type="button"
              onClick={() => void handleUndoDeleteOptionPage()}
              className="inline-flex items-center gap-1 text-xs font-bold text-[var(--secondary-ink)] shrink-0 cursor-pointer"
            >
              <Undo2 className="w-3.5 h-3.5" />
              <span>{isBn ? "ফিরিয়ে আনুন" : "Undo"}</span>
            </button>
          </div>,
          document.body
        )}

      {/* ── FULLSCREEN READER (Smooth Scroll, Undo/Redo Toggle, 3-dot Menu, Immersive Fullscreen, Annotations) ── */}
      {readerState !== null && pages.length > 0 && (
        <FullscreenPageReader
          pages={pages}
          initialIndex={readerState.index}
          initialAnnotateOpen={readerState.openEdit}
          convertingPageIds={convertingPageIds}
          lang={lang}
          onChangePageVersion={handleChangePageVersionFromReader}
          onSaveAnnotations={handleSaveAnnotationsFromReader}
          onClose={() => setReaderState(null)}
        />
      )}

      {/* ── PRINT / SAVE AS PDF BOTTOM SHEET (Problem 6) ─────────────────── */}
      <PrintNoteSheet
        open={isPrintSheetOpen}
        noteTitle={note.title}
        pages={pages}
        lang={lang}
        onClose={() => setIsPrintSheetOpen(false)}
        onShowToast={onShowToast}
      />

      {/* ── PART 8 EDIT TYPED TEXT BLOCKS MODAL ───────────────────────────── */}
      {editingTypedPage && (
        <TypedBlocksEditorModal
          blocks={
            editingTypedPage.typedBlocks && editingTypedPage.typedBlocks.length > 0
              ? editingTypedPage.typedBlocks
              : legacyTextToTypedBlocks(editingTypedPage.typedText || "")
          }
          userId={userId}
          lang={lang}
          onSave={handleSaveEditedTypedBlocks}
          onClose={() => setEditingTypedPage(null)}
          onShowToast={onShowToast}
        />
      )}

      {/* ── RENAME NOTE SMALL SHEET ───────────────────────────────────────── */}
      {isRenameSheetOpen &&
        typeof document !== "undefined" &&
        createPortal(
          <div
            className="fixed inset-0 z-[10000] flex items-end sm:items-center justify-center bg-black/55 backdrop-blur-xs"
            style={{ paddingTop: "var(--page-safe-top)" }}
            onClick={() => setIsRenameSheetOpen(false)}
          >
            <form
              onSubmit={handleSaveRename}
              onClick={(e) => e.stopPropagation()}
              className="w-full sm:max-w-sm rounded-t-3xl sm:rounded-3xl border border-[var(--border)] bg-[var(--surface)] p-5 pb-[max(1.25rem,var(--safe-area-bottom,env(safe-area-inset-bottom,0px)))] space-y-4"
            >
              <div className="flex items-center justify-between">
                <h3 className="text-base font-bold text-[var(--text)]">
                  {isBn ? "নাম পরিবর্তন" : "Rename note"}
                </h3>
                <button
                  type="button"
                  onClick={() => setIsRenameSheetOpen(false)}
                  className="p-1.5 rounded-full text-[var(--text-muted)] hover:bg-[var(--surface-muted)] cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <input
                type="text"
                value={renameDraft}
                onChange={(e) => setRenameDraft(e.target.value)}
                onFocus={(e) => e.currentTarget.select()}
                className="input-field w-full text-sm py-2.5 px-3.5 rounded-xl"
                autoFocus
                required
              />
              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setIsRenameSheetOpen(false)}
                  className="px-4 py-2 rounded-xl text-xs font-semibold text-[var(--text-muted)] cursor-pointer"
                >
                  {isBn ? "বাতিল" : "Cancel"}
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 rounded-xl text-xs font-semibold bg-[var(--primary)] hover:bg-[var(--primary-hover)] text-[var(--on-primary)] cursor-pointer"
                >
                  {isBn ? "সেভ করুন" : "Save"}
                </button>
              </div>
            </form>
          </div>,
          document.body
        )}

      {/* ── DELETE NOTE CONFIRMATION MODAL ─────────────────────────────────── */}
      <ConfirmDeleteModal
        isOpen={isDeleteNoteConfirmOpen}
        onClose={() => setIsDeleteNoteConfirmOpen(false)}
        onConfirm={handleConfirmDeleteNote}
        title={isBn ? "নোট মুছবেন?" : "Delete note?"}
        message={
          isBn
            ? `"${note.title}" এবং এর সব পৃষ্ঠা মুছে যাবে।`
            : `"${note.title}" and all its pages will be removed.`
        }
        confirmLabel={isBn ? "মুছুন" : "Delete"}
        cancelLabel={isBn ? "বাতিল" : "Cancel"}
      />

      {/* ── DELETE PAGE CONFIRMATION MODAL ─────────────────────────────────── */}
      <ConfirmDeleteModal
        isOpen={Boolean(deleteConfirmPageId)}
        onClose={() => setDeleteConfirmPageId(null)}
        onConfirm={() => {
          const targetId = deleteConfirmPageId;
          setDeleteConfirmPageId(null);
          if (targetId) void handleDeleteOptionPage(targetId);
        }}
        title={isBn ? "পৃষ্ঠা মুছবেন?" : "Delete page?"}
        message={
          isBn
            ? "এই পৃষ্ঠাটি ডকুমেন্ট থেকে সরিয়ে ফেলা হবে।"
            : "This page will be removed from the document."
        }
        confirmLabel={isBn ? "মুছুন" : "Delete"}
        cancelLabel={isBn ? "বাতিল" : "Cancel"}
      />

      {/* ── PART 8 ONE-TIME AI CONSENT SHEET ──────────────────────────────── */}
      {isConsentModalOpen &&
        typeof document !== "undefined" &&
        createPortal(
          <div
            className="fixed inset-0 z-[10001] flex items-end sm:items-center justify-center bg-black/60 backdrop-blur-xs"
            style={{ paddingTop: "var(--page-safe-top)" }}
            onClick={() => setIsConsentModalOpen(false)}
          >
            <div
              className="w-full sm:max-w-sm rounded-t-3xl sm:rounded-3xl border border-[var(--border)] bg-[var(--surface)] p-6 pb-[max(1.5rem,var(--safe-area-bottom,env(safe-area-inset-bottom,0px)))] space-y-4"
              onClick={(e) => e.stopPropagation()}
            >
              <p className="text-sm text-[var(--text)] leading-relaxed">
                {isBn
                  ? "টাইপড ভার্সন তৈরি করতে আপনার পৃষ্ঠার ছবি একটি AI সার্ভিসে পাঠানো হবে।"
                  : "Your page photo is sent to an AI service to make the typed version."}
              </p>
              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setIsConsentModalOpen(false)}
                  className="px-4 py-2 rounded-xl text-xs font-semibold text-[var(--text-muted)] hover:bg-[var(--surface-muted)] cursor-pointer"
                >
                  {isBn ? "বাতিল" : "Cancel"}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    studyPagesService.setAiConsent(userId);
                    setIsConsentModalOpen(false);
                    const targets = pendingOcrTargets && pendingOcrTargets.length > 0 ? pendingOcrTargets : pages;
                    setPendingOcrTargets(null);
                    void runOcrForPages(targets);
                  }}
                  className="px-5 py-2 rounded-xl text-xs font-semibold bg-[var(--primary)] hover:bg-[var(--primary-hover)] text-[var(--on-primary)] cursor-pointer"
                >
                  {isBn ? "অনুমতি দিন" : "Allow"}
                </button>
              </div>
            </div>
          </div>,
          document.body
        )}

      {/* ── CENTERED PDF CREATING POPUP MODAL (Spinner + Error/Retry) ──────── */}
      {pdfModalState !== "idle" &&
        typeof document !== "undefined" &&
        createPortal(
          <div
            className="fixed inset-0 z-[10003] flex items-center justify-center p-5 bg-black/55 backdrop-blur-xs"
            onClick={() => {
              if (pdfModalState !== "creating") setPdfModalState("idle");
            }}
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-[270px] rounded-3xl border border-[var(--border)] bg-[var(--surface)] p-6 shadow-2xl flex flex-col items-center text-center gap-3.5"
            >
              {pdfModalState === "creating" ? (
                <>
                  <div className="w-14 h-14 flex items-center justify-center">
                    <Spinner size={48} label={isBn ? "PDF তৈরি হচ্ছে…" : "Creating PDF…"} />
                  </div>
                  <p className="text-sm font-semibold text-[var(--text)]">
                    {isBn ? "PDF তৈরি হচ্ছে…" : "Creating PDF…"}
                  </p>
                </>
              ) : (
                <>
                  <div className="w-12 h-12 rounded-2xl bg-[var(--surface-muted)] border border-[var(--border)] flex items-center justify-center">
                    <AlertTriangle className="w-6 h-6 text-[var(--danger)]" />
                  </div>
                  <p className="text-xs font-medium text-[var(--text)] leading-relaxed">
                    {pdfModalState.error}
                  </p>
                  <div className="flex items-center gap-2 pt-1 w-full">
                    <button
                      type="button"
                      onClick={() => setPdfModalState("idle")}
                      className="flex-1 py-2 rounded-xl text-xs font-semibold text-[var(--text-muted)] hover:bg-[var(--surface-muted)] cursor-pointer"
                    >
                      {isBn ? "বন্ধ করুন" : "Close"}
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleDownloadPdfDirect()}
                      className="flex-1 py-2 rounded-xl text-xs font-semibold bg-[var(--primary)] hover:bg-[var(--primary-hover)] text-[var(--on-primary)] cursor-pointer"
                    >
                      {isBn ? "আবার চেষ্টা করো" : "Retry"}
                    </button>
                  </div>
                </>
              )}
            </div>
          </div>,
          document.body
        )}

      {/* ── CENTERED SHARE LINK POPUP MODAL (Public link vs Only me) ────────── */}
      {isShareModalOpen &&
        typeof document !== "undefined" &&
        createPortal(
          <div
            className="fixed inset-0 z-[10003] flex items-center justify-center p-5 bg-black/55 backdrop-blur-xs"
            onClick={() => {
              if (!shareModalBusy) setIsShareModalOpen(false);
            }}
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-xs rounded-3xl border border-[var(--border)] bg-[var(--surface)] p-5 shadow-2xl space-y-3.5"
            >
              <div className="flex items-center justify-between">
                <h3 className="text-base font-bold text-[var(--text)]">
                  {isBn ? "লিংক শেয়ার" : "Share link"}
                </h3>
                <button
                  type="button"
                  disabled={Boolean(shareModalBusy)}
                  onClick={() => setIsShareModalOpen(false)}
                  aria-label="Close"
                  className="p-1.5 rounded-full text-[var(--text-muted)] hover:bg-[var(--surface-muted)] disabled:opacity-40 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {shareModalBusy ? (
                <div className="py-6 flex flex-col items-center justify-center gap-3 text-center">
                  <Spinner size={48} label={isBn ? "লিংক তৈরি হচ্ছে" : "Creating link"} />
                  <p className="text-xs font-medium text-[var(--text-muted)]">
                    {shareModalBusy === "public"
                      ? isBn
                        ? "লিংক তৈরি হচ্ছে…"
                        : "Creating link…"
                      : isBn
                      ? "ব্যক্তিগত করা হচ্ছে…"
                      : "Updating access…"}
                  </p>
                </div>
              ) : (
                <div className="space-y-2">
                  {/* Option 1: Public link */}
                  <button
                    type="button"
                    onClick={() => void handleSelectPublicLink()}
                    className={`w-full flex items-center gap-3 p-3 rounded-2xl border text-left transition-colors cursor-pointer ${
                      hasActiveShare
                        ? "border-[var(--secondary)] bg-[var(--primary-soft)]"
                        : "border-[var(--border)] hover:bg-[var(--surface-muted)]"
                    }`}
                  >
                    <div className="w-9 h-9 rounded-xl bg-[var(--secondary-soft)] text-[var(--secondary-ink)] flex items-center justify-center shrink-0">
                      <Globe className="w-4 h-4" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-semibold text-[var(--text)]">
                        {isBn ? "পাবলিক লিংক" : "Public link"}
                      </p>
                      <p className="text-[11px] text-[var(--text-muted)] leading-snug">
                        {isBn
                          ? "যার কাছে লিংক থাকবে সে দেখতে পারবে"
                          : "Anyone with the link can view"}
                      </p>
                    </div>
                    {hasActiveShare && (
                      <Check className="w-4 h-4 text-[var(--secondary)] shrink-0" />
                    )}
                  </button>

                  {/* Option 2: Only me */}
                  <button
                    type="button"
                    onClick={() => void handleSelectOnlyMe()}
                    className={`w-full flex items-center gap-3 p-3 rounded-2xl border text-left transition-colors cursor-pointer ${
                      !hasActiveShare
                        ? "border-[var(--secondary)] bg-[var(--primary-soft)]"
                        : "border-[var(--border)] hover:bg-[var(--surface-muted)]"
                    }`}
                  >
                    <div className="w-9 h-9 rounded-xl bg-[var(--secondary-soft)] text-[var(--secondary-ink)] flex items-center justify-center shrink-0">
                      <Lock className="w-4 h-4" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-semibold text-[var(--text)]">
                        {isBn ? "শুধু আমি" : "Only me"}
                      </p>
                      <p className="text-[11px] text-[var(--text-muted)] leading-snug">
                        {isBn
                          ? "শুধু আপনিই দেখতে পারবেন, পাবলিক লিংক বন্ধ হবে"
                          : "Private — disables any public link"}
                      </p>
                    </div>
                    {!hasActiveShare && (
                      <Check className="w-4 h-4 text-[var(--secondary)] shrink-0" />
                    )}
                  </button>
                </div>
              )}

              {shareCopiedConfirm && !shareModalBusy && (
                <div className="flex items-center justify-center gap-1.5 py-1.5 px-3 rounded-xl bg-[var(--surface-muted)] border border-[var(--border)] text-[var(--success)] text-xs font-semibold">
                  <Check className="w-3.5 h-3.5" />
                  <span>{isBn ? "কপি হয়েছে" : "Link copied"}</span>
                </div>
              )}

              {shareModalError && !shareModalBusy && (
                <p className="text-xs text-[var(--danger)] text-center">
                  {shareModalError}
                </p>
              )}
            </div>
          </div>,
          document.body
        )}

      {/* ── SHARED MULTI-FILE LOADING OVERLAY (Gallery & Scan) ───────────── */}
      <MultiFileLoadingOverlay
        visible={Boolean(addProgress)}
        current={addProgress?.current ?? 1}
        total={addProgress?.total ?? 1}
        lang={lang}
      />
    </div>
  );
}
