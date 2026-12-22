"use client";

import React, { useState, useEffect, useCallback } from "react";
import { BarChart3, TrendingUp, CheckCircle, XCircle, Clock } from "lucide-react";
import { adminApiClient } from "../../../services/adminApiClient";
import { ProductAnalyticsData, TimeRangeFilter } from "../../../types/admin";
import { AdminLoadingView, AdminUnconnectedView, AdminErrorView } from "../AdminStateViews";

export function AnalyticsSection() {
  const [range, setRange] = useState<TimeRangeFilter>("7d");
  const cachedInitial = adminApiClient.getCached<ProductAnalyticsData>(`/api/admin/analytics?range=7d`);
  const [loading, setLoading] = useState(!cachedInitial);
  const [error, setError] = useState<string | null>(null);
  const [isUnconnected, setIsUnconnected] = useState(false);
  const [data, setData] = useState<ProductAnalyticsData | null>(cachedInitial?.data || null);

  const fetchAnalytics = useCallback(async () => {
    const url = `/api/admin/analytics?range=${encodeURIComponent(range)}`;
    const cached = adminApiClient.getCached<ProductAnalyticsData>(url);
    if (!cached) {
      setLoading(true);
    }
    setError(null);
    setIsUnconnected(false);
    try {
      const res = await adminApiClient.getAnalytics(range);
      if (res.status === "not_connected") {
        setIsUnconnected(true);
      } else if (res.success && res.data) {
        setData(res.data);
      } else {
        setError(res.error || "Failed to load product analytics");
      }
    } catch (err: any) {
      setError(err?.message || "Failed to connect to analytics API");
    } finally {
      setLoading(false);
    }
  }, [range]);

  useEffect(() => {
    fetchAnalytics();
  }, [fetchAnalytics]);

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-[var(--text)]">
            Product Analytics
          </h1>
          <p className="text-xs sm:text-sm text-[var(--text-muted)] mt-0.5">
            Adoption, repeat usage, and performance across existing Focentia features.
          </p>
        </div>

        <div className="flex items-center gap-1 p-1 bg-[var(--primary-soft)] rounded-xl self-start sm:self-auto">
          {(["24h", "7d", "30d"] as TimeRangeFilter[]).map((r) => (
            <button
              key={r}
              type="button"
              onClick={() => setRange(r)}
              className={`px-3 py-1 text-xs font-semibold rounded-lg transition-colors cursor-pointer ${
                range === r
                  ? "bg-[var(--primary)] text-[var(--on-primary)] shadow-sm"
                  : "bg-transparent text-[var(--text)]"
              }`}
            >
              {r.toUpperCase()}
            </button>
          ))}
        </div>
      </div>

      {loading && <AdminLoadingView message="Aggregating feature analytics..." />}
      {isUnconnected && (
        <AdminUnconnectedView endpoint="/api/admin/analytics" onRetry={fetchAnalytics} />
      )}
      {error && !isUnconnected && (
        <AdminErrorView error={error} onRetry={fetchAnalytics} />
      )}

      {data && !loading && (
        <div className="space-y-4">
          <div className="p-4 rounded-2xl bg-[var(--surface)] border border-[var(--border)] flex items-center justify-between">
            <div>
              <span className="text-xs text-[var(--text-muted)]">Total Meaningful Actions</span>
              <p className="text-2xl font-bold text-[var(--text)] mt-0.5">{data.totalActions}</p>
            </div>
            <div className="text-right">
              <span className="text-xs text-[var(--text-muted)]">Active Window</span>
              <p className="text-sm font-semibold text-[var(--secondary-ink)] mt-0.5">{range.toUpperCase()}</p>
            </div>
          </div>

          {/* Features Table */}
          <div className="rounded-2xl bg-[var(--surface)] border border-[var(--border)] overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-[var(--border)] bg-[var(--surface-muted)] text-[var(--text-muted)] font-semibold">
                    <th className="py-3 px-4">Feature</th>
                    <th className="py-3 px-4">Interactions</th>
                    <th className="py-3 px-4">Active Users</th>
                    <th className="py-3 px-4">Repeat Usage</th>
                    <th className="py-3 px-4">Success / Fail</th>
                    <th className="py-3 px-4">Avg Latency</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border)]">
                  {data.features.map((feat) => (
                    <tr key={feat.featureId} className="hover:bg-[var(--surface-muted)]">
                      <td className="py-3 px-4 font-semibold text-[var(--text)]">
                        {feat.featureName}
                      </td>
                      <td className="py-3 px-4 font-mono font-medium">{feat.totalInteractions}</td>
                      <td className="py-3 px-4 font-mono">{feat.activeUsers}</td>
                      <td className="py-3 px-4">
                        <span className="px-2 py-0.5 rounded-full bg-[var(--secondary-soft)] text-[var(--secondary-ink)] font-semibold text-[11px]">
                          {feat.repeatUsagePercent}%
                        </span>
                      </td>
                      <td className="py-3 px-4 font-mono">
                        <span className="text-[var(--success)] font-semibold">{feat.successCount}</span>
                        {" / "}
                        <span className="text-[var(--danger)] font-semibold">{feat.failureCount}</span>
                      </td>
                      <td className="py-3 px-4 font-mono text-[var(--text-muted)]">
                        {feat.averageLatencyMs ? `${feat.averageLatencyMs}ms` : "—"}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
