"use client";

import React, { useEffect, useRef, useState } from "react";
import {
  Bell,
  BatteryCharging,
  Check,
  ChevronDown,
  ChevronUp,
  ShieldCheck,
} from "lucide-react";
import { appBlocker } from "@/lib/native/appBlocker";
import { hapticImpact, hapticNotification } from "@/lib/native/haptics";
import { BlockerSheet } from "./BlockerSheet";
import { BLOCKER_STRINGS } from "./blockerStrings";
import type { PermissionStatus } from "./types";
import styles from "./blocker.module.css";

interface SetupSheetProps {
  isOpen: boolean;
  permissions: PermissionStatus;
  onRefreshPermissions: () => Promise<PermissionStatus>;
  onAccessibilityGranted?: () => void;
  onClose: () => void;
}

export function SetupSheet({
  isOpen,
  permissions,
  onRefreshPermissions,
  onAccessibilityGranted,
  onClose,
}: SetupSheetProps) {
  const [showDisclosure, setShowDisclosure] = useState(false);
  const [triedAccessibility, setTriedAccessibility] = useState(false);
  const [showRestrictedHelp, setShowRestrictedHelp] = useState(false);
  const [justCompleted, setJustCompleted] = useState(false);

  const prevAccessibilityRef = useRef(permissions.accessibility);

  // Reset UI states cleanly when opened
  useEffect(() => {
    if (isOpen) {
      setShowDisclosure(false);
      setJustCompleted(false);
      prevAccessibilityRef.current = permissions.accessibility;
      void onRefreshPermissions();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen]);

  // Poll permissions every 1s while the Setup sheet is open (Section 3 & 4.1)
  useEffect(() => {
    if (!isOpen) return;
    const id = setInterval(() => {
      void onRefreshPermissions();
    }, 1000);
    return () => clearInterval(id);
  }, [isOpen, onRefreshPermissions]);

  // Auto-expand restricted settings help on Android 13+ if user came back and toggle was still grey
  useEffect(() => {
    if (
      isOpen &&
      triedAccessibility &&
      !permissions.accessibility &&
      (permissions.sdkInt ?? 33) >= 33
    ) {
      setShowRestrictedHelp(true);
    }
  }, [isOpen, triedAccessibility, permissions.accessibility, permissions.sdkInt]);

  // Auto-close with success animation when Step #1 (Accessibility) is granted
  useEffect(() => {
    if (!isOpen) return;
    const wasOff = !prevAccessibilityRef.current;
    prevAccessibilityRef.current = permissions.accessibility;

    if (wasOff && permissions.accessibility) {
      setShowDisclosure(false);
      setJustCompleted(true);
      void hapticNotification("success");
      onAccessibilityGranted?.();
      const timer = setTimeout(() => {
        onClose();
      }, 650);
      return () => clearTimeout(timer);
    }
  }, [isOpen, permissions.accessibility, onAccessibilityGranted, onClose]);

  const handleOpenAccessibility = async () => {
    void hapticImpact("light");
    setTriedAccessibility(true);
    setShowDisclosure(false);
    await appBlocker.openAccessibilitySettings();
  };

  return (
    <BlockerSheet
      isOpen={isOpen}
      onClose={onClose}
      title={justCompleted ? BLOCKER_STRINGS.setupDoneTitle : BLOCKER_STRINGS.setupTitle}
      subtitle={
        justCompleted ? BLOCKER_STRINGS.setupDoneSubtitle : BLOCKER_STRINGS.setupSubtitle
      }
      subViewName="blocker-setup-sheet"
      footer={
        <button
          type="button"
          onClick={onClose}
          className={`${styles.focusRing} w-full min-h-[48px] rounded-xl text-sm font-semibold text-[var(--color-muted-foreground)] hover:text-[var(--color-foreground)] hover:bg-black/5 dark:hover:bg-white/5 transition-colors cursor-pointer`}
        >
          {BLOCKER_STRINGS.setupLater}
        </button>
      }
    >
      {justCompleted ? (
        <div className="py-8 flex flex-col items-center justify-center text-center gap-3">
          <div className="w-16 h-16 rounded-full bg-[var(--color-success)]/15 border border-[var(--color-success)]/40 flex items-center justify-center text-[var(--color-success)]">
            <Check className="w-8 h-8" strokeWidth={2.5} />
          </div>
          <p className="text-base font-bold text-[var(--color-foreground)]">
            {BLOCKER_STRINGS.setupDoneTitle}
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {/* 1. Accessibility (Required) */}
          <div className="rounded-2xl border border-[var(--color-border)] bg-[var(--color-surface)] p-4 space-y-3">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-start gap-3 min-w-0">
                <div
                  className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
                    permissions.accessibility
                      ? "bg-[var(--color-success)]/15 text-[var(--color-success)]"
                      : "bg-[var(--color-accent)]/12 text-[var(--color-accent)]"
                  }`}
                >
                  {permissions.accessibility ? (
                    <Check className="w-5 h-5" strokeWidth={2.5} />
                  ) : (
                    <ShieldCheck className="w-5 h-5" />
                  )}
                </div>
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-[15px] font-semibold text-[var(--color-foreground)]">
                      {BLOCKER_STRINGS.setupStep1Title}
                    </span>
                    <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-[var(--color-accent)]/15 text-[var(--color-accent)]">
                      {BLOCKER_STRINGS.setupStep1BadgeRequired}
                    </span>
                  </div>
                </div>
              </div>

              {permissions.accessibility ? (
                <span className="inline-flex items-center justify-center w-9 h-9 rounded-full bg-[var(--color-success)] text-white shrink-0">
                  <Check className="w-4 h-4" strokeWidth={2.5} />
                </span>
              ) : !showDisclosure ? (
                <button
                  type="button"
                  onClick={() => {
                    void hapticImpact("light");
                    setShowDisclosure(true);
                  }}
                  className={`${styles.focusRing} btn-primary min-h-[48px] px-4 rounded-xl text-sm font-semibold shrink-0 cursor-pointer`}
                >
                  {BLOCKER_STRINGS.setupStep1Button}
                </button>
              ) : null}
            </div>

            {/* Prominent Disclosure Card before leaving app (Tap 1 -> openAccessibilitySettings) */}
            {!permissions.accessibility && showDisclosure && (
              <div className="rounded-xl border border-[var(--color-accent)]/35 bg-[var(--color-accent)]/10 p-3.5 space-y-3">
                <p className={`text-sm text-[var(--color-foreground)] ${styles.banglaBody}`}>
                  {BLOCKER_STRINGS.setupStep1Disclosure}
                </p>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => void handleOpenAccessibility()}
                    className={`${styles.focusRing} btn-primary flex-1 min-h-[48px] px-4 rounded-xl text-sm font-semibold cursor-pointer`}
                  >
                    {BLOCKER_STRINGS.setupStep1DisclosureConfirm}
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowDisclosure(false)}
                    className={`${styles.focusRing} min-h-[48px] px-3.5 rounded-xl text-sm font-medium border border-[var(--color-border)] text-[var(--color-muted-foreground)] cursor-pointer`}
                  >
                    {BLOCKER_STRINGS.setupStep1Cancel}
                  </button>
                </div>
              </div>
            )}

            {/* Expandable "Restricted settings" help (Android 13+ sideloaded APK) */}
            {!permissions.accessibility && (
              <div className="pt-1 border-t border-[var(--color-border)]">
                <button
                  type="button"
                  onClick={() => setShowRestrictedHelp((v) => !v)}
                  className={`${styles.focusRing} w-full min-h-[44px] flex items-center justify-between text-xs font-semibold text-[var(--color-muted-foreground)] hover:text-[var(--color-foreground)] cursor-pointer`}
                >
                  <span>{BLOCKER_STRINGS.setupRestrictedToggle}</span>
                  {showRestrictedHelp ? (
                    <ChevronUp className="w-4 h-4 shrink-0" />
                  ) : (
                    <ChevronDown className="w-4 h-4 shrink-0" />
                  )}
                </button>

                {showRestrictedHelp && (
                  <div className="mt-2 rounded-xl border border-[var(--color-warning)]/35 bg-[var(--color-warning)]/10 p-3 space-y-2.5">
                    <p className={`text-xs sm:text-[13px] text-[var(--color-foreground)] ${styles.banglaBody}`}>
                      {BLOCKER_STRINGS.setupRestrictedBody}
                    </p>
                    <button
                      type="button"
                      onClick={() => void appBlocker.openAppInfo()}
                      className={`${styles.focusRing} min-h-[48px] px-4 rounded-xl text-xs sm:text-sm font-semibold border border-[var(--color-border)] bg-[var(--color-bg-elevated)] text-[var(--color-foreground)] cursor-pointer`}
                    >
                      {BLOCKER_STRINGS.setupRestrictedButton}
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>

          {/* 2. Ignore Battery Optimization (Recommended) */}
          <div className="rounded-2xl border border-[var(--color-border)] bg-[var(--color-surface)] p-4 flex items-center justify-between gap-3">
            <div className="flex items-start gap-3 min-w-0">
              <div
                className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
                  permissions.batteryOptimizationIgnored
                    ? "bg-[var(--color-success)]/15 text-[var(--color-success)]"
                    : "bg-black/5 dark:bg-white/5 text-[var(--color-muted-foreground)]"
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
                  <span className="text-[15px] font-semibold text-[var(--color-foreground)]">
                    {BLOCKER_STRINGS.setupStep2Title}
                  </span>
                  <span className="text-[11px] font-medium px-2 py-0.5 rounded-full bg-black/5 dark:bg-white/10 text-[var(--color-muted-foreground)]">
                    {BLOCKER_STRINGS.setupStep2BadgeRec}
                  </span>
                </div>
                <p className={`text-xs text-[var(--color-muted-foreground)] mt-0.5 ${styles.banglaBody}`}>
                  {BLOCKER_STRINGS.setupStep2Desc}
                </p>
              </div>
            </div>

            {permissions.batteryOptimizationIgnored ? (
              <span className="inline-flex items-center justify-center w-9 h-9 rounded-full bg-[var(--color-success)] text-white shrink-0">
                <Check className="w-4 h-4" strokeWidth={2.5} />
              </span>
            ) : (
              <button
                type="button"
                onClick={() => void appBlocker.requestIgnoreBatteryOptimizations()}
                className={`${styles.focusRing} min-h-[48px] px-3.5 rounded-xl text-xs sm:text-sm font-semibold border border-[var(--color-border)] bg-[var(--color-bg-elevated)] hover:bg-[var(--color-surface-hover)] text-[var(--color-foreground)] shrink-0 cursor-pointer`}
              >
                {BLOCKER_STRINGS.setupStep2Button}
              </button>
            )}
          </div>

          {/* 3. Notifications (Optional, Android 13+) */}
          <div className="rounded-2xl border border-[var(--color-border)] bg-[var(--color-surface)] p-4 flex items-center justify-between gap-3">
            <div className="flex items-start gap-3 min-w-0">
              <div
                className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
                  permissions.notifications
                    ? "bg-[var(--color-success)]/15 text-[var(--color-success)]"
                    : "bg-black/5 dark:bg-white/5 text-[var(--color-muted-foreground)]"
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
                  <span className="text-[15px] font-semibold text-[var(--color-foreground)]">
                    {BLOCKER_STRINGS.setupStep3Title}
                  </span>
                  <span className="text-[11px] font-medium px-2 py-0.5 rounded-full bg-black/5 dark:bg-white/10 text-[var(--color-muted-foreground)]">
                    {BLOCKER_STRINGS.setupStep3BadgeOpt}
                  </span>
                </div>
                <p className={`text-xs text-[var(--color-muted-foreground)] mt-0.5 ${styles.banglaBody}`}>
                  {BLOCKER_STRINGS.setupStep3Desc}
                </p>
              </div>
            </div>

            {permissions.notifications ? (
              <span className="inline-flex items-center justify-center w-9 h-9 rounded-full bg-[var(--color-success)] text-white shrink-0">
                <Check className="w-4 h-4" strokeWidth={2.5} />
              </span>
            ) : (
              <button
                type="button"
                onClick={() => void appBlocker.requestNotificationPermission()}
                className={`${styles.focusRing} min-h-[48px] px-3.5 rounded-xl text-xs sm:text-sm font-semibold border border-[var(--color-border)] bg-[var(--color-bg-elevated)] hover:bg-[var(--color-surface-hover)] text-[var(--color-foreground)] shrink-0 cursor-pointer`}
              >
                {BLOCKER_STRINGS.setupStep3Button}
              </button>
            )}
          </div>
        </div>
      )}
    </BlockerSheet>
  );
}
