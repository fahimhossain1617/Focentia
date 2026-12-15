"use client";

import { useCallback, useEffect, useState } from "react";
import {
  BookOpen,
  ChevronRight,
  FileStack,
  Loader2,
  Pencil,
  Plus,
  ShieldCheck,
  Trash2,
  Check,
  X,
} from "lucide-react";
import { useSubViewBack } from "../../hooks/useSubViewBack";
import { studyPagesService } from "./studyPagesService";
import StudyPageViewer from "./StudyPageViewer";
import type { StudyNoteRecord } from "./types";

interface StudyPagesTabProps {
  folderId: string;
  folderName: string;
  userId?: string | null;
  lang: "en" | "bn";
  onShowToast: (msg: string, type?: "success" | "error" | "info") => void;
}

export default function StudyPagesTab({
  folderId,
  folderName,
  userId,
  lang,
  onShowToast,
}: StudyPagesTabProps) {
  const isBn = lang === "bn";

  const [notes, setNotes] = useState<StudyNoteRecord[]>([]);
  const [pageCounts, setPageCounts] = useState<Record<string, number>>({});
  const [loading, setLoading] = useState(true);
  const [activeNote, setActiveNote] = useState<StudyNoteRecord | null>(null);

  // Create Note form state
  const [isCreating, setIsCreating] = useState(false);
  const [newTitle, setNewTitle] = useState("");

  // Inline rename on note card
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameValue, setRenameValue] = useState("");

  const loadNotes = useCallback(async () => {
    setLoading(true);
    try {
      const [list, counts] = await Promise.all([
        studyPagesService.listNotesForFolder(folderId, userId),
        studyPagesService.listAllPageCountsByFolder(folderId, userId),
      ]);
      setNotes(list);
      setPageCounts(counts);
    } finally {
      setLoading(false);
    }
  }, [folderId, userId]);

  useEffect(() => {
    setActiveNote(null);
    loadNotes();
  }, [loadNotes]);

  const handleCloseNote = useCallback(() => {
    setActiveNote(null);
    loadNotes();
  }, [loadNotes]);

  // Wire Android hardware back button when viewing a Note
  const { triggerBack: triggerNoteBack } = useSubViewBack({
    active: Boolean(activeNote),
    subViewName: "study-pages-note",
    page: "learning",
    hash: activeNote ? `#learning/folder/${folderId}/note/${activeNote.id}` : `#learning/folder/${folderId}`,
    onBack: handleCloseNote,
  });

  const handleCreateNote = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = newTitle.trim();
    if (!trimmed) return;
    const created = await studyPagesService.createNote(folderId, trimmed, userId);
    setNewTitle("");
    setIsCreating(false);
    await loadNotes();
    setActiveNote(created);
    onShowToast(isBn ? "নতুন নোট তৈরি হয়েছে" : "Note created", "success");
  };

  const handleRenameSubmit = async (noteId: string) => {
    const trimmed = renameValue.trim();
    if (!trimmed) {
      setRenamingId(null);
      return;
    }
    const updated = await studyPagesService.renameNote(noteId, trimmed, userId);
    if (updated) {
      setNotes((prev) => prev.map((n) => (n.id === noteId ? updated : n)));
      onShowToast(isBn ? "নাম বদলানো হয়েছে" : "Note renamed", "success");
    }
    setRenamingId(null);
  };

  const handleDeleteNote = async (note: StudyNoteRecord) => {
    await studyPagesService.deleteNote(note.id, userId);
    await loadNotes();
    onShowToast(isBn ? "নোট মুছে ফেলা হয়েছে" : "Note deleted", "success");
  };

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
        onShowToast={onShowToast}
      />
    );
  }

  return (
    <div className="flex flex-col gap-4 pb-24">
      {/* Header Row */}
      <div className="flex items-center justify-between gap-3">
        <div>
          <h2 className="text-sm sm:text-base font-bold text-foreground">
            {isBn ? "অধ্যায় / নোটসমূহ" : "Notes & Chapters"}
          </h2>
          <p className="text-xs text-muted-foreground mt-0.5">
            {isBn
              ? `${folderName}-এর খাতা বা বইয়ের পৃষ্ঠা সাজিয়ে রাখুন`
              : `Organize photos, scans & PDFs for ${folderName}`}
          </p>
        </div>

        <button
          type="button"
          onClick={() => setIsCreating(true)}
          className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl text-xs sm:text-sm font-semibold bg-blue-600 hover:bg-blue-500 text-white transition-all active:scale-[0.98] cursor-pointer shrink-0"
        >
          <Plus className="w-4 h-4" strokeWidth={2.4} />
          <span>{isBn ? "নতুন নোট" : "New Note"}</span>
        </button>
      </div>

      {/* Device-only Privacy Notice */}
      <div className="flex items-center gap-2 px-3.5 py-2.5 rounded-xl bg-slate-100/80 dark:bg-white/[0.04] border border-slate-200/70 dark:border-white/[0.06] text-xs text-muted-foreground">
        <ShieldCheck className="w-4 h-4 text-emerald-500 shrink-0" />
        <span>
          {isBn
            ? "আপনার সব ছবি ও স্ক্যান শুধু এই ফোনেই সেভ থাকবে — সার্ভারে আপলোড হয় না।"
            : "All scans and photos stay on this device only — never synced to our server."}
        </span>
      </div>

      {/* Inline Create Note Form */}
      {isCreating && (
        <form
          onSubmit={handleCreateNote}
          className="rounded-2xl border border-blue-500/30 bg-white dark:bg-[#111827] p-4 space-y-3"
        >
          <label className="block text-xs font-semibold text-foreground">
            {isBn ? "অধ্যায় বা নোটের নাম লিখুন" : "Chapter or note name"}
          </label>
          <input
            type="text"
            value={newTitle}
            onChange={(e) => setNewTitle(e.target.value)}
            placeholder={
              isBn ? "যেমন: অধ্যায় ৩ — গতিবিদ্যা" : "e.g., Chapter 3 — Kinematics"
            }
            className="input-field w-full text-sm py-2.5 px-3.5 rounded-xl"
            autoFocus
            required
          />
          <div className="flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={() => {
                setIsCreating(false);
                setNewTitle("");
              }}
              className="px-3.5 py-2 rounded-xl text-xs font-semibold text-muted-foreground hover:bg-black/5 dark:hover:bg-white/5 cursor-pointer"
            >
              {isBn ? "বাতিল" : "Cancel"}
            </button>
            <button
              type="submit"
              className="px-4 py-2 rounded-xl text-xs font-bold bg-blue-600 hover:bg-blue-500 text-white cursor-pointer"
            >
              {isBn ? "তৈরি করুন" : "Create"}
            </button>
          </div>
        </form>
      )}

      {/* Notes List or Empty State */}
      {loading ? (
        <div className="py-12 flex flex-col items-center justify-center gap-2 text-muted-foreground">
          <Loader2 className="w-6 h-6 animate-spin text-blue-500" />
          <p className="text-xs">{isBn ? "লোড হচ্ছে..." : "Loading..."}</p>
        </div>
      ) : notes.length === 0 ? (
        <div className="py-14 px-5 rounded-2xl border border-dashed border-slate-200 dark:border-white/10 bg-white/60 dark:bg-[#111827]/40 text-center flex flex-col items-center">
          <div className="w-14 h-14 rounded-2xl bg-blue-500/10 text-blue-500 flex items-center justify-center mb-3">
            <FileStack className="w-7 h-7" />
          </div>
          <h3 className="text-sm sm:text-base font-bold text-foreground">
            {isBn ? "এখনো কোনো নোট নেই" : "No study notes yet"}
          </h3>
          <p className="text-xs sm:text-sm text-muted-foreground mt-1 mb-4 max-w-xs">
            {isBn
              ? "অধ্যায়ের নামে একটি নোট বানান, তারপর খাতা-বইয়ের পৃষ্ঠা স্ক্যান বা ছবি তুলে PDF বানিয়ে নিন।"
              : "Create a note for a chapter, then add scans or photos and make a clean A4 PDF."}
          </p>
          <button
            type="button"
            onClick={() => setIsCreating(true)}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs sm:text-sm font-bold bg-blue-600 hover:bg-blue-500 text-white cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            <span>{isBn ? "প্রথম নোট তৈরি করুন" : "Create first note"}</span>
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {notes.map((note) => {
            const count = pageCounts[note.id] || 0;
            const isEditingName = renamingId === note.id;

            return (
              <div
                key={note.id}
                onClick={() => {
                  if (!isEditingName) setActiveNote(note);
                }}
                className="rounded-2xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#111827] hover:border-blue-400/60 dark:hover:border-blue-500/40 p-4 flex items-center justify-between gap-3 transition-all cursor-pointer"
              >
                <div className="flex items-center gap-3 min-w-0 flex-1">
                  <div className="w-10 h-10 rounded-xl bg-blue-500/10 text-blue-600 dark:text-blue-400 flex items-center justify-center shrink-0">
                    <BookOpen className="w-5 h-5" />
                  </div>
                  <div className="min-w-0 flex-1">
                    {isEditingName ? (
                      <div
                        className="flex items-center gap-1"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <input
                          type="text"
                          value={renameValue}
                          onChange={(e) => setRenameValue(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === "Enter") handleRenameSubmit(note.id);
                            if (e.key === "Escape") setRenamingId(null);
                          }}
                          className="input-field flex-1 min-w-0 text-sm py-1 px-2 rounded-lg"
                          autoFocus
                        />
                        <button
                          type="button"
                          onClick={() => handleRenameSubmit(note.id)}
                          className="p-1.5 rounded-lg bg-blue-600 text-white cursor-pointer"
                        >
                          <Check className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setRenamingId(null)}
                          className="p-1.5 rounded-lg text-muted-foreground cursor-pointer"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ) : (
                      <>
                        <h3 className="text-sm sm:text-base font-bold text-foreground truncate">
                          {note.title}
                        </h3>
                        <p className="text-xs text-muted-foreground mt-0.5">
                          {isBn
                            ? `${count}টি পৃষ্ঠা`
                            : `${count} ${count === 1 ? "page" : "pages"}`}
                        </p>
                      </>
                    )}
                  </div>
                </div>

                {!isEditingName && (
                  <div
                    className="flex items-center gap-1 shrink-0"
                    onClick={(e) => e.stopPropagation()}
                  >
                    <button
                      type="button"
                      onClick={() => {
                        setRenamingId(note.id);
                        setRenameValue(note.title);
                      }}
                      title={isBn ? "নাম বদলান" : "Rename"}
                      className="p-1.5 rounded-lg text-muted-foreground hover:text-foreground hover:bg-black/5 dark:hover:bg-white/5 cursor-pointer"
                    >
                      <Pencil className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDeleteNote(note)}
                      title={isBn ? "মুছুন" : "Delete"}
                      className="p-1.5 rounded-lg text-muted-foreground hover:text-rose-500 hover:bg-rose-500/10 cursor-pointer"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                    <ChevronRight className="w-4 h-4 text-muted-foreground/60 ml-0.5" />
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
