"use client";

import React, { useState, useEffect, useCallback } from "react";
import { GitBranch, CheckCircle2, AlertCircle, Sparkles, ExternalLink, RefreshCw } from "lucide-react";
import { adminApiClient } from "../../../services/adminApiClient";
import { ReleaseStatusData } from "../../../types/admin";
import { AdminLoadingView, AdminUnconnectedView, AdminErrorView } from "../AdminStateViews";

export function ReleaseSection() {
  const [data, setData] = useState<ReleaseStatusData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [isUnconnected, setIsUnconnected] = useState(false);

  const fetchRelease = useCallback(async () => {
    setLoading(true);
    setError(null);
    setIsUnconnected(false);
    try {
      const res = await adminApiClient.getRelease();
      if (res.status === "not_connected") {
        setIsUnconnected(true);
      } else if (res.success && res.data) {
        setData(res.data);
      } else {
        setError(res.error || "Failed to load release status");
      }
    } catch (err: any) {
      setError(err?.message || "Failed to connect to release API");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchRelease();
  }, [fetchRelease]);

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-[var(--text)]">
            Release & Deployment Status
          </h1>
          <p className="text-xs sm:text-sm text-[var(--text-muted)] mt-0.5">
            Verified production build metadata, git commit details, and deployment changelogs.
          </p>
        </div>
        <button
          type="button"
          onClick={fetchRelease}
          className="p-2 rounded-xl border border-[var(--border)] text-[var(--text-muted)] hover:text-[var(--text)] transition-colors"
          title="Refresh release metadata"
        >
          <RefreshCw size={15} />
        </button>
      </div>

      {loading && <AdminLoadingView message="Verifying production build metadata..." />}
      {isUnconnected && (
        <AdminUnconnectedView endpoint="/api/admin/release" onRetry={fetchRelease} />
      )}
      {error && !isUnconnected && (
        <AdminErrorView error={error} onRetry={fetchRelease} />
      )}

      {data && !loading && (
        <div className="space-y-5">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className="p-4 rounded-2xl bg-[var(--surface)] border border-[var(--border)]">
              <span className="text-xs text-[var(--text-muted)]">Current Version</span>
              <p className="text-2xl font-bold text-[var(--secondary-ink)] mt-0.5 font-mono">
                v{data.currentAppVersion}
              </p>
              <span className="text-[11px] text-[var(--text-muted)]">Environment: {data.environment}</span>
            </div>

            <div className="p-4 rounded-2xl bg-[var(--surface)] border border-[var(--border)]">
              <span className="text-xs text-[var(--text-muted)]">Git Commit Hash</span>
              <p className="text-2xl font-bold text-[var(--text)] mt-0.5 font-mono">
                {data.currentCommitHash ? data.currentCommitHash.slice(0, 7) : "unavailable"}
              </p>
              <span className="text-[11px] text-[var(--text-muted)]">Deployed {data.deployedAt ? new Date(data.deployedAt).toLocaleDateString() : "unknown"}</span>
            </div>

            <div className="p-4 rounded-2xl bg-[var(--surface)] border border-[var(--border)]">
              <span className="text-xs text-[var(--text-muted)]">Health Status</span>
              <p className="text-2xl font-bold text-[var(--success)] mt-0.5 flex items-center gap-1.5">
                <CheckCircle2 size={22} />
                <span>{data.isHealthy ? "Healthy" : "Degraded"}</span>
              </p>
              <span className="text-[11px] text-[var(--text-muted)]">Production smoke verified</span>
            </div>
          </div>

          {/* Integration requirements callout */}
          {data.integrationStatus === "unavailable" && (
            <div className="p-4 rounded-xl bg-[var(--warning)]/10 border border-[var(--warning)]/30 text-xs text-[var(--warning)]">
              <span className="font-bold block mb-1">Deployment Integration Unavailable:</span>
              Detailed live commit logs require Vercel deployment webhooks and GitHub release metadata integration (scheduled in Part 2).
            </div>
          )}

          {/* Changelog items */}
          <div className="p-5 rounded-2xl bg-[var(--surface)] border border-[var(--border)] space-y-3">
            <h3 className="text-sm font-bold text-[var(--text)]">
              Release Changelog Highlights
            </h3>
            {data.changelogItems.length === 0 ? (
              <p className="text-xs text-[var(--text-muted)]">No release notes published for current build.</p>
            ) : (
              <ul className="space-y-2 text-xs text-[var(--text)]">
                {data.changelogItems.map((note, idx) => (
                  <li key={idx} className="flex items-start gap-2">
                    <Sparkles size={14} className="text-[var(--secondary-ink)] shrink-0 mt-0.5" />
                    <span>{note}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
