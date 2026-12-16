"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  ArrowDownAZ,
  Clock,
  Loader2,
  MoreVertical,
  Plus,
  Search,
  Trash2,
  Undo2,
  X,
} from "lucide-react";
import { useAppContext } from "../../context/AppContext";
import { useAuth } from "../../context/AuthContext";
import { useSubViewBack } from "../../hooks/useSubViewBack";
import { PdfNavIcon } from "../icons/PdfNavIcon";
import { studyPagesService } from "../../features/study-pages/studyPagesService";
import { getEffectiveScanRotation } from "../../features/study-pages/scanEnhancer";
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
    const q = searchQuery.toLowerCase().trim();
    const list = q
      ? notes.filter((n) => n.title.toLowerCase().includes(q))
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

  // Document View — exact same container width & margins as LearningHubPage / WorkspacePage
  if (activeNote) {
    return (
      <div className="motion-page max-w-6xl mx-auto w-full pb-14 pt-[var(--page-safe-top)] md:pt-0">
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
    <div className="motion-page max-w-6xl mx-auto w-full pb-14">
      <div className="flex flex-col gap-5">
      {/* ── TOP HEADER ROW (Title + Search Box + New document + 3-dot) ────── */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-1">
        <div className="min-w-0">
          <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-foreground">
            {isBn ? "পিডিএফ" : "PDF"}
          </h1>
          <p className="text-xs sm:text-sm text-muted-foreground mt-0.5">
            {isBn
              ? `${notes.length}টি ডকুমেন্ট`
              : `${notes.length} ${notes.length === 1 ? "document" : "documents"}`}
          </p>
        </div>

        <div className="flex items-center gap-2.5 sm:gap-3 w-full sm:w-auto">
          {/* Standardized Search Bar (matching Notes & Files / Time Log / Diary) */}
          <div className="relative flex-1 sm:w-60 md:w-64 flex items-center h-9 sm:h-10">
            <Search className="w-4 h-4 text-muted-foreground/70 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none shrink-0" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={isBn ? "ডকুমেন্ট খুঁজুন..." : "Search documents..."}
              style={{ paddingLeft: "2.25rem", paddingRight: searchQuery ? "2rem" : "0.85rem" }}
              className="w-full h-full text-xs sm:text-sm rounded-xl border border-slate-200 dark:border-white/10 bg-black/5 dark:bg-white/5 text-foreground placeholder:text-muted-foreground/70 focus:outline-none focus:border-blue-500 transition-colors shadow-none"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery("")}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white cursor-pointer transition-colors flex items-center justify-center"
                aria-label="Clear search"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          <button
            type="button"
            onClick={openCreateDialog}
            className="inline-flex items-center justify-center gap-1.5 h-9 sm:h-10 px-3.5 sm:px-4 rounded-xl text-xs sm:text-sm font-semibold bg-[#223A5E] hover:bg-[#2E4E7B] dark:bg-blue-600 dark:hover:bg-blue-500 text-white transition-colors active:scale-[0.98] cursor-pointer shrink-0"
          >
            <Plus className="w-4 h-4 shrink-0" strokeWidth={2.3} />
            <span>{isBn ? "নতুন ডকুমেন্ট" : "New document"}</span>
          </button>

          {/* Anchored top-right 3-dot menu (Sort only, never turns white on hover) */}
          <div ref={headerMenuRef} className="relative shrink-0">
            <button
              type="button"
              onClick={() => setIsHeaderMenuOpen((v) => !v)}
              aria-label={isBn ? "মেনু" : "More options"}
              aria-expanded={isHeaderMenuOpen}
              className="inline-flex items-center justify-center w-9 h-9 sm:w-10 sm:h-10 rounded-xl text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white hover:bg-slate-200/70 dark:hover:bg-white/10 active:scale-95 transition-colors cursor-pointer"
            >
              <MoreVertical className="w-5 h-5" />
            </button>

            {isHeaderMenuOpen && (
              <div
                role="menu"
                className="absolute right-0 top-full mt-1.5 z-50 w-48 rounded-2xl border border-[var(--color-border)] bg-[var(--color-surface)] p-1.5 shadow-lg space-y-0.5"
              >
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setSortBy("recent");
                    setIsHeaderMenuOpen(false);
                  }}
                  className={`w-full flex items-center gap-2.5 px-3 py-2.5 rounded-xl text-xs font-medium cursor-pointer ${
                    sortBy === "recent"
                      ? "bg-blue-500/10 text-blue-600 dark:text-blue-400 font-semibold"
                      : "text-slate-700 dark:text-slate-200 hover:bg-black/5 dark:hover:bg-white/[0.06]"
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
                  className={`w-full flex items-center gap-2.5 px-3 py-2.5 rounded-xl text-xs font-medium cursor-pointer ${
                    sortBy === "title"
                      ? "bg-blue-500/10 text-blue-600 dark:text-blue-400 font-semibold"
                      : "text-slate-700 dark:text-slate-200 hover:bg-black/5 dark:hover:bg-white/[0.06]"
                  }`}
                >
                  <ArrowDownAZ className="w-4 h-4" />
                  <span>{isBn ? "নাম অনুযায়ী" : "Sort by name"}</span>
                </button>
              </div>
            )}
          </div>
        </div>
      </div>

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
            className="min-h-[44px] px-5 py-2.5 rounded-2xl text-sm font-semibold bg-[#223A5E] hover:bg-[#2E4E7B] dark:bg-blue-600 dark:hover:bg-blue-500 text-white transition-colors active:scale-[0.98] cursor-pointer"
          >
            {isBn ? "প্রথম ডকুমেন্ট বানান" : "Create first document"}
          </button>
        </div>
      ) : filteredAndSortedNotes.length === 0 ? (
        <div className="py-16 flex flex-col items-center justify-center text-center gap-3">
          <Search className="w-8 h-8 text-muted-foreground/60" />
          <p className="text-sm text-muted-foreground">
            {isBn ? "কোনো ডকুমেন্ট পাওয়া যায়নি" : "No matching documents found"}
          </p>
          <button
            type="button"
            onClick={() => setSearchQuery("")}
            className="px-4 py-2 rounded-xl text-xs font-semibold text-blue-600 dark:text-blue-400 bg-blue-500/10 hover:bg-blue-500/20 cursor-pointer"
          >
            {isBn ? "সার্চ মুছুন" : "Clear search"}
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
          {filteredAndSortedNotes.map((note) => {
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
              <div key={note.id} className="group relative pt-2.5">
                {/* Subtle folder-tab silhouette on top-left */}
                <div
                  aria-hidden="true"
                  className="absolute top-0 left-3.5 h-3.5 w-20 rounded-t-[10px] border-t border-l border-r border-[var(--color-border)] bg-[var(--color-surface)]"
                />

                {/* Folder-style boxy card (18px radius) */}
                <div className="relative flex items-center gap-3.5 p-3.5 rounded-[18px] border border-[var(--color-border)] bg-[var(--color-surface)] hover:border-blue-500/40 transition-colors">
                  <button
                    type="button"
                    onClick={() => setActiveNote(note)}
                    className="flex items-center gap-3.5 min-w-0 flex-1 text-left cursor-pointer active:opacity-80"
                  >
                    {/* A4-ratio thumbnail of page 1 */}
                    <div className="w-[52px] aspect-[210/297] rounded-[10px] overflow-hidden shrink-0 bg-slate-100 dark:bg-white/[0.06] border border-[var(--color-border)] flex items-center justify-center">
                      {showTypedPreview ? (
                        <TypedPageSheet blocks={firstBlocks} lang={lang} variant="thumbnail" />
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
                        <PdfNavIcon size={20} className="text-muted-foreground/70" />
                      )}
                    </div>

                    {/* Title, page count, date */}
                    <div className="min-w-0 flex-1">
                      <p className="text-[15px] font-semibold text-foreground truncate">
                        {note.title}
                      </p>
                      <p className="text-xs text-muted-foreground mt-1 truncate">
                        {pagesLabel}
                        {dateLabel ? ` · ${dateLabel}` : ""}
                      </p>
                    </div>
                  </button>

                  {/* Delete button on the far right */}
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      setDeleteConfirmNote(note);
                    }}
                    aria-label={isBn ? "ডকুমেন্ট মুছুন" : "Delete document"}
                    className="inline-flex items-center justify-center w-9 h-9 rounded-xl text-muted-foreground hover:text-red-600 dark:hover:text-red-400 hover:bg-red-500/10 transition-colors shrink-0 cursor-pointer"
                  >
                    <Trash2 className="w-4 h-4" />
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
