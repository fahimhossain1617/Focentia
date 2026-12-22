"use client";

import React, { useState, useEffect, useCallback } from "react";
import Link from "next/link";
import {
  Users,
  Filter,
  ShieldAlert,
  ChevronLeft,
  ChevronRight,
  UserX,
  UserCheck,
  AlertCircle,
  Eye,
} from "lucide-react";
import GlassSearch from "../../ui/GlassSearch";
import ConfirmDeleteModal from "../../ui/ConfirmDeleteModal";
import { adminApiClient } from "../../../services/adminApiClient";
import { AdminUserListItem, PaginatedResult } from "../../../types/admin";
import { AdminLoadingView, AdminUnconnectedView, AdminErrorView, AdminEmptyView } from "../AdminStateViews";

const ADMIN_EMAIL = "fahimhossain1617@gmail.com";

export function UsersSection() {
  const cachedInitial = adminApiClient.getCached<PaginatedResult<AdminUserListItem>>(`/api/admin/users?page=1&pageSize=15`);
  const [usersData, setUsersData] = useState<PaginatedResult<AdminUserListItem> | null>(cachedInitial?.data || null);
  const [loading, setLoading] = useState(!cachedInitial);
  const [error, setError] = useState<string | null>(null);
  const [isUnconnected, setIsUnconnected] = useState(false);

  const [page, setPage] = useState(1);
  const [restoreTarget, setRestoreTarget] = useState<AdminUserListItem | null>(null);
  const [isRestoringUser, setIsRestoringUser] = useState(false);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");

  // Single allowed modal: explicit suspension confirm dialog
  const [suspendTarget, setSuspendTarget] = useState<AdminUserListItem | null>(null);
  const [suspendReason, setSuspendReason] = useState("");
  const [isSubmittingSuspension, setIsSubmittingSuspension] = useState(false);

  const fetchUsers = useCallback(async () => {
    const query = new URLSearchParams({ page: String(page), pageSize: "15" });
    if (search.trim()) query.set("search", search.trim());
    if (statusFilter !== "all") query.set("status", statusFilter);
    const url = `/api/admin/users?${query.toString()}`;
    const cached = adminApiClient.getCached<PaginatedResult<AdminUserListItem>>(url);
    if (!cached) {
      setLoading(true);
    }
    setError(null);
    setIsUnconnected(false);
    try {
      const res = await adminApiClient.getUsers({
        page,
        pageSize: 15,
        search: search.trim() || undefined,
        status: statusFilter !== "all" ? statusFilter : undefined,
      });

      if (res.status === "not_connected") {
        setIsUnconnected(true);
      } else if (res.success && res.data) {
        setUsersData(res.data);
      } else {
        setError(res.error || "Failed to load users list");
      }
    } catch (err: any) {
      setError(err?.message || "Failed to connect to users API");
    } finally {
      setLoading(false);
    }
  }, [page, search, statusFilter]);

  useEffect(() => {
    fetchUsers();
  }, [fetchUsers]);

  const handleConfirmSuspend = async () => {
    if (!suspendTarget || !suspendReason.trim()) return;
    if (suspendTarget.email === ADMIN_EMAIL) {
      alert("Security Violation: Cannot suspend the primary admin account.");
      return;
    }

    setIsSubmittingSuspension(true);
    try {
      const res = await adminApiClient.suspendUser(suspendTarget.id, suspendReason.trim());
      if (res.success) {
        setSuspendTarget(null);
        setSuspendReason("");
        fetchUsers();
      } else {
        alert(res.error || "Failed to suspend user");
      }
    } catch {
      alert("Failed to submit suspension request.");
    } finally {
      setIsSubmittingSuspension(false);
    }
  };

  const handleRestoreUser = (user: AdminUserListItem) => {
    setRestoreTarget(user);
  };

  const confirmRestoreUser = async () => {
    if (!restoreTarget) return;
    setIsRestoringUser(true);
    try {
      const res = await adminApiClient.restoreUser(restoreTarget.id);
      if (res.success) {
        setRestoreTarget(null);
        fetchUsers();
      } else {
        alert(res.error || "Failed to restore user");
      }
    } catch {
      alert("Failed to restore user");
    } finally {
      setIsRestoringUser(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div>
        <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-[var(--text)]">
          Users & Login Activity
        </h1>
        <p className="text-xs sm:text-sm text-[var(--text-muted)] mt-0.5">
          Registered accounts, activity history, suspension controls, and user reports.
        </p>
      </div>

      {/* Search & Filter Bar */}
      <div className="flex flex-col sm:flex-row gap-2.5">
        <div className="flex-1 flex justify-end">
          <GlassSearch
            value={search}
            onChange={(next) => {
              setSearch(next);
              setPage(1);
            }}
            placeholder="Search by name, email, or user ID..."
            hideSuggestions
          />
        </div>

        <select
          value={statusFilter}
          onChange={(e) => {
            setStatusFilter(e.target.value);
            setPage(1);
          }}
          className="px-3 py-2 rounded-xl bg-[var(--surface)] border border-[var(--border)] text-xs text-[var(--text)] outline-none cursor-pointer"
        >
          <option value="all">All Statuses</option>
          <option value="active">Active Only</option>
          <option value="suspended">Suspended Only</option>
        </select>
      </div>

      {loading && <AdminLoadingView message="Loading user directory..." />}
      {isUnconnected && (
        <AdminUnconnectedView endpoint="/api/admin/users" onRetry={fetchUsers} />
      )}
      {error && !isUnconnected && (
        <AdminErrorView error={error} onRetry={fetchUsers} />
      )}

      {usersData && !loading && (
        <div className="space-y-4">
          {usersData.items.length === 0 ? (
            <AdminEmptyView title="No users found" description="No accounts match your search or filter." />
          ) : (
            <div className="rounded-2xl bg-[var(--surface)] border border-[var(--border)] overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-[var(--border)] bg-[var(--surface-muted)] text-[var(--text-muted)] font-semibold">
                      <th className="py-3 px-4">User & Email</th>
                      <th className="py-3 px-4">Contact / Phone</th>
                      <th className="py-3 px-4">Provider</th>
                      <th className="py-3 px-4">User ID (UUID)</th>
                      <th className="py-3 px-4">Created Date</th>
                      <th className="py-3 px-4">Last Login</th>
                      <th className="py-3 px-4">Status</th>
                      <th className="py-3 px-4 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--border)]">
                    {usersData.items.map((u) => {
                      const isPrimaryAdmin = u.email === ADMIN_EMAIL;

                      return (
                        <tr key={u.id} className="hover:bg-[var(--surface-muted)] transition-colors">
                          <td className="py-3 px-4">
                            <Link href={`/admin/users/${u.id}`} className="flex items-center gap-2.5 group cursor-pointer" title="View user details">
                              {u.avatarUrl ? (
                                /* eslint-disable-next-line @next/next/no-img-element */
                                <img
                                  src={u.avatarUrl}
                                  alt=""
                                  className="w-7 h-7 rounded-full object-cover"
                                />
                              ) : (
                                <div className="w-7 h-7 rounded-full bg-[var(--secondary-soft)] flex items-center justify-center font-bold text-[11px] text-[var(--text)]">
                                  {(u.displayName || u.email || "U")[0].toUpperCase()}
                                </div>
                              )}
                              <div className="min-w-0">
                                <span className="font-semibold text-[var(--text)] block truncate group-hover:text-[var(--secondary-ink)] transition-colors">
                                  {u.displayName || u.fullName || "User"}
                                </span>
                                <span className="text-[11px] text-[var(--text-muted)] block truncate">
                                  {u.email || "No email on record"}
                                </span>
                              </div>
                            </Link>
                          </td>
                          <td className="py-3 px-4 text-[var(--text-muted)]">
                            {u.phone || <span className="text-[var(--text-muted)] italic">None</span>}
                          </td>
                          <td className="py-3 px-4">
                            <span className="px-2 py-0.5 rounded-md bg-[var(--surface-muted)] text-[var(--text)] font-mono text-[10px] uppercase">
                              {u.authMethod || "Email"}
                            </span>
                          </td>
                          <td className="py-3 px-4 font-mono text-[11px] text-[var(--text-muted)]" title={u.id}>
                            {u.id.slice(0, 10)}...
                          </td>
                          <td className="py-3 px-4 text-[var(--text-muted)]">
                            {new Date(u.createdAt).toLocaleDateString()}
                          </td>
                          <td className="py-3 px-4 text-[var(--text-muted)]">
                            {u.lastObservedLogin ? new Date(u.lastObservedLogin).toLocaleString() : "Never observed"}
                          </td>
                          <td className="py-3 px-4">
                            {u.isSuspended ? (
                              <span className="px-2 py-0.5 rounded-full bg-[var(--danger)]/10 text-[var(--danger)] font-semibold text-[11px]">
                                Suspended
                              </span>
                            ) : (
                              <span className="px-2 py-0.5 rounded-full bg-[var(--success)]/10 text-[var(--success)] font-semibold text-[11px]">
                                Active
                              </span>
                            )}
                          </td>
                          <td className="py-3 px-4 text-right">
                            <div className="flex items-center justify-end gap-1.5">
                              <Link
                                href={`/admin/users/${u.id}`}
                                className="p-1.5 rounded-lg text-[var(--text-muted)] hover:text-[var(--secondary-ink)] hover:bg-[var(--surface-muted)] transition-colors"
                                title="View details"
                              >
                                <Eye size={15} />
                              </Link>

                              {!isPrimaryAdmin && (
                                <>
                                  {u.isSuspended ? (
                                    <button
                                      type="button"
                                      onClick={() => handleRestoreUser(u)}
                                      className="p-1.5 rounded-lg text-[var(--success)] hover:bg-[var(--success)]/10 transition-colors cursor-pointer"
                                      title="Restore user"
                                    >
                                      <UserCheck size={15} />
                                    </button>
                                  ) : (
                                    <button
                                      type="button"
                                      onClick={() => setSuspendTarget(u)}
                                      className="p-1.5 rounded-lg text-[var(--danger)] hover:bg-[var(--danger)]/10 transition-colors cursor-pointer"
                                      title="Suspend user"
                                    >
                                      <UserX size={15} />
                                    </button>
                                  )}
                                </>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              {/* Pagination Bar */}
              <div className="p-3 border-t border-[var(--border)] flex items-center justify-between text-xs text-[var(--text-muted)]">
                <span>
                  Showing page {usersData.page} of {Math.ceil(usersData.total / usersData.pageSize) || 1} ({usersData.total} total)
                </span>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    disabled={usersData.page <= 1}
                    onClick={() => setPage((p) => Math.max(1, p - 1))}
                    className="p-1.5 rounded-lg border border-[var(--border)] disabled:opacity-40 disabled:cursor-not-allowed hover:bg-[var(--surface-muted)]"
                  >
                    <ChevronLeft size={14} />
                  </button>
                  <button
                    type="button"
                    disabled={!usersData.hasMore}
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

      {/* Explicit Suspension Confirm Dialog (Only Allowed Modal) */}
      {suspendTarget && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-md bg-[var(--surface)] rounded-2xl border border-[var(--danger)]/30 p-5 shadow-2xl space-y-4">
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-xl bg-[var(--danger)]/15 text-[var(--danger)] flex items-center justify-center shrink-0">
                <AlertCircle size={20} />
              </div>
              <div>
                <h3 className="text-base font-bold text-[var(--text)]">
                  Confirm Account Suspension
                </h3>
                <p className="text-xs text-[var(--text-muted)] mt-0.5">
                  Target: <strong className="text-[var(--text)]">{suspendTarget.displayName || suspendTarget.email || suspendTarget.id}</strong>
                </p>
              </div>
            </div>

            <div>
              <label className="text-xs font-semibold text-[var(--text)] block mb-1">
                Reason for suspension (Required for audit log)
              </label>
              <textarea
                rows={3}
                value={suspendReason}
                onChange={(e) => setSuspendReason(e.target.value)}
                placeholder="e.g., Abuse of API rate limits, malicious behavior..."
                className="w-full p-2.5 rounded-xl bg-[var(--surface-muted)] border border-[var(--border)] text-xs text-[var(--text)] outline-none focus:border-[var(--danger)]"
              />
            </div>

            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                disabled={isSubmittingSuspension}
                onClick={() => {
                  setSuspendTarget(null);
                  setSuspendReason("");
                }}
                className="px-3.5 py-2 rounded-xl text-xs font-semibold text-[var(--text-muted)] hover:bg-[var(--surface-muted)] transition-colors"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={!suspendReason.trim() || isSubmittingSuspension}
                onClick={handleConfirmSuspend}
                className="px-3.5 py-2 rounded-xl text-xs font-semibold bg-[var(--danger)] hover:opacity-90 text-[var(--on-primary)] transition-colors disabled:opacity-50"
              >
                {isSubmittingSuspension ? "Suspending..." : "Confirm Suspension"}
              </button>
            </div>
          </div>
        </div>
      )}

      <ConfirmDeleteModal
        isOpen={Boolean(restoreTarget)}
        onClose={() => setRestoreTarget(null)}
        onConfirm={() => void confirmRestoreUser()}
        title="Restore User Access?"
        message={`Are you sure you want to restore access for ${restoreTarget?.displayName || restoreTarget?.email || restoreTarget?.id || "this user"}?`}
        confirmLabel="Restore"
        cancelLabel="Cancel"
        isLoading={isRestoringUser}
        isRisky
      />
    </div>
  );
}
