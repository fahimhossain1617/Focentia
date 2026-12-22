"use client";

import React, { useEffect, useRef, useState } from "react";
import {
  Bell,
  BatteryCharging,
  Check,
  Layers,
  ShieldCheck,
} from "lucide-react";
import { appBlocker } from "@/lib/native/appBlocker";
import { hapticImpact, hapticNotification } from "@/lib/native/haptics";
import { useTranslation } from "@/hooks/useTranslation";
import { BlockerSheet } from "./BlockerSheet";
import { getBlockerStrings } from "./blockerStrings";
import type { PermissionStatus } from "./types";
import styles from "./blocker.module.css";

interface SetupSheetProps {
  isOpen: boolean;
  permissions: PermissionStatus;
  onRefreshPermissions: () => Promise<PermissionStatus>;
  onPermissionsGranted?: () => void;
  onClose: () => void;
}

export function SetupSheet({
  isOpen,
  permissions,
  onRefreshPermissions,
  onPermissionsGranted,
  onClose,
}: SetupSheetProps) {
  const { lang } = useTranslation();
  const S = getBlockerStrings(lang === "bn" ? "bn" : "en");
  const [justCompleted, setJustCompleted] = useState(false);

  const allRequiredGranted = permissions.usageAccess && permissions.overlay;
  const prevRequiredRef = useRef(allRequiredGranted);

  // Reset UI states cleanly when opened
  useEffect(() => {
    if (isOpen) {
      setJustCompleted(false);
      prevRequiredRef.current = permissions.usageAccess && permissions.overlay;
      void onRefreshPermissions();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen]);

  // Poll permissions every 1s and refresh immediately on resume while the Setup sheet is open
  useEffect(() => {
    if (!isOpen) return;
    const refreshNow = () => {
      void onRefreshPermissions();
    };
    const onVisibility = () => {
      if (document.visibilityState === "visible") refreshNow();
    };
    const id = setInterval(refreshNow, 1000);
    window.addEventListener("focus", refreshNow);
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      clearInterval(id);
      window.removeEventListener("focus", refreshNow);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [isOpen, onRefreshPermissions]);

  // Auto-close with success animation when both Usage Access and Overlay are granted
  useEffect(() => {
    if (!isOpen) return;
    const wasOff = !prevRequiredRef.current;
    prevRequiredRef.current = allRequiredGranted;

    if (wasOff && allRequiredGranted) {
      setJustCompleted(true);
      void hapticNotification("success");
      onPermissionsGranted?.();
      const timer = setTimeout(() => {
        onClose();
      }, 650);
      return () => clearTimeout(timer);
    }
  }, [isOpen, allRequiredGranted, onPermissionsGranted, onClose]);

  const isBn = lang === "bn";

  return (
    <BlockerSheet
      isOpen={isOpen}
      onClose={onClose}
      title={justCompleted ? S.setupDoneTitle : S.setupTitle}
      subtitle={justCompleted ? S.setupDoneSubtitle : S.setupSubtitle}
      subViewName="blocker-setup-sheet"
    >
      {justCompleted ? (
        <div className="py-8 flex flex-col items-center justify-center text-center gap-3">
          <div className="w-16 h-16 rounded-full bg-[var(--secondary-soft)] border border-[var(--border)] flex items-center justify-center text-[var(--success)]">
            <Check className="w-8 h-8" strokeWidth={2.5} />
          </div>
          <p className="text-base font-bold text-[var(--text)]">
            {S.setupDoneTitle}
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {/* 1. Usage Access (Required) */}
          <div className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4 flex items-center justify-between gap-3">
            <div className="flex items-start gap-3 min-w-0">
              <div
                className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
                  permissions.usageAccess
                    ? "bg-[var(--secondary-soft)] text-[var(--success)]"
                    : "bg-[var(--secondary-soft)] text-[var(--secondary-ink)]"
                }`}
              >
                {permissions.usageAccess ? (
                  <Check className="w-5 h-5" strokeWidth={2.5} />
                ) : (
                  <ShieldCheck className="w-5 h-5" />
                )}
              </div>
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-[15px] font-semibold text-[var(--text)]">
                    {S.setupStep1Title}
                  </span>
                  <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-[var(--secondary-soft)] text-[var(--secondary-ink)]">
                    {S.setupStep1BadgeRequired}
                  </span>
                </div>
                <p className={`text-xs text-[var(--text-muted)] mt-0.5 ${styles.banglaBody}`}>
                  {S.setupStep1Desc}
                </p>
              </div>
            </div>

            {permissions.usageAccess ? (
              <span className="inline-flex items-center justify-center w-9 h-9 rounded-full bg-[var(--secondary)] text-[var(--on-secondary)] shrink-0">
                <Check className="w-4 h-4" strokeWidth={2.5} />
              </span>
            ) : (
              <button
                type="button"
                onClick={() => {
                  void hapticImpact("light");
                  void appBlocker.openUsageAccessSettings();
                }}
                className={`${styles.focusRing} btn-primary min-h-[48px] px-4 rounded-xl text-sm font-semibold shrink-0 cursor-pointer`}
              >
                {S.setupStep1Button}
              </button>
            )}
          </div>

          {/* 2. Display over other apps (Required) */}
          <div className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4 flex items-center justify-between gap-3">
            <div className="flex items-start gap-3 min-w-0">
              <div
                className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
                  permissions.overlay
                    ? "bg-[var(--secondary-soft)] text-[var(--success)]"
                    : "bg-[var(--secondary-soft)] text-[var(--secondary-ink)]"
                }`}
              >
                {permissions.overlay ? (
                  <Check className="w-5 h-5" strokeWidth={2.5} />
                ) : (
                  <Layers className="w-5 h-5" />
                )}
              </div>
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-[15px] font-semibold text-[var(--text)]">
                    {S.setupStep1bTitle}
                  </span>
                  <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-[var(--secondary-soft)] text-[var(--secondary-ink)]">
                    {S.setupStep1BadgeRequired}
                  </span>
                </div>
                <p className={`text-xs text-[var(--text-muted)] mt-0.5 ${styles.banglaBody}`}>
                  {S.setupStep1bDesc}
                </p>
              </div>
            </div>

            {permissions.overlay ? (
              <span className="inline-flex items-center justify-center w-9 h-9 rounded-full bg-[var(--secondary)] text-[var(--on-secondary)] shrink-0">
                <Check className="w-4 h-4" strokeWidth={2.5} />
              </span>
            ) : (
              <button
                type="button"
                onClick={() => {
                  void hapticImpact("light");
                  void appBlocker.openOverlaySettings();
                }}
                className={`${styles.focusRing} btn-primary min-h-[48px] px-4 rounded-xl text-sm font-semibold shrink-0 cursor-pointer`}
              >
                {S.setupStep1bButton}
              </button>
            )}
          </div>

          {/* 3. Ignore Battery Optimization (Recommended) */}
          <div className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4 flex items-center justify-between gap-3">
            <div className="flex items-start gap-3 min-w-0">
              <div
                className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
                  permissions.batteryOptimizationIgnored
                    ? "bg-[var(--secondary-soft)] text-[var(--success)]"
                    : "bg-[var(--surface-muted)] text-[var(--text-muted)]"
                }`}
              >
                {permissions.batteryOptimizationIgnored ? (
                  <Check className="w-5 h-5" strokeWidth={2.5} />
                ) : (
                  <BatteryCharging className="w-5 h-5" />
                )}
              </div>
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-[15px] font-semibold text-[var(--text)]">
                    {S.setupStep2Title}
                  </span>
                  <span className="text-[11px] font-medium px-2 py-0.5 rounded-full bg-[var(--surface-muted)] text-[var(--text-muted)]">
                    {S.setupStep2BadgeRec}
                  </span>
                </div>
                <p className={`text-xs text-[var(--text-muted)] mt-0.5 ${styles.banglaBody}`}>
                  {S.setupStep2Desc}
                </p>
              </div>
            </div>

            {permissions.batteryOptimizationIgnored ? (
              <span className="inline-flex items-center justify-center w-9 h-9 rounded-full bg-[var(--secondary)] text-[var(--on-secondary)] shrink-0">
                <Check className="w-4 h-4" strokeWidth={2.5} />
              </span>
            ) : (
              <button
                type="button"
                onClick={() => void appBlocker.requestIgnoreBatteryOptimizations()}
                className={`${styles.focusRing} min-h-[48px] px-3.5 rounded-xl text-xs sm:text-sm font-semibold border border-[var(--border)] bg-[var(--surface)] hover:bg-[var(--surface-muted)] text-[var(--text)] shrink-0 cursor-pointer`}
              >
                {S.setupStep2Button}
              </button>
            )}
          </div>

          {/* 4. Notifications (Optional, Android 13+) */}
          <div className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4 flex items-center justify-between gap-3">
            <div className="flex items-start gap-3 min-w-0">
              <div
                className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
                  permissions.notifications
                    ? "bg-[var(--secondary-soft)] text-[var(--success)]"
                    : "bg-[var(--surface-muted)] text-[var(--text-muted)]"
                }`}
              >
                {permissions.notifications ? (
                  <Check className="w-5 h-5" strokeWidth={2.5} />
                ) : (
                  <Bell className="w-5 h-5" />
                )}
              </div>
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-[15px] font-semibold text-[var(--text)]">
                    {S.setupStep3Title}
                  </span>
                  <span className="text-[11px] font-medium px-2 py-0.5 rounded-full bg-[var(--surface-muted)] text-[var(--text-muted)]">
                    {S.setupStep3BadgeOpt}
                  </span>
                </div>
                <p className={`text-xs text-[var(--text-muted)] mt-0.5 ${styles.banglaBody}`}>
                  {S.setupStep3Desc}
                </p>
              </div>
            </div>

            {permissions.notifications ? (
              <span className="inline-flex items-center justify-center w-9 h-9 rounded-full bg-[var(--secondary)] text-[var(--on-secondary)] shrink-0">
                <Check className="w-4 h-4" strokeWidth={2.5} />
              </span>
            ) : (
              <button
                type="button"
                onClick={() => void appBlocker.requestNotificationPermission()}
                className={`${styles.focusRing} min-h-[48px] px-3.5 rounded-xl text-xs sm:text-sm font-semibold border border-[var(--border)] bg-[var(--surface)] hover:bg-[var(--surface-muted)] text-[var(--text)] shrink-0 cursor-pointer`}
              >
                {S.setupStep3Button}
              </button>
            )}
          </div>

          <button
            type="button"
            onClick={onClose}
            className={`${styles.focusRing} w-full min-h-[48px] rounded-xl text-sm font-semibold text-[var(--text-muted)] hover:text-[var(--text)] hover:bg-[var(--surface-muted)] transition-colors cursor-pointer`}
          >
            {S.setupLater}
          </button>

          {!allRequiredGranted && (
            <div className="pt-4 mt-2 border-t border-[var(--border)]">
              <p className={`text-sm font-semibold text-[var(--text)] mb-2 ${styles.banglaBody}`}>
                {isBn ? "এনাবেল করতে পারছেন না?" : "Can't enable it?"}
              </p>
              <div className={`divide-y divide-[var(--border)] text-xs text-[var(--text-muted)] ${styles.banglaBody}`}>
                <p className="py-2">
                  {isBn
                    ? "১. উপরের \"Allow\" চেপে অন করার চেষ্টা করুন। \"App was denied access\" দেখালে \"Close\" চেপে ফিরে আসুন।"
                    : "1. Tap \"Allow\" above and try to turn it on. If you see \"App was denied access\", tap \"Close\" and come back."}
                </p>
                <div className="py-2">
                  <p>{isBn ? "২. App info খুলুন।" : "2. Open App info."}</p>
                  <button
                    type="button"
                    onClick={() => {
                      void hapticImpact("light");
                      void appBlocker.openAppInfo();
                    }}
                    className={`${styles.focusRing} mt-1 py-1 text-xs font-semibold text-[var(--secondary-ink)] hover:underline cursor-pointer`}
                  >
                    {isBn ? "App info খুলুন" : "Open App info"}
                  </button>
                </div>
                <p className="py-2">
                  {isBn
                    ? "৩. উপরের ⋮ চাপুন, তারপর \"Allow restricted settings\" চাপুন।"
                    : "3. Tap ⋮ at the top, then tap \"Allow restricted settings\"."}
                </p>
                <p className="py-2">
                  {isBn
                    ? "৪. ফিঙ্গারপ্রিন্ট বা PIN দিন।"
                    : "4. Use your fingerprint or PIN."}
                </p>
                <p className="pt-2">
                  {isBn
                    ? "৫. ফিরে এসে আবার \"Allow\" চাপুন।"
                    : "5. Come back and tap \"Allow\" again."}
                </p>
              </div>
            </div>
          )}
        </div>
      )}
    </BlockerSheet>
  );
}
