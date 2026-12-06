"use client";

import React, { useState } from "react";
import { ArrowLeft } from "lucide-react";
import { useSubViewBack } from "@/hooks/useSubViewBack";
import { AppPicker } from "./AppPicker";
import { BlockerSwitch } from "./BlockerSwitch";
import { PermissionGuide } from "./PermissionGuide";
import { ScheduleEditor } from "./ScheduleEditor";
import {
  formatAppCount,
  formatBlockerNumber,
  formatMinutesOfDay,
  formatScheduleDays,
  getBlockerStrings,
} from "./blockerStrings";
import type {
  BlockConfig,
  BlockPermissionStatus,
  BlockSchedule,
  BlockState,
  BlockerLang,
} from "./types";
import type { SetEnabledResult } from "./useBlockerConfig";
import styles from "./blocker.module.css";

type ActiveSubView = "settings" | "picker" | "schedule" | "guide";

interface BlockerSettingsProps {
  lang: BlockerLang;
  isAndroidSupported: boolean;
  config: BlockConfig;
  permissions: BlockPermissionStatus;
  blockState: BlockState;
  onBack: () => void;
  onRefreshPermissions: () => Promise<BlockPermissionStatus>;
  onSetEnabled: (enabled: boolean) => Promise<SetEnabledResult>;
  onSetBlockedPackages: (packages: string[]) => Promise<void>;
  onSetBlockDuringFocusSession: (enabled: boolean) => Promise<void>;
  onSetAlwaysOn: (enabled: boolean) => Promise<void>;
  onUpsertSchedule: (schedule: BlockSchedule) => Promise<void>;
  onDeleteSchedule: (id: string) => Promise<void>;
  onToggleSchedule: (id: string, enabled: boolean) => Promise<void>;
  onSetUnlockDelay: (delaySeconds: 30 | 60) => Promise<void>;
  onSetPassMinutes: (passMinutes: 1 | 5 | 10 | 15) => Promise<void>;
  onSetStrictMode: (strict: boolean) => Promise<void>;
}

const PASS_MINUTE_OPTIONS = [1, 5, 10, 15] as const;

export function BlockerSettings({
  lang,
  isAndroidSupported,
  config,
  permissions,
  blockState,
  onBack,
  onRefreshPermissions,
  onSetEnabled,
  onSetBlockedPackages,
  onSetBlockDuringFocusSession,
  onSetAlwaysOn,
  onUpsertSchedule,
  onDeleteSchedule,
  onToggleSchedule,
  onSetUnlockDelay,
  onSetPassMinutes,
  onSetStrictMode,
}: BlockerSettingsProps) {
  const strings = getBlockerStrings(lang);

  const [subView, setSubView] = useState<ActiveSubView>("settings");
  const [editingSchedule, setEditingSchedule] = useState<BlockSchedule | null>(null);
  const [enableWarning, setEnableWarning] = useState<string | null>(null);

  useSubViewBack({
    active: subView !== "settings",
    subViewName: `focus-blocker-${subView}`,
    page: "focus",
    onBack: () => {
      setSubView("settings");
      setEditingSchedule(null);
    },
  });

  if (subView === "picker") {
    return (
      <AppPicker
        lang={lang}
        isAndroidSupported={isAndroidSupported}
        selectedPackages={config.blockedPackages}
        onSave={(pkgs) => {
          void onSetBlockedPackages(pkgs);
        }}
        onBack={() => setSubView("settings")}
      />
    );
  }

  if (subView === "schedule") {
    return (
      <ScheduleEditor
        lang={lang}
        initialSchedule={editingSchedule}
        disabled={!isAndroidSupported}
        onSave={(schedule) => {
          void onUpsertSchedule(schedule);
          setEditingSchedule(null);
          setSubView("settings");
        }}
        onDelete={(id) => {
          void onDeleteSchedule(id);
          setEditingSchedule(null);
          setSubView("settings");
        }}
        onCancel={() => {
          setEditingSchedule(null);
          setSubView("settings");
        }}
      />
    );
  }

  if (subView === "guide") {
    return (
      <PermissionGuide
        lang={lang}
        permissions={permissions}
        onRefreshPermissions={onRefreshPermissions}
        onClose={() => setSubView("settings")}
      />
    );
  }

  const controlsDisabled = !isAndroidSupported;
  const hasApps = config.blockedPackages.length > 0;
  const dependentDisabled = controlsDisabled || !config.enabled || !hasApps;

  const missingCorePermission =
    isAndroidSupported && !permissions.accessibility;
  const missingAnyRecommended =
    isAndroidSupported &&
    (!permissions.accessibility ||
      !permissions.overlay ||
      !permissions.notifications ||
      !permissions.batteryOptimizationIgnored);
  const serviceOffMidUse =
    isAndroidSupported &&
    config.enabled &&
    !permissions.accessibility &&
    !blockState.serviceConnected;

  const handleMasterToggle = async (next: boolean) => {
    setEnableWarning(null);
    const result = await onSetEnabled(next);
    if (!result.ok && result.reason === "accessibility_missing") {
      setEnableWarning(strings.permissionRequiredToEnable);
    }
  };

  return (
    <div className={`${styles.fadeIn} w-full pb-14`}>
      {/* Header matching FocusPage / StopwatchTimer back button & title scale */}
      <div className="flex items-center justify-between gap-3 pb-4 border-b border-[var(--color-border)]">
        <div className="flex items-center gap-3 min-w-0">
          <button
            type="button"
            onClick={onBack}
            className={`${styles.focusRing} inline-flex items-center justify-center w-9 h-9 rounded-full text-[#52627A] dark:text-zinc-400 hover:text-[#111827] dark:hover:text-white hover:bg-black/5 dark:hover:bg-white/10 active:scale-95 transition-colors cursor-pointer shrink-0`}
            aria-label={strings.backLabel}
            title={strings.backLabel}
          >
            <ArrowLeft className="w-5 h-5" strokeWidth={2} />
          </button>

          <div className="min-w-0">
            <h1 className={`${styles.headerTitle} text-foreground truncate`}>
              {strings.pageTitle}
            </h1>
            <p className={`text-xs sm:text-sm text-muted-foreground mt-0.5 ${styles.banglaBody}`}>
              {strings.pageSubtitle}
            </p>
          </div>
        </div>
      </div>

      {/* Web-only read-only notice */}
      {!isAndroidSupported && (
        <div className="py-4 border-b border-[var(--color-border)]">
          <p
            className={`text-[15px] font-medium text-[var(--color-foreground)] ${styles.banglaBody}`}
          >
            {strings.webOnlyNotice}
          </p>
        </div>
      )}

      {/* Android Permission Banner (only shown when something is missing) */}
      {missingAnyRecommended && (
        <div className="py-4 border-b border-[var(--color-border)] space-y-3">
          <p
            className={`text-[15px] text-[var(--color-foreground)] ${styles.banglaBody}`}
          >
            {serviceOffMidUse
              ? strings.permissionServiceOffWarning
              : missingCorePermission
              ? strings.permissionMissingTitle
              : strings.permissionOverlaySoftWarning}
          </p>
          <button
            type="button"
            onClick={() => setSubView("guide")}
            className={`${styles.focusRing} btn-primary min-h-[48px] px-5 text-[15px] font-semibold cursor-pointer`}
          >
            {strings.permissionFixButton}
          </button>
        </div>
      )}

      {/* Main Plain Settings Rows */}
      <div className="divide-y divide-[var(--color-border)]">
        {/* 1. Master Switch */}
        <div>
          <BlockerSwitch
            id="blocker-master-switch"
            label={strings.masterSwitchLabel}
            description={strings.masterSwitchHint}
            checked={config.enabled}
            disabled={controlsDisabled}
            onChange={(next) => void handleMasterToggle(next)}
          />
          {enableWarning && (
            <p className={`pb-3 text-sm text-[var(--color-danger)] ${styles.banglaBody}`}>
              {enableWarning}
            </p>
          )}
        </div>

        {/* 2. Which Apps to Block */}
        <div>
          <button
            type="button"
            disabled={controlsDisabled}
            onClick={() => setSubView("picker")}
            className={`${styles.focusRing} w-full flex items-center justify-between gap-4 py-4 min-h-[56px] text-left cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed`}
          >
            <span
              className={`text-[15px] sm:text-base font-medium text-[var(--color-foreground)] ${styles.banglaBody}`}
            >
              {strings.appsRowLabel}
            </span>
            <span className="text-[15px] font-medium text-[var(--color-muted-foreground)] shrink-0">
              {formatAppCount(config.blockedPackages.length, lang)}
            </span>
          </button>

          {(!config.enabled || !hasApps) && (
            <p
              className={`pb-3 text-sm text-[var(--color-muted-foreground)] ${styles.banglaBody}`}
            >
              {strings.selectAppsHint}
            </p>
          )}
        </div>

        {/* 3. Mode A: Focus Session Block */}
        <BlockerSwitch
          id="blocker-session-switch"
          label={strings.focusSessionBlockLabel}
          description={strings.focusSessionBlockDesc}
          checked={config.blockDuringFocusSession}
          disabled={dependentDisabled}
          onChange={(next) => void onSetBlockDuringFocusSession(next)}
        />

        {/* 4. Mode B: Always-On Block */}
        <BlockerSwitch
          id="blocker-always-on-switch"
          label={strings.alwaysOnBlockLabel}
          description={strings.alwaysOnBlockDesc}
          checked={config.alwaysOn}
          disabled={dependentDisabled}
          onChange={(next) => void onSetAlwaysOn(next)}
        />

        {/* 5. Schedules */}
        <section
          aria-label={strings.schedulesHeading}
          className={`py-4 ${dependentDisabled ? "opacity-45" : ""}`}
        >
          <div className="flex items-center justify-between gap-3">
            <h2 className={`${styles.sectionHeading} text-[var(--color-foreground)]`}>
              {strings.schedulesHeading}
            </h2>
            <button
              type="button"
              disabled={dependentDisabled}
              onClick={() => {
                setEditingSchedule(null);
                setSubView("schedule");
              }}
              className={`${styles.focusRing} min-h-[48px] px-1 text-[15px] font-semibold text-[#223A5E] dark:text-[var(--color-accent)] hover:underline cursor-pointer disabled:cursor-not-allowed`}
            >
              {strings.addScheduleButton}
            </button>
          </div>

          {config.schedules.length === 0 ? (
            <p
              className={`pt-2 pb-1 text-sm text-[var(--color-muted-foreground)] ${styles.banglaBody}`}
            >
              {strings.noSchedulesText}
            </p>
          ) : (
            <div className="mt-2 divide-y divide-[var(--color-border)]">
              {config.schedules.map((schedule) => {
                const timeRange = `${formatMinutesOfDay(
                  schedule.startMin,
                  lang
                )} – ${formatMinutesOfDay(schedule.endMin, lang)}`;
                const crossesMidnight = schedule.endMin <= schedule.startMin;
                const daysText = formatScheduleDays(schedule.days, lang);

                return (
                  <div
                    key={schedule.id}
                    className="flex items-center justify-between gap-3 py-2"
                  >
                    <button
                      type="button"
                      disabled={dependentDisabled}
                      onClick={() => {
                        setEditingSchedule(schedule);
                        setSubView("schedule");
                      }}
                      className={`${styles.focusRing} flex-1 min-w-0 min-h-[48px] py-2 text-left cursor-pointer disabled:cursor-not-allowed`}
                    >
                      <div className="text-[15px] font-medium text-[var(--color-foreground)]">
                        {timeRange}
                        {crossesMidnight
                          ? ` (${strings.scheduleCrossesMidnight})`
                          : ""}
                      </div>
                      <div className="text-sm text-[var(--color-muted-foreground)] truncate">
                        {daysText}
                      </div>
                    </button>

                    <BlockerSwitch
                      id={`blocker-sched-${schedule.id}`}
                      label={`${timeRange} ${daysText}`}
                      checked={schedule.enabled}
                      disabled={dependentDisabled}
                      onChange={(next) => void onToggleSchedule(schedule.id, next)}
                    />
                  </div>
                );
              })}
            </div>
          )}
        </section>

        {/* 6. Unlock Delay & Temporary Pass Duration */}
        <section
          className={`py-4 space-y-5 ${dependentDisabled ? "opacity-45" : ""}`}
        >
          <div>
            <div className="text-[15px] sm:text-base font-medium text-[var(--color-foreground)] mb-2">
              {strings.unlockDelayLabel}
            </div>
            <div className="flex flex-wrap items-center gap-6" role="radiogroup" aria-label={strings.unlockDelayLabel}>
              {([30, 60] as const).map((sec) => {
                const selected = config.unlock.delaySeconds === sec;
                const label = sec === 30 ? strings.unlockDelay30 : strings.unlockDelay60;
                return (
                  <button
                    key={sec}
                    type="button"
                    role="radio"
                    aria-checked={selected}
                    disabled={dependentDisabled}
                    onClick={() => void onSetUnlockDelay(sec)}
                    className={`${styles.focusRing} min-h-[48px] px-1 text-[15px] cursor-pointer disabled:cursor-not-allowed ${
                      selected
                        ? "font-bold text-[var(--color-foreground)] underline decoration-2 underline-offset-8 decoration-[#223A5E] dark:decoration-[var(--color-accent)]"
                        : "font-normal text-[var(--color-muted-foreground)] hover:text-[var(--color-foreground)]"
                    }`}
                  >
                    {label}
                  </button>
                );
              })}
            </div>
          </div>

          <div>
            <div className="text-[15px] sm:text-base font-medium text-[var(--color-foreground)] mb-2">
              {strings.passDurationLabel}
            </div>
            <div className="flex flex-wrap items-center gap-6" role="radiogroup" aria-label={strings.passDurationLabel}>
              {PASS_MINUTE_OPTIONS.map((mins) => {
                const selected = config.unlock.passMinutes === mins;
                return (
                  <button
                    key={mins}
                    type="button"
                    role="radio"
                    aria-checked={selected}
                    disabled={dependentDisabled}
                    onClick={() => void onSetPassMinutes(mins)}
                    className={`${styles.focusRing} min-h-[48px] px-1 text-[15px] cursor-pointer disabled:cursor-not-allowed ${
                      selected
                        ? "font-bold text-[var(--color-foreground)] underline decoration-2 underline-offset-8 decoration-[#223A5E] dark:decoration-[var(--color-accent)]"
                        : "font-normal text-[var(--color-muted-foreground)] hover:text-[var(--color-foreground)]"
                    }`}
                  >
                    {formatBlockerNumber(mins, lang)} {strings.passMinutesUnit}
                  </button>
                );
              })}
            </div>
          </div>
        </section>

        {/* 7. Strict Mode */}
        <BlockerSwitch
          id="blocker-strict-switch"
          label={strings.strictModeLabel}
          description={strings.strictModeDesc}
          checked={config.unlock.strict}
          disabled={dependentDisabled}
          onChange={(next) => void onSetStrictMode(next)}
        />
      </div>
    </div>
  );
}
