"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ArrowLeft } from "lucide-react";
import { appBlocker } from "@/lib/native/appBlocker";
import { SOCIAL_PRESET_PACKAGE_SET } from "./presets";
import { formatAppCount, getBlockerStrings } from "./blockerStrings";
import type { BlockerLang, InstalledAppInfo } from "./types";
import styles from "./blocker.module.css";

interface AppPickerProps {
  lang: BlockerLang;
  isAndroidSupported: boolean;
  selectedPackages: string[];
  onSave: (packages: string[]) => void;
  onBack: () => void;
}

interface LazyAppRowProps {
  app: InstalledAppInfo;
  selected: boolean;
  disabled: boolean;
  onToggle: (packageName: string) => void;
}

function LazyAppRow({ app, selected, disabled, onToggle }: LazyAppRowProps) {
  const rowRef = useRef<HTMLButtonElement | null>(null);
  const [iconBase64, setIconBase64] = useState<string | null>(app.iconBase64 ?? null);
  const requestedRef = useRef(false);

  useEffect(() => {
    if (iconBase64 || requestedRef.current) return;
    const node = rowRef.current;
    if (!node || typeof IntersectionObserver === "undefined") return;

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting) && !requestedRef.current) {
          requestedRef.current = true;
          observer.disconnect();
          void appBlocker.getAppIcon(app.packageName).then((icon) => {
            if (icon) setIconBase64(icon);
          });
        }
      },
      { rootMargin: "120px" }
    );

    observer.observe(node);
    return () => observer.disconnect();
  }, [app.packageName, iconBase64]);

  const initial = (app.label || app.packageName).trim().charAt(0).toUpperCase() || "A";

  return (
    <button
      ref={rowRef}
      type="button"
      role="checkbox"
      aria-checked={selected}
      disabled={disabled}
      onClick={() => onToggle(app.packageName)}
      className={`${styles.focusRing} w-full flex items-center justify-between gap-3.5 py-3 px-1 min-h-[54px] text-left transition-opacity duration-150 ${
        disabled ? "opacity-50 cursor-not-allowed" : "cursor-pointer"
      }`}
    >
      <div className="flex items-center gap-3.5 min-w-0 flex-1">
        {iconBase64 ? (
          <img
            src={`data:image/png;base64,${iconBase64}`}
            alt=""
            aria-hidden="true"
            className="w-9 h-9 rounded-lg shrink-0 object-cover"
          />
        ) : (
          <span
            aria-hidden="true"
            className="w-9 h-9 rounded-lg shrink-0 flex items-center justify-center text-sm font-semibold bg-[var(--color-surface)] border border-[var(--color-border)] text-[var(--color-muted-foreground)]"
          >
            {initial}
          </span>
        )}
        <span
          className={`text-[15.5px] font-medium truncate text-[var(--color-foreground)] ${styles.banglaBody}`}
        >
          {app.label}
        </span>
      </div>

      {/* Plain filled/empty circle selection state (no extra decoration) */}
      <span
        aria-hidden="true"
        className={`w-5 h-5 rounded-full shrink-0 border flex items-center justify-center transition-colors duration-150 ${
          selected
            ? "bg-[#223A5E] border-[#223A5E] dark:bg-[var(--color-accent)] dark:border-[var(--color-accent)]"
            : "border-[var(--color-border)] bg-transparent"
        }`}
      >
        {selected && <span className="w-2 h-2 rounded-full bg-white" />}
      </span>
    </button>
  );
}

export function AppPicker({
  lang,
  isAndroidSupported,
  selectedPackages,
  onSave,
  onBack,
}: AppPickerProps) {
  const strings = getBlockerStrings(lang);

  const [draftSelection, setDraftSelection] = useState<Set<string>>(
    () => new Set(selectedPackages)
  );
  const [apps, setApps] = useState<InstalledAppInfo[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");

  const loadApps = useCallback(
    async (forceRefresh = false) => {
      if (!isAndroidSupported) {
        setApps([]);
        setLoading(false);
        setError(false);
        return;
      }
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
    },
    [isAndroidSupported]
  );

  useEffect(() => {
    void loadApps(false);
  }, [loadApps]);

  const { recommendedApps, otherApps } = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const locale = lang === "bn" ? "bn" : "en";
    const filtered = q
      ? apps.filter(
          (a) =>
            a.label.toLowerCase().includes(q) ||
            a.packageName.toLowerCase().includes(q)
        )
      : apps;

    const rec: InstalledAppInfo[] = [];
    const rest: InstalledAppInfo[] = [];
    for (const app of filtered) {
      if (SOCIAL_PRESET_PACKAGE_SET.has(app.packageName)) {
        rec.push(app);
      } else {
        rest.push(app);
      }
    }

    const sortByLocale = (a: InstalledAppInfo, b: InstalledAppInfo) =>
      a.label.localeCompare(b.label, locale, { sensitivity: "base" });

    rec.sort(sortByLocale);
    rest.sort(sortByLocale);
    return { recommendedApps: rec, otherApps: rest };
  }, [apps, searchQuery, lang]);

  const togglePackage = useCallback((pkg: string) => {
    setDraftSelection((prev) => {
      const next = new Set(prev);
      if (next.has(pkg)) {
        next.delete(pkg);
      } else {
        next.add(pkg);
      }
      return next;
    });
  }, []);

  const handleSelectPresets = useCallback(() => {
    setDraftSelection((prev) => {
      const next = new Set(prev);
      for (const app of apps) {
        if (SOCIAL_PRESET_PACKAGE_SET.has(app.packageName)) {
          next.add(app.packageName);
        }
      }
      return next;
    });
  }, [apps]);

  const handleSelectAll = useCallback(() => {
    const targets = [...recommendedApps, ...otherApps];
    setDraftSelection((prev) => {
      const next = new Set(prev);
      for (const app of targets) {
        next.add(app.packageName);
      }
      return next;
    });
  }, [recommendedApps, otherApps]);

  const handleClearAll = useCallback(() => {
    setDraftSelection(new Set());
  }, []);

  const handleDone = () => {
    onSave(Array.from(draftSelection));
    onBack();
  };

  return (
    <div className={`${styles.fadeIn} w-full pb-14`}>
      {/* Top Bar */}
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
            <h2 className={`${styles.headerTitle} text-foreground truncate`}>
              {strings.pickerTitle}
            </h2>
            <p className="text-xs sm:text-sm text-muted-foreground mt-0.5">
              {formatAppCount(draftSelection.size, lang)}
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={handleDone}
          className={`${styles.focusRing} btn-primary min-h-[44px] px-4 text-sm font-semibold cursor-pointer shrink-0`}
        >
          {strings.pickerDone}
        </button>
      </div>

      {/* Web-only calm notice */}
      {!isAndroidSupported && (
        <p
          className={`mt-5 text-[15px] text-[var(--color-muted-foreground)] ${styles.banglaBody}`}
        >
          {strings.webOnlyNotice}
        </p>
      )}

      {/* Sticky Search & Bulk Actions */}
      <div className="sticky top-0 z-10 bg-[var(--color-background)] pt-4 pb-3 border-b border-[var(--color-border)]">
        <label htmlFor="blocker-app-search" className="sr-only">
          {strings.pickerSearchPlaceholder}
        </label>
        <input
          id="blocker-app-search"
          type="search"
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
          disabled={!isAndroidSupported}
          placeholder={strings.pickerSearchPlaceholder}
          className={`${styles.focusRing} w-full min-h-[48px] px-3.5 py-2.5 rounded-xl bg-[var(--color-surface)] border border-[var(--color-border)] text-[15px] text-[var(--color-foreground)] placeholder:text-[var(--color-muted-foreground)] disabled:opacity-50`}
        />

        <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
          <button
            type="button"
            disabled={!isAndroidSupported || loading || apps.length === 0}
            onClick={handleSelectPresets}
            className={`${styles.focusRing} min-h-[48px] px-1 text-left text-[15px] font-semibold text-[#223A5E] dark:text-[var(--color-accent)] hover:underline disabled:opacity-45 cursor-pointer disabled:cursor-not-allowed`}
          >
            {strings.pickerPresetButton}
          </button>

          <div className="flex items-center gap-4">
            <button
              type="button"
              disabled={!isAndroidSupported || loading || apps.length === 0}
              onClick={handleSelectAll}
              className={`${styles.focusRing} min-h-[48px] px-1 text-sm font-medium text-[var(--color-foreground)] hover:underline disabled:opacity-45 cursor-pointer disabled:cursor-not-allowed`}
            >
              {strings.pickerSelectAll}
            </button>
            <button
              type="button"
              disabled={!isAndroidSupported || draftSelection.size === 0}
              onClick={handleClearAll}
              className={`${styles.focusRing} min-h-[48px] px-1 text-sm font-medium text-[var(--color-muted-foreground)] hover:text-[var(--color-foreground)] hover:underline disabled:opacity-45 cursor-pointer disabled:cursor-not-allowed`}
            >
              {strings.pickerClearAll}
            </button>
          </div>
        </div>
      </div>

      {/* App List States */}
      {loading && (
        <p className={`py-10 text-center text-[15px] text-[var(--color-muted-foreground)] ${styles.banglaBody}`}>
          {strings.pickerLoading}
        </p>
      )}

      {!loading && error && (
        <div className="py-10 text-center space-y-4">
          <p className={`text-[15px] text-[var(--color-muted-foreground)] ${styles.banglaBody}`}>
            {strings.pickerError}
          </p>
          <button
            type="button"
            onClick={() => void loadApps(true)}
            className={`${styles.focusRing} btn-primary min-h-[48px] px-5 text-sm font-semibold cursor-pointer`}
          >
            {strings.pickerRetry}
          </button>
        </div>
      )}

      {!loading && !error && isAndroidSupported && apps.length === 0 && (
        <p className={`py-10 text-center text-[15px] text-[var(--color-muted-foreground)] ${styles.banglaBody}`}>
          {strings.pickerEmpty}
        </p>
      )}

      {!loading &&
        !error &&
        apps.length > 0 &&
        recommendedApps.length === 0 &&
        otherApps.length === 0 && (
          <p className={`py-10 text-center text-[15px] text-[var(--color-muted-foreground)] ${styles.banglaBody}`}>
            {strings.pickerNoSearchResults}
          </p>
        )}

      {!loading && !error && (recommendedApps.length > 0 || otherApps.length > 0) && (
        <div className="pt-2">
          {recommendedApps.length > 0 && (
            <section aria-label={strings.pickerRecommendedSection}>
              <h3 className="pt-4 pb-2 text-xs font-semibold uppercase tracking-wider text-[var(--color-muted-foreground)]">
                {strings.pickerRecommendedSection}
              </h3>
              <div className="divide-y divide-[var(--color-border)]">
                {recommendedApps.map((app) => (
                  <LazyAppRow
                    key={app.packageName}
                    app={app}
                    selected={draftSelection.has(app.packageName)}
                    disabled={!isAndroidSupported}
                    onToggle={togglePackage}
                  />
                ))}
              </div>
            </section>
          )}

          {otherApps.length > 0 && (
            <section aria-label={strings.pickerAllAppsSection}>
              <h3 className="pt-6 pb-2 text-xs font-semibold uppercase tracking-wider text-[var(--color-muted-foreground)]">
                {strings.pickerAllAppsSection}
              </h3>
              <div className="divide-y divide-[var(--color-border)]">
                {otherApps.map((app) => (
                  <LazyAppRow
                    key={app.packageName}
                    app={app}
                    selected={draftSelection.has(app.packageName)}
                    disabled={!isAndroidSupported}
                    onToggle={togglePackage}
                  />
                ))}
              </div>
            </section>
          )}
        </div>
      )}
    </div>
  );
}
