'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  FIGI_CIRCLE_BG_COLOR,
  FIGI_CIRCLE_RING_COLOR,
  FIGI_CURSOR_SHEET_PATH,
  FIGI_FALLBACK_CLIP,
  FIGI_IDLE_SHEET_PATH,
  FIGI_POOLS,
  FIGI_POSTER_PATH,
  FIGI_TIMINGS,
  getFigiClipMeta,
  type FigiClipId,
} from './figiConfig';

export interface FigiPlayerProps {
  clipId: FigiClipId;
  nextClipId?: FigiClipId | null;
  transitionNonce: number;
  urgent?: boolean;
  ignoreCursor?: boolean;
  fastExit?: boolean;
  isPageActive?: boolean;
  sizePx: number;
  hideRing?: boolean;
  onClipNearEnd?: () => void;
  onClipError?: (brokenClipId: FigiClipId) => void;
  onCursorActiveChange?: (active: boolean) => void;
  onCursorPreempted?: () => void;
  className?: string;
}

interface TransitionRequest {
  clipId: FigiClipId;
  urgent: boolean;
  nonce: number;
}

const FRAME_SIZE = 432;
const IDLE_COLS = 16;
const IDLE_FRAME_COUNT = 192;
const IDLE_CYCLE_LEN = IDLE_FRAME_COUNT * 2 - 2; // 382: 0..191 then 190..1
const CURSOR_COLS = 12;
const FPS = 24;
const FRAME_MS = 1000 / FPS;

/** Blink frame ranges in figi_eyeblink_standup.mp4 (verified visually on contact sheet). */
const IDLE_BLINK_RANGES: ReadonlyArray<readonly [number, number]> = [
  [20, 26],
  [42, 48],
  [103, 109],
  [133, 139],
  [175, 181],
];

function isIdleOpenEyes(frameIdx: number): boolean {
  for (let i = 0; i < IDLE_BLINK_RANGES.length; i += 1) {
    const [start, end] = IDLE_BLINK_RANGES[i];
    if (frameIdx >= start && frameIdx <= end) return false;
  }
  return true;
}

type CursorTarget = 'center' | 'left' | 'right';
type CanvasAnimState =
  | 'idle'
  | 'turn_right'
  | 'hold_right'
  | 'return_right'
  | 'turn_left'
  | 'hold_left'
  | 'return_left';

function isWorkingClipId(id: FigiClipId | null): boolean {
  if (!id) return false;
  return (FIGI_POOLS.working as readonly string[]).includes(id);
}

function findNearestNeutralTime(video: HTMLVideoElement, clipId: FigiClipId): number {
  const meta = getFigiClipMeta(clipId);
  const dur = Number.isFinite(video.duration) && video.duration > 0 ? video.duration : meta.trimEnd;
  const effEnd = Math.min(meta.trimEnd, dur);
  const cur = video.currentTime;
  for (let i = 0; i < meta.neutralTimesSec.length; i += 1) {
    const t = meta.neutralTimesSec[i];
    if (t >= cur + 0.04 && t <= effEnd) {
      return t;
    }
  }
  return effEnd;
}

function isNearNeutralTime(video: HTMLVideoElement, clipId: FigiClipId): boolean {
  const meta = getFigiClipMeta(clipId);
  const cur = video.currentTime;
  for (let i = 0; i < meta.neutralTimesSec.length; i += 1) {
    if (Math.abs(cur - meta.neutralTimesSec[i]) <= 0.08) {
      return true;
    }
  }
  return false;
}

const TYPING_LOOP_FORWARD_END_SEC = 2.667;

function waitForLoopForwardEnd(
  video: HTMLVideoElement,
  maxWaitMs: number,
  isStale: () => boolean
): Promise<void> {
  if (isStale()) return Promise.resolve();
  // Already within ~2 frames of the forward turnaround (exact match to OUTRO start)
  if (Math.abs(video.currentTime - TYPING_LOOP_FORWARD_END_SEC) <= 0.08) {
    return Promise.resolve();
  }
  let needsWrap = video.currentTime > TYPING_LOOP_FORWARD_END_SEC + 0.08;
  try {
    video.playbackRate = 2.0;
  } catch {}
  return new Promise((resolve) => {
    const startAt = performance.now();
    const check = () => {
      if (isStale()) {
        resolve();
        return;
      }
      const t = video.currentTime;
      if (needsWrap && t < 1.5) {
        needsWrap = false;
      }
      if (
        (!needsWrap && t >= TYPING_LOOP_FORWARD_END_SEC - 0.03) ||
        performance.now() - startAt >= maxWaitMs
      ) {
        try {
          video.playbackRate = 1.0;
        } catch {}
        resolve();
        return;
      }
      requestAnimationFrame(check);
    };
    requestAnimationFrame(check);
  });
}

function waitForNeutralPoint(
  video: HTMLVideoElement,
  clipId: FigiClipId,
  maxWaitMs: number,
  isStale: () => boolean
): Promise<void> {
  if (clipId === 'typing_loop') {
    return waitForLoopForwardEnd(video, maxWaitMs, isStale);
  }
  if (isStale() || clipId === 'idle_base' || isNearNeutralTime(video, clipId)) {
    return Promise.resolve();
  }
  const targetT = findNearestNeutralTime(video, clipId);
  const rem = targetT - video.currentTime;
  if (rem > 0.08) {
    try {
      video.playbackRate = rem > 0.75 ? 2.0 : rem > 0.4 ? 1.5 : 1.0;
    } catch {}
  }
  return new Promise((resolve) => {
    const startAt = performance.now();
    const check = () => {
      if (isStale()) {
        resolve();
        return;
      }
      if (
        video.currentTime >= targetT - 0.03 ||
        video.ended ||
        performance.now() - startAt >= maxWaitMs
      ) {
        try {
          video.playbackRate = 1.0;
        } catch {}
        resolve();
        return;
      }
      requestAnimationFrame(check);
    };
    requestAnimationFrame(check);
  });
}

function waitForSeekAndFrame(
  video: HTMLVideoElement,
  targetTime: number,
  isStale: () => boolean
): Promise<void> {
  return new Promise((resolve) => {
    if (isStale()) {
      resolve();
      return;
    }

    let settled = false;
    let fallbackTimer: ReturnType<typeof setTimeout> | null = null;
    let rvfcId: number | null = null;

    const cleanup = () => {
      video.removeEventListener('canplay', onMediaReady);
      video.removeEventListener('seeked', onMediaReady);
      video.removeEventListener('loadeddata', onMediaReady);
      video.removeEventListener('error', finish);
      if (fallbackTimer !== null) {
        clearTimeout(fallbackTimer);
        fallbackTimer = null;
      }
      const vAny = video as unknown as { cancelVideoFrameCallback?: (id: number) => void };
      if (rvfcId !== null && typeof vAny.cancelVideoFrameCallback === 'function') {
        try {
          vAny.cancelVideoFrameCallback(rvfcId);
        } catch {}
        rvfcId = null;
      }
    };

    const finish = () => {
      if (settled) return;
      settled = true;
      cleanup();
      resolve();
    };

    const onMediaReady = () => {
      if (isStale()) {
        finish();
        return;
      }
      if (Math.abs(video.currentTime - targetTime) > 0.08 && video.readyState >= 1) {
        try {
          video.currentTime = targetTime;
        } catch {}
      }
      const vAny = video as unknown as { requestVideoFrameCallback?: (cb: () => void) => number };
      if (typeof vAny.requestVideoFrameCallback === 'function') {
        try {
          rvfcId = vAny.requestVideoFrameCallback(() => finish());
          return;
        } catch {}
      }
      requestAnimationFrame(() => finish());
    };

    if (video.readyState >= 2 && Math.abs(video.currentTime - targetTime) <= 0.08) {
      onMediaReady();
      fallbackTimer = setTimeout(finish, 160);
      return;
    }

    if (video.readyState >= 1 && Math.abs(video.currentTime - targetTime) > 0.08) {
      try {
        video.currentTime = targetTime;
      } catch {}
    }

    video.addEventListener('seeked', onMediaReady, { once: true });
    video.addEventListener('canplay', onMediaReady, { once: true });
    video.addEventListener('loadeddata', onMediaReady, { once: true });
    video.addEventListener('error', finish, { once: true });
    fallbackTimer = setTimeout(finish, FIGI_TIMINGS.frameReadyFallbackMs);
  });
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.decoding = 'async';
    img.onload = () => {
      if (typeof img.decode === 'function') {
        img.decode().catch(() => {}).finally(() => resolve(img));
      } else {
        resolve(img);
      }
    };
    img.onerror = () => reject(new Error(`Failed to load ${src}`));
    img.src = src;
  });
}

export const FigiPlayer = React.memo(function FigiPlayer({
  clipId,
  nextClipId = null,
  transitionNonce,
  urgent = false,
  ignoreCursor = false,
  fastExit = false,
  isPageActive = true,
  sizePx,
  hideRing = false,
  onClipNearEnd,
  onClipError,
  onCursorActiveChange,
  onCursorPreempted,
  className = '',
}: FigiPlayerProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const videoARef = useRef<HTMLVideoElement>(null);
  const videoBRef = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);

  const [posterVisible, setPosterVisible] = useState(true);
  const hasLiveCanvasFrameRef = useRef(false);

  const renderModeRef = useRef<'poster' | 'canvas' | 'video'>('poster');
  const activeSlotRef = useRef<'A' | 'B'>('A');
  const slotClipsRef = useRef<{ A: FigiClipId; B: FigiClipId }>({ A: clipId, B: clipId });
  const activeClipRef = useRef<FigiClipId | null>(null);
  const preloadedClipRef = useRef<FigiClipId | null>(null);
  const nearEndFiredForSlotRef = useRef<string>('');
  const transitionSeqRef = useRef(0);
  const transitionInFlightRef = useRef(false);
  const loopLastTimeRef = useRef(0);
  const loopFastExitFiredRef = useRef(false);
  const unmountedRef = useRef(false);
  const brokenClipsRef = useRef<Set<FigiClipId>>(new Set());

  // Preloaded images for ONE-canvas rendering
  const posterImgRef = useRef<HTMLImageElement | null>(null);
  const idleSheetRef = useRef<HTMLImageElement | null>(null);
  const cursorSheetRef = useRef<HTMLImageElement | null>(null);
  const sheetsLoadedRef = useRef(false);
  const sheetsPromiseRef = useRef<Promise<void> | null>(null);

  // Single draw loop refs (either canvasRafRef OR videoFrameLoopRef is active, never both)
  const canvasRafRef = useRef<number | null>(null);
  const videoRafRef = useRef<number | null>(null);
  const videoRvfcRef = useRef<{ video: HTMLVideoElement; id: number } | null>(null);

  // Idle & cursor state machine refs
  const animStateRef = useRef<CanvasAnimState>('idle');
  const idleStepRef = useRef(0);
  const cursorFrameRef = useRef(0);
  const holdDirRef = useRef<1 | -1>(1);
  const desiredTargetRef = useRef<CursorTarget>('center');
  const pendingSwitchAtRef = useRef<number | null>(null);
  const lastCursorReportedRef = useRef(false);
  const ignoreCursorRef = useRef(ignoreCursor);
  ignoreCursorRef.current = ignoreCursor;
  const fastExitRef = useRef(fastExit);
  fastExitRef.current = fastExit;
  const isPageActiveRef = useRef(isPageActive);
  isPageActiveRef.current = isPageActive;

  // Video preemption for cursor-follow (Rule 4.4)
  const preemptTargetTimeRef = useRef<number | null>(null);

  const onClipNearEndRef = useRef(onClipNearEnd);
  onClipNearEndRef.current = onClipNearEnd;
  const onClipErrorRef = useRef(onClipError);
  onClipErrorRef.current = onClipError;
  const onCursorActiveChangeRef = useRef(onCursorActiveChange);
  onCursorActiveChangeRef.current = onCursorActiveChange;
  const onCursorPreemptedRef = useRef(onCursorPreempted);
  onCursorPreemptedRef.current = onCursorPreempted;
  const nextClipIdRef = useRef<FigiClipId | null>(nextClipId);
  nextClipIdRef.current = nextClipId;

  const getVideoEl = useCallback((slot: 'A' | 'B') => {
    return slot === 'A' ? videoARef.current : videoBRef.current;
  }, []);

  const resolveSafeClip = useCallback((requested: FigiClipId): FigiClipId => {
    if (!brokenClipsRef.current.has(requested)) return requested;
    return FIGI_FALLBACK_CLIP;
  }, []);

  const reportCursorActive = useCallback((active: boolean) => {
    if (lastCursorReportedRef.current !== active) {
      lastCursorReportedRef.current = active;
      onCursorActiveChangeRef.current?.(active);
    }
  }, []);

  const ensureCanvasSize = useCallback((): CanvasRenderingContext2D | null => {
    const canvas = canvasRef.current;
    if (!canvas) return null;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const cssWidth = containerRef.current?.clientWidth || sizePx;
    const targetPx = Math.max(1, Math.round(cssWidth * dpr));
    if (canvas.width !== targetPx || canvas.height !== targetPx) {
      canvas.width = targetPx;
      canvas.height = targetPx;
    }
    return canvas.getContext('2d');
  }, [sizePx]);

  const drawPosterToCanvas = useCallback(() => {
    const img = posterImgRef.current;
    const ctx = ensureCanvasSize();
    const canvas = canvasRef.current;
    if (!img || !ctx || !canvas) return;
    const nw = img.naturalWidth || img.width;
    const nh = img.naturalHeight || img.height;
    if (nw > 0 && nh > nw) {
      // Match object-fit: cover + object-position: 50% 61.7%
      const sy = Math.round((nh - nw) * 0.617);
      ctx.drawImage(img, 0, sy, nw, nw, 0, 0, canvas.width, canvas.height);
    } else {
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    }
  }, [ensureCanvasSize]);

  const drawSheetFrameToCanvas = useCallback(
    (sheetType: 'idle' | 'cursor', frameIndex: number) => {
      const img = sheetType === 'idle' ? idleSheetRef.current : cursorSheetRef.current;
      const ctx = ensureCanvasSize();
      const canvas = canvasRef.current;
      if (!img || !sheetsLoadedRef.current || !ctx || !canvas) return;

      const cols = sheetType === 'idle' ? IDLE_COLS : CURSOR_COLS;
      const col = frameIndex % cols;
      const row = Math.floor(frameIndex / cols);
      const sx = col * FRAME_SIZE;
      const sy = row * FRAME_SIZE;

      ctx.drawImage(img, sx, sy, FRAME_SIZE, FRAME_SIZE, 0, 0, canvas.width, canvas.height);
    },
    [ensureCanvasSize]
  );

  const drawVideoFrameToCanvas = useCallback(
    (video: HTMLVideoElement) => {
      if (video.readyState < 2 || video.videoWidth <= 0) return;
      const ctx = ensureCanvasSize();
      const canvas = canvasRef.current;
      if (!ctx || !canvas) return;
      ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    },
    [ensureCanvasSize]
  );

  const stopAllDrawLoops = useCallback(() => {
    if (canvasRafRef.current !== null) {
      cancelAnimationFrame(canvasRafRef.current);
      canvasRafRef.current = null;
    }
    if (videoRafRef.current !== null) {
      cancelAnimationFrame(videoRafRef.current);
      videoRafRef.current = null;
    }
    if (videoRvfcRef.current !== null) {
      const { video, id } = videoRvfcRef.current;
      const vAny = video as unknown as { cancelVideoFrameCallback?: (cbId: number) => void };
      if (typeof vAny.cancelVideoFrameCallback === 'function') {
        try {
          vAny.cancelVideoFrameCallback(id);
        } catch {}
      }
      videoRvfcRef.current = null;
    }
  }, []);

  const startCanvasLoop = useCallback(
    (initialCursorTarget: CursorTarget = 'center') => {
      stopAllDrawLoops();
      if (!sheetsLoadedRef.current) return;

      renderModeRef.current = 'canvas';
      if (canvasRef.current) {
        canvasRef.current.dataset.figiMode = 'canvas';
        canvasRef.current.dataset.figiClip = 'idle_base';
      }
      preemptTargetTimeRef.current = null;
      idleStepRef.current = 0;
      holdDirRef.current = 1;
      pendingSwitchAtRef.current = null;

      if (initialCursorTarget === 'right' && !ignoreCursorRef.current) {
        animStateRef.current = 'turn_right';
        cursorFrameRef.current = 0;
        reportCursorActive(true);
        drawSheetFrameToCanvas('cursor', 0);
      } else if (initialCursorTarget === 'left' && !ignoreCursorRef.current) {
        animStateRef.current = 'turn_left';
        cursorFrameRef.current = 54;
        reportCursorActive(true);
        drawSheetFrameToCanvas('cursor', 54);
      } else {
        animStateRef.current = 'idle';
        cursorFrameRef.current = 0;
        reportCursorActive(false);
        drawSheetFrameToCanvas('idle', 0);
      }

      let lastTick = performance.now();

      const advanceOneStep = (now: number) => {
        const state = animStateRef.current;
        const desired = ignoreCursorRef.current ? 'center' : desiredTargetRef.current;

        if (state === 'idle') {
          const step = idleStepRef.current;
          const idleFrame = step < IDLE_FRAME_COUNT ? step : IDLE_CYCLE_LEN - step;
          idleStepRef.current = (step + 1) % IDLE_CYCLE_LEN;

          if (desired !== 'center') {
            if (pendingSwitchAtRef.current === null) {
              pendingSwitchAtRef.current = now;
            }
            const waitedMs = now - pendingSwitchAtRef.current;
            if (isIdleOpenEyes(idleFrame) || waitedMs >= FIGI_TIMINGS.cursorOpenEyeWaitMaxMs) {
              pendingSwitchAtRef.current = null;
              reportCursorActive(true);
              if (desired === 'right') {
                animStateRef.current = 'turn_right';
                cursorFrameRef.current = 0;
              } else {
                animStateRef.current = 'turn_left';
                cursorFrameRef.current = 54;
              }
            }
          } else {
            pendingSwitchAtRef.current = null;
          }
          return;
        }

        if (state === 'turn_right') {
          cursorFrameRef.current += 1;
          if (cursorFrameRef.current > 23) {
            if (desired === 'right') {
              animStateRef.current = 'hold_right';
              cursorFrameRef.current = 24;
              holdDirRef.current = 1;
            } else {
              animStateRef.current = 'return_right';
              cursorFrameRef.current = 48;
            }
          }
          return;
        }

        if (state === 'hold_right') {
          if (desired !== 'right') {
            animStateRef.current = 'return_right';
            cursorFrameRef.current = 48;
            return;
          }
          if (cursorFrameRef.current >= 47) holdDirRef.current = -1;
          else if (cursorFrameRef.current <= 24) holdDirRef.current = 1;
          cursorFrameRef.current += holdDirRef.current;
          return;
        }

        if (state === 'return_right') {
          cursorFrameRef.current += 1;
          if (cursorFrameRef.current > 56) {
            if (desired === 'left') {
              animStateRef.current = 'turn_left';
              cursorFrameRef.current = 57;
            } else if (desired === 'right') {
              animStateRef.current = 'turn_right';
              cursorFrameRef.current = 6;
            } else {
              animStateRef.current = 'idle';
              idleStepRef.current = 0;
              reportCursorActive(false);
            }
          }
          return;
        }

        if (state === 'turn_left') {
          cursorFrameRef.current += 1;
          if (cursorFrameRef.current > 66) {
            if (desired === 'left') {
              animStateRef.current = 'hold_left';
              cursorFrameRef.current = 67;
              holdDirRef.current = 1;
            } else {
              animStateRef.current = 'return_left';
              cursorFrameRef.current = 83;
            }
          }
          return;
        }

        if (state === 'hold_left') {
          if (desired !== 'left') {
            animStateRef.current = 'return_left';
            cursorFrameRef.current = 83;
            return;
          }
          if (cursorFrameRef.current >= 82) holdDirRef.current = -1;
          else if (cursorFrameRef.current <= 67) holdDirRef.current = 1;
          cursorFrameRef.current += holdDirRef.current;
          return;
        }

        if (state === 'return_left') {
          cursorFrameRef.current += 1;
          if (cursorFrameRef.current > 95) {
            if (desired === 'right') {
              animStateRef.current = 'turn_right';
              cursorFrameRef.current = 6;
            } else if (desired === 'left') {
              animStateRef.current = 'turn_left';
              cursorFrameRef.current = 57;
            } else {
              animStateRef.current = 'idle';
              idleStepRef.current = 0;
              reportCursorActive(false);
            }
          }
        }
      };

      const renderCurrent = () => {
        if (animStateRef.current === 'idle') {
          const step = idleStepRef.current;
          const idleFrame = step < IDLE_FRAME_COUNT ? step : IDLE_CYCLE_LEN - step;
          drawSheetFrameToCanvas('idle', idleFrame);
        } else {
          drawSheetFrameToCanvas('cursor', cursorFrameRef.current);
        }
        if (!hasLiveCanvasFrameRef.current) {
          hasLiveCanvasFrameRef.current = true;
          setPosterVisible(false);
        }
      };

      // Mark first canvas sheet frame as drawn so poster fades cleanly over 250ms
      hasLiveCanvasFrameRef.current = true;
      setPosterVisible(false);

      const tick = (now: number) => {
        if (unmountedRef.current || renderModeRef.current !== 'canvas') return;
        if (!document.hidden && isPageActiveRef.current) {
          const elapsed = now - lastTick;
          if (elapsed >= FRAME_MS) {
            const steps = Math.min(4, Math.floor(elapsed / FRAME_MS));
            lastTick += steps * FRAME_MS;
            if (now - lastTick > FRAME_MS * 4) {
              lastTick = now;
            }
            for (let i = 0; i < steps; i += 1) {
              advanceOneStep(now);
            }
            renderCurrent();
          }
        } else {
          lastTick = now;
        }
        canvasRafRef.current = requestAnimationFrame(tick);
      };

      canvasRafRef.current = requestAnimationFrame(tick);
    },
    [drawSheetFrameToCanvas, reportCursorActive, stopAllDrawLoops]
  );

  const completeCursorPreemption = useCallback(
    async (videoEl: HTMLVideoElement) => {
      if (unmountedRef.current) return;
      preemptTargetTimeRef.current = null;
      if (!sheetsLoadedRef.current && sheetsPromiseRef.current) {
        await sheetsPromiseRef.current;
      }
      if (unmountedRef.current || !sheetsLoadedRef.current) return;

      transitionSeqRef.current += 1;
      activeClipRef.current = 'idle_base';
      preloadedClipRef.current = null;
      nearEndFiredForSlotRef.current = '';

      const target = ignoreCursorRef.current ? 'center' : desiredTargetRef.current;
      startCanvasLoop(target);

      try {
        videoEl.playbackRate = 1.0;
        videoEl.pause();
        videoEl.currentTime = 0;
      } catch {}

      onCursorPreemptedRef.current?.();
    },
    [startCanvasLoop]
  );

  const startVideoDrawLoop = useCallback(
    (video: HTMLVideoElement) => {
      stopAllDrawLoops();
      renderModeRef.current = 'video';
      if (canvasRef.current) {
        canvasRef.current.dataset.figiMode = 'video';
        canvasRef.current.dataset.figiClip = activeClipRef.current || '';
      }
      drawVideoFrameToCanvas(video);
      if (!video.paused && video.readyState >= 2) {
        hasLiveCanvasFrameRef.current = true;
        setPosterVisible(false);
      } else if (!hasLiveCanvasFrameRef.current) {
        setPosterVisible(true);
      }

      const vAny = video as unknown as {
        requestVideoFrameCallback?: (cb: () => void) => number;
      };

      const onFrame = () => {
        if (unmountedRef.current || renderModeRef.current !== 'video') return;
        if (!document.hidden && isPageActiveRef.current) {
          drawVideoFrameToCanvas(video);
          if (!video.paused && video.readyState >= 2 && !hasLiveCanvasFrameRef.current) {
            hasLiveCanvasFrameRef.current = true;
            setPosterVisible(false);
          }

          // Check cursor-preemption neutral boundary (Rule 4.4) — never preempt when cursor is ignored or during a working clip
          const preemptT = preemptTargetTimeRef.current;
          if (
            !ignoreCursorRef.current &&
            !isWorkingClipId(activeClipRef.current) &&
            preemptT !== null &&
            (video.currentTime >= preemptT - 0.03 || video.ended)
          ) {
            void completeCursorPreemption(video);
            return;
          }

          // Handle typing_loop cycle wraps, fast exit at forward end, and speed-up for exit clips
          if (!transitionInFlightRef.current && activeClipRef.current && activeClipRef.current !== 'idle_base') {
            const curClip = activeClipRef.current;
            if (curClip === 'typing_loop') {
              const curT = video.currentTime;
              if (fastExitRef.current) {
                try {
                  if (video.playbackRate !== 2.0) video.playbackRate = 2.0;
                } catch {}
                if (
                  !loopFastExitFiredRef.current &&
                  curT >= TYPING_LOOP_FORWARD_END_SEC - 0.03 &&
                  curT <= TYPING_LOOP_FORWARD_END_SEC + 0.5
                ) {
                  loopFastExitFiredRef.current = true;
                  onClipNearEndRef.current?.();
                }
              } else if (loopLastTimeRef.current > 4.0 && curT < 1.2) {
                onClipNearEndRef.current?.();
              }
              loopLastTimeRef.current = curT;
            } else if (fastExitRef.current && (curClip === 'typing_intro' || curClip === 'typing_outro')) {
              try {
                if (video.playbackRate !== 1.75) video.playbackRate = 1.75;
              } catch {}
            }
          }
        }
        if (typeof vAny.requestVideoFrameCallback === 'function') {
          videoRvfcRef.current = {
            video,
            id: vAny.requestVideoFrameCallback(onFrame),
          };
        } else {
          videoRafRef.current = requestAnimationFrame(onFrame);
        }
      };

      if (typeof vAny.requestVideoFrameCallback === 'function') {
        videoRvfcRef.current = {
          video,
          id: vAny.requestVideoFrameCallback(onFrame),
        };
      } else {
        videoRafRef.current = requestAnimationFrame(onFrame);
      }
    },
    [completeCursorPreemption, drawVideoFrameToCanvas, stopAllDrawLoops]
  );

  const beginVideoPreemptionIfNeeded = useCallback(() => {
    if (
      ignoreCursorRef.current ||
      renderModeRef.current !== 'video' ||
      preemptTargetTimeRef.current !== null ||
      !activeClipRef.current ||
      activeClipRef.current === 'idle_base' ||
      isWorkingClipId(activeClipRef.current)
    ) {
      return;
    }
    const videoEl = getVideoEl(activeSlotRef.current);
    if (!videoEl) return;

    const targetT = findNearestNeutralTime(videoEl, activeClipRef.current);
    preemptTargetTimeRef.current = targetT;
    const rem = targetT - videoEl.currentTime;
    try {
      videoEl.playbackRate = rem > 0.75 ? 2.0 : rem > 0.4 ? 1.5 : 1.0;
    } catch {}
  }, [getVideoEl]);

  // Preload poster + both sprite sheets once on mount
  useEffect(() => {
    let cancelled = false;
    if (typeof document !== 'undefined') {
      const existingPreload = document.querySelector(
        `link[rel="preload"][href="${FIGI_POSTER_PATH}"]`
      );
      if (!existingPreload) {
        const link = document.createElement('link');
        link.rel = 'preload';
        link.as = 'image';
        link.href = FIGI_POSTER_PATH;
        document.head.appendChild(link);
      }
    }
    void loadImage(FIGI_POSTER_PATH)
      .then((img) => {
        if (cancelled) return;
        posterImgRef.current = img;
        if (renderModeRef.current === 'poster') {
          drawPosterToCanvas();
        }
      })
      .catch(() => {});

    const promise = Promise.all([
      loadImage(FIGI_IDLE_SHEET_PATH),
      loadImage(FIGI_CURSOR_SHEET_PATH),
    ])
      .then(([idleImg, cursorImg]) => {
        if (cancelled) return;
        idleSheetRef.current = idleImg;
        cursorSheetRef.current = cursorImg;
        sheetsLoadedRef.current = true;
      })
      .catch((err) => {
        console.warn('[FigiPlayer] Failed to load sprite sheets:', err);
      });
    sheetsPromiseRef.current = promise;

    return () => {
      cancelled = true;
    };
  }, [drawPosterToCanvas]);

  // Retry video playback on first user gesture if autoplay was blocked
  useEffect(() => {
    const onFirstTap = () => {
      if (renderModeRef.current !== 'video') return;
      const activeEl = getVideoEl(activeSlotRef.current);
      if (activeEl && activeEl.paused && !document.hidden) {
        void activeEl.play().catch(() => {});
      }
    };
    window.addEventListener('pointerdown', onFirstTap, { passive: true });
    return () => window.removeEventListener('pointerdown', onFirstTap);
  }, [getVideoEl]);

  // Pause active video when tab/app or Glory AI page is hidden and resume cleanly when visible (Section 5)
  useEffect(() => {
    const syncVisibilityPlayback = () => {
      if (renderModeRef.current !== 'video') return;
      const activeEl = getVideoEl(activeSlotRef.current);
      if (!activeEl) return;
      if (document.hidden || !isPageActiveRef.current) {
        try {
          activeEl.pause();
        } catch {}
      } else {
        if (activeEl.paused && !hasLiveCanvasFrameRef.current) {
          setPosterVisible(true);
        }
        void activeEl.play().catch(() => {
          if (!hasLiveCanvasFrameRef.current) setPosterVisible(true);
        });
      }
    };
    syncVisibilityPlayback();
    document.addEventListener('visibilitychange', syncVisibilityPlayback);
    return () => document.removeEventListener('visibilitychange', syncVisibilityPlayback);
  }, [getVideoEl, isPageActive]);

  const preloadNextOnHidden = useCallback(
    (nextId: FigiClipId | null) => {
      if (transitionInFlightRef.current) return;
      if (!nextId || nextId === 'idle_base') return;
      const safeNext = resolveSafeClip(nextId);
      if (safeNext === 'idle_base' || preloadedClipRef.current === safeNext) return;
      const hiddenSlot: 'A' | 'B' = activeSlotRef.current === 'A' ? 'B' : 'A';
      const hiddenEl = getVideoEl(hiddenSlot);
      if (!hiddenEl) return;

      const meta = getFigiClipMeta(safeNext);
      hiddenEl.loop = Boolean(meta.loop);
      if (hiddenEl.getAttribute('src') !== meta.path) {
        hiddenEl.src = meta.path;
        hiddenEl.load();
      }
      const seekToTrimStart = () => {
        try {
          if (Math.abs(hiddenEl.currentTime - meta.trimStart) > 0.05) {
            hiddenEl.currentTime = meta.trimStart;
          }
        } catch {}
      };
      if (hiddenEl.readyState >= 1) {
        seekToTrimStart();
      } else {
        hiddenEl.addEventListener('loadedmetadata', seekToTrimStart, { once: true });
      }
      preloadedClipRef.current = safeNext;
      slotClipsRef.current[hiddenSlot] = safeNext;
    },
    [getVideoEl, resolveSafeClip]
  );

  const runTransition = useCallback(
    async (req: TransitionRequest) => {
      const safeTarget = resolveSafeClip(req.clipId);
      const mySeq = ++transitionSeqRef.current;
      const isStale = () => unmountedRef.current || mySeq !== transitionSeqRef.current;
      transitionInFlightRef.current = true;
      if (ignoreCursorRef.current) {
        preemptTargetTimeRef.current = null;
      }

      // Case 1: Switching TO calm idle / cursor canvas ('idle_base')
      if (safeTarget === 'idle_base') {
        if (activeClipRef.current === 'idle_base' && renderModeRef.current === 'canvas') {
          transitionInFlightRef.current = false;
          return;
        }

        const currentSlot = activeSlotRef.current;
        const currentEl = getVideoEl(currentSlot);
        if (req.urgent && activeClipRef.current && activeClipRef.current !== 'idle_base' && currentEl) {
          const waitLimit = isWorkingClipId(activeClipRef.current)
            ? FIGI_TIMINGS.workingNeutralWaitMaxMs
            : FIGI_TIMINGS.neutralWaitMaxMs;
          await waitForNeutralPoint(
            currentEl,
            activeClipRef.current,
            waitLimit,
            isStale
          );
          if (isStale()) return;
        }

        if (!sheetsLoadedRef.current && sheetsPromiseRef.current) {
          await sheetsPromiseRef.current;
          if (isStale()) return;
        }

        if (!sheetsLoadedRef.current) {
          transitionInFlightRef.current = false;
          return;
        }

        requestAnimationFrame(() => {
          if (isStale()) return;
          transitionInFlightRef.current = false;
          activeClipRef.current = 'idle_base';
          preloadedClipRef.current = null;
          nearEndFiredForSlotRef.current = '';

          const initialTarget = ignoreCursorRef.current ? 'center' : desiredTargetRef.current;
          startCanvasLoop(initialTarget);

          [videoARef.current, videoBRef.current].forEach((v) => {
            if (!v) return;
            try {
              v.loop = false;
              v.playbackRate = 1.0;
              v.pause();
              v.currentTime = 0;
            } catch {}
          });
        });
        return;
      }

      // Case 2: Switching TO a video clip (drawn onto the ONE canvas)
      const targetMeta = getFigiClipMeta(safeTarget);
      const fromVideo = renderModeRef.current === 'video';
      const currentSlot = activeSlotRef.current;
      const incomingSlot: 'A' | 'B' = !fromVideo ? 'A' : currentSlot === 'A' ? 'B' : 'A';
      const currentEl = getVideoEl(currentSlot);
      const incomingEl = getVideoEl(incomingSlot);
      if (!incomingEl) {
        transitionInFlightRef.current = false;
        return;
      }

      if (fromVideo && req.urgent && activeClipRef.current && currentEl) {
        const waitLimit = isWorkingClipId(activeClipRef.current)
          ? FIGI_TIMINGS.workingNeutralWaitMaxMs
          : FIGI_TIMINGS.neutralWaitMaxMs;
        await waitForNeutralPoint(
          currentEl,
          activeClipRef.current,
          waitLimit,
          isStale
        );
        if (isStale()) return;
      }

      // Load and decode incoming video's first frame BEFORE switching source
      incomingEl.loop = Boolean(targetMeta.loop);
      if (incomingEl.getAttribute('src') !== targetMeta.path) {
        incomingEl.src = targetMeta.path;
        incomingEl.load();
      }
      slotClipsRef.current[incomingSlot] = safeTarget;
      try {
        incomingEl.playbackRate =
          fastExitRef.current && (safeTarget === 'typing_loop' || safeTarget === 'typing_intro' || safeTarget === 'typing_outro')
            ? safeTarget === 'typing_loop'
              ? 2.0
              : 1.75
            : 1.0;
      } catch {}

      try {
        await incomingEl.play();
      } catch {}
      await waitForSeekAndFrame(incomingEl, targetMeta.trimStart, isStale);
      if (isStale()) return;

      if (incomingEl.readyState < 2 || incomingEl.videoWidth <= 0) {
        transitionInFlightRef.current = false;
        if (!hasLiveCanvasFrameRef.current) {
          setPosterVisible(true);
        }
        return;
      }

      // If coming from idle/cursor canvas, wait briefly for return to neutral open-eye pose
      if (renderModeRef.current === 'canvas') {
        const waitStart = performance.now();
        while (!isStale()) {
          const elapsed = performance.now() - waitStart;
          if (animStateRef.current === 'idle') {
            const step = idleStepRef.current;
            const idleFrame = step < IDLE_FRAME_COUNT ? step : IDLE_CYCLE_LEN - step;
            if (isIdleOpenEyes(idleFrame) || elapsed >= FIGI_TIMINGS.cursorOpenEyeWaitMaxMs) {
              break;
            }
          } else if (elapsed >= 420) {
            break;
          }
          await new Promise((r) => setTimeout(r, 16));
        }
        if (isStale()) return;
      }

      // Atomic swap on the ONE canvas
      requestAnimationFrame(() => {
        if (isStale()) return;
        transitionInFlightRef.current = false;
        activeSlotRef.current = incomingSlot;
        activeClipRef.current = safeTarget;
        preloadedClipRef.current = null;
        nearEndFiredForSlotRef.current = '';
        loopLastTimeRef.current = incomingEl.currentTime;
        loopFastExitFiredRef.current = false;
        preemptTargetTimeRef.current = null;
        reportCursorActive(false);

        startVideoDrawLoop(incomingEl);

        const otherEl = getVideoEl(incomingSlot === 'A' ? 'B' : 'A');
        if (otherEl) {
          try {
            otherEl.loop = false;
            otherEl.playbackRate = 1.0;
            otherEl.pause();
            otherEl.currentTime = 0;
          } catch {}
        }
        if (nextClipIdRef.current) {
          preloadNextOnHidden(nextClipIdRef.current);
        }
      });
    },
    [
      getVideoEl,
      preloadNextOnHidden,
      reportCursorActive,
      resolveSafeClip,
      startCanvasLoop,
      startVideoDrawLoop,
    ]
  );

  // Trigger transition whenever clipId or transitionNonce changes
  useEffect(() => {
    void runTransition({ clipId, urgent, nonce: transitionNonce });
  }, [clipId, transitionNonce, urgent, runTransition]);

  // Preload upcoming clip when idle
  useEffect(() => {
    if (nextClipId) {
      preloadNextOnHidden(nextClipId);
    }
  }, [nextClipId, preloadNextOnHidden]);

  // Desktop-only cursor-follow listeners (active at ALL times except thinking/typing)
  useEffect(() => {
    if (ignoreCursor) {
      desiredTargetRef.current = 'center';
      return;
    }

    const isDesktopPointer =
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(pointer: fine)').matches;

    if (!isDesktopPointer) {
      desiredTargetRef.current = 'center';
      return;
    }

    let idleTimer: ReturnType<typeof setTimeout> | null = null;
    let lastClientX: number | null = null;
    let lastClientY: number | null = null;

    const resetToCenter = () => {
      desiredTargetRef.current = 'center';
    };

    const onMouseMove = (e: MouseEvent) => {
      if (ignoreCursorRef.current || !isPageActiveRef.current || !containerRef.current) return;
      if (
        lastClientX !== null &&
        lastClientY !== null &&
        Math.hypot(e.clientX - lastClientX, e.clientY - lastClientY) < 4
      ) {
        return;
      }
      lastClientX = e.clientX;
      lastClientY = e.clientY;

      const rect = containerRef.current.getBoundingClientRect();
      const cx = rect.left + rect.width / 2;
      const dx = e.clientX - cx;
      const deadZone = rect.width;

      if (idleTimer) clearTimeout(idleTimer);
      idleTimer = setTimeout(resetToCenter, FIGI_TIMINGS.cursorIdleTimeoutMs);

      if (Math.abs(dx) <= deadZone) {
        desiredTargetRef.current = 'center';
      } else {
        desiredTargetRef.current = dx > 0 ? 'right' : 'left';
        // If a movement or greeting is playing, finish to nearest neutral point & switch to cursor
        beginVideoPreemptionIfNeeded();
      }
    };

    const onMouseLeave = () => {
      if (idleTimer) clearTimeout(idleTimer);
      lastClientX = null;
      lastClientY = null;
      resetToCenter();
    };

    window.addEventListener('mousemove', onMouseMove, { passive: true });
    document.addEventListener('mouseleave', onMouseLeave);

    return () => {
      if (idleTimer) clearTimeout(idleTimer);
      window.removeEventListener('mousemove', onMouseMove);
      document.removeEventListener('mouseleave', onMouseLeave);
    };
  }, [ignoreCursor, beginVideoPreemptionIfNeeded]);

  // Cleanup on unmount (handles React Strict Mode double-mount cleanly)
  useEffect(() => {
    unmountedRef.current = false;
    return () => {
      unmountedRef.current = true;
      transitionSeqRef.current += 1;
      stopAllDrawLoops();
      [videoARef.current, videoBRef.current].forEach((v) => {
        if (!v) return;
        try {
          v.playbackRate = 1.0;
          v.pause();
          v.removeAttribute('src');
          v.load();
        } catch {}
      });
    };
  }, [stopAllDrawLoops]);

  const handleTimeUpdate = useCallback((slot: 'A' | 'B', el: HTMLVideoElement) => {
    if (
      transitionInFlightRef.current ||
      renderModeRef.current !== 'video' ||
      activeSlotRef.current !== slot ||
      !activeClipRef.current ||
      activeClipRef.current === 'idle_base' ||
      preemptTargetTimeRef.current !== null
    ) {
      return;
    }
    const meta = getFigiClipMeta(activeClipRef.current);
    if (meta.loop) return;
    const dur = Number.isFinite(el.duration) && el.duration > 0 ? el.duration : meta.trimEnd;
    const effEnd = Math.min(meta.trimEnd, dur);

    if (el.currentTime >= effEnd - 0.04) {
      const fireKey = `${slot}:${activeClipRef.current}`;
      if (nearEndFiredForSlotRef.current === fireKey) return;
      nearEndFiredForSlotRef.current = fireKey;
      onClipNearEndRef.current?.();
    }
  }, []);

  const handleEnded = useCallback(
    (slot: 'A' | 'B') => {
      if (
        transitionInFlightRef.current ||
        renderModeRef.current !== 'video' ||
        activeSlotRef.current !== slot ||
        !activeClipRef.current ||
        activeClipRef.current === 'idle_base'
      ) {
        return;
      }
      if (preemptTargetTimeRef.current !== null) {
        const videoEl = getVideoEl(slot);
        if (videoEl) void completeCursorPreemption(videoEl);
        return;
      }
      const meta = getFigiClipMeta(activeClipRef.current);
      if (meta.loop) return;
      const fireKey = `${slot}:${activeClipRef.current}`;
      if (nearEndFiredForSlotRef.current === fireKey) return;
      nearEndFiredForSlotRef.current = fireKey;
      onClipNearEndRef.current?.();
    },
    [completeCursorPreemption, getVideoEl]
  );

  const handleVideoError = useCallback(
    (slot: 'A' | 'B') => {
      const failedClip = slotClipsRef.current[slot];
      if (failedClip === 'idle_base') return;
      const failedMeta = getFigiClipMeta(failedClip);
      console.warn('[FigiPlayer] Video failed to load:', failedMeta.path);
      brokenClipsRef.current.add(failedClip);
      onClipErrorRef.current?.(failedClip);
      if (activeSlotRef.current === slot) {
        const nextFallback =
          FIGI_POOLS.idleMovements.find((id) => !brokenClipsRef.current.has(id)) ||
          FIGI_FALLBACK_CLIP;
        if (nextFallback !== failedClip) {
          void runTransition({
            clipId: nextFallback,
            urgent: true,
            nonce: Date.now(),
          });
        }
      }
    },
    [runTransition]
  );

  return (
    <div
      ref={containerRef}
      className={className}
      aria-label="Figi assistant"
      style={{
        width: `${sizePx}px`,
        height: `${sizePx}px`,
        minWidth: `${sizePx}px`,
        minHeight: `${sizePx}px`,
        borderRadius: '50%',
        overflow: 'hidden',
        position: 'relative',
        border: hideRing ? 'none' : `2px solid ${FIGI_CIRCLE_RING_COLOR}`,
        backgroundColor: FIGI_CIRCLE_BG_COLOR,
        boxSizing: 'border-box',
        flexShrink: 0,
        userSelect: 'none',
        pointerEvents: 'none',
        transform: 'translateZ(0)',
        WebkitTransform: 'translateZ(0)',
        isolation: 'isolate',
        WebkitMaskImage: '-webkit-radial-gradient(white, black)',
        clipPath: 'circle(50% at 50% 50%)',
      }}
    >
      {/* Hidden video decoders only (never visible; frames drawn onto the single canvas) */}
      <video
        ref={videoARef}
        muted
        playsInline
        preload="auto"
        poster={FIGI_POSTER_PATH}
        controls={false}
        disablePictureInPicture
        aria-hidden="true"
        onPlaying={() => {
          if (activeSlotRef.current === 'A' && videoARef.current) {
            drawVideoFrameToCanvas(videoARef.current);
            hasLiveCanvasFrameRef.current = true;
            setPosterVisible(false);
          }
        }}
        onTimeUpdate={(e) => handleTimeUpdate('A', e.currentTarget)}
        onEnded={() => handleEnded('A')}
        onError={() => handleVideoError('A')}
        style={{
          position: 'absolute',
          left: 0,
          top: 0,
          width: '2px',
          height: '2px',
          opacity: 0,
          zIndex: 0,
          pointerEvents: 'none',
          userSelect: 'none',
        }}
      />
      <video
        ref={videoBRef}
        muted
        playsInline
        preload="auto"
        poster={FIGI_POSTER_PATH}
        controls={false}
        disablePictureInPicture
        aria-hidden="true"
        onPlaying={() => {
          if (activeSlotRef.current === 'B' && videoBRef.current) {
            drawVideoFrameToCanvas(videoBRef.current);
            hasLiveCanvasFrameRef.current = true;
            setPosterVisible(false);
          }
        }}
        onTimeUpdate={(e) => handleTimeUpdate('B', e.currentTarget)}
        onEnded={() => handleEnded('B')}
        onError={() => handleVideoError('B')}
        style={{
          position: 'absolute',
          left: 0,
          top: 0,
          width: '2px',
          height: '2px',
          opacity: 0,
          zIndex: 0,
          pointerEvents: 'none',
          userSelect: 'none',
        }}
      />
      {/* ONE rendering surface for everything */}
      <canvas
        ref={canvasRef}
        style={{
          position: 'absolute',
          inset: 0,
          width: '100%',
          height: '100%',
          zIndex: 2,
          pointerEvents: 'none',
          userSelect: 'none',
        }}
      />
      {/* Immediate poster layer: matches video crop/scale/position; stays on top until first live frame draws, then fades 250ms */}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={FIGI_POSTER_PATH}
        alt=""
        aria-hidden="true"
        loading="eager"
        decoding="sync"
        fetchPriority="high"
        draggable={false}
        style={{
          position: 'absolute',
          inset: 0,
          width: '100%',
          height: '100%',
          objectFit: 'cover',
          objectPosition: '50% 61.7%',
          zIndex: 4,
          pointerEvents: 'none',
          userSelect: 'none',
          opacity: posterVisible ? 1 : 0,
          transition: 'opacity 250ms ease',
        }}
      />
    </div>
  );
});

export default FigiPlayer;
