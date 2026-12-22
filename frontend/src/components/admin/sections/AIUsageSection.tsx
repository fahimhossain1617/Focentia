"use client";

import React, { useState, useEffect, useCallback } from "react";
import { Bot, DollarSign, AlertCircle, TrendingUp, Cpu, Info } from "lucide-react";
import { adminApiClient } from "../../../services/adminApiClient";
import { AIUsageData, TimeRangeFilter } from "../../../types/admin";
import { AdminLoadingView, AdminUnconnectedView, AdminErrorView } from "../AdminStateViews";

export function AIUsageSection() {
  const [range, setRange] = useState<TimeRangeFilter>("7d");
  const [data, setData] = useState<AIUsageData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [isUnconnected, setIsUnconnected] = useState(false);

  const fetchAIUsage = useCallback(async () => {
    setLoading(true);
    setError(null);
    setIsUnconnected(false);
    try {
      const res = await adminApiClient.getAIUsage(range);
      if (res.status === "not_connected") {
        setIsUnconnected(true);
      } else if (res.success && res.data) {
        setData(res.data);
      } else {
        setError(res.error || "Failed to load AI usage metrics");
      }
    } catch (err: any) {
      setError(err?.message || "Failed to connect to AI usage API");
    } finally {
      setLoading(false);
    }
  }, [range]);

  useEffect(() => {
    fetchAIUsage();
  }, [fetchAIUsage]);

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-[var(--text)]">
            AI Usage & Quotas (Glory AI)
          </h1>
          <p className="text-xs sm:text-sm text-[var(--text-muted)] mt-0.5">
            Token consumption, estimated Gemini API expenditure, quota limits, and error rates.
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

      {/* Cost Disclaimer */}
      <div className="p-3.5 rounded-xl bg-[var(--secondary-soft)] border border-[var(--border)] flex items-start gap-2.5 text-xs text-[var(--text)]">
        <Info size={16} className="text-[var(--secondary-ink)] shrink-0 mt-0.5" />
        <div>
          <span className="font-bold">Estimation Disclaimer:</span> Costs displayed are calculated estimates based on input/output token counts and Gemini standard billing rates. Actual Google Cloud invoice charges may differ due to rounding or tier discounts.
        </div>
      </div>

      {loading && <AdminLoadingView message="Loading Glory AI metrics..." />}
      {isUnconnected && (
        <AdminUnconnectedView endpoint="/api/admin/ai-usage" onRetry={fetchAIUsage} />
      )}
      {error && !isUnconnected && (
        <AdminErrorView error={error} onRetry={fetchAIUsage} />
      )}

      {data && !loading && (
        <div className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-4 gap-4">
            <div className="p-4 rounded-2xl bg-[var(--surface)] border border-[var(--border)]">
              <span className="text-xs text-[var(--text-muted)]">Estimated Cost</span>
              <p className="text-2xl font-bold text-[var(--text)] mt-0.5">
                ${data.estimatedCostUsd.toFixed(2)}
              </p>
              <span className="text-[11px] text-[var(--secondary-ink)] font-medium">Clearly labeled estimate</span>
            </div>

            <div className="p-4 rounded-2xl bg-[var(--surface)] border border-[var(--border)]">
              <span className="text-xs text-[var(--text-muted)]">Tokens Consumed</span>
              <p className="text-2xl font-bold text-[var(--text)] mt-0.5 font-mono">
                {data.totalTokensUsed.toLocaleString()}
              </p>
              <span className="text-[11px] text-[var(--text-muted)]">Total in {range.toUpperCase()} window</span>
            </div>

            <div className="p-4 rounded-2xl bg-[var(--surface)] border border-[var(--border)]">
              <span className="text-xs text-[var(--text-muted)]">Copilot Requests</span>
              <p className="text-2xl font-bold text-[var(--text)] mt-0.5">
                {data.copilotRequests.toLocaleString()}
              </p>
              <span className="text-[11px] text-[var(--text-muted)]">{data.voiceMinutes} voice min transcribed</span>
            </div>

            <div className="p-4 rounded-2xl bg-[var(--surface)] border border-[var(--border)]">
              <span className="text-xs text-[var(--text-muted)]">Gemini API Errors</span>
              <p className="text-2xl font-bold text-[var(--danger)] mt-0.5">
                {data.geminiErrorsCount}
              </p>
              <span className="text-[11px] text-[var(--text-muted)]">Rate limit / timeout errors</span>
            </div>
          </div>

          {/* Daily Token Breakdown Table */}
          <div className="rounded-2xl bg-[var(--surface)] border border-[var(--border)] overflow-hidden">
            <div className="p-3.5 border-b border-[var(--border)] bg-[var(--surface-muted)]">
              <span className="text-xs font-bold text-[var(--text)]">Daily AI Usage Breakdown</span>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-[var(--border)] text-[var(--text-muted)] font-semibold">
                    <th className="py-2.5 px-4">Date</th>
                    <th className="py-2.5 px-4">Tokens Used</th>
                    <th className="py-2.5 px-4">Est. Cost (USD)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border)]">
                  {data.dailyTokenBreakdown.map((row) => (
                    <tr key={row.date} className="hover:bg-[var(--surface-muted)]">
                      <td className="py-2.5 px-4 font-mono font-medium text-[var(--text)]">{row.date}</td>
                      <td className="py-2.5 px-4 font-mono font-bold text-[var(--secondary-ink)]">{row.tokens.toLocaleString()}</td>
                      <td className="py-2.5 px-4 font-mono text-[var(--text-muted)]">${row.costEstimate.toFixed(3)}</td>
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
