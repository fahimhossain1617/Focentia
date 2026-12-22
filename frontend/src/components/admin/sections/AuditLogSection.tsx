"use client";

import React, { useState, useEffect, useCallback } from "react";
import { ScrollText, ChevronLeft, ChevronRight, User, ShieldCheck } from "lucide-react";
import { adminApiClient } from "../../../services/adminApiClient";
import { AuditLogEntry, PaginatedResult } from "../../../types/admin";
import { AdminLoadingView, AdminUnconnectedView, AdminErrorView, AdminEmptyView } from "../AdminStateViews";

export function AuditLogSection() {
  const [data, setData] = useState<PaginatedResult<AuditLogEntry> | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [isUnconnected, setIsUnconnected] = useState(false);
  const [page, setPage] = useState(1);

  const fetchAuditLog = useCallback(async () => {
    setLoading(true);
    setError(null);
    setIsUnconnected(false);
    try {
      const res = await adminApiClient.getAuditLog({ page, pageSize: 25 });
      if (res.status === "not_connected") {
        setIsUnconnected(true);
      } else if (res.success && res.data) {
        setData(res.data);
      } else {
        setError(res.error || "Failed to load audit log");
      }
    } catch (err: any) {
      setError(err?.message || "Failed to connect to audit log API");
    } finally {
      setLoading(false);
    }
  }, [page]);

  useEffect(() => {
    fetchAuditLog();
  }, [fetchAuditLog]);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-[var(--text)]">
          Admin Activity & Audit Log
        </h1>
        <p className="text-xs sm:text-sm text-[var(--text-muted)] mt-0.5">
          Immutable log of all administrative actions, feature flag alterations, and user suspensions.
        </p>
      </div>

      {loading && <AdminLoadingView message="Loading audit log records..." />}
      {isUnconnected && (
        <AdminUnconnectedView endpoint="/api/admin/audit-log" onRetry={fetchAuditLog} />
      )}
      {error && !isUnconnected && (
        <AdminErrorView error={error} onRetry={fetchAuditLog} />
      )}

      {data && !loading && (
        <div className="space-y-4">
          {data.items.length === 0 ? (
            <AdminEmptyView title="Audit log is empty" description="No administrative changes recorded yet." />
          ) : (
            <div className="rounded-2xl bg-[var(--surface)] border border-[var(--border)] overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-[var(--border)] bg-[var(--surface-muted)] text-[var(--text-muted)] font-semibold">
                      <th className="py-3 px-4">Timestamp</th>
                      <th className="py-3 px-4">Admin Email</th>
                      <th className="py-3 px-4">Action</th>
                      <th className="py-3 px-4">Target Resource</th>
                      <th className="py-3 px-4">Details</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--border)]">
                    {data.items.map((entry) => (
                      <tr key={entry.id} className="hover:bg-[var(--surface-muted)]">
                        <td className="py-3 px-4 text-[var(--text-muted)] whitespace-nowrap font-mono">
                          {new Date(entry.timestamp).toLocaleString()}
                        </td>
                        <td className="py-3 px-4 font-semibold text-[var(--text)]">
                          {entry.adminEmail}
                        </td>
                        <td className="py-3 px-4">
                          <span className="px-2 py-0.5 rounded-full bg-[var(--secondary-soft)] text-[var(--secondary-ink)] font-semibold text-[10px] uppercase">
                            {entry.action}
                          </span>
                        </td>
                        <td className="py-3 px-4 font-mono text-[var(--text-muted)]">
                          {entry.targetResource} {entry.targetId ? `(#${entry.targetId.slice(0, 8)})` : ""}
                        </td>
                        <td className="py-3 px-4 text-[var(--text-muted)] max-w-xs truncate font-mono text-[11px]">
                          {entry.details ? JSON.stringify(entry.details) : "—"}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {/* Pagination */}
              <div className="p-3 border-t border-[var(--border)] flex items-center justify-between text-xs text-[var(--text-muted)]">
                <span>
                  Showing page {data.page} of {Math.ceil(data.total / data.pageSize) || 1}
                </span>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    disabled={data.page <= 1}
                    onClick={() => setPage((p) => Math.max(1, p - 1))}
                    className="p-1.5 rounded-lg border border-[var(--border)] disabled:opacity-40 disabled:cursor-not-allowed hover:bg-[var(--surface-muted)]"
                  >
                    <ChevronLeft size={14} />
                  </button>
                  <button
                    type="button"
                    disabled={!data.hasMore}
                    onClick={() => setPage((p) => p + 1)}
                    className="p-1.5 rounded-lg border border-[var(--border)] disabled:opacity-40 disabled:cursor-not-allowed hover:bg-[var(--surface-muted)]"
                  >
                    <ChevronRight size={14} />
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
