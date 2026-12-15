"use client";

import React, { useState } from "react";
import {
  Smartphone,
  ShieldAlert,
  CheckCircle2,
  ExternalLink,
  Trash2,
  RefreshCw,
  Clock,
  Film,
  Info,
  FileText,
} from "lucide-react";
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
    loading,
    capability,
    permissions,
    settings,
    todaySummary,
    weekSummary,
    isReelsEffectivelyActive,
    isUsageEffectivelyActive,
    refresh,
    setReelsCounterEnabled,
    setUsageTrackingEnabled,
    setPlatformEnabled,
    openAccessibilitySettings,
    openUsageAccessSettings,
    deleteAllData,
  } = useReelsCounterData();

  const [range, setRange] = useState<"today" | "7d">("today");
  const [consentTarget, setConsentTarget] = useState<ConsentTarget | null>(null);
  const [showDeleteModal, setShowDeleteModal] = useState(false);
  const [deleteSuccess, setDeleteSuccess] = useState(false);
  const [refreshing, setRefreshing] = useState(false);

  const activeSummary = range === "today" ? todaySummary : weekSummary;

  const handleToggleReels = async () => {
    if (!capability.reelsCounterSupported) return;
    if (settings.reelsCounterEnabled) {
      await setReelsCounterEnabled(false);
    } else {
      setConsentTarget("accessibility");
    }
  };

  const handleToggleUsage = async () => {
    if (settings.usageTrackingEnabled) {
      await setUsageTrackingEnabled(false);
    } else {
      setConsentTarget("usage_access");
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

  const handleRefresh = async () => {
    setRefreshing(true);
    try {
      await refresh();
    } finally {
      setRefreshing(false);
    }
  };

  const handleConfirmDelete = async () => {
    await deleteAllData();
    setShowDeleteModal(false);
    setDeleteSuccess(true);
    setTimeout(() => setDeleteSuccess(false), 3000);
  };

  // Web Fallback
  if (!isAndroid) {
    return (
      <div className="space-y-6">
        <div>
          <h1 className="text-2xl font-bold text-[var(--color-text-primary)] tracking-tight">
            {isBn ? "রিলস কাউন্টার" : "Reels Counter"}
          </h1>
          <p className="text-sm text-[var(--color-text-secondary)] mt-1">
            {isBn
              ? "Reels/Shorts দেখার সংখ্যা ও সোশ্যাল মিডিয়া ব্যবহারের সময় ট্র্যাক করুন।"
              : "Track Reels/Shorts count and daily social media app usage time."}
          </p>
        </div>

        <div className="rounded-2xl border border-[var(--color-border)] bg-[var(--color-bg-secondary)] p-6 text-center space-y-3">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-[var(--color-accent)]/10 text-[var(--color-accent)]">
            <Smartphone size={22} />
          </div>
          <p className="text-base font-semibold text-[var(--color-text-primary)]">
            {isBn
              ? "রিলস কাউন্টার: উপলব্ধ নয় (শুধুমাত্র অ্যান্ড্রয়েড অ্যাপে)"
              : "Reels Counter: Unavailable (Android App Only)"}
          </p>
          <p className="text-xs text-[var(--color-text-secondary)] max-w-md mx-auto">
            {isBn
              ? "এই ফিচারটি শুধুমাত্র Focentia Android অ্যাপে অন-ডিভাইস স্ক্রল ও অ্যাপ ইউসেজ ডেটা ব্যবহার করে কাজ করে।"
              : "This feature runs on-device in the Focentia Android app and is not available in web browsers."}
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6 pb-8">
      {/* Header */}
      <div className="flex items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-[var(--color-text-primary)] tracking-tight">
            {isBn ? "রিলস কাউন্টার" : "Reels Counter"}
          </h1>
          <p className="text-sm text-[var(--color-text-secondary)] mt-1">
            {isBn
              ? "অন-ডিভাইস Reels/Shorts হিসাব এবং দৈনিক সোশ্যাল মিডিয়া সময়।"
              : "On-device Reels/Shorts counts and daily social media usage time."}
          </p>
        </div>
        <button
          type="button"
          onClick={handleRefresh}
          disabled={refreshing || loading}
          className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--color-border)] bg-[var(--color-bg-secondary)] px-3 py-2 text-xs font-medium text-[var(--color-text-primary)] hover:bg-[var(--color-bg-tertiary)] transition disabled:opacity-50"
        >
          <RefreshCw size={14} className={refreshing ? "animate-spin" : ""} />
          <span>{isBn ? "রিফ্রেশ" : "Refresh"}</span>
        </button>
      </div>

      {/* Controls Card */}
      <div className="rounded-2xl border border-[var(--color-border)] bg-[var(--color-bg-secondary)] divide-y divide-[var(--color-border)]">
        {/* 1. Reels Counter Toggle */}
        <div className="p-4 space-y-2.5">
          <div className="flex items-center justify-between gap-3">
            <div className="space-y-0.5">
              <div className="flex items-center gap-2">
                <Film size={16} className="text-[var(--color-accent)]" />
                <span className="text-sm font-semibold text-[var(--color-text-primary)]">
                  {isBn ? "রিলস কাউন্টার" : "Reels Counter"}
                </span>
                {capability.reelsCounterSupported ? (
                  isReelsEffectivelyActive ? (
                    <span className="rounded-full bg-emerald-500/15 px-2 py-0.5 text-[10px] font-semibold text-emerald-600 dark:text-emerald-400">
                      {isBn ? "চালু" : "Active"}
                    </span>
                  ) : settings.reelsCounterEnabled && !permissions.accessibilityGranted ? (
                    <span className="rounded-full bg-amber-500/15 px-2 py-0.5 text-[10px] font-semibold text-amber-600 dark:text-amber-400">
                      {isBn ? "পারমিশন প্রয়োজন" : "Permission needed"}
                    </span>
                  ) : (
                    <span className="rounded-full bg-[var(--color-bg-tertiary)] px-2 py-0.5 text-[10px] font-medium text-[var(--color-text-secondary)]">
                      {isBn ? "বন্ধ" : "Off"}
                    </span>
                  )
                ) : (
                  <span className="rounded-full bg-[var(--color-bg-tertiary)] px-2 py-0.5 text-[10px] font-medium text-[var(--color-text-secondary)]">
                    {isBn ? "এই ভার্সনে নেই" : "Not available in this version"}
                  </span>
                )}
              </div>
              <p className="text-xs text-[var(--color-text-secondary)]">
                {capability.reelsCounterSupported
                  ? isBn
                    ? "শুধুমাত্র স্ক্রল মেটাডাটা থেকে Reels/Shorts গণনা করে। কোনো লেখা বা ভিডিও পড়ে না।"
                    : "Counts Reels/Shorts from scroll metadata only. Never reads screen text or videos."
                  : isBn
                  ? "এই মেইন ভার্সনে Reels Counter নেই (Play Protect সুরক্ষার জন্য Accessibility সার্ভিস বাদ রাখা হয়েছে)।"
                  : "Not available in this version. App Usage Time below still works normally."}
              </p>
            </div>

            {capability.reelsCounterSupported && (
              <button
                type="button"
                role="switch"
                aria-checked={settings.reelsCounterEnabled}
                onClick={handleToggleReels}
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
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-[var(--color-bg-primary)] px-3 py-2 text-xs">
              <div className="flex items-center gap-1.5">
                {permissions.accessibilityGranted ? (
                  <CheckCircle2 size={14} className="text-emerald-500 shrink-0" />
                ) : (
                  <ShieldAlert size={14} className="text-amber-500 shrink-0" />
                )}
                <span className="text-[var(--color-text-secondary)]">
                  {isBn ? "Accessibility পারমিশন:" : "Accessibility permission:"}{" "}
                  <strong className="text-[var(--color-text-primary)]">
                    {permissions.accessibilityGranted
                      ? isBn
                        ? "চালু আছে"
                        : "Granted"
                      : isBn
                      ? "দেওয়া নেই"
                      : "Not granted"}
                  </strong>
                </span>
              </div>
              <button
                type="button"
                onClick={() => setConsentTarget("accessibility")}
                className="inline-flex items-center gap-1 font-medium text-[var(--color-accent)] hover:underline"
              >
                <span>{isBn ? "সিস্টেম সেটিংস" : "System settings"}</span>
                <ExternalLink size={12} />
              </button>
            </div>
          )}

          {capability.reelsCounterSupported &&
            !settings.reelsCounterEnabled &&
            permissions.accessibilityGranted && (
              <p className="text-[11px] text-[var(--color-text-secondary)]">
                {isBn
                  ? "অ্যাপে রেকর্ডিং এখন বন্ধ আছে। অ্যান্ড্রয়েড Accessibility পারমিশন নিজে বন্ধ করতে উপরের System settings-এ যান।"
                  : "Recording is stopped immediately. Android Accessibility permission itself can only be turned off in System settings."}
              </p>
            )}
        </div>

        {/* 2. App Usage Time Toggle */}
        <div className="p-4 space-y-2.5">
          <div className="flex items-center justify-between gap-3">
            <div className="space-y-0.5">
              <div className="flex items-center gap-2">
                <Clock size={16} className="text-[var(--color-accent)]" />
                <span className="text-sm font-semibold text-[var(--color-text-primary)]">
                  {isBn ? "অ্যাপ ব্যবহারের সময় (App Usage Time)" : "App Usage Time"}
                </span>
                {isUsageEffectivelyActive ? (
                  <span className="rounded-full bg-emerald-500/15 px-2 py-0.5 text-[10px] font-semibold text-emerald-600 dark:text-emerald-400">
                    {isBn ? "চালু" : "Active"}
                  </span>
                ) : settings.usageTrackingEnabled && !permissions.usageAccessGranted ? (
                  <span className="rounded-full bg-amber-500/15 px-2 py-0.5 text-[10px] font-semibold text-amber-600 dark:text-amber-400">
                    {isBn ? "পারমিশন প্রয়োজন" : "Permission needed"}
                  </span>
                ) : (
                  <span className="rounded-full bg-[var(--color-bg-tertiary)] px-2 py-0.5 text-[10px] font-medium text-[var(--color-text-secondary)]">
                    {isBn ? "বন্ধ" : "Off"}
                  </span>
                )}
              </div>
              <p className="text-xs text-[var(--color-text-secondary)]">
                {isBn
                  ? "সোশ্যাল মিডিয়া অ্যাপে প্রতিদিন মোট কত সময় কাটাচ্ছেন তা হিসাব করে। Distraction Blocker-এর ওপর এর কোনো প্রভাব নেই।"
                  : "Calculates daily foreground time in social media apps. Independent of Distraction Blocker."}
              </p>
            </div>

            <button
              type="button"
              role="switch"
              aria-checked={settings.usageTrackingEnabled}
              onClick={handleToggleUsage}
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

          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-[var(--color-bg-primary)] px-3 py-2 text-xs">
            <div className="flex items-center gap-1.5">
              {permissions.usageAccessGranted ? (
                <CheckCircle2 size={14} className="text-emerald-500 shrink-0" />
              ) : (
                <ShieldAlert size={14} className="text-amber-500 shrink-0" />
              )}
              <span className="text-[var(--color-text-secondary)]">
                {isBn ? "Usage Access পারমিশন:" : "Usage Access permission:"}{" "}
                <strong className="text-[var(--color-text-primary)]">
                  {permissions.usageAccessGranted
                    ? isBn
                      ? "চালু আছে"
                      : "Granted"
                    : isBn
                    ? "দেওয়া নেই"
                    : "Not granted"}
                </strong>
              </span>
            </div>
            <button
              type="button"
              onClick={() => setConsentTarget("usage_access")}
              className="inline-flex items-center gap-1 font-medium text-[var(--color-accent)] hover:underline"
            >
              <span>{isBn ? "সিস্টেম সেটিংস" : "System settings"}</span>
              <ExternalLink size={12} />
            </button>
          </div>

          {!settings.usageTrackingEnabled && permissions.usageAccessGranted && (
            <p className="text-[11px] text-[var(--color-text-secondary)]">
              {isBn
                ? "অ্যাপ ইউসেজ রেকর্ডিং এখন বন্ধ। অ্যান্ড্রয়েড Usage Access পারমিশন সরাতে চাইলে System settings থেকে সরাতে হবে (তবে Distraction Blocker চালু থাকলে Usage Access প্রয়োজন হয়)।"
                : "Usage recording is stopped immediately. The Android Usage Access permission itself can only be revoked in System settings."}
            </p>
          )}
        </div>

        {/* 3. Per-Platform Toggles */}
        <div className="p-4 space-y-3">
          <p className="text-xs font-semibold uppercase tracking-wider text-[var(--color-text-secondary)]">
            {isBn ? "প্ল্যাটফর্ম নির্বাচন" : "Platforms"}
          </p>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            {SOCIAL_PLATFORM_KEYS.map((key) => {
              const support = capability.platformSupport[key];
              const enabled = settings.platforms[key];
              return (
                <div
                  key={key}
                  className="flex items-center justify-between rounded-xl border border-[var(--color-border)] bg-[var(--color-bg-primary)] px-3.5 py-2.5"
                >
                  <div className="flex flex-col">
                    <span className="text-sm font-medium text-[var(--color-text-primary)]">
                      {PLATFORM_LABELS[key][lang]}
                    </span>
                    {capability.reelsCounterSupported && support === "not_supported" && (
                      <span className="text-[10px] text-amber-600 dark:text-amber-400">
                        {isBn ? "Reels: সাপোর্টেড নয়" : "Reels: Not supported"}
                      </span>
                    )}
                    {capability.reelsCounterSupported && support === "unverified" && (
                      <span className="text-[10px] text-[var(--color-text-secondary)]">
                        {isBn ? "Reels: ভেরিফাইড নয়" : "Reels: Not verified"}
                      </span>
                    )}
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={enabled}
                    onClick={() => void setPlatformEnabled(key, !enabled)}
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

      {/* Stats Section (Same Screen — Today & Last 7 Days) */}
      <div className="rounded-2xl border border-[var(--color-border)] bg-[var(--color-bg-secondary)] p-4 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-base font-bold text-[var(--color-text-primary)]">
            {isBn ? "পরিসংখ্যান" : "Usage & Reels Stats"}
          </h2>
          <div className="inline-flex rounded-xl border border-[var(--color-border)] bg-[var(--color-bg-primary)] p-0.5 text-xs">
            <button
              type="button"
              onClick={() => setRange("today")}
              className={`rounded-lg px-3 py-1 font-medium transition ${
                range === "today"
                  ? "bg-[var(--color-accent)] text-white"
                  : "text-[var(--color-text-secondary)]"
              }`}
            >
              {isBn ? "আজ" : "Today"}
            </button>
            <button
              type="button"
              onClick={() => setRange("7d")}
              className={`rounded-lg px-3 py-1 font-medium transition ${
                range === "7d"
                  ? "bg-[var(--color-accent)] text-white"
                  : "text-[var(--color-text-secondary)]"
              }`}
            >
              {isBn ? "গত ৭ দিন" : "Last 7 Days"}
            </button>
          </div>
        </div>

        {/* Summary KPI Cards */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div className="rounded-xl border border-[var(--color-border)] bg-[var(--color-bg-primary)] p-3.5">
            <p className="text-xs text-[var(--color-text-secondary)]">
              {isBn ? "মোট সোশ্যাল মিডিয়া সময়" : "Total Social Media Time"}
            </p>
            <p className="mt-1 text-xl font-bold text-[var(--color-text-primary)]">
              {formatDurationMs(activeSummary.totalSocialMediaTimeMs, lang)}
            </p>
            <p className="mt-0.5 text-[11px] text-[var(--color-text-secondary)]">
              {isBn
                ? `অন্যান্য সোশ্যাল: ${formatDurationMs(activeSummary.otherSocialMediaTimeMs, lang)}`
                : `Other social: ${formatDurationMs(activeSummary.otherSocialMediaTimeMs, lang)}`}
            </p>
          </div>

          <div className="rounded-xl border border-[var(--color-border)] bg-[var(--color-bg-primary)] p-3.5">
            <p className="text-xs text-[var(--color-text-secondary)]">
              {isBn ? "মোট Reels / Shorts" : "Total Reels / Shorts"}
            </p>
            <p className="mt-1 text-xl font-bold text-[var(--color-text-primary)]">
              {capability.reelsCounterSupported
                ? activeSummary.totalReelsCount
                : "—"}
            </p>
            <p className="mt-0.5 text-[11px] text-[var(--color-text-secondary)]">
              {capability.reelsCounterSupported
                ? isBn
                  ? "কনফার্মড সোয়াইপ"
                  : "Confirmed swipes"
                : isBn
                ? "এই ভার্সনে নেই"
                : "Not available in this version"}
            </p>
          </div>

          <div className="rounded-xl border border-[var(--color-border)] bg-[var(--color-bg-primary)] p-3.5">
            <p className="text-xs text-[var(--color-text-secondary)]">
              {isBn ? "আনুমানিক Reels সময়" : "Estimated Reels Time"}
            </p>
            <p className="mt-1 text-xl font-bold text-[var(--color-text-primary)]">
              {capability.reelsCounterSupported
                ? formatDurationMs(activeSummary.totalReelsTimeMs, lang)
                : "—"}
            </p>
            <p className="mt-0.5 text-[11px] text-[var(--color-text-secondary)]">
              {isBn ? "আনুমানিক হিসাব" : "Estimated"}
            </p>
          </div>
        </div>

        {/* Permission needed / Empty banners */}
        {!isUsageEffectivelyActive && !isReelsEffectivelyActive && !activeSummary.hasAnyData && (
          <div className="rounded-xl border border-dashed border-[var(--color-border)] bg-[var(--color-bg-primary)] p-4 text-center text-xs text-[var(--color-text-secondary)]">
            {!permissions.usageAccessGranted && !permissions.accessibilityGranted
              ? isBn
                ? "ডেটা দেখার জন্য উপরের টগল চালু করে প্রয়োজনীয় পারমিশন দিন।"
                : "Permission needed — enable App Usage Time or Reels Counter above to start tracking."
              : isBn
              ? "এখনো কোনো ডেটা জমা হয়নি।"
              : "No activity recorded yet for this period."}
          </div>
        )}

        {/* Per-Platform Table */}
        <div className="space-y-2">
          {SOCIAL_PLATFORM_KEYS.map((key) => {
            const p = activeSummary.platforms[key];
            const support = capability.platformSupport[key];
            return (
              <div
                key={key}
                className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--color-border)] bg-[var(--color-bg-primary)] px-3.5 py-3"
              >
                <div>
                  <p className="text-sm font-semibold text-[var(--color-text-primary)]">
                    {PLATFORM_LABELS[key][lang]}
                  </p>
                  <p className="text-xs text-[var(--color-text-secondary)]">
                    {isBn ? "মোট অ্যাপ সময়:" : "Total app time:"}{" "}
                    <span className="font-medium text-[var(--color-text-primary)]">
                      {formatDurationMs(p.totalAppTimeMs, lang)}
                    </span>
                  </p>
                </div>

                <div className="text-right">
                  {!capability.reelsCounterSupported ? (
                    <span className="text-xs text-[var(--color-text-secondary)]">
                      {isBn ? "Reels: এই ভার্সনে নেই" : "Reels: Not available"}
                    </span>
                  ) : support === "not_supported" ? (
                    <span className="rounded-full bg-amber-500/15 px-2.5 py-0.5 text-[11px] font-medium text-amber-600 dark:text-amber-400">
                      {isBn ? "Not supported" : "Not supported"}
                    </span>
                  ) : (
                    <div className="space-y-0.5">
                      <p className="text-sm font-semibold text-[var(--color-text-primary)]">
                        {p.reelsCount} {isBn ? "টি" : "Reels"}
                        {support === "unverified" && (
                          <span className="ml-1.5 rounded bg-[var(--color-bg-tertiary)] px-1.5 py-0.5 text-[10px] font-normal text-[var(--color-text-secondary)]">
                            {isBn ? "Not verified" : "Not verified"}
                          </span>
                        )}
                      </p>
                      <p className="text-[11px] text-[var(--color-text-secondary)]">
                        {isBn ? "আনুমানিক:" : "Est.:"} {formatDurationMs(p.reelsTimeMs, lang)}
                      </p>
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>

        {/* Estimated Watch Time Footnote */}
        {capability.reelsCounterSupported && (
          <div className="flex items-start gap-2 rounded-xl bg-[var(--color-bg-primary)] p-3 text-[11px] text-[var(--color-text-secondary)]">
            <Info size={14} className="mt-0.5 shrink-0 text-[var(--color-accent)]" />
            <span>
              {isBn
                ? "Reels দেখার সময় আনুমানিক (Estimated): প্রথম ভিডিও (সোয়াইপ করার আগে) এবং ৪৫ সেকেন্ডের বেশি সময় ধরে সোয়াইপ ছাড়া দেখা ভিডিও বাদ পড়তে পারে।"
                : "Reels watch time is estimated: the first video before any swipe and single videos watched longer than 45 seconds without swiping may not be counted."}
            </span>
          </div>
        )}
      </div>

      {/* Data Deletion & Privacy Policy */}
      <div className="rounded-2xl border border-[var(--color-border)] bg-[var(--color-bg-secondary)] p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <button
          type="button"
          onClick={() => setShowDeleteModal(true)}
          className="inline-flex items-center justify-center gap-2 rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-2.5 text-xs font-semibold text-red-600 dark:text-red-400 hover:bg-red-500/15 transition"
        >
          <Trash2 size={14} />
          <span>
            {isBn ? "রিলস কাউন্টার ডেটা মুছুন" : "Delete Reels Counter data"}
          </span>
        </button>

        {deleteSuccess && (
          <span className="text-xs font-medium text-emerald-600 dark:text-emerald-400">
            {isBn ? "সব ডেটা মুছে ফেলা হয়েছে।" : "All Reels Counter data deleted."}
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
          className="inline-flex items-center justify-center gap-1.5 text-xs font-medium text-[var(--color-accent)] hover:underline"
        >
          <FileText size={14} />
          <span>{isBn ? "প্রাইভেসি পলিসি দেখুন" : "Privacy Policy"}</span>
        </button>
      </div>

      {/* Full-Screen Consent Disclosure Modal */}
      <ReelsConsentModal
        open={consentTarget !== null}
        target={consentTarget ?? "usage_access"}
        lang={lang}
        onAgree={() => void handleConsentAgree()}
        onCancel={() => setConsentTarget(null)}
      />

      {/* Delete Confirmation Modal */}
      <ConfirmDeleteModal
        isOpen={showDeleteModal}
        title={isBn ? "রিলস কাউন্টার ডেটা মুছবেন?" : "Delete Reels Counter data?"}
        message={
          isAuthenticated
            ? isBn
              ? "আপনার ফোনের সব Reels Counter ও অ্যাপ ইউসেজ ডেটা স্থায়ীভাবে মুছে যাবে (লগ-ইন করা থাকলে সিঙ্ক হওয়া রেকর্ডও মুছে যাবে)।"
              : "This permanently deletes all local Reels Counter & App Usage data (and synced records for logged-in accounts)."
            : isBn
            ? "আপনার ফোনের সব Reels Counter ও অ্যাপ ইউসেজ ডেটা স্থায়ীভাবে মুছে যাবে।"
            : "This permanently deletes all local Reels Counter & App Usage data from this device."
        }
        confirmLabel={isBn ? "মুছুন" : "Delete"}
        cancelLabel={isBn ? "বাতিল" : "Cancel"}
        isRisky
        onConfirm={() => void handleConfirmDelete()}
        onClose={() => setShowDeleteModal(false)}
      />
    </div>
  );
}
