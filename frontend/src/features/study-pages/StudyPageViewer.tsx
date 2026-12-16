"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { motion } from "framer-motion";
import {
  AlertTriangle,
  ArrowLeft,
  Check,
  ChevronLeft,
  ChevronRight,
  Copy,
  Crop,
  Download,
  Image as ImageIcon,
  Link2,
  Link2Off,
  Loader2,
  MoreVertical,
  Pencil,
  Plus,
  RotateCw,
  ScanLine,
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
import { getEffectiveScanRotation } from "./scanEnhancer";
import CaptureReviewModal from "./CaptureReviewModal";
import CropPageModal from "./CropPageModal";
import FullscreenPageReader from "./FullscreenPageReader";
import TypedPageSheet from "./TypedPageSheet";
import TypedBlocksEditorModal from "./TypedBlocksEditorModal";
import { legacyTextToTypedBlocks } from "./typedPageRenderer";
import type {
  PageAnnotation,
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

  // Edit mode: full-screen interactive Crop modal
  const [cropTargetPage, setCropTargetPage] = useState<StudyPageRecord | null>(null);
  const [isEditBusy, setIsEditBusy] = useState(false);

  // Undo delete toast
  const [undoDeletedPages, setUndoDeletedPages] = useState<StudyPageRecord[] | null>(null);
  const undoTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // PDF download progress
  const [pdfProgress, setPdfProgress] = useState<{ current: number; total: number } | null>(null);

  // AI OCR
  const [isConsentModalOpen, setIsConsentModalOpen] = useState(false);
  const [pendingOcrTargets, setPendingOcrTargets] = useState<StudyPageRecord[] | null>(null);
  const [isConvertingOcr, setIsConvertingOcr] = useState(false);
  const [ocrProgressText, setOcrProgressText] = useState<string | null>(null);
  const [ocrErrorState, setOcrErrorState] = useState<{
    message: string;
    targetPages: StudyPageRecord[];
  } | null>(null);
  const [editingTypedPage, setEditingTypedPage] = useState<StudyPageRecord | null>(null);

  // Share Link state
  const [isShareConsentOpen, setIsShareConsentOpen] = useState(false);
  const [isSharingLink, setIsSharingLink] = useState(false);
  const [shareProgressText, setShareProgressText] = useState<string | null>(null);

  // Web file input (Gallery / Web scan fallback)
  const galleryInputRef = useRef<HTMLInputElement>(null);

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
  }, [loadPages]);

  useEffect(() => {
    setRenameDraft(note.title);
  }, [note.title]);

  useEffect(() => {
    setSelectedAiPageNum((prev) => Math.max(1, Math.min(Math.max(1, pages.length), prev)));
  }, [pages.length]);

  useEffect(() => {
    return () => {
      if (undoTimerRef.current) clearTimeout(undoTimerRef.current);
    };
  }, []);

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
    onBack: () => setIsAddSheetOpen(false),
  });

  useSubViewBack({
    active: isRenameSheetOpen,
    subViewName: "study-pages-rename-inline",
    page: "pdf",
    onBack: () => setIsRenameSheetOpen(false),
  });

  useSubViewBack({
    active: isDeleteNoteConfirmOpen,
    subViewName: "study-pages-delete-note-confirm",
    page: "pdf",
    onBack: () => setIsDeleteNoteConfirmOpen(false),
  });

  useSubViewBack({
    active: isConsentModalOpen,
    subViewName: "study-pages-consent",
    page: "pdf",
    onBack: () => setIsConsentModalOpen(false),
  });

  useSubViewBack({
    active: isShareConsentOpen,
    subViewName: "study-pages-share-consent",
    page: "pdf",
    onBack: () => setIsShareConsentOpen(false),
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

  const handleWebFileInput = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    e.target.value = "";
    if (files.length === 0) return;
    setPendingCapture({ blobs: files, source: "gallery" });
  };

  const handleConfirmCapture = async (
    displayMode: "scan" | "original",
    scanBlobs: Array<Blob | undefined>,
    options?: { convertToTyped?: boolean }
  ) => {
    if (!pendingCapture) return;
    setIsSavingCapture(true);
    try {
      const created = await studyPagesService.addPages(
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
      await loadPages();
      if (options?.convertToTyped && created.length > 0) {
        startOcrWithConsent(created);
      }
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
    else void handleGalleryAction();
  };

  // ── Edit Mode Actions ─────────────────────────────────────────────────────
  const toggleSelectPage = (pageId: string) => {
    setSelectedIds((prev) =>
      prev.includes(pageId) ? prev.filter((id) => id !== pageId) : [...prev, pageId]
    );
  };

  const selectedPages = useMemo(() => {
    const idSet = new Set(selectedIds);
    return pages.filter((p) => idSet.has(p.id));
  }, [pages, selectedIds]);

  // Instant 90-degree rotation: updates UI immediately and persists in background
  const handleEditRotate = () => {
    if (selectedIds.length === 0) return;
    const idSet = new Set(selectedIds);
    setPages((prev) =>
      prev.map((p) => {
        if (!idSet.has(p.id)) return p;
        const prevRot = (p.rotation || 0) as 0 | 90 | 180 | 270;
        const nextRot = ((prevRot + 90) % 360) as 0 | 90 | 180 | 270;
        return {
          ...p,
          rotation: nextRot,
          scanBlobRotation: p.scanBlob
            ? ((p.scanBlobRotation ?? prevRot) as 0 | 90 | 180 | 270)
            : undefined,
        };
      })
    );
    // Persist sequentially in background without blocking repeated taps
    void (async () => {
      for (const id of selectedIds) {
        await studyPagesService.rotatePage(id, userId);
      }
    })();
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
    } finally {
      setIsEditBusy(false);
    }
  };

  const handleEditToggleScanOriginal = async () => {
    if (selectedPages.length === 0 || isEditBusy) return;
    const allScan = selectedPages.every((p) => p.displayMode === "scan");
    const targetMode: "scan" | "original" = allScan ? "original" : "scan";

    setIsEditBusy(true);
    try {
      const updatedById = new Map<string, StudyPageRecord>();
      for (const p of selectedPages) {
        const res = await studyPagesService.setPageDisplayMode(p.id, targetMode, userId);
        if (res) updatedById.set(res.id, res);
      }
      setPages((prev) => prev.map((p) => updatedById.get(p.id) || p));
      onShowToast(
        targetMode === "scan"
          ? isBn ? "পরিষ্কার স্ক্যান মোডে বদলানো হয়েছে" : "Switched to Clean scan"
          : isBn ? "আসল ছবিতে বদলানো হয়েছে" : "Switched to Original",
        "info"
      );
    } finally {
      setIsEditBusy(false);
    }
  };

  const handleOpenCropModal = () => {
    if (selectedPages.length !== 1) return;
    setCropTargetPage(selectedPages[0]);
  };

  const handleConfirmCrop = async (nextCropBox: StudyDiagramBox) => {
    if (!cropTargetPage) return;
    setIsEditBusy(true);
    try {
      const updated = await studyPagesService.updatePageCrop(
        cropTargetPage.id,
        nextCropBox,
        userId
      );
      setCropTargetPage(null);
      if (updated) {
        setPages((prev) => prev.map((p) => (p.id === updated.id ? updated : p)));
      } else {
        await loadPages();
      }
    } finally {
      setIsEditBusy(false);
    }
  };

  const handleResetCrop = async () => {
    if (!cropTargetPage) return;
    setIsEditBusy(true);
    try {
      const updated = await studyPagesService.updatePageCrop(
        cropTargetPage.id,
        undefined,
        userId
      );
      setCropTargetPage(null);
      if (updated) {
        setPages((prev) => prev.map((p) => (p.id === updated.id ? updated : p)));
      } else {
        await loadPages();
      }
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
  };

  // ── Direct Download PDF (generates PDF on demand and downloads immediately) ─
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

    setPdfProgress({ current: 0, total: pages.length });
    try {
      const generated = await generateStudyPdf({
        noteTitle: note.title,
        pages,
        mode: hasActiveTyped ? "typed" : "images",
        lang,
        onProgress: (current, total) => setPdfProgress({ current, total }),
      });
      const res = await downloadGeneratedStudyPdf(generated, generated.suggestedFileName);
      if (generated.objectUrl) {
        setTimeout(() => URL.revokeObjectURL(generated.objectUrl!), 3000);
      }
      if (res.saved) {
        onShowToast(isBn ? "PDF ডাউনলোড হয়েছে" : "PDF downloaded", "success");
      } else if (res.error) {
        onShowToast(res.error, "error");
      }
    } catch {
      onShowToast(
        isBn ? "PDF তৈরি করা যায়নি। আবার চেষ্টা করুন।" : "Could not generate PDF.",
        "error"
      );
    } finally {
      setPdfProgress(null);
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

  const handleSaveAnnotationsFromReader = useCallback(
    async (pageId: string, annotations: PageAnnotation[]) => {
      setPages((prev) =>
        prev.map((p) => (p.id === pageId ? { ...p, annotations } : p))
      );
      await studyPagesService.savePageAnnotations(pageId, annotations, userId);
    },
    [userId]
  );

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
      {/* Hidden Web File Input (Gallery / Web scan fallback) */}
      <input
        ref={galleryInputRef}
        type="file"
        accept="image/*"
        multiple
        className="hidden"
        onChange={handleWebFileInput}
      />

      {/* ── NOTE HEADER: Back arrow | Note name | Anchored ⋮ menu aligned slightly higher ── */}
      <div className="flex items-center justify-between gap-2">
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

        {/* Three-dot "⋮" button + compact anchored popup (NOT a bottom sheet) */}
        <div ref={menuAnchorRef} className="relative shrink-0 -mt-1">
          <button
            type="button"
            onClick={() => {
              setIsMenuOpen((v) => !v);
              setIsAiScopeMenuOpen(false);
            }}
            aria-label={isBn ? "মেনু" : "More options"}
            aria-expanded={isMenuOpen}
            className="inline-flex items-center justify-center w-9 h-9 -mr-1 rounded-full text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white hover:bg-slate-200/70 dark:hover:bg-white/10 active:scale-95 transition-colors cursor-pointer"
          >
            <MoreVertical className="w-5 h-5" />
          </button>

          {/* Compact Anchored 3-Dot Popup Menu */}
          {isMenuOpen && (
            <div
              role="menu"
              className="absolute right-0 top-full mt-1 z-50 w-56 rounded-2xl border border-[var(--color-border)] bg-[var(--color-surface)] p-1.5 shadow-xl space-y-0.5"
            >
              {/* 1. Download PDF */}
              <button
                type="button"
                role="menuitem"
                disabled={pages.length === 0 || Boolean(pdfProgress)}
                onClick={handleDownloadPdfDirect}
                className="w-full flex items-center gap-2.5 px-3 py-2.5 rounded-xl text-xs font-medium text-foreground hover:bg-black/5 dark:hover:bg-white/[0.06] disabled:opacity-40 cursor-pointer"
              >
                <Download className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0" />
                <span>{isBn ? "PDF ডাউনলোড করুন" : "Download PDF"}</span>
              </button>

              {/* 2. Share link */}
              <button
                type="button"
                role="menuitem"
                disabled={pages.length === 0}
                onClick={handleShareLinkMenuTap}
                className="w-full flex items-center gap-2.5 px-3 py-2.5 rounded-xl text-xs font-medium text-foreground hover:bg-black/5 dark:hover:bg-white/[0.06] disabled:opacity-40 cursor-pointer"
              >
                <Link2 className="w-4 h-4 text-muted-foreground shrink-0" />
                <span>{isBn ? "লিংক শেয়ার" : "Share link"}</span>
              </button>

              {hasActiveShare && (
                <>
                  <button
                    type="button"
                    role="menuitem"
                    onClick={handleCopyShareLink}
                    className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-xs font-medium text-blue-600 dark:text-blue-400 hover:bg-blue-500/10 cursor-pointer"
                  >
                    <Copy className="w-3.5 h-3.5 shrink-0" />
                    <span>{isBn ? "লিংক কপি করুন" : "Copy link"}</span>
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    onClick={handleStopSharing}
                    className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-xs font-medium text-amber-600 dark:text-amber-400 hover:bg-amber-500/10 cursor-pointer"
                  >
                    <Link2Off className="w-3.5 h-3.5 shrink-0" />
                    <span>{isBn ? "শেয়ার বন্ধ করুন" : "Stop sharing"}</span>
                  </button>
                </>
              )}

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
                className="w-full flex items-center gap-2.5 px-3 py-2.5 rounded-xl text-xs font-medium text-foreground hover:bg-black/5 dark:hover:bg-white/[0.06] cursor-pointer"
              >
                <Pencil className="w-4 h-4 text-muted-foreground shrink-0" />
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
                    ? "bg-blue-500/10 text-blue-600 dark:text-blue-400"
                    : "text-foreground hover:bg-black/5 dark:hover:bg-white/[0.06]"
                }`}
              >
                <span className="inline-flex items-center gap-2.5">
                  <Sparkles className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0" />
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
                  className="w-full flex items-center gap-2.5 px-3 py-2.5 rounded-xl text-xs font-semibold text-red-600 dark:text-red-400 hover:bg-red-500/10 cursor-pointer"
                >
                  <Trash2 className="w-4 h-4 shrink-0" />
                  <span>{isBn ? "নোট মুছুন" : "Delete note"}</span>
                </button>
              )}
            </div>
          )}

          {/* Secondary Compact Popup next to 3-dot menu: "This page only" vs "All pages" */}
          {isMenuOpen && isAiScopeMenuOpen && pages.length > 0 && (
            <div
              role="dialog"
              aria-label={isBn ? "কোন পৃষ্ঠা রূপান্তর করবেন?" : "Choose pages to convert"}
              className="absolute right-0 sm:right-[14.5rem] top-[calc(100%+12.5rem)] sm:top-[calc(100%+6.5rem)] z-50 w-56 rounded-2xl border border-[var(--color-border)] bg-[var(--color-surface)] p-2.5 shadow-xl space-y-2"
            >
              <p className="text-[11px] font-semibold text-muted-foreground px-1">
                {isBn ? "AI টাইপড ভার্সন" : "Make typed version (AI)"}
              </p>

              {/* Option 1: This page only (with page number selector) */}
              <div className="p-2 rounded-xl bg-slate-100/80 dark:bg-white/[0.05] space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-medium text-foreground">
                    {isBn ? "শুধু এই পৃষ্ঠা" : "This page only"}
                  </span>
                  <select
                    aria-label={isBn ? "পৃষ্ঠা নম্বর" : "Page number"}
                    value={selectedAiPageNum}
                    onChange={(e) => setSelectedAiPageNum(Number(e.target.value))}
                    className="h-7 px-2 rounded-lg text-xs font-semibold bg-[var(--color-surface)] border border-[var(--color-border)] text-foreground outline-none cursor-pointer"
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
                  className="w-full h-8 rounded-lg text-xs font-semibold bg-[#223A5E] hover:bg-[#2E4E7B] dark:bg-blue-600 dark:hover:bg-blue-500 text-white cursor-pointer"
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
                className="w-full h-9 px-3 rounded-xl text-xs font-semibold border border-[var(--color-border)] bg-[var(--color-surface)] hover:bg-black/5 dark:hover:bg-white/[0.06] text-foreground flex items-center justify-between cursor-pointer"
              >
                <span>{isBn ? "সব পৃষ্ঠা" : "All pages"}</span>
                <span className="text-[11px] text-muted-foreground tabular-nums">
                  {pages.length}
                </span>
              </button>
            </div>
          )}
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
                : "text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white"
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
                : "text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white"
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
              <motion.button
                key={page.id}
                layout
                transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
                type="button"
                onClick={() => {
                  if (viewMode === "edit") {
                    toggleSelectPage(page.id);
                  } else {
                    setReaderIndex(idx);
                  }
                }}
                className={`relative aspect-[210/297] w-full rounded-[16px] overflow-hidden bg-white dark:bg-[#111827] border transition-colors cursor-pointer active:scale-[0.985] text-left ${
                  viewMode === "edit" && isSelected
                    ? "border-blue-500 ring-2 ring-blue-500/40"
                    : "border-[var(--color-border)]"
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
                      className="w-full h-full object-cover transition-transform duration-150"
                      style={{
                        transform: media.rotation ? `rotate(${media.rotation}deg)` : undefined,
                      }}
                    />
                  )
                )}

                {/* Round, neat, theme-aware page number badge (no "Typed" badge) */}
                <span className="absolute bottom-2 left-2 w-6 h-6 rounded-full bg-[#223A5E]/90 dark:bg-slate-900/85 text-white border border-white/25 dark:border-white/15 text-[11px] font-semibold leading-none tabular-nums flex items-center justify-center shadow-xs">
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
              </motion.button>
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

            {/* Rotate (instant) */}
            <button
              type="button"
              onClick={handleEditRotate}
              className="flex flex-col items-center justify-center gap-0.5 min-w-[46px] px-2.5 py-1.5 rounded-xl text-[10px] font-medium text-foreground hover:bg-black/5 dark:hover:bg-white/10 active:scale-95 transition-transform cursor-pointer"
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

      {/* ── ADD PAGE COMPACT SHEET: 2 stacked square-ish cards (Scan & Gallery only) ── */}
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
              className="w-full sm:max-w-[300px] rounded-t-[24px] sm:rounded-[24px] border border-[var(--color-border)] bg-[var(--color-surface)] p-5 pb-[max(1.25rem,var(--safe-area-bottom,env(safe-area-inset-bottom,0px)))] space-y-3"
            >
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-bold text-foreground">
                  {isBn ? "পৃষ্ঠা যোগ করুন" : "Add page"}
                </h3>
                <button
                  type="button"
                  onClick={() => setIsAddSheetOpen(false)}
                  className="p-1.5 rounded-full text-muted-foreground hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer"
                  aria-label="Close"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {scannerFallbackMsg && (
                <div className="p-2.5 rounded-xl bg-amber-500/10 border border-amber-500/25 text-amber-800 dark:text-amber-200 text-xs flex items-start gap-2">
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{scannerFallbackMsg}</span>
                </div>
              )}

              {/* Two stacked square-ish cards with softly rounded corners (16px radius) */}
              <div className="flex flex-col items-center gap-3 pt-1">
                <button
                  type="button"
                  onClick={handleScanAction}
                  className="w-44 h-28 rounded-[16px] border border-[var(--color-border)] bg-slate-50/90 dark:bg-white/[0.04] hover:border-blue-500/50 hover:bg-blue-500/[0.05] flex flex-col items-center justify-center gap-2 transition-colors active:scale-[0.98] cursor-pointer"
                >
                  <div className="w-10 h-10 rounded-xl bg-blue-500/10 text-blue-600 dark:text-blue-400 flex items-center justify-center">
                    <ScanLine className="w-5 h-5" strokeWidth={2} />
                  </div>
                  <span className="text-sm font-semibold text-foreground">
                    {isBn ? "স্ক্যান" : "Scan"}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={handleGalleryAction}
                  className="w-44 h-28 rounded-[16px] border border-[var(--color-border)] bg-slate-50/90 dark:bg-white/[0.04] hover:border-blue-500/50 hover:bg-blue-500/[0.05] flex flex-col items-center justify-center gap-2 transition-colors active:scale-[0.98] cursor-pointer"
                >
                  <div className="w-10 h-10 rounded-xl bg-indigo-500/10 text-indigo-600 dark:text-indigo-400 flex items-center justify-center">
                    <ImageIcon className="w-5 h-5" strokeWidth={2} />
                  </div>
                  <span className="text-sm font-semibold text-foreground">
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

      {/* ── FULLSCREEN BOOK-LIKE READER (Swipe, Zoom, Original|Typed, Annotations) ── */}
      {readerIndex !== null && pages.length > 0 && (
        <FullscreenPageReader
          pages={pages}
          initialIndex={readerIndex}
          lang={lang}
          onChangePageVersion={handleChangePageVersionFromReader}
          onSaveAnnotations={handleSaveAnnotationsFromReader}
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

      {/* ── FULL-SCREEN INTERACTIVE CROP MODAL (No Sliders) ────────────────── */}
      {cropTargetPage && cropSourceUrl && (
        <CropPageModal
          imageUrl={cropSourceUrl}
          rotation={cropTargetPage.rotation || 0}
          initialCrop={cropTargetPage.cropRect}
          lang={lang}
          isBusy={isEditBusy}
          onApply={handleConfirmCrop}
          onReset={handleResetCrop}
          onCancel={() => setCropTargetPage(null)}
        />
      )}

      {/* ── DELETE NOTE CONFIRMATION DIALOG ────────────────────────────────── */}
      {isDeleteNoteConfirmOpen &&
        typeof document !== "undefined" &&
        createPortal(
          <div
            className="fixed inset-0 z-[10001] flex items-end sm:items-center justify-center bg-black/55 backdrop-blur-xs"
            style={{ paddingTop: "var(--page-safe-top)" }}
            onClick={() => setIsDeleteNoteConfirmOpen(false)}
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="w-full sm:max-w-sm rounded-t-[24px] sm:rounded-[24px] border border-[var(--color-border)] bg-[var(--color-surface)] p-5 pb-[max(1.25rem,var(--safe-area-bottom,env(safe-area-inset-bottom,0px)))] space-y-4"
            >
              <div className="space-y-1.5">
                <h3 className="text-base font-bold text-foreground">
                  {isBn ? "নোট মুছবেন?" : "Delete note?"}
                </h3>
                <p className="text-xs text-muted-foreground leading-relaxed">
                  {isBn
                    ? `"${note.title}" এবং এর সব পৃষ্ঠা মুছে যাবে।`
                    : `"${note.title}" and all its pages will be removed.`}
                </p>
              </div>
              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setIsDeleteNoteConfirmOpen(false)}
                  className="px-4 py-2 rounded-xl text-xs font-semibold text-muted-foreground hover:bg-black/5 dark:hover:bg-white/5 cursor-pointer"
                >
                  {isBn ? "বাতিল" : "Cancel"}
                </button>
                <button
                  type="button"
                  onClick={handleConfirmDeleteNote}
                  className="px-4 py-2 rounded-xl text-xs font-semibold bg-red-600 hover:bg-red-500 text-white cursor-pointer"
                >
                  {isBn ? "মুছুন" : "Delete"}
                </button>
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
                    const targets = pendingOcrTargets && pendingOcrTargets.length > 0 ? pendingOcrTargets : pages;
                    setPendingOcrTargets(null);
                    void runOcrForPages(targets);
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

      {/* ── UNDO DELETE PAGES TOAST ────────────────────────────────────────── */}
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
