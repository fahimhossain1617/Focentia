"use client";

import React, { useEffect } from "react";
import { User, Check, Plus, Trash2, X, Users, ArrowRight } from "lucide-react";
import { RememberedAccount } from "../../services/accountManager";
import { useAnimateExit } from "../../hooks/useAnimateExit";
import ConfirmDeleteModal from "../ui/ConfirmDeleteModal";

interface AccountSwitcherModalProps {
  isOpen: boolean;
  onClose: () => void;
  currentUserId?: string | null;
  accounts: RememberedAccount[];
  onSelectAccount: (account: RememberedAccount) => void;
  onAddNewAccount: () => void;
  onRemoveAccount: (accountId: string) => void;
}

export default function AccountSwitcherModal({
  isOpen,
  onClose,
  currentUserId,
  accounts,
  onSelectAccount,
  onAddNewAccount,
  onRemoveAccount,
}: AccountSwitcherModalProps) {
  const modalAnim = useAnimateExit({ isOpen, durationMs: 180 });
  const [accountToRemove, setAccountToRemove] = React.useState<string | null>(null);

  useEffect(() => {
    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape" && isOpen) {
        onClose();
      }
    }
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isOpen, onClose]);

  if (!modalAnim.shouldRender) return null;

  return (
    <div
      className={`fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-md ${
        modalAnim.isExiting ? "motion-exit-fade" : "motion-overlay"
      }`}
      role="dialog"
      aria-modal="true"
      aria-labelledby="account-switcher-title"
    >
      <div
        className={`user-menu-dropdown-box relative w-full max-w-md rounded-3xl border border-[var(--border)] bg-[var(--surface)] p-6 text-left shadow-none ${
          modalAnim.isExiting ? "motion-exit-reveal" : "motion-scale-in"
        }`}
      >
        {/* Header */}
        <div className="flex items-center justify-between pb-4 mb-4 border-b border-[var(--border)]">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-xl bg-[var(--secondary-soft)] text-[var(--secondary-ink)] flex items-center justify-center">
              <Users size={18} />
            </div>
            <div>
              <h3 id="account-switcher-title" className="text-base font-bold text-[var(--text)]">
                Switch Account
              </h3>
              <p className="text-[11px] text-[var(--text-muted)]">
                Select an account or add another workspace
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-xl text-[var(--text-muted)] hover:bg-[var(--surface-muted)] transition-colors"
            aria-label="Close"
          >
            <X size={18} />
          </button>
        </div>

        {/* Accounts List */}
        <div className="space-y-2 max-h-72 overflow-y-auto pr-1">
          {accounts.map((account) => {
            const isActive = account.id === currentUserId;
            return (
              <div
                key={account.id}
                className={`group flex items-center justify-between gap-3 p-3 rounded-2xl border transition-all ${
                  isActive
                    ? "bg-[var(--primary-soft)] border-[var(--secondary)]"
                    : "bg-[var(--surface-muted)] border-[var(--border)] hover:border-[var(--secondary)]"
                }`}
              >
                <button
                  type="button"
                  onClick={() => onSelectAccount(account)}
                  disabled={isActive}
                  className="flex items-center gap-3 min-w-0 flex-1 text-left cursor-pointer disabled:cursor-default"
                >
                  {/* Avatar */}
                  {account.avatarUrl ? (
                    <img
                      src={account.avatarUrl}
                      alt={account.displayName}
                      className="w-10 h-10 rounded-full object-cover ring-2 ring-[var(--border)] shrink-0"
                    />
                  ) : (
                    <div className="w-10 h-10 rounded-full bg-[var(--primary)] text-[var(--on-primary)] flex items-center justify-center text-sm font-bold uppercase ring-2 ring-[var(--border)] shrink-0">
                      {account.displayName ? account.displayName[0] : <User size={16} />}
                    </div>
                  )}

                  {/* Info */}
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <p className="text-xs font-bold text-[var(--text)] truncate">
                        {account.displayName}
                      </p>
                      {isActive && (
                        <span className="text-[10px] font-semibold text-[var(--secondary-ink)] bg-[var(--secondary-soft)] px-1.5 py-0.2 rounded-md">
                          Active
                        </span>
                      )}
                    </div>
                    <p className="text-[11px] text-[var(--text-muted)] truncate">
                      {account.email}
                    </p>
                  </div>
                </button>

                {/* Actions */}
                <div className="flex items-center gap-1 shrink-0">
                  {isActive ? (
                    <div className="w-7 h-7 rounded-full bg-[var(--secondary)] text-[var(--on-secondary)] flex items-center justify-center">
                      <Check size={14} />
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => onSelectAccount(account)}
                      className="p-1.5 rounded-lg text-[var(--secondary-ink)] hover:bg-[var(--secondary-soft)] transition-colors"
                      title="Switch to this account"
                      aria-label="Switch to this account"
                    >
                      <ArrowRight size={15} />
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => setAccountToRemove(account.id)}
                    className="p-1.5 rounded-lg text-[var(--text-muted)] hover:text-[var(--danger)] hover:bg-[var(--secondary-soft)] transition-colors opacity-60 hover:opacity-100 cursor-pointer"
                    title="Remove from device switcher"
                    aria-label="Remove from device switcher"
                  >
                    <Trash2 size={14} />
                  </button>
                </div>
              </div>
            );
          })}
        </div>

        {/* Add Another Account Button */}
        <div className="mt-4 pt-4 border-t border-[var(--border)]">
          <button
            type="button"
            onClick={onAddNewAccount}
            className="w-full flex items-center justify-center gap-2 py-2.5 px-4 rounded-xl text-xs font-semibold text-[var(--on-primary)] bg-[var(--primary)] hover:bg-[var(--primary-hover)] transition-all cursor-pointer"
          >
            <Plus size={15} />
            <span>Add Another Account</span>
          </button>
        </div>
      </div>

      <ConfirmDeleteModal
        isOpen={Boolean(accountToRemove)}
        onClose={() => setAccountToRemove(null)}
        onConfirm={() => {
          if (accountToRemove) {
            onRemoveAccount(accountToRemove);
            setAccountToRemove(null);
          }
        }}
        title="Remove Saved Account?"
        message="Are you sure you want to remove this account from this device's quick login list?"
        confirmLabel="Remove"
        cancelLabel="Cancel"
      />
    </div>
  );
}
