"use client";

import React, { useState, useEffect } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  ShieldCheck,
  Menu,
  X,
  ArrowLeft,
  Loader2,
} from "lucide-react";
import { ADMIN_NAV_ITEMS } from "./AdminSidebar";

export function AdminMobileNav() {
  const pathname = usePathname();
  const [isOpen, setIsOpen] = useState(false);
  const [pendingHref, setPendingHref] = useState<string | null>(null);

  useEffect(() => {
    setPendingHref(null);
  }, [pathname]);

  const effectivePath = pendingHref || pathname;
  const activeItem = ADMIN_NAV_ITEMS.find(
    (item) => effectivePath === item.href || (item.href !== "/admin/overview" && effectivePath.startsWith(item.href))
  ) || ADMIN_NAV_ITEMS[0];

  return (
    <>
      <header
        className="md:hidden sticky top-0 z-30 flex items-center justify-between px-4 py-2.5 bg-[var(--surface)]/95 border-b border-[var(--border)] backdrop-blur-xl shrink-0 select-none min-h-[52px]"
        style={{ paddingTop: "calc(0.625rem + env(safe-area-inset-top, 0px))" }}
      >
        <Link
          href="/"
          className="flex items-center gap-1.5 text-xs font-semibold text-[var(--text-muted)] hover:text-[var(--text)] p-1 -ml-1 rounded-lg"
          aria-label="Back to Focentia"
        >
          <ArrowLeft size={16} />
          <span>App</span>
        </Link>

        <div className="flex items-center gap-2">
          <div className="w-6 h-6 rounded-lg bg-[var(--primary)] text-[var(--on-primary)] flex items-center justify-center">
            <ShieldCheck size={14} />
          </div>
          <span className="font-bold text-sm text-[var(--text)]">
            {activeItem.label}
          </span>
        </div>

        <button
          type="button"
          onClick={() => setIsOpen(!isOpen)}
          className="w-9 h-9 rounded-xl flex items-center justify-center text-[var(--text-muted)] hover:bg-[var(--surface-muted)] transition-colors"
          aria-label={isOpen ? "Close menu" : "Open sections menu"}
        >
          {isOpen ? <X size={19} /> : <Menu size={19} />}
        </button>
      </header>

      {/* Mobile Drawer Overlay */}
      {isOpen && (
        <div className="md:hidden fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex flex-col justify-end">
          <div
            className="w-full max-h-[80vh] bg-[var(--surface)] rounded-t-3xl border-t border-[var(--border)] flex flex-col p-4 shadow-xl overflow-hidden"
            style={{ paddingBottom: "calc(1rem + env(safe-area-inset-bottom, 16px))" }}
          >
            <div className="flex items-center justify-between pb-3 border-b border-[var(--border)]">
              <span className="text-sm font-bold text-[var(--text)]">
                Admin Sections (17)
              </span>
              <button
                type="button"
                onClick={() => setIsOpen(false)}
                className="w-8 h-8 rounded-lg flex items-center justify-center text-[var(--text-muted)] hover:text-[var(--text)]"
              >
                <X size={18} />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto py-2 space-y-1">
              {ADMIN_NAV_ITEMS.map((item) => {
                const Icon = item.icon;
                const isCurrent = pathname === item.href || (item.href !== "/admin/overview" && pathname.startsWith(item.href));
                const isPending = pendingHref === item.href;
                const isActive = isPending || (pendingHref === null && isCurrent);

                return (
                  <Link
                    key={item.id}
                    href={item.href}
                    prefetch={true}
                    onClick={() => {
                      setPendingHref(item.href);
                      setIsOpen(false);
                    }}
                    className={`flex items-center gap-3 px-3 py-2.5 rounded-xl text-xs font-semibold transition-colors ${
                      isActive
                        ? "bg-[var(--secondary-soft)] text-[var(--secondary-ink)] font-bold"
                        : "text-[var(--text-muted)] hover:bg-[var(--surface-muted)]"
                    }`}
                  >
                    {isPending ? (
                      <Loader2 size={17} className="animate-spin text-[var(--secondary-ink)] shrink-0" />
                    ) : (
                      <Icon size={17} className={isActive ? "text-[var(--secondary-ink)]" : "text-[var(--text-muted)]"} />
                    )}
                    <span>{item.label}</span>
                  </Link>
                );
              })}
            </div>
          </div>
        </div>
      )}
    </>
  );
}
