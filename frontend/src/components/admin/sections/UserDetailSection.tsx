"use client";

import React, { useState, useEffect, useCallback } from "react";
import Link from "next/link";
import { ArrowLeft, User, Mail, Calendar, Shield, Clock, CheckCircle, Target, BookOpen, AlertCircle } from "lucide-react";
import { adminApiClient } from "../../../services/adminApiClient";
import { AdminUserDetail } from "../../../types/admin";
import { AdminLoadingView, AdminUnconnectedView, AdminErrorView } from "../AdminStateViews";

export function UserDetailSection({ userId }: { userId: string }) {
  const [detail, setDetail] = useState<AdminUserDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [isUnconnected, setIsUnconnected] = useState(false);

  const fetchDetail = useCallback(async () => {
    setLoading(true);
    setError(null);
    setIsUnconnected(false);
    try {
      const res = await adminApiClient.getUserDetail(userId);
      if (res.status === "not_connected") {
        setIsUnconnected(true);
      } else if (res.success && res.data) {
        setDetail(res.data);
      } else {
        setError(res.error || "Failed to load user details");
      }
    } catch (err: any) {
      setError(err?.message || "Failed to connect to user detail API");
    } finally {
      setLoading(false);
    }
  }, [userId]);

  useEffect(() => {
    fetchDetail();
  }, [fetchDetail]);

  return (
    <div className="space-y-6">
      <div className="flex items-center gap-3">
        <Link
          href="/admin/users"
          className="p-1.5 rounded-xl border border-[var(--border)] text-[var(--text-muted)] hover:text-[var(--text)] transition-colors"
          title="Back to Users list"
        >
          <ArrowLeft size={16} />
        </Link>
        <div>
          <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-[var(--text)]">
            User Profile & Records
          </h1>
          <p className="text-xs text-[var(--text-muted)] mt-0.5">
            User ID: <code className="font-mono text-[var(--secondary-ink)]">{userId}</code>
          </p>
        </div>
      </div>

      {loading && <AdminLoadingView message="Loading user account details..." />}
      {isUnconnected && (
        <AdminUnconnectedView endpoint={`/api/admin/users/${userId}`} onRetry={fetchDetail} />
      )}
      {error && !isUnconnected && (
        <AdminErrorView error={error} onRetry={fetchDetail} />
      )}

      {detail && !loading && (
        <div className="space-y-5">
          {/* Top Info Card */}
          <div className="p-5 rounded-2xl bg-[var(--surface)] border border-[var(--border)] flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
            <div className="flex items-center gap-3.5">
              {detail.avatarUrl ? (
                /* eslint-disable-next-line @next/next/no-img-element */
                <img src={detail.avatarUrl} alt="" className="w-12 h-12 rounded-full object-cover" />
              ) : (
                <div className="w-12 h-12 rounded-full bg-[var(--secondary-soft)] flex items-center justify-center font-bold text-base text-[var(--text)]">
                  {(detail.displayName || detail.email || "U")[0].toUpperCase()}
                </div>
              )}
              <div>
                <h2 className="text-base font-bold text-[var(--text)]">
                  {detail.displayName || detail.fullName || "User"}
                </h2>
                <p className="text-xs text-[var(--text-muted)] mt-0.5">
                  {detail.email || "No email on record"}
                </p>
                <div className="flex flex-wrap items-center gap-2 mt-1.5">
                  <span className={`px-2 py-0.5 rounded-full text-[10px] font-semibold uppercase ${
                    detail.isSuspended ? "bg-[var(--danger)]/10 text-[var(--danger)]" : "bg-[var(--success)]/10 text-[var(--success)]"
                  }`}>
                    {detail.isSuspended ? "Suspended" : "Active"}
                  </span>
                  <span className="px-2 py-0.5 rounded-md bg-[var(--surface-muted)] text-[var(--text)] font-mono text-[10px] uppercase">
                    {detail.authMethod || "Email"}
                  </span>
                  <span className="text-[11px] text-[var(--text-muted)]">
                    Joined {new Date(detail.createdAt).toLocaleDateString()}
                  </span>
                </div>
              </div>
            </div>

            {detail.isSuspended && detail.suspensionReason && (
              <div className="p-3 rounded-xl bg-[var(--danger)]/10 border border-[var(--danger)]/30 text-xs text-[var(--danger)] max-w-sm">
                <span className="font-bold block">Suspension Reason:</span>
                {detail.suspensionReason}
              </div>
            )}
          </div>

          {/* User Profile & Account Data Details */}
          <div className="p-4 rounded-2xl bg-[var(--surface)] border border-[var(--border)]">
            <h3 className="text-xs font-bold text-[var(--text-muted)] uppercase tracking-wider mb-3">
              Account Profile Details
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3 text-xs">
              <div className="p-2.5 rounded-xl bg-[var(--surface-muted)]">
                <span className="text-[var(--text-muted)] block text-[11px]">Phone Number</span>
                <span className="font-medium text-[var(--text)]">
                  {detail.phone || "Not provided"}
                </span>
              </div>
              <div className="p-2.5 rounded-xl bg-[var(--surface-muted)]">
                <span className="text-[var(--text-muted)] block text-[11px]">Location</span>
                <span className="font-medium text-[var(--text)]">
                  {[detail.city, detail.country].filter(Boolean).join(", ") || "Not specified"}
                </span>
              </div>
              <div className="p-2.5 rounded-xl bg-[var(--surface-muted)]">
                <span className="text-[var(--text-muted)] block text-[11px]">Last Observed Login</span>
                <span className="font-medium text-[var(--text)]">
                  {detail.lastObservedLogin ? new Date(detail.lastObservedLogin).toLocaleString() : "Never observed"}
                </span>
              </div>
              {detail.dateOfBirth && (
                <div className="p-2.5 rounded-xl bg-[var(--surface-muted)]">
                  <span className="text-[var(--text-muted)] block text-[11px]">Date of Birth</span>
                  <span className="font-medium text-[var(--text)]">
                    {detail.dateOfBirth}
                  </span>
                </div>
              )}
              {detail.bio && (
                <div className="p-2.5 rounded-xl bg-[var(--surface-muted)] sm:col-span-2">
                  <span className="text-[var(--text-muted)] block text-[11px]">Bio</span>
                  <span className="font-medium text-[var(--text)]">
                    {detail.bio}
                  </span>
                </div>
              )}
            </div>
          </div>

          {/* Aggregated Usage Stats */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div className="p-3.5 rounded-xl bg-[var(--surface)] border border-[var(--border)]">
              <span className="text-xs text-[var(--text-muted)]">Focus Minutes</span>
              <p className="text-lg font-bold text-[var(--text)] mt-0.5">{detail.totalFocusMinutes}</p>
            </div>
            <div className="p-3.5 rounded-xl bg-[var(--surface)] border border-[var(--border)]">
              <span className="text-xs text-[var(--text-muted)]">Tasks Done</span>
              <p className="text-lg font-bold text-[var(--text)] mt-0.5">{detail.totalTasksCompleted}</p>
            </div>
            <div className="p-3.5 rounded-xl bg-[var(--surface)] border border-[var(--border)]">
              <span className="text-xs text-[var(--text-muted)]">Notes & Files</span>
              <p className="text-lg font-bold text-[var(--text)] mt-0.5">{detail.notesCount}</p>
            </div>
            <div className="p-3.5 rounded-xl bg-[var(--surface)] border border-[var(--border)]">
              <span className="text-xs text-[var(--text-muted)]">Related Reports</span>
              <p className="text-lg font-bold text-[var(--text)] mt-0.5">{detail.relatedTicketsCount}</p>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
