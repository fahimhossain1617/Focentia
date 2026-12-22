"use client";

import React, { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Trash2, AlertTriangle } from "lucide-react";
import { useSubViewBack } from "../../hooks/useSubViewBack";

interface ConfirmDeleteModalProps {
  isOpen: boolean;
  onClose: () => void;
  onConfirm: () => void;
  title: string;
  message: string;
  confirmLabel?: string;
  cancelLabel?: string;
  isLoading?: boolean;
  isRisky?: boolean;
}

export default function ConfirmDeleteModal({
  isOpen,
  onClose,
  onConfirm,
  title,
  message,
  confirmLabel = "Delete",
  cancelLabel = "Cancel",
  isLoading = false,
  isRisky = false,
}: ConfirmDeleteModalProps) {
  const [mounted, setMounted] = useState(false);
  const confirmLockRef = useRef(false);

  useEffect(() => {
    setMounted(true);
  }, []);

  useEffect(() => {
    if (!isOpen) {
      confirmLockRef.current = false;
    }
  }, [isOpen]);

  useSubViewBack({
    active: isOpen && !isLoading,
    subViewName: "confirm-delete-modal",
    onBack: onClose,
  });

  const handleConfirmClick = () => {
    if (isLoading || confirmLockRef.current) return;
    confirmLockRef.current = true;
    onConfirm();
  };

  // Close on Escape key
  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !isLoading) {
        onClose();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isOpen, isLoading, onClose]);

  if (!isOpen || !mounted) return null;

  const modalContent = (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="confirm-delete-title"
      className="fixed inset-0 z-[9999] flex items-center justify-center p-4 bg-transparent backdrop-blur-none select-none pointer-events-auto"
      onClick={() => {
        if (!isLoading) onClose();
      }}
    >
      <div
        className="relative w-full max-w-sm rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-6 shadow-[0_12px_48px_-8px_rgba(0,0,0,0.18),0_4px_16px_rgba(0,0,0,0.06)] dark:shadow-[0_20px_60px_-15px_rgba(0,0,0,0.85),0_4px_20px_rgba(0,0,0,0.6)] flex flex-col gap-4 text-center items-center transition-all animate-in fade-in zoom-in-95 duration-150"
        onClick={(e) => e.stopPropagation()}
        style={{
          backgroundColor: "var(--surface)",
        }}
      >
        {/* Icon Badge */}
        {isRisky ? (
          <div className="w-12 h-12 rounded-2xl bg-[var(--warning)]/10 dark:bg-[var(--warning)]/15 border border-[var(--warning)]/25 text-[var(--warning)] flex items-center justify-center shrink-0">
            <AlertTriangle size={22} strokeWidth={2.2} />
          </div>
        ) : (
          <div className="w-12 h-12 rounded-2xl bg-[var(--danger)]/10 dark:bg-[var(--danger)]/15 border border-[var(--danger)]/25 text-[var(--danger)] flex items-center justify-center shrink-0">
            <Trash2 size={22} strokeWidth={2.2} />
          </div>
        )}

        {/* Text Area */}
        <div className="space-y-1.5 w-full">
          <h3
            id="confirm-delete-title"
            className="text-base font-semibold text-[var(--text)] tracking-tight"
          >
            {title}
          </h3>
          <p className="text-xs text-[var(--text-muted)] leading-relaxed px-1">
            {message}
          </p>
        </div>

        {/* Action Buttons */}
        <div className="grid grid-cols-2 gap-3 w-full pt-1">
          <button
            type="button"
            disabled={isLoading}
            onClick={onClose}
            className="w-full px-4 py-2.5 rounded-xl text-xs font-semibold text-[var(--text)] bg-[var(--surface-muted)] hover:bg-[var(--secondary-soft)] border border-[var(--border)] transition-colors cursor-pointer disabled:opacity-50 shadow-none outline-none"
          >
            {cancelLabel}
          </button>
          <button
            type="button"
            disabled={isLoading}
            onClick={handleConfirmClick}
            className="w-full px-4 py-2.5 rounded-xl text-xs font-semibold text-[var(--on-primary)] bg-[var(--danger)] hover:opacity-90 transition-all cursor-pointer flex items-center justify-center gap-1.5 disabled:opacity-50 shadow-none outline-none border-none"
          >
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );

  return typeof document !== "undefined"
    ? createPortal(modalContent, document.body)
    : modalContent;
}
