"use client";

import React from "react";
import { useUpdate } from "../../hooks/useUpdate";
import { useResolvedUpdateDarkTheme } from "./UpdatePopup";
import styles from "./update-popup.module.css";

interface UpdateNavButtonProps {
  /** Kept for caller compatibility; always renders the poised 40px circular icon button */
  compact?: boolean;
  className?: string;
}

export default function UpdateNavButton({ className = "" }: UpdateNavButtonProps) {
  const { shouldShowNavButton, manifest, reopenFromNavbar } = useUpdate();
  const isDark = useResolvedUpdateDarkTheme();

  if (!shouldShowNavButton || !manifest) {
    return null;
  }

  return (
    <span
      className={styles.themeScope}
      data-update-theme={isDark ? "dark" : "light"}
      style={{ display: "inline-flex" }}
    >
      <button
        type="button"
        onClick={reopenFromNavbar}
        aria-label="Update available"
        title={`Update available (v${manifest.version})`}
        className={`${styles.dashUpdateIconBtn} ${className}`}
      >
        <svg width="21" height="21" viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <path
            d="M12 5.2v9.6"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
          />
          <path
            d="M8.2 11.2L12 15l3.8-3.8"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <path
            d="M6.8 18.2h10.4"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            opacity="0.78"
          />
        </svg>
        <span className={styles.updateDotBadge} aria-hidden="true" />
      </button>
    </span>
  );
}
