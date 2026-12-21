"use client";

import React, { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import { Search, X } from "lucide-react";
import { findMatchRange } from "@/lib/search/searchMatch";
import styles from "./glass-search.module.css";

export interface GlassSearchSuggestion<T = unknown> {
  id: string;
  title: string;
  subtitle?: string;
  icon?: React.ReactNode;
  data: T;
}

export interface GlassSearchProps<T = unknown> {
  /** Controlled search query value */
  value: string;
  /** Called whenever the user types or clears the query */
  onChange: (value: string) => void;
  /** Input placeholder text */
  placeholder?: string;
  /** Optional Bangla mode for built-in labels */
  lang?: "en" | "bn";
  /** Accessible label for the search button / field */
  ariaLabel?: string;
  /**
   * Optional suggestion items (or async/sync provider) for the live glass dropdown.
   * When provided, at most `maxSuggestions` (default 6) rows appear beneath the field.
   */
  suggestions?: GlassSearchSuggestion<T>[];
  /** Called when the user taps a suggestion or presses Enter */
  onSelect?: (item: GlassSearchSuggestion<T>) => void;
  /** Optional custom width CSS expression when open (default ~360px on desktop) */
  openWidth?: string;
  /** When true, starts expanded (e.g. inside modal/sheet pickers) */
  defaultOpen?: boolean;
  /** When true, expands to full container width instead of anchored pill width */
  fullWidth?: boolean;
  /** Maximum number of visible suggestions before scrolling (default 6) */
  maxSuggestions?: number;
  /** Optional callback when open/closed state changes (to gently fade adjacent items) */
  onOpenChange?: (open: boolean) => void;
  /** Optional class name for the outer root */
  className?: string;
  /** Disable suggestions dropdown entirely (e.g., server-paginated admin table filters) */
  hideSuggestions?: boolean;
  /** Debounce delay in ms for live suggestions (default 120) */
  debounceMs?: number;
  /** Optional hint shown under "No results" */
  noResultsHint?: string;
}

/** Highlights the matched substring in stronger ink while leaving the rest softer. */
function HighlightedTitle({ title, query }: { title: string; query: string }) {
  const range = useMemo(() => findMatchRange(title, query), [title, query]);
  if (!range) return <>{title}</>;
  const before = title.slice(0, range.start);
  const match = title.slice(range.start, range.end);
  const after = title.slice(range.end);
  return (
    <>
      {before}
      <span className={styles.suggestionMatch}>{match}</span>
      {after}
    </>
  );
}

export default function GlassSearch<T = unknown>({
  value,
  onChange,
  placeholder,
  lang = "en",
  ariaLabel,
  suggestions,
  onSelect,
  openWidth,
  defaultOpen = false,
  fullWidth = false,
  maxSuggestions = 6,
  onOpenChange,
  className = "",
  hideSuggestions = false,
  debounceMs = 120,
  noResultsHint,
}: GlassSearchProps<T>) {
  const isBn = lang === "bn";
  const resolvedPlaceholder = placeholder ?? (isBn ? "খুঁজুন..." : "Search...");
  const resolvedAriaLabel = ariaLabel ?? (isBn ? "অনুসন্ধান" : "Search");
  const listId = useId();

  const [isOpen, setIsOpen] = useState(defaultOpen || Boolean(value));
  const [isClosing, setIsClosing] = useState(false);
  const [showSuggestions, setShowSuggestions] = useState(false);
  const [closingSuggestions, setClosingSuggestions] = useState(false);
  const [debouncedQuery, setDebouncedQuery] = useState(value);
  const [activeIndex, setActiveIndex] = useState(-1);

  const rootRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const closeTimerRef = useRef<number | null>(null);
  const suggestTimerRef = useRef<number | null>(null);
  const debounceTimerRef = useRef<number | null>(null);
  const historyPushedRef = useRef(false);

  const clearTimers = () => {
    if (closeTimerRef.current !== null) {
      window.clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
    if (suggestTimerRef.current !== null) {
      window.clearTimeout(suggestTimerRef.current);
      suggestTimerRef.current = null;
    }
    if (debounceTimerRef.current !== null) {
      window.clearTimeout(debounceTimerRef.current);
      debounceTimerRef.current = null;
    }
  };

  useEffect(() => {
    return () => clearTimers();
  }, []);

  // Debounce query for smooth offline local suggestions
  useEffect(() => {
    if (debounceTimerRef.current !== null) {
      window.clearTimeout(debounceTimerRef.current);
    }
    debounceTimerRef.current = window.setTimeout(() => {
      setDebouncedQuery(value);
      setActiveIndex(-1);
    }, debounceMs);
    return () => {
      if (debounceTimerRef.current !== null) {
        window.clearTimeout(debounceTimerRef.current);
      }
    };
  }, [value, debounceMs]);

  const visibleSuggestions = useMemo(() => {
    if (!suggestions || hideSuggestions) return [];
    return suggestions.slice(0, Math.max(1, maxSuggestions));
  }, [suggestions, hideSuggestions, maxSuggestions]);

  const shouldDisplayPanel =
    isOpen && !hideSuggestions && Boolean(debouncedQuery.trim()) && Array.isArray(suggestions);

  useEffect(() => {
    if (shouldDisplayPanel) {
      if (suggestTimerRef.current !== null) {
        window.clearTimeout(suggestTimerRef.current);
        suggestTimerRef.current = null;
      }
      setClosingSuggestions(false);
      setShowSuggestions(true);
    } else if (showSuggestions) {
      setClosingSuggestions(true);
      suggestTimerRef.current = window.setTimeout(() => {
        setShowSuggestions(false);
        setClosingSuggestions(false);
      }, 120);
    }
  }, [shouldDisplayPanel, showSuggestions]);

  const openSearch = useCallback(() => {
    if (closeTimerRef.current !== null) {
      window.clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
    setIsClosing(false);
    setIsOpen(true);
    onOpenChange?.(true);

    // Focus immediately inside user gesture so Android soft keyboard appears reliably
    requestAnimationFrame(() => {
      inputRef.current?.focus();
    });

    // Support Android hardware back gesture to close search cleanly
    if (!defaultOpen && !historyPushedRef.current && typeof window !== "undefined") {
      try {
        window.history.pushState({ ...(window.history.state || {}), __ffGlassSearch: listId }, "");
        historyPushedRef.current = true;
      } catch {
        // Ignore history restriction errors
      }
    }
  }, [defaultOpen, listId, onOpenChange]);

  const closeSearch = useCallback(
    (skipHistoryBack = false) => {
      if (defaultOpen) {
        inputRef.current?.blur();
        return;
      }
      if (!isOpen && !isClosing) return;

      inputRef.current?.blur();

      if (showSuggestions) {
        setClosingSuggestions(true);
      }

      setIsClosing(true);
      if (closeTimerRef.current !== null) {
        window.clearTimeout(closeTimerRef.current);
      }

      const startCollapseDelay = showSuggestions ? 80 : 0;
      closeTimerRef.current = window.setTimeout(() => {
        setShowSuggestions(false);
        setClosingSuggestions(false);
        setIsOpen(false);
        setIsClosing(false);
        setActiveIndex(-1);
        onOpenChange?.(false);

        if (historyPushedRef.current) {
          historyPushedRef.current = false;
          if (!skipHistoryBack && typeof window !== "undefined") {
            try {
              const st = window.history.state;
              if (st && st.__ffGlassSearch === listId) {
                window.history.back();
              }
            } catch {
              // Ignore history errors
            }
          }
        }
      }, startCollapseDelay + 240);
    },
    [defaultOpen, isOpen, isClosing, showSuggestions, onOpenChange, listId]
  );

  // Close on Android hardware back / browser back
  useEffect(() => {
    if (!isOpen || defaultOpen) return;
    const onPopState = () => {
      if (historyPushedRef.current) {
        historyPushedRef.current = false;
        closeSearch(true);
      }
    };
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, [isOpen, defaultOpen, closeSearch]);

  // Close on outside click/pointerdown
  useEffect(() => {
    if (!isOpen || defaultOpen) return;
    const handleOutside = (event: PointerEvent) => {
      if (rootRef.current && !rootRef.current.contains(event.target as Node)) {
        closeSearch();
      }
    };
    document.addEventListener("pointerdown", handleOutside);
    return () => document.removeEventListener("pointerdown", handleOutside);
  }, [isOpen, defaultOpen, closeSearch]);

  const handleClearOrClose = () => {
    if (value) {
      onChange("");
      setDebouncedQuery("");
      setActiveIndex(-1);
      inputRef.current?.focus();
    } else {
      closeSearch();
    }
  };

  const handleSelectItem = (item: GlassSearchSuggestion<T>) => {
    onSelect?.(item);
    onChange("");
    setDebouncedQuery("");
    closeSearch();
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Escape") {
      e.preventDefault();
      if (value) {
        onChange("");
      } else {
        closeSearch();
      }
      return;
    }

    if (e.key === "ArrowDown" && visibleSuggestions.length > 0) {
      e.preventDefault();
      setActiveIndex((prev) => (prev + 1) % visibleSuggestions.length);
      return;
    }

    if (e.key === "ArrowUp" && visibleSuggestions.length > 0) {
      e.preventDefault();
      setActiveIndex((prev) => (prev <= 0 ? visibleSuggestions.length - 1 : prev - 1));
      return;
    }

    if (e.key === "Enter" && visibleSuggestions.length > 0 && onSelect) {
      e.preventDefault();
      const target = activeIndex >= 0 ? visibleSuggestions[activeIndex] : visibleSuggestions[0];
      if (target) handleSelectItem(target);
    }
  };

  const rootStyle = openWidth
    ? ({ "--glass-search-open-width": openWidth } as React.CSSProperties)
    : undefined;

  const isExpandedVisual = isOpen && !isClosing;

  return (
    <div
      ref={rootRef}
      style={rootStyle}
      className={`${styles.root} ${isExpandedVisual ? styles.rootOpen : ""} ${
        fullWidth ? styles.rootFullWidth : ""
      } ${className}`}
    >
      <div
        className={`${styles.pill} ${isExpandedVisual ? styles.pillOpen : ""} ${
          isClosing ? styles.pillClosing : ""
        } ${fullWidth && isExpandedVisual ? styles.pillFullWidth : ""}`}
      >
        {/* Expanding text input + X button */}
        <div
          className={`${styles.inputArea} ${isExpandedVisual ? styles.inputAreaVisible : ""} ${
            isClosing ? styles.inputAreaClosing : ""
          }`}
        >
          <input
            ref={inputRef}
            type="search"
            role="combobox"
            aria-expanded={showSuggestions}
            aria-controls={showSuggestions ? listId : undefined}
            aria-autocomplete="list"
            aria-label={resolvedAriaLabel}
            autoComplete="off"
            autoCorrect="off"
            spellCheck={false}
            value={value}
            onChange={(e) => onChange(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder={resolvedPlaceholder}
            tabIndex={isExpandedVisual ? 0 : -1}
            className={styles.input}
          />
          {(value || !defaultOpen) && (
            <button
              type="button"
              onClick={handleClearOrClose}
              aria-label={
                value
                  ? isBn
                    ? "লেখা মুছুন"
                    : "Clear search"
                  : isBn
                  ? "অনুসন্ধান বন্ধ করুন"
                  : "Close search"
              }
              className={styles.clearBtn}
              tabIndex={isExpandedVisual ? 0 : -1}
            >
              <X className="w-4 h-4" strokeWidth={2.2} />
            </button>
          )}
        </div>

        {/* Single round magnifier button anchored on the right (one icon, one object) */}
        <button
          type="button"
          onClick={() => {
            if (!isExpandedVisual) {
              openSearch();
            } else if (visibleSuggestions.length > 0 && onSelect) {
              handleSelectItem(visibleSuggestions[0]);
            } else {
              inputRef.current?.focus();
            }
          }}
          aria-label={resolvedAriaLabel}
          className={styles.iconBtn}
        >
          <Search className="w-[18px] h-[18px]" strokeWidth={2.2} />
        </button>
      </div>

      {/* Screen-reader announcement for result count */}
      <span className="sr-only" aria-live="polite" aria-atomic="true">
        {shouldDisplayPanel
          ? visibleSuggestions.length === 0
            ? isBn
              ? "কোনো ফলাফল পাওয়া যায়নি"
              : "No results found"
            : isBn
            ? `${visibleSuggestions.length}টি ফলাফল পাওয়া গেছে`
            : `${visibleSuggestions.length} ${
                visibleSuggestions.length === 1 ? "result" : "results"
              } found`
          : ""}
      </span>

      {/* Live Glass Suggestions Panel */}
      {showSuggestions && (
        <div
          id={listId}
          role="listbox"
          className={`${styles.suggestions} ${closingSuggestions ? styles.suggestionsClosing : ""} ${
            fullWidth ? styles.suggestionsFullWidth : ""
          }`}
        >
          {visibleSuggestions.length === 0 ? (
            <div className={styles.emptyState}>
              <div className={styles.emptyTitle}>
                {isBn ? "কোনো ফলাফল পাওয়া যায়নি" : "No results"}
              </div>
              <div className={styles.emptyHint}>
                {noResultsHint ??
                  (isBn ? "অন্য কোনো শব্দ দিয়ে খুঁজে দেখুন" : "Try a different word or spelling")}
              </div>
            </div>
          ) : (
            visibleSuggestions.map((item, idx) => (
              <React.Fragment key={item.id}>
                {idx > 0 && <div className={styles.suggestionSeparator} aria-hidden="true" />}
                <button
                  type="button"
                  role="option"
                  aria-selected={idx === activeIndex}
                  onClick={() => handleSelectItem(item)}
                  className={`${styles.suggestionRow} ${
                    idx === activeIndex ? styles.suggestionRowActive : ""
                  }`}
                >
                  {item.icon && <span className={styles.suggestionIcon}>{item.icon}</span>}
                  <span className={styles.suggestionText}>
                    <span className={styles.suggestionTitle}>
                      <HighlightedTitle title={item.title} query={debouncedQuery} />
                    </span>
                    {item.subtitle && (
                      <span className={styles.suggestionSubtitle}>{item.subtitle}</span>
                    )}
                  </span>
                </button>
              </React.Fragment>
            ))
          )}
        </div>
      )}
    </div>
  );
}
