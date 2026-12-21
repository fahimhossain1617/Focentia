"use client";

import React, { useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  ArrowLeft,
  BatteryWarning,
  Check,
  ChevronRight,
  Plus,
  X,
} from "lucide-react";
import { appBlocker } from "@/lib/native/appBlocker";
import { hapticSelection } from "@/lib/native/haptics";
import { useTranslation } from "@/hooks/useTranslation";
import { AppPickerSheet } from "./AppPickerSheet";
import { BlockerSwitch } from "./BlockerSwitch";
import { KeepAliveTipsSheet } from "./KeepAliveTipsSheet";
import { ScheduleSheet } from "./ScheduleSheet";
import { SetupSheet } from "./SetupSheet";
import {
  formatAppsCountShort,
  formatDaysByLang,
  formatHeroActiveSummary,
  formatItemCountShort,
  formatSchedulePreview,
  formatSelectedAppsCount,
  getBlockerStrings,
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
        className={`${sizeClass} rounded-lg object-cover shrink-0 bg-[var(--color-bg-elevated)]`}
      />
    );
  }
  const initial = (label || packageName).trim().charAt(0).toUpperCase() || "A";
  return (
    <span
      aria-hidden="true"
      className={`${sizeClass} rounded-lg shrink-0 flex items-center justify-center text-xs font-bold bg-[var(--color-surface-hover)] text-[var(--color-muted-foreground)]`}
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
  const { lang } = useTranslation();
  const bLang = lang === "bn" ? "bn" : "en";
  const S = getBlockerStrings(bLang);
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
  } = blocker;

  const [setupOpen, setSetupOpen] = useState(initialOpenSetup);
  const [enableAfterSetup, setEnableAfterSetup] = useState(false);

  const [pickerOpen, setPickerOpen] = useState(false);
  const [pickerShowTabs, setPickerShowTabs] = useState(true);
  const [pickerInitialTab, setPickerInitialTab] = useState<"focus" | "always">("focus");

  const [scheduleSheetOpen, setScheduleSheetOpen] = useState(false);
  const [editingSchedule, setEditingSchedule] = useState<BlockSchedule | null>(null);

  const [keepAliveOpen, setKeepAliveOpen] = useState(false);
  const [batteryHintDismissed, setBatteryHintDismissed] = useState(false);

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
    if (!res.ok && res.needsPermissions) {
      setEnableAfterSetup(true);
      setSetupOpen(true);
    }
  };

  const handlePermissionsGranted = () => {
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

  const missingPermissions =
    isAndroidSupported && (!permissions.usageAccess || !permissions.overlay);

  const needsBatteryHint =
    isAndroidSupported &&
    !missingPermissions &&
    !permissions.batteryOptimizationIgnored &&
    !batteryHintDismissed;

  return (
    <div className={`${styles.fadeIn} ${styles.noPressEffect} w-full max-w-2xl mx-auto pb-16`}>
      {/* Header */}
      <div className="flex items-center gap-3 pb-4 border-b border-[var(--color-border-subtle)]">
        <button
          type="button"
          onClick={onBack}
          aria-label={S.backLabel}
          className={`${styles.focusRing} inline-flex items-center justify-center w-11 h-11 min-w-[44px] min-h-[44px] rounded-full text-[var(--color-muted-foreground)] hover:text-[var(--color-foreground)] hover:bg-black/5 dark:hover:bg-white/10 transition-colors cursor-pointer shrink-0`}
        >
          <ArrowLeft className="w-5 h-5" />
        </button>

        <div className="min-w-0">
          <h1 className={`${styles.headerTitle} text-[var(--color-foreground)] truncate`}>
            {S.pageTitle}
          </h1>
          <p className={`text-xs sm:text-sm text-[var(--color-muted-foreground)] mt-0.5 ${styles.banglaBody}`}>
            {S.pageSubtitle}
          </p>
        </div>
      </div>

      {/* Web-Only notice */}
      {!isAndroidSupported ? (
        <div className="py-12 flex flex-col items-center text-center gap-3">
          <img
            src="/assets/orb_sad.webp"
            alt="Glory"
            className="w-20 h-20 object-contain"
          />
          <h2 className="text-base font-bold text-[var(--color-foreground)]">
            {S.webOnlyTitle}
          </h2>
          <p className={`text-sm text-[var(--color-muted-foreground)] max-w-sm ${styles.banglaBody}`}>
            {S.webOnlyDesc}
          </p>
        </div>
      ) : (
        <div className="flex flex-col pt-5">
          {/* Conditional dismissible battery / background restriction hint (hidden when fine) */}
          {needsBatteryHint && (
            <div className="mb-5 px-3.5 py-2.5 rounded-xl bg-[var(--color-warning)]/10 flex items-center gap-2.5">
              <BatteryWarning className="w-4 h-4 text-[var(--color-warning)] shrink-0" />
              <span className="text-xs text-[var(--color-foreground)] flex-1 min-w-0">
                {bLang === "bn"
                  ? "ব্যাটারি অপটিমাইজেশন ব্লকার বন্ধ করতে পারে।"
                  : "Battery optimization may stop blocking in the background."}
              </span>
              <button
                type="button"
                onClick={() => setKeepAliveOpen(true)}
                className={`${styles.focusRing} text-xs font-semibold text-[var(--color-accent)] min-h-[44px] px-2 shrink-0 cursor-pointer`}
              >
                {bLang === "bn" ? "সেটিংস" : "Fix"}
              </button>
              <button
                type="button"
                onClick={() => setBatteryHintDismissed(true)}
                aria-label={bLang === "bn" ? "বন্ধ করুন" : "Dismiss"}
                className={`${styles.focusRing} w-8 h-8 inline-flex items-center justify-center rounded-full text-[var(--color-muted-foreground)] hover:text-[var(--color-foreground)] shrink-0 cursor-pointer`}
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          {/* 1. App Blocking Master Control (soft surface, NO hard border) */}
          <section
            aria-label={S.masterTitle}
            className={`px-4 py-4 rounded-2xl transition-colors ${
              missingPermissions
                ? "bg-[var(--color-warning)]/10"
                : "bg-[var(--color-surface-hover)]"
            }`}
          >
            <div className="flex items-center justify-between gap-4">
              <div className="min-w-0">
                <div className="text-[16px] sm:text-[17px] font-bold text-[var(--color-foreground)]">
                  {S.masterTitle}
                </div>
                <div className="mt-1 flex flex-wrap items-center gap-2 text-xs sm:text-sm">
                  {config.enabled ? (
                    <span className="font-medium text-[var(--color-foreground)]">
                      {formatHeroActiveSummary(totalSelectedApps, bLang)}
                    </span>
                  ) : (
                    <span className="text-[var(--color-muted-foreground)]">
                      {S.statusOff}
                    </span>
                  )}

                  {!missingPermissions && (
                    <span className="inline-flex items-center gap-1 text-[11.5px] font-semibold text-[var(--color-success)]">
                      <Check className="w-3 h-3" strokeWidth={2.5} />
                      {S.statusHealthy}
                    </span>
                  )}
                </div>
              </div>

              <button
                type="button"
                role="switch"
                aria-checked={config.enabled}
                aria-label={S.masterTitle}
                onClick={() => {
                  void hapticSelection();
                  void handleMasterToggle(!config.enabled);
                }}
                className={`${styles.focusRing} relative inline-flex h-8 w-14 shrink-0 items-center rounded-full transition-colors duration-150 cursor-pointer ${
                  config.enabled
                    ? "bg-[var(--color-accent)]"
                    : "bg-black/15 dark:bg-white/15"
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

            {missingPermissions && (
              <div className="mt-3 pt-3 border-t border-[var(--color-warning)]/20 flex items-center justify-between gap-3">
                <div className="flex items-center gap-2 text-xs sm:text-sm font-medium text-[var(--color-foreground)]">
                  <AlertTriangle className="w-4 h-4 text-[var(--color-warning)] shrink-0" />
                  <span>{S.statusNeedPermission}</span>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setEnableAfterSetup(true);
                    setSetupOpen(true);
                  }}
                  className={`${styles.focusRing} btn-primary min-h-[44px] px-4 rounded-xl text-sm font-semibold shrink-0 cursor-pointer`}
                >
                  {S.statusEnableButton}
                </button>
              </div>
            )}
          </section>

          {/* 2. Which apps should be blocked? (flat tappable row) */}
          <button
            type="button"
            onClick={() => openCombinedPicker("focus")}
            className={`${styles.focusRing} ${styles.flatRow} mt-3 w-full py-3 px-1 flex items-center justify-between gap-3 text-left min-h-[56px] cursor-pointer rounded-xl`}
          >
            <div className="min-w-0 flex-1">
              <div className="text-[15px] font-semibold text-[var(--color-foreground)]">
                {S.whichAppsTitle}
              </div>
              {uniqueSelectedList.length === 0 ? (
                <p className="mt-0.5 text-xs sm:text-sm text-[var(--color-muted-foreground)] m-0">
                  {S.whichAppsEmpty}
                </p>
              ) : (
                <div className="mt-1.5 flex items-center gap-2.5">
                  <div className="flex items-center -space-x-1.5">
                    {uniqueSelectedList.slice(0, 5).map((pkg) => (
                      <SmallAppIcon
                        key={pkg}
                        packageName={pkg}
                        label={installedAppsMap.get(pkg)?.label || pkg}
                        sizeClass="w-7 h-7"
                      />
                    ))}
                  </div>
                  <span className="text-xs sm:text-sm text-[var(--color-muted-foreground)]">
                    {formatSelectedAppsCount(uniqueSelectedList.length, bLang)}
                  </span>
                </div>
              )}
            </div>
            <ChevronRight className="w-4 h-4 text-[var(--color-muted-foreground)] shrink-0" />
          </button>

          <hr className={styles.sectionDivider} />

          {/* 3A. During Focus — flat section, always open */}
          <section className="flex flex-col">
            <h2 className={`${styles.sectionHeading} text-[var(--color-foreground)] m-0 mb-1`}>
              {S.modeFocusTitle}
            </h2>

            <div className="py-1">
              <BlockerSwitch
                id="blocker-mode-focus"
                label={S.modeFocusToggle}
                description={S.modeFocusDesc}
                checked={config.focusModeEnabled}
                onChange={setFocusModeEnabled}
              />
            </div>

            <div className={styles.insetHairline} />

            <button
              type="button"
              onClick={() => openCombinedPicker("focus")}
              className={`${styles.focusRing} ${styles.flatRow} w-full min-h-[48px] px-1 flex items-center justify-between text-[14px] font-medium text-[var(--color-foreground)] cursor-pointer rounded-lg`}
            >
              <span>{S.modeFocusPickApps}</span>
              <span className="inline-flex items-center gap-1 text-xs text-[var(--color-muted-foreground)]">
                <span>{formatAppsCountShort(config.focusApps.length, bLang)}</span>
                <ChevronRight className="w-4 h-4" />
              </span>
            </button>
          </section>

          <hr className={styles.sectionDivider} />

          {/* 3B. Schedules — flat section, always open */}
          <section className="flex flex-col">
            <div className="flex items-baseline justify-between gap-2 mb-1">
              <h2 className={`${styles.sectionHeading} text-[var(--color-foreground)] m-0`}>
                {S.modeScheduleTitle}
              </h2>
              {config.schedules.length > 0 && (
                <span className="text-xs text-[var(--color-muted-foreground)] tabular-nums">
                  {formatItemCountShort(config.schedules.length, bLang)}
                </span>
              )}
            </div>

            {config.schedules.length === 0 ? (
              <p className={`text-xs sm:text-sm text-[var(--color-muted-foreground)] py-2 m-0 ${styles.banglaBody}`}>
                {S.modeScheduleEmpty}
              </p>
            ) : (
              <div className="flex flex-col">
                {config.schedules.map((sched, idx) => (
                  <React.Fragment key={sched.id}>
                    {idx > 0 && <div className={styles.insetHairline} />}
                    <div className="py-2 flex items-center justify-between gap-3">
                      <button
                        type="button"
                        onClick={() => {
                          setEditingSchedule(sched);
                          setScheduleSheetOpen(true);
                        }}
                        className={`${styles.focusRing} ${styles.flatRow} flex-1 min-w-0 min-h-[48px] px-1 rounded-lg text-left cursor-pointer`}
                      >
                        <div className="text-[14.5px] font-semibold text-[var(--color-foreground)] truncate">
                          {sched.name || formatSchedulePreview(sched.days, sched.startMin, sched.endMin, bLang)}
                        </div>
                        <div className="mt-0.5 text-xs text-[var(--color-muted-foreground)] truncate">
                          {sched.name
                            ? `${formatSchedulePreview(sched.days, sched.startMin, sched.endMin, bLang)} · `
                            : `${formatDaysByLang(sched.days, bLang)} · `}
                          {sched.useFocusApps
                            ? S.modeScheduleFocusAppsTag
                            : formatAppsCountShort(sched.apps.length, bLang)}
                        </div>
                      </button>

                      <BlockerSwitch
                        id={`sched-toggle-${sched.id}`}
                        label={sched.name || S.scheduleDefaultLabel}
                        checked={sched.enabled}
                        onChange={(next) => toggleSchedule(sched.id, next)}
                      />
                    </div>
                  </React.Fragment>
                ))}
              </div>
            )}

            <button
              type="button"
              onClick={() => {
                setEditingSchedule(null);
                setScheduleSheetOpen(true);
              }}
              className={`${styles.focusRing} ${styles.flatRow} mt-1 self-start min-h-[44px] px-1 text-[14px] font-semibold text-[var(--color-accent)] inline-flex items-center gap-1.5 cursor-pointer rounded-lg`}
            >
              <Plus className="w-4 h-4" />
              <span>{S.modeScheduleAdd.replace(/^\+\s*/, "")}</span>
            </button>
          </section>

          <hr className={styles.sectionDivider} />

          {/* 3C. Always Block — flat section, always open */}
          <section className="flex flex-col">
            <div className="flex items-baseline justify-between gap-2 mb-0.5">
              <h2 className={`${styles.sectionHeading} text-[var(--color-foreground)] m-0`}>
                {S.modeAlwaysTitle}
              </h2>
              {config.alwaysApps.length > 0 && (
                <span className="text-xs text-[var(--color-muted-foreground)] tabular-nums">
                  {formatItemCountShort(config.alwaysApps.length, bLang)}
                </span>
              )}
            </div>

            <p className={`text-xs sm:text-sm text-[var(--color-muted-foreground)] m-0 mb-2 ${styles.banglaBody}`}>
              {S.modeAlwaysDesc}
            </p>

            {config.alwaysApps.length === 0 ? (
              <p className="text-xs sm:text-sm text-[var(--color-muted-foreground)] py-1.5 m-0">
                {S.modeAlwaysEmpty}
              </p>
            ) : (
              <div className="flex flex-col">
                {config.alwaysApps.map((pkg, idx) => {
                  const label = installedAppsMap.get(pkg)?.label || pkg;
                  return (
                    <React.Fragment key={pkg}>
                      {idx > 0 && <div className={styles.insetHairline} />}
                      <div className="min-h-[48px] px-1 flex items-center justify-between gap-3">
                        <div className="flex items-center gap-3 min-w-0">
                          <SmallAppIcon packageName={pkg} label={label} sizeClass="w-7 h-7" />
                          <span className="text-[14px] font-medium text-[var(--color-foreground)] truncate">
                            {label}
                          </span>
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            void hapticSelection();
                            removeAlwaysApp(pkg);
                          }}
                          aria-label={`${label} ${S.modeAlwaysRemoveAria}`}
                          className={`${styles.focusRing} w-11 h-11 min-w-[44px] min-h-[44px] flex items-center justify-center rounded-full text-[var(--color-muted-foreground)] hover:text-[var(--color-danger)] hover:bg-[var(--color-danger)]/10 cursor-pointer shrink-0`}
                        >
                          <X className="w-4 h-4" />
                        </button>
                      </div>
                    </React.Fragment>
                  );
                })}
              </div>
            )}

            <button
              type="button"
              onClick={openAlwaysPicker}
              className={`${styles.focusRing} ${styles.flatRow} mt-1 self-start min-h-[44px] px-1 text-[14px] font-semibold text-[var(--color-accent)] inline-flex items-center gap-1.5 cursor-pointer rounded-lg`}
            >
              <Plus className="w-4 h-4" />
              <span>{S.modeAlwaysAdd.replace(/^\+\s*/, "")}</span>
            </button>
          </section>
        </div>
      )}

      {/* Bottom Sheets */}
      <SetupSheet
        isOpen={setupOpen}
        permissions={permissions as PermissionStatus}
        onRefreshPermissions={refreshPermissions}
        onPermissionsGranted={handlePermissionsGranted}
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
