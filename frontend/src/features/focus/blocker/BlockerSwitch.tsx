"use client";

import React from "react";
import { hapticSelection } from "@/lib/native/haptics";
import styles from "./blocker.module.css";

interface BlockerSwitchProps {
  id?: string;
  label: string;
  description?: string;
  checked: boolean;
  disabled?: boolean;
  onChange: (next: boolean) => void;
}

export function BlockerSwitch({
  id,
  label,
  description,
  checked,
  disabled = false,
  onChange,
}: BlockerSwitchProps) {
  const labelId = id ? `${id}-label` : undefined;
  const descId = id && description ? `${id}-desc` : undefined;

  return (
    <div
      className={`flex items-center justify-between gap-4 py-2 min-h-[48px] ${
        disabled ? "opacity-50" : ""
      }`}
    >
      <div className="min-w-0 flex-1">
        <div
          id={labelId}
          className={`text-[15px] font-medium text-[var(--color-foreground)] ${styles.banglaBody}`}
        >
          {label}
        </div>
        {description && (
          <p
            id={descId}
            className={`mt-0.5 text-xs sm:text-[13px] text-[var(--color-muted-foreground)] ${styles.banglaBody}`}
          >
            {description}
          </p>
        )}
      </div>

      <button
        id={id}
        type="button"
        role="switch"
        aria-checked={checked}
        aria-labelledby={labelId}
        aria-describedby={descId}
        aria-label={labelId ? undefined : label}
        disabled={disabled}
        onClick={() => {
          if (disabled) return;
          void hapticSelection();
          onChange(!checked);
        }}
        className={`${styles.focusRing} relative inline-flex h-7 w-12 shrink-0 items-center rounded-full border transition-colors duration-150 ${
          disabled ? "cursor-not-allowed" : "cursor-pointer"
        } ${
          checked
            ? "bg-[#223A5E] border-[#223A5E] dark:bg-[var(--color-accent)] dark:border-[var(--color-accent)]"
            : "bg-black/5 dark:bg-white/5 border-[var(--color-border)]"
        }`}
      >
        <span
          aria-hidden="true"
          className={`inline-block h-5 w-5 rounded-full transition-transform duration-150 ${
            checked
              ? "translate-x-6 bg-white"
              : "translate-x-1 bg-[var(--color-muted-foreground)]"
          }`}
        />
      </button>
    </div>
  );
}
