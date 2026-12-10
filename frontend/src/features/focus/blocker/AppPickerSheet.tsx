"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Check, Search } from "lucide-react";
import { appBlocker } from "@/lib/native/appBlocker";
import { hapticImpact, hapticSelection } from "@/lib/native/haptics";
import { useTranslation } from "@/hooks/useTranslation";
import { BlockerSheet } from "./BlockerSheet";
import { formatNumberByLang, getBlockerStrings, getPresetCategoryLabel } from "./blockerStrings";
import { PRESET_CATEGORIES, type BlockerPresetCategory } from "./presets";
import type { InstalledAppInfo } from "./types";
import styles from "./blocker.module.css";

interface AppPickerSheetProps {
  isOpen: boolean;
  onClose: () => void;
  title?: string;
  showModeTabs?: boolean;
  initialTab?: "focus" | "always";
  focusApps: string[];
  alwaysApps?: string[];
  onSaveFocusApps: (packages: string[]) => void;
  onSaveAlwaysApps?: (packages: string[]) => void;
}

interface AppTileProps {
  app: InstalledAppInfo;
  selected: boolean;
  onToggle: (pkg: string) => void;
}

const ROW_HEIGHT_PX = 108;
const COLS = 4;
const EMPTY_PACKAGES: string[] = [];

const AppTile = React.memo(function AppTile({ app, selected, onToggle }: AppTileProps) {
  const [iconBase64, setIconBase64] = useState<string | null>(
    () => app.iconBase64 || appBlocker.getCachedIcon(app.packageName) || null
  );

  useEffect(() => {
    if (iconBase64) return;
    let cancelled = false;
    void appBlocker.getAppIcon(app.packageName).then((icon) => {
      if (!cancelled && icon) setIconBase64(icon);
    });
    return () => {
      cancelled = true;
    };
  }, [app.packageName, iconBase64]);

  const initial = (app.label || app.packageName).trim().charAt(0).toUpperCase() || "A";

  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={selected}
      onClick={() => {
        void hapticSelection();
        onToggle(app.packageName);
      }}
      className={`${styles.focusRing} relative flex flex-col items-center justify-start gap-1.5 p-2 rounded-2xl border min-h-[96px] text-center transition-colors duration-150 cursor-pointer ${
        selected
          ? "border-[var(--color-accent)] bg-[var(--color-accent)]/12"
          : "border-[var(--color-border)] bg-[var(--color-surface)] hover:bg-[var(--color-surface-hover)]"
      }`}
    >
      <span
        aria-hidden="true"
        className={`absolute top-1.5 right-1.5 w-5 h-5 rounded-full flex items-center justify-center border transition-colors ${
          selected
            ? "bg-[var(--color-accent)] border-[var(--color-accent)] text-white"
            : "border-[var(--color-border)] bg-[var(--color-bg-elevated)]"
        }`}
      >
        {selected && <Check className="w-3 h-3" strokeWidth={3} />}
      </span>

      {iconBase64 ? (
        <img
          src={`data:image/png;base64,${iconBase64}`}
          alt=""
          aria-hidden="true"
          className="w-11 h-11 rounded-xl object-cover mt-1 shrink-0"
        />
      ) : (
        <span
          aria-hidden="true"
          className="w-11 h-11 rounded-xl mt-1 shrink-0 flex items-center justify-center text-sm font-bold bg-black/5 dark:bg-white/10 text-[var(--color-muted-foreground)]"
        >
          {initial}
        </span>
      )}

      <span className="text-[11.5px] leading-tight font-medium text-[var(--color-foreground)] line-clamp-2 w-full break-words">
        {app.label}
      </span>
    </button>
  );
});

export function AppPickerSheet({
  isOpen,
  onClose,
  title,
  showModeTabs = false,
  initialTab = "focus",
  focusApps,
  alwaysApps = EMPTY_PACKAGES,
  onSaveFocusApps,
  onSaveAlwaysApps,
}: AppPickerSheetProps) {
  const { lang } = useTranslation();
  const bLang = lang === "bn" ? "bn" : "en";
  const S = getBlockerStrings(bLang);
  const resolvedTitle = title ?? S.pickerTitle;
  const [activeTab, setActiveTab] = useState<"focus" | "always">(initialTab);
  const [draftFocus, setDraftFocus] = useState<Set<string>>(() => new Set(focusApps));
  const [draftAlways, setDraftAlways] = useState<Set<string>>(() => new Set(alwaysApps));

  const [apps, setApps] = useState<InstalledAppInfo[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");

  // Virtualized scroll state
  const gridContainerRef = useRef<HTMLDivElement | null>(null);
  const wasOpenRef = useRef(false);
  const [scrollTop, setScrollTop] = useState(0);
  const [viewportHeight, setViewportHeight] = useState(420);

  useEffect(() => {
    const justOpened = isOpen && !wasOpenRef.current;
    wasOpenRef.current = isOpen;
    if (justOpened) {
      setActiveTab(initialTab);
      setDraftFocus(new Set(focusApps));
      setDraftAlways(new Set(alwaysApps));
      setSearchQuery("");
      setScrollTop(0);
      if (gridContainerRef.current) {
        gridContainerRef.current.scrollTop = 0;
      }
    }
  }, [isOpen, initialTab, focusApps, alwaysApps]);

  const loadApps = useCallback(async (forceRefresh = false) => {
    setLoading(true);
    setError(false);
    try {
      const list = await appBlocker.getInstalledApps({
        forceRefresh,
        includeIcons: false,
      });
      setApps(list);
    } catch {
      setError(true);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (isOpen) {
      void loadApps(false);
    }
  }, [isOpen, loadApps]);

  const activeSet = activeTab === "always" ? draftAlways : draftFocus;
  const setActiveSet = activeTab === "always" ? setDraftAlways : setDraftFocus;

  const togglePackage = useCallback(
    (pkg: string) => {
      setActiveSet((prev) => {
        const next = new Set(prev);
        if (next.has(pkg)) next.delete(pkg);
        else next.add(pkg);
        return next;
      });
    },
    [setActiveSet]
  );

  const matchesPreset = useCallback((app: InstalledAppInfo, preset: BlockerPresetCategory) => {
    return app.category === preset.id || preset.packages.has(app.packageName);
  }, []);

  const handlePresetTap = useCallback(
    (preset: BlockerPresetCategory) => {
      const matching = apps.filter((a) => matchesPreset(a, preset)).map((a) => a.packageName);
      if (matching.length === 0) return;
      void hapticImpact("light");
      setActiveSet((prev) => {
        const next = new Set(prev);
        const allAlreadySelected = matching.every((pkg) => next.has(pkg));
        if (allAlreadySelected) {
          for (const pkg of matching) next.delete(pkg);
        } else {
          for (const pkg of matching) next.add(pkg);
        }
        return next;
      });
    },
    [apps, matchesPreset, setActiveSet]
  );

  const orderedApps = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const filtered = q
      ? apps.filter(
          (a) =>
            a.label.toLowerCase().includes(q) ||
            a.packageName.toLowerCase().includes(q)
        )
      : apps;

    const selected: InstalledAppInfo[] = [];
    const unselected: InstalledAppInfo[] = [];
    for (const app of filtered) {
      if (activeSet.has(app.packageName)) selected.push(app);
      else unselected.push(app);
    }
    return [...selected, ...unselected];
  }, [apps, searchQuery, activeSet]);

  const rows = useMemo(() => {
    const chunked: InstalledAppInfo[][] = [];
    for (let i = 0; i < orderedApps.length; i += COLS) {
      chunked.push(orderedApps.slice(i, i + COLS));
    }
    return chunked;
  }, [orderedApps]);

  const totalHeight = rows.length > 0 ? Math.max(0, rows.length * ROW_HEIGHT_PX - 10) : 0;
  const startRow = Math.max(0, Math.floor(scrollTop / ROW_HEIGHT_PX) - 2);
  const visibleRowCount = Math.ceil(viewportHeight / ROW_HEIGHT_PX) + 5;
  const endRow = Math.min(rows.length, startRow + visibleRowCount);
  const visibleRows = rows.slice(startRow, endRow);

  const handleScroll = (e: React.UIEvent<HTMLDivElement>) => {
    const target = e.currentTarget;
    setScrollTop(target.scrollTop);
    if (target.clientHeight > 0 && target.clientHeight !== viewportHeight) {
      setViewportHeight(target.clientHeight);
    }
  };

  const handleSave = () => {
    void hapticImpact("medium");
    if (showModeTabs) {
      onSaveFocusApps(Array.from(draftFocus));
      onSaveAlwaysApps?.(Array.from(draftAlways));
    } else if (activeTab === "always" && onSaveAlwaysApps) {
      onSaveAlwaysApps(Array.from(draftAlways));
    } else {
      onSaveFocusApps(Array.from(draftFocus));
    }
    onClose();
  };

  return (
    <BlockerSheet
      isOpen={isOpen}
      onClose={onClose}
      title={resolvedTitle}
      subViewName="blocker-app-picker"
      maxWidth="sm:max-w-xl"
      headerExtra={
        <div className="space-y-3">
          {showModeTabs && (
            <div className="grid grid-cols-2 gap-1.5 p-1 rounded-xl bg-[var(--color-surface)] border border-[var(--color-border)]">
              {(["focus", "always"] as const).map((tab) => {
                const isActive = activeTab === tab;
                const count = tab === "focus" ? draftFocus.size : draftAlways.size;
                const label =
                  tab === "focus"
                    ? S.pickerTabFocus
                    : S.pickerTabAlways;
                return (
                  <button
                    key={tab}
                    type="button"
                    onClick={() => setActiveTab(tab)}
                    className={`${styles.focusRing} min-h-[44px] px-3 rounded-lg text-xs sm:text-sm font-semibold transition-colors cursor-pointer ${
                      isActive
                        ? "bg-[#223A5E] dark:bg-[var(--color-accent)] text-white"
                        : "text-[var(--color-muted-foreground)] hover:text-[var(--color-foreground)]"
                    }`}
                  >
                    {label} ({formatNumberByLang(count, bLang)})
                  </button>
                );
              })}
            </div>
          )}

          {/* Instant Search */}
          <div className="relative flex items-center">
            <Search className="w-4 h-4 text-[var(--color-muted-foreground)] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none shrink-0" />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => {
                setSearchQuery(e.target.value);
                setScrollTop(0);
                if (gridContainerRef.current) gridContainerRef.current.scrollTop = 0;
              }}
              placeholder={S.pickerSearchPlaceholder}
              style={{ paddingLeft: "2.5rem", paddingRight: "1rem" }}
              className={`${styles.focusRing} w-full min-h-[48px] rounded-xl bg-[var(--color-surface)] border border-[var(--color-border)] text-sm text-[var(--color-foreground)] placeholder:text-[var(--color-muted-foreground)]`}
            />
          </div>

          {/* One-Tap Category Preset Chips */}
          <div className="flex flex-wrap gap-2">
            {PRESET_CATEGORIES.map((preset) => {
              const matching = apps.filter((a) => matchesPreset(a, preset));
              const allSelected =
                matching.length > 0 && matching.every((a) => activeSet.has(a.packageName));
              return (
                <button
                  key={preset.id}
                  type="button"
                  disabled={loading || matching.length === 0}
                  onClick={() => handlePresetTap(preset)}
                  className={`${styles.focusRing} min-h-[40px] px-3 py-1.5 rounded-full text-xs font-semibold border transition-colors cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed ${
                    allSelected
                      ? "bg-[#223A5E] border-[#223A5E] text-white dark:bg-[var(--color-accent)] dark:border-[var(--color-accent)]"
                      : "bg-[var(--color-surface)] border-[var(--color-border)] text-[var(--color-foreground)] hover:bg-[var(--color-surface-hover)]"
                  }`}
                >
                  {getPresetCategoryLabel(preset.id, bLang)}
                  {matching.length > 0 && ` (${formatNumberByLang(matching.length, bLang)})`}
                </button>
              );
            })}
          </div>
        </div>
      }
      footer={
        <button
          type="button"
          onClick={handleSave}
          className={`${styles.focusRing} btn-primary w-full min-h-[50px] rounded-xl text-[15px] font-bold cursor-pointer`}
        >
          {S.pickerSavePrefix} ({formatNumberByLang(activeSet.size, bLang)})
        </button>
      }
    >
      {loading && (
        <div className="grid grid-cols-4 gap-2.5">
          {Array.from({ length: 12 }).map((_, i) => (
            <div
              key={i}
              className="h-24 rounded-2xl border border-[var(--color-border)] bg-[var(--color-surface)] animate-pulse"
            />
          ))}
        </div>
      )}

      {!loading && error && (
        <div className="py-10 flex flex-col items-center text-center gap-3">
          <img
            src="/assets/orb_sad.webp"
            alt="Glory"
            className="w-16 h-16 object-contain opacity-85"
          />
          <p className={`text-sm text-[var(--color-muted-foreground)] ${styles.banglaBody}`}>
            {S.pickerError}
          </p>
          <button
            type="button"
            onClick={() => void loadApps(true)}
            className={`${styles.focusRing} btn-primary min-h-[48px] px-5 rounded-xl text-sm font-semibold cursor-pointer`}
          >
            {S.pickerRetry}
          </button>
        </div>
      )}

      {!loading && !error && apps.length === 0 && (
        <div className="py-10 flex flex-col items-center text-center gap-3">
          <img
            src="/assets/orb_sad.webp"
            alt="Glory"
            className="w-16 h-16 object-contain opacity-85"
          />
          <p className={`text-sm text-[var(--color-muted-foreground)] ${styles.banglaBody}`}>
            {S.pickerEmpty}
          </p>
        </div>
      )}

      {!loading && !error && apps.length > 0 && orderedApps.length === 0 && (
        <p className={`py-10 text-center text-sm text-[var(--color-muted-foreground)] ${styles.banglaBody}`}>
          {S.pickerNoMatch}
        </p>
      )}

      {!loading && !error && orderedApps.length > 0 && (
        <div
          ref={gridContainerRef}
          onScroll={handleScroll}
          className="max-h-[48dvh] overflow-y-auto pr-0.5"
        >
          <div style={{ height: totalHeight, position: "relative" }}>
            <div
              style={{
                position: "absolute",
                top: startRow * ROW_HEIGHT_PX,
                left: 0,
                right: 0,
              }}
              className="space-y-2.5"
            >
              {visibleRows.map((row, rowOffset) => (
                <div key={startRow + rowOffset} className="grid grid-cols-4 gap-2.5">
                  {row.map((app) => (
                    <AppTile
                      key={app.packageName}
                      app={app}
                      selected={activeSet.has(app.packageName)}
                      onToggle={togglePackage}
                    />
                  ))}
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </BlockerSheet>
  );
}
