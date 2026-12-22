"use client";

import React from "react";
import { ShieldAlert } from "lucide-react";
import { useAnimateExit } from "../../hooks/useAnimateExit";

interface GuestTransitionModalProps {
  isOpen: boolean;
  onContinue: () => void;
  onCancel: () => void;
}

export default function GuestTransitionModal({
  isOpen,
  onContinue,
  onCancel,
}: GuestTransitionModalProps) {
  const modalAnim = useAnimateExit({ isOpen, durationMs: 200 });

  if (!modalAnim.shouldRender) return null;

  return (
    <div
      className={`fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-md ${
        modalAnim.isExiting ? "motion-exit-fade" : "motion-overlay"
      }`}
      role="dialog"
      aria-modal="true"
      aria-labelledby="guest-transition-title"
    >
      <div
        className={`user-menu-dropdown-box relative w-full max-w-md rounded-3xl border border-[var(--border)] bg-[var(--surface)] p-6 sm:p-7 text-center shadow-none ${
          modalAnim.isExiting ? "motion-exit-reveal" : "motion-scale-in"
        }`}
      >
        <div className="w-13 h-13 rounded-2xl bg-[var(--secondary-soft)] border border-[var(--border)] flex items-center justify-center mx-auto mb-4 text-[var(--warning)] shadow-none">
          <ShieldAlert size={26} />
        </div>

        <h3
          id="guest-transition-title"
          className="text-lg sm:text-xl font-bold mb-2 text-[var(--text)]"
        >
          Your Guest Mode Will End
        </h3>

        <p className="text-xs sm:text-sm text-[var(--text-muted)] leading-relaxed mb-6">
          Once you log in or create an account, Guest Mode will be permanently disabled for this browser profile. Your current guest data will be permanently deleted and will not be transferred to your account. This action cannot be undone.
        </p>

        <div className="flex flex-col sm:flex-row gap-3">
          <button
            type="button"
            onClick={onCancel}
            className="flex-1 py-2.5 px-4 rounded-xl text-xs sm:text-sm font-semibold text-[var(--text)] bg-[var(--surface)] hover:bg-[var(--surface-muted)] border border-[var(--border)] transition-all cursor-pointer"
          >
            Stay in Guest Mode
          </button>
          <button
            type="button"
            onClick={onContinue}
            className="btn-accent-solid flex-1 py-2.5 px-4 rounded-xl text-xs sm:text-sm font-semibold bg-[var(--primary)] hover:bg-[var(--primary-hover)] text-[var(--on-primary)] shadow-none transition-all cursor-pointer"
          >
            Continue to Login
          </button>
        </div>
      </div>
    </div>
  );
}
