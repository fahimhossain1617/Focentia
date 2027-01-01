"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Capacitor } from "@capacitor/core";
import { useAppContext } from "../../context/AppContext";
import { useUpdate } from "../../hooks/useUpdate";
import { useSubViewBack } from "../../hooks/useSubViewBack";
import { resolveIsLightTheme } from "../../utils/resolveTheme";
import {
  formatSizeMB,
  formatUpdateHighlights,
  mapErrorToMessage,
  type UpdateErrorCode,
  type UpdateStatus,
} from "../../services/update/UpdateService";
import styles from "./update-popup.module.css";

const INSTALL_PERMISSION_ERROR_TOKENS = [
  "INSTALL_PERMISSION",
  "REQUEST_INSTALL_PACKAGES",
  "MANAGE_UNKNOWN_APP_SOURCES",
  "ALLOW FROM THIS SOURCE",
  "PERMISSION_DENIED",
  "SECURITYEXCEPTION",
];

const ROWS = 8;
const BLOCK_SIZE = 3.6;
const STEP = 6.2;
const MATRIX_HEIGHT = 58;

interface MatrixCell {
  c: number;
  r: number;
  x: number;
  y: number;
  phase: number;
  jitter: number;
  sparkleBias: number;
}

interface TrailSpark {
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  life: number;
  maxLife: number;
  bright: boolean;
}

interface ConfettiParticle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  w: number;
  h: number;
  rot: number;
  vrot: number;
  color: string;
  alpha: number;
  life: number;
  maxLife: number;
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function lerpColor(c1: [number, number, number], c2: [number, number, number], t: number): string {
  const cl = Math.max(0, Math.min(1, t));
  const r = Math.round(lerp(c1[0], c2[0], cl));
  const g = Math.round(lerp(c1[1], c2[1], cl));
  const b = Math.round(lerp(c1[2], c2[2], cl));
  return `rgb(${r},${g},${b})`;
}

/**
 * Resolves the active Focentia theme for the update UI.
 * Strictly defaults to Light Mode when no preference is set or Light Mode is active.
 */
export function useResolvedUpdateDarkTheme(): boolean {
  const { state } = useAppContext();
  const contextIsDark = !resolveIsLightTheme(state.theme?.mode);
  const [domTheme, setDomTheme] = useState<"dark" | "light" | null>(null);

  useEffect(() => {
    if (typeof document === "undefined") return;
    const readDomTheme = (): "dark" | "light" | null => {
      const root = document.documentElement;
      const attr = root.getAttribute("data-theme");
      if (attr === "dark") return "dark";
      if (attr === "light") return "light";
      if (root.classList.contains("dark")) return "dark";
      if (root.classList.contains("light")) return "light";
      return null;
    };

    setDomTheme(readDomTheme());

    const observer = new MutationObserver(() => {
      setDomTheme(readDomTheme());
    });
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["data-theme", "class"],
    });
    return () => observer.disconnect();
  }, []);

  if (domTheme !== null) {
    return domTheme === "dark";
  }
  return contextIsDark;
}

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
    receivedBytes,
    totalBytes,
    errorCode,
    errorMessageBn,
    errorDetail,
    requiresNewApk,
    isPopupOpen,
    startUpdate,
    postponeUpdate,
    retryInstallStagedApk,
    openApkDownload,
  } = useUpdate();

  const isDark = useResolvedUpdateDarkTheme();
  const isDarkRef = useRef(isDark);
  isDarkRef.current = isDark;

  const isNativeAndroid = Capacitor.isNativePlatform();
  const isMandatory = Boolean(manifest?.mandatory);
  const isUpdating =
    status === "downloading" ||
    status === "verifying" ||
    status === "installing" ||
    status === "finalizing";
  const isComplete = status === "ready";
  const isAwaitingInstallPermission = status === "awaiting_install_permission";
  const isError = status === "error";
  const isIdle = !isUpdating && !isComplete && !isError && !isAwaitingInstallPermission;
  const isDismissible = !isMandatory && !isUpdating && !isComplete;

  // Keep DOM mounted briefly during dismiss transition so fade/scale-out plays smoothly
  const [renderedManifest, setRenderedManifest] = useState(manifest);
  const [shouldRenderOverlay, setShouldRenderOverlay] = useState(Boolean(isPopupOpen && manifest));
  const [confettiActive, setConfettiActive] = useState(false);

  useEffect(() => {
    if (manifest) {
      setRenderedManifest(manifest);
    }
  }, [manifest]);

  useEffect(() => {
    if (isPopupOpen && manifest) {
      setShouldRenderOverlay(true);
      return;
    }
    const timer = window.setTimeout(() => {
      setShouldRenderOverlay(false);
    }, 560);
    return () => window.clearTimeout(timer);
  }, [isPopupOpen, manifest]);

  // Android hardware back / browser back handling via shared backNavigationStack:
  // - Dismissible (idle/error): postpones popup cleanly without reload or route change.
  // - Non-cancellable (updating/complete/mandatory): absorbs back press so update cannot be cancelled.
  useSubViewBack({
    active: Boolean(isPopupOpen && manifest),
    subViewName: "focentia-update-popup",
    onBack: () => {
      if (isDismissible) {
        postponeUpdate();
      }
    },
  });

  // Escape key dismissal ONLY when popup is safely dismissible (disabled while updating)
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

  // Refs for Matrix & Confetti Canvases
  const popupShellRef = useRef<HTMLElement | null>(null);
  const matrixCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const confettiCanvasRef = useRef<HTMLCanvasElement | null>(null);

  const matrixStateRef = useRef({
    cols: 48,
    cells: [] as MatrixCell[],
    sparks: [] as TrailSpark[],
    width: 316,
    height: MATRIX_HEIGHT,
    gridStartX: 0,
    gridStartY: 0,
    gridTotalW: 0,
    gridTotalH: 0,
    displayProgress: 0,
    targetProgress: 0,
    isFinishing: false,
    isUpdating: false,
  });

  const confettiStateRef = useRef({
    particles: [] as ConfettiParticle[],
    rafId: null as number | null,
  });

  const celebratedVersionRef = useRef<string | null>(null);

  // Sync live progress target into animation state
  useEffect(() => {
    const ms = matrixStateRef.current;
    ms.isUpdating = isUpdating;
    ms.isFinishing = isComplete;
    if (isComplete) {
      ms.targetProgress = 100;
      ms.displayProgress = 100;
    } else if (isUpdating) {
      const clamped = Math.max(0, Math.min(100, progress));
      ms.targetProgress = Math.max(ms.targetProgress, clamped);
      if (ms.displayProgress < 1) {
        ms.displayProgress = Math.max(1, clamped);
      }
    } else {
      ms.targetProgress = 0;
      ms.displayProgress = 0;
      ms.sparks = [];
    }
  }, [isUpdating, isComplete, progress]);

  // Reset celebration latch when a new update starts or returns to idle
  useEffect(() => {
    if (!isComplete) {
      celebratedVersionRef.current = null;
    }
  }, [isComplete, manifest?.version]);

  const buildMatrixGrid = useCallback(() => {
    const canvas = matrixCanvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const rect = canvas.getBoundingClientRect();
    const mWidth = Math.max(240, rect.width || 316);
    const mHeight = MATRIX_HEIGHT;

    canvas.width = Math.round(mWidth * dpr);
    canvas.height = Math.round(mHeight * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const matrixCols = Math.max(30, Math.floor((mWidth - 4) / STEP));
    const gridTotalW = (matrixCols - 1) * STEP + BLOCK_SIZE;
    const gridTotalH = (ROWS - 1) * STEP + BLOCK_SIZE;
    const gridStartX = (mWidth - gridTotalW) / 2;
    const gridStartY = (mHeight - gridTotalH) / 2;

    const cells: MatrixCell[] = [];
    for (let c = 0; c < matrixCols; c++) {
      for (let r = 0; r < ROWS; r++) {
        cells.push({
          c,
          r,
          x: gridStartX + c * STEP,
          y: gridStartY + r * STEP,
          phase: Math.random() * Math.PI * 2,
          jitter: (Math.random() - 0.5) * 1.45,
          sparkleBias: Math.random(),
        });
      }
    }

    const ms = matrixStateRef.current;
    ms.cols = matrixCols;
    ms.cells = cells;
    ms.sparks = [];
    ms.width = mWidth;
    ms.height = mHeight;
    ms.gridStartX = gridStartX;
    ms.gridStartY = gridStartY;
    ms.gridTotalW = gridTotalW;
    ms.gridTotalH = gridTotalH;
  }, []);

  const drawMatrixFrame = useCallback((nowMs: number) => {
    const canvas = matrixCanvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const ms = matrixStateRef.current;
    if (ms.cells.length === 0) return;

    ctx.clearRect(0, 0, ms.width, ms.height);

    const dark = isDarkRef.current;
    const p = Math.max(0, Math.min(1, ms.displayProgress / 100));
    const finishing = ms.isFinishing;
    const tSec = nowMs * 0.001;

    const emptyColor = dark ? "rgba(155, 182, 232, 0.13)" : "rgba(34, 58, 94, 0.11)";
    const colBodyDeep: [number, number, number] = dark ? [46, 78, 134] : [34, 58, 94];
    const colBodyMid: [number, number, number] = dark ? [74, 115, 197] : [58, 95, 148];
    const colFront: [number, number, number] = dark ? [142, 186, 250] : [96, 139, 204];
    const colHot: [number, number, number] = dark ? [232, 242, 255] : [164, 198, 246];
    const colDoneLeft: [number, number, number] = dark ? [75, 111, 168] : [53, 86, 135];
    const colDoneRight: [number, number, number] = dark ? [147, 180, 230] : [117, 156, 209];

    // 1. Recessed empty matrix dots
    ctx.fillStyle = emptyColor;
    for (let i = 0; i < ms.cells.length; i++) {
      const cell = ms.cells[i];
      ctx.beginPath();
      ctx.roundRect(cell.x, cell.y, BLOCK_SIZE, BLOCK_SIZE, 0.9);
      ctx.fill();
    }

    if (p <= 0.001 && !finishing) return;

    // Overshoot frontier slightly past last column so 100% of every corner block fills completely
    const frontCol = p * (ms.cols + 3.6) - 0.6;
    const frontX = ms.gridStartX + Math.min(ms.cols - 1, Math.max(0, frontCol)) * STEP;
    const midRow = (ROWS - 1) / 2;

    // Spawn trailing backward sparks once momentum builds (ramping up after 20%)
    if (!finishing && p > 0.2 && p < 0.96) {
      const intensity = Math.min(1, (p - 0.2) / 0.45);
      const clampedX = Math.min(ms.gridStartX + ms.gridTotalW, frontX);
      const count = Math.floor(intensity * 3.5);
      for (let i = 0; i < count; i++) {
        if (ms.sparks.length > 75) break;
        const sy = ms.gridStartY + Math.random() * ms.gridTotalH;
        const dirY = (sy - (ms.gridStartY + ms.gridTotalH / 2)) / (ms.gridTotalH / 2);
        ms.sparks.push({
          x: clampedX + (Math.random() - 0.65) * 10,
          y: sy,
          vx: -(0.85 + Math.random() * 2.15),
          vy: dirY * (0.4 + Math.random() * 1.05) + (Math.random() - 0.5) * 0.9,
          size: 2.2 + Math.random() * 1.8,
          life: 0,
          maxLife: 18 + Math.random() * 20,
          bright: Math.random() > 0.38,
        });
      }
    }

    // 2. Light up matrix blocks IN PLACE sequentially (left -> right)
    for (let i = 0; i < ms.cells.length; i++) {
      const cell = ms.cells[i];

      const rowNorm = Math.abs(cell.r - midRow) / midRow;
      const wave =
        Math.sin(cell.r * 0.95 + tSec * 5.2) * 0.75 +
        Math.cos(cell.r * 1.8 - tSec * 3.6) * 0.45 -
        rowNorm * rowNorm * 1.1;

      const cellThreshold = cell.c + cell.jitter - wave;
      const delta = frontCol - cellThreshold;

      if (!finishing && delta < 0) continue;

      if (finishing) {
        const colNorm = cell.c / Math.max(1, ms.cols - 1);
        ctx.fillStyle = lerpColor(colDoneLeft, colDoneRight, colNorm);
        ctx.beginPath();
        ctx.roundRect(cell.x, cell.y, BLOCK_SIZE, BLOCK_SIZE, 0.9);
        ctx.fill();
        continue;
      }

      let fillStyle: string;
      let scale = 1;
      let alpha = 1;

      if (delta < 1.2) {
        const attachT = Math.max(0, Math.min(1, delta / 1.2));
        scale = 0.72 + 0.28 * attachT;
        alpha = 0.45 + 0.55 * attachT;
        const flicker = 0.5 + 0.5 * Math.sin(tSec * 22 + cell.phase);
        fillStyle = lerpColor(colFront, colHot, 0.55 + 0.45 * flicker);
      } else if (delta < 4.5) {
        const coolT = (delta - 1.2) / 3.3;
        const sparkle = cell.sparkleBias > 0.72 && Math.sin(tSec * 16 + cell.phase) > 0.35;
        fillStyle = sparkle ? lerpColor(colFront, colHot, 0.7) : lerpColor(colHot, colBodyMid, coolT);
      } else {
        const bodyNorm = cell.c / Math.max(1, Math.min(ms.cols - 1, frontCol));
        fillStyle = lerpColor(colBodyDeep, colBodyMid, Math.min(1, bodyNorm));
      }

      const drawSize = BLOCK_SIZE * scale;
      const offset = (BLOCK_SIZE - drawSize) / 2;

      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.fillStyle = fillStyle;
      ctx.beginPath();
      ctx.roundRect(cell.x + offset, cell.y + offset, drawSize, drawSize, 0.9);
      ctx.fill();
      ctx.restore();
    }

    // 3. Kinetic trailing pixel-sparks peeling backward from the hot tip
    for (let i = ms.sparks.length - 1; i >= 0; i--) {
      const sp = ms.sparks[i];
      sp.life += 1;
      if (sp.life >= sp.maxLife) {
        ms.sparks.splice(i, 1);
        continue;
      }
      sp.x += sp.vx;
      sp.y += sp.vy;
      sp.vx *= 0.96;
      sp.vy *= 0.96;

      const fade = 1 - sp.life / sp.maxLife;
      ctx.save();
      ctx.globalAlpha = fade * (dark ? 0.88 : 0.72);
      ctx.fillStyle = sp.bright
        ? lerpColor(colFront, colHot, 0.85)
        : lerpColor(colBodyMid, colFront, 0.6);
      ctx.beginPath();
      ctx.roundRect(sp.x, sp.y, sp.size, sp.size, 0.7);
      ctx.fill();
      ctx.restore();
    }
  }, []);

  // Build matrix grid when overlay mounts or resizes
  useEffect(() => {
    if (!shouldRenderOverlay) return;
    buildMatrixGrid();
    const onResize = () => {
      buildMatrixGrid();
      if (matrixStateRef.current.isUpdating || matrixStateRef.current.isFinishing) {
        drawMatrixFrame(performance.now());
      }
    };
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, [shouldRenderOverlay, buildMatrixGrid, drawMatrixFrame]);

  // 60fps RAF loop while updating or finishing (smoothly tracks real progress + wave + sparks)
  useEffect(() => {
    if (!shouldRenderOverlay || (!isUpdating && !isComplete)) return;

    if (matrixStateRef.current.cells.length === 0) {
      buildMatrixGrid();
    }

    if (isComplete) {
      drawMatrixFrame(performance.now());
      return;
    }

    let rafId = 0;
    const loop = (nowMs: number) => {
      const ms = matrixStateRef.current;
      const diff = ms.targetProgress - ms.displayProgress;
      if (Math.abs(diff) < 0.08) {
        ms.displayProgress = ms.targetProgress;
      } else {
        ms.displayProgress += diff * 0.18;
      }
      drawMatrixFrame(nowMs);
      rafId = requestAnimationFrame(loop);
    };

    rafId = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(rafId);
  }, [shouldRenderOverlay, isUpdating, isComplete, isDark, buildMatrixGrid, drawMatrixFrame]);

  // Monochrome Ice-Blue Micro-Confetti Engine (exact reference physics & palettes)
  const launchMicroConfetti = useCallback(() => {
    if (typeof window === "undefined") return;
    setConfettiActive(true);

    requestAnimationFrame(() => {
      const canvas = confettiCanvasRef.current;
      if (!canvas) return;
      const ctx = canvas.getContext("2d");
      if (!ctx) return;

      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = window.innerWidth * dpr;
      canvas.height = window.innerHeight * dpr;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      const rect = popupShellRef.current?.getBoundingClientRect();
      const originX = rect ? rect.left + rect.width / 2 : window.innerWidth / 2;
      const originY = rect ? rect.top + rect.height * 0.28 : window.innerHeight * 0.4;
      const widthSpan = rect ? rect.width * 0.45 : 160;
      const dark = isDarkRef.current;

      const palette = dark
        ? ["#93B4E6", "#B9D1F5", "#6A90CC", "#DCE8FA", "#7FA3DB"]
        : ["#223A5E", "#4A6C9B", "#759CD1", "#A8C3E8", "#355687"];

      const particles: ConfettiParticle[] = [];
      for (let i = 0; i < 36; i++) {
        const angle = -Math.PI / 2 + (Math.random() - 0.5) * 1.95;
        const speed = 2.6 + Math.random() * 4.4;
        particles.push({
          x: originX + (Math.random() - 0.5) * widthSpan,
          y: originY + (Math.random() - 0.5) * 16,
          vx: Math.cos(angle) * speed,
          vy: Math.sin(angle) * speed - 1.2,
          w: 3.5 + Math.random() * 3.5,
          h: 2.2 + Math.random() * 2.2,
          rot: Math.random() * Math.PI * 2,
          vrot: (Math.random() - 0.5) * 0.16,
          color: palette[i % palette.length],
          alpha: 0.85,
          life: 0,
          maxLife: 62 + Math.random() * 30,
        });
      }

      const cs = confettiStateRef.current;
      cs.particles = particles;
      if (cs.rafId !== null) {
        cancelAnimationFrame(cs.rafId);
      }

      const step = () => {
        ctx.clearRect(0, 0, window.innerWidth, window.innerHeight);
        let alive = 0;

        for (let i = 0; i < cs.particles.length; i++) {
          const p = cs.particles[i];
          p.life += 1;
          if (p.life >= p.maxLife) continue;
          alive++;

          p.x += p.vx;
          p.y += p.vy;
          p.vx *= 0.982;
          p.vy = p.vy * 0.982 + 0.11;
          p.rot += p.vrot;

          const fade = 1 - Math.pow(p.life / p.maxLife, 1.8);
          ctx.save();
          ctx.translate(p.x, p.y);
          ctx.rotate(p.rot);
          ctx.globalAlpha = Math.max(0, p.alpha * fade);
          ctx.fillStyle = p.color;
          ctx.beginPath();
          ctx.roundRect(-p.w / 2, -p.h / 2, p.w, p.h, 1.5);
          ctx.fill();
          ctx.restore();
        }

        if (alive > 0) {
          cs.rafId = requestAnimationFrame(step);
        } else {
          ctx.clearRect(0, 0, window.innerWidth, window.innerHeight);
          cs.rafId = null;
          setConfettiActive(false);
        }
      };

      cs.rafId = requestAnimationFrame(step);
    });
  }, []);

  // Trigger micro-confetti once on real 100% completion
  useEffect(() => {
    const versionKey = manifest?.version || renderedManifest?.version || "ready";
    if (isComplete && celebratedVersionRef.current !== versionKey) {
      celebratedVersionRef.current = versionKey;
      launchMicroConfetti();
    }
  }, [isComplete, manifest?.version, renderedManifest?.version, launchMicroConfetti]);

  useEffect(() => {
    const cs = confettiStateRef.current;
    return () => {
      if (cs.rafId !== null) {
        cancelAnimationFrame(cs.rafId);
        cs.rafId = null;
      }
    };
  }, []);

  const activeManifest = manifest || renderedManifest;
  const highlights = useMemo(
    () => (activeManifest ? formatUpdateHighlights(activeManifest) : []),
    [activeManifest]
  );

  if (!shouldRenderOverlay && !confettiActive) {
    return null;
  }

  const targetVersion = activeManifest?.version || "";
  const effectiveTotalBytes = totalBytes > 0 ? totalBytes : activeManifest?.sizeBytes || 0;
  const totalMB = formatSizeMB(effectiveTotalBytes);
  const clampedPct = isComplete ? 100 : Math.max(0, Math.min(100, Math.round(progress)));
  const effectiveReceivedBytes =
    receivedBytes > 0
      ? Math.min(effectiveTotalBytes || receivedBytes, receivedBytes)
      : Math.round((clampedPct / 100) * effectiveTotalBytes);
  const mbDone = formatSizeMB(effectiveReceivedBytes);

  const showInstallGuide = shouldShowInstallPermissionGuide({
    isNativeAndroid,
    status,
    errorCode,
    errorDetail,
  });
  const resolvedErrorMessage = errorCode ? mapErrorToMessage(errorCode, false) : errorMessageBn;

  // Map real backend & native lifecycle states directly to exact UI labels
  let statusText = "Downloading in background…";
  let captionText = `Version ${targetVersion} · ${totalMB} MB`;

  if (isComplete) {
    statusText = "Update complete";
    captionText = `${totalMB} of ${totalMB} MB · Verified`;
  } else if (status === "downloading") {
    statusText = "Downloading in background…";
    captionText = `${mbDone} of ${totalMB} MB · Runs automatically`;
  } else if (status === "verifying" || status === "installing") {
    statusText = "Installing in background…";
    captionText = "Applying update · Cannot be cancelled";
  } else if (status === "finalizing") {
    statusText = "Finalizing update…";
    captionText = "Almost ready · Finishing up";
  } else if (isError) {
    captionText = `Version ${targetVersion} · ${totalMB} MB`;
  } else if (isAwaitingInstallPermission) {
    captionText = `Version ${targetVersion} · Ready to install`;
  }

  // Primary CTA label & handler
  let ctaLabel = "Update Now";
  let ctaDisabled = false;
  let ctaBusy = false;
  let handlePrimaryClick: () => void = () => {
    void startUpdate();
  };

  if (isComplete) {
    ctaLabel = "Updated!";
    ctaDisabled = true;
    ctaBusy = true;
  } else if (isUpdating) {
    ctaLabel = "Updating in Background…";
    ctaDisabled = true;
    ctaBusy = true;
  } else if (isAwaitingInstallPermission) {
    ctaLabel = "Install Now";
    handlePrimaryClick = () => {
      void retryInstallStagedApk();
    };
  } else if (isError) {
    ctaLabel = "Try Again";
    handlePrimaryClick = () => {
      void startUpdate();
    };
  } else if (requiresNewApk && !isNativeAndroid) {
    ctaLabel = "Download New APK";
    handlePrimaryClick = openApkDownload;
  }

  const overlayVisible = Boolean(isPopupOpen && manifest);
  const showProgressArea = isUpdating || isComplete;
  const showHighlights = isIdle;
  const showLater = !isMandatory && (isIdle || isError || isAwaitingInstallPermission);

  return (
    <div
      className={styles.themeScope}
      data-update-theme={isDark ? "dark" : "light"}
    >
      {/* Monochrome Ice-Blue Micro-Confetti Layer */}
      {confettiActive && (
        <canvas
          ref={confettiCanvasRef}
          className={styles.confettiCanvas}
          aria-hidden="true"
        />
      )}

      {/* Sculptural Minimal Update Popup Overlay */}
      {shouldRenderOverlay && activeManifest && (
        <div
          className={`${styles.modalOverlay} ${!overlayVisible ? styles.dismissed : ""}`}
          onClick={(e) => {
            if (e.target === e.currentTarget && isDismissible) {
              postponeUpdate();
            }
          }}
        >
          <main
            ref={popupShellRef}
            className={`${styles.popupShell} ${isComplete ? styles.celebrate : ""}`}
            role="dialog"
            aria-modal="true"
            aria-labelledby="focentia-update-title"
          >
            <div className={styles.cardGlintSweep} aria-hidden="true" />

            <div className={styles.copyBlock}>
              <div className={styles.eyebrowRow}>
                <div className={styles.eyebrow}>Update Required</div>
              </div>

              <div
                className={styles.title}
                id="focentia-update-title"
                role="heading"
                aria-level={2}
              >
                New Version Available
              </div>
              <p className={styles.subtitle}>
                Focentia {targetVersion} brings smoother focus tracking and essential stability
                improvements.
              </p>
            </div>

            {/* Matrix Block-Assembly Progress Bar (Hidden when Idle) */}
            <div className={`${styles.progressArea} ${showProgressArea ? styles.visible : ""}`}>
              <div className={styles.progressHeader}>
                <span className={styles.progressStatus}>{statusText}</span>
                <span className={styles.progressNumber}>{clampedPct}%</span>
              </div>
              <div className={styles.matrixWrap}>
                <canvas ref={matrixCanvasRef} className={styles.matrixCanvas} />
              </div>
            </div>

            {/* Upfront "What's New" Highlights (Shown right above Update Now in Idle) */}
            <section
              className={`${styles.highlightsPanel} ${showHighlights ? styles.visible : ""}`}
              aria-label={`What is new in ${targetVersion}`}
            >
              <div className={styles.highlightsLabel}>What&apos;s New in {targetVersion}</div>
              <ul className={styles.highlightsList}>
                {highlights.map((item, idx) => (
                  <li key={`${idx}-${item}`} className={styles.highlightItem}>
                    <span className={styles.itemDot} aria-hidden="true" />
                    {item}
                  </li>
                ))}
              </ul>
            </section>

            {/* Real Error / Install Permission Notice (Only shown on failure or permission gate) */}
            {isError && (
              <div className={`${styles.noticeBox} ${styles.noticeError}`} role="alert">
                <div className={styles.noticeTitle}>Update could not be completed</div>
                {resolvedErrorMessage && <div>{resolvedErrorMessage}</div>}
                {showInstallGuide && (
                  <div className={styles.installGuide}>
                    <div className={styles.installGuideTitle}>
                      How to enable updates in Settings:
                    </div>
                    <ol className={styles.installGuideList}>
                      <li>Open phone Settings and search for &quot;Install unknown apps&quot;.</li>
                      <li>Select Focentia and turn ON &quot;Allow from this source&quot;.</li>
                      <li>Return to Focentia and tap Try Again.</li>
                    </ol>
                  </div>
                )}
              </div>
            )}

            {isAwaitingInstallPermission && (
              <div className={styles.noticeBox} role="status">
                <div className={styles.noticeTitle}>Permission needed to install</div>
                <div>
                  Enable &quot;Allow from this source&quot; for Focentia, then tap Install Now.
                </div>
                {showInstallGuide && (
                  <div className={styles.installGuide}>
                    <ol className={styles.installGuideList}>
                      <li>Open Settings &rarr; &quot;Install unknown apps&quot;.</li>
                      <li>Choose Focentia and turn ON &quot;Allow from this source&quot;.</li>
                      <li>Return here and tap Install Now.</li>
                    </ol>
                  </div>
                )}
              </div>
            )}

            <div className={styles.ctaWrap}>
              <button
                type="button"
                className={`${styles.ctaBtn} ${ctaBusy ? styles.busy : ""}`}
                disabled={ctaDisabled}
                onClick={handlePrimaryClick}
              >
                {ctaLabel}
              </button>

              <div className={`${styles.laterWrap} ${!showLater ? styles.hidden : ""}`}>
                <button
                  type="button"
                  className={styles.laterLink}
                  onClick={postponeUpdate}
                  disabled={!showLater}
                >
                  Later
                </button>
              </div>
            </div>

            <p className={styles.caption}>{captionText}</p>
          </main>
        </div>
      )}
    </div>
  );
}
