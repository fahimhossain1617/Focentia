"use client";

import React, { useMemo, useState } from "react";
import { useAppContext } from "../../context/AppContext";
import { useAuth } from "../../context/AuthContext";
import ConfirmDeleteModal from "../../components/ui/ConfirmDeleteModal";
import SocialTimeConsentModal from "./SocialTimeConsentModal";
import { useSocialTimeData } from "./useSocialTimeData";
import {
  formatDurationMs,
  formatOpensCount,
  toBanglaDigits,
} from "./socialTimeAnalytics";
import { computeSocialHabitScoreForSummary } from "./socialHabitScore";
import { SOCIAL_PLATFORM_KEYS, type SocialPlatformKey } from "./types";

interface SocialTimeSettingsPageProps {
  onOpenPrivacyPolicy?: () => void;
}

const PLATFORM_LABELS: Record<SocialPlatformKey, { en: string; bn: string }> = {
  facebook: { en: "Facebook", bn: "Facebook" },
  instagram: { en: "Instagram", bn: "Instagram" },
  youtube: { en: "YouTube", bn: "YouTube" },
  tiktok: { en: "TikTok", bn: "TikTok" },
  messenger: { en: "Messenger", bn: "Messenger" },
};

export default function SocialTimeSettingsPage({
  onOpenPrivacyPolicy,
}: SocialTimeSettingsPageProps) {
  const { state } = useAppContext();
  const { user, isGuest } = useAuth();
  const isAuthenticated = Boolean(user && !isGuest);
  const lang: "en" | "bn" = state?.lang === "bn" ? "bn" : "en";
  const isBn = lang === "bn";

  const {
    isAndroid,
    permissions,
    settings,
    todaySummary,
    weekSummary,
    isEffectivelyActive,
    setEnabled,
    setPlatformEnabled,
    setNotchTipsEnabled,
    setWaterReminderEnabled,
    openUsageAccessSettings,
    openAppInfo,
    deleteAllData,
  } = useSocialTimeData();

  const [range, setRange] = useState<"today" | "7d">("today");
  const [showConsent, setShowConsent] = useState(false);
  const [showDeleteModal, setShowDeleteModal] = useState(false);
  const [deleteSuccess, setDeleteSuccess] = useState(false);

  const activeSummary = range === "today" ? todaySummary : weekSummary;
  const habitScore = useMemo(
    () => computeSocialHabitScoreForSummary(activeSummary),
    [activeSummary]
  );

  const handleToggleMaster = async () => {
    if (settings.enabled) {
      await setEnabled(false);
    } else if (permissions.usageAccessGranted) {
      await setEnabled(true);
    } else {
      setShowConsent(true);
    }
  };

  const handleTogglePlatform = async (key: SocialPlatformKey, nextEnabled: boolean) => {
    await setPlatformEnabled(key, nextEnabled);
    if (nextEnabled && !permissions.usageAccessGranted) {
      setShowConsent(true);
    }
  };

  const handleConsentAgree = async () => {
    setShowConsent(false);
    await setEnabled(true);
    await openUsageAccessSettings();
  };

  const handleConfirmDelete = async () => {
    await deleteAllData();
    setShowDeleteModal(false);
    setDeleteSuccess(true);
    setTimeout(() => setDeleteSuccess(false), 3000);
  };

  const habitLabel =
    habitScore.level === "high"
      ? isBn
        ? "বেশি"
        : "High"
      : habitScore.level === "moderate"
      ? isBn
        ? "মাঝারি"
        : "Moderate"
      : isBn
      ? "কম"
      : "Low";

  const habitColorClass =
    habitScore.level === "high"
      ? "text-red-600 dark:text-red-400"
      : habitScore.level === "moderate"
      ? "text-amber-600 dark:text-amber-400"
      : "text-emerald-600 dark:text-emerald-400";

  const habitBarColorClass =
    habitScore.level === "high"
      ? "bg-red-500"
      : habitScore.level === "moderate"
      ? "bg-amber-500"
      : "bg-emerald-500";

  // Web Fallback
  if (!isAndroid) {
    return (
      <div className="space-y-6">
        <div>
          <h1 className="text-2xl font-bold text-[var(--color-foreground)] tracking-tight">
            {isBn ? "সোশ্যাল টাইম" : "Social Time"}
          </h1>
          <p className="text-sm text-[var(--color-muted-foreground)] mt-1">
            {isBn
              ? "সোশ্যাল মিডিয়া অ্যাপে তোমার প্রতিদিনের সময়।"
              : "Your daily time in social media apps."}
          </p>
        </div>

        <div className="rounded-2xl border border-[var(--color-border)] bg-[var(--color-surface)] p-6 text-center space-y-2">
          <p className="text-base font-semibold text-[var(--color-foreground)]">
            {isBn
              ? "শুধুমাত্র Android অ্যাপে উপলব্ধ"
              : "Available in the Android app"}
          </p>
          <p className="text-xs text-[var(--color-muted-foreground)] max-w-md mx-auto">
            {isBn
              ? "সোশ্যাল টাইম ফোনের Android Usage Access দিয়ে সম্পূর্ণ অন-ডিভাইসে কাজ করে।"
              : "Social Time runs on-device in the Focentia Android app using Android Usage Access."}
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
          {isBn ? "সোশ্যাল টাইম" : "Social Time"}
        </h1>
        <p className="text-sm text-[var(--color-muted-foreground)] mt-1">
          {isBn
            ? "সোশ্যাল মিডিয়া অ্যাপে তোমার প্রতিদিনের সময়।"
            : "Your daily time in social media apps."}
        </p>
      </div>

      {/* Controls Card */}
      <div className="rounded-2xl border border-[var(--color-border)] bg-[var(--color-bg-secondary)] divide-y divide-[var(--color-border)]">
        {/* 1. Master Social Time Toggle */}
        <div className="p-4 space-y-2.5">
          <div className="flex items-center justify-between gap-3">
            <div className="space-y-0.5 min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-sm font-semibold text-[var(--color-foreground)]">
                  {isBn ? "সোশ্যাল টাইম" : "Social Time"}
                </span>
                {isEffectivelyActive ? (
                  <span className="text-xs font-semibold text-emerald-600 dark:text-emerald-400">
                    {isBn ? "চালু" : "Active"}
                  </span>
                ) : settings.enabled && !permissions.usageAccessGranted ? (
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
                  ? "সোশ্যাল অ্যাপে তোমার সময়, কতবার খুলেছো ও নচে গ্লোরির বার্তা দেখায়। বন্ধ করলে সব ট্র্যাকিং ও সোশ্যাল নচ মেসেজ বন্ধ হয়ে যায়।"
                  : "Tracks daily time, opens, and Glory notch feedback for social apps. Turning off stops all tracking and social notch messages."}
              </p>
            </div>

            <button
              type="button"
              role="switch"
              aria-checked={settings.enabled}
              aria-label={isBn ? "সোশ্যাল টাইম" : "Social Time"}
              onClick={() => void handleToggleMaster()}
              className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer items-center rounded-full transition-colors ${
                settings.enabled
                  ? "bg-[var(--color-accent)]"
                  : "bg-[var(--color-border)]"
              }`}
            >
              <span
                className={`inline-block h-4 w-4 transform rounded-full bg-white transition-transform ${
                  settings.enabled ? "translate-x-6" : "translate-x-1"
                }`}
              />
            </button>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-xs">
            <span className="text-[var(--color-muted-foreground)]">
              Usage Access:{" "}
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
                  : setShowConsent(true)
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

          {!settings.enabled && permissions.usageAccessGranted && (
            <p className="text-[11px] text-[var(--color-muted-foreground)]">
              {isBn
                ? "ট্র্যাকিং এখন বন্ধ আছে। Usage Access সরাতে চাইলে সিস্টেম সেটিংস ব্যবহার করো।"
                : "Tracking is stopped immediately. You can revoke Usage Access anytime in System settings."}
            </p>
          )}
        </div>

        {/* 2. Per-Platform Toggles */}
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
                    aria-label={PLATFORM_LABELS[key][lang]}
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

        {/* 3. Notch Feedback Controls (Notch tips & Water reminder) */}
        <div className="p-4 space-y-3">
          <p className="text-xs font-semibold uppercase tracking-wider text-[var(--color-muted-foreground)]">
            {isBn ? "নচ মেসেজ" : "Notch behavior"}
          </p>

          <div className="flex items-center justify-between gap-3">
            <div className="space-y-0.5 min-w-0">
              <p className="text-sm font-medium text-[var(--color-foreground)]">
                {isBn ? "নচ টিপস" : "Notch tips"}
              </p>
              <p className="text-xs text-[var(--color-muted-foreground)]">
                {isBn
                  ? "মাঝে মাঝে পড়াশোনা, আজকের কাজ ও বিরতির ছোট্ট টিপস দেখায়।"
                  : "Shows occasional study, task, and break tips in the notch."}
              </p>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={settings.notchTipsEnabled}
              aria-label={isBn ? "নচ টিপস" : "Notch tips"}
              onClick={() => void setNotchTipsEnabled(!settings.notchTipsEnabled)}
              className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer items-center rounded-full transition-colors ${
                settings.notchTipsEnabled
                  ? "bg-[var(--color-accent)]"
                  : "bg-[var(--color-border)]"
              }`}
            >
              <span
                className={`inline-block h-4 w-4 transform rounded-full bg-white transition-transform ${
                  settings.notchTipsEnabled ? "translate-x-6" : "translate-x-1"
                }`}
              />
            </button>
          </div>

          <div className="flex items-center justify-between gap-3 pt-2 border-t border-[var(--color-border)]/60">
            <div className="space-y-0.5 min-w-0">
              <p className="text-sm font-medium text-[var(--color-foreground)]">
                {isBn ? "পানি পানের রিমাইন্ডার" : "Water reminder"}
              </p>
              <p className="text-xs text-[var(--color-muted-foreground)]">
                {isBn
                  ? "স্ক্রিন চালু থাকার প্রতি ১০ মিনিটে পানি খাওয়ার কথা মনে করিয়ে দেয়।"
                  : "Reminds you to drink water every 10 minutes of screen-on time."}
              </p>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={settings.waterReminderEnabled}
              aria-label={isBn ? "পানি পানের রিমাইন্ডার" : "Water reminder"}
              onClick={() =>
                void setWaterReminderEnabled(!settings.waterReminderEnabled)
              }
              className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer items-center rounded-full transition-colors ${
                settings.waterReminderEnabled
                  ? "bg-[var(--color-accent)]"
                  : "bg-[var(--color-border)]"
              }`}
            >
              <span
                className={`inline-block h-4 w-4 transform rounded-full bg-white transition-transform ${
                  settings.waterReminderEnabled ? "translate-x-6" : "translate-x-1"
                }`}
              />
            </button>
          </div>
        </div>
      </div>

      {/* Android 13+ Restricted Settings Help */}
      {!permissions.usageAccessGranted && (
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
            {isBn ? "হিসাব" : "Overview"}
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

        {/* Top Summary Cards: Total social time & Total opens */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div className="rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)] p-3.5">
            <p className="text-xs text-[var(--color-muted-foreground)]">
              {isBn ? "মোট সোশ্যাল টাইম" : "Total social time"}
            </p>
            <p className="mt-1 text-xl font-bold text-[var(--color-foreground)]">
              {formatDurationMs(activeSummary.totalSocialTimeMs, lang)}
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
              {isBn ? "মোট খোলা হয়েছে" : "Total opens"}
            </p>
            <p className="mt-1 text-xl font-bold text-[var(--color-foreground)]">
              {formatOpensCount(activeSummary.totalOpens, lang)}
            </p>
            {activeSummary.otherSocialMediaOpenCount > 0 && (
              <p className="mt-0.5 text-[11px] text-[var(--color-muted-foreground)]">
                {isBn
                  ? `অন্যান্য সোশ্যাল: ${formatOpensCount(activeSummary.otherSocialMediaOpenCount, lang)}`
                  : `Other social: ${formatOpensCount(activeSummary.otherSocialMediaOpenCount, lang)}`}
              </p>
            )}
          </div>
        </div>

        {/* Social Habit Card (Low / Moderate / High) */}
        <div className="rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)] p-3.5 space-y-2">
          <div className="flex items-center justify-between gap-2">
            <span className="text-sm font-semibold text-[var(--color-foreground)]">
              {isBn ? "সোশ্যাল অভ্যাস" : "Social habit"}
            </span>
            <span className={`text-sm font-bold ${habitColorClass}`}>
              {habitLabel} ({isBn ? toBanglaDigits(Math.round(habitScore.score)) : Math.round(habitScore.score)}/100)
            </span>
          </div>
          <div className="h-1.5 w-full rounded-full bg-[var(--color-border)] overflow-hidden">
            <div
              className={`h-full rounded-full transition-all duration-300 ${habitBarColorClass}`}
              style={{ width: `${Math.min(100, Math.max(0, habitScore.score))}%` }}
            />
          </div>
          <p className="text-xs text-[var(--color-muted-foreground)]">
            {isBn
              ? "সোশ্যাল অ্যাপে তোমার সময় আর কতবার খুলেছো তার ওপর ভিত্তি করে।"
              : "Based on your time and how often you open social apps."}
          </p>
        </div>

        {/* Empty state — strictly hidden when there is any data */}
        {!activeSummary.hasAnyData && (
          <div className="rounded-xl border border-dashed border-[var(--color-border)] bg-[var(--color-surface)] p-4 text-center text-xs text-[var(--color-muted-foreground)]">
            {!isEffectivelyActive
              ? isBn
                ? "হিসাব শুরু করতে উপরের সোশ্যাল টাইম চালু করে Usage Access পারমিশন দাও।"
                : "Turn on Social Time above and allow Usage Access to start tracking."
              : isBn
              ? "এই সময়ে এখনো কোনো ডেটা জমা হয়নি।"
              : "No activity recorded yet for this period."}
          </div>
        )}

        {/* Per-Platform Cards */}
        <div className="space-y-2">
          {SOCIAL_PLATFORM_KEYS.map((key) => {
            const p = activeSummary.platforms[key];
            const longestMs = p.longestSessionMs || 0;
            return (
              <div
                key={key}
                className="rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)] px-3.5 py-3 space-y-1"
              >
                <p className="text-sm font-semibold text-[var(--color-foreground)]">
                  {PLATFORM_LABELS[key][lang]}
                </p>
                <p className="text-xs text-[var(--color-muted-foreground)]">
                  {range === "today"
                    ? isBn
                      ? "আজকের সময়:"
                      : "Time today:"
                    : isBn
                    ? "গত ৭ দিনে:"
                    : "Time (7 days):"}{" "}
                  <span className="font-medium text-[var(--color-foreground)]">
                    {formatDurationMs(p.totalTimeMs, lang)}
                  </span>
                </p>
                <p className="text-xs text-[var(--color-muted-foreground)]">
                  {isBn ? "খোলা হয়েছে:" : "Opened:"}{" "}
                  <span className="font-medium text-[var(--color-foreground)]">
                    {formatOpensCount(p.openCount, lang)}
                  </span>
                </p>
                {longestMs > 0 && (
                  <p className="text-xs text-[var(--color-muted-foreground)]">
                    {isBn ? "সবচেয়ে বড় সেশন:" : "Longest session:"}{" "}
                    <span className="font-medium text-[var(--color-foreground)]">
                      {formatDurationMs(longestMs, lang)}
                    </span>
                  </p>
                )}
              </div>
            );
          })}

          {activeSummary.otherSocialMediaTimeMs > 0 && (
            <div className="rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)] px-3.5 py-3 space-y-1">
              <p className="text-sm font-semibold text-[var(--color-foreground)]">
                {isBn ? "অন্যান্য সোশ্যাল অ্যাপ" : "Other social"}
              </p>
              <p className="text-xs text-[var(--color-muted-foreground)]">
                {range === "today"
                  ? isBn
                    ? "আজকের সময়:"
                    : "Time today:"
                  : isBn
                  ? "গত ৭ দিনে:"
                  : "Time (7 days):"}{" "}
                <span className="font-medium text-[var(--color-foreground)]">
                  {formatDurationMs(activeSummary.otherSocialMediaTimeMs, lang)}
                </span>
              </p>
              {activeSummary.otherSocialMediaOpenCount > 0 && (
                <p className="text-xs text-[var(--color-muted-foreground)]">
                  {isBn ? "খোলা হয়েছে:" : "Opened:"}{" "}
                  <span className="font-medium text-[var(--color-foreground)]">
                    {formatOpensCount(activeSummary.otherSocialMediaOpenCount, lang)}
                  </span>
                </p>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Data Deletion & Privacy Policy */}
      <div className="rounded-2xl border border-[var(--color-border)] bg-[var(--color-bg-secondary)] p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <button
          type="button"
          onClick={() => setShowDeleteModal(true)}
          className="rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-2.5 text-xs font-semibold text-red-600 dark:text-red-400 hover:bg-red-500/15 transition cursor-pointer"
        >
          {isBn ? "সোশ্যাল টাইম ডেটা মুছে ফেলো" : "Delete all Social Time data"}
        </button>

        {deleteSuccess && (
          <span className="text-xs font-medium text-emerald-600 dark:text-emerald-400">
            {isBn ? "সব ডেটা মুছে ফেলা হয়েছে।" : "All Social Time data deleted."}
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

      {/* Usage Access Disclosure Modal */}
      <SocialTimeConsentModal
        open={showConsent}
        lang={lang}
        onAgree={() => void handleConsentAgree()}
        onCancel={() => setShowConsent(false)}
        onOpenPrivacyPolicy={onOpenPrivacyPolicy}
      />

      {/* Delete Confirmation Modal */}
      <ConfirmDeleteModal
        isOpen={showDeleteModal}
        title={isBn ? "সব সোশ্যাল টাইম ডেটা মুছে ফেলবে?" : "Delete all Social Time data?"}
        message={
          isAuthenticated
            ? isBn
              ? "তোমার ফোনের সব সোশ্যাল টাইম ডেটা স্থায়ীভাবে মুছে যাবে (লগ-ইন করা থাকলে সিঙ্ক হওয়া রেকর্ডও মুছে যাবে)।"
              : "This permanently deletes all local Social Time data (and synced records for logged-in accounts)."
            : isBn
            ? "তোমার ফোনের সব সোশ্যাল টাইম ডেটা স্থায়ীভাবে মুছে যাবে।"
            : "This permanently deletes all local Social Time data from this device."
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
