"use client";

import React, { useState } from "react";
import { useAppContext } from "../../context/AppContext";
import { useAuth } from "../../context/AuthContext";
import ConfirmDeleteModal from "../../components/ui/ConfirmDeleteModal";
import ReelsConsentModal, { type ConsentTarget } from "./ReelsConsentModal";
import { useReelsCounterData } from "./useReelsCounterData";
import { formatDurationMs } from "./reelsAnalytics";
import { SOCIAL_PLATFORM_KEYS, type SocialPlatformKey } from "./types";

interface ReelsCounterSettingsPageProps {
  onOpenPrivacyPolicy?: () => void;
}

const PLATFORM_LABELS: Record<SocialPlatformKey, { en: string; bn: string }> = {
  facebook: { en: "Facebook", bn: "Facebook" },
  instagram: { en: "Instagram", bn: "Instagram" },
  youtube: { en: "YouTube", bn: "YouTube" },
  tiktok: { en: "TikTok", bn: "TikTok" },
};

function formatBanglaNumber(n: number): string {
  const digits = ["০", "১", "২", "৩", "৪", "৫", "৬", "৭", "৮", "৯"];
  return String(Math.max(0, Math.floor(n))).replace(/\d/g, (d) => digits[Number(d)] ?? d);
}

export default function ReelsCounterSettingsPage({
  onOpenPrivacyPolicy,
}: ReelsCounterSettingsPageProps) {
  const { state } = useAppContext();
  const { user, isGuest } = useAuth();
  const isAuthenticated = Boolean(user && !isGuest);
  const lang: "en" | "bn" = state?.lang === "bn" ? "bn" : "en";
  const isBn = lang === "bn";

  const {
    isAndroid,
    capability,
    permissions,
    settings,
    todaySummary,
    weekSummary,
    isReelsEffectivelyActive,
    isUsageEffectivelyActive,
    setReelsCounterEnabled,
    setUsageTrackingEnabled,
    setPlatformEnabled,
    openAccessibilitySettings,
    openUsageAccessSettings,
    openAppInfo,
    deleteAllData,
  } = useReelsCounterData();

  const [range, setRange] = useState<"today" | "7d">("today");
  const [consentTarget, setConsentTarget] = useState<ConsentTarget | null>(null);
  const [showDeleteModal, setShowDeleteModal] = useState(false);
  const [deleteSuccess, setDeleteSuccess] = useState(false);

  const activeSummary = range === "today" ? todaySummary : weekSummary;

  const handleToggleReels = async () => {
    if (!capability.reelsCounterSupported) return;
    if (settings.reelsCounterEnabled) {
      await setReelsCounterEnabled(false);
    } else if (permissions.accessibilityGranted) {
      await setReelsCounterEnabled(true);
    } else {
      setConsentTarget("accessibility");
    }
  };

  const handleToggleUsage = async () => {
    if (settings.usageTrackingEnabled) {
      await setUsageTrackingEnabled(false);
    } else if (permissions.usageAccessGranted) {
      await setUsageTrackingEnabled(true);
    } else {
      setConsentTarget("usage_access");
    }
  };

  const handleTogglePlatform = async (key: SocialPlatformKey, nextEnabled: boolean) => {
    await setPlatformEnabled(key, nextEnabled);
    if (nextEnabled) {
      if (capability.reelsCounterSupported && !permissions.accessibilityGranted) {
        setConsentTarget("accessibility");
      } else if (!permissions.usageAccessGranted) {
        setConsentTarget("usage_access");
      }
    }
  };

  const handleConsentAgree = async () => {
    const target = consentTarget;
    setConsentTarget(null);
    if (target === "accessibility") {
      await setReelsCounterEnabled(true);
      await openAccessibilitySettings();
    } else if (target === "usage_access") {
      await setUsageTrackingEnabled(true);
      await openUsageAccessSettings();
    }
  };

  const handleConfirmDelete = async () => {
    await deleteAllData();
    setShowDeleteModal(false);
    setDeleteSuccess(true);
    setTimeout(() => setDeleteSuccess(false), 3000);
  };

  const missingAnyPermission =
    !permissions.usageAccessGranted ||
    (capability.reelsCounterSupported && !permissions.accessibilityGranted);

  // Web Fallback
  if (!isAndroid) {
    return (
      <div className="space-y-6">
        <div>
          <h1 className="text-2xl font-bold text-[var(--color-foreground)] tracking-tight">
            {isBn ? "রিলস কাউন্টার" : "Reels Counter"}
          </h1>
          <p className="text-sm text-[var(--color-muted-foreground)] mt-1">
            {isBn
              ? "Reels/Shorts দেখার হিসাব আর দৈনিক সোশ্যাল মিডিয়া ব্যবহারের সময়।"
              : "On-device Reels/Shorts counts and daily social media usage time."}
          </p>
        </div>

        <div className="rounded-2xl border border-[var(--color-border)] bg-[var(--color-surface)] p-6 text-center space-y-2">
          <p className="text-base font-semibold text-[var(--color-foreground)]">
            {isBn
              ? "রিলস কাউন্টার: উপলব্ধ নয় (শুধুমাত্র অ্যান্ড্রয়েড অ্যাপে)"
              : "Reels Counter: Not available (Android App Only)"}
          </p>
          <p className="text-xs text-[var(--color-muted-foreground)] max-w-md mx-auto">
            {isBn
              ? "এই ফিচারটি শুধুমাত্র Focentia Android অ্যাপে অন-ডিভাইস ডেটা দিয়ে কাজ করে।"
              : "This feature runs on-device in the Focentia Android app and is not available in web browsers."}
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6 pb-8">
      {/* Header (No Refresh button — updates live automatically) */}
      <div>
        <h1 className="text-2xl font-bold text-[var(--color-foreground)] tracking-tight">
          {isBn ? "রিলস কাউন্টার" : "Reels Counter"}
        </h1>
        <p className="text-sm text-[var(--color-muted-foreground)] mt-1">
          {isBn
            ? "অন-ডিভাইস Reels/Shorts হিসাব এবং দৈনিক সোশ্যাল মিডিয়া সময়।"
            : "On-device Reels/Shorts counts and daily social media usage time."}
        </p>
      </div>

      {/* OEM Battery Saver / System Killed Service Banner */}
      {capability.reelsCounterSupported && permissions.accessibilityDisabledBySystem && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-500/35 bg-amber-500/10 px-3.5 py-2.5 text-xs">
          <span className="text-[var(--color-foreground)]">
            {isBn
              ? "ফোনের ব্যাটারি সেভার Accessibility সার্ভিস বন্ধ করে দিয়েছে — আবার চালু করো।"
              : "System battery saver turned off the Accessibility service — re-enable it to resume counting."}
          </span>
          <button
            type="button"
            onClick={() => void openAccessibilitySettings()}
            className="font-semibold text-[var(--color-accent)] hover:underline cursor-pointer"
          >
            {isBn ? "আবার চালু করো" : "Re-enable"}
          </button>
        </div>
      )}

      {/* Controls Card */}
      <div className="rounded-2xl border border-[var(--color-border)] bg-[var(--color-bg-secondary)] divide-y divide-[var(--color-border)]">
        {/* 1. Reels Counter Toggle */}
        <div className="p-4 space-y-2.5">
          <div className="flex items-center justify-between gap-3">
            <div className="space-y-0.5 min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-sm font-semibold text-[var(--color-foreground)]">
                  {isBn ? "রিলস কাউন্টার" : "Reels Counter"}
                </span>
                {capability.reelsCounterSupported ? (
                  isReelsEffectivelyActive ? (
                    <span className="text-xs font-semibold text-emerald-600 dark:text-emerald-400">
                      {isBn ? "চালু" : "Active"}
                    </span>
                  ) : settings.reelsCounterEnabled && !permissions.accessibilityGranted ? (
                    <span className="text-xs font-semibold text-amber-600 dark:text-amber-400">
                      {isBn ? "পারমিশন দরকার" : "Permission needed"}
                    </span>
                  ) : (
                    <span className="text-xs font-medium text-[var(--color-muted-foreground)]">
                      {isBn ? "বন্ধ" : "Off"}
                    </span>
                  )
                ) : (
                  <span className="text-xs font-medium text-[var(--color-muted-foreground)]">
                    {isBn ? "এই ভার্সনে নেই" : "Not available in this version"}
                  </span>
                )}
              </div>
              <p className="text-xs text-[var(--color-muted-foreground)]">
                {capability.reelsCounterSupported
                  ? isBn
                    ? "শুধু স্ক্রল ইভেন্ট আর অ্যাপের নাম দিয়ে Reels/Shorts গোনে। স্ক্রিনের কোনো লেখা পড়ে না।"
                    : "Counts Reels/Shorts from scroll events and app name only. Never reads screen text."
                  : isBn
                  ? "এই ভার্সনে Reels Counter নেই। নিচের App Usage Time স্বাভাবিকভাবে কাজ করবে।"
                  : "Not available in this version. App Usage Time below still works normally."}
              </p>
            </div>

            {capability.reelsCounterSupported && (
              <button
                type="button"
                role="switch"
                aria-checked={settings.reelsCounterEnabled}
                onClick={() => void handleToggleReels()}
                className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer items-center rounded-full transition-colors ${
                  settings.reelsCounterEnabled
                    ? "bg-[var(--color-accent)]"
                    : "bg-[var(--color-border)]"
                }`}
              >
                <span
                  className={`inline-block h-4 w-4 transform rounded-full bg-white transition-transform ${
                    settings.reelsCounterEnabled ? "translate-x-6" : "translate-x-1"
                  }`}
                />
              </button>
            )}
          </div>

          {capability.reelsCounterSupported && (
            <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-xs">
              <span className="text-[var(--color-muted-foreground)]">
                {isBn ? "Accessibility:" : "Accessibility:"}{" "}
                <strong className="text-[var(--color-foreground)]">
                  {permissions.accessibilityGranted
                    ? isBn
                      ? "চালু আছে"
                      : "Granted"
                    : isBn
                    ? "চালু নেই"
                    : "Not enabled"}
                </strong>
              </span>
              <button
                type="button"
                onClick={() =>
                  permissions.accessibilityGranted
                    ? void openAccessibilitySettings()
                    : setConsentTarget("accessibility")
                }
                className="font-medium text-[var(--color-accent)] hover:underline cursor-pointer"
              >
                {permissions.accessibilityGranted
                  ? isBn
                    ? "সিস্টেম সেটিংস"
                    : "System settings"
                  : isBn
                  ? "চালু করো"
                  : "Enable"}
              </button>
            </div>
          )}

          {capability.reelsCounterSupported &&
            !settings.reelsCounterEnabled &&
            permissions.accessibilityGranted && (
              <p className="text-[11px] text-[var(--color-muted-foreground)]">
                {isBn
                  ? "গোনা এখন বন্ধ আছে। অ্যান্ড্রয়েড Accessibility পারমিশন সরাতে চাইলে System settings থেকে সরাতে পারবে।"
                  : "Counting is stopped immediately. The Android Accessibility permission itself can be turned off in System settings."}
              </p>
            )}
        </div>

        {/* 2. App Usage Time Toggle */}
        <div className="p-4 space-y-2.5">
          <div className="flex items-center justify-between gap-3">
            <div className="space-y-0.5 min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-sm font-semibold text-[var(--color-foreground)]">
                  {isBn ? "অ্যাপ ব্যবহারের সময়" : "App Usage Time"}
                </span>
                {isUsageEffectivelyActive ? (
                  <span className="text-xs font-semibold text-emerald-600 dark:text-emerald-400">
                    {isBn ? "চালু" : "Active"}
                  </span>
                ) : settings.usageTrackingEnabled && !permissions.usageAccessGranted ? (
                  <span className="text-xs font-semibold text-amber-600 dark:text-amber-400">
                    {isBn ? "পারমিশন দরকার" : "Permission needed"}
                  </span>
                ) : (
                  <span className="text-xs font-medium text-[var(--color-muted-foreground)]">
                    {isBn ? "বন্ধ" : "Off"}
                  </span>
                )}
              </div>
              <p className="text-xs text-[var(--color-muted-foreground)]">
                {isBn
                  ? "সোশ্যাল মিডিয়া অ্যাপে প্রতিদিন মোট কত সময় কাটাচ্ছো তা হিসাব করে। Distraction Blocker-এ কোনো প্রভাব ফেলে না।"
                  : "Calculates daily foreground time in social media apps. Independent of Distraction Blocker."}
              </p>
            </div>

            <button
              type="button"
              role="switch"
              aria-checked={settings.usageTrackingEnabled}
              onClick={() => void handleToggleUsage()}
              className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer items-center rounded-full transition-colors ${
                settings.usageTrackingEnabled
                  ? "bg-[var(--color-accent)]"
                  : "bg-[var(--color-border)]"
              }`}
            >
              <span
                className={`inline-block h-4 w-4 transform rounded-full bg-white transition-transform ${
                  settings.usageTrackingEnabled ? "translate-x-6" : "translate-x-1"
                }`}
              />
            </button>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-xs">
            <span className="text-[var(--color-muted-foreground)]">
              {isBn ? "Usage Access:" : "Usage Access:"}{" "}
              <strong className="text-[var(--color-foreground)]">
                {permissions.usageAccessGranted
                  ? isBn
                    ? "চালু আছে"
                    : "Granted"
                  : isBn
                  ? "চালু নেই"
                  : "Not enabled"}
              </strong>
            </span>
            <button
              type="button"
              onClick={() =>
                permissions.usageAccessGranted
                  ? void openUsageAccessSettings()
                  : setConsentTarget("usage_access")
              }
              className="font-medium text-[var(--color-accent)] hover:underline cursor-pointer"
            >
              {permissions.usageAccessGranted
                ? isBn
                  ? "সিস্টেম সেটিংস"
                  : "System settings"
                : isBn
                ? "চালু করো"
                : "Enable"}
            </button>
          </div>

          {!settings.usageTrackingEnabled && permissions.usageAccessGranted && (
            <p className="text-[11px] text-[var(--color-muted-foreground)]">
              {isBn
                ? "অ্যাপ ইউসেজ রেকর্ডিং এখন বন্ধ আছে। Usage Access পারমিশন সরাতে চাইলে System settings ব্যবহার করো।"
                : "Usage recording is stopped immediately. The Android Usage Access permission itself can be revoked in System settings."}
            </p>
          )}
        </div>

        {/* 3. Per-Platform Toggles */}
        <div className="p-4 space-y-3">
          <p className="text-xs font-semibold uppercase tracking-wider text-[var(--color-muted-foreground)]">
            {isBn ? "প্ল্যাটফর্ম" : "Platforms"}
          </p>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            {SOCIAL_PLATFORM_KEYS.map((key) => {
              const enabled = settings.platforms[key];
              return (
                <div
                  key={key}
                  className="flex items-center justify-between rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)] px-3.5 py-2.5"
                >
                  <span className="text-sm font-medium text-[var(--color-foreground)]">
                    {PLATFORM_LABELS[key][lang]}
                  </span>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={enabled}
                    onClick={() => void handleTogglePlatform(key, !enabled)}
                    className={`relative inline-flex h-5 w-9 shrink-0 cursor-pointer items-center rounded-full transition-colors ${
                      enabled ? "bg-[var(--color-accent)]" : "bg-[var(--color-border)]"
                    }`}
                  >
                    <span
                      className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white transition-transform ${
                        enabled ? "translate-x-4.5" : "translate-x-0.5"
                      }`}
                    />
                  </button>
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {/* Android 13+ Restricted Settings Help (Plain text, no box, divider lines, matching Blocker SetupSheet) */}
      {missingAnyPermission && (
        <div className="pt-2 border-t border-[var(--color-border)]">
          <p className="text-sm font-semibold text-[var(--color-foreground)] mb-2">
            {isBn ? "পারমিশন অন করতে পারছো না?" : "Can't enable it? (Restricted setting)"}
          </p>
          <div className="divide-y divide-[var(--color-border)]/60 text-xs text-[var(--color-muted-foreground)]">
            <p className="py-2">
              {isBn
                ? "১. উপরের \"চালু করো\" চেপে অন করার চেষ্টা করো। \"Restricted setting\" দেখালে \"OK\" চেপে ফিরে আসো।"
                : "1. Tap \"Enable\" above and try to turn it on. If you see \"Restricted setting\", tap \"OK\" and come back."}
            </p>
            <div className="py-2">
              <p>{isBn ? "২. App info খোলো।" : "2. Open App info."}</p>
              <button
                type="button"
                onClick={() => void openAppInfo()}
                className="mt-1 py-1 text-xs font-semibold text-[var(--color-accent)] hover:underline cursor-pointer"
              >
                {isBn ? "App info খোলো" : "Open App info"}
              </button>
            </div>
            <p className="py-2">
              {isBn
                ? "৩. উপরের ⋮ চাপো, তারপর \"Allow restricted settings\" চাপো।"
                : "3. Tap ⋮ at the top, then tap \"Allow restricted settings\"."}
            </p>
            <p className="py-2">
              {isBn
                ? "৪. ফিঙ্গারপ্রিন্ট বা PIN দিয়ে কনফার্ম করো।"
                : "4. Confirm with your fingerprint or PIN."}
            </p>
            <p className="pt-2">
              {isBn
                ? "৫. ফিরে এসে আবার \"চালু করো\" চাপো।"
                : "5. Come back and tap \"Enable\" again."}
            </p>
          </div>
        </div>
      )}

      {/* Stats Section (Today / Last 7 Days) */}
      <div className="rounded-2xl border border-[var(--color-border)] bg-[var(--color-bg-secondary)] p-4 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-base font-bold text-[var(--color-foreground)]">
            {isBn ? "পরিসংখ্যান" : "Usage & Reels Stats"}
          </h2>
          <div className="inline-flex rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)] p-0.5 text-xs">
            <button
              type="button"
              onClick={() => setRange("today")}
              className={`rounded-lg px-3 py-1 font-medium transition cursor-pointer ${
                range === "today"
                  ? "bg-[var(--color-accent)] text-white"
                  : "text-[var(--color-muted-foreground)]"
              }`}
            >
              {isBn ? "আজ" : "Today"}
            </button>
            <button
              type="button"
              onClick={() => setRange("7d")}
              className={`rounded-lg px-3 py-1 font-medium transition cursor-pointer ${
                range === "7d"
                  ? "bg-[var(--color-accent)] text-white"
                  : "text-[var(--color-muted-foreground)]"
              }`}
            >
              {isBn ? "গত ৭ দিন" : "Last 7 Days"}
            </button>
          </div>
        </div>

        {/* Top Summary KPI Cards */}
        <div
          className={`grid grid-cols-1 gap-3 ${
            capability.reelsCounterSupported ? "sm:grid-cols-3" : "sm:grid-cols-2"
          }`}
        >
          <div className="rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)] p-3.5">
            <p className="text-xs text-[var(--color-muted-foreground)]">
              {isBn ? "মোট সোশ্যাল মিডিয়া সময়" : "Total Social Media Time"}
            </p>
            <p className="mt-1 text-xl font-bold text-[var(--color-foreground)]">
              {formatDurationMs(activeSummary.totalSocialMediaTimeMs, lang)}
            </p>
            {activeSummary.otherSocialMediaTimeMs > 0 && (
              <p className="mt-0.5 text-[11px] text-[var(--color-muted-foreground)]">
                {isBn
                  ? `অন্যান্য সোশ্যাল: ${formatDurationMs(activeSummary.otherSocialMediaTimeMs, lang)}`
                  : `Other social: ${formatDurationMs(activeSummary.otherSocialMediaTimeMs, lang)}`}
              </p>
            )}
          </div>

          <div className="rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)] p-3.5">
            <p className="text-xs text-[var(--color-muted-foreground)]">
              {isBn ? "মোট Reels / Shorts" : "Total Reels / Shorts"}
            </p>
            <p className="mt-1 text-xl font-bold text-[var(--color-foreground)]">
              {capability.reelsCounterSupported
                ? isBn
                  ? formatBanglaNumber(activeSummary.totalReelsCount)
                  : activeSummary.totalReelsCount
                : "—"}
            </p>
            {!capability.reelsCounterSupported && (
              <p className="mt-0.5 text-[11px] text-[var(--color-muted-foreground)]">
                {isBn ? "এই ভার্সনে নেই" : "Not available in this version"}
              </p>
            )}
          </div>

          {capability.reelsCounterSupported && (
            <div className="rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)] p-3.5">
              <p className="text-xs text-[var(--color-muted-foreground)]">
                {isBn ? "রিলসের সময়" : "Reels time"}
              </p>
              <p className="mt-1 text-xl font-bold text-[var(--color-foreground)]">
                {formatDurationMs(activeSummary.totalReelsTimeMs, lang)}
              </p>
            </div>
          )}
        </div>

        {/* Empty state — strictly hidden when there is any data */}
        {!activeSummary.hasAnyData && (
          <div className="rounded-xl border border-dashed border-[var(--color-border)] bg-[var(--color-surface)] p-4 text-center text-xs text-[var(--color-muted-foreground)]">
            {!isUsageEffectivelyActive && !isReelsEffectivelyActive
              ? isBn
                ? "হিসাব শুরু করতে উপরের টগল চালু করে প্রয়োজনীয় পারমিশন দাও।"
                : "Enable App Usage Time or Reels Counter above to start tracking."
              : isBn
              ? "এই সময়ে এখনো কোনো ডেটা জমা হয়নি।"
              : "No activity recorded yet for this period."}
          </div>
        )}

        {/* Per-Platform Cards */}
        <div className="space-y-2">
          {SOCIAL_PLATFORM_KEYS.map((key) => {
            const p = activeSummary.platforms[key];
            return (
              <div
                key={key}
                className="rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)] px-3.5 py-3 space-y-1"
              >
                <p className="text-sm font-semibold text-[var(--color-foreground)]">
                  {PLATFORM_LABELS[key][lang]}
                </p>
                <p className="text-xs text-[var(--color-muted-foreground)]">
                  {isBn ? "মোট অ্যাপ সময়:" : "Total app time:"}{" "}
                  <span className="font-medium text-[var(--color-foreground)]">
                    {formatDurationMs(p.totalAppTimeMs, lang)}
                  </span>
                </p>
                <p className="text-xs text-[var(--color-muted-foreground)]">
                  {capability.reelsCounterSupported ? (
                    <>
                      {isBn ? "রিলস দেখেছো:" : "Reels watched:"}{" "}
                      <span className="font-medium text-[var(--color-foreground)]">
                        {isBn ? formatBanglaNumber(p.reelsCount) : p.reelsCount}
                      </span>
                    </>
                  ) : (
                    <span>{isBn ? "রিলস: এই ভার্সনে নেই" : "Reels: Not available"}</span>
                  )}
                </p>
              </div>
            );
          })}
        </div>
      </div>

      {/* Data Deletion & Privacy Policy (Plain text, no icons) */}
      <div className="rounded-2xl border border-[var(--color-border)] bg-[var(--color-bg-secondary)] p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <button
          type="button"
          onClick={() => setShowDeleteModal(true)}
          className="rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-2.5 text-xs font-semibold text-red-600 dark:text-red-400 hover:bg-red-500/15 transition cursor-pointer"
        >
          {isBn ? "রিলস কাউন্টার ডেটা মুছে ফেলো" : "Delete all reels data"}
        </button>

        {deleteSuccess && (
          <span className="text-xs font-medium text-emerald-600 dark:text-emerald-400">
            {isBn ? "সব ডেটা মুছে ফেলা হয়েছে।" : "All reels data deleted."}
          </span>
        )}

        <button
          type="button"
          onClick={() => {
            if (onOpenPrivacyPolicy) {
              onOpenPrivacyPolicy();
            } else if (typeof window !== "undefined") {
              window.open("/privacy", "_blank", "noopener,noreferrer");
            }
          }}
          className="text-xs font-medium text-[var(--color-accent)] hover:underline cursor-pointer"
        >
          {isBn ? "প্রাইভেসি পলিসি" : "Privacy Policy"}
        </button>
      </div>

      {/* Portal Disclosure Modal */}
      <ReelsConsentModal
        open={consentTarget !== null}
        target={consentTarget ?? "usage_access"}
        lang={lang}
        onAgree={() => void handleConsentAgree()}
        onCancel={() => setConsentTarget(null)}
        onOpenPrivacyPolicy={onOpenPrivacyPolicy}
      />

      {/* Delete Confirmation Modal */}
      <ConfirmDeleteModal
        isOpen={showDeleteModal}
        title={isBn ? "সব রিলস ডেটা মুছে ফেলবে?" : "Delete all reels data?"}
        message={
          isAuthenticated
            ? isBn
              ? "তোমার ফোনের সব Reels Counter ও অ্যাপ ইউসেজ ডেটা স্থায়ীভাবে মুছে যাবে (লগ-ইন করা থাকলে সিঙ্ক হওয়া রেকর্ডও মুছে যাবে)।"
              : "This permanently deletes all local Reels Counter & App Usage data (and synced records for logged-in accounts)."
            : isBn
            ? "তোমার ফোনের সব Reels Counter ও অ্যাপ ইউসেজ ডেটা স্থায়ীভাবে মুছে যাবে।"
            : "This permanently deletes all local Reels Counter & App Usage data from this device."
        }
        confirmLabel={isBn ? "মুছে ফেলো" : "Delete"}
        cancelLabel={isBn ? "বাতিল" : "Cancel"}
        isRisky
        onConfirm={() => void handleConfirmDelete()}
        onClose={() => setShowDeleteModal(false)}
      />
    </div>
  );
}
