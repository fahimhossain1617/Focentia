"use client";

import React, { Component, ErrorInfo, ReactNode } from "react";
import { AlertCircle, RefreshCw, Home, ChevronDown, ChevronUp, Copy, Check } from "lucide-react";
import { telemetryClient } from "../../services/telemetry/telemetryClient";

interface Props {
  children: ReactNode;
  fallbackPage?: string;
  onNavigateHome?: () => void;
  lang?: string;
}

interface DiagnosticInfo {
  timestamp: string;
  page: string;
  name: string;
  message: string;
  component: string;
}

interface State {
  hasError: boolean;
  error: Error | null;
  diagnostic: DiagnosticInfo | null;
  showDetails: boolean;
  copied: boolean;
}

export default class PageErrorBoundary extends Component<Props, State> {
  constructor(props: Props) {
    super(props);
    this.state = {
      hasError: false,
      error: null,
      diagnostic: null,
      showDetails: false,
      copied: false,
    };
  }

  static getDerivedStateFromError(error: Error): Partial<State> {
    return { hasError: true, error };
  }

  componentDidCatch(error: Error, errorInfo: ErrorInfo) {
    console.warn("[PageErrorBoundary caught an error]:", error, errorInfo);

    try {
      const topComponent =
        errorInfo?.componentStack
          ?.trim()
          .split("\n")
          .map((l) => l.trim())
          .filter(Boolean)
          .slice(0, 2)
          .join(" -> ") || "unknown";

      const diag: DiagnosticInfo = {
        timestamp: new Date().toISOString(),
        page: this.props.fallbackPage || "active_view",
        name: error?.name || "Error",
        message: (error?.message || "Unknown runtime exception").slice(0, 300),
        component: topComponent,
      };

      this.setState({ diagnostic: diag });

      if (typeof window !== "undefined") {
        try {
          sessionStorage.setItem("focentia_last_runtime_diagnostic", JSON.stringify(diag));
        } catch {}

        try {
          const rawHistory = localStorage.getItem("focentia_diagnostic_history");
          const history = rawHistory ? JSON.parse(rawHistory) : [];
          const updated = [diag, ...history.filter(Boolean)].slice(0, 5);
          localStorage.setItem("focentia_diagnostic_history", JSON.stringify(updated));
        } catch {}

        // Forward to client-side telemetry queue
        telemetryClient.trackError(error, {
          route: this.props.fallbackPage || "active_view",
          feature: "error_boundary",
          severity: "high",
          handled: true,
          componentStack: errorInfo?.componentStack || undefined,
        });
      }
    } catch {
      // Safe fallback: never throw inside error handler
    }
  }

  handleReset = () => {
    const error = this.state.error;
    const isChunkLoadError = Boolean(
      error?.name === "ChunkLoadError" ||
      error?.message?.includes("Loading chunk") ||
      error?.message?.includes("Failed to fetch") ||
      error?.message?.includes("dynamically imported module") ||
      error?.message?.includes("Unexpected token '<'")
    );

    if (isChunkLoadError && typeof window !== "undefined") {
      try {
        if (typeof caches !== "undefined") {
          caches.keys().then((keys) => Promise.all(keys.map((k) => caches.delete(k)))).catch(() => {});
        }
      } catch {}
      window.location.reload();
      return;
    }

    this.setState({ hasError: false, error: null, diagnostic: null, showDetails: false });
  };

  handleCopyDiagnostic = () => {
    const { diagnostic } = this.state;
    if (!diagnostic) return;
    const text = `Focentia Error Report\nPage: ${diagnostic.page}\nError: ${diagnostic.name}: ${diagnostic.message}\nComponent: ${diagnostic.component}\nTime: ${diagnostic.timestamp}`;
    try {
      if (typeof navigator !== "undefined" && navigator.clipboard) {
        navigator.clipboard.writeText(text).then(() => {
          this.setState({ copied: true });
          setTimeout(() => this.setState({ copied: false }), 2000);
        });
      }
    } catch {}
  };

  render() {
    if (this.state.hasError) {
      const isBn = this.props.lang === "bn";
      const { diagnostic, showDetails, copied } = this.state;

      return (
        <div className="w-full flex-1 flex flex-col items-center justify-center p-6 text-center my-auto min-h-[360px]">
          <div className="max-w-md w-full p-6 sm:p-8 rounded-3xl bg-[var(--surface)] border border-[var(--border)] shadow-xl backdrop-blur-xl flex flex-col items-center">
            <div className="w-12 h-12 rounded-2xl bg-[var(--warning)]/10 dark:bg-[var(--warning)]/20 text-[var(--warning)] flex items-center justify-center mb-4 border border-[var(--warning)]/20">
              <AlertCircle size={24} />
            </div>

            <h3 className="text-lg sm:text-xl font-bold text-[var(--text)] mb-2">
              {isBn ? "এই পেজটি লোড হতে সমস্যা হয়েছে" : "This page encountered an issue"}
            </h3>

            <p className="text-xs sm:text-sm text-[var(--text-muted)] mb-6 leading-relaxed">
              {isBn
                ? "আপনার ডেটা সম্পূর্ণ সুরক্ষিত আছে। আপনি পেজটি পুনরায় চেষ্টা করতে পারেন অথবা ড্যাশবোর্ডে ফিরে যেতে পারেন।"
                : "Your data is completely safe. You can try reloading this page or return to your dashboard."}
            </p>

            <div className="flex items-center gap-3 w-full">
              <button
                type="button"
                onClick={this.handleReset}
                className="flex-1 py-2.5 px-4 rounded-xl text-xs sm:text-sm font-semibold bg-[var(--primary)] hover:bg-[var(--primary-hover)] text-[var(--on-primary)] transition-all flex items-center justify-center gap-2 cursor-pointer shadow-sm"
              >
                <RefreshCw size={15} />
                <span>{isBn ? "পুনরায় চেষ্টা করুন" : "Try again"}</span>
              </button>

              {this.props.onNavigateHome && (
                <button
                  type="button"
                  onClick={() => {
                    this.handleReset();
                    this.props.onNavigateHome?.();
                  }}
                  className="py-2.5 px-4 rounded-xl text-xs sm:text-sm font-semibold bg-[var(--surface-muted)] hover:bg-[var(--secondary-soft)] text-[var(--text)] border border-[var(--border)] transition-all flex items-center justify-center gap-2 cursor-pointer"
                >
                  <Home size={15} />
                  <span>{isBn ? "হোম" : "Home"}</span>
                </button>
              )}
            </div>

            {/* Diagnostic Details Accordion */}
            {diagnostic && (
              <div className="w-full mt-4 pt-3 border-t border-[var(--border)] flex flex-col items-center">
                <button
                  type="button"
                  onClick={() => this.setState({ showDetails: !showDetails })}
                  className="text-[11px] font-medium text-[var(--text-muted)] hover:text-[var(--text)] flex items-center gap-1.5 transition-colors cursor-pointer"
                >
                  <span>{isBn ? (showDetails ? "বিবরণ লুকান" : "ত্রুটির বিবরণ দেখুন") : (showDetails ? "Hide details" : "Show error details")}</span>
                  {showDetails ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
                </button>

                {showDetails && (
                  <div className="w-full mt-2.5 p-3 rounded-xl bg-[var(--surface-muted)] border border-[var(--border)] text-left text-[11px] font-mono text-[var(--text-muted)] overflow-x-auto space-y-1">
                    <div><span className="text-[var(--text-muted)]">Page:</span> {diagnostic.page}</div>
                    <div><span className="text-[var(--text-muted)]">Error:</span> {diagnostic.name}: {diagnostic.message}</div>
                    {diagnostic.component && <div><span className="text-[var(--text-muted)]">Stack:</span> {diagnostic.component}</div>}
                    <div className="pt-2 flex justify-end">
                      <button
                        type="button"
                        onClick={this.handleCopyDiagnostic}
                        className="py-1 px-2.5 rounded-lg text-[10px] font-semibold bg-[var(--secondary-soft)] text-[var(--secondary-ink)] hover:bg-[var(--primary-soft)] transition-all flex items-center gap-1 cursor-pointer"
                      >
                        {copied ? <Check size={11} /> : <Copy size={11} />}
                        <span>{isBn ? (copied ? "কপি হয়েছে!" : "রিপোর্ট কপি করুন") : (copied ? "Copied!" : "Copy Report")}</span>
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
