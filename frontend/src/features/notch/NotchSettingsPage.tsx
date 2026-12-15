"use client";

import React, { useCallback, useEffect, useState } from "react";
import { Check, CloudSun, ExternalLink, Layers, Bell, ShieldAlert, Smartphone, X } from "lucide-react";
import { useAppContext } from "@/context/AppContext";
import { hapticImpact, hapticSelection } from "@/lib/native/haptics";
import {
  isAndroidNotchSupported,
  notchBridge,
  readLiveAccentHex,
  resolveEffectiveThemeMode,
  resolveNotchAppearanceTheme,
} from "./notchBridge";
import { NotchPreviewCard } from "./NotchPreviewCard";
import { getNotchStrings } from "./notchStrings";
import {
  createDefaultNotchConfig,
  type NotchAppearanceMode,
  type NotchConfig,
  type NotchDisplayMetrics,
  type NotchPermissionStatus,
  type NotchPillSize,
} from "./types";

interface CuratedCity {
  name: string;
  bn: string;
  lat: number;
  lon: number;
}

const CURATED_CITIES: CuratedCity[] = [
  { name: "Dhaka", bn: "ঢাকা", lat: 23.8103, lon: 90.4125 },
  { name: "Chattogram", bn: "চট্টগ্রাম", lat: 22.3569, lon: 91.7832 },
  { name: "Sylhet", bn: "সিলেট", lat: 24.8949, lon: 91.8687 },
  { name: "Rajshahi", bn: "রাজশাহী", lat: 24.3745, lon: 88.6042 },
  { name: "Khulna", bn: "খুলনা", lat: 22.8456, lon: 89.5403 },
  { name: "Barishal", bn: "বরিশাল", lat: 22.701, lon: 90.3535 },
  { name: "Rangpur", bn: "রংপুর", lat: 25.7439, lon: 89.2752 },
  { name: "Mymensingh", bn: "ময়মনসিংহ", lat: 24.7471, lon: 90.4203 },
  { name: "Kolkata", bn: "কলকাতা", lat: 22.5726, lon: 88.3639 },
  { name: "London", bn: "লন্ডন", lat: 51.5072, lon: -0.1276 },
  { name: "New York", bn: "নিউ ইয়র্ক", lat: 40.7128, lon: -74.006 },
  { name: "Dubai", bn: "দুবাই", lat: 25.2048, lon: 55.2708 },
];

function NotchSwitch({
  checked,
  disabled = false,
  ariaLabel,
  onChange,
}: {
  checked: boolean;
  disabled?: boolean;
  ariaLabel: string;
  onChange: (next: boolean) => void;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={ariaLabel}
      disabled={disabled}
      onClick={() => {
        if (disabled) return;
        void hapticSelection();
        onChange(!checked);
      }}
      className={`relative inline-flex h-7 w-12 shrink-0 items-center rounded-full border-2 transition-colors duration-200 focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-accent)] ${
        checked
          ? "bg-[#223A5E] border-[#223A5E] dark:bg-blue-600 dark:border-blue-600"
          : "bg-slate-300 border-slate-300 dark:bg-slate-700 dark:border-slate-600"
      } ${disabled ? "opacity-40 cursor-not-allowed" : "cursor-pointer"}`}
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
  const [cityInput, setCityInput] = useState("");
  const [perms, setPerms] = useState<NotchPermissionStatus>({
    overlay: false,
    notifications: false,
  });
  const [isLoaded, setIsLoaded] = useState(false);
  const [previewing, setPreviewing] = useState(false);
  const [displayMetrics, setDisplayMetrics] = useState<NotchDisplayMetrics | null>(null);
  const [debugTapCount, setDebugTapCount] = useState(0);
  const [showDebugTools, setShowDebugTools] = useState(false);

  const refreshState = useCallback(async () => {
    if (!isAndroid) return;
    const [cfg, p, dm] = await Promise.all([
      notchBridge.getConfig(),
      notchBridge.getPermissions(),
      notchBridge.getDisplayMetrics(),
    ]);
    const nextCfg: NotchConfig = {
      ...createDefaultNotchConfig(),
      ...cfg,
      appearanceMode: cfg.appearanceMode || "follow",
      language: isBn ? "bn" : "en",
      accentHex: readLiveAccentHex(state.theme?.mode),
      themeMode: resolveEffectiveThemeMode(state.theme?.mode),
    };
    setConfig(nextCfg);
    setCityInput(nextCfg.weatherCity || "");
    setPerms(p);
    if (dm) setDisplayMetrics(dm);
    setIsLoaded(true);
  }, [isAndroid, isBn, state.theme?.mode]);

  useEffect(() => {
    if (!isAndroid) return;
    void refreshState();

    const onVisibility = () => {
      if (document.visibilityState === "visible") {
        void refreshState();
      }
    };
    window.addEventListener("focus", onVisibility);
    document.addEventListener("visibilitychange", onVisibility);
    const permPromise = notchBridge.addPermissionListener((next) => setPerms(next));

    return () => {
      window.removeEventListener("focus", onVisibility);
      document.removeEventListener("visibilitychange", onVisibility);
      void permPromise.then((h) => h?.remove());
    };
  }, [isAndroid, refreshState]);

  const commitConfig = async (next: NotchConfig) => {
    const withTokens: NotchConfig = {
      ...next,
      language: isBn ? "bn" : "en",
      accentHex: readLiveAccentHex(state.theme?.mode),
      themeMode: resolveEffectiveThemeMode(state.theme?.mode),
    };
    setConfig(withTokens);
    await notchBridge.setConfig(withTokens);
  };

  const handleToggleEnabled = async (next: boolean) => {
    if (next && !perms.overlay) {
      showToast(S.needOverlayToast, "info");
      await notchBridge.openOverlaySettings();
      return;
    }
    await commitConfig({ ...config, enabled: next });
  };

  const handlePreview = async () => {
    void hapticImpact("light");
    if (!perms.overlay) {
      showToast(S.needOverlayToast, "info");
      await notchBridge.openOverlaySettings();
      return;
    }
    setPreviewing(true);
    await notchBridge.previewNotch(3500);
    setTimeout(() => setPreviewing(false), 3500);
  };

  const handleSaveCity = async (rawName: string, lat?: number, lon?: number) => {
    const trimmed = rawName.trim();
    if (!trimmed) {
      await commitConfig({
        ...config,
        weatherCity: "",
        weatherLat: undefined,
        weatherLon: undefined,
      });
      setCityInput("");
      showToast(S.weatherClearedToast, "info");
      return;
    }
    const matched = CURATED_CITIES.find(
      (c) => c.name.toLowerCase() === trimmed.toLowerCase() || c.bn === trimmed
    );
    await commitConfig({
      ...config,
      weatherCity: matched ? matched.name : trimmed,
      weatherLat: lat ?? matched?.lat,
      weatherLon: lon ?? matched?.lon,
    });
    setCityInput(matched ? matched.name : trimmed);
    showToast(S.weatherSavedToast, "success");
  };

  if (!isAndroid) {
    return (
      <div className="space-y-6">
        <div>
          <h1 className="text-2xl font-bold text-[var(--color-text-primary)] tracking-tight">
            {S.pageTitle}
          </h1>
          <p className="text-sm text-[var(--color-text-secondary)] mt-1">
            {S.pageDesc}
          </p>
        </div>

        <div className="py-10 px-4 text-center border-y border-[var(--color-border-subtle)] space-y-3">
          <div className="w-12 h-12 mx-auto rounded-full bg-blue-500/10 text-[var(--color-accent)] flex items-center justify-center">
            <Smartphone size={22} />
          </div>
          <h2 className="text-base font-semibold text-[var(--color-text-primary)]">
            {S.webOnlyTitle}
          </h2>
          <p className="text-sm text-[var(--color-text-secondary)] max-w-md mx-auto leading-relaxed">
            {S.webOnlyDesc}
          </p>
        </div>
      </div>
    );
  }

  const accent = readLiveAccentHex(state.theme?.mode);
  const effectiveNotchTheme = resolveNotchAppearanceTheme(
    config.appearanceMode,
    state.theme?.mode
  );
  const isDarkPreview = effectiveNotchTheme === "dark";
  const normalizedSize: NotchPillSize =
    config.pillSize === "large" ? "high" : config.pillSize;

  return (
    <div className="space-y-6 pb-8">
      <div>
        <h1
          onClick={() => {
            if (!displayMetrics?.isDebugBuild) return;
            const next = debugTapCount + 1;
            setDebugTapCount(next);
            if (next >= 5) {
              setShowDebugTools((v) => !v);
              setDebugTapCount(0);
            }
          }}
          className="text-2xl font-bold text-[var(--color-text-primary)] tracking-tight"
        >
          {S.pageTitle}
        </h1>
        <p className="text-sm text-[var(--color-text-secondary)] mt-1">
          {S.pageDesc}
        </p>
      </div>

      {displayMetrics?.isDebugBuild && showDebugTools && (
        <div className="p-3 rounded-xl border border-amber-500/40 bg-amber-500/10 space-y-2">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-amber-600 dark:text-amber-400">
            Debug Preview (Disabled in Release)
          </p>
          <div className="flex flex-wrap gap-1.5">
            {[
              ["juggling", "Juggling"],
              ["typing", "Typing"],
              ["yawn", "Yawn"],
              ["peek", "Peek"],
              ["hum", "Hum"],
              ["drift", "Drift"],
              ["side_text", "Side Text"],
              ["chip_3h", "3h Angry"],
              ["chip_5h", "5h Firm"],
              ["chip_reset", "Reset"],
            ].map(([act, label]) => (
              <button
                key={act}
                type="button"
                onClick={() => void notchBridge.debugPreview(act)}
                className="px-2.5 py-1 rounded-lg text-[11px] font-medium bg-[var(--color-surface)] border border-[var(--color-border-subtle)] text-[var(--color-text-primary)] cursor-pointer"
              >
                {label}
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Main Switch */}
      <div className="py-4 border-y border-[var(--color-border-subtle)] flex items-center justify-between gap-4 min-h-[56px]">
        <div className="min-w-0">
          <p className="text-base font-semibold text-[var(--color-text-primary)]">
            {S.enableTitle}
          </p>
          <p className="text-xs text-[var(--color-text-secondary)] mt-0.5">
            {S.enableDesc}
          </p>
        </div>
        <NotchSwitch
          checked={config.enabled}
          ariaLabel={S.enableTitle}
          onChange={(v) => void handleToggleEnabled(v)}
        />
      </div>

      {/* Live Preview + Pill Size + Vertical Position */}
      <section className="space-y-4 pb-5 border-b border-[var(--color-border-subtle)]">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <p className="text-sm font-semibold text-[var(--color-text-primary)]">
              {S.sizeTitle} &amp; {S.positionTitle}
            </p>
            <p className="text-xs text-[var(--color-text-secondary)] mt-0.5">
              {S.positionDesc} ({config.verticalOffsetDp} dp)
            </p>
          </div>
          <button
            type="button"
            onClick={() => void handlePreview()}
            className="min-h-[42px] px-3.5 rounded-xl text-xs font-semibold border border-[var(--color-border-subtle)] bg-[var(--color-surface)] hover:bg-[var(--color-surface-hover)] text-[var(--color-text-primary)] cursor-pointer transition-colors"
          >
            {previewing ? S.previewActive : S.previewBtn}
          </button>
        </div>

        {/* Live scaled exact replica of the real Notch + camera cutout */}
        <NotchPreviewCard
          config={config}
          isDarkNotch={isDarkPreview}
          accentHex={accent}
          isBn={isBn}
          strings={S}
          displayMetrics={displayMetrics}
        />

        {/* Pill Size Segmented Selector (4 clearly distinct presets: Low / Small / Medium / High) */}
        <div className="grid grid-cols-4 gap-2">
          {(
            [
              ["low", S.sizeLow],
              ["small", S.sizeSmall],
              ["medium", S.sizeMedium],
              ["high", S.sizeHigh],
            ] as [NotchPillSize, string][]
          ).map(([sizeKey, label]) => {
            const active = normalizedSize === sizeKey;
            return (
              <button
                key={sizeKey}
                type="button"
                onClick={() => {
                  void hapticSelection();
                  void commitConfig({ ...config, pillSize: sizeKey });
                }}
                className={`min-h-[42px] rounded-xl text-xs font-semibold transition-colors cursor-pointer ${
                  active
                    ? "bg-[var(--color-accent)] text-white"
                    : "bg-[var(--color-surface)] border border-[var(--color-border-subtle)] text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)]"
                }`}
              >
                {label}
              </button>
            );
          })}
        </div>

        {/* Vertical Offset Slider */}
        <input
          type="range"
          min={-8}
          max={40}
          step={2}
          value={config.verticalOffsetDp}
          aria-label={S.positionTitle}
          onChange={(e) => {
            const val = Number.parseInt(e.target.value, 10) || 0;
            void commitConfig({ ...config, verticalOffsetDp: val });
          }}
          className="w-full accent-[var(--color-accent)] cursor-pointer min-h-[40px]"
        />
      </section>

      {/* Weather City Selector (Zero location permission) */}
      <section className="space-y-3 pb-5 border-b border-[var(--color-border-subtle)]">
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
            onChange={(e) => setCityInput(e.target.value)}
            placeholder={S.weatherPlaceholder}
            className="flex-1 min-h-[42px] px-3 rounded-xl text-sm bg-[var(--color-surface)] border border-[var(--color-border-subtle)] text-[var(--color-text-primary)] placeholder:text-[var(--color-text-muted)] focus:outline-none focus:border-[var(--color-accent)]"
          />
          <button
            type="button"
            onClick={() => void handleSaveCity(cityInput)}
            className="min-h-[42px] px-3.5 rounded-xl text-xs font-semibold bg-[var(--color-accent)] text-white cursor-pointer shrink-0"
          >
            {S.weatherSaveBtn}
          </button>
          {config.weatherCity && (
            <button
              type="button"
              onClick={() => void handleSaveCity("")}
              aria-label={S.weatherClearBtn}
              className="min-h-[42px] w-10 rounded-xl flex items-center justify-center border border-[var(--color-border-subtle)] text-[var(--color-text-secondary)] cursor-pointer shrink-0"
            >
              <X size={15} />
            </button>
          )}
        </div>

        <div className="flex flex-wrap gap-1.5">
          {CURATED_CITIES.map((city) => {
            const active = config.weatherCity.toLowerCase() === city.name.toLowerCase();
            return (
              <button
                key={city.name}
                type="button"
                onClick={() => {
                  void hapticSelection();
                  void handleSaveCity(city.name, city.lat, city.lon);
                }}
                className={`px-2.5 py-1.5 rounded-full text-xs font-medium transition-colors cursor-pointer ${
                  active
                    ? "bg-[var(--color-accent)] text-white"
                    : "bg-[var(--color-surface)] border border-[var(--color-border-subtle)] text-[var(--color-text-secondary)]"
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

      {/* Feature Toggles & Notch Appearance */}
      <section className="space-y-1 pb-5 border-b border-[var(--color-border-subtle)]">
        <h2 className="text-xs font-semibold uppercase tracking-wider text-[var(--color-text-muted)] pb-2">
          {S.sectionAppearance}
        </h2>

        {/* Notch Appearance 3-option Segmented Control */}
        <div className="py-3.5 space-y-2.5 border-b border-[var(--color-border-subtle)]">
          <div className="min-w-0">
            <p className="text-sm font-medium text-[var(--color-text-primary)]">
              {S.appearanceTitle}
            </p>
            <p className="text-xs text-[var(--color-text-secondary)] mt-0.5">
              {S.appearanceDesc}
            </p>
          </div>
          <div
            role="radiogroup"
            aria-label={S.appearanceTitle}
            className="grid grid-cols-3 gap-1.5 p-1 rounded-xl bg-[var(--color-surface)] border border-[var(--color-border-subtle)]"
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
                      ? "bg-[var(--color-accent)] text-white shadow-sm"
                      : "text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)]"
                  }`}
                >
                  {label}
                </button>
              );
            })}
          </div>
        </div>

        <div className="divide-y divide-[var(--color-border-subtle)]">
          <div className="py-3.5 flex items-center justify-between gap-4 min-h-[56px]">
            <div className="min-w-0">
              <p className="text-sm font-medium text-[var(--color-text-primary)]">
                {S.showGloryTitle}
              </p>
              <p className="text-xs text-[var(--color-text-secondary)] mt-0.5">
                {S.showGloryDesc}
              </p>
            </div>
            <NotchSwitch
              checked={config.showGlory}
              ariaLabel={S.showGloryTitle}
              onChange={(v) => void commitConfig({ ...config, showGlory: v })}
            />
          </div>

          <div className="py-3.5 flex items-center justify-between gap-4 min-h-[56px]">
            <div className="min-w-0">
              <p className="text-sm font-medium text-[var(--color-text-primary)]">
                {S.gloryMoveTitle}
              </p>
              <p className="text-xs text-[var(--color-text-secondary)] mt-0.5">
                {S.gloryMoveDesc}
              </p>
            </div>
            <NotchSwitch
              checked={config.gloryMovement}
              disabled={!config.showGlory}
              ariaLabel={S.gloryMoveTitle}
              onChange={(v) => void commitConfig({ ...config, gloryMovement: v })}
            />
          </div>

          <div className="py-3.5 flex items-center justify-between gap-4 min-h-[56px]">
            <div className="min-w-0">
              <p className="text-sm font-medium text-[var(--color-text-primary)]">
                {S.showTasksTitle}
              </p>
              <p className="text-xs text-[var(--color-text-secondary)] mt-0.5">
                {S.showTasksDesc}
              </p>
            </div>
            <NotchSwitch
              checked={config.showTasks}
              ariaLabel={S.showTasksTitle}
              onChange={(v) => void commitConfig({ ...config, showTasks: v })}
            />
          </div>

          <div className="py-3.5 flex items-center justify-between gap-4 min-h-[56px]">
            <div className="min-w-0">
              <p className="text-sm font-medium text-[var(--color-text-primary)]">
                {S.showFocusTitle}
              </p>
              <p className="text-xs text-[var(--color-text-secondary)] mt-0.5">
                {S.showFocusDesc}
              </p>
            </div>
            <NotchSwitch
              checked={config.showFocusTimer}
              ariaLabel={S.showFocusTitle}
              onChange={(v) => void commitConfig({ ...config, showFocusTimer: v })}
            />
          </div>
        </div>
      </section>

      {/* Permissions Section */}
      <section className="space-y-3">
        <h2 className="text-xs font-semibold uppercase tracking-wider text-[var(--color-text-muted)]">
          {S.permissionsTitle}
        </h2>

        <div className="divide-y divide-[var(--color-border-subtle)]">
          <div className="py-3.5 flex items-center justify-between gap-3 min-h-[60px]">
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
                className="btn-primary min-h-[48px] px-4 rounded-xl text-xs font-semibold shrink-0 cursor-pointer"
              >
                {S.allowBtn}
              </button>
            )}
          </div>

          <div className="py-3.5 flex items-center justify-between gap-3 min-h-[60px]">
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
                className="min-h-[48px] px-4 rounded-xl text-xs font-semibold border border-[var(--color-border-subtle)] bg-[var(--color-surface)] hover:bg-[var(--color-surface-hover)] text-[var(--color-text-primary)] shrink-0 cursor-pointer"
              >
                {S.allowBtn}
              </button>
            )}
          </div>
        </div>

        {isLoaded && !perms.overlay && (
          <div className="pt-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs text-[var(--color-text-secondary)]">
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
              className="inline-flex items-center gap-1.5 min-h-[48px] px-3 text-xs font-semibold text-[var(--color-accent)] hover:underline cursor-pointer shrink-0 self-start sm:self-center"
            >
              <span>{S.openAppInfoBtn}</span>
              <ExternalLink size={13} />
            </button>
          </div>
        )}
      </section>
    </div>
  );
}
