"use client";

import React, { useState, useEffect, useCallback } from "react";
import Link from "next/link";
import {
  Users,
  Footprints,
  Activity,
  MessageSquare,
  Bug,
  ShieldAlert,
  Gauge,
  RefreshCw,
  GitBranch,
  Bot,
  TrendingUp,
  TrendingDown,
  ChevronRight,
  Sparkles,
} from "lucide-react";
import { adminApiClient } from "../../../services/adminApiClient";
import { AdminOverviewData, TimeRangeFilter } from "../../../types/admin";
import { AdminLoadingView, AdminUnconnectedView, AdminErrorView } from "../AdminStateViews";

export function OverviewSection() {
  const [range, setRange] = useState<TimeRangeFilter>("24h");
  const cachedInitial = adminApiClient.getCached<AdminOverviewData>(`/api/admin/overview?range=24h`);
  const [loading, setLoading] = useState(!cachedInitial);
  const [error, setError] = useState<string | null>(null);
  const [isUnconnected, setIsUnconnected] = useState(false);
  const [data, setData] = useState<AdminOverviewData | null>(cachedInitial?.data || null);

  const fetchOverview = useCallback(async () => {
    const url = `/api/admin/overview?range=${encodeURIComponent(range)}`;
    const cached = adminApiClient.getCached<AdminOverviewData>(url);
    if (!cached) {
      setLoading(true);
    }
    setError(null);
    setIsUnconnected(false);
    try {
      const res = await adminApiClient.getOverview(range);
      if (res.status === "not_connected") {
        setIsUnconnected(true);
      } else if (res.success && res.data) {
        setData(res.data);
      } else {
        setError(res.error || "Failed to load overview data");
      }
    } catch (err: any) {
      setError(err?.message || "Failed to connect to admin API");
    } finally {
      setLoading(false);
    }
  }, [range]);

  useEffect(() => {
    fetchOverview();
  }, [fetchOverview]);

  const rangeLabels: Record<TimeRangeFilter, { short: string; full: string }> = {
    "24h": { short: "24H", full: "Daily (24h)" },
    "7d": { short: "7D", full: "Weekly (7d)" },
    "30d": { short: "30D", full: "Monthly (30d)" },
    custom: { short: "Custom", full: "Custom" },
  };

  return (
    <div className="space-y-6">
      {/* Header & Range Selector */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-[var(--text)]">
            Overview Dashboard
          </h1>
          <p className="text-xs sm:text-sm text-[var(--text-muted)] mt-0.5">
            System status, telemetry aggregates, and operational metrics for Focentia.
          </p>
        </div>

        {/* Time Range Pills: Daily, Weekly, Monthly */}
        <div className="flex items-center gap-1 p-1 bg-[var(--primary-soft)] rounded-xl self-start sm:self-auto">
          {(["24h", "7d", "30d"] as TimeRangeFilter[]).map((r) => (
            <button
              key={r}
              type="button"
              onClick={() => setRange(r)}
              className={`px-3 py-1.5 text-xs font-semibold rounded-lg transition-all cursor-pointer ${
                range === r
                  ? "bg-[var(--primary)] text-[var(--on-primary)] shadow-sm"
                  : "bg-transparent text-[var(--text)]"
              }`}
              title={rangeLabels[r].full}
            >
              <span>{rangeLabels[r].full}</span>
            </button>
          ))}
        </div>
      </div>

      {loading && <AdminLoadingView message="Loading overview telemetry..." />}

      {isUnconnected && (
        <AdminUnconnectedView endpoint="/api/admin/overview" onRetry={fetchOverview} />
      )}

      {error && !isUnconnected && (
        <AdminErrorView error={error} onRetry={fetchOverview} />
      )}

      {data && !loading && (
        <div className="space-y-6">
          {/* Top Metric Cards Grid - All Fully Interactive */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            {/* 1. Logged-in Users (Registered Accounts) */}
            <MetricCardLink
              href="/admin/users"
              icon={Users}
              title="Logged-in Users"
              value={data.registeredUsers.value}
              change={data.registeredUsers.changePercent}
              definition="Total authentic user profiles created in database"
              window={data.registeredUsers.windowLabel}
              badge="Live Supabase"
            />

            {/* 2. Guest Mode Users */}
            <MetricCardLink
              href="/admin/guests"
              icon={Footprints}
              title="Guest Mode Users"
              value={data.guestSessions.value}
              change={data.guestSessions.changePercent}
              definition="Visitors using the app without logging in"
              window={rangeLabels[range].short}
              badge="Anonymous"
            />

            {/* 3. Active Regular Users */}
            <MetricCardLink
              href="/admin/analytics"
              icon={Activity}
              title="Active Regular Users"
              value={data.dau.value}
              change={data.dau.changePercent}
              definition="Unique user accounts actively using app features"
              window={rangeLabels[range].short}
              badge="Active"
            />

            {/* 4. AI Usage & Est. Cost */}
            <MetricCardLink
              href="/admin/ai-usage"
              icon={Bot}
              title="AI Est. Cost"
              value={`$${data.aiUsageSummary.estimatedCostUsd.toFixed(2)}`}
              definition="Operational cost calculated from token consumption"
              window="Active window"
              badge="Free Tier"
            />
          </div>

          {/* Health & Operations Summary Bar - All Fully Interactive */}
          <div>
            <div className="flex items-center justify-between mb-2 px-0.5">
              <span className="text-xs font-semibold text-[var(--text-muted)] uppercase tracking-wider">
                System Health & Inbox (Click to Inspect)
              </span>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
              <HealthItemLink
                href="/admin/feedback"
                icon={MessageSquare}
                label="Open Feedback"
                count={data.openFeedbackCount}
                color="text-[var(--secondary-ink)]"
                hint="User messages"
              />
              <HealthItemLink
                href="/admin/issues"
                icon={Bug}
                label="Unresolved Bugs"
                count={data.unresolvedBugsCount}
                color="text-[var(--danger)]"
                hint="Auto-detected"
              />
              <HealthItemLink
                href="/admin/security"
                icon={ShieldAlert}
                label="Security Events"
                count={data.criticalSecurityEvents}
                color="text-[var(--warning)]"
                hint="Security audit"
              />
              <HealthItemLink
                href="/admin/performance"
                icon={Gauge}
                label="Perf Issues"
                count={data.performanceIssuesCount}
                color="text-[var(--secondary-ink)]"
                hint="Web Vitals"
              />
              <HealthItemLink
                href="/admin/sync-health"
                icon={RefreshCw}
                label="Sync Errors"
                count={data.syncErrorsCount}
                color="text-[var(--secondary-ink)]"
                hint="Data sync"
              />
              <HealthItemLink
                href="/admin/release"
                icon={GitBranch}
                label="App Release"
                count={data.currentReleaseVersion}
                color="text-[var(--secondary-ink)]"
                hint="Deploy status"
              />
            </div>
          </div>

          {/* Feature Usage Rankings */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {/* Most Used Features */}
            <div className="p-4 rounded-2xl bg-[var(--surface)] border border-[var(--border)] shadow-none">
              <div className="flex items-center justify-between mb-3">
                <div className="flex items-center gap-2">
                  <Sparkles size={16} className="text-[var(--warning)]" />
                  <h3 className="text-sm font-bold text-[var(--text)]">
                    Most Used Features
                  </h3>
                </div>
                <span className="text-[11px] font-semibold text-[var(--text-muted)] uppercase">
                  {rangeLabels[range].short}
                </span>
              </div>

              {data.mostUsedFeatures.length === 0 ? (
                <div className="py-6 text-center text-xs text-[var(--text-muted)]">
                  <p>No feature events recorded yet for this period.</p>
                  <p className="text-[11px] mt-1 text-[var(--text-muted)]">
                    As users use Tasks, Focus Timer, Mind Space, and Diary, usage will appear here.
                  </p>
                </div>
              ) : (
                <div className="space-y-2">
                  {data.mostUsedFeatures.map((feat, idx) => (
                    <Link
                      key={feat.featureName}
                      href={`/admin/analytics?feature=${encodeURIComponent(feat.featureName)}`}
                      className="flex items-center justify-between p-2 rounded-xl hover:bg-[var(--surface-muted)] border border-transparent hover:border-[var(--border)] transition-all text-xs group cursor-pointer"
                      title={`Inspect ${feat.featureName} analytics`}
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <span className="w-5 h-5 rounded-lg bg-[var(--secondary-soft)] text-[var(--secondary-ink)] font-bold text-[10px] flex items-center justify-center shrink-0">
                          {idx + 1}
                        </span>
                        <span className="font-semibold text-[var(--text)] truncate capitalize">
                          {feat.featureName.replace(/_/g, " ")}
                        </span>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <span className="text-[var(--text-muted)] font-mono">
                          {feat.usageCount} uses ({feat.percentageOfTotal}%)
                        </span>
                        <ChevronRight size={13} className="text-[var(--text-muted)] group-hover:text-[var(--secondary-ink)] transition-colors" />
                      </div>
                    </Link>
                  ))}
                </div>
              )}
            </div>

            {/* Least Used Features */}
            <div className="p-4 rounded-2xl bg-[var(--surface)] border border-[var(--border)] shadow-none">
              <div className="flex items-center justify-between mb-3">
                <h3 className="text-sm font-bold text-[var(--text)]">
                  Least Used Features
                </h3>
                <span className="text-[11px] font-semibold text-[var(--text-muted)] uppercase">
                  {rangeLabels[range].short}
                </span>
              </div>

              {data.leastUsedFeatures.length === 0 ? (
                <div className="py-6 text-center text-xs text-[var(--text-muted)]">
                  <p>No least-used features recorded for this period.</p>
                  <p className="text-[11px] mt-1 text-[var(--text-muted)]">
                    Feature adoption metrics will display automatically as activity grows.
                  </p>
                </div>
              ) : (
                <div className="space-y-2">
                  {data.leastUsedFeatures.map((feat, idx) => (
                    <Link
                      key={feat.featureName}
                      href={`/admin/analytics?feature=${encodeURIComponent(feat.featureName)}`}
                      className="flex items-center justify-between p-2 rounded-xl hover:bg-[var(--surface-muted)] border border-transparent hover:border-[var(--border)] transition-all text-xs group cursor-pointer"
                      title={`Inspect ${feat.featureName} analytics`}
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <span className="w-5 h-5 rounded-lg bg-[var(--surface-muted)] text-[var(--text-muted)] font-bold text-[10px] flex items-center justify-center shrink-0">
                          {idx + 1}
                        </span>
                        <span className="font-semibold text-[var(--text)] truncate capitalize">
                          {feat.featureName.replace(/_/g, " ")}
                        </span>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <span className="text-[var(--text-muted)] font-mono">
                          {feat.usageCount} uses ({feat.percentageOfTotal}%)
                        </span>
                        <ChevronRight size={13} className="text-[var(--text-muted)] group-hover:text-[var(--secondary-ink)] transition-colors" />
                      </div>
                    </Link>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function MetricCardLink({
  href,
  icon: Icon,
  title,
  value,
  change,
  definition,
  window,
  badge,
}: {
  href: string;
  icon: React.ElementType;
  title: string;
  value: string | number;
  change?: number;
  definition: string;
  window: string;
  badge?: string;
}) {
  return (
    <Link
      href={href}
      className="p-4 rounded-2xl bg-[var(--surface)] border border-[var(--border)] hover:border-[var(--secondary)] hover:shadow-md transition-all flex flex-col justify-between group cursor-pointer block"
      title={`Open ${title} section`}
    >
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <span className="text-xs font-semibold text-[var(--text-muted)] group-hover:text-[var(--secondary-ink)] transition-colors">
            {title}
          </span>
          {badge && (
            <span className="px-1.5 py-0.5 rounded text-[10px] font-medium bg-[var(--surface-muted)] text-[var(--text-muted)]">
              {badge}
            </span>
          )}
        </div>
        <div className="w-8 h-8 rounded-xl bg-[var(--surface-muted)] text-[var(--secondary-ink)] flex items-center justify-center group-hover:bg-[var(--primary)] group-hover:text-[var(--on-primary)] transition-colors">
          <Icon size={16} />
        </div>
      </div>

      <div className="mt-3 flex items-baseline justify-between">
        <div className="flex items-baseline gap-2">
          <span className="text-2xl font-bold text-[var(--text)] tracking-tight">
            {value}
          </span>
          {change !== undefined && (
            <span
              className={`text-xs font-semibold flex items-center ${
                change >= 0 ? "text-[var(--success)]" : "text-[var(--danger)]"
              }`}
            >
              {change >= 0 ? <TrendingUp size={12} className="mr-0.5" /> : <TrendingDown size={12} className="mr-0.5" />}
              {Math.abs(change)}%
            </span>
          )}
        </div>
        <ChevronRight size={14} className="text-[var(--text-muted)] group-hover:text-[var(--secondary-ink)] transition-colors" />
      </div>

      <div className="mt-2.5 pt-2 border-t border-[var(--border)] flex items-center justify-between text-[11px] text-[var(--text-muted)]">
        <span className="truncate" title={definition}>
          {definition}
        </span>
        <span className="shrink-0 font-medium ml-1">({window})</span>
      </div>
    </Link>
  );
}

function HealthItemLink({
  href,
  icon: Icon,
  label,
  count,
  color,
  hint,
}: {
  href: string;
  icon: React.ElementType;
  label: string;
  count: number | string;
  color: string;
  hint?: string;
}) {
  return (
    <Link
      href={href}
      className="p-3 rounded-xl bg-[var(--surface)] border border-[var(--border)] hover:border-[var(--secondary)] hover:shadow-sm transition-all flex flex-col items-center text-center group cursor-pointer block"
      title={`Inspect ${label}`}
    >
      <Icon size={16} className={`${color} mb-1 group-hover:scale-110 transition-transform`} />
      <span className="text-base font-bold text-[var(--text)] leading-tight group-hover:text-[var(--secondary-ink)] transition-colors">
        {count}
      </span>
      <span className="text-[10px] text-[var(--text-muted)] mt-0.5 truncate w-full font-medium">
        {label}
      </span>
      {hint && (
        <span className="text-[9px] text-[var(--text-muted)] mt-0.5">
          {hint}
        </span>
      )}
    </Link>
  );
}
