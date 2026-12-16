"use client";

import React, { useEffect, useRef, useState } from "react";
import { Capacitor } from "@capacitor/core";
import { useUpdate } from "../../hooks/useUpdate";
import { useTranslation } from "../../hooks/useTranslation";
import {
  getLocalizedReleaseNotes,
  mapErrorToMessage,
  type SimulationScenario,
  type UpdateErrorCode,
  type UpdateStatus,
} from "../../services/update/UpdateService";
import styles from "./update-popup.module.css";

const ORB_SIZE = 30;
const TRACK_PADDING = 2;
const IS_DEV = process.env.NODE_ENV === "development";

const INSTALL_PERMISSION_ERROR_TOKENS = [
  "INSTALL_PERMISSION",
  "REQUEST_INSTALL_PACKAGES",
  "MANAGE_UNKNOWN_APP_SOURCES",
  "ALLOW FROM THIS SOURCE",
  "PERMISSION_DENIED",
  "SECURITYEXCEPTION",
];

/**
 * Show the "Install unknown apps" Settings guide ONLY when install permission is missing
 * or launching the Android PackageInstaller failed due to a permission/launch restriction.
 * Defaults to false for all download, network, storage, checksum, and unknown errors.
 */
export function shouldShowInstallPermissionGuide(params: {
  isNativeAndroid: boolean;
  status: UpdateStatus;
  errorCode?: UpdateErrorCode | null;
  errorDetail?: string | null;
}): boolean {
  if (!params.isNativeAndroid) return false;
  if (params.status === "awaiting_install_permission") return true;
  if (params.status !== "error") return false;

  const detailUpper = (params.errorDetail || "").toUpperCase();
  const codeUpper = (params.errorCode || "").toUpperCase();

  if (
    INSTALL_PERMISSION_ERROR_TOKENS.some(
      (token) => detailUpper.includes(token) || codeUpper.includes(token)
    )
  ) {
    return true;
  }

  if (detailUpper.includes("[INSTALL_LAUNCH_FAILED]")) {
    return !detailUpper.includes("ACTIVITYNOTFOUNDEXCEPTION");
  }

  return false;
}

export default function UpdatePopup() {
  const {
    status,
    manifest,
    progress,
    errorCode,
    errorMessageBn,
    errorDetail,
    requiresNewApk,
    isPopupOpen,
    startUpdate,
    postponeUpdate,
    runInBackground,
    applyAndRestart,
    retryInstallStagedApk,
    openApkDownload,
    simulateScenario,
  } = useUpdate();
  const { lang } = useTranslation();
  const isBn = lang === "bn";
  const resolvedErrorMessage = errorCode ? mapErrorToMessage(errorCode, isBn) : errorMessageBn;

  const isNativeAndroid = Capacitor.isNativePlatform();

  const trackRef = useRef<HTMLDivElement>(null);
  const [trackWidth, setTrackWidth] = useState(280);
  const [devPanelOpen, setDevPanelOpen] = useState(false);
  const [hasReachedEnd, setHasReachedEnd] = useState(false);

  const isMandatory = Boolean(manifest?.mandatory);
  const isDownloading =
    status === "downloading" || status === "verifying" || status === "installing";
  const isAwaitingInstallPermission = status === "awaiting_install_permission";
  const isReady = status === "ready";
  const isError = status === "error";
  const isDismissible = !isMandatory && !isDownloading && !isReady;

  // Measure un-transformed layout width via clientWidth + ResizeObserver for exact endpoints
  useEffect(() => {
    if (!isPopupOpen) return;
    const el = trackRef.current;
    if (!el) return;

    const updateWidth = () => {
      const w = el.clientWidth;
      if (w > 0) setTrackWidth(w);
    };
    updateWidth();

    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(updateWidth);
    observer.observe(el);
    return () => observer.disconnect();
  }, [isPopupOpen]);

  // Allow Escape key to postpone only when popup is safely dismissible
  useEffect(() => {
    if (!isPopupOpen || !isDismissible) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        postponeUpdate();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [isPopupOpen, isDismissible, postponeUpdate]);

  const clampedProgress = isReady
    ? 100
    : Math.max(0, Math.min(100, Math.round(progress)));
  const maxTravel = Math.max(0, trackWidth - ORB_SIZE - TRACK_PADDING * 2);
  const orbTranslateX = (clampedProgress / 100) * maxTravel;
  const fillWidth =
    clampedProgress <= 0
      ? 0
      : Math.min(trackWidth, TRACK_PADDING + orbTranslateX + ORB_SIZE + TRACK_PADDING);

  // Switch Glory to Happy Mode only after the orb physically finishes reaching the end point
  useEffect(() => {
    if (!isReady || clampedProgress < 100) {
      setHasReachedEnd(false);
      return;
    }
    const timer = window.setTimeout(() => {
      setHasReachedEnd(true);
    }, 150);
    return () => window.clearTimeout(timer);
  }, [isReady, clampedProgress]);

  const showHappy = isReady && hasReachedEnd;
  const localizedNotes = manifest ? getLocalizedReleaseNotes(manifest, isBn) : [];
  const showInstallGuide = shouldShowInstallPermissionGuide({
    isNativeAndroid,
    status,
    errorCode,
    errorDetail,
  });

  const installPermissionGuide = showInstallGuide ? (
    <div className={styles.installGuide}>
      <div className={styles.installGuideTitle}>
        {isBn
          ? "সেটিংস থেকে আপডেট পারমিশন চালু করার নিয়ম:"
          : "How to enable updates in Settings:"}
      </div>
      <ol className={styles.installGuideList}>
        <li>
          {isBn
            ? "ফোনের Settings খুলে উপরের Search বারে যান।"
            : "Open phone Settings and tap the Search bar at the top."}
        </li>
        <li>
          {isBn
            ? '"Install unknown apps" লিখে সার্চ করে অপশনটি খুলুন।'
            : 'Search for "Install unknown apps" and open it.'}
        </li>
        <li>
          {isBn
            ? "তালিকা থেকে Focentia খুঁজে বের করে ট্যাপ করুন।"
            : "Find and tap Focentia in the list."}
        </li>
        <li>
          {isBn
            ? '"Allow from this source" অপশনটি ON (চালু) করুন।'
            : 'Turn ON "Allow from this source".'}
        </li>
        <li>
          {isBn
            ? "অ্যাপে ফিরে এসে আবার চেষ্টা করুন / এখন ইনস্টল করো-তে ট্যাপ করুন।"
            : "Return to Focentia and tap Try Again or Install Now."}
        </li>
      </ol>
    </div>
  ) : null;

  const devControls = IS_DEV ? (
    <div className={`${styles.root} ${styles.devWrap}`}>
      {devPanelOpen && (
        <div className={styles.devPanel} role="region" aria-label="OTA Debug Simulator">
          <div className="text-[11px] font-bold opacity-70 px-1 pb-0.5">
            OTA Simulate (Dev Only)
          </div>
          {(
            [
              ["normal", "Simulate Update"],
              ["mandatory", "Mandatory Update"],
              ["checksum_error", "Checksum Failure"],
              ["offline_error", "Offline Error"],
              ["apk_required", "APK Update Required"],
              ["rollback", "Simulate Rollback"],
              ["reset", "Reset OTA State"],
            ] as Array<[SimulationScenario, string]>
          ).map(([scenario, label]) => (
            <button
              key={scenario}
              type="button"
              className={styles.devBtn}
              onClick={() => {
                setDevPanelOpen(false);
                void simulateScenario(scenario);
              }}
            >
              {label}
            </button>
          ))}
        </div>
      )}
      <button
        type="button"
        className={styles.devToggle}
        onClick={() => setDevPanelOpen((prev) => !prev)}
      >
        OTA Test
      </button>
    </div>
  ) : null;

  if (!isPopupOpen || !manifest) {
    return devControls;
  }

  return (
    <>
      <div
        className={`${styles.root} ${styles.backdrop}`}
        role="dialog"
        aria-modal={isDismissible ? "true" : "false"}
        aria-labelledby="focentia-ota-title"
        onClick={(e) => {
          if (e.target === e.currentTarget && isDismissible) {
            postponeUpdate();
          }
        }}
      >
        <div className={styles.card}>
          <div className={styles.header}>
            <h2 id="focentia-ota-title" className={styles.title}>
              {isBn ? "নতুন আপডেট এসেছে" : "New Update Available"}
            </h2>
          </div>

          {!isDownloading && !isReady && localizedNotes.length > 0 && (
            <ul className={styles.notesList}>
              {localizedNotes.slice(0, 3).map((note, idx) => (
                <li key={idx} className={styles.notesItem}>
                  <span className={styles.notesDot} aria-hidden="true" />
                  <span>{note}</span>
                </li>
              ))}
            </ul>
          )}

          {/* Orb + Full-Height Pill Progress Bar */}
          {(!requiresNewApk || isNativeAndroid || isDownloading || isAwaitingInstallPermission) && (
            <div className={styles.progressSection}>
              <div className={styles.rail}>
                <div ref={trackRef} className={styles.track}>
                  <div
                    className={styles.fill}
                    style={{
                      width: `${fillWidth}px`,
                      opacity: clampedProgress > 0 ? 1 : 0,
                    }}
                  />
                </div>

                {/* Moving Orb positioned with GPU translate3d */}
                <div
                  className={styles.orbAnchor}
                  style={{ transform: `translate3d(${orbTranslateX}px, 0, 0)` }}
                  aria-hidden="true"
                >
                  <div
                    className={`${styles.orbMotion} ${
                      isDownloading
                        ? styles.orbMoving
                        : showHappy
                        ? styles.orbCompleted
                        : ""
                    }`}
                  >
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src="/assets/orb_sad.webp"
                      alt=""
                      width={ORB_SIZE}
                      height={ORB_SIZE}
                      className={`${styles.orbImg} ${styles.orbImgSad}`}
                      style={{ opacity: showHappy ? 0 : 1 }}
                    />
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src="/assets/orb_happy.webp"
                      alt=""
                      width={ORB_SIZE}
                      height={ORB_SIZE}
                      className={`${styles.orbImg} ${styles.orbImgHappy}`}
                      style={{ opacity: showHappy ? 1 : 0 }}
                    />
                  </div>
                </div>
              </div>

              {(isDownloading || isReady) && (
                <div className={styles.progressMeta}>
                  <span>
                    {isReady
                      ? (isBn ? "আপডেট সম্পন্ন!" : "Update complete!")
                      : status === "verifying"
                      ? (isBn ? "ফাইল যাচাই হচ্ছে (SHA-256)..." : "Verifying file (SHA-256)...")
                      : status === "installing"
                      ? (isBn ? "ইনস্টলার খোলা হচ্ছে..." : "Opening installer...")
                      : requiresNewApk
                      ? (isBn ? "APK ডাউনলোড হচ্ছে..." : "Downloading APK...")
                      : (isBn ? "আপডেট হচ্ছে..." : "Updating...")}
                  </span>
                  <span className={styles.percentText}>{clampedProgress}%</span>
                </div>
              )}
            </div>
          )}

          {/* Native APK Update Required Message */}
          {requiresNewApk && !isNativeAndroid && !isAwaitingInstallPermission && (
            <div className={styles.statusBanner}>
              {isBn
                ? "এই আপডেটের জন্য নতুন APK ডাউনলোড করতে হবে"
                : "This update requires downloading the latest APK"}
            </div>
          )}

          {isAwaitingInstallPermission && (
            <div className={styles.statusBanner}>
              <div>
                {isBn
                  ? "'Allow from this source' চালু করে নিচের বাটনে ট্যাপ করলেই আপডেট ইনস্টল হবে"
                  : "Enable 'Allow from this source', then tap the button below to install"}
              </div>
              {showInstallGuide && installPermissionGuide}
            </div>
          )}

          {/* Error Banner */}
          {isError && (
            <div className={`${styles.statusBanner} ${styles.statusError}`}>
              <div className="font-semibold">{isBn ? "আপডেট করা যায়নি" : "Update Failed"}</div>
              {resolvedErrorMessage && (
                <div className="mt-0.5 text-[12px] opacity-90">{resolvedErrorMessage}</div>
              )}
              {errorDetail && (
                <div className="mt-1 text-[11px] opacity-70 break-words font-mono">{errorDetail}</div>
              )}
              {showInstallGuide && installPermissionGuide}
            </div>
          )}

          {/* Ready Banner */}
          {isReady && (
            <div className={`${styles.statusBanner} ${styles.statusSuccess}`}>
              {isBn ? "আপডেট সম্পন্ন! অ্যাপ চালু হচ্ছে..." : "Update complete! Restarting app..."}
            </div>
          )}

          {/* Action Buttons */}
          <div className={styles.actions}>
            {isAwaitingInstallPermission ? (
              <>
                <button
                  type="button"
                  className={styles.primaryBtn}
                  onClick={() => void retryInstallStagedApk()}
                >
                  {isBn ? "এখন ইনস্টল করো" : "Install Now"}
                </button>
                {!isMandatory && (
                  <button
                    type="button"
                    className={styles.secondaryBtn}
                    onClick={postponeUpdate}
                  >
                    {isBn ? "পরে" : "Later"}
                  </button>
                )}
              </>
            ) : isDownloading ? (
              !isMandatory ? (
                <button
                  type="button"
                  className={styles.secondaryBtn}
                  onClick={runInBackground}
                >
                  {isBn ? "ব্যাকগ্রাউন্ডে চালান" : "Run in Background"}
                </button>
              ) : null
            ) : isReady ? (
              <button
                type="button"
                className={styles.primaryBtn}
                onClick={() => void applyAndRestart()}
              >
                {isBn ? "চালু করো" : "Restart Now"}
              </button>
            ) : isError ? (
              <>
                <button
                  type="button"
                  className={styles.primaryBtn}
                  onClick={() => void startUpdate()}
                >
                  {isBn ? "আবার চেষ্টা করুন" : "Try Again"}
                </button>
                {!isMandatory && (
                  <button
                    type="button"
                    className={styles.secondaryBtn}
                    onClick={postponeUpdate}
                  >
                    {isBn ? "পরে" : "Later"}
                  </button>
                )}
              </>
            ) : requiresNewApk && !isNativeAndroid ? (
              <>
                <button
                  type="button"
                  className={styles.primaryBtn}
                  onClick={openApkDownload}
                >
                  {isBn ? "নতুন APK ডাউনলোড করুন" : "Download New APK"}
                </button>
                {!isMandatory && (
                  <button
                    type="button"
                    className={styles.secondaryBtn}
                    onClick={postponeUpdate}
                  >
                    {isBn ? "পরে" : "Later"}
                  </button>
                )}
              </>
            ) : (
              <>
                <button
                  type="button"
                  className={styles.primaryBtn}
                  onClick={() => void startUpdate()}
                >
                  {requiresNewApk
                    ? (isBn ? "আপডেট ইনস্টল করো" : "Install Update")
                    : (isBn ? "আপডেট নাও" : "Update Now")}
                </button>
                {!isMandatory && (
                  <button
                    type="button"
                    className={styles.secondaryBtn}
                    onClick={postponeUpdate}
                  >
                    {isBn ? "পরে" : "Later"}
                  </button>
                )}
              </>
            )}
          </div>
        </div>
      </div>

      {devControls}
    </>
  );
}
