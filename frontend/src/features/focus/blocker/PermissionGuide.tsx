"use client";

import React, { useMemo, useState } from "react";
import { ArrowLeft } from "lucide-react";
import { appBlocker } from "@/lib/native/appBlocker";
import { formatBlockerNumber, getBlockerStrings } from "./blockerStrings";
import type { BlockPermissionStatus, BlockerLang } from "./types";
import styles from "./blocker.module.css";

interface PermissionGuideProps {
  lang: BlockerLang;
  permissions: BlockPermissionStatus;
  onRefreshPermissions: () => Promise<BlockPermissionStatus>;
  onClose: () => void;
}

type GuideStepId =
  | "restricted"
  | "accessibility"
  | "overlay"
  | "notifications"
  | "battery";

interface GuideStep {
  id: GuideStepId;
  title: string;
  body: string;
  cta: string;
  granted: boolean;
  onAction: () => Promise<void>;
}

function isKnownOemWithAggressiveKill(manufacturer?: string): boolean {
  const m = (manufacturer || "").toLowerCase();
  return (
    m.includes("xiaomi") ||
    m.includes("redmi") ||
    m.includes("poco") ||
    m.includes("oppo") ||
    m.includes("realme") ||
    m.includes("vivo") ||
    m.includes("infinix") ||
    m.includes("tecno") ||
    m.includes("itel") ||
    m.includes("samsung")
  );
}

export function PermissionGuide({
  lang,
  permissions,
  onRefreshPermissions,
  onClose,
}: PermissionGuideProps) {
  const strings = getBlockerStrings(lang);

  const steps = useMemo<GuideStep[]>(() => {
    const list: GuideStep[] = [];
    const sdkInt = permissions.sdkInt ?? 33;

    if (sdkInt >= 33) {
      list.push({
        id: "restricted",
        title: strings.guideRestrictedTitle,
        body: strings.guideRestrictedBody,
        cta: strings.guideRestrictedCta,
        // Once Accessibility is enabled on Android 13+, restricted settings have been unlocked.
        granted: permissions.accessibility,
        onAction: async () => {
          await appBlocker.openAppDetailsSettings();
        },
      });
    }

    list.push({
      id: "accessibility",
      title: strings.guideAccessibilityTitle,
      body: strings.guideAccessibilityBody,
      cta: strings.guideAccessibilityCta,
      granted: permissions.accessibility,
      onAction: async () => {
        await appBlocker.openAccessibilitySettings();
      },
    });

    list.push({
      id: "overlay",
      title: strings.guideOverlayTitle,
      body: strings.guideOverlayBody,
      cta: strings.guideOverlayCta,
      granted: permissions.overlay,
      onAction: async () => {
        await appBlocker.openOverlaySettings();
      },
    });

    list.push({
      id: "notifications",
      title: strings.guideNotificationsTitle,
      body: strings.guideNotificationsBody,
      cta: strings.guideNotificationsCta,
      granted: permissions.notifications,
      onAction: async () => {
        await appBlocker.requestNotificationPermission();
        await onRefreshPermissions();
      },
    });

    list.push({
      id: "battery",
      title: strings.guideBatteryTitle,
      body: strings.guideBatteryBody,
      cta: strings.guideBatteryCta,
      granted: permissions.batteryOptimizationIgnored,
      onAction: async () => {
        await appBlocker.openBatterySettings();
      },
    });

    return list;
  }, [permissions, strings, onRefreshPermissions]);

  // Start at the first pending step if any
  const [stepIndex, setStepIndex] = useState<number>(() => {
    const firstPending = steps.findIndex((s) => !s.granted);
    return firstPending >= 0 ? firstPending : 0;
  });

  const safeIndex = Math.min(stepIndex, Math.max(0, steps.length - 1));
  const currentStep = steps[safeIndex];
  const isLastStep = safeIndex >= steps.length - 1;
  const showOemHint =
    currentStep.id === "battery" &&
    isKnownOemWithAggressiveKill(permissions.manufacturer);

  return (
    <div className={`${styles.fadeIn} w-full pb-14`}>
      {/* Top Bar */}
      <div className="flex items-center justify-between gap-3 pb-4 border-b border-[var(--color-border)]">
        <div className="flex items-center gap-3 min-w-0">
          <button
            type="button"
            onClick={onClose}
            className={`${styles.focusRing} inline-flex items-center justify-center w-9 h-9 rounded-full text-[#52627A] dark:text-zinc-400 hover:text-[#111827] dark:hover:text-white hover:bg-black/5 dark:hover:bg-white/10 active:scale-95 transition-colors cursor-pointer shrink-0`}
            aria-label={strings.backLabel}
            title={strings.backLabel}
          >
            <ArrowLeft className="w-5 h-5" strokeWidth={2} />
          </button>

          <span className="text-sm font-medium text-[var(--color-muted-foreground)]">
            {strings.guideStepCounterPrefix}{" "}
            {formatBlockerNumber(safeIndex + 1, lang)}{" "}
            {strings.guideStepOf}{" "}
            {formatBlockerNumber(steps.length, lang)}
          </span>
        </div>

        <button
          type="button"
          onClick={onClose}
          className={`${styles.focusRing} min-h-[44px] px-2 text-[15px] font-medium text-[var(--color-muted-foreground)] hover:text-[var(--color-foreground)] cursor-pointer`}
        >
          {strings.guideLaterLink}
        </button>
      </div>

      {/* Single Step Content */}
      <div className="pt-8 pb-6 space-y-5">
        <div className="text-sm font-semibold text-[var(--color-muted-foreground)]">
          {currentStep.granted
            ? strings.guideGrantedBadge
            : strings.guidePendingBadge}
        </div>

        <h2
          className={`${styles.headerTitle} text-[var(--color-foreground)] ${styles.banglaBody}`}
        >
          {currentStep.title}
        </h2>

        <p
          className={`text-base sm:text-[17px] text-[var(--color-muted-foreground)] ${styles.banglaBody}`}
        >
          {currentStep.body}
        </p>

        {showOemHint && (
          <div className="pt-4 border-t border-[var(--color-border)] space-y-2">
            <div className="text-sm font-semibold text-[var(--color-foreground)]">
              {strings.guideOemHintTitle}
              {permissions.manufacturer ? ` (${permissions.manufacturer})` : ""}
            </div>
            <p className={`text-[15px] text-[var(--color-muted-foreground)] ${styles.banglaBody}`}>
              {strings.guideOemHintBody}
            </p>
            <button
              type="button"
              onClick={() => void appBlocker.openBatterySettings({ oemAutostart: true })}
              className={`${styles.focusRing} min-h-[48px] px-1 text-[15px] font-semibold text-[#223A5E] dark:text-[var(--color-accent)] hover:underline cursor-pointer`}
            >
              {strings.guideOemSettingsCta}
            </button>
          </div>
        )}
      </div>

      {/* Primary CTA + Quiet Next/Later Controls */}
      <div className="pt-6 space-y-3">
        <button
          type="button"
          onClick={() => void currentStep.onAction()}
          className={`${styles.focusRing} btn-primary w-full min-h-[52px] text-base font-semibold cursor-pointer`}
        >
          {currentStep.cta}
        </button>

        <div className="flex items-center justify-between pt-2">
          <button
            type="button"
            disabled={safeIndex === 0}
            onClick={() => setStepIndex((i) => Math.max(0, i - 1))}
            className={`${styles.focusRing} min-h-[48px] px-2 text-[15px] font-medium text-[var(--color-muted-foreground)] hover:text-[var(--color-foreground)] disabled:opacity-35 cursor-pointer disabled:cursor-not-allowed`}
          >
            {strings.backLabel}
          </button>

          <button
            type="button"
            onClick={() => {
              if (isLastStep) {
                onClose();
              } else {
                setStepIndex((i) => Math.min(steps.length - 1, i + 1));
              }
            }}
            className={`${styles.focusRing} min-h-[48px] px-2 text-[15px] font-semibold text-[var(--color-foreground)] hover:underline cursor-pointer`}
          >
            {isLastStep ? strings.guideFinishButton : strings.guideNextButton}
          </button>
        </div>
      </div>
    </div>
  );
}
