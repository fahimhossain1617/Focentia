"use client";

import React, { useCallback, useEffect, useState } from "react";
import {
  Bell,
  Download,
  ExternalLink,
  Info,
  Layers,
  Lock,
  Mic,
  Shield,
  Zap,
} from "lucide-react";
import { useAppContext } from "../../context/AppContext";
import { useAuth } from "../../context/AuthContext";
import { appBlocker, isAppBlockerSupported } from "../../lib/native/appBlocker";
import { getOrCreateGuestId } from "../../lib/guestId";
import { resolveIsLightTheme } from "../../utils/resolveTheme";
import { isAndroidAppOrDevPreview, isDevAndroidPreviewActive } from "../../lib/platform";
import AndroidOnlyFeatureCard from "../common/AndroidOnlyFeatureCard";
import { FlowBackChevron } from "../flow/FlowIcons";
import "../flow/focentiaFlow.css";

interface PermissionToggleState {
  notifications: boolean;
  usageAccess: boolean;
  overlay: boolean;
  batteryOpt: boolean;
  microphone: boolean;
  installUpdates: boolean;
}

export function getPermissionNoticeAckKey(ownerId: string): string {
  return `focentia_perm_notice_ack::${ownerId}`;
}

export interface PermissionsPageProps {
  embeddedInSettings?: boolean;
  onOpenSidebar?: () => void;
}

export default function PermissionsPage({
  embeddedInSettings = false,
}: PermissionsPageProps = {}) {
  const { state, navigateTo, navigateBack, showToast } = useAppContext();
  const { user } = useAuth();
  const isBn = state.lang === "bn";
  const isLight = resolveIsLightTheme(state.theme?.mode);
  const isRealAndroid = isAppBlockerSupported();
  const canShowScreen = isAndroidAppOrDevPreview();

  const [perms, setPerms] = useState<PermissionToggleState>({
    notifications: false,
    usageAccess: false,
    overlay: false,
    batteryOpt: false,
    microphone: false,
    installUpdates: false,
  });
  const [expandedInfoId, setExpandedInfoId] = useState<keyof PermissionToggleState | null>(null);

  const refreshPermissions = useCallback(async () => {
    let micGranted = false;
    try {
      if (typeof navigator !== "undefined" && navigator.permissions?.query) {
        const res = await navigator.permissions.query({
          name: "microphone" as PermissionName,
        });
        micGranted = res.state === "granted";
      }
    } catch {}

    if (isRealAndroid) {
      const status = await appBlocker.getPermissionStatus();
      setPerms({
        notifications: Boolean(status.notifications),
        usageAccess: Boolean(status.usageAccess),
        overlay: Boolean(status.overlay),
        batteryOpt: Boolean(status.batteryOptimizationIgnored),
        microphone: micGranted,
        installUpdates: Boolean(status.installUnknownApps),
      });
      return;
    }

    // Development preview mode on localhost reflects real browser Notification/Mic only;
    // Android-only switches stay false so nothing ever falsely shows ON.
    const webNotif =
      typeof Notification !== "undefined" && Notification.permission === "granted";
    setPerms((prev) => ({
      ...prev,
      notifications: webNotif,
      microphone: micGranted,
    }));
  }, [isRealAndroid]);

  useEffect(() => {
    if (!canShowScreen) return;
    void refreshPermissions();

    const onFocus = () => {
      void refreshPermissions();
    };
    const onVisibility = () => {
      if (document.visibilityState === "visible") {
        void refreshPermissions();
      }
    };
    window.addEventListener("focus", onFocus);
    document.addEventListener("visibilitychange", onVisibility);

    let permHandle: { remove: () => Promise<void> } | null = null;
    if (isRealAndroid) {
      void appBlocker
        .addPermissionListener((status) => {
          setPerms((prev) => ({
            ...prev,
            notifications: Boolean(status.notifications),
            usageAccess: Boolean(status.usageAccess),
            overlay: Boolean(status.overlay),
            batteryOpt: Boolean(status.batteryOptimizationIgnored),
            installUpdates: Boolean(status.installUnknownApps),
          }));
        })
        .then((h) => {
          permHandle = h;
        });
    }

    return () => {
      window.removeEventListener("focus", onFocus);
      document.removeEventListener("visibilitychange", onVisibility);
      if (permHandle) void permHandle.remove().catch(() => {});
    };
  }, [canShowScreen, isRealAndroid, refreshPermissions]);

  // Platform rule: Desktop & Phone Web browsers do not show Android permission switches
  if (!canShowScreen) {
    if (embeddedInSettings) {
      return (
        <div className="space-y-6" data-testid="settings-permissions-web">
          <div>
            <h1 className="text-2xl font-bold text-[var(--text)] tracking-tight">
              {isBn ? "অনুমতিসমূহ" : "Permissions"}
            </h1>
            <p className="text-sm text-[var(--text-muted)] mt-1">
              {isBn
                ? "অ্যাপ ব্লকার, ফোকাস টাইমার এবং নচের জন্য Android অনুমতি পরিচালনা করুন।"
                : "Manage Android permissions for App Blocker, Focus Timer, and Focentia Notch."}
            </p>
          </div>
          <AndroidOnlyFeatureCard />
        </div>
      );
    }
    return (
      <div className="max-w-3xl mx-auto px-4 py-8">
        <AndroidOnlyFeatureCard />
      </div>
    );
  }

  const handleToggleNotifications = async () => {
    if (isRealAndroid) {
      if (perms.notifications) {
        await appBlocker.openAppInfo();
      } else {
        const granted = await appBlocker.requestNotificationPermission();
        if (!granted) {
          await appBlocker.openAppInfo();
        }
      }
      await refreshPermissions();
      return;
    }
    if (isDevAndroidPreviewActive()) {
      showToast("Preview mode: opens Android notification permission on a real phone.", "info");
    }
  };

  const handleToggleAndroidSpecial = async (opener: () => Promise<boolean>) => {
    if (isRealAndroid) {
      await opener();
      await refreshPermissions();
      return;
    }
    if (isDevAndroidPreviewActive()) {
      showToast("Preview mode: opens the matching Android system settings screen on a real phone.", "info");
    }
  };

  const handleToggleMicrophone = async () => {
    if (perms.microphone) {
      if (isRealAndroid) {
        await appBlocker.openAppInfo();
        await refreshPermissions();
      }
      return;
    }
    try {
      if (typeof navigator !== "undefined" && navigator.mediaDevices?.getUserMedia) {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        stream.getTracks().forEach((track) => track.stop());
        await refreshPermissions();
        return;
      }
    } catch {
      if (isRealAndroid) {
        await appBlocker.openAppInfo();
        await refreshPermissions();
      } else {
        showToast("Microphone permission was not granted.", "info");
      }
    }
  };

  const handleOpenAppInfo = async () => {
    if (isRealAndroid) {
      await appBlocker.openAppInfo();
      return;
    }
    if (isDevAndroidPreviewActive()) {
      showToast("Preview mode: opens Focentia App Info on a real Android phone.", "info");
    }
  };

  const handleAllSet = () => {
    try {
      if (typeof window !== "undefined") {
        const ownerId = user?.id || getOrCreateGuestId();
        localStorage.setItem(getPermissionNoticeAckKey(ownerId), "true");
        window.dispatchEvent(new Event("focentia:perm_notice_acked"));
      }
    } catch {}
    navigateTo("today");
  };

  const rows: Array<{
    id: keyof PermissionToggleState;
    title: string;
    desc: string;
    how: string;
    icon: React.ReactNode;
    onToggle: () => void;
  }> = [
    {
      id: "notifications",
      title: "Notifications",
      desc: "Get study reminders and timer alerts at the right time.",
      how: "Tap the switch, then tap Allow.",
      icon: <Bell size={20} strokeWidth={1.9} />,
      onToggle: () => void handleToggleNotifications(),
    },
    {
      id: "usageAccess",
      title: "Usage Access",
      desc: "Lets Focentia see which app is open, so it can pause apps you chose to block and show your screen time.",
      how: "Tap the switch, choose Focentia, turn on Allow usage access, then come back.",
      icon: <Shield size={20} strokeWidth={1.9} />,
      onToggle: () =>
        void handleToggleAndroidSpecial(() => appBlocker.openUsageAccessSettings()),
    },
    {
      id: "overlay",
      title: "Display Over Other Apps",
      desc: "Shows the block screen and the Focentia notch on top of other apps.",
      how: "Tap the switch, choose Focentia, turn it on, then come back.",
      icon: <Layers size={20} strokeWidth={1.9} />,
      onToggle: () =>
        void handleToggleAndroidSpecial(() => appBlocker.openOverlaySettings()),
    },
    {
      id: "batteryOpt",
      title: "Battery Optimization",
      desc: "Stops your phone from closing Focentia, so your timer and blocking stay accurate.",
      how: "Tap the switch, then tap Allow.",
      icon: <Zap size={20} strokeWidth={1.9} />,
      onToggle: () =>
        void handleToggleAndroidSpecial(() =>
          appBlocker.requestIgnoreBatteryOptimizations()
        ),
    },
    {
      id: "microphone",
      title: "Microphone",
      desc: "Speak to type notes or talk with Glory. The mic is used only when you start it.",
      how: "Tap the switch, then tap Allow.",
      icon: <Mic size={20} strokeWidth={1.9} />,
      onToggle: () => void handleToggleMicrophone(),
    },
    {
      id: "installUpdates",
      title: "Install App Updates",
      desc: "Lets you install new Focentia versions from inside the app. Android always asks you before installing.",
      how: "Tap the switch, turn on Allow from this source, then come back.",
      icon: <Download size={20} strokeWidth={1.9} />,
      onToggle: () =>
        void handleToggleAndroidSpecial(() =>
          appBlocker.openInstallUnknownAppsSettings()
        ),
    },
  ];

  const showRestrictedSettingsHelp = !perms.usageAccess || !perms.overlay;

  return (
    <div
      className={`ff-flow-root${embeddedInSettings ? " ff-embedded" : ""}`}
      data-flow-theme={isLight ? "light" : "dark"}
      data-testid="stay-in-flow-screen"
    >
      <div className="ff-flow-shell">
        <section
          className={`ff-flow-screen${embeddedInSettings ? "" : " ff-enter-forward"}`}
          id="screen-permissions"
        >
          <div
            className={embeddedInSettings ? "w-full space-y-5 pb-6" : "ff-screen-inner pb-10"}
          >
            {!embeddedInSettings && (
              <div className="ff-screen-top-row">
                <button
                  type="button"
                  className="ff-icon-btn"
                  onClick={navigateBack}
                  aria-label="Back"
                >
                  <FlowBackChevron />
                </button>
                <div style={{ width: 32 }} aria-hidden="true" />
              </div>
            )}

            <div className={embeddedInSettings ? "w-full" : "ff-mid-stage"}>
              {embeddedInSettings ? (
                <div className="mb-5">
                  <h1 className="text-2xl font-bold text-[var(--text)] tracking-tight">
                    {isBn ? "অনুমতিসমূহ" : "Permissions"}
                  </h1>
                  <p className="text-sm text-[var(--text-muted)] mt-1">
                    These permissions help you study without distractions. You stay in control and can turn them off anytime.
                  </p>
                </div>
              ) : (
                <div className="ff-centered-header" style={{ marginBottom: 20 }}>
                  <h2 className="ff-screen-title">Stay in Flow</h2>
                  <p className="ff-screen-sub">
                    These permissions help you study without distractions. You stay in control and can turn them off anytime.
                  </p>
                </div>
              )}

              <div>
                {rows.map((row) => {
                  const isOn = perms[row.id];
                  const isInfoOpen = expandedInfoId === row.id;

                  return (
                    <React.Fragment key={row.id}>
                      <div className="ff-clean-list-row flex-col !items-stretch gap-2">
                        <div className="flex items-start justify-between gap-3">
                          <div className="ff-row-left !items-start">
                            <span className="ff-row-ico mt-0.5" aria-hidden="true">
                              {row.icon}
                            </span>
                            <div style={{ minWidth: 0 }}>
                              <div className="flex items-center gap-1.5">
                                <span className="ff-row-title">{row.title}</span>
                                <button
                                  type="button"
                                  onClick={() =>
                                    setExpandedInfoId((prev) =>
                                      prev === row.id ? null : row.id
                                    )
                                  }
                                  aria-expanded={isInfoOpen}
                                  aria-label={`How to turn on ${row.title}`}
                                  title="How to turn it on"
                                  className="inline-flex items-center justify-center w-6 h-6 rounded-full text-[var(--text-muted)] hover:text-[var(--text)] hover:bg-[var(--surface-muted)] transition-colors cursor-pointer shrink-0"
                                >
                                  <Info size={14} strokeWidth={2} />
                                </button>
                              </div>
                              <div className="ff-row-desc mt-0.5">{row.desc}</div>
                            </div>
                          </div>

                          <button
                            type="button"
                            role="switch"
                            aria-checked={isOn}
                            aria-label={row.title}
                            className={`ff-switch-btn mt-1${isOn ? " on" : ""}`}
                            onClick={row.onToggle}
                          />
                        </div>

                        {isInfoOpen && (
                          <div className="ml-8 rounded-xl px-3 py-2 text-[12px] leading-relaxed bg-[var(--surface-muted)] border border-[var(--border)] text-[var(--text-muted)]">
                            <span className="font-semibold text-[var(--text)]">
                              How to turn it on:{" "}
                            </span>
                            {row.how}
                          </div>
                        )}
                      </div>

                      {/* Restricted Settings Help right next to Usage Access & Display Over Other Apps */}
                      {row.id === "overlay" && showRestrictedSettingsHelp && (
                        <div
                          data-testid="restricted-settings-help"
                          className={`my-3 rounded-2xl border p-4 text-left ${
                            isLight
                              ? "bg-[#EFF5FC] border-[#C9DBF2]"
                              : "bg-[#132340]/85 border-[#29436E]"
                          }`}
                        >
                          <div
                            style={{ fontSize: "14px", fontWeight: 600, lineHeight: 1.35 }}
                            className="text-[var(--text)]"
                          >
                            Switch greyed out? Do this first
                          </div>
                          <ol className="mt-2 space-y-1 text-[12.5px] leading-relaxed text-[var(--text-muted)] list-decimal list-inside">
                            <li>Tap &ldquo;Open App Info&rdquo;</li>
                            <li>Tap the three dots (⋮) at the top right</li>
                            <li>Tap &ldquo;Allow restricted settings&rdquo;</li>
                            <li>Come back and turn the permission on</li>
                          </ol>
                          <p className="mt-2 text-[11.5px] text-[var(--text-muted)]">
                            The menu can look slightly different on some phones.
                          </p>
                          <button
                            type="button"
                            onClick={() => void handleOpenAppInfo()}
                            className="mt-3 inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-[12.5px] font-semibold bg-[var(--primary)] text-[var(--on-primary)] hover:bg-[var(--primary-hover)] transition-colors cursor-pointer"
                          >
                            <span>Open App Info</span>
                            <ExternalLink size={13} strokeWidth={2.2} aria-hidden="true" />
                          </button>
                        </div>
                      )}
                    </React.Fragment>
                  );
                })}
              </div>

              {/* Privacy Card above All Set */}
              <div
                data-testid="permissions-privacy-card"
                className="mt-5 rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4 text-left"
              >
                <div className="flex items-center gap-2 mb-2">
                  <Lock size={15} strokeWidth={2.1} className="text-[var(--primary)] shrink-0" aria-hidden="true" />
                  <div
                    style={{ fontSize: "14px", fontWeight: 600, lineHeight: 1.35 }}
                    className="text-[var(--text)]"
                  >
                    Your privacy comes first
                  </div>
                </div>
                <ul className="space-y-1.5 text-[12.5px] leading-relaxed text-[var(--text-muted)] list-disc list-inside">
                  <li>Permissions are used only for the features described here.</li>
                  <li>Your notes and plans are encrypted.</li>
                  <li>Voice and screen sharing work only when you start them, and only to help you.</li>
                  <li>You can turn any permission off anytime in phone settings.</li>
                </ul>
              </div>

              {!embeddedInSettings && (
                <button
                  type="button"
                  className="ff-primary-btn"
                  style={{ marginTop: 20, boxShadow: "none" }}
                  onClick={handleAllSet}
                >
                  All Set
                </button>
              )}
            </div>
          </div>
        </section>
      </div>
    </div>
  );
}
