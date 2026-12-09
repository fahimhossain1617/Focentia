"use client";

import React, { useEffect, useState } from "react";
import { Trash2 } from "lucide-react";
import { hapticImpact, hapticSelection } from "@/lib/native/haptics";
import { useTranslation } from "@/hooks/useTranslation";
import { AppPickerSheet } from "./AppPickerSheet";
import { BlockerSheet } from "./BlockerSheet";
import {
  formatNumberByLang,
  formatSchedulePreview,
  getBlockerStrings,
  getIsoDayShort,
  getScheduleQuickPresets,
  type ScheduleQuickPreset,
} from "./blockerStrings";
import {
  ALL_ISO_DAYS,
  generateScheduleId,
  hhmmToMinutes,
  minutesToHHMM,
  type BlockSchedule,
} from "./types";
import styles from "./blocker.module.css";

interface ScheduleSheetProps {
  isOpen: boolean;
  initialSchedule: BlockSchedule | null;
  focusApps: string[];
  onSave: (schedule: BlockSchedule) => void;
  onDelete?: (id: string) => void;
  onClose: () => void;
}

const ISO_DAY_ORDER = [6, 7, 1, 2, 3, 4, 5] as const; // Sat..Fri natural BD week display

export function ScheduleSheet({
  isOpen,
  initialSchedule,
  focusApps,
  onSave,
  onDelete,
  onClose,
}: ScheduleSheetProps) {
  const { lang } = useTranslation();
  const bLang = lang === "bn" ? "bn" : "en";
  const S = getBlockerStrings(bLang);
  const quickPresets = getScheduleQuickPresets(bLang);
  const [name, setName] = useState("");
  const [startMin, setStartMin] = useState(7 * 60);
  const [endMin, setEndMin] = useState(21 * 60);
  const [days, setDays] = useState<number[]>([...ALL_ISO_DAYS]);
  const [useFocusApps, setUseFocusApps] = useState(true);
  const [customApps, setCustomApps] = useState<string[]>([]);
  const [showCustomPicker, setShowCustomPicker] = useState(false);
  const [dayError, setDayError] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    if (initialSchedule) {
      setName(initialSchedule.name);
      setStartMin(initialSchedule.startMin);
      setEndMin(initialSchedule.endMin);
      setDays(initialSchedule.days.length > 0 ? [...initialSchedule.days] : [...ALL_ISO_DAYS]);
      setUseFocusApps(initialSchedule.useFocusApps);
      setCustomApps([...initialSchedule.apps]);
    } else {
      setName("");
      setStartMin(7 * 60);
      setEndMin(21 * 60);
      setDays([...ALL_ISO_DAYS]);
      setUseFocusApps(true);
      setCustomApps([]);
    }
    setDayError(false);
  }, [isOpen, initialSchedule]);

  const toggleDay = (isoDay: number) => {
    void hapticSelection();
    setDayError(false);
    setDays((prev) =>
      prev.includes(isoDay) ? prev.filter((d) => d !== isoDay) : [...prev, isoDay].sort((a, b) => a - b)
    );
  };

  const applyPreset = (preset: ScheduleQuickPreset) => {
    void hapticSelection();
    setName((prev) => (prev.trim() ? prev : preset.name));
    setStartMin(preset.startMin);
    setEndMin(preset.endMin);
    setDays([...preset.days]);
    setDayError(false);
  };

  const handleSave = () => {
    if (days.length === 0) {
      setDayError(true);
      return;
    }
    void hapticImpact("medium");
    onSave({
      id: initialSchedule?.id ?? generateScheduleId(),
      name: name.trim(),
      enabled: initialSchedule?.enabled ?? true,
      days,
      startMin,
      endMin,
      useFocusApps,
      apps: useFocusApps ? [] : customApps,
    });
    onClose();
  };

  const previewText = formatSchedulePreview(days, startMin, endMin, bLang);

  return (
    <>
      <BlockerSheet
        isOpen={isOpen}
        onClose={onClose}
        title={
          initialSchedule
            ? S.scheduleEditTitle
            : S.scheduleNewTitle
        }
        subViewName="blocker-schedule-sheet"
        footer={
          <div className="flex items-center gap-2.5">
            {initialSchedule && onDelete && (
              <button
                type="button"
                onClick={() => {
                  onDelete(initialSchedule.id);
                  onClose();
                }}
                aria-label={S.scheduleDelete}
                className={`${styles.focusRing} min-h-[48px] px-4 rounded-xl border border-[var(--color-danger)]/40 text-[var(--color-danger)] hover:bg-[var(--color-danger)]/10 text-sm font-semibold flex items-center gap-1.5 cursor-pointer`}
              >
                <Trash2 className="w-4 h-4" />
                <span>{S.scheduleDelete}</span>
              </button>
            )}
            <button
              type="button"
              onClick={handleSave}
              className={`${styles.focusRing} btn-primary flex-1 min-h-[48px] rounded-xl text-[15px] font-bold cursor-pointer`}
            >
              {S.scheduleSave}
            </button>
          </div>
        }
      >
        <div className="space-y-4">
          {/* Quick Presets */}
          <div className="flex flex-wrap gap-2">
            {quickPresets.map((preset) => (
              <button
                key={preset.id}
                type="button"
                onClick={() => applyPreset(preset)}
                className={`${styles.focusRing} min-h-[40px] px-3 py-1.5 rounded-full text-xs font-semibold border border-[var(--color-border)] bg-[var(--color-surface)] hover:bg-[var(--color-surface-hover)] text-[var(--color-foreground)] cursor-pointer`}
              >
                {preset.chipLabel}
              </button>
            ))}
          </div>

          {/* Live Friendly Preview */}
          <div className="rounded-xl border border-[var(--color-accent)]/30 bg-[var(--color-accent)]/10 px-3.5 py-2.5 text-sm font-semibold text-[var(--color-foreground)]">
            {previewText}
          </div>

          {/* Optional Name */}
          <div>
            <label className="block text-xs font-semibold text-[var(--color-muted-foreground)] mb-1.5">
              {S.scheduleNameLabel}
            </label>
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder={S.scheduleNamePlaceholder}
              className={`${styles.focusRing} w-full min-h-[48px] px-3.5 rounded-xl bg-[var(--color-surface)] border border-[var(--color-border)] text-sm text-[var(--color-foreground)] placeholder:text-[var(--color-muted-foreground)]`}
            />
          </div>

          {/* Start & End Time Pickers */}
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-[var(--color-muted-foreground)] mb-1.5">
                {S.scheduleStartLabel}
              </label>
              <input
                type="time"
                value={minutesToHHMM(startMin)}
                onChange={(e) => setStartMin(hhmmToMinutes(e.target.value))}
                className={`${styles.focusRing} w-full min-h-[48px] px-3 rounded-xl bg-[var(--color-surface)] border border-[var(--color-border)] text-sm font-semibold text-[var(--color-foreground)]`}
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-[var(--color-muted-foreground)] mb-1.5">
                {S.scheduleEndLabel}
              </label>
              <input
                type="time"
                value={minutesToHHMM(endMin)}
                onChange={(e) => setEndMin(hhmmToMinutes(e.target.value))}
                className={`${styles.focusRing} w-full min-h-[48px] px-3 rounded-xl bg-[var(--color-surface)] border border-[var(--color-border)] text-sm font-semibold text-[var(--color-foreground)]`}
              />
            </div>
          </div>

          {/* Weekday Chips */}
          <div>
            <div className="text-xs font-semibold text-[var(--color-muted-foreground)] mb-2">
              {S.scheduleDaysLabel}
            </div>
            <div className="grid grid-cols-7 gap-1.5">
              {ISO_DAY_ORDER.map((iso) => {
                const active = days.includes(iso);
                return (
                  <button
                    key={iso}
                    type="button"
                    aria-pressed={active}
                    onClick={() => toggleDay(iso)}
                    className={`${styles.focusRing} min-h-[48px] rounded-xl text-xs font-semibold border transition-colors cursor-pointer ${
                      active
                        ? "bg-[#223A5E] border-[#223A5E] text-white dark:bg-[var(--color-accent)] dark:border-[var(--color-accent)]"
                        : "bg-[var(--color-surface)] border-[var(--color-border)] text-[var(--color-muted-foreground)]"
                    }`}
                  >
                    {getIsoDayShort(iso, bLang)}
                  </button>
                );
              })}
            </div>
            {dayError && (
              <p className="mt-1.5 text-xs font-medium text-[var(--color-danger)]">
                {S.scheduleErrorNoDay}
              </p>
            )}
          </div>

          {/* App Scope */}
          <div className="space-y-2">
            <div className="text-xs font-semibold text-[var(--color-muted-foreground)]">
              {S.scheduleAppsLabel}
            </div>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setUseFocusApps(true)}
                className={`${styles.focusRing} min-h-[48px] px-3 rounded-xl text-xs sm:text-sm font-semibold border cursor-pointer ${
                  useFocusApps
                    ? "bg-[#223A5E] border-[#223A5E] text-white dark:bg-[var(--color-accent)] dark:border-[var(--color-accent)]"
                    : "bg-[var(--color-surface)] border-[var(--color-border)] text-[var(--color-foreground)]"
                }`}
              >
                {S.scheduleAppsUseFocus} ({formatNumberByLang(focusApps.length, bLang)})
              </button>
              <button
                type="button"
                onClick={() => setUseFocusApps(false)}
                className={`${styles.focusRing} min-h-[48px] px-3 rounded-xl text-xs sm:text-sm font-semibold border cursor-pointer ${
                  !useFocusApps
                    ? "bg-[#223A5E] border-[#223A5E] text-white dark:bg-[var(--color-accent)] dark:border-[var(--color-accent)]"
                    : "bg-[var(--color-surface)] border-[var(--color-border)] text-[var(--color-foreground)]"
                }`}
              >
                {S.scheduleAppsCustom} ({formatNumberByLang(customApps.length, bLang)})
              </button>
            </div>

            {!useFocusApps && (
              <button
                type="button"
                onClick={() => setShowCustomPicker(true)}
                className={`${styles.focusRing} w-full min-h-[48px] px-4 rounded-xl text-sm font-semibold border border-[var(--color-border)] bg-[var(--color-surface)] hover:bg-[var(--color-surface-hover)] text-[var(--color-foreground)] cursor-pointer`}
              >
                {S.schedulePickCustomApps} ({formatNumberByLang(customApps.length, bLang)})
              </button>
            )}
          </div>
        </div>
      </BlockerSheet>

      <AppPickerSheet
        isOpen={showCustomPicker}
        onClose={() => setShowCustomPicker(false)}
        title={S.schedulePickCustomApps}
        focusApps={customApps}
        onSaveFocusApps={(pkgs) => setCustomApps(pkgs)}
      />
    </>
  );
}
