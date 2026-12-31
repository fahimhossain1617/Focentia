"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  ArrowDownAZ,
  Clock,
  FileText,
  Plus,
  Search,
  SlidersHorizontal,
  Trash2,
  Undo2,
  X,
} from "lucide-react";
import ConfirmDeleteModal from "../ui/ConfirmDeleteModal";
import { useAppContext } from "../../context/AppContext";
import { useAuth } from "../../context/AuthContext";
import { useSubViewBack } from "../../hooks/useSubViewBack";
import { PdfNavIcon } from "../icons/PdfNavIcon";
import { type GlassSearchSuggestion } from "../ui/GlassSearch";
import ActionSearchRow from "../ui/ActionSearchRow";
import { matchesSearchQuery } from "../../lib/search/searchMatch";
import { studyPagesService } from "../../features/study-pages/studyPagesService";
import { getEffectiveScanRotation } from "../../features/study-pages/scanEnhancer";
import AnimatedOverflowMenu from "../../features/study-pages/AnimatedOverflowMenu";
import StudyPageViewer from "../../features/study-pages/StudyPageViewer";
import TypedPageSheet from "../../features/study-pages/TypedPageSheet";
import { PdfHubSkeleton } from "../ui/skeleton";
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

  const [notes, setNotes] = useState<StudyNoteRecord[]>(
    () => studyPagesService.getCachedAllNotes(userId) ?? []
  );
  const [pageCounts, setPageCounts] = useState<Record<string, number>>(
    () => studyPagesService.getCachedAllNoteSummaries(userId)?.counts ?? {}
  );
  const [firstPages, setFirstPages] = useState<Record<string, StudyPageRecord>>(
    () => studyPagesService.getCachedAllNoteSummaries(userId)?.firstPages ?? {}
  );
  const [hasLoadedOnce, setHasLoadedOnce] = useState<boolean>(
    () => studyPagesService.getCachedAllNotes(userId) !== null
  );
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

  const loadGenRef = useRef(0);

  const loadDocuments = useCallback(async () => {
    const gen = ++loadGenRef.current;
    const cachedNotes = studyPagesService.getCachedAllNotes(userId);
    const cachedSummaries = studyPagesService.getCachedAllNoteSummaries(userId);
    if (cachedNotes) {
      setNotes(cachedNotes);
      if (cachedSummaries) {
        setPageCounts(cachedSummaries.counts);
        setFirstPages(cachedSummaries.firstPages);
      }
      setHasLoadedOnce(true);
    }
    const [list, summaries] = await Promise.all([
      studyPagesService.listAllNotes(userId),
      studyPagesService.listAllNoteSummaries(userId),
    ]);
    if (loadGenRef.current !== gen) return;
    setNotes(list);
    setPageCounts(summaries.counts);
    setFirstPages(summaries.firstPages);
    setHasLoadedOnce(true);
  }, [userId]);

  useEffect(() => {
    loadDocuments();
  }, [loadDocuments]);

  // Handle deep-link from Home PDF card (open specific PDF or create dialog)
  useEffect(() => {
    if (typeof window === "undefined") return;

    const consumeOpenIntent = async () => {
      const targetId = sessionStorage.getItem("focusforge_pdf_open_note");
      if (targetId) {
        sessionStorage.removeItem("focusforge_pdf_open_note");
        const list = await studyPagesService.listAllNotes(userId);
        const match = list.find((n) => n.id === targetId);
        if (match) setActiveNote(match);
        return;
      }
      if (sessionStorage.getItem("focusforge_pdf_open_create") === "true") {
        sessionStorage.removeItem("focusforge_pdf_open_create");
        setNewTitle(isBn ? `ডকুমেন্ট ${notes.length + 1}` : `Document ${notes.length + 1}`);
        setIsCreateOpen(true);
      }
    };

    void consumeOpenIntent();

    const onOpenNote = (ev: Event) => {
      const noteId = (ev as CustomEvent<{ noteId?: string }>)?.detail?.noteId;
      if (!noteId) return;
      sessionStorage.removeItem("focusforge_pdf_open_note");
      void studyPagesService.listAllNotes(userId).then((list) => {
        const match = list.find((n) => n.id === noteId);
        if (match) setActiveNote(match);
      });
    };

    const onOpenCreate = () => {
      sessionStorage.removeItem("focusforge_pdf_open_create");
      setNewTitle(isBn ? `ডকুমেন্ট ${notes.length + 1}` : `Document ${notes.length + 1}`);
      setIsCreateOpen(true);
    };

    window.addEventListener("focusforge:open_pdf_note", onOpenNote);
    window.addEventListener("focusforge:open_pdf_create", onOpenCreate);
    return () => {
      window.removeEventListener("focusforge:open_pdf_note", onOpenNote);
      window.removeEventListener("focusforge:open_pdf_create", onOpenCreate);
    };
  }, [userId, isBn, notes.length]);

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
      {/* ── TOP HEADER ROW (Title + Filter aligned; shared left-aligned ActionSearchRow below) ────── */}
      <div className="flex flex-col gap-3.5 mb-5">
        <div className="flex items-start justify-between gap-2.5">
          <div className="min-w-0 flex-1">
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

          {/* Filter menu aligned on same horizontal line as PDF title */}
          <div ref={headerMenuRef} className="relative shrink-0 self-start">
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
                    ? "bg-[var(--primary-soft)] text-[var(--secondary-ink)] font-semibold"
                    : "text-[var(--text)] hover:bg-[var(--surface-muted)]"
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
                    ? "bg-[var(--primary-soft)] text-[var(--secondary-ink)] font-semibold"
                    : "text-[var(--text)] hover:bg-[var(--surface-muted)]"
                }`}
              >
                <ArrowDownAZ className="w-4 h-4" />
                <span>{isBn ? "নাম অনুযায়ী" : "Sort by name"}</span>
              </button>
            </AnimatedOverflowMenu>
          </div>
        </div>

        <ActionSearchRow
          actionLabel={isBn ? "নতুন ডকুমেন্ট" : "New document"}
          onAction={openCreateDialog}
          searchValue={searchQuery}
          onSearchChange={setSearchQuery}
          searchPlaceholder={isBn ? "ডকুমেন্ট খুঁজুন..." : "Search documents..."}
          lang={isBn ? "bn" : "en"}
          suggestions={pdfSuggestions}
          onSelectSuggestion={(item) => setActiveNote(item.data)}
        />
      </div>

      <div className="flex flex-col gap-5">

      {/* ── DOCUMENT LIST (SKELETON WHILE LOADING, NO SPINNER) ─────────────── */}
      {!hasLoadedOnce && notes.length === 0 ? <PdfHubSkeleton /> : notes.length === 0 ? (
        <div className="py-20 flex flex-col items-center justify-center text-center gap-4">
          <div className="w-14 h-14 rounded-2xl bg-[var(--secondary-soft)] border border-[var(--border)] flex items-center justify-center text-[var(--secondary-ink)]">
            <PdfNavIcon size={28} active />
          </div>
          <div className="space-y-1">
            <p className="text-sm font-semibold text-[var(--text)]">
              {isBn ? "এখনো কোনো PDF ডকুমেন্ট নেই" : "No PDF documents yet"}
            </p>
            <p className="text-xs text-[var(--text-muted)] max-w-xs">
              {isBn
                ? "খাতা স্ক্যান করে, গ্যালারি থেকে ছবি নিয়ে বা AI দিয়ে পরিষ্কার টাইপড PDF তৈরি করুন।"
                : "Scan notebook pages, import from gallery, or convert handwriting into clean typed A4 PDFs."}
            </p>
          </div>
          <button
            type="button"
            onClick={openCreateDialog}
            className="min-h-[44px] px-5 py-2.5 rounded-2xl text-sm font-semibold bg-[var(--primary)] hover:bg-[var(--primary-hover)] text-[var(--on-primary)] transition-colors cursor-pointer"
          >
            {isBn ? "প্রথম ডকুমেন্ট বানান" : "Create first document"}
          </button>
        </div>
      ) : filteredAndSortedNotes.length === 0 ? (
        <div className="py-16 flex flex-col items-center justify-center text-center gap-3">
          <Search className="w-8 h-8 text-[var(--text-muted)]" />
          <p className="text-sm text-[var(--text-muted)]">
            {isBn ? "কোনো ডকুমেন্ট পাওয়া যায়নি" : "No matching documents found"}
          </p>
          <button
            type="button"
            onClick={() => setSearchQuery("")}
            className="px-4 py-2 rounded-xl text-xs font-semibold text-[var(--secondary-ink)] bg-[var(--secondary-soft)] hover:bg-[var(--primary-soft)] cursor-pointer"
          >
            {isBn ? "সার্চ মুছুন" : "Clear search"}
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3 sm:gap-4">
          {filteredAndSortedNotes.map((note, idx) => {
            const count = pageCounts[note.id] || 0;
            const firstPage = firstPages[note.id];
            const thumb = thumbUrlMap.get(note.id);
            const dateLabel = formatShortDate(note.updatedAt || note.createdAt, lang);
            const pagesLabel = isBn
              ? `${count} পৃষ্ঠা`
              : `${count} ${count === 1 ? "page" : "pages"}`;

            const hasStructuredPreview = Boolean(
              firstPage?.structuredPage &&
                (firstPage.structuredPage.blocks.length > 0 ||
                  firstPage.structuredPage.title ||
                  firstPage.structuredPage.subtitle)
            );
            const firstBlocks = firstPage
              ? firstPage.typedBlocks && firstPage.typedBlocks.length > 0
                ? firstPage.typedBlocks
                : firstPage.typedText?.trim()
                ? legacyTextToTypedBlocks(firstPage.typedText)
                : []
              : [];
            const showTypedPreview =
              Boolean(firstPage) &&
              (hasStructuredPreview || firstBlocks.length > 0) &&
              (firstPage?.activeVersion || "typed") === "typed";

            return (
              <div
                key={note.id}
                onClick={() => setActiveNote(note)}
                role="button"
                tabIndex={0}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    setActiveNote(note);
                  }
                }}
                style={{
                  animationDelay: `${Math.min(idx * 25, 180)}ms`,
                }}
                className="group flex flex-col rounded-[18px] border border-[var(--border)] bg-[var(--surface)] p-2.5 transition-colors cursor-pointer"
              >
                {/* Rounded page preview on top showing the top of page 1 */}
                <div className="relative w-full aspect-[4/4.3] rounded-[12px] overflow-hidden bg-white border border-[var(--border)] shrink-0">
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
                      className="w-full h-full object-cover object-top"
                      style={{
                        transform: thumb.rotation
                          ? `rotate(${thumb.rotation}deg)`
                          : undefined,
                      }}
                    />
                  ) : (
                    <div
                      aria-hidden="true"
                      className="w-full h-full flex flex-col justify-center gap-2 px-4 py-5 bg-white"
                    >
                      <div className="h-1.5 w-3/5 rounded-full bg-[#CBD5E1]" />
                      <div className="h-1.5 w-full rounded-full bg-[#E2E8F0]" />
                      <div className="h-1.5 w-11/12 rounded-full bg-[#E2E8F0]" />
                      <div className="h-1.5 w-4/5 rounded-full bg-[#E2E8F0]" />
                      <div className="h-1.5 w-full rounded-full bg-[#E2E8F0]" />
                      <div className="h-1.5 w-2/3 rounded-full bg-[#E2E8F0]" />
                    </div>
                  )}
                </div>

                {/* Compact document name (1-2 lines), page count & date */}
                <div className="mt-2.5 px-0.5 flex-1 min-w-0">
                  <p className="text-[13.5px] font-bold leading-snug text-[var(--text)] line-clamp-2">
                    {note.title}
                  </p>
                  <p className="text-[11px] text-[var(--text-muted)] mt-0.5 truncate">
                    {pagesLabel}
                    {dateLabel ? ` · ${dateLabel}` : ""}
                  </p>
                </div>

                {/* Footer: compact View button + Delete icon */}
                <div className="mt-2.5 flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      setActiveNote(note);
                    }}
                    className="pdf-view-btn flex-1 h-8 rounded-full bg-[var(--primary-soft)] text-[var(--text)] text-xs font-semibold flex items-center justify-center cursor-pointer"
                  >
                    {isBn ? "দেখুন" : "View"}
                  </button>

                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      setDeleteConfirmNote(note);
                    }}
                    aria-label={isBn ? "ডকুমেন্ট মুছুন" : "Delete document"}
                    className="inline-flex items-center justify-center w-8 h-8 rounded-xl text-[var(--text-muted)] hover:text-[var(--danger)] hover:bg-[var(--surface-muted)] transition-colors shrink-0 cursor-pointer"
                  >
                    <Trash2 className="w-[15px] h-[15px]" strokeWidth={1.9} />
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
              className="w-full sm:max-w-sm rounded-t-[24px] sm:rounded-[24px] border border-[var(--border)] bg-[var(--surface)] p-5 pb-[max(1.25rem,var(--safe-area-bottom,env(safe-area-inset-bottom,0px)))] space-y-4"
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
                  className="px-5 py-2 rounded-xl text-xs font-semibold bg-[var(--primary)] hover:bg-[var(--primary-hover)] text-[var(--on-primary)] cursor-pointer"
                >
                  {isBn ? "তৈরি করুন" : "Create"}
                </button>
              </div>
            </form>
          </div>,
          document.body
        )}

      {/* ── DELETE CONFIRMATION MODAL (Shared centered popup) ────────────────── */}
      <ConfirmDeleteModal
        isOpen={Boolean(deleteConfirmNote)}
        onClose={() => setDeleteConfirmNote(null)}
        onConfirm={handleConfirmDelete}
        title={isBn ? "ডকুমেন্ট মুছবেন?" : "Delete document?"}
        message={
          deleteConfirmNote
            ? isBn
              ? `"${deleteConfirmNote.title}" এবং এর সব পৃষ্ঠা মুছে যাবে।`
              : `"${deleteConfirmNote.title}" and all its pages will be removed.`
            : ""
        }
        confirmLabel={isBn ? "মুছুন" : "Delete"}
        cancelLabel={isBn ? "বাতিল" : "Cancel"}
      />

      {/* ── UNDO DELETE TOAST ──────────────────────────────────────────────── */}
      {undoSnapshot &&
        typeof document !== "undefined" &&
        createPortal(
          <div className="fixed left-4 right-4 sm:left-1/2 sm:-translate-x-1/2 sm:w-full sm:max-w-sm bottom-[calc(5.75rem+var(--safe-area-bottom,env(safe-area-inset-bottom,0px)))] md:bottom-6 z-[9998] flex items-center justify-between gap-3 px-4 py-3 rounded-2xl bg-[var(--surface)] text-[var(--text)] border border-[var(--border)] shadow-lg">
            <span className="text-xs font-medium truncate">
              {isBn
                ? `"${undoSnapshot.note.title}" মুছে ফেলা হয়েছে`
                : `Deleted "${undoSnapshot.note.title}"`}
            </span>
            <button
              type="button"
              onClick={handleUndoDelete}
              className="inline-flex items-center gap-1 text-xs font-bold text-[var(--secondary-ink)] shrink-0 cursor-pointer"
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
