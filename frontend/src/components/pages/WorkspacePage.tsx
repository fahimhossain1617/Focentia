"use client";

import React, { useState, useEffect, useMemo, useRef } from "react";
import { useAppContext } from "../../context/AppContext";
import type { Note, NoteBlock } from "../../types";
import EmptyState from "../ui/EmptyState";
import { type GlassSearchSuggestion } from "../ui/GlassSearch";
import ActionSearchRow from "../ui/ActionSearchRow";
import NoteCard from "../workspace/NoteCard";
import NoteEditorView from "./NoteEditorView";
import ConfirmDeleteModal from "../ui/ConfirmDeleteModal";
import { Plus, FileText } from "lucide-react";
import { matchesSearchQuery } from "../../lib/search/searchMatch";


import { useSubViewBack } from "../../hooks/useSubViewBack";


export default function WorkspacePage() {
  const { state, addNote, updateNote, deleteNote, setSubViewActive } = useAppContext();
  const [mounted, setMounted] = useState(false);
  
  // View State: 'grid' or 'editor'
  const [view, setView] = useState<'grid' | 'editor'>('grid');
  const [editingNote, setEditingNote] = useState<Note | null>(null);
  const [isReadOnlyNote, setIsReadOnlyNote] = useState<boolean>(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedCategory, setSelectedCategory] = useState<string>("All");
  const [deleteTargetNote, setDeleteTargetNote] = useState<Note | null>(null);

  useEffect(() => {
    setMounted(true);

    if (typeof window !== "undefined") {
      const params = new URLSearchParams(window.location.search);
      const sharedId = params.get("shared_note");
      if (sharedId) {
        fetch(`/api/notes/shared/${encodeURIComponent(sharedId)}`)
          .then((res) => {
            if (res.ok) return res.json();
            throw new Error("Failed to load shared note");
          })
          .then((data) => {
            const noteData = data?.note || data;
            if (noteData && Array.isArray(noteData.blocks)) {
              setEditingNote({
                id: 0,
                title: noteData.title || "",
                blocks: noteData.blocks || [],
                category: noteData.category || "Personal",
                createdAt: noteData.created_at || noteData.createdAt || new Date().toISOString(),
                updatedAt: noteData.updated_at || noteData.updatedAt || new Date().toISOString(),
              });
              setIsReadOnlyNote(true);
              setView('editor');
            }
          })
          .catch((err) => {
            console.error("Error loading shared note:", err);
          });
      }
    }
  }, []);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const tryOpenFromDashboard = (noteIdRaw?: string | number | null) => {
      const targetId = Number(noteIdRaw ?? sessionStorage.getItem("focusforge_workspace_open_note"));
      if (!targetId) return;
      const found = (state.notes || []).find((n) => n && Number(n.id) === targetId);
      if (found) {
        sessionStorage.removeItem("focusforge_workspace_open_note");
        setIsReadOnlyNote(false);
        setEditingNote(found);
        setView("editor");
      }
    };
    tryOpenFromDashboard();
    const handler = (e: Event) => {
      const custom = e as CustomEvent;
      tryOpenFromDashboard(custom.detail?.noteId);
    };
    window.addEventListener("focusforge:open_workspace_note", handler);
    return () => window.removeEventListener("focusforge:open_workspace_note", handler);
  }, [state.notes]);

  useEffect(() => {
    setSubViewActive(view === 'editor');
    return () => setSubViewActive(false);
  }, [view, setSubViewActive]);

  const handleBackToGrid = React.useCallback(() => {
    setView('grid');
    setEditingNote(null);
    if (isReadOnlyNote) {
      setIsReadOnlyNote(false);
    }
  }, [isReadOnlyNote]);

  // Synchronize note editor subview with browser history and phone back gestures
  const { triggerBack: handleNoteBack } = useSubViewBack({
    active: view === 'editor',
    subViewName: 'workspace-editor',
    page: 'tasks',
    hash: '#tasks/editor',
    onBack: handleBackToGrid,
  });

  const isBn = state.lang === 'bn';

  const isTransitioningRef = useRef(false);

  const openNewNote = () => {
    if (isTransitioningRef.current) return;
    isTransitioningRef.current = true;
    setTimeout(() => { isTransitioningRef.current = false; }, 350);

    setIsReadOnlyNote(false);
    const draft = addNote({ 
      title: "", 
      blocks: [{ id: crypto.randomUUID?.() ?? Math.random().toString(36).slice(2), type: "paragraph", content: "" }],
      category: selectedCategory !== "All" ? selectedCategory : "Personal"
    });
    if (typeof window !== "undefined") {
      window.dispatchEvent(new CustomEvent("focusforge:request_vault_setup"));
    }
    setEditingNote(draft);
    setView('editor');
  };

  const openEditNote = (note: Note) => {
    if (isTransitioningRef.current) return;
    isTransitioningRef.current = true;
    setTimeout(() => { isTransitioningRef.current = false; }, 350);

    setIsReadOnlyNote(false);
    setEditingNote(note);
    setView('editor');
  };

  const editingNoteIdRef = useRef<number | null>(null);
  editingNoteIdRef.current = editingNote?.id ?? null;

  const handleUpdateNote = React.useCallback((title: string, blocks: NoteBlock[], category?: string) => {
    const currentId = editingNoteIdRef.current;
    if (currentId == null) return;
    const updates: Partial<Note> = { title, blocks };
    if (category !== undefined) updates.category = category;
    updateNote(currentId, updates);
    setEditingNote((current) => (current && current.id === currentId ? { ...current, ...updates } : current));
  }, [updateNote]);

  // Extract all categories in notes + default categories
  const categoriesList = useMemo(() => {
    const cats = new Set<string>(["All"]);
    (state.categories || ['Programming', 'Study', 'Personal', 'Project']).forEach(c => cats.add(c));
    (state.notes || []).forEach(n => { if (n?.category) cats.add(n.category); });
    return Array.from(cats);
  }, [state.categories, state.notes]);

  // Filter notes based on search & category and sort recent-first
  const filteredNotes = useMemo(() => {
    const query = (searchQuery || "").trim();
    const list = (state.notes || []).filter(note => {
      if (!note) return false;
      // Category filter
      if (selectedCategory !== "All" && (note.category || "Personal") !== selectedCategory) {
        return false;
      }
      // Search query filter
      if (!query) return true;
      if (matchesSearchQuery(note.title, query)) return true;
      if (matchesSearchQuery(note.category, query)) return true;
      const blocks = Array.isArray(note.blocks) ? note.blocks : [];
      return blocks.some(b => {
        if (!b) return false;
        if (matchesSearchQuery(b.content, query)) return true;
        if (matchesSearchQuery(b.fileName, query)) return true;
        if (matchesSearchQuery(b.caption, query)) return true;
        if (matchesSearchQuery(b.linkTitle, query)) return true;
        return false;
      });
    });

    return list.slice().sort((a, b) => {
      const timeA = new Date(a?.createdAt || a?.updatedAt || 0).getTime();
      const timeB = new Date(b?.createdAt || b?.updatedAt || 0).getTime();
      if (timeA !== timeB) return timeA - timeB;
      return (a?.id || 0) - (b?.id || 0);
    });
  }, [state.notes, searchQuery, selectedCategory]);

  const noteSuggestions = useMemo<GlassSearchSuggestion<Note>[]>(() => {
    if (!searchQuery.trim()) return [];
    return filteredNotes.slice(0, 6).map((note) => {
      const title = note.title?.trim() || (isBn ? "শিরোনামহীন নোট" : "Untitled note");
      const firstFile = (note.blocks || []).find((b) => b?.fileName)?.fileName;
      const subtitle = firstFile
        ? `${note.category || "Personal"} · ${firstFile}`
        : note.category || "Personal";
      return {
        id: String(note.id),
        title,
        subtitle,
        icon: <FileText className="w-3.5 h-3.5" />,
        data: note,
      };
    });
  }, [filteredNotes, searchQuery, isBn]);

  if (view === 'editor') {
    return (
      <div className="w-full min-h-[calc(100dvh-80px)] motion-page">
        <NoteEditorView 
          key={editingNote?.id || 'new-note'}
          note={editingNote}
          initialTitle={editingNote?.title ?? ""}
          initialBlocks={editingNote?.blocks ?? []}
          initialCategory={editingNote?.category}
          initialCreatedAt={editingNote?.createdAt}
          initialUpdatedAt={editingNote?.updatedAt}
          isReadOnly={isReadOnlyNote}
          onUpdate={isReadOnlyNote ? () => {} : handleUpdateNote}
          onDelete={() => { 
            if (isReadOnlyNote) {
              handleNoteBack();
              return;
            }
            if (editingNote) deleteNote(editingNote.id); 
            handleNoteBack(); 
          }}
          onBack={handleNoteBack}
        />
      </div>
    );
  }

  return (
    <div className="motion-page w-full flex flex-col relative pb-16">
      
      {/* Header section */}
      <div className="flex flex-col gap-3.5 mb-5">
        <div className="flex flex-col">
          <div className="flex items-center gap-2">
            <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-foreground">
              {isBn ? "নোটস ও ফাইলস" : "Notes & Files"}
            </h1>
            <span className="text-xs sm:text-sm font-semibold text-muted-foreground ml-1">
              ({(state.notes || []).length} {isBn ? "টি নোট" : ((state.notes || []).length === 1 ? "note" : "notes")})
            </span>
          </div>
          <p className="text-xs sm:text-sm text-muted-foreground mt-0.5 font-normal">
            {isBn 
              ? "আপনার আইডিয়া, কোড, ডকুমেন্ট ও ফাইল এক জায়গায় সাজিয়ে রাখুন" 
              : "Capture ideas, code, documents, and rich notes in one focused space."}
          </p>
        </div>

        <ActionSearchRow
          actionLabel={isBn ? "নতুন নোট" : "New Note"}
          onAction={openNewNote}
          searchValue={searchQuery}
          onSearchChange={setSearchQuery}
          searchPlaceholder={isBn ? "নোট অথবা ফাইল খুঁজুন..." : "Search notes or files..."}
          lang={isBn ? "bn" : "en"}
          suggestions={noteSuggestions}
          onSelectSuggestion={(item) => openEditNote(item.data)}
        />
      </div>

      {/* Category Pills Filter */}
      <div className="flex items-center gap-1.5 overflow-x-auto custom-scrollbar pb-3 mb-6">
        {categoriesList.map((cat) => {
          const isSelected = selectedCategory === cat;
          return (
            <button
              key={cat}
              type="button"
              onClick={() => setSelectedCategory(cat)}
              className={`px-3.5 py-1.5 rounded-xl text-xs font-bold whitespace-nowrap transition-all cursor-pointer ${
                isSelected
                  ? "bg-[var(--primary)] text-[var(--on-primary)] shadow-none"
                  : "bg-[var(--surface-muted)] text-[var(--text-muted)] hover:bg-[var(--primary-soft)] hover:text-[var(--text)] border border-[var(--border)]"
              }`}
            >
              {cat === "All" ? (isBn ? "সবগুলো" : "All") : cat}
            </button>
          );
        })}
      </div>

      {/* Grid Content */}
      <div className="flex-1">
        {filteredNotes.length === 0 ? (
          <EmptyState
            title={isBn ? "কোনো নোট পাওয়া যায়নি" : "No notes found"}
            description={
              searchQuery 
                ? (isBn ? "অনুসন্ধান পরিবর্তন করে আবার চেষ্টা করুন।" : "Try adjusting your search query.")
                : (isBn ? "আপনি এখনও কোনো নোট তৈরি করেননি।" : "You haven't created any notes yet.")
            }
            action={{ 
              label: isBn ? "নতুন নোট তৈরি করুন" : "Create Note", 
              onClick: openNewNote 
            }}
          />
        ) : (
          <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-3 sm:gap-4.5 pt-1 motion-stagger">
            {filteredNotes.map((note) => (
              <NoteCard
                key={note.id}
                note={note}
                onEdit={openEditNote}
                onDelete={() => setDeleteTargetNote(note)}
                onToggleDashboard={(n) => updateNote(n.id, { showOnDashboard: !n.showOnDashboard })}
              />
            ))}
          </div>
        )}
      </div>

      <ConfirmDeleteModal
        isOpen={Boolean(deleteTargetNote)}
        onClose={() => setDeleteTargetNote(null)}
        onConfirm={() => {
          if (deleteTargetNote) {
            deleteNote(deleteTargetNote.id);
          }
          setDeleteTargetNote(null);
        }}
        title={isBn ? "নোট ও ফোল্ডার মুছবেন?" : "Delete Note & Files?"}
        message={
          isBn
            ? `"${deleteTargetNote?.title?.trim() || "শিরোনামহীন নোট"}" এবং এর ভেতরের সব নোট ও সংযুক্ত ফাইল স্থায়ীভাবে মুছে যাবে। আপনি কি নিশ্চিত?`
            : `This will permanently delete "${deleteTargetNote?.title?.trim() || "Untitled Note"}" along with all notes and attached files inside it.`
        }
        confirmLabel={isBn ? "মুছুন" : "Delete"}
        cancelLabel={isBn ? "বাতিল" : "Cancel"}
      />
    </div>
  );
}
