"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import { Bell, Check, CloudSun, ExternalLink, Layers, ShieldAlert } from "lucide-react";
import { useAppContext } from "@/context/AppContext";
import { hapticImpact, hapticSelection } from "@/lib/native/haptics";
import {
  isAndroidNotchSupported,
  notchBridge,
  readLiveAccentHex,
  resolveEffectiveThemeMode,
  resolveNotchAppearanceTheme,
  sanitizeNotchConfig,
} from "./notchBridge";
import { NotchPreviewCard } from "./NotchPreviewCard";
import { getNotchStrings } from "./notchStrings";
import {
  createDefaultNotchConfig,
  NOTCH_MAX_SIZE_DP,
  NOTCH_MIN_SIZE_DP,
  type NotchAppearanceMode,
  type NotchConfig,
  type NotchPermissionStatus,
  type NotchPlacementMode,
} from "./types";
import {
  clearCachedWebWeather,
  CURATED_CITIES,
  fetchWebWeather,
  geocodeCityName,
} from "./weatherClient";

function NotchSwitch({
  checked,
  ariaLabel,
  onChange,
}: {
  checked: boolean;
  ariaLabel: string;
  onChange: (next: boolean) => void;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={ariaLabel}
      onClick={() => {
        void hapticSelection();
        onChange(!checked);
      }}
      className={`relative inline-flex h-7 w-12 shrink-0 items-center rounded-full border-2 transition-colors duration-200 focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-accent)] cursor-pointer ${
        checked
          ? "bg-[#223A5E] border-[#223A5E] dark:bg-blue-600 dark:border-blue-600"
          : "bg-slate-300 border-slate-300 dark:bg-slate-700 dark:border-slate-600"
      }`}
    >
      <span
        aria-hidden="true"
        className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow-sm transition-transform duration-200 ${
          checked ? "translate-x-5" : "translate-x-0.5"
        }`}
      />
    </button>
  );
}

export default function NotchSettingsPage() {
  const { state, showToast } = useAppContext();
  const isBn = state.lang === "bn";
  const S = getNotchStrings(state.lang);
  const isAndroid = isAndroidNotchSupported();
  const resolvedTheme = resolveEffectiveThemeMode(state.theme?.mode);

  const [config, setConfig] = useState<NotchConfig>(() => ({
    ...createDefaultNotchConfig(),
    language: isBn ? "bn" : "en",
    accentHex: readLiveAccentHex(state.theme?.mode),
    themeMode: resolvedTheme,
  }));
  const [perms, setPerms] = useState<NotchPermissionStatus>({
    overlay: false,
    notifications: false,
  });
  const [isLoaded, setIsLoaded] = useState(false);
  const [previewing, setPreviewing] = useState(false);

  // Weather city Save -> Lock -> Change flow
  const [cityInput, setCityInput] = useState("");
  const [cityLocked, setCityLocked] = useState(false);
  const [citySaving, setCitySaving] = useState(false);
  const [cityStatus, setCityStatus] = useState<"idle" | "saved" | "error">("idle");

  // Coalesce rapid slider drags so native setConfig updates in-place cleanly without thrashing
  const pendingCommitTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const latestConfigRef = useRef<NotchConfig>(config);
  latestConfigRef.current = config;

  const refreshState = useCallback(async () => {
    const [cfg, p] = await Promise.all([
      notchBridge.getConfig(),
      isAndroid
        ? notchBridge.getPermissions()
        : Promise.resolve({ overlay: true, notifications: true }),
    ]);
    const nextCfg = sanitizeNotchConfig({
      ...cfg,
      ...(isAndroid ? { placementMode: "side" } : {}),
      language: isBn ? "bn" : "en",
      accentHex: readLiveAccentHex(state.theme?.mode),
      themeMode: resolveEffectiveThemeMode(state.theme?.mode),
    });
    setConfig(nextCfg);
    setCityInput(nextCfg.weatherCity || "");
    setCityLocked(Boolean(nextCfg.weatherCity));
    setPerms(p);
    setIsLoaded(true);
  }, [isAndroid, isBn, state.theme?.mode]);

  useEffect(() => {
    void refreshState();

    const onVisibility = () => {
      if (document.visibilityState === "visible" && !pendingCommitTimerRef.current) {
        void refreshState();
      }
    };
    window.addEventListener("focus", onVisibility);
    document.addEventListener("visibilitychange", onVisibility);
    const permPromise = isAndroid
      ? notchBridge.addPermissionListener((next) => setPerms(next))
      : Promise.resolve(null);

    return () => {
      window.removeEventListener("focus", onVisibility);
      document.removeEventListener("visibilitychange", onVisibility);
      void permPromise.then((h) => h?.remove());
      if (pendingCommitTimerRef.current) {
        clearTimeout(pendingCommitTimerRef.current);
        pendingCommitTimerRef.current = null;
      }
    };
  }, [isAndroid, refreshState]);

  const commitConfig = useCallback(
    async (next: NotchConfig, { debounceMs = 0 }: { debounceMs?: number } = {}) => {
      const withTokens = sanitizeNotchConfig({
        ...next,
        ...(isAndroid ? { placementMode: "side" } : {}),
        language: isBn ? "bn" : "en",
        accentHex: readLiveAccentHex(state.theme?.mode),
        themeMode: resolveEffectiveThemeMode(state.theme?.mode),
      });
      setConfig(withTokens);
      latestConfigRef.current = withTokens;

      if (pendingCommitTimerRef.current) {
        clearTimeout(pendingCommitTimerRef.current);
        pendingCommitTimerRef.current = null;
      }
      if (debounceMs > 0) {
        pendingCommitTimerRef.current = setTimeout(() => {
          pendingCommitTimerRef.current = null;
          void notchBridge.setConfig(latestConfigRef.current);
        }, debounceMs);
      } else {
        await notchBridge.setConfig(withTokens);
      }
    },
    [isBn, state.theme?.mode]
  );

  const handleToggleEnabled = async (next: boolean) => {
    if (isAndroid && next && !perms.overlay) {
      showToast(S.needOverlayToast, "info");
      await notchBridge.openOverlaySettings();
      return;
    }
    await commitConfig({ ...config, enabled: next });
  };

  const handlePreview = async () => {
    void hapticImpact("light");
    if (isAndroid && !perms.overlay) {
      showToast(S.needOverlayToast, "info");
      await notchBridge.openOverlaySettings();
      return;
    }
    setPreviewing(true);
    await notchBridge.previewNotch(3500);
    setTimeout(() => setPreviewing(false), 3500);
  };

  const handleSaveCity = async (rawName: string, presetLat?: number, presetLon?: number) => {
    const trimmed = rawName.trim();
    if (!trimmed) {
      setCityStatus("error");
      return;
    }
    setCitySaving(true);
    setCityStatus("idle");

    let resolvedName = trimmed;
    let lat = presetLat;
    let lon = presetLon;

    if (typeof lat !== "number" || typeof lon !== "number") {
      const geo = await geocodeCityName(trimmed);
      if (!geo) {
        setCitySaving(false);
        setCityStatus("error");
        return;
      }
      resolvedName = geo.name;
      lat = geo.lat;
      lon = geo.lon;
    }

    clearCachedWebWeather();
    await commitConfig({
      ...config,
      weatherCity: resolvedName,
      weatherLat: lat,
      weatherLon: lon,
    });
    if (!isAndroid) {
      void fetchWebWeather(resolvedName, lat, lon);
    }
    setCityInput(resolvedName);
    setCityLocked(true);
    setCitySaving(false);
    setCityStatus("saved");
  };

  const accent = readLiveAccentHex(state.theme?.mode);
  const effectiveNotchTheme = resolveNotchAppearanceTheme(
    config.appearanceMode,
    state.theme?.mode
  );
  const isDarkPreview = effectiveNotchTheme === "dark";

  return (
    <div className="space-y-5 pb-10">
      {/* Page Header */}
      <div>
        <h1 className="text-2xl font-bold text-[var(--color-text-primary)] tracking-tight">
          {S.pageTitle}
        </h1>
        <p className="text-sm text-[var(--color-text-secondary)] mt-1">
          {isAndroid ? S.pageDesc : S.pcPageDesc}
        </p>
      </div>

      {/* 1. Enable Notch (the ONLY toggle on the page) */}
      <div className="p-4 rounded-2xl bg-[var(--color-surface)] border border-[var(--color-border-subtle)] flex items-center justify-between gap-4">
        <div className="min-w-0">
          <p className="text-base font-semibold text-[var(--color-text-primary)]">
            {S.enableTitle}
          </p>
          <p className="text-xs text-[var(--color-text-secondary)] mt-0.5">
            {isAndroid ? S.enableDesc : S.pcEnableDesc}
          </p>
        </div>
        <NotchSwitch
          checked={config.enabled}
          ariaLabel={S.enableTitle}
          onChange={(v) => void handleToggleEnabled(v)}
        />
      </div>

      {/* 2. Permissions (Android only, directly under Enable Notch) */}
      {isAndroid && (
        <section className="p-4 rounded-2xl bg-[var(--color-surface)] border border-[var(--color-border-subtle)] space-y-3">
          <h2 className="text-xs font-semibold uppercase tracking-wider text-[var(--color-text-muted)]">
            {S.permissionsTitle}
          </h2>

          <div className="space-y-3">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-start gap-3 min-w-0">
                <Layers className="w-5 h-5 mt-0.5 text-[var(--color-text-secondary)] shrink-0" />
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-semibold text-[var(--color-text-primary)]">
                      {S.permOverlayTitle}
                    </span>
                    <span className="text-[11px] font-medium px-2 py-0.5 rounded-full bg-blue-500/12 text-blue-600 dark:text-blue-400">
                      {S.requiredBadge}
                    </span>
                  </div>
                  <p className="text-xs text-[var(--color-text-secondary)] mt-0.5">
                    {S.permOverlayDesc}
                  </p>
                </div>
              </div>
              {perms.overlay ? (
                <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-semibold bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 shrink-0">
                  <Check size={14} />
                  {S.grantedBadge}
                </span>
              ) : (
                <button
                  type="button"
                  onClick={() => void notchBridge.openOverlaySettings()}
                  className="btn-primary min-h-[44px] px-4 rounded-xl text-xs font-semibold shrink-0 cursor-pointer"
                >
                  {S.allowBtn}
                </button>
              )}
            </div>

            <div className="flex items-center justify-between gap-3">
              <div className="flex items-start gap-3 min-w-0">
                <Bell className="w-5 h-5 mt-0.5 text-[var(--color-text-secondary)] shrink-0" />
                <div className="min-w-0">
                  <span className="text-sm font-semibold text-[var(--color-text-primary)]">
                    {S.permNotifTitle}
                  </span>
                  <p className="text-xs text-[var(--color-text-secondary)] mt-0.5">
                    {S.permNotifDesc}
                  </p>
                </div>
              </div>
              {perms.notifications ? (
                <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-semibold bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 shrink-0">
                  <Check size={14} />
                  {S.grantedBadge}
                </span>
              ) : (
                <button
                  type="button"
                  onClick={() => void notchBridge.requestNotificationPermission()}
                  className="min-h-[44px] px-4 rounded-xl text-xs font-semibold border border-[var(--color-border-subtle)] bg-[var(--color-surface)] hover:bg-[var(--color-surface-hover)] text-[var(--color-text-primary)] shrink-0 cursor-pointer"
                >
                  {S.allowBtn}
                </button>
              )}
            </div>
          </div>

          {isLoaded && !perms.overlay && (
            <div className="pt-2 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs text-[var(--color-text-secondary)]">
              <div className="flex items-start gap-2">
                <ShieldAlert className="w-4 h-4 mt-0.5 shrink-0 text-[var(--color-text-muted)]" />
                <div>
                  <p className="font-medium text-[var(--color-text-primary)]">
                    {S.restrictedTitle}
                  </p>
                  <p className="mt-0.5">{S.restrictedSteps}</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => void notchBridge.openAppInfo()}
                className="inline-flex items-center gap-1.5 min-h-[40px] px-3 text-xs font-semibold text-[var(--color-accent)] hover:underline cursor-pointer shrink-0 self-start sm:self-center"
              >
                <span>{S.openAppInfoBtn}</span>
                <ExternalLink size={13} />
              </button>
            </div>
          )}
        </section>
      )}

      {/* 3. Placement (Desktop/Web only — Android phones & tablets automatically use Side Notch) */}
      {!isAndroid && (
        <section className="p-4 rounded-2xl bg-[var(--color-surface)] border border-[var(--color-border-subtle)] space-y-2.5">
          <p className="text-sm font-semibold text-[var(--color-text-primary)]">
            {S.placementTitle}
          </p>
          <div
            role="radiogroup"
            aria-label={S.placementTitle}
            className="grid grid-cols-2 gap-1.5 p-1 rounded-xl bg-[var(--color-bg-primary)]/60 border border-[var(--color-border-subtle)]"
          >
            {(
              [
                ["top", S.placementTop],
                ["side", S.placementSide],
              ] as [NotchPlacementMode, string][]
            ).map(([modeKey, label]) => {
              const active = config.placementMode === modeKey;
              return (
                <button
                  key={modeKey}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  onClick={() => {
                    void hapticSelection();
                    void commitConfig({ ...config, placementMode: modeKey });
                  }}
                  className={`min-h-[40px] px-3 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                    active
                      ? "bg-[#223A5E] dark:bg-[var(--color-accent)] text-white shadow-sm"
                      : "text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)]"
                  }`}
                >
                  {label}
                </button>
              );
            })}
          </div>
        </section>
      )}

      {/* 4. Size (ONE continuous slider) + 5. Live Preview & Preview on screen */}
      <section className="p-4 rounded-2xl bg-[var(--color-surface)] border border-[var(--color-border-subtle)] space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <p className="text-sm font-semibold text-[var(--color-text-primary)]">
              {S.sizeTitle}
            </p>
            <p className="text-xs text-[var(--color-text-secondary)] mt-0.5">
              {S.sizeDesc}
            </p>
          </div>
          <button
            type="button"
            onClick={() => void handlePreview()}
            className="min-h-[40px] px-3.5 rounded-xl text-xs font-semibold border border-[var(--color-border-subtle)] bg-[var(--color-bg-primary)]/60 hover:bg-[var(--color-surface-hover)] text-[var(--color-text-primary)] cursor-pointer transition-colors"
          >
            {previewing ? S.previewActive : S.previewBtn}
          </button>
        </div>

        {/* Single continuous size slider (40..64 dp, default 48 dp) */}
        <input
          type="range"
          min={NOTCH_MIN_SIZE_DP}
          max={NOTCH_MAX_SIZE_DP}
          step={1}
          value={config.sizeScale}
          aria-label={S.sizeTitle}
          onChange={(e) => {
            const val = Number.parseInt(e.target.value, 10) || 48;
            void commitConfig({ ...config, sizeScale: val }, { debounceMs: 55 });
          }}
          onPointerUp={() => void commitConfig(latestConfigRef.current)}
          className="w-full accent-[var(--color-accent)] cursor-pointer min-h-[36px]"
        />

        <NotchPreviewCard
          config={config}
          isDarkNotch={isDarkPreview}
          accentHex={accent}
          isBn={isBn}
          strings={S}
          isDesktopPreview={!isAndroid}
        />
      </section>

      {/* 6. Notch appearance */}
      <section className="p-4 rounded-2xl bg-[var(--color-surface)] border border-[var(--color-border-subtle)] space-y-2.5">
        <div className="min-w-0">
          <p className="text-sm font-semibold text-[var(--color-text-primary)]">
            {S.appearanceTitle}
          </p>
          <p className="text-xs text-[var(--color-text-secondary)] mt-0.5">
            {S.appearanceDesc}
          </p>
        </div>
        <div
          role="radiogroup"
          aria-label={S.appearanceTitle}
          className="grid grid-cols-3 gap-1.5 p-1 rounded-xl bg-[var(--color-bg-primary)]/60 border border-[var(--color-border-subtle)]"
        >
          {(
            [
              ["follow", S.appearanceFollow],
              ["light", S.appearanceLight],
              ["dark", S.appearanceDark],
            ] as [NotchAppearanceMode, string][]
          ).map(([modeKey, label]) => {
            const active = (config.appearanceMode || "follow") === modeKey;
            return (
              <button
                key={modeKey}
                type="button"
                role="radio"
                aria-checked={active}
                onClick={() => {
                  void hapticSelection();
                  void commitConfig({ ...config, appearanceMode: modeKey });
                }}
                className={`min-h-[38px] px-2 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                  active
                    ? "bg-[#223A5E] dark:bg-[var(--color-accent)] text-white shadow-sm"
                    : "text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)]"
                }`}
              >
                {label}
              </button>
            );
          })}
        </div>
      </section>

      {/* 7. Weather city (ANY typed city with Open-Meteo geocoding, Save -> Change flow) */}
      <section className="p-4 rounded-2xl bg-[var(--color-surface)] border border-[var(--color-border-subtle)] space-y-3">
        <div className="flex items-start gap-2.5">
          <CloudSun className="w-5 h-5 mt-0.5 text-[var(--color-accent)] shrink-0" />
          <div className="min-w-0">
            <p className="text-sm font-semibold text-[var(--color-text-primary)]">
              {S.weatherTitle}
            </p>
            <p className="text-xs text-[var(--color-text-secondary)] mt-0.5">
              {S.weatherDesc}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <input
            type="text"
            value={cityInput}
            disabled={cityLocked || citySaving}
            onChange={(e) => {
              setCityInput(e.target.value);
              if (cityStatus !== "idle") setCityStatus("idle");
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !cityLocked && !citySaving) {
                void handleSaveCity(cityInput);
              }
            }}
            placeholder={S.weatherPlaceholder}
            className={`flex-1 min-h-[42px] px-3 rounded-xl text-sm bg-[var(--color-bg-primary)]/60 border border-[var(--color-border-subtle)] text-[var(--color-text-primary)] placeholder:text-[var(--color-text-muted)] focus:outline-none focus:border-[var(--color-accent)] ${
              cityLocked ? "opacity-70 cursor-not-allowed" : ""
            }`}
          />
          {cityLocked ? (
            <button
              type="button"
              onClick={() => {
                setCityLocked(false);
                setCityStatus("idle");
              }}
              className="min-h-[42px] px-4 rounded-xl text-xs font-semibold border border-[var(--color-border-subtle)] bg-[var(--color-bg-primary)]/60 hover:bg-[var(--color-surface-hover)] text-[var(--color-text-primary)] cursor-pointer shrink-0"
            >
              {S.weatherChangeBtn}
            </button>
          ) : (
            <button
              type="button"
              disabled={citySaving}
              onClick={() => void handleSaveCity(cityInput)}
              className="min-h-[42px] px-4 rounded-xl text-xs font-semibold bg-[#223A5E] hover:bg-[#2E4E7B] dark:bg-[var(--color-accent)] text-white cursor-pointer shrink-0 disabled:opacity-60"
            >
              {citySaving ? S.weatherSavingBtn : S.weatherSaveBtn}
            </button>
          )}
        </div>

        {cityStatus === "saved" && (
          <p className="text-xs font-medium text-emerald-600 dark:text-emerald-400">
            {S.weatherSavedInline}
          </p>
        )}
        {cityStatus === "error" && (
          <p className="text-xs font-medium text-rose-500">
            {S.weatherNotFoundInline}
          </p>
        )}

        <div className="flex flex-wrap gap-1.5">
          {CURATED_CITIES.map((city) => {
            const active = config.weatherCity.toLowerCase() === city.name.toLowerCase();
            return (
              <button
                key={city.name}
                type="button"
                disabled={citySaving}
                onClick={() => {
                  void hapticSelection();
                  void handleSaveCity(city.name, city.lat, city.lon);
                }}
                className={`px-2.5 py-1.5 rounded-full text-xs font-medium transition-colors cursor-pointer ${
                  active
                    ? "bg-[#223A5E] dark:bg-[var(--color-accent)] text-white"
                    : "bg-[var(--color-bg-primary)]/60 border border-[var(--color-border-subtle)] text-[var(--color-text-secondary)]"
                }`}
              >
                {isBn ? city.bn : city.name}
              </button>
            );
          })}
        </div>

        <p className="text-[11px] text-[var(--color-text-muted)]">
          {S.weatherCreditNote}
        </p>
      </section>
    </div>
  );
}
