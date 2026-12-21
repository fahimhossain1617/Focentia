"use client";

import { useAppContext } from "../../context/AppContext";
import { useState, useEffect } from "react";
import { CheckCircle2, Info, AlertCircle } from "lucide-react";

export default function Toast() {
  const { toasts } = useAppContext();

  return (
    <div
      className="fixed bottom-[calc(5.75rem+env(safe-area-inset-bottom,16px))] md:bottom-6 right-4 sm:right-6 z-[10001] flex flex-col gap-2.5 pointer-events-none max-w-[calc(100vw-2rem)]"
      role="status"
      aria-live="polite"
    >
      {toasts.map((toast) => (
        <ToastItem
          key={toast.id}
          message={toast.message}
          type={toast.type}
          durationMs={toast.durationMs}
          action={toast.action}
        />
      ))}
    </div>
  );
}

function ToastItem({
  message,
  type,
  durationMs,
  action,
}: {
  message: string;
  type: string;
  durationMs?: number;
  action?: { label: string; onClick: () => void };
}) {
  const [isExiting, setIsExiting] = useState(false);

  useEffect(() => {
    const visibleMs = Math.max(800, (durationMs ?? 2800) - 350);
    const timer = setTimeout(() => {
      setIsExiting(true);
    }, visibleMs);
    return () => clearTimeout(timer);
  }, [durationMs]);

  return (
    <div
      style={{ animationDuration: "250ms" }}
      className={`${isExiting ? "motion-exit-toast" : "motion-toast"} app-toast app-toast--${type} flex items-center gap-3 px-4 py-3 rounded-2xl bg-[var(--color-surface)] border ${
        type === "error"
          ? "border-[#D95C68] text-[var(--color-foreground)]"
          : "border-[var(--color-border)] text-[var(--color-foreground)]"
      } shadow-md pointer-events-auto max-w-sm`}
    >
      {/* Icon */}
      <div className="shrink-0">
        {type === "error" ? (
          <div className="w-6 h-6 rounded-full flex items-center justify-center text-[#D95C68]">
            <AlertCircle size={20} strokeWidth={2.5} />
          </div>
        ) : type === "info" ? (
          <div className="w-6 h-6 rounded-full flex items-center justify-center text-[var(--color-accent)]">
            <Info size={20} strokeWidth={2.5} />
          </div>
        ) : (
          <div className="w-6 h-6 rounded-full bg-[#2E9B73]/15 flex items-center justify-center text-[#2E9B73]">
            <CheckCircle2 size={20} strokeWidth={2.5} className="text-[#2E9B73]" />
          </div>
        )}
      </div>

      {/* Message Content */}
      <div className="flex flex-col min-w-0 flex-1">
        <span className="text-xs sm:text-sm font-semibold text-[var(--color-foreground)] leading-snug">
          {message}
        </span>
      </div>

      {action && (
        <button
          type="button"
          onClick={action.onClick}
          className="shrink-0 px-2.5 py-1 rounded-lg text-xs font-bold text-[var(--color-accent)] hover:bg-[var(--color-surface-hover)] transition-colors cursor-pointer active:scale-[0.95]"
        >
          {action.label}
        </button>
      )}
    </div>
  );
}
