"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  ArrowDownAZ,
  Clock,
  FileText,
  Loader2,
  Plus,
  Search,
  SlidersHorizontal,
  Trash2,
  Undo2,
  X,
} from "lucide-react";
import { useAppContext } from "../../context/AppContext";
import { useAuth } from "../../context/AuthContext";
import { useSubViewBack } from "../../hooks/useSubViewBack";
import { PdfNavIcon } from "../icons/PdfNavIcon";
import GlassSearch, { type GlassSearchSuggestion } from "../ui/GlassSearch";
import { matchesSearchQuery } from "../../lib/search/searchMatch";
import { studyPagesService } from "../../features/study-pages/studyPagesService";
import { getEffectiveScanRotation } from "../../features/study-pages/scanEnhancer";
import AnimatedOverflowMenu from "../../features/study-pages/AnimatedOverflowMenu";
import StudyPageViewer from "../../features/study-pages/StudyPageViewer";
import TypedPageSheet from "../../features/study-pages/TypedPageSheet";
import { legacyTextToTypedBlocks } from "../../features/study-pages/typedPageRenderer";
import type { StudyNoteRecord, StudyPageRecord } from "../../features/study-pages/types";

const STANDALONE_PDF_FOLDER_ID = "pdf_root";

function formatShortDate(iso: string, lang: "en" | "bn"): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleDateString(lang === "bn" ? "bn-BD" : "en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
}

export default function PdfHubPage() {
  const { state, showToast, setSubViewActive } = useAppContext();
  const { user } = useAuth();
  const lang: "en" | "bn" = state.lang === "bn" ? "bn" : "en";
  const isBn = lang === "bn";
  const userId = user?.id ?? null;

  const [notes, setNotes] = useState<StudyNoteRecord[]>([]);
  const [pageCounts, setPageCounts] = useState<Record<string, number>>({});
  const [firstPages, setFirstPages] = useState<Record<string, StudyPageRecord>>({});
  const [loading, setLoading] = useState(true);
  const [activeNote, setActiveNote] = useState<StudyNoteRecord | null>(null);
  const [sortBy, setSortBy] = useState<"recent" | "title">("recent");
  const [searchQuery, setSearchQuery] = useState("");

  // Anchored top-right 3-dot menu
  const [isHeaderMenuOpen, setIsHeaderMenuOpen] = useState(false);
  const headerMenuRef = useRef<HTMLDivElement>(null);

  // Create new document dialog
  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [newTitle, setNewTitle] = useState("");

  // Delete confirmation dialog
  const [deleteConfirmNote, setDeleteConfirmNote] = useState<StudyNoteRecord | null>(null);

  // Undo toast for note deletion
  const [undoSnapshot, setUndoSnapshot] = useState<{
    note: StudyNoteRecord;
    pages: StudyPageRecord[];
  } | null>(null);
  const undoTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const loadDocuments = useCallback(async () => {
    setLoading(true);
    try {
      const [list, summaries] = await Promise.all([
        studyPagesService.listAllNotes(userId),
        studyPagesService.listAllNoteSummaries(userId),
      ]);
      setNotes(list);
      setPageCounts(summaries.counts);
      setFirstPages(summaries.firstPages);
    } finally {
      setLoading(false);
    }
  }, [userId]);

  useEffect(() => {
    loadDocuments();
  }, [loadDocuments]);

  // Hide MobileHeader when inside an opened document so there is no double header
  useEffect(() => {
    setSubViewActive(Boolean(activeNote));
    return () => setSubViewActive(false);
  }, [activeNote, setSubViewActive]);

  useEffect(() => {
    return () => {
      if (undoTimerRef.current) clearTimeout(undoTimerRef.current);
    };
  }, []);

  // Close anchored 3-dot menu on outside click or Escape
  useEffect(() => {
    if (!isHeaderMenuOpen) return;
    const onDown = (e: MouseEvent) => {
      if (headerMenuRef.current && !headerMenuRef.current.contains(e.target as Node)) {
        setIsHeaderMenuOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setIsHeaderMenuOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    window.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      window.removeEventListener("keydown", onKey);
    };
  }, [isHeaderMenuOpen]);

  const handleCloseNote = useCallback(() => {
    setActiveNote(null);
    loadDocuments();
  }, [loadDocuments]);

  // LIFO Back Navigation
  const { triggerBack: triggerNoteBack } = useSubViewBack({
    active: Boolean(activeNote),
    subViewName: "pdf-document-view",
    page: "pdf",
    hash: activeNote ? `#pdf/doc/${activeNote.id}` : "#pdf",
    onBack: handleCloseNote,
  });

  useSubViewBack({
    active: isCreateOpen,
    subViewName: "pdf-create-doc",
    page: "pdf",
    onBack: () => setIsCreateOpen(false),
  });

  useSubViewBack({
    active: Boolean(deleteConfirmNote),
    subViewName: "pdf-delete-confirm",
    page: "pdf",
    onBack: () => setDeleteConfirmNote(null),
  });

  // Object URLs for page-1 thumbnails (cached per firstPages snapshot)
  const thumbUrlMap = useMemo(() => {
    const map = new Map<string, { url: string; rotation: number }>();
    Object.entries(firstPages).forEach(([noteId, page]) => {
      const useScan = page.displayMode === "scan" && Boolean(page.scanBlob);
      const blob = useScan && page.scanBlob ? page.scanBlob : page.imageBlob;
      map.set(noteId, {
        url: URL.createObjectURL(blob),
        rotation: useScan ? getEffectiveScanRotation(page) : page.rotation || 0,
      });
    });
    return map;
  }, [firstPages]);

  useEffect(() => {
    return () => {
      thumbUrlMap.forEach((v) => URL.revokeObjectURL(v.url));
    };
  }, [thumbUrlMap]);

  const filteredAndSortedNotes = useMemo(() => {
    const q = searchQuery.trim();
    const list = q
      ? notes.filter((n) => matchesSearchQuery(n.title, q))
      : [...notes];
    if (sortBy === "title") {
      list.sort((a, b) => a.title.localeCompare(b.title));
    } else {
      list.sort(
        (a, b) =>
          new Date(b.updatedAt || b.createdAt).getTime() -
          new Date(a.updatedAt || a.createdAt).getTime()
      );
    }
    return list;
  }, [notes, sortBy, searchQuery]);

  const pdfSuggestions = useMemo<GlassSearchSuggestion<StudyNoteRecord>[]>(() => {
    if (!searchQuery.trim()) return [];
    return filteredAndSortedNotes.slice(0, 6).map((note) => ({
      id: note.id,
      title: note.title || (isBn ? "ডকুমেন্ট" : "Untitled document"),
      subtitle: formatShortDate(note.updatedAt || note.createdAt, lang),
      icon: <FileText className="w-3.5 h-3.5" />,
      data: note,
    }));
  }, [filteredAndSortedNotes, searchQuery, isBn, lang]);

  const openCreateDialog = () => {
    setIsHeaderMenuOpen(false);
    const defaultName = isBn ? `ডকুমেন্ট ${notes.length + 1}` : `Document ${notes.length + 1}`;
    setNewTitle(defaultName);
    setIsCreateOpen(true);
  };

  const handleCreateDocument = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed =
      newTitle.trim() ||
      (isBn ? `ডকুমেন্ট ${notes.length + 1}` : `Document ${notes.length + 1}`);
    const created = await studyPagesService.createNote(
      STANDALONE_PDF_FOLDER_ID,
      trimmed,
      userId
    );
    setIsCreateOpen(false);
    setNewTitle("");
    await loadDocuments();
    setActiveNote(created);
  };

  const handleConfirmDelete = async () => {
    if (!deleteConfirmNote) return;
    const target = deleteConfirmNote;
    setDeleteConfirmNote(null);
    const snapshot = await studyPagesService.deleteNoteWithUndo(target.id, userId);
    await loadDocuments();
    if (snapshot) {
      setUndoSnapshot(snapshot);
      if (undoTimerRef.current) clearTimeout(undoTimerRef.current);
      undoTimerRef.current = setTimeout(() => {
        setUndoSnapshot(null);
      }, 5500);
    }
  };

  const handleUndoDelete = async () => {
    if (!undoSnapshot) return;
    if (undoTimerRef.current) clearTimeout(undoTimerRef.current);
    const snap = undoSnapshot;
    setUndoSnapshot(null);
    await studyPagesService.restoreDeletedNote(snap, userId);
    await loadDocuments();
    showToast(isBn ? "ডকুমেন্ট ফিরিয়ে আনা হয়েছে" : "Document restored", "success");
  };

  // Document View — exact same container width & margins as Notes & Files / My Diary
  if (activeNote) {
    return (
      <div className="motion-page w-full flex flex-col relative pb-16 pt-[var(--page-safe-top)] md:pt-0">
        <StudyPageViewer
          note={activeNote}
          userId={userId}
          lang={lang}
          onBack={triggerNoteBack}
          onNoteRenamed={(updated) => {
            setActiveNote(updated);
            setNotes((prev) => prev.map((n) => (n.id === updated.id ? updated : n)));
          }}
          onNoteDeleted={async (deletedNote) => {
            const snapshot = await studyPagesService.deleteNoteWithUndo(deletedNote.id, userId);
            setActiveNote(null);
            await loadDocuments();
            if (snapshot) {
              setUndoSnapshot(snapshot);
              if (undoTimerRef.current) clearTimeout(undoTimerRef.current);
              undoTimerRef.current = setTimeout(() => {
                setUndoSnapshot(null);
              }, 5500);
            }
          }}
          onShowToast={showToast}
        />
      </div>
    );
  }

  return (
    <div className="motion-page w-full flex flex-col relative pb-16">
      {/* ── TOP HEADER ROW (Matches Notes & Files / My Diary spacing; Filter aligned horizontally with PDF title; New document left + Search right) ────── */}
      <div className="flex flex-wrap sm:flex-nowrap items-center justify-between gap-x-2.5 gap-y-3 mb-5">
        <div className="order-1 min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-foreground">
              {isBn ? "পিডিএফ" : "PDF"}
            </h1>
            <span className="text-xs sm:text-sm font-semibold text-muted-foreground ml-1">
              ({notes.length}{" "}
              {isBn ? "টি ডকুমেন্ট" : notes.length === 1 ? "document" : "documents"})
            </span>
          </div>
          <p className="text-xs sm:text-sm text-muted-foreground mt-0.5 font-normal">
            {isBn
              ? "স্ক্যান করা পেজ ও টাইপ করা পিডিএফ এক জায়গায় সাজিয়ে রাখুন।"
              : "Scan, enhance, and organize your documents and study pages."}
          </p>
        </div>

        <div className="order-3 sm:order-2 flex items-center justify-end gap-2.5 w-full sm:w-auto shrink-0">
          <button
            type="button"
            onClick={openCreateDialog}
            className="inline-flex items-center justify-center gap-1.5 px-4 sm:px-4.5 py-2 sm:py-2.5 rounded-xl text-xs sm:text-sm font-semibold bg-[#223A5E] hover:bg-[#2E4E7B] dark:bg-blue-600 dark:hover:bg-blue-500 text-white transition-colors cursor-pointer shrink-0"
          >
            <Plus className="w-4 h-4 shrink-0" strokeWidth={2.3} />
            <span>{isBn ? "নতুন ডকুমেন্ট" : "New document"}</span>
          </button>

          <GlassSearch
            value={searchQuery}
            onChange={setSearchQuery}
            placeholder={isBn ? "ডকুমেন্ট খুঁজুন..." : "Search documents..."}
            lang={isBn ? "bn" : "en"}
            suggestions={pdfSuggestions}
            onSelect={(item) => setActiveNote(item.data)}
          />
        </div>

        {/* Filter menu aligned on same horizontal line as PDF title (mobile + desktop) */}
        <div ref={headerMenuRef} className="order-2 sm:order-3 relative shrink-0 self-start sm:self-center">
          <button
            type="button"
            onClick={() => setIsHeaderMenuOpen((v) => !v)}
            aria-label={isBn ? "সর্ট ও ফিল্টার" : "Filter & sort"}
            aria-expanded={isHeaderMenuOpen}
            className="ff-glass-icon-btn w-10 h-10 sm:w-11 sm:h-11"
          >
            <SlidersHorizontal className="w-[18px] h-[18px]" />
          </button>

          <AnimatedOverflowMenu open={isHeaderMenuOpen} className="w-48 space-y-0.5">
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                setSortBy("recent");
                setIsHeaderMenuOpen(false);
              }}
              className={`w-full flex items-center gap-2.5 px-3 py-2.5 rounded-xl text-xs font-medium cursor-pointer transition-colors ${
                sortBy === "recent"
                  ? "bg-[#E7F0FF] text-[#1E3E7B] dark:bg-blue-500/15 dark:text-blue-400 font-semibold"
                  : "text-foreground hover:bg-black/5 dark:hover:bg-white/[0.06]"
              }`}
            >
              <Clock className="w-4 h-4" />
              <span>{isBn ? "সাম্প্রতিক আগে" : "Sort by recent"}</span>
            </button>
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                setSortBy("title");
                setIsHeaderMenuOpen(false);
              }}
              className={`w-full flex items-center gap-2.5 px-3 py-2.5 rounded-xl text-xs font-medium cursor-pointer transition-colors ${
                sortBy === "title"
                  ? "bg-[#E7F0FF] text-[#1E3E7B] dark:bg-blue-500/15 dark:text-blue-400 font-semibold"
                  : "text-foreground hover:bg-black/5 dark:hover:bg-white/[0.06]"
              }`}
            >
              <ArrowDownAZ className="w-4 h-4" />
              <span>{isBn ? "নাম অনুযায়ী" : "Sort by name"}</span>
            </button>
          </AnimatedOverflowMenu>
        </div>
      </div>

      <div className="flex flex-col gap-5">

      {/* ── DOCUMENT LIST (FOLDER-STYLE CARDS, NO HORIZONTAL DIVIDERS) ─────── */}
      {loading ? (
        <div className="py-20 flex items-center justify-center text-muted-foreground">
          <Loader2 className="w-5 h-5 animate-spin text-blue-500" />
        </div>
      ) : notes.length === 0 ? (
        <div className="py-20 flex flex-col items-center justify-center text-center gap-4">
          <div className="w-14 h-14 rounded-2xl bg-[var(--color-surface)] border border-[var(--color-border)] flex items-center justify-center text-blue-600 dark:text-blue-400">
            <PdfNavIcon size={28} active />
          </div>
          <div className="space-y-1">
            <p className="text-sm font-semibold text-foreground">
              {isBn ? "এখনো কোনো PDF ডকুমেন্ট নেই" : "No PDF documents yet"}
            </p>
            <p className="text-xs text-muted-foreground max-w-xs">
              {isBn
                ? "খাতা স্ক্যান করে, গ্যালারি থেকে ছবি নিয়ে বা AI দিয়ে পরিষ্কার টাইপড PDF তৈরি করুন।"
                : "Scan notebook pages, import from gallery, or convert handwriting into clean typed A4 PDFs."}
            </p>
          </div>
          <button
            type="button"
            onClick={openCreateDialog}
            className="min-h-[44px] px-5 py-2.5 rounded-2xl text-sm font-semibold bg-[#223A5E] hover:bg-[#2E4E7B] dark:bg-blue-600 dark:hover:bg-blue-500 text-white transition-colors cursor-pointer"
          >
            {isBn ? "প্রথম ডকুমেন্ট বানান" : "Create first document"}
          </button>
        </div>
      ) : filteredAndSortedNotes.length === 0 ? (
        <div className="py-16 flex flex-col items-center justify-center text-center gap-3">
          <Search className="w-8 h-8 text-slate-500 dark:text-slate-400" />
          <p className="text-sm text-muted-foreground">
            {isBn ? "কোনো ডকুমেন্ট পাওয়া যায়নি" : "No matching documents found"}
          </p>
          <button
            type="button"
            onClick={() => setSearchQuery("")}
            className="px-4 py-2 rounded-xl text-xs font-semibold text-[#1E3E7B] bg-[#E7F0FF] hover:bg-[#D8E7FF] dark:text-blue-400 dark:bg-blue-500/10 dark:hover:bg-blue-500/20 cursor-pointer"
          >
            {isBn ? "সার্চ মুছুন" : "Clear search"}
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {filteredAndSortedNotes.map((note, idx) => {
            const count = pageCounts[note.id] || 0;
            const firstPage = firstPages[note.id];
            const thumb = thumbUrlMap.get(note.id);
            const dateLabel = formatShortDate(note.updatedAt || note.createdAt, lang);
            const pagesLabel = isBn
              ? `${count} পৃষ্ঠা`
              : `${count} ${count === 1 ? "page" : "pages"}`;

            const firstBlocks = firstPage
              ? firstPage.typedBlocks && firstPage.typedBlocks.length > 0
                ? firstPage.typedBlocks
                : firstPage.typedText?.trim()
                ? legacyTextToTypedBlocks(firstPage.typedText)
                : []
              : [];
            const showTypedPreview =
              Boolean(firstPage) &&
              firstBlocks.length > 0 &&
              (firstPage?.activeVersion || "typed") === "typed";

            return (
              <div
                key={note.id}
                className="group relative"
                style={{
                  animationDelay: `${Math.min(idx * 25, 180)}ms`,
                }}
              >
                {/* Calm, spacious document card (subtle shadow in light, soft border in dark) */}
                <div className="relative flex items-center gap-4 p-4 rounded-[20px] border border-[var(--color-border)]/80 bg-[var(--color-surface)] shadow-[0_2px_10px_rgba(15,23,42,0.04)] dark:shadow-none hover:border-[var(--color-accent)]/35 transition-colors">
                  <button
                    type="button"
                    onClick={() => setActiveNote(note)}
                    className="flex items-center gap-4 min-w-0 flex-1 text-left cursor-pointer active:opacity-85"
                  >
                    {/* A4-ratio thumbnail of page 1 */}
                    <div className="w-[54px] aspect-[210/297] rounded-[12px] overflow-hidden shrink-0 bg-slate-100/90 dark:bg-white/[0.05] border border-[var(--color-border)]/70 shadow-[0_2px_6px_rgba(15,23,42,0.06)] dark:shadow-none flex items-center justify-center">
                      {showTypedPreview ? (
                        <TypedPageSheet
                          structuredPage={firstPage?.structuredPage}
                          blocks={firstBlocks}
                          lang={lang}
                          variant="thumbnail"
                        />
                      ) : thumb ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          src={thumb.url}
                          alt=""
                          loading="lazy"
                          className="w-full h-full object-cover"
                          style={{
                            transform: thumb.rotation
                              ? `rotate(${thumb.rotation}deg)`
                              : undefined,
                          }}
                        />
                      ) : (
                        <PdfNavIcon size={20} className="text-slate-500 dark:text-slate-400" />
                      )}
                    </div>

                    {/* Title, quiet secondary metadata */}
                    <div className="min-w-0 flex-1">
                      <p className="text-[15.5px] font-semibold tracking-tight text-foreground truncate">
                        {note.title}
                      </p>
                      <p className="text-xs text-muted-foreground mt-1 truncate">
                        {pagesLabel}
                        {dateLabel ? ` · ${dateLabel}` : ""}
                      </p>
                    </div>
                  </button>

                  {/* Discreet delete action with comfortable 44dp touch target */}
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      setDeleteConfirmNote(note);
                    }}
                    aria-label={isBn ? "ডকুমেন্ট মুছুন" : "Delete document"}
                    className="inline-flex items-center justify-center w-10 h-10 rounded-xl text-slate-500 dark:text-slate-400 hover:text-red-600 dark:hover:text-red-400 hover:bg-red-500/10 transition-colors shrink-0 cursor-pointer"
                  >
                    <Trash2 className="w-[17px] h-[17px]" strokeWidth={1.8} />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* ── CREATE NEW DOCUMENT DIALOG ─────────────────────────────────────── */}
      {isCreateOpen &&
        typeof document !== "undefined" &&
        createPortal(
          <div
            className="fixed inset-0 z-[10000] flex items-end sm:items-center justify-center bg-black/55 backdrop-blur-xs"
            style={{ paddingTop: "var(--page-safe-top)" }}
            onClick={() => setIsCreateOpen(false)}
          >
            <form
              onSubmit={handleCreateDocument}
              onClick={(e) => e.stopPropagation()}
              className="w-full sm:max-w-sm rounded-t-[24px] sm:rounded-[24px] border border-[var(--color-border)] bg-[var(--color-surface)] p-5 pb-[max(1.25rem,var(--safe-area-bottom,env(safe-area-inset-bottom,0px)))] space-y-4"
            >
              <div className="flex items-center justify-between">
                <h3 className="text-base font-bold text-foreground">
                  {isBn ? "নতুন ডকুমেন্ট" : "New document"}
                </h3>
                <button
                  type="button"
                  onClick={() => setIsCreateOpen(false)}
                  className="p-1.5 rounded-full text-muted-foreground hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer"
                  aria-label="Close"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <input
                type="text"
                value={newTitle}
                onChange={(e) => setNewTitle(e.target.value)}
                onFocus={(e) => e.currentTarget.select()}
                placeholder={isBn ? "ডকুমেন্টের নাম" : "Document name"}
                className="input-field w-full text-sm py-2.5 px-3.5 rounded-xl"
                autoFocus
                required
              />
              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setIsCreateOpen(false)}
                  className="px-4 py-2 rounded-xl text-xs font-semibold text-muted-foreground hover:bg-black/5 dark:hover:bg-white/5 cursor-pointer"
                >
                  {isBn ? "বাতিল" : "Cancel"}
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 rounded-xl text-xs font-semibold bg-[#223A5E] hover:bg-[#2E4E7B] dark:bg-blue-600 dark:hover:bg-blue-500 text-white cursor-pointer"
                >
                  {isBn ? "তৈরি করুন" : "Create"}
                </button>
              </div>
            </form>
          </div>,
          document.body
        )}

      {/* ── DELETE CONFIRMATION DIALOG ─────────────────────────────────────── */}
      {deleteConfirmNote &&
        typeof document !== "undefined" &&
        createPortal(
          <div
            className="fixed inset-0 z-[10001] flex items-end sm:items-center justify-center bg-black/55 backdrop-blur-xs"
            style={{ paddingTop: "var(--page-safe-top)" }}
            onClick={() => setDeleteConfirmNote(null)}
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="w-full sm:max-w-sm rounded-t-[24px] sm:rounded-[24px] border border-[var(--color-border)] bg-[var(--color-surface)] p-5 pb-[max(1.25rem,var(--safe-area-bottom,env(safe-area-inset-bottom,0px)))] space-y-4"
            >
              <div className="space-y-1.5">
                <h3 className="text-base font-bold text-foreground">
                  {isBn ? "ডকুমেন্ট মুছবেন?" : "Delete document?"}
                </h3>
                <p className="text-xs text-muted-foreground leading-relaxed">
                  {isBn
                    ? `"${deleteConfirmNote.title}" এবং এর সব পৃষ্ঠা মুছে যাবে।`
                    : `"${deleteConfirmNote.title}" and all its pages will be removed.`}
                </p>
              </div>
              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setDeleteConfirmNote(null)}
                  className="px-4 py-2 rounded-xl text-xs font-semibold text-muted-foreground hover:bg-black/5 dark:hover:bg-white/5 cursor-pointer"
                >
                  {isBn ? "বাতিল" : "Cancel"}
                </button>
                <button
                  type="button"
                  onClick={handleConfirmDelete}
                  className="px-4 py-2 rounded-xl text-xs font-semibold bg-red-600 hover:bg-red-500 text-white cursor-pointer"
                >
                  {isBn ? "মুছুন" : "Delete"}
                </button>
              </div>
            </div>
          </div>,
          document.body
        )}

      {/* ── UNDO DELETE TOAST ──────────────────────────────────────────────── */}
      {undoSnapshot &&
        typeof document !== "undefined" &&
        createPortal(
          <div className="fixed left-4 right-4 sm:left-1/2 sm:-translate-x-1/2 sm:w-full sm:max-w-sm bottom-[calc(5.75rem+var(--safe-area-bottom,env(safe-area-inset-bottom,0px)))] md:bottom-6 z-[9998] flex items-center justify-between gap-3 px-4 py-3 rounded-2xl bg-[#111827] text-white border border-white/10 shadow-lg">
            <span className="text-xs font-medium truncate">
              {isBn
                ? `"${undoSnapshot.note.title}" মুছে ফেলা হয়েছে`
                : `Deleted "${undoSnapshot.note.title}"`}
            </span>
            <button
              type="button"
              onClick={handleUndoDelete}
              className="inline-flex items-center gap-1 text-xs font-bold text-blue-400 hover:text-blue-300 shrink-0 cursor-pointer"
            >
              <Undo2 className="w-3.5 h-3.5" />
              <span>{isBn ? "ফিরিয়ে আনুন" : "Undo"}</span>
            </button>
          </div>,
          document.body
        )}
      </div>
    </div>
  );
}
