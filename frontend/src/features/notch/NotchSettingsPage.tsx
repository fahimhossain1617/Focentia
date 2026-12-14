"use client";

import React, { useCallback, useEffect, useState } from "react";
import { Check, ExternalLink, Layers, Bell, Music, ShieldAlert, Smartphone } from "lucide-react";
import { useAppContext } from "@/context/AppContext";
import { hapticImpact, hapticSelection } from "@/lib/native/haptics";
import {
  isAndroidNotchSupported,
  notchBridge,
  readLiveAccentHex,
} from "./notchBridge";
import { getNotchStrings } from "./notchStrings";
import {
  createDefaultNotchConfig,
  type NotchConfig,
  type NotchPermissionStatus,
} from "./types";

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

  const [config, setConfig] = useState<NotchConfig>(() => ({
    ...createDefaultNotchConfig(),
    language: isBn ? "bn" : "en",
    accentHex: readLiveAccentHex(state.theme?.mode),
  }));
  const [perms, setPerms] = useState<NotchPermissionStatus>({
    overlay: false,
    notifications: false,
    notificationAccess: false,
  });
  const [isLoaded, setIsLoaded] = useState(false);
  const [previewing, setPreviewing] = useState(false);
  const [showDisclosureModal, setShowDisclosureModal] = useState(false);
  const [enableMusicAfterDisclosure, setEnableMusicAfterDisclosure] = useState(false);

  const refreshState = useCallback(async () => {
    if (!isAndroid) return;
    const [cfg, p] = await Promise.all([
      notchBridge.getConfig(),
      notchBridge.getPermissions(),
    ]);
    setConfig({
      ...cfg,
      language: isBn ? "bn" : "en",
      accentHex: readLiveAccentHex(state.theme?.mode),
    });
    setPerms(p);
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

  const handleToggleMusic = async (next: boolean) => {
    if (!next) {
      await commitConfig({ ...config, musicInNotch: false });
      return;
    }
    if (!perms.notificationAccess) {
      setEnableMusicAfterDisclosure(true);
      setShowDisclosureModal(true);
      return;
    }
    await commitConfig({
      ...config,
      musicInNotch: true,
      musicDisclosureAccepted: true,
    });
  };

  const handleRequestNotificationAccess = () => {
    setEnableMusicAfterDisclosure(false);
    setShowDisclosureModal(true);
  };

  const handleConfirmDisclosure = async () => {
    setShowDisclosureModal(false);
    const updated: NotchConfig = {
      ...config,
      musicDisclosureAccepted: true,
      musicInNotch: enableMusicAfterDisclosure ? true : config.musicInNotch,
    };
    await commitConfig(updated);
    await notchBridge.openNotificationListenerSettings();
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

  // Web fallback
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

  return (
    <div className="space-y-6 pb-8">
      <div>
        <h1 className="text-2xl font-bold text-[var(--color-text-primary)] tracking-tight">
          {S.pageTitle}
        </h1>
        <p className="text-sm text-[var(--color-text-secondary)] mt-1">
          {S.pageDesc}
        </p>
      </div>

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

      {/* Visual Position Preview + Slider */}
      <section className="space-y-3 pb-5 border-b border-[var(--color-border-subtle)]">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <p className="text-sm font-semibold text-[var(--color-text-primary)]">
              {S.positionTitle}
            </p>
            <p className="text-xs text-[var(--color-text-secondary)] mt-0.5">
              {S.positionDesc} ({config.verticalOffsetDp} dp)
            </p>
          </div>
          <button
            type="button"
            onClick={() => void handlePreview()}
            className="min-h-[48px] px-4 rounded-xl text-xs font-semibold border border-[var(--color-border-subtle)] bg-[var(--color-surface)] hover:bg-[var(--color-surface-hover)] text-[var(--color-text-primary)] cursor-pointer transition-colors"
          >
            {previewing ? S.previewActive : S.previewBtn}
          </button>
        </div>

        {/* Minimal inline phone-top preview */}
        <div
          aria-hidden="true"
          className="relative h-24 rounded-2xl border border-[var(--color-border-subtle)] bg-slate-900/90 overflow-hidden flex flex-col items-center"
        >
          <div className="w-full px-4 pt-1.5 flex items-center justify-between text-[10px] text-white/60">
            <span>9:41</span>
            <span className="w-2.5 h-2.5 rounded-full bg-black border border-white/15" />
            <span>84%</span>
          </div>
          <div
            className="transition-all duration-150 flex items-center gap-2 px-2.5 h-8 rounded-full bg-[#18191C] border border-white/15 text-white text-xs font-medium"
            style={{
              marginTop: `${Math.max(2, Math.min(28, 6 + config.verticalOffsetDp * 0.5))}px`,
            }}
          >
            {config.showGlory && (
              <span
                className="w-5 h-5 rounded-full bg-slate-100 inline-flex items-center justify-center shrink-0"
                style={{
                  boxShadow: config.showFocusTimer
                    ? `0 0 0 2px ${accent}`
                    : undefined,
                }}
              >
                <span className="w-1 h-1 rounded-full bg-slate-900 mr-1" />
                <span className="w-1 h-1 rounded-full bg-slate-900" />
              </span>
            )}
            <span className="whitespace-nowrap">
              {config.showFocusTimer ? "24:15" : S.previewPillTasks}
            </span>
          </div>
        </div>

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

      {/* Feature Toggles */}
      <section className="space-y-1 pb-5 border-b border-[var(--color-border-subtle)]">
        <h2 className="text-xs font-semibold uppercase tracking-wider text-[var(--color-text-muted)] pb-2">
          {S.sectionAppearance}
        </h2>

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

          <div className="py-3.5 flex items-center justify-between gap-4 min-h-[56px]">
            <div className="min-w-0">
              <p className="text-sm font-medium text-[var(--color-text-primary)]">
                {S.musicInNotchTitle}
              </p>
              <p className="text-xs text-[var(--color-text-secondary)] mt-0.5">
                {S.musicInNotchDesc}
              </p>
            </div>
            <NotchSwitch
              checked={config.musicInNotch}
              ariaLabel={S.musicInNotchTitle}
              onChange={(v) => void handleToggleMusic(v)}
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
          {/* 1. Display over other apps (Required) */}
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

          {/* 2. Notifications */}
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

          {/* 3. Notification Access (Optional, music only) */}
          <div className="py-3.5 flex items-center justify-between gap-3 min-h-[60px]">
            <div className="flex items-start gap-3 min-w-0">
              <Music className="w-5 h-5 mt-0.5 text-[var(--color-text-secondary)] shrink-0" />
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-sm font-semibold text-[var(--color-text-primary)]">
                    {S.permMusicTitle}
                  </span>
                  <span className="text-[11px] font-medium px-2 py-0.5 rounded-full bg-black/5 dark:bg-white/10 text-[var(--color-text-secondary)]">
                    {S.optionalBadge}
                  </span>
                </div>
                <p className="text-xs text-[var(--color-text-secondary)] mt-0.5">
                  {S.permMusicDesc}
                </p>
              </div>
            </div>
            {perms.notificationAccess ? (
              <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-semibold bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 shrink-0">
                <Check size={14} />
                {S.grantedBadge}
              </span>
            ) : (
              <button
                type="button"
                onClick={handleRequestNotificationAccess}
                className="min-h-[48px] px-4 rounded-xl text-xs font-semibold border border-[var(--color-border-subtle)] bg-[var(--color-surface)] hover:bg-[var(--color-surface-hover)] text-[var(--color-text-primary)] shrink-0 cursor-pointer"
              >
                {S.allowBtn}
              </button>
            )}
          </div>
        </div>

        {/* Restricted Settings Help for sideloaded APKs */}
        {isLoaded && (!perms.overlay || !perms.notificationAccess) && (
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

      {/* Notification Access Disclosure Modal */}
      {showDisclosureModal && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-[160] flex items-center justify-center p-4 bg-black/50"
        >
          <div className="w-full max-w-md rounded-2xl border border-[var(--color-border-subtle)] bg-[var(--color-surface)] p-6 space-y-4">
            <h3 className="text-base font-bold text-[var(--color-text-primary)]">
              {S.disclosureTitle}
            </h3>
            <p className="text-sm text-[var(--color-text-secondary)] leading-relaxed">
              {S.disclosureBody}
            </p>
            <div className="flex items-center justify-end gap-3 pt-2">
              <button
                type="button"
                onClick={() => setShowDisclosureModal(false)}
                className="min-h-[48px] px-4 rounded-xl text-xs font-semibold text-[var(--color-text-secondary)] hover:bg-[var(--color-surface-hover)] cursor-pointer"
              >
                {S.disclosureCancelBtn}
              </button>
              <button
                type="button"
                onClick={() => void handleConfirmDisclosure()}
                className="btn-primary min-h-[48px] px-5 rounded-xl text-xs font-semibold cursor-pointer"
              >
                {S.disclosureAgreeBtn}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
