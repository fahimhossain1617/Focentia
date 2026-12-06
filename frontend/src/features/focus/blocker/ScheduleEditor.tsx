"use client";

import React, { useState } from "react";
import { ArrowLeft } from "lucide-react";
import FocusForgeTimePicker from "@/components/ui/FocusForgeTimePicker";
import { BlockerSwitch } from "./BlockerSwitch";
import { getBlockerStrings } from "./blockerStrings";
import {
  generateScheduleId,
  hhmmToMinutes,
  minutesToHHMM,
  type BlockSchedule,
  type BlockerLang,
} from "./types";
import styles from "./blocker.module.css";

interface ScheduleEditorProps {
  lang: BlockerLang;
  initialSchedule?: BlockSchedule | null;
  disabled?: boolean;
  onSave: (schedule: BlockSchedule) => void;
  onDelete?: (id: string) => void;
  onCancel: () => void;
}

const DEFAULT_START_MIN = 8 * 60; // 08:00
const DEFAULT_END_MIN = 21 * 60; // 21:00
const ALL_DAYS = [0, 1, 2, 3, 4, 5, 6];

export function ScheduleEditor({
  lang,
  initialSchedule,
  disabled = false,
  onSave,
  onDelete,
  onCancel,
}: ScheduleEditorProps) {
  const strings = getBlockerStrings(lang);
  const isEditing = Boolean(initialSchedule);

  const [startTime, setStartTime] = useState<string>(() =>
    minutesToHHMM(initialSchedule ? initialSchedule.startMin : DEFAULT_START_MIN)
  );
  const [endTime, setEndTime] = useState<string>(() =>
    minutesToHHMM(initialSchedule ? initialSchedule.endMin : DEFAULT_END_MIN)
  );
  const [days, setDays] = useState<number[]>(() =>
    initialSchedule ? [...initialSchedule.days] : [...ALL_DAYS]
  );
  const [enabled, setEnabled] = useState<boolean>(
    initialSchedule ? initialSchedule.enabled : true
  );
  const [dayError, setDayError] = useState(false);

  const startMin = hhmmToMinutes(startTime);
  const endMin = hhmmToMinutes(endTime);
  const crossesMidnight = endMin <= startMin;

  const toggleDay = (dayIndex: number) => {
    if (disabled) return;
    setDayError(false);
    setDays((prev) => {
      if (prev.includes(dayIndex)) {
        return prev.filter((d) => d !== dayIndex);
      }
      return [...prev, dayIndex].sort((a, b) => a - b);
    });
  };

  const handleSave = () => {
    if (disabled) return;
    if (days.length === 0) {
      setDayError(true);
      return;
    }
    onSave({
      id: initialSchedule?.id || generateScheduleId(),
      days,
      startMin,
      endMin,
      enabled,
    });
  };

  return (
    <div className={`${styles.fadeIn} w-full pb-14`}>
      {/* Top Bar */}
      <div className="flex items-center gap-3 pb-4 border-b border-[var(--color-border)]">
        <button
          type="button"
          onClick={onCancel}
          className={`${styles.focusRing} inline-flex items-center justify-center w-9 h-9 rounded-full text-[#52627A] dark:text-zinc-400 hover:text-[#111827] dark:hover:text-white hover:bg-black/5 dark:hover:bg-white/10 active:scale-95 transition-colors cursor-pointer shrink-0`}
          aria-label={strings.scheduleCancelButton}
          title={strings.scheduleCancelButton}
        >
          <ArrowLeft className="w-5 h-5" strokeWidth={2} />
        </button>

        <h2 className={`${styles.headerTitle} text-foreground truncate`}>
          {isEditing ? strings.scheduleEditTitle : strings.scheduleNewTitle}
        </h2>
      </div>

      {/* Time Pickers */}
      <div className="py-6 space-y-5 border-b border-[var(--color-border)]">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div className="space-y-2">
            <label
              htmlFor="blocker-schedule-start"
              className="block text-sm font-medium text-[var(--color-muted-foreground)]"
            >
              {strings.scheduleStartLabel}
            </label>
            <FocusForgeTimePicker
              id="blocker-schedule-start"
              value={startTime}
              disabled={disabled}
              clearable={false}
              ariaLabel={strings.scheduleStartLabel}
              onChange={(e: { value?: string; target?: { value?: string } }) => {
                const next = e?.value || e?.target?.value;
                if (next) setStartTime(next);
              }}
            />
          </div>

          <div className="space-y-2">
            <label
              htmlFor="blocker-schedule-end"
              className="block text-sm font-medium text-[var(--color-muted-foreground)]"
            >
              {strings.scheduleEndLabel}
            </label>
            <FocusForgeTimePicker
              id="blocker-schedule-end"
              value={endTime}
              disabled={disabled}
              clearable={false}
              ariaLabel={strings.scheduleEndLabel}
              onChange={(e: { value?: string; target?: { value?: string } }) => {
                const next = e?.value || e?.target?.value;
                if (next) setEndTime(next);
              }}
            />
          </div>
        </div>

        {crossesMidnight && (
          <p className={`text-sm text-[var(--color-muted-foreground)] ${styles.banglaBody}`}>
            {strings.scheduleCrossesMidnight}
          </p>
        )}
      </div>

      {/* Day Toggles (plain text chips: bold + underline when active, NOT boxed pills) */}
      <div className="py-6 border-b border-[var(--color-border)]">
        <div className="text-sm font-medium text-[var(--color-muted-foreground)] mb-3">
          {strings.scheduleDaysLabel}
        </div>

        <div className="flex flex-wrap items-center gap-2 sm:gap-3" role="group" aria-label={strings.scheduleDaysLabel}>
          {strings.dayShortNames.map((shortLabel, idx) => {
            const isSelected = days.includes(idx);
            return (
              <button
                key={idx}
                type="button"
                aria-pressed={isSelected}
                aria-label={strings.dayFullNames[idx]}
                disabled={disabled}
                onClick={() => toggleDay(idx)}
                className={`${styles.focusRing} min-h-[48px] min-w-[44px] px-2 text-[15px] transition-colors cursor-pointer disabled:opacity-45 ${
                  isSelected
                    ? "font-bold text-[var(--color-foreground)] underline decoration-2 underline-offset-8 decoration-[#223A5E] dark:decoration-[var(--color-accent)]"
                    : "font-normal text-[var(--color-muted-foreground)] hover:text-[var(--color-foreground)]"
                }`}
              >
                {shortLabel}
              </button>
            );
          })}
        </div>

        {dayError && (
          <p className="mt-2 text-sm text-[var(--color-danger)]">
            {strings.scheduleSelectDayError}
          </p>
        )}
      </div>

      {/* Enable Switch */}
      <div className="border-b border-[var(--color-border)]">
        <BlockerSwitch
          id="blocker-schedule-enabled"
          label={strings.scheduleEnabledLabel}
          checked={enabled}
          disabled={disabled}
          onChange={setEnabled}
        />
      </div>

      {/* Actions */}
      <div className="pt-8 space-y-3">
        <button
          type="button"
          disabled={disabled}
          onClick={handleSave}
          className={`${styles.focusRing} btn-primary w-full min-h-[48px] text-[15.5px] font-semibold cursor-pointer disabled:opacity-45`}
        >
          {strings.scheduleSaveButton}
        </button>

        {isEditing && initialSchedule && onDelete && (
          <button
            type="button"
            disabled={disabled}
            onClick={() => onDelete(initialSchedule.id)}
            className={`${styles.focusRing} w-full min-h-[48px] text-[15px] font-medium text-[var(--color-danger)] hover:underline cursor-pointer disabled:opacity-45`}
          >
            {strings.scheduleDeleteButton}
          </button>
        )}
      </div>
    </div>
  );
}
