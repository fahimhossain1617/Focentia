"use client";

import React, { useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  ArrowLeft,
  Check,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  ExternalLink,
  Plus,
  X,
} from "lucide-react";
import { appBlocker } from "@/lib/native/appBlocker";
import { hapticSelection } from "@/lib/native/haptics";
import { AppPickerSheet } from "./AppPickerSheet";
import { BlockerSwitch } from "./BlockerSwitch";
import { KeepAliveTipsSheet } from "./KeepAliveTipsSheet";
import { ScheduleSheet } from "./ScheduleSheet";
import { SetupSheet } from "./SetupSheet";
import {
  BLOCKER_STRINGS,
  formatDaysBn,
  formatHeroActiveSummary,
  formatSchedulePreviewBn,
  toBanglaDigits,
} from "./blockerStrings";
import type { BlockSchedule, InstalledAppInfo, PermissionStatus } from "./types";
import type { useBlocker } from "./useBlocker";
import styles from "./blocker.module.css";

type BlockerHook = ReturnType<typeof useBlocker>;

interface BlockerPageProps {
  blocker: BlockerHook;
  onBack: () => void;
  initialOpenSetup?: boolean;
}

function SmallAppIcon({
  packageName,
  label,
  sizeClass = "w-7 h-7",
}: {
  packageName: string;
  label: string;
  sizeClass?: string;
}) {
  const [icon, setIcon] = useState<string | null>(
    () => appBlocker.getCachedIcon(packageName) ?? null
  );

  useEffect(() => {
    if (icon) return;
    let cancelled = false;
    void appBlocker.getAppIcon(packageName).then((res) => {
      if (!cancelled && res) setIcon(res);
    });
    return () => {
      cancelled = true;
    };
  }, [packageName, icon]);

  if (icon) {
    return (
      <img
        src={`data:image/png;base64,${icon}`}
        alt=""
        aria-hidden="true"
        className={`${sizeClass} rounded-lg object-cover shrink-0 border border-[var(--color-border)] bg-[var(--color-bg-elevated)]`}
      />
    );
  }
  const initial = (label || packageName).trim().charAt(0).toUpperCase() || "A";
  return (
    <span
      aria-hidden="true"
      className={`${sizeClass} rounded-lg shrink-0 flex items-center justify-center text-xs font-bold border border-[var(--color-border)] bg-[var(--color-surface)] text-[var(--color-muted-foreground)]`}
    >
      {initial}
    </span>
  );
}

export function BlockerPage({
  blocker,
  onBack,
  initialOpenSetup = false,
}: BlockerPageProps) {
  const {
    isAndroidSupported,
    config,
    permissions,
    totalSelectedApps,
    refreshPermissions,
    setEnabled,
    setFocusModeEnabled,
    setFocusApps,
    setAlwaysApps,
    removeAlwaysApp,
    upsertSchedule,
    deleteSchedule,
    toggleSchedule,
    setUnblockDuringBreaks,
    setStrictMode,
  } = blocker;

  const [setupOpen, setSetupOpen] = useState(initialOpenSetup);
  const [enableAfterSetup, setEnableAfterSetup] = useState(false);

  const [pickerOpen, setPickerOpen] = useState(false);
  const [pickerShowTabs, setPickerShowTabs] = useState(true);
  const [pickerInitialTab, setPickerInitialTab] = useState<"focus" | "always">("focus");

  const [scheduleSheetOpen, setScheduleSheetOpen] = useState(false);
  const [editingSchedule, setEditingSchedule] = useState<BlockSchedule | null>(null);

  const [keepAliveOpen, setKeepAliveOpen] = useState(false);

  // Collapsible mode cards (all open by default so visible at a glance; More Options collapsed)
  const [focusCardOpen, setFocusCardOpen] = useState(true);
  const [scheduleCardOpen, setScheduleCardOpen] = useState(true);
  const [alwaysCardOpen, setAlwaysCardOpen] = useState(true);
  const [advancedOpen, setAdvancedOpen] = useState(false);

  // App metadata lookup for showing labels on Always-block chips & overlapping icons
  const [installedAppsMap, setInstalledAppsMap] = useState<Map<string, InstalledAppInfo>>(
    () => new Map()
  );

  useEffect(() => {
    if (!isAndroidSupported) return;
    let cancelled = false;
    void appBlocker
      .getInstalledApps({ includeIcons: false })
      .then((list) => {
        if (cancelled) return;
        const map = new Map<string, InstalledAppInfo>();
        for (const a of list) map.set(a.packageName, a);
        setInstalledAppsMap(map);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [isAndroidSupported, config.focusApps.length, config.alwaysApps.length]);

  const uniqueSelectedList = useMemo(() => {
    const set = new Set<string>([...config.focusApps, ...config.alwaysApps]);
    return Array.from(set);
  }, [config.focusApps, config.alwaysApps]);

  const handleMasterToggle = async (next: boolean) => {
    if (!next) {
      await setEnabled(false);
      return;
    }
    const res = await setEnabled(true);
    if (!res.ok && res.needsAccessibility) {
      setEnableAfterSetup(true);
      setSetupOpen(true);
    }
  };

  const handleAccessibilityGranted = () => {
    if (enableAfterSetup || !config.enabled) {
      setEnableAfterSetup(false);
      void setEnabled(true);
    }
  };

  const openCombinedPicker = (tab: "focus" | "always" = "focus") => {
    setPickerShowTabs(true);
    setPickerInitialTab(tab);
    setPickerOpen(true);
  };

  const openAlwaysPicker = () => {
    setPickerShowTabs(false);
    setPickerInitialTab("always");
    setPickerOpen(true);
  };

  const missingAccessibility = isAndroidSupported && !permissions.accessibility;

  return (
    <div className={`${styles.fadeIn} w-full max-w-2xl mx-auto pb-16 space-y-4`}>
      {/* Header */}
      <div className="flex items-center gap-3 pb-3 border-b border-[var(--color-border)]">
        <button
          type="button"
          onClick={onBack}
          aria-label={BLOCKER_STRINGS.backLabel}
          className={`${styles.focusRing} inline-flex items-center justify-center w-11 h-11 min-w-[44px] min-h-[44px] rounded-full text-[var(--color-muted-foreground)] hover:text-[var(--color-foreground)] hover:bg-black/5 dark:hover:bg-white/10 transition-colors cursor-pointer shrink-0`}
        >
          <ArrowLeft className="w-5 h-5" />
        </button>

        <div className="min-w-0">
          <h1 className={`${styles.headerTitle} text-[var(--color-foreground)] truncate`}>
            {BLOCKER_STRINGS.pageTitle}
          </h1>
          <p className={`text-xs sm:text-sm text-[var(--color-muted-foreground)] mt-0.5 ${styles.banglaBody}`}>
            {BLOCKER_STRINGS.pageSubtitle}
          </p>
        </div>
      </div>

      {/* Web-Only Card (hide controls on web) */}
      {!isAndroidSupported ? (
        <div className="rounded-2xl border border-[var(--color-border)] bg-[var(--color-bg-card)] p-6 flex flex-col items-center text-center gap-3">
          <img
            src="/assets/orb_sad.webp"
            alt="Glory"
            className="w-20 h-20 object-contain"
          />
          <h2 className="text-base font-bold text-[var(--color-foreground)]">
            {BLOCKER_STRINGS.webOnlyTitle}
          </h2>
          <p className={`text-sm text-[var(--color-muted-foreground)] max-w-sm ${styles.banglaBody}`}>
            {BLOCKER_STRINGS.webOnlyDesc}
          </p>
        </div>
      ) : (
        <>
          {/* 1. Hero Status Card */}
          <section
            aria-label={BLOCKER_STRINGS.masterTitle}
            className={`rounded-2xl border p-4 sm:p-5 transition-colors ${
              missingAccessibility
                ? "border-[var(--color-warning)]/50 bg-[var(--color-warning)]/8"
                : "border-[var(--color-border)] bg-[var(--color-bg-card)]"
            }`}
          >
            <div className="flex items-center justify-between gap-4">
              <div className="min-w-0">
                <div className="text-base sm:text-lg font-bold text-[var(--color-foreground)]">
                  {BLOCKER_STRINGS.masterTitle}
                </div>
                <div className="mt-1 flex flex-wrap items-center gap-2 text-xs sm:text-sm">
                  {config.enabled ? (
                    <span className="font-medium text-[var(--color-foreground)]">
                      {formatHeroActiveSummary(totalSelectedApps)}
                    </span>
                  ) : (
                    <span className="text-[var(--color-muted-foreground)]">
                      {BLOCKER_STRINGS.statusOff}
                    </span>
                  )}

                  {!missingAccessibility && (
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-[var(--color-success)]/15 text-[var(--color-success)]">
                      <Check className="w-3 h-3" strokeWidth={2.5} />
                      {BLOCKER_STRINGS.statusHealthy}
                    </span>
                  )}
                </div>
              </div>

              <button
                type="button"
                role="switch"
                aria-checked={config.enabled}
                aria-label={BLOCKER_STRINGS.masterTitle}
                onClick={() => {
                  void hapticSelection();
                  void handleMasterToggle(!config.enabled);
                }}
                className={`${styles.focusRing} relative inline-flex h-8 w-14 shrink-0 items-center rounded-full border transition-colors duration-150 cursor-pointer ${
                  config.enabled
                    ? "bg-[#223A5E] border-[#223A5E] dark:bg-[var(--color-accent)] dark:border-[var(--color-accent)]"
                    : "bg-black/5 dark:bg-white/5 border-[var(--color-border)]"
                }`}
              >
                <span
                  aria-hidden="true"
                  className={`inline-block h-6 w-6 rounded-full transition-transform duration-150 ${
                    config.enabled
                      ? "translate-x-7 bg-white"
                      : "translate-x-1 bg-[var(--color-muted-foreground)]"
                  }`}
                />
              </button>
            </div>

            {missingAccessibility && (
              <div className="mt-3.5 pt-3.5 border-t border-[var(--color-warning)]/25 flex items-center justify-between gap-3">
                <div className="flex items-center gap-2 text-xs sm:text-sm font-medium text-[var(--color-foreground)]">
                  <AlertTriangle className="w-4 h-4 text-[var(--color-warning)] shrink-0" />
                  <span>{BLOCKER_STRINGS.statusNeedPermission}</span>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setEnableAfterSetup(true);
                    setSetupOpen(true);
                  }}
                  className={`${styles.focusRing} btn-primary min-h-[48px] px-4 rounded-xl text-sm font-semibold shrink-0 cursor-pointer`}
                >
                  {BLOCKER_STRINGS.statusEnableButton}
                </button>
              </div>
            )}
          </section>

          {/* 2. Which Apps to Block? */}
          <button
            type="button"
            onClick={() => openCombinedPicker("focus")}
            className={`${styles.focusRing} w-full rounded-2xl border border-[var(--color-border)] bg-[var(--color-bg-card)] hover:bg-[var(--color-surface-hover)] p-4 sm:p-5 flex items-center justify-between gap-3 text-left transition-colors cursor-pointer min-h-[72px]`}
          >
            <div className="min-w-0 flex-1">
              <div className="text-[15px] sm:text-base font-bold text-[var(--color-foreground)]">
                {BLOCKER_STRINGS.whichAppsTitle}
              </div>
              {uniqueSelectedList.length === 0 ? (
                <div className="mt-2 flex items-center gap-2.5">
                  <img
                    src="/icons/orb/orb-curious.png"
                    alt=""
                    aria-hidden="true"
                    className="w-7 h-7 object-contain shrink-0"
                  />
                  <span className="text-xs sm:text-sm text-[var(--color-muted-foreground)]">
                    {BLOCKER_STRINGS.whichAppsEmpty}
                  </span>
                </div>
              ) : (
                <div className="mt-2.5 flex items-center gap-2.5">
                  <div className="flex items-center -space-x-2">
                    {uniqueSelectedList.slice(0, 5).map((pkg) => (
                      <SmallAppIcon
                        key={pkg}
                        packageName={pkg}
                        label={installedAppsMap.get(pkg)?.label || pkg}
                        sizeClass="w-8 h-8"
                      />
                    ))}
                  </div>
                  <span className="text-xs sm:text-sm font-semibold text-[var(--color-muted-foreground)]">
                    {toBanglaDigits(uniqueSelectedList.length)}টি অ্যাপ বাছাই করা
                  </span>
                </div>
              )}
            </div>
            <ChevronRight className="w-5 h-5 text-[var(--color-muted-foreground)] shrink-0" />
          </button>

          {/* 3A. Mode A — Focus Block */}
          <section className="rounded-2xl border border-[var(--color-border)] bg-[var(--color-bg-card)] overflow-hidden">
            <button
              type="button"
              onClick={() => setFocusCardOpen((v) => !v)}
              className={`${styles.focusRing} w-full min-h-[52px] px-4 sm:px-5 py-3 flex items-center justify-between gap-3 text-left cursor-pointer`}
            >
              <span className="text-[15px] font-bold text-[var(--color-foreground)]">
                {BLOCKER_STRINGS.modeFocusTitle}
              </span>
              {focusCardOpen ? (
                <ChevronUp className="w-4 h-4 text-[var(--color-muted-foreground)]" />
              ) : (
                <ChevronDown className="w-4 h-4 text-[var(--color-muted-foreground)]" />
              )}
            </button>

            {focusCardOpen && (
              <div className="px-4 sm:px-5 pb-4 pt-1 border-t border-[var(--color-border)] space-y-3">
                <BlockerSwitch
                  id="blocker-mode-focus"
                  label={BLOCKER_STRINGS.modeFocusToggle}
                  description={BLOCKER_STRINGS.modeFocusDesc}
                  checked={config.focusModeEnabled}
                  onChange={setFocusModeEnabled}
                />

                <button
                  type="button"
                  onClick={() => openCombinedPicker("focus")}
                  className={`${styles.focusRing} w-full min-h-[48px] px-3.5 rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)] hover:bg-[var(--color-surface-hover)] flex items-center justify-between text-sm font-semibold text-[var(--color-foreground)] transition-colors cursor-pointer`}
                >
                  <span>{BLOCKER_STRINGS.modeFocusPickApps}</span>
                  <span className="text-xs text-[var(--color-muted-foreground)]">
                    {toBanglaDigits(config.focusApps.length)}টি অ্যাপ ›
                  </span>
                </button>
              </div>
            )}
          </section>

          {/* 3B. Mode B — Schedules */}
          <section className="rounded-2xl border border-[var(--color-border)] bg-[var(--color-bg-card)] overflow-hidden">
            <button
              type="button"
              onClick={() => setScheduleCardOpen((v) => !v)}
              className={`${styles.focusRing} w-full min-h-[52px] px-4 sm:px-5 py-3 flex items-center justify-between gap-3 text-left cursor-pointer`}
            >
              <span className="text-[15px] font-bold text-[var(--color-foreground)]">
                {BLOCKER_STRINGS.modeScheduleTitle}
              </span>
              <span className="flex items-center gap-2 text-xs text-[var(--color-muted-foreground)]">
                {config.schedules.length > 0 && (
                  <span>{toBanglaDigits(config.schedules.length)}টি</span>
                )}
                {scheduleCardOpen ? (
                  <ChevronUp className="w-4 h-4" />
                ) : (
                  <ChevronDown className="w-4 h-4" />
                )}
              </span>
            </button>

            {scheduleCardOpen && (
              <div className="px-4 sm:px-5 pb-4 pt-2 border-t border-[var(--color-border)] space-y-2.5">
                {config.schedules.length === 0 ? (
                  <div className="py-3 flex items-center gap-3">
                    <img
                      src="/icons/orb/orb-curious.png"
                      alt=""
                      aria-hidden="true"
                      className="w-8 h-8 object-contain shrink-0"
                    />
                    <p className={`text-xs sm:text-sm text-[var(--color-muted-foreground)] ${styles.banglaBody}`}>
                      {BLOCKER_STRINGS.modeScheduleEmpty}
                    </p>
                  </div>
                ) : (
                  <div className="divide-y divide-[var(--color-border)]">
                    {config.schedules.map((sched) => (
                      <div
                        key={sched.id}
                        className="py-2.5 flex items-center justify-between gap-3"
                      >
                        <button
                          type="button"
                          onClick={() => {
                            setEditingSchedule(sched);
                            setScheduleSheetOpen(true);
                          }}
                          className={`${styles.focusRing} flex-1 min-w-0 min-h-[48px] text-left cursor-pointer`}
                        >
                          <div className="text-sm font-semibold text-[var(--color-foreground)] truncate">
                            {sched.name || formatSchedulePreviewBn(sched.days, sched.startMin, sched.endMin)}
                          </div>
                          <div className="mt-1 flex flex-wrap items-center gap-1.5 text-xs text-[var(--color-muted-foreground)]">
                            {sched.name && (
                              <span>
                                {formatSchedulePreviewBn(sched.days, sched.startMin, sched.endMin)}
                              </span>
                            )}
                            <span className="px-2 py-0.5 rounded-full bg-[var(--color-surface)] border border-[var(--color-border)] text-[11px]">
                              {formatDaysBn(sched.days)}
                            </span>
                            <span className="px-2 py-0.5 rounded-full bg-[var(--color-surface)] border border-[var(--color-border)] text-[11px]">
                              {sched.useFocusApps
                                ? BLOCKER_STRINGS.modeScheduleFocusAppsTag
                                : `${toBanglaDigits(sched.apps.length)}টি অ্যাপ`}
                            </span>
                          </div>
                        </button>

                        <BlockerSwitch
                          id={`sched-toggle-${sched.id}`}
                          label={sched.name || "Schedule"}
                          checked={sched.enabled}
                          onChange={(next) => toggleSchedule(sched.id, next)}
                        />
                      </div>
                    ))}
                  </div>
                )}

                <button
                  type="button"
                  onClick={() => {
                    setEditingSchedule(null);
                    setScheduleSheetOpen(true);
                  }}
                  className={`${styles.focusRing} w-full min-h-[48px] px-4 rounded-xl border border-dashed border-[var(--color-border)] hover:bg-[var(--color-surface-hover)] text-sm font-semibold text-[var(--color-accent)] flex items-center justify-center gap-1.5 transition-colors cursor-pointer`}
                >
                  <Plus className="w-4 h-4" />
                  <span>{BLOCKER_STRINGS.modeScheduleAdd.replace(/^\+\s*/, "")}</span>
                </button>
              </div>
            )}
          </section>

          {/* 3C. Mode C — Always Block */}
          <section className="rounded-2xl border border-[var(--color-border)] bg-[var(--color-bg-card)] overflow-hidden">
            <button
              type="button"
              onClick={() => setAlwaysCardOpen((v) => !v)}
              className={`${styles.focusRing} w-full min-h-[52px] px-4 sm:px-5 py-3 flex items-center justify-between gap-3 text-left cursor-pointer`}
            >
              <span className="text-[15px] font-bold text-[var(--color-foreground)]">
                {BLOCKER_STRINGS.modeAlwaysTitle}
              </span>
              <span className="flex items-center gap-2 text-xs text-[var(--color-muted-foreground)]">
                {config.alwaysApps.length > 0 && (
                  <span>{toBanglaDigits(config.alwaysApps.length)}টি</span>
                )}
                {alwaysCardOpen ? (
                  <ChevronUp className="w-4 h-4" />
                ) : (
                  <ChevronDown className="w-4 h-4" />
                )}
              </span>
            </button>

            {alwaysCardOpen && (
              <div className="px-4 sm:px-5 pb-4 pt-2 border-t border-[var(--color-border)] space-y-3">
                <p className={`text-xs text-[var(--color-muted-foreground)] ${styles.banglaBody}`}>
                  {BLOCKER_STRINGS.modeAlwaysDesc}
                </p>

                {config.alwaysApps.length === 0 ? (
                  <p className="text-xs sm:text-sm text-[var(--color-muted-foreground)] py-1">
                    {BLOCKER_STRINGS.modeAlwaysEmpty}
                  </p>
                ) : (
                  <div className="flex flex-wrap gap-2">
                    {config.alwaysApps.map((pkg) => {
                      const label = installedAppsMap.get(pkg)?.label || pkg;
                      return (
                        <div
                          key={pkg}
                          className="inline-flex items-center gap-2 pl-2 pr-1 py-1 rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)] min-h-[44px]"
                        >
                          <SmallAppIcon packageName={pkg} label={label} sizeClass="w-6 h-6" />
                          <span className="text-xs font-medium text-[var(--color-foreground)] max-w-[140px] truncate">
                            {label}
                          </span>
                          <button
                            type="button"
                            onClick={() => {
                              void hapticSelection();
                              removeAlwaysApp(pkg);
                            }}
                            aria-label={`${label} ${BLOCKER_STRINGS.modeAlwaysRemoveAria}`}
                            className={`${styles.focusRing} w-8 h-8 flex items-center justify-center rounded-lg text-[var(--color-muted-foreground)] hover:text-[var(--color-danger)] hover:bg-[var(--color-danger)]/10 cursor-pointer`}
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      );
                    })}
                  </div>
                )}

                <button
                  type="button"
                  onClick={openAlwaysPicker}
                  className={`${styles.focusRing} w-full min-h-[48px] px-4 rounded-xl border border-dashed border-[var(--color-border)] hover:bg-[var(--color-surface-hover)] text-sm font-semibold text-[var(--color-accent)] flex items-center justify-center gap-1.5 transition-colors cursor-pointer`}
                >
                  <Plus className="w-4 h-4" />
                  <span>{BLOCKER_STRINGS.modeAlwaysAdd.replace(/^\+\s*/, "")}</span>
                </button>
              </div>
            )}
          </section>

          {/* 4. More Options (collapsed by default) */}
          <section className="rounded-2xl border border-[var(--color-border)] bg-[var(--color-bg-card)] overflow-hidden">
            <button
              type="button"
              onClick={() => setAdvancedOpen((v) => !v)}
              className={`${styles.focusRing} w-full min-h-[52px] px-4 sm:px-5 py-3 flex items-center justify-between gap-3 text-left cursor-pointer`}
            >
              <span className="text-sm font-semibold text-[var(--color-muted-foreground)]">
                {BLOCKER_STRINGS.moreOptionsTitle}
              </span>
              {advancedOpen ? (
                <ChevronUp className="w-4 h-4 text-[var(--color-muted-foreground)]" />
              ) : (
                <ChevronDown className="w-4 h-4 text-[var(--color-muted-foreground)]" />
              )}
            </button>

            {advancedOpen && (
              <div className="px-4 sm:px-5 pb-4 pt-1 border-t border-[var(--color-border)] divide-y divide-[var(--color-border)]">
                <div className="py-1">
                  <BlockerSwitch
                    id="blocker-break-switch"
                    label={BLOCKER_STRINGS.unblockBreakLabel}
                    description={BLOCKER_STRINGS.unblockBreakDesc}
                    checked={config.unblockDuringBreaks}
                    onChange={setUnblockDuringBreaks}
                  />
                </div>
                <div className="py-1">
                  <BlockerSwitch
                    id="blocker-strict-switch"
                    label={BLOCKER_STRINGS.strictModeLabel}
                    description={BLOCKER_STRINGS.strictModeDesc}
                    checked={config.strictMode}
                    onChange={setStrictMode}
                  />
                </div>
                <div className="pt-3">
                  <button
                    type="button"
                    onClick={() => setKeepAliveOpen(true)}
                    className={`${styles.focusRing} w-full min-h-[48px] px-3.5 rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)] hover:bg-[var(--color-surface-hover)] flex items-center justify-between text-sm font-semibold text-[var(--color-foreground)] cursor-pointer`}
                  >
                    <span>{BLOCKER_STRINGS.keepAliveTipsLink}</span>
                    <ExternalLink className="w-4 h-4 text-[var(--color-muted-foreground)]" />
                  </button>
                </div>
              </div>
            )}
          </section>
        </>
      )}

      {/* Bottom Sheets */}
      <SetupSheet
        isOpen={setupOpen}
        permissions={permissions as PermissionStatus}
        onRefreshPermissions={refreshPermissions}
        onAccessibilityGranted={handleAccessibilityGranted}
        onClose={() => {
          setSetupOpen(false);
          setEnableAfterSetup(false);
        }}
      />

      <AppPickerSheet
        isOpen={pickerOpen}
        onClose={() => setPickerOpen(false)}
        showModeTabs={pickerShowTabs}
        initialTab={pickerInitialTab}
        focusApps={config.focusApps}
        alwaysApps={config.alwaysApps}
        onSaveFocusApps={setFocusApps}
        onSaveAlwaysApps={setAlwaysApps}
      />

      <ScheduleSheet
        isOpen={scheduleSheetOpen}
        initialSchedule={editingSchedule}
        focusApps={config.focusApps}
        onSave={upsertSchedule}
        onDelete={deleteSchedule}
        onClose={() => {
          setScheduleSheetOpen(false);
          setEditingSchedule(null);
        }}
      />

      <KeepAliveTipsSheet
        isOpen={keepAliveOpen}
        onClose={() => setKeepAliveOpen(false)}
      />
    </div>
  );
}
