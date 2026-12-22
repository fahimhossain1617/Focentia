"use client";

import React, { useState } from "react";
import { Bot } from "lucide-react";
import FocusForgeAIAssistant from "./FocusForgeAIAssistant";
import { useKeyboardShortcut } from "@/hooks/useKeyboardShortcut";

export default function FocentiaAIModal() {
  const [isOpen, setIsOpen] = useState(false);

  // Shortcut: Ctrl+J or Cmd+J to toggle AI Assistant
  useKeyboardShortcut("j", () => setIsOpen((prev) => !prev), { ctrl: true });

  return (
    <>
      {/* Floating AI Action Button (Bottom Right) */}
      <button
        onClick={() => setIsOpen(true)}
        className="fixed bottom-6 right-6 z-40 flex items-center gap-2 px-3.5 py-2.5 rounded-full bg-[var(--primary)] hover:bg-[var(--primary-hover)] text-[var(--on-primary)] border border-[var(--border)] transition-all hover:scale-105 group cursor-pointer"
        title="Focentia AI Intelligence (Ctrl+J)"
      >
        <Bot className="w-4 h-4 animate-pulse group-hover:rotate-12 transition-transform" />
        <span className="text-xs font-semibold tracking-wide hidden sm:inline">
          Focentia AI
        </span>
        <kbd className="hidden md:inline-block text-[10px] px-1.5 py-0.5 rounded bg-[var(--primary-hover)] text-[var(--on-primary)] border border-[var(--border)] font-mono">
          ^J
        </kbd>
      </button>

      {/* Modal Popup */}
      {isOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 md:p-6 bg-black/70 backdrop-blur-md fade-in">
          <div
            className="w-full max-w-4xl max-h-[92vh] overflow-y-auto rounded-2xl shadow-2xl scale-in"
            onClick={(e) => e.stopPropagation()}
          >
            <FocusForgeAIAssistant onClose={() => setIsOpen(false)} />
          </div>
        </div>
      )}
    </>
  );
}
