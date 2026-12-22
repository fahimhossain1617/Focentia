"use client";

import React, { useState, useRef, useEffect } from "react";
import { useAuth } from "../../context/AuthContext";
import { useAppContext } from "../../context/AppContext";
import { useTranslation } from "../../hooks/useTranslation";
import { 
  User as UserIcon, ChevronDown, LogOut, ShieldAlert,
  ShieldCheck, LogIn, Users
} from "lucide-react";
import { useAnimateExit } from "../../hooks/useAnimateExit";

interface UserMenuProps {
  variant?: "header" | "sidebar";
}

export default function UserMenu({ variant = "sidebar" }: UserMenuProps) {
  const { 
    user, 
    isGuest, 
    openAuth, 
    openAccountSwitcher,
    promptLogout, 
    logoutConfirmOpen, 
    confirmLogout, 
    cancelLogout 
  } = useAuth();
  const { state, navigateTo } = useAppContext();
  const { t } = useTranslation();

  const [dropdownOpen, setDropdownOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);
  const dropdownAnim = useAnimateExit({ isOpen: dropdownOpen && !isGuest, durationMs: 140 });
  const logoutAnim = useAnimateExit({ isOpen: logoutConfirmOpen, durationMs: 200 });

  // Close dropdown on outside click
  useEffect(() => {
    function handleClickOutside(event: MouseEvent) {
      if (menuRef.current && !menuRef.current.contains(event.target as Node)) {
        setDropdownOpen(false);
      }
    }
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  return (
    <>
      <div className={`relative ${variant === "sidebar" ? "w-full" : "inline-block text-left"}`} ref={menuRef}>
        {isGuest ? (
          /* GUEST STATE */
          variant === "sidebar" ? (
            /* Sidebar Guest Profile Card */
            <button
              type="button"
              onClick={() => openAuth('login')}
              className="user-menu-sidebar-btn w-full flex items-center gap-2.5 p-2 rounded-xl text-left border transition-all duration-200 cursor-pointer shadow-none hover:border-[var(--secondary)] group"
              title={state.lang === 'bn' ? "গেস্ট মোড - লগইন করতে ক্লিক করুন" : "Guest Mode - Click to Sign In"}
            >
              <div className="w-8 h-8 rounded-full bg-[var(--secondary-soft)] border border-[var(--border)] flex items-center justify-center text-xs font-bold text-[var(--secondary-ink)] uppercase shadow-none shrink-0 transition-colors">
                <UserIcon size={14} />
              </div>
              <div className="flex-1 min-w-0">
                <p 
                  className="text-xs font-semibold break-words leading-tight transition-colors"
                  style={{ color: "var(--text)" }}
                >
                  {state.lang === 'bn' ? "গেস্ট মোড" : "Guest Mode"}
                </p>
                <p 
                  className="text-[10px] break-words mt-0.5 transition-colors flex items-center gap-1 text-[var(--secondary-ink)] font-medium"
                >
                  <span>{t.auth.logIn}</span>
                  <span className="text-[9px] opacity-70">→</span>
                </p>
              </div>
              <LogIn size={16} className="text-[var(--secondary-ink)] transition-colors shrink-0" />
            </button>
          ) : (
            /* Header Pill */
            <button
              type="button"
              onClick={() => openAuth('login')}
              className="user-menu-guest-btn flex items-center gap-2 px-3.5 py-1.5 rounded-full text-xs font-semibold border transition-all duration-200 cursor-pointer shadow-none hover:border-[var(--secondary)]"
            >
              <div className="w-5 h-5 rounded-full bg-[var(--secondary-soft)] flex items-center justify-center text-[var(--secondary-ink)]">
                <UserIcon size={12} />
              </div>
              <span style={{ color: "var(--text)" }}>
                {state.lang === 'bn' ? "গেস্ট মোড" : "Guest Mode"}
              </span>
              <span className="text-[10px] text-[var(--secondary-ink)] bg-[var(--secondary-soft)] px-1.5 py-0.5 rounded-md border border-[var(--border)]">
                {t.auth.logIn}
              </span>
            </button>
          )
        ) : (
          /* AUTHENTICATED STATE */
          variant === "sidebar" ? (
            /* Sidebar Profile Card */
            <button
              type="button"
              onClick={() => setDropdownOpen(!dropdownOpen)}
              className="user-menu-sidebar-btn w-full flex items-center gap-2.5 p-2 rounded-xl text-left border transition-all duration-200 cursor-pointer shadow-none hover:border-[var(--secondary)]"
            >
              {user?.avatarUrl ? (
                <img 
                  src={user.avatarUrl} 
                  alt={user.displayName} 
                  className="w-8 h-8 rounded-full object-cover border border-[var(--border)] shrink-0" 
                />
              ) : (
                <div 
                  className="badge-accent-solid w-8 h-8 rounded-full bg-[var(--primary)] flex items-center justify-center text-xs font-bold text-[var(--on-primary)] uppercase shadow-none shrink-0"
                >
                  {user?.displayName ? user.displayName[0] : "U"}
                </div>
              )}
              <div className="flex-1 min-w-0">
                <p 
                  className="text-xs font-semibold break-words leading-tight transition-colors"
                  style={{ color: "var(--text)" }}
                  title={user?.displayName || "Focentia User"}
                >
                  {user?.displayName || "Focentia User"}
                </p>
                <p 
                  className="text-[10px] break-all mt-0.5 transition-colors"
                  style={{ color: "var(--text-muted)" }}
                  title={user?.identifier}
                >
                  {user?.identifier}
                </p>
              </div>
              <ChevronDown 
                size={14} 
                className={`transition-transform duration-200 shrink-0 ${dropdownOpen ? "rotate-180 text-[var(--secondary-ink)]" : ""}`} 
                style={{ color: dropdownOpen ? undefined : "var(--text-muted)" }}
              />
            </button>
          ) : (
            /* Header Compact Pill */
            <button
              type="button"
              onClick={() => setDropdownOpen(!dropdownOpen)}
              className="user-menu-sidebar-btn flex items-center gap-2.5 px-3 py-1.5 rounded-full text-xs font-semibold border transition-all duration-200 cursor-pointer shadow-none hover:border-[var(--secondary)]"
            >
              {user?.avatarUrl ? (
                <img 
                  src={user.avatarUrl} 
                  alt={user.displayName} 
                  className="w-5 h-5 rounded-full object-cover border border-[var(--border)] shrink-0" 
                />
              ) : (
                <div 
                  className="badge-accent-solid w-5 h-5 rounded-full bg-[var(--primary)] flex items-center justify-center text-[10px] font-bold text-[var(--on-primary)] uppercase shadow-none shrink-0"
                >
                  {user?.displayName ? user.displayName[0] : "U"}
                </div>
              )}
              <span className="font-medium whitespace-nowrap" style={{ color: "var(--text)" }}>
                {user?.displayName || user?.identifier}
              </span>
              <ChevronDown 
                size={13} 
                className={`transition-transform duration-200 shrink-0 ${dropdownOpen ? "rotate-180 text-[var(--secondary-ink)]" : ""}`} 
                style={{ color: dropdownOpen ? undefined : "var(--text-muted)" }}
              />
            </button>
          )
        )}

        {/* Dropdown Menu */}
        {dropdownAnim.shouldRender && (
          <div
            className={`user-menu-dropdown-box absolute rounded-2xl border p-1.5 z-50 ${
              dropdownAnim.isExiting ? "motion-dropdown-exit" : "motion-dropdown"
            } ${
              variant === "sidebar" 
                ? "bottom-full mb-2 left-0 right-0 w-full" 
                : "right-0 mt-2 w-56"
            }`}
          >
            {/* User Info Header */}
            <div className="p-3 border-b mb-1" style={{ borderBottomColor: "var(--border)" }}>
              <p className="text-xs font-bold truncate" style={{ color: "var(--text)" }}>
                {user?.displayName || "FocusForge User"}
              </p>
              <p className="text-[11px] truncate mt-0.5" style={{ color: "var(--text-muted)" }}>
                {user?.identifier}
              </p>
            </div>

            {/* Actions */}
            <div className="space-y-0.5">
              <button
                type="button"
                onClick={() => {
                  setDropdownOpen(false);
                  navigateTo("profile");
                }}
                className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-xs font-medium hover:bg-[var(--surface-muted)] transition-colors text-left cursor-pointer"
                style={{ color: "var(--text)" }}
              >
                <UserIcon size={14} className="text-[var(--secondary-ink)]" />
                <span>{t.sidebar.myProfile || t.auth.profile}</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setDropdownOpen(false);
                  openAccountSwitcher();
                }}
                className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-xs font-medium hover:bg-[var(--surface-muted)] transition-colors text-left cursor-pointer"
                style={{ color: "var(--text)" }}
              >
                <Users size={14} className="text-[var(--secondary-ink)]" />
                <span>Switch Account</span>
              </button>
            </div>

            <div className="h-px my-1.5" style={{ background: "var(--border)" }} />

            {/* Log Out Action */}
            <button
              type="button"
              onClick={() => {
                setDropdownOpen(false);
                promptLogout();
              }}
              className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-xs font-medium text-[var(--danger)] hover:bg-[var(--surface-muted)] transition-colors text-left cursor-pointer"
            >
              <LogOut size={14} className="text-[var(--danger)]" />
              <span>{t.auth.logOut}</span>
            </button>
          </div>
        )}
      </div>

      {/* LOGOUT CONFIRMATION MODAL */}
      {logoutAnim.shouldRender && (
        <div className={`fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-md ${logoutAnim.isExiting ? "motion-exit-fade" : "motion-overlay"}`}>
          <div 
            className={`user-menu-dropdown-box relative w-full max-w-sm rounded-3xl border p-6 text-center ${logoutAnim.isExiting ? "motion-exit-reveal" : "motion-scale-in"}`}
          >
            <div className="w-12 h-12 rounded-2xl bg-[var(--secondary-soft)] border border-[var(--border)] flex items-center justify-center mx-auto mb-4 text-[var(--danger)]">
              <ShieldAlert size={24} />
            </div>

            <h3 className="text-lg font-bold mb-2" style={{ color: "var(--text)" }}>
              {t.auth.logOutConfirmTitle}
            </h3>
            <p className="text-xs leading-relaxed mb-6" style={{ color: "var(--text-muted)" }}>
              {t.auth.logOutConfirmDesc}
            </p>

            <div className="flex gap-3">
              <button
                type="button"
                onClick={cancelLogout}
                className="flex-1 py-2.5 px-4 rounded-xl text-xs font-semibold hover:bg-[var(--surface-muted)] border transition-all cursor-pointer"
                style={{ 
                  color: "var(--text)", 
                  borderColor: "var(--border)" 
                }}
              >
                {t.auth.cancel}
              </button>
              <button
                type="button"
                onClick={confirmLogout}
                className="btn-accent-solid flex-1 py-2.5 px-4 rounded-xl text-xs font-semibold bg-[var(--danger)] text-[var(--on-primary)] transition-all cursor-pointer"
              >
                {t.auth.logOut}
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
