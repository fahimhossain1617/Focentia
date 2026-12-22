"use client";

import React, { useState } from "react";
import { Plus } from "lucide-react";
import GlassSearch, { type GlassSearchSuggestion } from "./GlassSearch";
import styles from "./action-search-row.module.css";

export interface ActionSearchRowProps<T = unknown> {
  /** Primary creation button label (e.g. "New Note", "New Diary", "New document") */
  actionLabel: string;
  /** Primary creation button handler */
  onAction: () => void;
  /** Optional custom icon for the primary action button (defaults to Plus) */
  actionIcon?: React.ReactNode;
  /** Controlled search query */
  searchValue: string;
  /** Search change handler */
  onSearchChange: (value: string) => void;
  /** Search input placeholder */
  searchPlaceholder?: string;
  /** Search aria-label */
  searchAriaLabel?: string;
  /** Active app language */
  lang?: "en" | "bn";
  /** Live GlassSearch suggestions */
  suggestions?: GlassSearchSuggestion<T>[];
  /** Called when a suggestion is selected */
  onSelectSuggestion?: (item: GlassSearchSuggestion<T>) => void;
  /** Optional secondary trailing button (kept immediately after search when closed) */
  trailingSlot?: React.ReactNode;
  /** Optional className on the row wrapper */
  className?: string;
}

/**
 * Shared left-aligned "New / Add" button + single-pill GlassSearch row.
 * - Button sits flush on the left, followed immediately by the round search icon.
 * - Tapping search smoothly hides the button and expands the search pill left-to-right
 *   without clipping or horizontal overflow.
 */
export default function ActionSearchRow<T = unknown>({
  actionLabel,
  onAction,
  actionIcon,
  searchValue,
  onSearchChange,
  searchPlaceholder,
  searchAriaLabel,
  lang = "en",
  suggestions,
  onSelectSuggestion,
  trailingSlot,
  className = "",
}: ActionSearchRowProps<T>) {
  const [isSearchOpen, setIsSearchOpen] = useState(Boolean(searchValue));

  return (
    <div className={`${styles.row} ${className}`}>
      <div
        className={`${styles.actionSlot} ${isSearchOpen ? styles.actionSlotHidden : ""}`}
        aria-hidden={isSearchOpen}
      >
        <button
          type="button"
          onClick={onAction}
          tabIndex={isSearchOpen ? -1 : 0}
          className={styles.actionBtn}
        >
          {actionIcon ?? <Plus className="w-4 h-4 shrink-0" strokeWidth={2.4} />}
          <span>{actionLabel}</span>
        </button>
      </div>

      <div className={`${styles.searchSlot} ${isSearchOpen ? styles.searchSlotOpen : ""}`}>
        <GlassSearch
          value={searchValue}
          onChange={onSearchChange}
          placeholder={searchPlaceholder}
          ariaLabel={searchAriaLabel}
          lang={lang}
          suggestions={suggestions}
          onSelect={onSelectSuggestion}
          expandDirection="right"
          openWidth="min(380px, 100%)"
          onOpenChange={setIsSearchOpen}
        />
      </div>

      {trailingSlot && (
        <div
          className={`${styles.trailingSlot} ${isSearchOpen ? styles.trailingSlotHidden : ""}`}
          aria-hidden={isSearchOpen}
        >
          {trailingSlot}
        </div>
      )}
    </div>
  );
}
