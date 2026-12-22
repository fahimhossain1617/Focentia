"use client";

import React, { useState, useEffect, useCallback } from "react";
import { Footprints, Calendar, Info, TrendingUp, AlertTriangle } from "lucide-react";
import { adminApiClient } from "../../../services/adminApiClient";
import { GuestActivityData, TimeRangeFilter } from "../../../types/admin";
import { AdminLoadingView, AdminUnconnectedView, AdminErrorView } from "../AdminStateViews";

export function GuestsSection() {
  const [range, setRange] = useState<TimeRangeFilter>("7d");
  const [data, setData] = useState<GuestActivityData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [isUnconnected, setIsUnconnected] = useState(false);

  const fetchGuests = useCallback(async () => {
    setLoading(true);
    setError(null);
    setIsUnconnected(false);
    try {
      const res = await adminApiClient.getGuests(range);
      if (res.status === "not_connected") {
        setIsUnconnected(true);
      } else if (res.success && res.data) {
        setData(res.data);
      } else {
        setError(res.error || "Failed to load guest activity data");
      }
    } catch (err: any) {
      setError(err?.message || "Failed to connect to guest activity API");
    } finally {
      setLoading(false);
    }
  }, [range]);

  useEffect(() => {
    fetchGuests();
  }, [fetchGuests]);

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-[var(--text)]">
            Guest Activity Monitoring
          </h1>
          <p className="text-xs sm:text-sm text-[var(--text-muted)] mt-0.5">
            Recorded anonymous guest sessions by calendar date.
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

      {/* Critical Privacy / Measurement Notice */}
      <div className="p-3.5 rounded-xl bg-[var(--secondary-soft)] border border-[var(--border)] flex items-start gap-2.5 text-xs text-[var(--text)]">
        <Info size={16} className="text-[var(--secondary-ink)] shrink-0 mt-0.5" />
        <div>
          <span className="font-bold">Guest Measurement Boundary:</span> Guest sessions represent isolated browser session instances and anonymous client identifiers. Focentia does NOT fingerprint devices or pretend to identify unique human persons without an authenticated account.
        </div>
      </div>

      {loading && <AdminLoadingView message="Loading guest session logs..." />}
      {isUnconnected && (
        <AdminUnconnectedView endpoint="/api/admin/guests" onRetry={fetchGuests} />
      )}
      {error && !isUnconnected && (
        <AdminErrorView error={error} onRetry={fetchGuests} />
      )}

      {data && !loading && (
        <div className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="p-4 rounded-2xl bg-[var(--surface)] border border-[var(--border)]">
              <span className="text-xs text-[var(--text-muted)]">Total Recorded Sessions</span>
              <p className="text-2xl font-bold text-[var(--text)] mt-0.5">{data.totalSessions}</p>
              <span className="text-[11px] text-[var(--text-muted)]">In selected {range.toUpperCase()} window</span>
            </div>

            <div className="p-4 rounded-2xl bg-[var(--surface)] border border-[var(--border)]">
              <span className="text-xs text-[var(--text-muted)]">Daily Average</span>
              <p className="text-2xl font-bold text-[var(--text)] mt-0.5">{data.averageSessionsPerDay}</p>
              <span className="text-[11px] text-[var(--text-muted)]">Sessions per day</span>
            </div>
          </div>

          {/* Daily Table */}
          <div className="rounded-2xl bg-[var(--surface)] border border-[var(--border)] overflow-hidden">
            <div className="p-3.5 border-b border-[var(--border)] bg-[var(--surface-muted)] flex items-center justify-between">
              <span className="text-xs font-bold text-[var(--text)]">Daily Guest Activity Log</span>
              <span className="text-[11px] text-[var(--text-muted)]">{data.dailyCounts.length} days recorded</span>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-[var(--border)] text-[var(--text-muted)] font-semibold">
                    <th className="py-2.5 px-4">Date</th>
                    <th className="py-2.5 px-4">Recorded Guest Sessions</th>
                    <th className="py-2.5 px-4">Anonymous Visit Events</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border)]">
                  {data.dailyCounts.map((row) => (
                    <tr key={row.date} className="hover:bg-[var(--surface-muted)]">
                      <td className="py-2.5 px-4 font-mono font-medium text-[var(--text)]">
                        {row.date}
                      </td>
                      <td className="py-2.5 px-4 font-mono font-bold text-[var(--secondary-ink)]">
                        {row.guestSessionsCount}
                      </td>
                      <td className="py-2.5 px-4 font-mono text-[var(--text-muted)]">
                        {row.anonymousVisitsCount}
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
