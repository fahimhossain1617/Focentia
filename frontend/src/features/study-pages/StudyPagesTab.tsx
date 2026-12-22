"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Pencil, Trash2, Undo2, X } from "lucide-react";
import ConfirmDeleteModal from "../../components/ui/ConfirmDeleteModal";
import Spinner from "../../components/ui/Spinner";
import { useSubViewBack } from "../../hooks/useSubViewBack";
import { studyPagesService } from "./studyPagesService";
import StudyPageViewer from "./StudyPageViewer";
import type { StudyNoteRecord, StudyPageRecord } from "./types";

interface StudyPagesTabProps {
  folderId: string;
  folderName: string;
  userId?: string | null;
  lang: "en" | "bn";
  onShowToast: (msg: string, type?: "success" | "error" | "info") => void;
}

function formatShortDate(iso: string, lang: "en" | "bn"): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleDateString(lang === "bn" ? "bn-BD" : "en-GB", {
    day: "numeric",
    month: "short",
  });
}

export default function StudyPagesTab({
  folderId,
  userId,
  lang,
  onShowToast,
}: StudyPagesTabProps) {
  const isBn = lang === "bn";

  const [notes, setNotes] = useState<StudyNoteRecord[]>([]);
  const [pageCounts, setPageCounts] = useState<Record<string, number>>({});
  const [firstPages, setFirstPages] = useState<Record<string, StudyPageRecord>>({});
  const [loading, setLoading] = useState(true);
  const [activeNote, setActiveNote] = useState<StudyNoteRecord | null>(null);

  // Small sheet for creating a note (asks only for name, default "Note N")
  const [isCreateSheetOpen, setIsCreateSheetOpen] = useState(false);
  const [newTitle, setNewTitle] = useState("");

  // Small sheet for renaming a note
  const [renameTarget, setRenameTarget] = useState<StudyNoteRecord | null>(null);
  const [deleteConfirmNote, setDeleteConfirmNote] = useState<StudyNoteRecord | null>(null);
  const [renameValue, setRenameValue] = useState("");

  // Action sheet triggered by long-press / contextmenu
  const [actionSheetNote, setActionSheetNote] = useState<StudyNoteRecord | null>(null);

  // Swipe-to-reveal state (stores the noteId currently swiped open)
  const [swipedNoteId, setSwipedNoteId] = useState<string | null>(null);
  const touchStartRef = useRef<{ x: number; y: number; noteId: string; timer: ReturnType<typeof setTimeout> | null } | null>(null);
  const longPressFiredRef = useRef(false);

  // Undo toast for note deletion
  const [undoNoteSnapshot, setUndoNoteSnapshot] = useState<{
    note: StudyNoteRecord;
    pages: StudyPageRecord[];
  } | null>(null);
  const undoTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const loadNotes = useCallback(async () => {
    setLoading(true);
    try {
      const [list, summaries] = await Promise.all([
        studyPagesService.listNotesForFolder(folderId, userId),
        studyPagesService.listFolderNoteSummaries(folderId, userId),
      ]);
      setNotes(list);
      setPageCounts(summaries.counts);
      setFirstPages(summaries.firstPages);
    } finally {
      setLoading(false);
    }
  }, [folderId, userId]);

  useEffect(() => {
    setActiveNote(null);
    loadNotes();
  }, [loadNotes]);

  useEffect(() => {
    return () => {
      if (undoTimerRef.current) clearTimeout(undoTimerRef.current);
    };
  }, []);

  // Object URLs for page-1 thumbnails (48px)
  const thumbUrlMap = useMemo(() => {
    const map = new Map<string, { url: string; rotation: number }>();
    Object.entries(firstPages).forEach(([noteId, page]) => {
      const useScan = page.displayMode === "scan" && Boolean(page.scanBlob);
      const blob = useScan && page.scanBlob ? page.scanBlob : page.imageBlob;
      map.set(noteId, {
        url: URL.createObjectURL(blob),
        rotation: useScan ? 0 : page.rotation || 0,
      });
    });
    return map;
  }, [firstPages]);

  useEffect(() => {
    return () => {
      thumbUrlMap.forEach((v) => URL.revokeObjectURL(v.url));
    };
  }, [thumbUrlMap]);

  const handleCloseNote = useCallback(() => {
    setActiveNote(null);
    loadNotes();
  }, [loadNotes]);

  // LIFO Back Navigation: Note screen -> PDF note list -> Topic page
  const { triggerBack: triggerNoteBack } = useSubViewBack({
    active: Boolean(activeNote),
    subViewName: "study-pages-note",
    page: "learning",
    hash: activeNote
      ? `#learning/folder/${folderId}/note/${activeNote.id}`
      : `#learning/folder/${folderId}`,
    onBack: handleCloseNote,
  });

  useSubViewBack({
    active: isCreateSheetOpen,
    subViewName: "study-pages-create-note",
    page: "learning",
    onBack: () => setIsCreateSheetOpen(false),
  });

  useSubViewBack({
    active: Boolean(renameTarget),
    subViewName: "study-pages-rename-note",
    page: "learning",
    onBack: () => setRenameTarget(null),
  });

  useSubViewBack({
    active: Boolean(actionSheetNote),
    subViewName: "study-pages-note-actions",
    page: "learning",
    onBack: () => setActionSheetNote(null),
  });

  const openCreateSheet = () => {
    const defaultName = isBn ? `নোট ${notes.length + 1}` : `Note ${notes.length + 1}`;
    setNewTitle(defaultName);
    setIsCreateSheetOpen(true);
  };

  const handleCreateNote = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = newTitle.trim() || (isBn ? `নোট ${notes.length + 1}` : `Note ${notes.length + 1}`);
    const created = await studyPagesService.createNote(folderId, trimmed, userId);
    setIsCreateSheetOpen(false);
    setNewTitle("");
    await loadNotes();
    setActiveNote(created);
  };

  const handleRenameSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!renameTarget) return;
    const trimmed = renameValue.trim();
    if (!trimmed) {
      setRenameTarget(null);
      return;
    }
    const updated = await studyPagesService.renameNote(renameTarget.id, trimmed, userId);
    if (updated) {
      setNotes((prev) => prev.map((n) => (n.id === updated.id ? updated : n)));
      onShowToast(isBn ? "নাম বদলানো হয়েছে" : "Note renamed", "success");
    }
    setRenameTarget(null);
  };

  const handleDeleteNoteWithUndo = async (note: StudyNoteRecord) => {
    setSwipedNoteId(null);
    setActionSheetNote(null);
    const snapshot = await studyPagesService.deleteNoteWithUndo(note.id, userId);
    await loadNotes();
    if (snapshot) {
      setUndoNoteSnapshot(snapshot);
      if (undoTimerRef.current) clearTimeout(undoTimerRef.current);
      undoTimerRef.current = setTimeout(() => {
        setUndoNoteSnapshot(null);
      }, 5500);
    }
  };

  const handleUndoDeleteNote = async () => {
    if (!undoNoteSnapshot) return;
    if (undoTimerRef.current) clearTimeout(undoTimerRef.current);
    const snap = undoNoteSnapshot;
    setUndoNoteSnapshot(null);
    await studyPagesService.restoreDeletedNote(snap, userId);
    await loadNotes();
    onShowToast(isBn ? "নোট ফিরিয়ে আনা হয়েছে" : "Note restored", "success");
  };

  // Touch handlers for swipe-left & long-press on each row
  const handleRowTouchStart = (e: React.TouchEvent, note: StudyNoteRecord) => {
    const touch = e.touches[0];
    if (!touch) return;
    longPressFiredRef.current = false;
    const timer = setTimeout(() => {
      longPressFiredRef.current = true;
      setSwipedNoteId(null);
      setActionSheetNote(note);
    }, 480);
    touchStartRef.current = { x: touch.clientX, y: touch.clientY, noteId: note.id, timer };
  };

  const handleRowTouchMove = (e: React.TouchEvent) => {
    const stateRef = touchStartRef.current;
    if (!stateRef) return;
    const touch = e.touches[0];
    if (!touch) return;
    const dx = touch.clientX - stateRef.x;
    const dy = touch.clientY - stateRef.y;
    if (Math.abs(dx) > 10 || Math.abs(dy) > 10) {
      if (stateRef.timer) {
        clearTimeout(stateRef.timer);
        stateRef.timer = null;
      }
    }
    if (Math.abs(dx) > Math.abs(dy) && Math.abs(dx) > 36) {
      if (dx < -36) {
        setSwipedNoteId(stateRef.noteId);
      } else if (dx > 36 && swipedNoteId === stateRef.noteId) {
        setSwipedNoteId(null);
      }
    }
  };

  const handleRowTouchEnd = () => {
    if (touchStartRef.current?.timer) {
      clearTimeout(touchStartRef.current.timer);
    }
    touchStartRef.current = null;
  };

  // When a note is open, show the Note Screen (Part 5)
  if (activeNote) {
    return (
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
          await loadNotes();
          if (snapshot) {
            setUndoNoteSnapshot(snapshot);
            if (undoTimerRef.current) clearTimeout(undoTimerRef.current);
            undoTimerRef.current = setTimeout(() => {
              setUndoNoteSnapshot(null);
            }, 5500);
          }
        }}
        onShowToast={onShowToast}
      />
    );
  }

  return (
    <div className="flex flex-col pb-24">
      {loading ? (
        <div className="py-16 flex items-center justify-center">
          <Spinner size={48} label={isBn ? "লোড হচ্ছে" : "Loading"} />
        </div>
      ) : notes.length === 0 ? (
        /* Part 4 Empty State: centered, one muted line "No notes yet" + one primary button "Create first note". No icon. */
        <div className="py-20 flex flex-col items-center justify-center text-center gap-4">
          <p className="text-sm text-muted-foreground">
            {isBn ? "এখনো কোনো নোট নেই" : "No notes yet"}
          </p>
          <button
            type="button"
            onClick={openCreateSheet}
            className="min-h-[44px] px-5 py-2.5 rounded-xl text-sm font-semibold bg-[var(--primary)] hover:bg-[var(--primary-hover)] text-[var(--on-primary)] transition-colors cursor-pointer"
          >
            {isBn ? "প্রথম নোট বানান" : "Create first note"}
          </button>
        </div>
      ) : (
        <>
          {/* Single "+ New note" text button at top right of the list */}
          <div className="flex items-center justify-end pb-2">
            <button
              type="button"
              onClick={openCreateSheet}
              className="text-sm font-semibold text-[var(--secondary-ink)] hover:opacity-80 active:opacity-60 py-1 px-1 cursor-pointer transition-opacity"
            >
              {isBn ? "+ নতুন নোট" : "+ New note"}
            </button>
          </div>

          {/* Clean list separated by thin divider lines (no boxes) */}
          <div className="divide-y divide-[var(--border)] border-t border-b border-[var(--border)]">
            {notes.map((note) => {
              const count = pageCounts[note.id] || 0;
              const thumb = thumbUrlMap.get(note.id);
              const dateLabel = formatShortDate(note.updatedAt || note.createdAt, lang);
              const pagesLabel = isBn
                ? `${count} পৃষ্ঠা`
                : `${count} ${count === 1 ? "page" : "pages"}`;
              const isSwiped = swipedNoteId === note.id;

              return (
                <div
                  key={note.id}
                  className="relative overflow-hidden"
                  onTouchStart={(e) => handleRowTouchStart(e, note)}
                  onTouchMove={handleRowTouchMove}
                  onTouchEnd={handleRowTouchEnd}
                  onContextMenu={(e) => {
                    e.preventDefault();
                    setSwipedNoteId(null);
                    setActionSheetNote(note);
                  }}
                >
                  {/* Swiped-open inline actions on the right */}
                  {isSwiped && (
                    <div className="absolute inset-y-0 right-0 flex items-center gap-1 pr-1 bg-background z-10">
                      <button
                        type="button"
                        onClick={() => {
                          setSwipedNoteId(null);
                          setRenameTarget(note);
                          setRenameValue(note.title);
                        }}
                        className="h-10 px-3 rounded-lg text-xs font-semibold text-[var(--secondary-ink)] bg-[var(--secondary-soft)] hover:bg-[var(--primary-soft)] flex items-center gap-1 cursor-pointer"
                      >
                        <Pencil className="w-3.5 h-3.5" />
                        <span>{isBn ? "নাম" : "Rename"}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setSwipedNoteId(null);
                          setDeleteConfirmNote(note);
                        }}
                        className="h-10 px-3 rounded-lg text-xs font-semibold text-[var(--danger)] bg-[var(--surface-muted)] border border-[var(--border)] flex items-center gap-1 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        <span>{isBn ? "মুছুন" : "Delete"}</span>
                      </button>
                    </div>
                  )}

                  {/* Row content */}
                  <button
                    type="button"
                    onClick={() => {
                      if (longPressFiredRef.current) {
                        longPressFiredRef.current = false;
                        return;
                      }
                      if (isSwiped) {
                        setSwipedNoteId(null);
                        return;
                      }
                      setActiveNote(note);
                    }}
                    className={`w-full py-3 flex items-center gap-3.5 text-left transition-transform duration-150 cursor-pointer active:opacity-75 ${
                      isSwiped ? "-translate-x-40" : "translate-x-0"
                    }`}
                  >
                    {/* Left: Page 1 thumbnail (48px, radius 8px) */}
                    <div className="w-12 h-12 rounded-[8px] overflow-hidden shrink-0 bg-[var(--surface-muted)] border border-[var(--border)] flex items-center justify-center">
                      {thumb ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          src={thumb.url}
                          alt=""
                          className="w-full h-full object-cover"
                          style={{
                            transform: thumb.rotation ? `rotate(${thumb.rotation}deg)` : undefined,
                          }}
                        />
                      ) : (
                        <span className="text-[11px] font-semibold text-[var(--text-muted)]">
                          PDF
                        </span>
                      )}
                    </div>

                    {/* Middle: Note name + "8 pages · 16 Dec" */}
                    <div className="min-w-0 flex-1">
                      <p className="text-[15px] font-semibold text-foreground truncate">
                        {note.title}
                      </p>
                      <p className="text-xs text-muted-foreground mt-0.5 truncate">
                        {pagesLabel}
                        {dateLabel ? ` · ${dateLabel}` : ""}
                      </p>
                    </div>
                  </button>
                </div>
              );
            })}
          </div>
        </>
      )}

      {/* ── SMALL CREATE NOTE SHEET ───────────────────────────────────────── */}
      {isCreateSheetOpen &&
        typeof document !== "undefined" &&
        createPortal(
          <div
            className="fixed inset-0 z-[10000] flex items-end sm:items-center justify-center bg-black/55 backdrop-blur-xs"
            style={{ paddingTop: "var(--page-safe-top)" }}
            onClick={() => setIsCreateSheetOpen(false)}
          >
            <form
              onSubmit={handleCreateNote}
              onClick={(e) => e.stopPropagation()}
              className="w-full sm:max-w-sm rounded-t-3xl sm:rounded-3xl border border-[var(--border)] bg-[var(--surface)] p-5 pb-[max(1.25rem,var(--safe-area-bottom,env(safe-area-inset-bottom,0px)))] space-y-4"
            >
              <div className="flex items-center justify-between">
                <h3 className="text-base font-bold text-foreground">
                  {isBn ? "নতুন নোট" : "New note"}
                </h3>
                <button
                  type="button"
                  onClick={() => setIsCreateSheetOpen(false)}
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
                placeholder={isBn ? "নোটের নাম" : "Note name"}
                className="input-field w-full text-sm py-2.5 px-3.5 rounded-xl"
                autoFocus
                required
              />
              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setIsCreateSheetOpen(false)}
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

      {/* ── SMALL RENAME NOTE SHEET ───────────────────────────────────────── */}
      {renameTarget &&
        typeof document !== "undefined" &&
        createPortal(
          <div
            className="fixed inset-0 z-[10000] flex items-end sm:items-center justify-center bg-black/55 backdrop-blur-xs"
            style={{ paddingTop: "var(--page-safe-top)" }}
            onClick={() => setRenameTarget(null)}
          >
            <form
              onSubmit={handleRenameSubmit}
              onClick={(e) => e.stopPropagation()}
              className="w-full sm:max-w-sm rounded-t-3xl sm:rounded-3xl border border-[var(--border)] bg-[var(--surface)] p-5 pb-[max(1.25rem,var(--safe-area-bottom,env(safe-area-inset-bottom,0px)))] space-y-4"
            >
              <div className="flex items-center justify-between">
                <h3 className="text-base font-bold text-foreground">
                  {isBn ? "নাম পরিবর্তন" : "Rename note"}
                </h3>
                <button
                  type="button"
                  onClick={() => setRenameTarget(null)}
                  className="p-1.5 rounded-full text-muted-foreground hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer"
                  aria-label="Close"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <input
                type="text"
                value={renameValue}
                onChange={(e) => setRenameValue(e.target.value)}
                onFocus={(e) => e.currentTarget.select()}
                className="input-field w-full text-sm py-2.5 px-3.5 rounded-xl"
                autoFocus
                required
              />
              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setRenameTarget(null)}
                  className="px-4 py-2 rounded-xl text-xs font-semibold text-muted-foreground hover:bg-black/5 dark:hover:bg-white/5 cursor-pointer"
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

      {/* ── LONG-PRESS ROW ACTION SHEET (RENAME / DELETE) ─────────────────── */}
      {actionSheetNote &&
        typeof document !== "undefined" &&
        createPortal(
          <div
            className="fixed inset-0 z-[10000] flex items-end sm:items-center justify-center bg-black/55 backdrop-blur-xs"
            style={{ paddingTop: "var(--page-safe-top)" }}
            onClick={() => setActionSheetNote(null)}
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="w-full sm:max-w-xs rounded-t-3xl sm:rounded-3xl border border-[var(--border)] bg-[var(--surface)] p-4 pb-[max(1.25rem,var(--safe-area-bottom,env(safe-area-inset-bottom,0px)))] space-y-1.5"
            >
              <p className="text-xs font-semibold text-[var(--text-muted)] px-3 py-1.5 truncate">
                {actionSheetNote.title}
              </p>
              <button
                type="button"
                onClick={() => {
                  const target = actionSheetNote;
                  setActionSheetNote(null);
                  setRenameTarget(target);
                  setRenameValue(target.title);
                }}
                className="w-full flex items-center gap-3 px-3.5 py-3 rounded-xl text-sm font-medium text-[var(--text)] hover:bg-[var(--surface-muted)] cursor-pointer"
              >
                <Pencil className="w-4 h-4 text-[var(--text-muted)]" />
                <span>{isBn ? "নাম পরিবর্তন" : "Rename"}</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  const target = actionSheetNote;
                  setActionSheetNote(null);
                  setDeleteConfirmNote(target);
                }}
                className="w-full flex items-center gap-3 px-3.5 py-3 rounded-xl text-sm font-medium text-[var(--danger)] hover:bg-[var(--surface-muted)] cursor-pointer"
              >
                <Trash2 className="w-4 h-4" />
                <span>{isBn ? "মুছে ফেলুন" : "Delete"}</span>
              </button>
            </div>
          </div>,
          document.body
        )}

      {/* ── UNDO DELETE NOTE TOAST ────────────────────────────────────────── */}
      {undoNoteSnapshot &&
        typeof document !== "undefined" &&
        createPortal(
          <div className="fixed left-4 right-4 sm:left-1/2 sm:-translate-x-1/2 sm:w-full sm:max-w-sm bottom-[calc(5.75rem+var(--safe-area-bottom,env(safe-area-inset-bottom,0px)))] md:bottom-6 z-[9998] flex items-center justify-between gap-3 px-4 py-3 rounded-2xl bg-[var(--surface)] text-[var(--text)] border border-[var(--border)] shadow-lg">
            <span className="text-xs font-medium truncate">
              {isBn
                ? `"${undoNoteSnapshot.note.title}" মুছে ফেলা হয়েছে`
                : `Deleted "${undoNoteSnapshot.note.title}"`}
            </span>
            <button
              type="button"
              onClick={handleUndoDeleteNote}
              className="inline-flex items-center gap-1 text-xs font-bold text-[var(--secondary-ink)] shrink-0 cursor-pointer"
            >
              <Undo2 className="w-3.5 h-3.5" />
              <span>{isBn ? "ফিরিয়ে আনুন" : "Undo"}</span>
            </button>
          </div>,
          document.body
        )}

      <ConfirmDeleteModal
        isOpen={Boolean(deleteConfirmNote)}
        onClose={() => setDeleteConfirmNote(null)}
        onConfirm={() => {
          const target = deleteConfirmNote;
          setDeleteConfirmNote(null);
          if (target) {
            void handleDeleteNoteWithUndo(target);
          }
        }}
        title={isBn ? "নোট মুছে ফেলবেন?" : "Delete Study Note?"}
        message={
          isBn
            ? `"${deleteConfirmNote?.title || ""}" এবং এর সব পেজ মুছে ফেলা হবে।`
            : `Delete "${deleteConfirmNote?.title || ""}" and all of its pages?`
        }
        confirmLabel={isBn ? "মুছুন" : "Delete"}
        cancelLabel={isBn ? "বাতিল" : "Cancel"}
      />
    </div>
  );
}
