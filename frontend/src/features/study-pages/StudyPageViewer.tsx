"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  AlertTriangle,
  ArrowLeft,
  Camera,
  Check,
  ChevronLeft,
  ChevronRight,
  Copy,
  Crop,
  Download,
  FileText,
  Image as ImageIcon,
  Link2,
  Link2Off,
  Loader2,
  MoreVertical,
  Pencil,
  Plus,
  RotateCw,
  ScanLine,
  Share2,
  Sparkles,
  Trash2,
  Undo2,
  X,
} from "lucide-react";
import { isNativePlatform, resolveApiUrl } from "../../lib/backendUrl";
import { supabase } from "../../lib/supabaseClient";
import { useAuth } from "../../context/AuthContext";
import { useSubViewBack } from "../../hooks/useSubViewBack";
import { buildEncryptedShareBundle, SHARE_MAX_PAGES } from "./studyShareCrypto";
import {
  captureCameraPhotoNative,
  pickGalleryPhotosNative,
  scanDocumentPagesNative,
} from "./studyPagesCapture";
import { requestStudyPageOcr } from "./studyPagesOcrClient";
import {
  downloadGeneratedStudyPdf,
  formatPdfBytes,
  generateStudyPdf,
  shareGeneratedStudyPdf,
  type GeneratedStudyPdf,
} from "./studyPagesPdf";
import {
  cropDiagramFromPage,
  isQuotaExceededError,
  pageBlobToRotatedJpegDataUrl,
  studyPagesService,
} from "./studyPagesService";
import CaptureReviewModal from "./CaptureReviewModal";
import FullscreenPageReader from "./FullscreenPageReader";
import TypedPageSheet from "./TypedPageSheet";
import TypedBlocksEditorModal from "./TypedBlocksEditorModal";
import { legacyTextToTypedBlocks } from "./typedPageRenderer";
import type {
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

  const [pages, setPages] = useState<StudyPageRecord[]>([]);
  const [loading, setLoading] = useState(true);

  // Part 5: "Read | Edit" mode (default Read)
  const [viewMode, setViewMode] = useState<"read" | "edit">("read");
  const [selectedIds, setSelectedIds] = useState<string[]>([]);

  // Fullscreen Reader (Part 5) — stores page index when open
  const [readerIndex, setReaderIndex] = useState<number | null>(null);

  // Three-dot menu (Part 7)
  const [isMenuOpen, setIsMenuOpen] = useState(false);

  // Rename sheet
  const [isRenameSheetOpen, setIsRenameSheetOpen] = useState(false);
  const [renameDraft, setRenameDraft] = useState(note.title);

  // Add Page bottom sheet (Part 6)
  const [isAddSheetOpen, setIsAddSheetOpen] = useState(false);
  const [scannerFallbackMsg, setScannerFallbackMsg] = useState<string | null>(null);
  const [showFirstUseLocalHint, setShowFirstUseLocalHint] = useState(false);

  // Capture review screen (Part 6): pending blobs + source
  const [pendingCapture, setPendingCapture] = useState<{
    blobs: Blob[];
    source: StudyPageSource;
  } | null>(null);
  const [isSavingCapture, setIsSavingCapture] = useState(false);

  // Edit mode: non-destructive Crop modal (Part 5)
  const [cropTargetPage, setCropTargetPage] = useState<StudyPageRecord | null>(null);
  const [cropBox, setCropBox] = useState<StudyDiagramBox>({
    x: 0.05,
    y: 0.05,
    width: 0.9,
    height: 0.9,
  });
  const [isEditBusy, setIsEditBusy] = useState(false);

  // Undo delete toast (Part 5)
  const [undoDeletedPages, setUndoDeletedPages] = useState<StudyPageRecord[] | null>(null);
  const undoTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Part 7: PDF creation state, progress bar, cached PDF & completion action toast
  const [generatedPdf, setGeneratedPdf] = useState<GeneratedStudyPdf | null>(null);
  const [pdfProgress, setPdfProgress] = useState<{ current: number; total: number } | null>(null);
  const [pdfReadyToast, setPdfReadyToast] = useState<GeneratedStudyPdf | null>(null);
  const pdfToastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // AI OCR (Part 8)
  const [isConsentModalOpen, setIsConsentModalOpen] = useState(false);
  const [isConvertingOcr, setIsConvertingOcr] = useState(false);
  const [ocrProgressText, setOcrProgressText] = useState<string | null>(null);
  const [ocrErrorState, setOcrErrorState] = useState<{
    message: string;
    targetPages: StudyPageRecord[];
  } | null>(null);
  const [editingTypedPage, setEditingTypedPage] = useState<StudyPageRecord | null>(null);

  // Part 9: Share Link state
  const [isShareConsentOpen, setIsShareConsentOpen] = useState(false);
  const [isSharingLink, setIsSharingLink] = useState(false);
  const [shareProgressText, setShareProgressText] = useState<string | null>(null);

  // Web file inputs (Camera + Gallery)
  const galleryInputRef = useRef<HTMLInputElement>(null);
  const cameraInputRef = useRef<HTMLInputElement>(null);

  const invalidateGeneratedPdf = useCallback(() => {
    setGeneratedPdf((prev) => {
      if (prev?.objectUrl) URL.revokeObjectURL(prev.objectUrl);
      return null;
    });
    setPdfReadyToast(null);
  }, []);

  const loadPages = useCallback(async () => {
    setLoading(true);
    try {
      const list = await studyPagesService.listPagesForNote(note.id, userId);
      setPages(list);
    } finally {
      setLoading(false);
    }
  }, [note.id, userId]);

  useEffect(() => {
    loadPages();
    invalidateGeneratedPdf();
  }, [loadPages, invalidateGeneratedPdf]);

  useEffect(() => {
    setRenameDraft(note.title);
  }, [note.title]);

  useEffect(() => {
    return () => {
      if (undoTimerRef.current) clearTimeout(undoTimerRef.current);
      if (pdfToastTimerRef.current) clearTimeout(pdfToastTimerRef.current);
    };
  }, []);

  // Revoke PDF object URL on unmount
  useEffect(() => {
    return () => {
      if (generatedPdf?.objectUrl) {
        URL.revokeObjectURL(generatedPdf.objectUrl);
      }
    };
  }, [generatedPdf]);

  // ── LIFO Back Navigation for every sheet / menu / dialog ──────────────────
  useSubViewBack({
    active: isMenuOpen,
    subViewName: "study-pages-menu",
    page: "learning",
    onBack: () => setIsMenuOpen(false),
  });

  useSubViewBack({
    active: isAddSheetOpen,
    subViewName: "study-pages-add-sheet",
    page: "learning",
    onBack: () => setIsAddSheetOpen(false),
  });

  useSubViewBack({
    active: isRenameSheetOpen,
    subViewName: "study-pages-rename-inline",
    page: "learning",
    onBack: () => setIsRenameSheetOpen(false),
  });

  useSubViewBack({
    active: Boolean(cropTargetPage),
    subViewName: "study-pages-crop",
    page: "learning",
    onBack: () => setCropTargetPage(null),
  });

  useSubViewBack({
    active: isConsentModalOpen,
    subViewName: "study-pages-consent",
    page: "learning",
    onBack: () => setIsConsentModalOpen(false),
  });

  useSubViewBack({
    active: isShareConsentOpen,
    subViewName: "study-pages-share-consent",
    page: "learning",
    onBack: () => setIsShareConsentOpen(false),
  });

  // Object URLs for grid thumbnails (respects displayMode: scan vs original)
  const thumbMap = useMemo(() => {
    const map = new Map<string, { url: string; rotation: number }>();
    for (const p of pages) {
      const useScan = p.displayMode === "scan" && Boolean(p.scanBlob);
      const blob = useScan && p.scanBlob ? p.scanBlob : p.imageBlob;
      map.set(p.id, {
        url: URL.createObjectURL(blob),
        rotation: useScan ? 0 : p.rotation || 0,
      });
    }
    return map;
  }, [pages]);

  useEffect(() => {
    return () => {
      thumbMap.forEach((v) => URL.revokeObjectURL(v.url));
    };
  }, [thumbMap]);

  // Original URL for Crop modal
  const cropSourceUrl = useMemo(() => {
    if (!cropTargetPage) return "";
    return URL.createObjectURL(cropTargetPage.imageBlob);
  }, [cropTargetPage]);

  useEffect(() => {
    return () => {
      if (cropSourceUrl) URL.revokeObjectURL(cropSourceUrl);
    };
  }, [cropSourceUrl]);

  // ── Part 6: Open Add Sheet + Capture Triggers ─────────────────────────────
  const openAddSheet = () => {
    setScannerFallbackMsg(null);
    if (!studyPagesService.hasSeenLocalNotice()) {
      setShowFirstUseLocalHint(true);
      studyPagesService.markLocalNoticeSeen();
    } else {
      setShowFirstUseLocalHint(false);
    }
    setIsAddSheetOpen(true);
  };

  const handleScanAction = async () => {
    setScannerFallbackMsg(null);
    if (!isNative) {
      // On web, open file picker and route through our on-device Scan enhancement review
      setIsAddSheetOpen(false);
      galleryInputRef.current?.click();
      return;
    }
    const outcome = await scanDocumentPagesNative();
    if (outcome.status === "ok") {
      setIsAddSheetOpen(false);
      setPendingCapture({ blobs: outcome.blobs, source: "scan" });
      return;
    }
    if (outcome.status === "cancelled") return;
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
          ? "স্ক্যানার মডিউল ডাউনলোড হচ্ছে। চাইলে এখন Camera ব্যবহার করুন।"
          : "Scanner module is downloading. You can use Camera right now."
      );
      return;
    }
    if (outcome.status === "scanner_unavailable") {
      setScannerFallbackMsg(
        isBn
          ? "এই ফোনে ML Kit স্ক্যানার পাওয়া যায়নি। Camera দিয়ে তুলুন — আমরা স্ক্যান লুক তৈরি করে দেব।"
          : "Document scanner is unavailable on this device. Use Camera — we will enhance it as a scan."
      );
      return;
    }
    onShowToast(outcome.message || (isBn ? "স্ক্যান করা যায়নি।" : "Scan failed."), "error");
  };

  const handleCameraAction = async () => {
    setIsAddSheetOpen(false);
    if (isNative) {
      const outcome = await captureCameraPhotoNative();
      if (outcome.status === "ok") {
        setPendingCapture({ blobs: outcome.blobs, source: "camera" });
      } else if (outcome.status === "denied") {
        onShowToast(
          isBn ? "ক্যামেরা পারমিশন দেওয়া হয়নি।" : "Camera permission was denied.",
          "error"
        );
      } else if (outcome.status === "error") {
        onShowToast(outcome.message, "error");
      }
      return;
    }
    cameraInputRef.current?.click();
  };

  const handleGalleryAction = async () => {
    setIsAddSheetOpen(false);
    if (isNative) {
      const outcome = await pickGalleryPhotosNative();
      if (outcome.status === "ok") {
        setPendingCapture({ blobs: outcome.blobs, source: "gallery" });
      } else if (outcome.status === "denied") {
        onShowToast(
          isBn ? "গ্যালারি পারমিশন দেওয়া হয়নি।" : "Gallery access was denied.",
          "error"
        );
      } else if (outcome.status === "error") {
        onShowToast(outcome.message, "error");
      }
      return;
    }
    galleryInputRef.current?.click();
  };

  const handleWebFileInput = (
    e: React.ChangeEvent<HTMLInputElement>,
    source: "camera" | "gallery"
  ) => {
    const files = Array.from(e.target.files || []);
    e.target.value = "";
    if (files.length === 0) return;
    setPendingCapture({ blobs: files, source });
  };

  const handleConfirmCapture = async (
    displayMode: "scan" | "original",
    scanBlobs: Array<Blob | undefined>
  ) => {
    if (!pendingCapture) return;
    setIsSavingCapture(true);
    try {
      await studyPagesService.addPages(
        {
          folderId: note.folderId,
          noteId: note.id,
          inputs: pendingCapture.blobs,
          source: pendingCapture.source,
          displayMode,
          scanBlobs,
        },
        userId
      );
      setPendingCapture(null);
      invalidateGeneratedPdf();
      await loadPages();
    } catch (err: unknown) {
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
    }
  };

  const handleRetakeCapture = () => {
    const prevSource = pendingCapture?.source;
    setPendingCapture(null);
    if (prevSource === "scan") void handleScanAction();
    else if (prevSource === "camera") void handleCameraAction();
    else void handleGalleryAction();
  };

  // ── Part 5: Edit Mode Actions ─────────────────────────────────────────────
  const toggleSelectPage = (pageId: string) => {
    setSelectedIds((prev) =>
      prev.includes(pageId) ? prev.filter((id) => id !== pageId) : [...prev, pageId]
    );
  };

  const selectedPages = useMemo(() => {
    const idSet = new Set(selectedIds);
    return pages.filter((p) => idSet.has(p.id));
  }, [pages, selectedIds]);

  const handleEditRotate = async () => {
    if (selectedIds.length === 0 || isEditBusy) return;
    setIsEditBusy(true);
    try {
      for (const id of selectedIds) {
        await studyPagesService.rotatePage(id, userId);
      }
      invalidateGeneratedPdf();
      await loadPages();
    } finally {
      setIsEditBusy(false);
    }
  };

  const handleEditMove = async (direction: -1 | 1) => {
    if (selectedIds.length === 0 || isEditBusy) return;
    const idSet = new Set(selectedIds);
    const ordered = pages.map((p) => p.id);

    if (direction === -1) {
      for (let i = 1; i < ordered.length; i++) {
        if (idSet.has(ordered[i]) && !idSet.has(ordered[i - 1])) {
          [ordered[i - 1], ordered[i]] = [ordered[i], ordered[i - 1]];
        }
      }
    } else {
      for (let i = ordered.length - 2; i >= 0; i--) {
        if (idSet.has(ordered[i]) && !idSet.has(ordered[i + 1])) {
          [ordered[i + 1], ordered[i]] = [ordered[i], ordered[i + 1]];
        }
      }
    }

    setIsEditBusy(true);
    try {
      const updated = await studyPagesService.reorderPages(note.id, ordered, userId);
      setPages(updated);
      invalidateGeneratedPdf();
    } finally {
      setIsEditBusy(false);
    }
  };

  const handleEditToggleScanOriginal = async () => {
    if (selectedPages.length === 0 || isEditBusy) return;
    // If any selected page is currently "original" (or unset), switch all selected to "scan"; else switch to "original"
    const allScan = selectedPages.every((p) => p.displayMode === "scan");
    const targetMode: "scan" | "original" = allScan ? "original" : "scan";

    setIsEditBusy(true);
    try {
      for (const p of selectedPages) {
        await studyPagesService.setPageDisplayMode(p.id, targetMode, userId);
      }
      invalidateGeneratedPdf();
      await loadPages();
      onShowToast(
        targetMode === "scan"
          ? isBn ? "স্ক্যান মোডে বদলানো হয়েছে" : "Switched to Scan"
          : isBn ? "আসল ছবিতে বদলানো হয়েছে" : "Switched to Original",
        "info"
      );
    } finally {
      setIsEditBusy(false);
    }
  };

  const handleOpenCropModal = () => {
    if (selectedPages.length !== 1) return;
    const target = selectedPages[0];
    setCropBox(target.cropRect || { x: 0.05, y: 0.05, width: 0.9, height: 0.9 });
    setCropTargetPage(target);
  };

  const handleConfirmCrop = async () => {
    if (!cropTargetPage) return;
    setIsEditBusy(true);
    try {
      await studyPagesService.updatePageCrop(cropTargetPage.id, cropBox, userId);
      setCropTargetPage(null);
      invalidateGeneratedPdf();
      await loadPages();
    } finally {
      setIsEditBusy(false);
    }
  };

  const handleResetCrop = async () => {
    if (!cropTargetPage) return;
    setIsEditBusy(true);
    try {
      await studyPagesService.updatePageCrop(cropTargetPage.id, undefined, userId);
      setCropTargetPage(null);
      invalidateGeneratedPdf();
      await loadPages();
    } finally {
      setIsEditBusy(false);
    }
  };

  const handleEditDelete = async () => {
    if (selectedIds.length === 0 || isEditBusy) return;
    setIsEditBusy(true);
    try {
      const { deleted, remaining } = await studyPagesService.deletePagesWithUndo(
        selectedIds,
        note.id,
        userId
      );
      setPages(remaining);
      setSelectedIds([]);
      invalidateGeneratedPdf();
      if (deleted.length > 0) {
        setUndoDeletedPages(deleted);
        if (undoTimerRef.current) clearTimeout(undoTimerRef.current);
        undoTimerRef.current = setTimeout(() => {
          setUndoDeletedPages(null);
        }, 5500);
      }
    } finally {
      setIsEditBusy(false);
    }
  };

  const handleUndoDeletePages = async () => {
    if (!undoDeletedPages || undoDeletedPages.length === 0) return;
    if (undoTimerRef.current) clearTimeout(undoTimerRef.current);
    const snaps = undoDeletedPages;
    setUndoDeletedPages(null);
    const restored = await studyPagesService.restoreDeletedPages(snaps, userId);
    setPages(restored);
    invalidateGeneratedPdf();
  };

  // ── Part 7: Create PDF, Share PDF, Download PDF ───────────────────────────
  const handleCreatePdf = async () => {
    setIsMenuOpen(false);
    const targetPages =
      viewMode === "edit" && selectedPages.length > 0 ? selectedPages : pages;
    if (targetPages.length === 0) return;

    setPdfProgress({ current: 0, total: targetPages.length });
    try {
      const res = await generateStudyPdf({
        noteTitle: note.title,
        pages: targetPages,
        mode: "images",
        lang,
        onProgress: (current, total) => setPdfProgress({ current, total }),
      });
      setGeneratedPdf((prev) => {
        if (prev?.objectUrl && prev.objectUrl !== res.objectUrl) {
          URL.revokeObjectURL(prev.objectUrl);
        }
        return res;
      });
      setPdfReadyToast(res);
      if (pdfToastTimerRef.current) clearTimeout(pdfToastTimerRef.current);
      pdfToastTimerRef.current = setTimeout(() => {
        setPdfReadyToast(null);
      }, 8000);
    } catch {
      onShowToast(
        isBn ? "PDF তৈরি করা যায়নি। আবার চেষ্টা করুন।" : "Could not create PDF.",
        "error"
      );
    } finally {
      setPdfProgress(null);
    }
  };

  const handleSharePdf = async (pdfObj?: GeneratedStudyPdf | null) => {
    setIsMenuOpen(false);
    const target = pdfObj || generatedPdf;
    if (!target) return;
    const res = await shareGeneratedStudyPdf(target, target.suggestedFileName, lang);
    if (res.error) {
      onShowToast(res.error, "error");
    } else if (res.unsupported) {
      onShowToast(
        isBn
          ? "এই ব্রাউজারে শেয়ার সাপোর্ট নেই — Download ব্যবহার করুন।"
          : "Share is not supported in this browser — use Download.",
        "info"
      );
    }
  };

  const handleDownloadPdf = async (pdfObj?: GeneratedStudyPdf | null) => {
    setIsMenuOpen(false);
    const target = pdfObj || generatedPdf;
    if (!target) return;
    const res = await downloadGeneratedStudyPdf(target, target.suggestedFileName);
    if (res.saved) {
      onShowToast(isBn ? "সেভ হয়েছে" : "Saved", "success");
    } else if (res.error) {
      onShowToast(res.error, "error");
    }
  };

  // ── Part 8: Make Typed Version (AI) — 2000px JPEG @ 0.85, strict JSON, figure crop, Retry on error ──
  const runOcrForPages = async (targetList: StudyPageRecord[]) => {
    if (targetList.length === 0) return;
    setIsConvertingOcr(true);
    setOcrErrorState(null);
    let converted = 0;
    try {
      for (let i = 0; i < targetList.length; i++) {
        const p = targetList[i];
        setOcrProgressText(
          isBn
            ? `টাইপড ভার্সন তৈরি হচ্ছে (${i + 1}/${targetList.length})...`
            : `Making typed version (${i + 1}/${targetList.length})...`
        );
        // High resolution (long side 2000px, JPEG quality 0.85) for crisp handwriting & math
        const dataUrl = await pageBlobToRotatedJpegDataUrl(p.imageBlob, p.rotation, 2000, 0.85);
        const result = await requestStudyPageOcr({
          imageDataUrl: dataUrl,
          lang,
          userId,
        });

        // Crop original figures using normalized bounding boxes (do NOT redraw by default)
        const hydratedBlocks: StudyTypedBlock[] = [];
        const rawBlocks =
          result.blocks && result.blocks.length > 0
            ? result.blocks
            : result.text?.trim()
            ? legacyTextToTypedBlocks(result.text)
            : [];

        for (const blk of rawBlocks) {
          if (blk.type === "figure" && blk.box) {
            try {
              const croppedDataUrl = await cropDiagramFromPage(p.imageBlob, p.rotation, blk.box);
              hydratedBlocks.push({ ...blk, croppedDataUrl });
            } catch {
              hydratedBlocks.push(blk);
            }
          } else {
            hydratedBlocks.push(blk);
          }
        }

        await studyPagesService.saveTypedTextAndDiagrams(
          p.id,
          {
            typedBlocks: hydratedBlocks,
            typedText: result.text || "",
            activeVersion: "typed",
          },
          userId
        );
        converted++;
      }
      await loadPages();
      onShowToast(
        isBn ? "টাইপড ভার্সন তৈরি হয়েছে" : "Typed version ready",
        "success"
      );
    } catch (err: unknown) {
      const errMsg =
        String((err as { message?: string })?.message || "") ||
        (isBn ? "AI টাইপড ভার্সন তৈরি করা যায়নি।" : "Could not make typed version.");
      setOcrErrorState({
        message: errMsg,
        targetPages: targetList.slice(converted),
      });
    } finally {
      setIsConvertingOcr(false);
      setOcrProgressText(null);
    }
  };

  const handleToggleTypedVersionInEdit = async () => {
    const typedSelected = selectedPages.filter(
      (p) => (p.typedBlocks && p.typedBlocks.length > 0) || Boolean(p.typedText?.trim())
    );
    if (typedSelected.length === 0 || isEditBusy) return;
    const allTyped = typedSelected.every((p) => (p.activeVersion || "typed") === "typed");
    const nextVersion: "original" | "typed" = allTyped ? "original" : "typed";
    setIsEditBusy(true);
    try {
      for (const p of typedSelected) {
        await studyPagesService.setPageActiveVersion(p.id, nextVersion, userId);
      }
      await loadPages();
    } finally {
      setIsEditBusy(false);
    }
  };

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
      { typedBlocks: updatedBlocks, typedText: plain, activeVersion: "typed" },
      userId
    );
    await loadPages();
    onShowToast(isBn ? "আপডেট সেভ হয়েছে" : "Changes saved", "success");
  };

  const handleMakeTypedVersion = () => {
    setIsMenuOpen(false);
    if (pages.length === 0) return;
    if (!studyPagesService.hasAiConsent(userId)) {
      setIsConsentModalOpen(true);
      return;
    }
    const targetList =
      viewMode === "edit" && selectedPages.length > 0 ? selectedPages : pages;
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
    if (onNoteDeleted) {
      onNoteDeleted(note);
    }
  };

  // ── Part 9: E2EE Share Link (Consent -> AES-256-GCM -> Upload -> Native Share) ──
  const shareUrlViaNativeOrClipboard = async (title: string, shareUrl: string) => {
    const shareText = `${title}\n${shareUrl}`;
    if (isNative) {
      try {
        const { Share } = await import("@capacitor/share");
        await Share.share({
          title,
          text: shareText,
          url: shareUrl,
          dialogTitle: isBn ? "লিংক শেয়ার" : "Share link",
        });
        return;
      } catch {
        // Fall through to clipboard
      }
    } else if (typeof navigator !== "undefined" && typeof navigator.share === "function") {
      try {
        await navigator.share({ title, text: shareText, url: shareUrl });
        return;
      } catch {
        // Fall through to clipboard
      }
    }
    try {
      await navigator.clipboard.writeText(shareUrl);
      onShowToast(isBn ? "লিংক কপি হয়েছে" : "Link copied", "success");
    } catch {
      onShowToast(shareUrl, "info");
    }
  };

  const handleShareLinkMenuTap = () => {
    setIsMenuOpen(false);
    if (pages.length === 0) return;

    // Guests must log in first
    if (!user?.id) {
      onShowToast(
        isBn ? "লিংক শেয়ার করতে আগে লগইন করুন" : "Log in first to share a link",
        "info"
      );
      openAuth();
      return;
    }

    // If link already exists and hasn't expired, share it directly
    if (
      note.shareId &&
      note.shareUrl &&
      (!note.shareExpiresAt || new Date(note.shareExpiresAt).getTime() > Date.now())
    ) {
      void shareUrlViaNativeOrClipboard(note.title, note.shareUrl);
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

    setIsShareConsentOpen(true);
  };

  const handleConfirmCreateShareLink = async () => {
    setIsShareConsentOpen(false);
    setIsSharingLink(true);
    setShareProgressText(isBn ? "এনক্রিপ্ট হচ্ছে..." : "Encrypting pages...");
    try {
      const { data: sessionData } = await supabase.auth.getSession();
      const token = sessionData?.session?.access_token;
      if (!token) {
        onShowToast(isBn ? "আগে লগইন করুন" : "Please log in first", "error");
        openAuth();
        return;
      }

      const { encryptedBytes, fragmentKey, pageCount } = await buildEncryptedShareBundle({
        noteTitle: note.title,
        noteCreatedAt: note.createdAt,
        pages,
        onProgress: (c, t) =>
          setShareProgressText(
            isBn ? `এনক্রিপ্ট হচ্ছে (${c}/${t})...` : `Encrypting (${c}/${t})...`
          ),
      });

      setShareProgressText(isBn ? "আপলোড হচ্ছে..." : "Uploading...");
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
        throw new Error(body.error || (isBn ? "লিংক তৈরি করা যায়নি।" : "Could not create share link."));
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

      onShowToast(isBn ? "শেয়ার লিংক তৈরি হয়েছে" : "Share link ready", "success");
      await shareUrlViaNativeOrClipboard(note.title, shareUrl);
    } catch (err: unknown) {
      onShowToast(
        (err as Error)?.message || (isBn ? "লিংক তৈরি করা যায়নি।" : "Could not share link."),
        "error"
      );
    } finally {
      setIsSharingLink(false);
      setShareProgressText(null);
    }
  };

  const handleCopyShareLink = async () => {
    setIsMenuOpen(false);
    if (!note.shareUrl) return;
    try {
      await navigator.clipboard.writeText(note.shareUrl);
      onShowToast(isBn ? "লিংক কপি হয়েছে" : "Link copied", "success");
    } catch {
      onShowToast(note.shareUrl, "info");
    }
  };

  const handleStopSharing = async () => {
    setIsMenuOpen(false);
    if (!note.shareId) return;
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
      onShowToast(isBn ? "শেয়ার বন্ধ করা হয়েছে" : "Sharing stopped", "success");
    } catch {
      onShowToast(isBn ? "শেয়ার বন্ধ করা যায়নি।" : "Could not stop sharing.", "error");
    }
  };

  const hasActiveShare = Boolean(
    note.shareId &&
      note.shareUrl &&
      (!note.shareExpiresAt || new Date(note.shareExpiresAt).getTime() > Date.now())
  );

  const canMoveEarlier =
    selectedIds.length > 0 && pages.length > 1 && !selectedIds.includes(pages[0]?.id);
  const canMoveLater =
    selectedIds.length > 0 &&
    pages.length > 1 &&
    !selectedIds.includes(pages[pages.length - 1]?.id);
  const allSelectedScan =
    selectedPages.length > 0 && selectedPages.every((p) => p.displayMode === "scan");

  return (
    <div className="flex flex-col gap-3 pb-36">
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

      {/* ── PART 5 NOTE HEADER: Back arrow | Note name (tap to rename) | ⋮ menu ── */}
      <div className="flex items-center justify-between gap-2 pt-1">
        <div className="flex items-center gap-1.5 min-w-0 flex-1">
          <button
            type="button"
            onClick={onBack}
            aria-label={isBn ? "ফিরে যান" : "Back"}
            className="inline-flex items-center justify-center w-9 h-9 -ml-1.5 rounded-full text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)] hover:bg-black/5 dark:hover:bg-white/10 active:scale-95 transition-colors cursor-pointer shrink-0"
          >
            <ArrowLeft className="w-5 h-5" strokeWidth={2} />
          </button>

          <button
            type="button"
            onClick={() => {
              setRenameDraft(note.title);
              setIsRenameSheetOpen(true);
            }}
            className="min-w-0 text-left truncate text-lg font-bold text-foreground hover:opacity-80 cursor-pointer"
            title={isBn ? "নাম বদলাতে ট্যাপ করুন" : "Tap to rename"}
          >
            {note.title}
          </button>
        </div>

        {/* Three-dot "⋮" menu button */}
        <div className="relative shrink-0">
          <button
            type="button"
            onClick={() => setIsMenuOpen((v) => !v)}
            aria-label={isBn ? "মেনু" : "More options"}
            aria-expanded={isMenuOpen}
            className="inline-flex items-center justify-center w-9 h-9 -mr-1.5 rounded-full text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)] hover:bg-black/5 dark:hover:bg-white/10 active:scale-95 transition-colors cursor-pointer"
          >
            <MoreVertical className="w-5 h-5" />
          </button>
        </div>
      </div>

      {/* ── PART 5 THIN ROW: "Read | Edit" toggle (left) & "8 pages" count (right) ── */}
      <div className="flex items-center justify-between gap-3">
        <div
          role="tablist"
          aria-label={isBn ? "নোট মোড" : "Note mode"}
          className="inline-flex items-center h-[32px] rounded-[16px] p-[2px] bg-slate-200/80 dark:bg-white/[0.08]"
        >
          <button
            type="button"
            role="tab"
            aria-selected={viewMode === "read"}
            onClick={() => {
              setViewMode("read");
              setSelectedIds([]);
            }}
            className={`h-[28px] px-3 rounded-[14px] text-xs font-semibold transition-colors cursor-pointer ${
              viewMode === "read"
                ? "bg-[#223A5E] text-white dark:bg-blue-600 dark:text-white"
                : "text-muted-foreground hover:text-foreground"
            }`}
          >
            {isBn ? "পড়ুন" : "Read"}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={viewMode === "edit"}
            onClick={() => setViewMode("edit")}
            className={`h-[28px] px-3 rounded-[14px] text-xs font-semibold transition-colors cursor-pointer ${
              viewMode === "edit"
                ? "bg-[#223A5E] text-white dark:bg-blue-600 dark:text-white"
                : "text-muted-foreground hover:text-foreground"
            }`}
          >
            {isBn ? "এডিট" : "Edit"}
          </button>
        </div>

        <span className="text-xs font-medium text-muted-foreground tabular-nums">
          {isBn
            ? `${pages.length} পৃষ্ঠা`
            : `${pages.length} ${pages.length === 1 ? "page" : "pages"}`}
        </span>
      </div>

      {/* ── PDF CREATION / OCR / SHARE PROGRESS BAR ───────────────────────── */}
      {(pdfProgress || isConvertingOcr || isSharingLink) && (
        <div className="rounded-xl bg-slate-100 dark:bg-white/[0.06] px-3.5 py-2.5 space-y-1.5">
          <div className="flex items-center justify-between text-xs font-medium text-foreground">
            <span className="inline-flex items-center gap-2">
              <Loader2 className="w-3.5 h-3.5 animate-spin text-blue-500" />
              {pdfProgress
                ? isBn
                  ? `PDF তৈরি হচ্ছে (${pdfProgress.current}/${pdfProgress.total})...`
                  : `Creating PDF (${pdfProgress.current}/${pdfProgress.total})...`
                : isSharingLink
                ? shareProgressText || (isBn ? "লিংক তৈরি হচ্ছে..." : "Creating link...")
                : ocrProgressText || (isBn ? "কাজ চলছে..." : "Working...")}
            </span>
          </div>
          {pdfProgress && pdfProgress.total > 0 && (
            <div className="w-full h-1.5 rounded-full bg-slate-200 dark:bg-white/10 overflow-hidden">
              <div
                className="h-full bg-blue-600 transition-all duration-200"
                style={{
                  width: `${Math.min(100, Math.round((pdfProgress.current / pdfProgress.total) * 100))}%`,
                }}
              />
            </div>
          )}
        </div>
      )}

      {/* ── OCR ERROR BANNER WITH RETRY (Part 8 item 5) ───────────────────── */}
      {ocrErrorState && (
        <div className="rounded-xl bg-red-500/10 border border-red-500/25 px-3.5 py-2.5 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2 text-xs text-red-700 dark:text-red-300 min-w-0">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span className="truncate">{ocrErrorState.message}</span>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => void runOcrForPages(ocrErrorState.targetPages)}
              className="px-3 py-1 rounded-lg text-xs font-semibold bg-red-600 text-white hover:bg-red-500 cursor-pointer"
            >
              {isBn ? "আবার চেষ্টা" : "Retry"}
            </button>
            <button
              type="button"
              onClick={() => setOcrErrorState(null)}
              className="p-1 text-red-600/70 hover:text-red-600 cursor-pointer"
              aria-label="Dismiss"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}

      {/* ── PART 5 PAGE GRID: 2 per row, A4 ratio, 12px gap, "+" dashed last tile ── */}
      {loading ? (
        <div className="py-16 flex items-center justify-center text-muted-foreground">
          <Loader2 className="w-5 h-5 animate-spin text-blue-500" />
        </div>
      ) : (
        <div className="grid grid-cols-2 gap-3 pt-1">
          {pages.map((page, idx) => {
            const media = thumbMap.get(page.id);
            const isSelected = selectedIds.includes(page.id);
            const pageBlocks =
              page.typedBlocks && page.typedBlocks.length > 0
                ? page.typedBlocks
                : page.typedText?.trim()
                ? legacyTextToTypedBlocks(page.typedText)
                : [];
            const hasTyped = pageBlocks.length > 0;
            const showTypedThumb = hasTyped && (page.activeVersion || "typed") === "typed";

            return (
              <button
                key={page.id}
                type="button"
                onClick={() => {
                  if (viewMode === "edit") {
                    toggleSelectPage(page.id);
                  } else {
                    setReaderIndex(idx);
                  }
                }}
                className={`relative aspect-[210/297] w-full rounded-xl overflow-hidden bg-white dark:bg-[#111827] border transition-all cursor-pointer active:scale-[0.98] text-left ${
                  viewMode === "edit" && isSelected
                    ? "border-blue-500 ring-2 ring-blue-500/40"
                    : "border-slate-200/80 dark:border-white/10"
                }`}
              >
                {showTypedThumb ? (
                  <TypedPageSheet blocks={pageBlocks} lang={lang} variant="thumbnail" />
                ) : (
                  media && (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={media.url}
                      alt={isBn ? `পৃষ্ঠা ${idx + 1}` : `Page ${idx + 1}`}
                      loading="lazy"
                      className="w-full h-full object-cover"
                      style={{
                        transform: media.rotation ? `rotate(${media.rotation}deg)` : undefined,
                      }}
                    />
                  )
                )}

                {/* Small "Typed" chip when page has a typed version (Part 8 item 8) */}
                {hasTyped && (
                  <span className="absolute top-2 left-2 px-1.5 py-0.5 rounded-md bg-blue-600/90 text-white text-[10px] font-semibold leading-none">
                    {isBn ? "টাইপড" : "Typed"}
                  </span>
                )}

                {/* Bottom-left page number badge over soft dark scrim (no date on thumbnails!) */}
                <span className="absolute bottom-2 left-2 px-1.5 py-0.5 rounded-md bg-black/60 text-white text-[11px] font-semibold leading-none tabular-nums">
                  {idx + 1}
                </span>

                {/* Edit-mode selection indicator (top-right) */}
                {viewMode === "edit" && (
                  <span
                    className={`absolute top-2 right-2 w-6 h-6 rounded-full flex items-center justify-center border transition-colors ${
                      isSelected
                        ? "bg-blue-600 border-blue-600 text-white"
                        : "bg-black/35 border-white/70 text-transparent"
                    }`}
                  >
                    <Check className="w-3.5 h-3.5" strokeWidth={3} />
                  </span>
                )}
              </button>
            );
          })}

          {/* Last tile: dashed "+" tile to add a page (no floating "+" needed) */}
          <button
            type="button"
            onClick={openAddSheet}
            aria-label={isBn ? "পৃষ্ঠা যোগ করুন" : "Add page"}
            className="aspect-[210/297] w-full rounded-xl border-2 border-dashed border-slate-300 dark:border-white/15 hover:border-blue-500/60 hover:bg-blue-500/[0.04] flex flex-col items-center justify-center gap-1.5 text-muted-foreground hover:text-blue-600 dark:hover:text-blue-400 transition-colors cursor-pointer active:scale-[0.98]"
          >
            <Plus className="w-6 h-6" strokeWidth={2} />
            <span className="text-xs font-medium">
              {isBn ? "পৃষ্ঠা যোগ" : "Add page"}
            </span>
          </button>
        </div>
      )}

      {/* ── PART 5 EDIT MODE COMPACT BOTTOM TOOLBAR (above BottomNav, never overlapping) ── */}
      {viewMode === "edit" &&
        selectedIds.length > 0 &&
        typeof document !== "undefined" &&
        createPortal(
          <div className="fixed left-3 right-3 sm:left-1/2 sm:-translate-x-1/2 sm:w-auto bottom-[calc(5.75rem+var(--safe-area-bottom,env(safe-area-inset-bottom,0px)))] md:bottom-6 z-[9997] flex items-center justify-between sm:justify-center gap-1 px-2 py-1.5 rounded-2xl bg-white/95 dark:bg-[#111827]/95 backdrop-blur-md border border-slate-200 dark:border-white/15 shadow-lg">
            {/* Crop (single page) */}
            <button
              type="button"
              disabled={selectedPages.length !== 1 || isEditBusy}
              onClick={handleOpenCropModal}
              className="flex flex-col items-center justify-center gap-0.5 px-2.5 py-1.5 rounded-xl text-[10px] font-medium text-foreground hover:bg-black/5 dark:hover:bg-white/10 disabled:opacity-35 cursor-pointer"
            >
              <Crop className="w-4 h-4" />
              <span>{isBn ? "ক্রপ" : "Crop"}</span>
            </button>

            {/* Rotate */}
            <button
              type="button"
              disabled={isEditBusy}
              onClick={handleEditRotate}
              className="flex flex-col items-center justify-center gap-0.5 px-2.5 py-1.5 rounded-xl text-[10px] font-medium text-foreground hover:bg-black/5 dark:hover:bg-white/10 disabled:opacity-35 cursor-pointer"
            >
              <RotateCw className="w-4 h-4" />
              <span>{isBn ? "ঘোরান" : "Rotate"}</span>
            </button>

            {/* Move earlier */}
            <button
              type="button"
              disabled={!canMoveEarlier || isEditBusy}
              onClick={() => handleEditMove(-1)}
              className="flex flex-col items-center justify-center gap-0.5 px-2 py-1.5 rounded-xl text-[10px] font-medium text-foreground hover:bg-black/5 dark:hover:bg-white/10 disabled:opacity-35 cursor-pointer"
            >
              <ChevronLeft className="w-4 h-4" />
              <span>{isBn ? "আগে" : "Earlier"}</span>
            </button>

            {/* Move later */}
            <button
              type="button"
              disabled={!canMoveLater || isEditBusy}
              onClick={() => handleEditMove(1)}
              className="flex flex-col items-center justify-center gap-0.5 px-2 py-1.5 rounded-xl text-[10px] font-medium text-foreground hover:bg-black/5 dark:hover:bg-white/10 disabled:opacity-35 cursor-pointer"
            >
              <ChevronRight className="w-4 h-4" />
              <span>{isBn ? "পরে" : "Later"}</span>
            </button>

            {/* Original / Scan switch */}
            <button
              type="button"
              disabled={isEditBusy}
              onClick={handleEditToggleScanOriginal}
              className="flex flex-col items-center justify-center gap-0.5 px-2 py-1.5 rounded-xl text-[10px] font-medium text-blue-600 dark:text-blue-400 hover:bg-blue-500/10 disabled:opacity-35 cursor-pointer"
            >
              <ScanLine className="w-4 h-4" />
              <span>
                {allSelectedScan
                  ? isBn ? "আসল" : "Original"
                  : isBn ? "স্ক্যান" : "Scan"}
              </span>
            </button>

            {/* Part 8: Original | Typed switch + Edit text when selected page has a typed version */}
            {selectedPages.some(
              (p) => (p.typedBlocks && p.typedBlocks.length > 0) || Boolean(p.typedText?.trim())
            ) && (
              <button
                type="button"
                disabled={isEditBusy}
                onClick={handleToggleTypedVersionInEdit}
                className="flex flex-col items-center justify-center gap-0.5 px-2 py-1.5 rounded-xl text-[10px] font-medium text-indigo-600 dark:text-indigo-400 hover:bg-indigo-500/10 disabled:opacity-35 cursor-pointer"
              >
                <Sparkles className="w-4 h-4" />
                <span>
                  {selectedPages.every((p) => (p.activeVersion || "typed") === "typed")
                    ? isBn ? "আসল" : "Original"
                    : isBn ? "টাইপড" : "Typed"}
                </span>
              </button>
            )}

            {selectedPages.length === 1 &&
              ((selectedPages[0].typedBlocks && selectedPages[0].typedBlocks.length > 0) ||
                Boolean(selectedPages[0].typedText?.trim())) && (
                <button
                  type="button"
                  disabled={isEditBusy}
                  onClick={() => setEditingTypedPage(selectedPages[0])}
                  className="flex flex-col items-center justify-center gap-0.5 px-2 py-1.5 rounded-xl text-[10px] font-medium text-foreground hover:bg-black/5 dark:hover:bg-white/10 disabled:opacity-35 cursor-pointer"
                >
                  <Pencil className="w-4 h-4" />
                  <span>{isBn ? "টেক্সট" : "Edit text"}</span>
                </button>
              )}

            {/* Delete */}
            <button
              type="button"
              disabled={isEditBusy}
              onClick={handleEditDelete}
              className="flex flex-col items-center justify-center gap-0.5 px-2.5 py-1.5 rounded-xl text-[10px] font-medium text-red-600 dark:text-red-400 hover:bg-red-500/10 disabled:opacity-35 cursor-pointer"
            >
              <Trash2 className="w-4 h-4" />
              <span>{isBn ? "মুছুন" : "Delete"}</span>
            </button>
          </div>,
          document.body
        )}

      {/* ── PART 7 THREE-DOT "⋮" MENU SHEET (Hidden items when not applicable) ── */}
      {isMenuOpen &&
        typeof document !== "undefined" &&
        createPortal(
          <div
            className="fixed inset-0 z-[10000] flex items-end sm:items-center justify-center bg-black/50 backdrop-blur-xs"
            style={{ paddingTop: "var(--page-safe-top)" }}
            onClick={() => setIsMenuOpen(false)}
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="w-full sm:max-w-xs rounded-t-3xl sm:rounded-3xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#111827] p-3 pb-[max(1.25rem,var(--safe-area-bottom,env(safe-area-inset-bottom,0px)))] space-y-0.5"
            >
              {/* 1. Add page */}
              <button
                type="button"
                onClick={() => {
                  setIsMenuOpen(false);
                  openAddSheet();
                }}
                className="w-full flex items-center gap-3 px-3.5 py-3 rounded-xl text-sm font-medium text-foreground hover:bg-black/5 dark:hover:bg-white/5 cursor-pointer"
              >
                <Plus className="w-4 h-4 text-muted-foreground" />
                <span>{isBn ? "পৃষ্ঠা যোগ করুন" : "Add page"}</span>
              </button>

              {/* 2. Create PDF (hidden if 0 pages) */}
              {pages.length > 0 && (
                <button
                  type="button"
                  onClick={handleCreatePdf}
                  className="w-full flex items-center gap-3 px-3.5 py-3 rounded-xl text-sm font-medium text-foreground hover:bg-black/5 dark:hover:bg-white/5 cursor-pointer"
                >
                  <FileText className="w-4 h-4 text-muted-foreground" />
                  <span>
                    {viewMode === "edit" && selectedIds.length > 0
                      ? isBn
                        ? `PDF বানান (${selectedIds.length} পৃষ্ঠা)`
                        : `Create PDF (${selectedIds.length} selected)`
                      : isBn
                      ? "PDF বানান"
                      : "Create PDF"}
                  </span>
                </button>
              )}

              {/* 3. Share PDF (ONLY shown after a PDF exists) */}
              {generatedPdf && (
                <button
                  type="button"
                  onClick={() => handleSharePdf()}
                  className="w-full flex items-center gap-3 px-3.5 py-3 rounded-xl text-sm font-medium text-foreground hover:bg-black/5 dark:hover:bg-white/5 cursor-pointer"
                >
                  <Share2 className="w-4 h-4 text-blue-500" />
                  <span>{isBn ? "PDF শেয়ার করুন" : "Share PDF"}</span>
                </button>
              )}

              {/* 4. Download PDF (ONLY shown after a PDF exists) */}
              {generatedPdf && (
                <button
                  type="button"
                  onClick={() => handleDownloadPdf()}
                  className="w-full flex items-center gap-3 px-3.5 py-3 rounded-xl text-sm font-medium text-foreground hover:bg-black/5 dark:hover:bg-white/5 cursor-pointer"
                >
                  <Download className="w-4 h-4 text-blue-500" />
                  <span>{isBn ? "PDF ডাউনলোড করুন" : "Download PDF"}</span>
                </button>
              )}

              {/* 5. Make typed version (AI) (hidden if 0 pages) */}
              {pages.length > 0 && (
                <button
                  type="button"
                  onClick={handleMakeTypedVersion}
                  className="w-full flex items-center gap-3 px-3.5 py-3 rounded-xl text-sm font-medium text-foreground hover:bg-black/5 dark:hover:bg-white/5 cursor-pointer"
                >
                  <Sparkles className="w-4 h-4 text-muted-foreground" />
                  <span>{isBn ? "টাইপ করা কপি বানান" : "Make typed version (AI)"}</span>
                </button>
              )}

              {/* 6. Share link + Copy link + Stop sharing (Part 9, hidden if 0 pages) */}
              {pages.length > 0 && (
                <button
                  type="button"
                  onClick={handleShareLinkMenuTap}
                  className="w-full flex items-center gap-3 px-3.5 py-3 rounded-xl text-sm font-medium text-foreground hover:bg-black/5 dark:hover:bg-white/5 cursor-pointer"
                >
                  <Link2 className="w-4 h-4 text-muted-foreground" />
                  <span>{isBn ? "লিংক শেয়ার" : "Share link"}</span>
                </button>
              )}

              {hasActiveShare && (
                <>
                  <button
                    type="button"
                    onClick={handleCopyShareLink}
                    className="w-full flex items-center gap-3 px-3.5 py-3 rounded-xl text-sm font-medium text-foreground hover:bg-black/5 dark:hover:bg-white/5 cursor-pointer"
                  >
                    <Copy className="w-4 h-4 text-blue-500" />
                    <span>{isBn ? "লিংক কপি করুন" : "Copy link"}</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleStopSharing}
                    className="w-full flex items-center gap-3 px-3.5 py-3 rounded-xl text-sm font-medium text-amber-600 dark:text-amber-400 hover:bg-amber-500/10 cursor-pointer"
                  >
                    <Link2Off className="w-4 h-4" />
                    <span>{isBn ? "শেয়ার বন্ধ করুন" : "Stop sharing"}</span>
                  </button>
                </>
              )}

              <div className="my-1 border-t border-slate-200/70 dark:border-white/[0.08]" />

              {/* 7. Rename note */}
              <button
                type="button"
                onClick={() => {
                  setIsMenuOpen(false);
                  setRenameDraft(note.title);
                  setIsRenameSheetOpen(true);
                }}
                className="w-full flex items-center gap-3 px-3.5 py-3 rounded-xl text-sm font-medium text-foreground hover:bg-black/5 dark:hover:bg-white/5 cursor-pointer"
              >
                <Pencil className="w-4 h-4 text-muted-foreground" />
                <span>{isBn ? "নাম পরিবর্তন" : "Rename note"}</span>
              </button>

              {/* 8. Delete note */}
              {onNoteDeleted && (
                <button
                  type="button"
                  onClick={handleDeleteNoteFromMenu}
                  className="w-full flex items-center gap-3 px-3.5 py-3 rounded-xl text-sm font-medium text-red-600 dark:text-red-400 hover:bg-red-500/10 cursor-pointer"
                >
                  <Trash2 className="w-4 h-4" />
                  <span>{isBn ? "নোট মুছুন" : "Delete note"}</span>
                </button>
              )}
            </div>
          </div>,
          document.body
        )}

      {/* ── PART 6 ADD PAGE BOTTOM SHEET: 3 big rows (Scan, Camera, Gallery) ── */}
      {isAddSheetOpen &&
        typeof document !== "undefined" &&
        createPortal(
          <div
            className="fixed inset-0 z-[10000] flex items-end sm:items-center justify-center bg-black/55 backdrop-blur-xs"
            style={{ paddingTop: "var(--page-safe-top)" }}
            onClick={() => setIsAddSheetOpen(false)}
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="w-full sm:max-w-sm rounded-t-3xl sm:rounded-3xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#111827] p-5 pb-[max(1.25rem,var(--safe-area-bottom,env(safe-area-inset-bottom,0px)))] space-y-2.5"
            >
              {scannerFallbackMsg && (
                <div className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/25 text-amber-800 dark:text-amber-200 text-xs flex items-start gap-2 mb-1">
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{scannerFallbackMsg}</span>
                </div>
              )}

              {/* Row 1: Scan */}
              <button
                type="button"
                onClick={handleScanAction}
                className="w-full h-14 px-4 rounded-2xl bg-slate-100/90 dark:bg-white/[0.06] hover:bg-slate-200/80 dark:hover:bg-white/[0.1] flex items-center gap-4 text-left transition-colors cursor-pointer"
              >
                <ScanLine className="w-5 h-5 text-blue-600 dark:text-blue-400 shrink-0" />
                <span className="text-base font-semibold text-foreground">
                  {isBn ? "স্ক্যান" : "Scan"}
                </span>
              </button>

              {/* Row 2: Camera */}
              <button
                type="button"
                onClick={handleCameraAction}
                className="w-full h-14 px-4 rounded-2xl bg-slate-100/90 dark:bg-white/[0.06] hover:bg-slate-200/80 dark:hover:bg-white/[0.1] flex items-center gap-4 text-left transition-colors cursor-pointer"
              >
                <Camera className="w-5 h-5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                <span className="text-base font-semibold text-foreground">
                  {isBn ? "ক্যামেরা" : "Camera"}
                </span>
              </button>

              {/* Row 3: Gallery */}
              <button
                type="button"
                onClick={handleGalleryAction}
                className="w-full h-14 px-4 rounded-2xl bg-slate-100/90 dark:bg-white/[0.06] hover:bg-slate-200/80 dark:hover:bg-white/[0.1] flex items-center gap-4 text-left transition-colors cursor-pointer"
              >
                <ImageIcon className="w-5 h-5 text-indigo-600 dark:text-indigo-400 shrink-0" />
                <span className="text-base font-semibold text-foreground">
                  {isBn ? "গ্যালারি" : "Gallery"}
                </span>
              </button>

              {/* One-time local-only note (only shown once on first use) */}
              {showFirstUseLocalHint && (
                <p className="text-[11px] text-muted-foreground text-center pt-1.5">
                  {isBn
                    ? "আপনার পৃষ্ঠাগুলো শুধু এই ডিভাইসেই সেভ থাকে।"
                    : "Pages are stored locally on this device only."}
                </p>
              )}
            </div>
          </div>,
          document.body
        )}

      {/* ── PART 6 CAPTURE REVIEW SCREEN (Scan | Original, Retake, Add) ───── */}
      {pendingCapture && (
        <CaptureReviewModal
          blobs={pendingCapture.blobs}
          lang={lang}
          isSaving={isSavingCapture}
          onRetake={handleRetakeCapture}
          onAdd={handleConfirmCapture}
          onCancel={() => setPendingCapture(null)}
        />
      )}

      {/* ── PART 5/8 FULLSCREEN READER (Swipe, Zoom, Original|Typed) ──────── */}
      {readerIndex !== null && pages.length > 0 && (
        <FullscreenPageReader
          pages={pages}
          initialIndex={readerIndex}
          lang={lang}
          onChangePageVersion={handleChangePageVersionFromReader}
          onClose={() => setReaderIndex(null)}
        />
      )}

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
              className="w-full sm:max-w-sm rounded-t-3xl sm:rounded-3xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#111827] p-5 pb-[max(1.25rem,var(--safe-area-bottom,env(safe-area-inset-bottom,0px)))] space-y-4"
            >
              <div className="flex items-center justify-between">
                <h3 className="text-base font-bold text-foreground">
                  {isBn ? "নাম পরিবর্তন" : "Rename note"}
                </h3>
                <button
                  type="button"
                  onClick={() => setIsRenameSheetOpen(false)}
                  className="p-1.5 rounded-full text-muted-foreground hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer"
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
                  className="px-4 py-2 rounded-xl text-xs font-semibold text-muted-foreground cursor-pointer"
                >
                  {isBn ? "বাতিল" : "Cancel"}
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 rounded-xl text-xs font-semibold bg-[#223A5E] hover:bg-[#2E4E7B] dark:bg-blue-600 dark:hover:bg-blue-500 text-white cursor-pointer"
                >
                  {isBn ? "সেভ করুন" : "Save"}
                </button>
              </div>
            </form>
          </div>,
          document.body
        )}

      {/* ── NON-DESTRUCTIVE CROP MODAL (Edit Mode) ────────────────────────── */}
      {cropTargetPage &&
        typeof document !== "undefined" &&
        createPortal(
          <div
            className="fixed inset-0 z-[10002] flex items-center justify-center p-4 bg-black/70 backdrop-blur-xs"
            style={{ paddingTop: "var(--page-safe-top)" }}
            onClick={() => setCropTargetPage(null)}
          >
            <div
              className="w-full max-w-md rounded-3xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#111827] p-5 space-y-4 max-h-[88vh] overflow-y-auto"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-bold text-foreground">
                  {isBn ? "পৃষ্ঠা ক্রপ করুন" : "Crop page"}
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
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={cropSourceUrl}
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
                  <span className="text-muted-foreground">{isBn ? "বাম" : "Left"}</span>
                  <input
                    type="range"
                    min={0}
                    max={0.75}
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
                  <span className="text-muted-foreground">{isBn ? "উপর" : "Top"}</span>
                  <input
                    type="range"
                    min={0}
                    max={0.75}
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
                    min={0.2}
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
                    min={0.2}
                    max={1 - cropBox.y}
                    step={0.02}
                    value={cropBox.height}
                    onChange={(e) => setCropBox((b) => ({ ...b, height: Number(e.target.value) }))}
                    className="w-full"
                  />
                </label>
              </div>

              <div className="flex items-center justify-between gap-2">
                {cropTargetPage.cropRect ? (
                  <button
                    type="button"
                    onClick={handleResetCrop}
                    className="px-3 py-2 rounded-xl text-xs font-semibold text-muted-foreground hover:text-foreground cursor-pointer"
                  >
                    {isBn ? "রিসেট" : "Reset"}
                  </button>
                ) : (
                  <span />
                )}
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setCropTargetPage(null)}
                    className="px-4 py-2 rounded-xl text-xs font-semibold text-muted-foreground cursor-pointer"
                  >
                    {isBn ? "বাতিল" : "Cancel"}
                  </button>
                  <button
                    type="button"
                    onClick={handleConfirmCrop}
                    className="px-4 py-2 rounded-xl text-xs font-bold bg-blue-600 text-white cursor-pointer"
                  >
                    {isBn ? "প্রয়োগ করুন" : "Apply"}
                  </button>
                </div>
              </div>
            </div>
          </div>,
          document.body
        )}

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
              className="w-full sm:max-w-sm rounded-t-3xl sm:rounded-3xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#111827] p-6 pb-[max(1.5rem,var(--safe-area-bottom,env(safe-area-inset-bottom,0px)))] space-y-4"
              onClick={(e) => e.stopPropagation()}
            >
              <p className="text-sm text-foreground leading-relaxed">
                {isBn
                  ? "টাইপড ভার্সন তৈরি করতে আপনার পৃষ্ঠার ছবি একটি AI সার্ভিসে পাঠানো হবে।"
                  : "Your page photo is sent to an AI service to make the typed version."}
              </p>
              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setIsConsentModalOpen(false)}
                  className="px-4 py-2 rounded-xl text-xs font-semibold text-muted-foreground hover:bg-black/5 dark:hover:bg-white/5 cursor-pointer"
                >
                  {isBn ? "বাতিল" : "Cancel"}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    studyPagesService.setAiConsent(userId);
                    setIsConsentModalOpen(false);
                    const targetList =
                      viewMode === "edit" && selectedPages.length > 0 ? selectedPages : pages;
                    void runOcrForPages(targetList);
                  }}
                  className="px-5 py-2 rounded-xl text-xs font-semibold bg-[#223A5E] hover:bg-[#2E4E7B] dark:bg-blue-600 dark:hover:bg-blue-500 text-white cursor-pointer"
                >
                  {isBn ? "অনুমতি দিন" : "Allow"}
                </button>
              </div>
            </div>
          </div>,
          document.body
        )}

      {/* ── PART 9 EXPLICIT CONSENT SHEET FOR ENCRYPTED SHARE LINK ────────── */}
      {isShareConsentOpen &&
        typeof document !== "undefined" &&
        createPortal(
          <div
            className="fixed inset-0 z-[10001] flex items-end sm:items-center justify-center bg-black/60 backdrop-blur-xs"
            style={{ paddingTop: "var(--page-safe-top)" }}
            onClick={() => setIsShareConsentOpen(false)}
          >
            <div
              className="w-full sm:max-w-sm rounded-t-3xl sm:rounded-3xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#111827] p-6 pb-[max(1.5rem,var(--safe-area-bottom,env(safe-area-inset-bottom,0px)))] space-y-4"
              onClick={(e) => e.stopPropagation()}
            >
              <p className="text-sm text-foreground leading-relaxed">
                {isBn
                  ? "লিংক হিসেবে শেয়ার করতে এই নোটের পৃষ্ঠাগুলো এনক্রিপ্ট করে আপলোড করা হবে। লিংক যার কাছে থাকবে সে শুধু পড়তে পারবে। আপনি যেকোনো সময় এটি বন্ধ করতে পারবেন।"
                  : "To share this note as a link, its pages will be uploaded in encrypted form. Anyone with the link can read it. You can turn it off anytime."}
              </p>
              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setIsShareConsentOpen(false)}
                  className="min-h-[44px] px-4 py-2 rounded-xl text-xs font-semibold text-muted-foreground hover:bg-black/5 dark:hover:bg-white/5 cursor-pointer"
                >
                  {isBn ? "বাতিল" : "Cancel"}
                </button>
                <button
                  type="button"
                  onClick={() => void handleConfirmCreateShareLink()}
                  className="min-h-[44px] px-5 py-2 rounded-xl text-xs font-semibold bg-[#223A5E] hover:bg-[#2E4E7B] dark:bg-blue-600 dark:hover:bg-blue-500 text-white cursor-pointer"
                >
                  {isBn ? "লিংক শেয়ার" : "Share link"}
                </button>
              </div>
            </div>
          </div>,
          document.body
        )}

      {/* ── PART 7 PDF READY TOAST WITH "Share" & "Download" ──────────────── */}
      {pdfReadyToast &&
        typeof document !== "undefined" &&
        createPortal(
          <div className="fixed left-4 right-4 sm:left-1/2 sm:-translate-x-1/2 sm:w-full sm:max-w-md bottom-[calc(5.75rem+var(--safe-area-bottom,env(safe-area-inset-bottom,0px)))] md:bottom-6 z-[9998] flex items-center justify-between gap-2 px-4 py-3 rounded-2xl bg-[#111827] text-white border border-white/10 shadow-lg">
            <div className="min-w-0">
              <p className="text-xs font-semibold truncate">
                {isBn ? "PDF তৈরি হয়েছে" : "PDF ready"}
              </p>
              <p className="text-[11px] text-slate-400">
                {pdfReadyToast.pageCount}{" "}
                {isBn ? "পৃষ্ঠা" : pdfReadyToast.pageCount === 1 ? "page" : "pages"} ·{" "}
                {formatPdfBytes(pdfReadyToast.sizeBytes)}
              </p>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => handleSharePdf(pdfReadyToast)}
                className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-white/10 hover:bg-white/20 text-white cursor-pointer"
              >
                {isBn ? "শেয়ার" : "Share"}
              </button>
              <button
                type="button"
                onClick={() => handleDownloadPdf(pdfReadyToast)}
                className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-blue-600 hover:bg-blue-500 text-white cursor-pointer"
              >
                {isBn ? "ডাউনলোড" : "Download"}
              </button>
            </div>
          </div>,
          document.body
        )}

      {/* ── PART 5 UNDO DELETE PAGES TOAST ────────────────────────────────── */}
      {undoDeletedPages &&
        undoDeletedPages.length > 0 &&
        typeof document !== "undefined" &&
        createPortal(
          <div className="fixed left-4 right-4 sm:left-1/2 sm:-translate-x-1/2 sm:w-full sm:max-w-sm bottom-[calc(5.75rem+var(--safe-area-bottom,env(safe-area-inset-bottom,0px)))] md:bottom-6 z-[9999] flex items-center justify-between gap-3 px-4 py-3 rounded-2xl bg-[#111827] text-white border border-white/10 shadow-lg">
            <span className="text-xs font-medium">
              {isBn
                ? `${undoDeletedPages.length}টি পৃষ্ঠা মুছে ফেলা হয়েছে`
                : `Deleted ${undoDeletedPages.length} ${
                    undoDeletedPages.length === 1 ? "page" : "pages"
                  }`}
            </span>
            <button
              type="button"
              onClick={handleUndoDeletePages}
              className="inline-flex items-center gap-1 text-xs font-bold text-blue-400 hover:text-blue-300 shrink-0 cursor-pointer"
            >
              <Undo2 className="w-3.5 h-3.5" />
              <span>{isBn ? "ফিরিয়ে আনুন" : "Undo"}</span>
            </button>
          </div>,
          document.body
        )}
    </div>
  );
}
