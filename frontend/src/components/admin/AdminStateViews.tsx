"use client";

import React from "react";
import { AlertCircle, RefreshCw, Database, ShieldAlert, Inbox, ArrowLeft } from "lucide-react";
import Link from "next/link";
import { AdminOrbLoader } from "./AdminOrbLoader";

export function AdminLoadingView({
  fullScreen = false,
}: {
  message?: string;
  fullScreen?: boolean;
}) {
  return (
    <div
      className={`flex flex-col items-center justify-center w-full p-6 text-center ${
        fullScreen ? "min-h-screen min-h-dvh" : "min-h-[340px] sm:min-h-[400px]"
      }`}
    >
      <AdminOrbLoader size={140} />
    </div>
  );
}

export function AdminUnconnectedView({
  endpoint,
  onRetry,
}: {
  endpoint: string;
  onRetry?: () => void;
}) {
  return (
    <div className="flex flex-col items-center justify-center min-h-[360px] w-full p-6 text-center bg-[var(--surface)] rounded-2xl border border-dashed border-[var(--border)] shadow-none my-4">
      <div className="w-12 h-12 rounded-2xl bg-[var(--warning)]/10 border border-[var(--warning)]/25 flex items-center justify-center text-[var(--warning)] mb-3.5">
        <Database size={24} strokeWidth={2} />
      </div>
      <h3 className="text-base font-bold text-[var(--text)]">
        Backend Data Source Not Connected
      </h3>
      <p className="text-xs text-[var(--text-muted)] max-w-md mt-1.5 leading-relaxed">
        This section is fully wired to <code className="px-1.5 py-0.5 rounded bg-[var(--surface-muted)] font-mono text-[11px] text-[var(--secondary-ink)]">{endpoint}</code>.
        The backend API handler and database migrations are scheduled for Part 2 & Part 3.
      </p>
      <div className="flex items-center gap-2 mt-4">
        {onRetry && (
          <button
            type="button"
            onClick={onRetry}
            className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold bg-[var(--primary)] hover:bg-[var(--primary-hover)] text-[var(--on-primary)] transition-colors cursor-pointer shadow-none"
          >
            <RefreshCw size={14} />
            <span>Retry Connection</span>
          </button>
        )}
      </div>
    </div>
  );
}

export function AdminDeniedView() {
  return (
    <div className="flex flex-col items-center justify-center min-h-[70vh] w-full p-6 text-center">
      <div className="w-12 h-12 rounded-2xl bg-[var(--surface-muted)] flex items-center justify-center text-[var(--text-muted)] mb-3">
        <ShieldAlert size={24} strokeWidth={1.8} />
      </div>
      <h2 className="text-lg font-bold text-[var(--text)]">
        Page Not Available
      </h2>
      <p className="text-xs text-[var(--text-muted)] mt-1 max-w-sm">
        The requested URL was not found or is not accessible.
      </p>
      <Link
        href="/"
        className="mt-4 flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-semibold bg-[var(--primary)] hover:bg-[var(--primary-hover)] text-[var(--on-primary)] transition-colors cursor-pointer shadow-none"
      >
        <ArrowLeft size={14} />
        <span>Return to Focentia</span>
      </Link>
    </div>
  );
}

export function AdminErrorView({
  error,
  onRetry,
}: {
  error?: string;
  onRetry?: () => void;
}) {
  return (
    <div className="flex flex-col items-center justify-center min-h-[300px] w-full p-6 text-center bg-[var(--danger)]/10 rounded-2xl border border-[var(--danger)]/30 my-4">
      <div className="w-10 h-10 rounded-2xl bg-[var(--danger)]/15 text-[var(--danger)] flex items-center justify-center mb-2.5">
        <AlertCircle size={20} />
      </div>
      <h3 className="text-sm font-bold text-[var(--danger)]">Failed to Load Section Data</h3>
      <p className="text-xs text-[var(--danger)] mt-1 max-w-md">
        {error || "An unexpected error occurred while communicating with the admin backend."}
      </p>
      {onRetry && (
        <button
          type="button"
          onClick={onRetry}
          className="mt-3.5 flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold bg-[var(--danger)] hover:opacity-90 text-[var(--on-primary)] transition-colors cursor-pointer"
        >
          <RefreshCw size={13} />
          <span>Try Again</span>
        </button>
      )}
    </div>
  );
}

export function AdminEmptyView({
  title = "No records found",
  description = "No items match your active filters or range.",
}: {
  title?: string;
  description?: string;
}) {
  return (
    <div className="flex flex-col items-center justify-center min-h-[220px] w-full p-6 text-center bg-[var(--surface)] rounded-2xl border border-[var(--border)] my-3">
      <div className="w-10 h-10 rounded-2xl bg-[var(--surface-muted)] text-[var(--text-muted)] flex items-center justify-center mb-2">
        <Inbox size={20} strokeWidth={1.8} />
      </div>
      <h4 className="text-sm font-semibold text-[var(--text)]">{title}</h4>
      <p className="text-xs text-[var(--text-muted)] mt-0.5 max-w-sm">{description}</p>
    </div>
  );
}
