'use client';

import React, { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { motion, useReducedMotion } from 'motion/react';
import { CODE_LENGTH } from '@/lib/auth-flow/validation';
import { useVisualViewport } from '@/hooks/useVisualViewport';

export type OtpPhase = 'input' | 'verifying' | 'error' | 'glow' | 'square' | 'lines' | 'circle' | 'done';

export interface VerifyOtpResult {
  ok: boolean;
  error?: string;
  isExpired?: boolean;
  isLocked?: boolean;
}

export interface VerifyEmailOtpProps {
  onVerifyCode: (code: string) => Promise<VerifyOtpResult>;
  onWrongCode: () => void;
  onSuccess: () => void;
  onResendCode?: () => Promise<{ ok: boolean; error?: string }>;
  resendCooldown?: number;
  compact?: boolean;
  isDark?: boolean;
}

const EASE_SMOOTH: [number, number, number, number] = [0.22, 1, 0.36, 1];

// 3x2 grid positions for 6 boxes (46px boxes with 20px gap -> 66px pitch in grid):
// Top row: digit 1 (index 0), digit 2 (index 1), digit 3 (index 2)
// Bottom row: digit 6 (index 5) left, digit 5 (index 4) middle, digit 4 (index 3) right
// Forms a closed perimeter loop with crisp 20px gaps for bridge lines!
const GRID_POSITIONS_6 = [
  { x: -66, y: -33 }, // index 0: top-left
  { x: 0, y: -33 },   // index 1: top-center
  { x: 66, y: -33 },  // index 2: top-right
  { x: 66, y: 33 },   // index 3: bottom-right
  { x: 0, y: 33 },    // index 4: bottom-center
  { x: -66, y: 33 },  // index 5: bottom-left
];

export default function VerifyEmailOtp({
  onVerifyCode,
  onWrongCode,
  onSuccess,
  onResendCode,
  resendCooldown = 0,
  compact = false,
  isDark = false,
}: VerifyEmailOtpProps) {
  const uid = useId().replace(/:/g, '');
  const prefersReducedMotion = useReducedMotion();
  const vp = useVisualViewport();

  const [digits, setDigits] = useState<string[]>(() => Array(CODE_LENGTH).fill(''));
  const [phase, setPhase] = useState<OtpPhase>('input');
  const [focusedIndex, setFocusedIndex] = useState<number | null>(0);
  const [shakeSeq, setShakeSeq] = useState(0);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [resending, setResending] = useState(false);
  const [resendMessage, setResendMessage] = useState<string | null>(null);

  const inputRefs = useRef<Array<HTMLInputElement | null>>([]);
  const timersRef = useRef<Array<ReturnType<typeof setTimeout>>>([]);
  const verifyingRef = useRef(false);
  const serverStatusRef = useRef<'idle' | 'pending' | 'success' | 'error'>('idle');
  const serverErrorRef = useRef<string | null>(null);
  const minCircleReachedRef = useRef(false);
  const isMountedRef = useRef(true);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  // Fit all 6 boxes neatly in one row on small phones (320px/360px+) while preserving exact zip styling
  const boxGeometry = useMemo(() => {
    const boxSize = vp.width < 355 ? 40 : vp.width < 410 ? 44 : 50;
    const gap = vp.width < 355 ? 5 : vp.width < 410 ? 6 : 8;
    const pitch = boxSize + gap;
    const rowPositions = Array.from({ length: CODE_LENGTH }, (_, idx) => ({
      x: (idx - (CODE_LENGTH - 1) / 2) * pitch,
      y: 0,
    }));
    return { boxSize, rowPositions };
  }, [vp.width]);

  const clearTimers = useCallback(() => {
    timersRef.current.forEach((t) => clearTimeout(t));
    timersRef.current = [];
  }, []);

  useEffect(() => {
    const focusTimer = setTimeout(() => {
      inputRefs.current[0]?.focus();
    }, 120);
    return () => {
      clearTimeout(focusTimer);
      clearTimers();
    };
  }, [clearTimers]);

  const finishToDoneAndNavigate = useCallback(() => {
    if (!isMountedRef.current) return;
    clearTimers();
    setFocusedIndex(null);
    setErrorMessage(null);
    setPhase('done');
    // Checkmark draw = 420ms; wait 220ms after completion (within 0.1–0.3s requirement)
    const holdMs = prefersReducedMotion ? 200 : 640;
    const tDone = setTimeout(() => {
      if (!isMountedRef.current) return;
      onSuccess();
    }, holdMs);
    timersRef.current.push(tDone);
  }, [clearTimers, onSuccess, prefersReducedMotion]);

  const handleServerFailure = useCallback(
    (msg: string) => {
      if (!isMountedRef.current) return;
      clearTimers();
      verifyingRef.current = false;
      serverStatusRef.current = 'error';
      minCircleReachedRef.current = false;
      setPhase('error');
      setShakeSeq((s) => s + 1);
      setErrorMessage(msg || 'Incorrect verification code. Please check and try again.');
      onWrongCode();

      const resetTimer = setTimeout(() => {
        if (!isMountedRef.current) return;
        setDigits(Array(CODE_LENGTH).fill(''));
        setPhase('input');
        setFocusedIndex(0);
        inputRefs.current[0]?.focus();
      }, 620);
      timersRef.current.push(resetTimer);
    },
    [clearTimers, onWrongCode]
  );

  const checkCode = useCallback(
    (nextDigits: string[]) => {
      const joined = nextDigits.join('');
      if (joined.length < CODE_LENGTH || verifyingRef.current) return;

      verifyingRef.current = true;
      serverStatusRef.current = 'pending';
      serverErrorRef.current = null;
      minCircleReachedRef.current = false;
      clearTimers();
      setFocusedIndex(null);
      setErrorMessage(null);
      setResendMessage(null);

      // Start the zip choreography IMMEDIATELY together with server verification (no dots/spinner!)
      if (prefersReducedMotion) {
        setPhase('circle');
        minCircleReachedRef.current = true;
      } else {
        // Step 1 (0ms): All 6 boxes light up in blue together
        setPhase('glow');
        // Step 2 (220ms): Move into 3x2 grid
        const t1 = setTimeout(() => {
          if (!isMountedRef.current || serverStatusRef.current === 'error') return;
          setPhase('square');
        }, 220);
        // Step 3 (720ms): Straight bridge lines draw strictly inside facing gaps
        const t2 = setTimeout(() => {
          if (!isMountedRef.current || serverStatusRef.current === 'error') return;
          setPhase('lines');
        }, 720);
        // Step 4 (1060ms): Unified glassy structure rotates smoothly & rounds into frosted circle
        const t3 = setTimeout(() => {
          if (!isMountedRef.current || serverStatusRef.current === 'error') return;
          setPhase('circle');
        }, 1060);
        // Earliest moment tick may draw (1860ms — after first full turn completes)
        const t4 = setTimeout(() => {
          if (!isMountedRef.current) return;
          minCircleReachedRef.current = true;
          if (serverStatusRef.current === 'success') {
            finishToDoneAndNavigate();
          } else if (serverStatusRef.current === 'error') {
            handleServerFailure(serverErrorRef.current || 'Incorrect verification code. Please check and try again.');
          }
        }, 1860);
        timersRef.current.push(t1, t2, t3, t4);
      }

      // Fire server verification concurrently with the animation
      Promise.resolve()
        .then(() => onVerifyCode(joined))
        .then((res) => {
          if (!isMountedRef.current) return;
          if (res.ok) {
            serverStatusRef.current = 'success';
            if (minCircleReachedRef.current) {
              finishToDoneAndNavigate();
            }
          } else {
            const msg = res.error || 'Incorrect verification code. Please check and try again.';
            serverStatusRef.current = 'error';
            serverErrorRef.current = msg;
            handleServerFailure(msg);
          }
        })
        .catch((err: unknown) => {
          if (!isMountedRef.current) return;
          const msg = (err as Error)?.message || 'Verification failed. Please try again.';
          serverStatusRef.current = 'error';
          serverErrorRef.current = msg;
          handleServerFailure(msg);
        });
    },
    [clearTimers, finishToDoneAndNavigate, handleServerFailure, onVerifyCode, prefersReducedMotion]
  );

  const handleChange = (index: number, raw: string) => {
    if (phase !== 'input' && phase !== 'error') return;
    const cleaned = raw.replace(/\D/g, '');
    if (!cleaned) {
      const next = [...digits];
      next[index] = '';
      setDigits(next);
      return;
    }

    if (errorMessage) setErrorMessage(null);
    const next = [...digits];
    if (cleaned.length > 1) {
      const chars = cleaned.slice(0, CODE_LENGTH).split('');
      for (let i = 0; i < CODE_LENGTH; i += 1) {
        next[i] = chars[i] ?? '';
      }
      setDigits(next);
      const nextEmpty = next.findIndex((d) => !d);
      if (nextEmpty !== -1) {
        inputRefs.current[nextEmpty]?.focus();
      } else {
        inputRefs.current[CODE_LENGTH - 1]?.blur();
        void checkCode(next);
      }
      return;
    }

    next[index] = cleaned;
    setDigits(next);
    if (index < CODE_LENGTH - 1) {
      inputRefs.current[index + 1]?.focus();
    } else {
      inputRefs.current[index]?.blur();
      void checkCode(next);
    }
  };

  const handleKeyDown = (index: number, e: React.KeyboardEvent<HTMLInputElement>) => {
    if (phase !== 'input' && phase !== 'error') return;
    if (e.key === 'Backspace') {
      e.preventDefault();
      if (errorMessage) setErrorMessage(null);
      const next = [...digits];
      if (next[index]) {
        next[index] = '';
        setDigits(next);
      } else if (index > 0) {
        next[index - 1] = '';
        setDigits(next);
        inputRefs.current[index - 1]?.focus();
      }
    } else if (e.key === 'ArrowLeft' && index > 0) {
      e.preventDefault();
      inputRefs.current[index - 1]?.focus();
    } else if (e.key === 'ArrowRight' && index < CODE_LENGTH - 1) {
      e.preventDefault();
      inputRefs.current[index + 1]?.focus();
    }
  };

  const handlePaste = (e: React.ClipboardEvent<HTMLInputElement>) => {
    if (phase !== 'input' && phase !== 'error') return;
    e.preventDefault();
    const pasted = e.clipboardData.getData('text').replace(/\D/g, '').slice(0, CODE_LENGTH);
    if (!pasted) return;
    if (errorMessage) setErrorMessage(null);
    const next = Array(CODE_LENGTH).fill('');
    for (let i = 0; i < pasted.length; i += 1) {
      next[i] = pasted[i];
    }
    setDigits(next);
    if (pasted.length === CODE_LENGTH) {
      inputRefs.current[CODE_LENGTH - 1]?.blur();
      void checkCode(next);
    } else {
      inputRefs.current[Math.min(pasted.length, CODE_LENGTH - 1)]?.focus();
    }
  };

  const handleResendClick = async () => {
    if (!onResendCode || resendCooldown > 0 || resending) return;
    setResending(true);
    setErrorMessage(null);
    setResendMessage(null);
    try {
      const res = await onResendCode();
      if (res.ok) {
        setDigits(Array(CODE_LENGTH).fill(''));
        setPhase('input');
        setFocusedIndex(0);
        setResendMessage('A new 6-digit code has been sent.');
        setTimeout(() => inputRefs.current[0]?.focus(), 80);
      } else {
        setErrorMessage(res.error || 'Could not resend code. Please try again.');
      }
    } catch (err: unknown) {
      setErrorMessage((err as Error)?.message || 'Failed to resend code.');
    } finally {
      setResending(false);
    }
  };

  const isMorphing =
    phase === 'glow' ||
    phase === 'square' ||
    phase === 'lines' ||
    phase === 'circle' ||
    phase === 'done';
  const showSquarePositions =
    phase === 'square' || phase === 'lines' || phase === 'circle' || phase === 'done';
  const showUnifiedShape = phase === 'circle' || phase === 'done';

  const beamGradId = `otp-beam-${uid}`;
  const bridgeGradId = `otp-bridge-${uid}`;
  const activeBoxSize = showSquarePositions ? 46 : boxGeometry.boxSize;
  const activeHalf = activeBoxSize / 2;

  return (
    <div
      className={`w-full flex flex-col items-center ${compact ? 'gap-3 py-1' : 'gap-4 py-1.5'}`}
      data-testid="verify-email-otp"
      data-otp-phase={phase}
      data-otp-length={CODE_LENGTH}
      data-focused-index={focusedIndex === null ? 'none' : String(focusedIndex)}
    >
      {/* Choreography stage: 6 glassy boxes -> 3x2 grid -> gap-only middle bridges -> rotating glassy circle -> tick */}
      <motion.div
        key={`shake-${shakeSeq}`}
        animate={
          phase === 'error' && !prefersReducedMotion
            ? { x: [0, -10, 10, -7, 7, -3, 3, 0] }
            : { x: 0 }
        }
        transition={{ duration: 0.44, ease: 'easeInOut' }}
        className={`relative w-full ${compact ? 'h-[132px]' : 'h-[144px]'} flex items-center justify-center`}
      >
        {/* Step 3: Straight bridges strictly inside the 20px gaps between facing box edges in 3x2 grid (178 x 112) */}
        {(phase === 'lines' || phase === 'circle') && (
          <svg
            viewBox="0 0 178 112"
            width="178"
            height="112"
            className="absolute pointer-events-none z-20"
            aria-hidden="true"
            data-testid="otp-gap-bridges"
          >
            <defs>
              <linearGradient
                id={bridgeGradId}
                gradientUnits="userSpaceOnUse"
                x1="0"
                y1="0"
                x2="178"
                y2="112"
              >
                <stop offset="0%" stopColor={isDark ? '#8AAEE0' : '#3A67B0'} />
                <stop offset="50%" stopColor="#6B98D4" />
                <stop offset="100%" stopColor={isDark ? '#8AAEE0' : '#3A67B0'} />
              </linearGradient>
            </defs>

            {/* Top left -> top middle (46..66 at y=23) */}
            <motion.line
              x1="46"
              y1="23"
              x2="66"
              y2="23"
              stroke={`url(#${bridgeGradId})`}
              strokeWidth="3"
              strokeLinecap="round"
              initial={{ pathLength: 0, opacity: 1 }}
              animate={{ pathLength: 1, opacity: phase === 'circle' ? 0 : 1 }}
              transition={{ duration: 0.28, ease: EASE_SMOOTH }}
            />
            {/* Top middle -> top right (112..132 at y=23) */}
            <motion.line
              x1="112"
              y1="23"
              x2="132"
              y2="23"
              stroke={`url(#${bridgeGradId})`}
              strokeWidth="3"
              strokeLinecap="round"
              initial={{ pathLength: 0, opacity: 1 }}
              animate={{ pathLength: 1, opacity: phase === 'circle' ? 0 : 1 }}
              transition={{ duration: 0.28, ease: EASE_SMOOTH }}
            />
            {/* Top right -> bottom right (x=155, y=46..66) */}
            <motion.line
              x1="155"
              y1="46"
              x2="155"
              y2="66"
              stroke={`url(#${bridgeGradId})`}
              strokeWidth="3"
              strokeLinecap="round"
              initial={{ pathLength: 0, opacity: 1 }}
              animate={{ pathLength: 1, opacity: phase === 'circle' ? 0 : 1 }}
              transition={{ duration: 0.28, ease: EASE_SMOOTH }}
            />
            {/* Bottom right -> bottom middle (132..112 at y=89) */}
            <motion.line
              x1="132"
              y1="89"
              x2="112"
              y2="89"
              stroke={`url(#${bridgeGradId})`}
              strokeWidth="3"
              strokeLinecap="round"
              initial={{ pathLength: 0, opacity: 1 }}
              animate={{ pathLength: 1, opacity: phase === 'circle' ? 0 : 1 }}
              transition={{ duration: 0.28, ease: EASE_SMOOTH }}
            />
            {/* Bottom middle -> bottom left (66..46 at y=89) */}
            <motion.line
              x1="66"
              y1="89"
              x2="46"
              y2="89"
              stroke={`url(#${bridgeGradId})`}
              strokeWidth="3"
              strokeLinecap="round"
              initial={{ pathLength: 0, opacity: 1 }}
              animate={{ pathLength: 1, opacity: phase === 'circle' ? 0 : 1 }}
              transition={{ duration: 0.28, ease: EASE_SMOOTH }}
            />
            {/* Bottom left -> top left (x=23, y=66..46) */}
            <motion.line
              x1="23"
              y1="66"
              x2="23"
              y2="46"
              stroke={`url(#${bridgeGradId})`}
              strokeWidth="3"
              strokeLinecap="round"
              initial={{ pathLength: 0, opacity: 1 }}
              animate={{ pathLength: 1, opacity: phase === 'circle' ? 0 : 1 }}
              transition={{ duration: 0.28, ease: EASE_SMOOTH }}
            />
          </svg>
        )}

        {/* Step 4 & 5: Connected 3x2 structure rotates smoothly & morphs into frosted glass circle + tick */}
        {showUnifiedShape && (
          <motion.div
            initial={{
              width: 178,
              height: 112,
              borderRadius: 24,
              rotate: 0,
              opacity: 0.85,
            }}
            animate={
              phase === 'circle'
                ? {
                    width: 92,
                    height: 92,
                    borderRadius: 999,
                    rotate: [0, 360],
                    opacity: 1,
                  }
                : phase === 'done'
                  ? {
                      width: 92,
                      height: 92,
                      borderRadius: 999,
                      rotate: 0,
                      opacity: 1,
                    }
                  : {}
            }
            transition={
              phase === 'circle'
                ? {
                    width: { duration: prefersReducedMotion ? 0.15 : 0.72, ease: EASE_SMOOTH },
                    height: { duration: prefersReducedMotion ? 0.15 : 0.72, ease: EASE_SMOOTH },
                    borderRadius: { duration: prefersReducedMotion ? 0.15 : 0.72, ease: EASE_SMOOTH },
                    opacity: { duration: 0.25, ease: EASE_SMOOTH },
                    rotate: prefersReducedMotion
                      ? { duration: 0.15 }
                      : { duration: 1.05, ease: 'linear', repeat: Infinity },
                  }
                : {
                    duration: prefersReducedMotion ? 0.15 : 0.3,
                    ease: EASE_SMOOTH,
                  }
            }
            className={`focentia-glass-circle absolute z-30 border-[2.5px] ${
              isDark ? 'border-[#8AAEE0]/85' : 'border-[#3A67B0]/85'
            } flex items-center justify-center`}
            data-testid="otp-glass-circle"
          >
            <div
              aria-hidden="true"
              className={`pointer-events-none absolute inset-[3px] rounded-full border ${
                isDark ? 'border-white/25' : 'border-white/80'
              }`}
            />
            {phase === 'done' && (
              <svg
                viewBox="0 0 44 44"
                width="44"
                height="44"
                fill="none"
                aria-hidden="true"
                className="relative z-10 overflow-visible"
              >
                <motion.path
                  d="M11 23 L19 31 L33 14"
                  stroke={isDark ? '#F5F7FA' : '#223A5E'}
                  strokeWidth="4.2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  initial={{ pathLength: 0 }}
                  animate={{ pathLength: 1 }}
                  transition={{ duration: prefersReducedMotion ? 0.1 : 0.42, ease: EASE_SMOOTH }}
                />
              </svg>
            )}
          </motion.div>
        )}

        {/* Six frosted glassmorphism OTP boxes — single orbiting border beam ONLY on focused box */}
        {digits.map((digit, index) => {
          const pos = showSquarePositions
            ? GRID_POSITIONS_6[index]
            : boxGeometry.rowPositions[index];
          const isError = phase === 'error';
          const isBlueGlow =
            phase === 'glow' || phase === 'square' || phase === 'lines' || phase === 'verifying';
          const isFocused = focusedIndex === index && !isError && !isMorphing && phase !== 'verifying';

          return (
            <motion.div
              key={index}
              initial={false}
              animate={{
                x: pos.x,
                y: pos.y,
                width: activeBoxSize,
                height: activeBoxSize,
                scale: showUnifiedShape ? 0.55 : isBlueGlow ? 1.02 : isFocused ? 1.03 : 1,
                opacity: showUnifiedShape ? 0 : 1,
              }}
              transition={{
                x: { duration: 0.5, ease: EASE_SMOOTH },
                y: { duration: 0.5, ease: EASE_SMOOTH },
                width: { duration: 0.35, ease: EASE_SMOOTH },
                height: { duration: 0.35, ease: EASE_SMOOTH },
                scale: { duration: 0.24, ease: EASE_SMOOTH },
                opacity: { duration: 0.26, ease: EASE_SMOOTH },
              }}
              className={`focentia-glass-otp absolute rounded-[14px] flex items-center justify-center transition-shadow duration-200 ${
                isFocused
                  ? isDark
                    ? 'shadow-[0_12px_26px_-10px_rgba(138,174,224,0.34),inset_0_1.5px_1px_rgba(255,255,255,0.2)]'
                    : 'shadow-[0_12px_26px_-10px_rgba(58,103,176,0.34),inset_0_1.5px_1px_rgba(255,255,255,0.98)]'
                  : isBlueGlow
                    ? isDark
                      ? 'shadow-[0_10px_24px_-10px_rgba(138,174,224,0.38),inset_0_1px_2px_rgba(255,255,255,0.22)]'
                      : 'shadow-[0_10px_24px_-10px_rgba(58,103,176,0.38),inset_0_1px_2px_rgba(255,255,255,0.95)]'
                    : ''
              }`}
              style={{
                width: activeBoxSize,
                height: activeBoxSize,
                background: isError
                  ? isDark
                    ? 'linear-gradient(155deg, rgba(127, 29, 29, 0.58) 0%, rgba(69, 10, 10, 0.72) 100%)'
                    : 'linear-gradient(155deg, rgba(254, 242, 242, 0.92) 0%, rgba(254, 226, 226, 0.72) 100%)'
                  : isBlueGlow
                    ? isDark
                      ? 'linear-gradient(155deg, rgba(58, 103, 176, 0.52) 0%, rgba(27, 42, 68, 0.85) 100%)'
                      : 'linear-gradient(155deg, rgba(229, 237, 248, 0.92) 0%, rgba(196, 217, 246, 0.65) 100%)'
                    : undefined,
              }}
            >
              <svg
                viewBox="0 0 56 56"
                width="100%"
                height="100%"
                className="absolute inset-0 pointer-events-none overflow-visible"
                aria-hidden="true"
              >
                <defs>
                  <linearGradient id={`${beamGradId}-${index}`} x1="0%" y1="0%" x2="100%" y2="100%">
                    <stop offset="0%" stopColor={isDark ? '#8AAEE0' : '#3A67B0'} />
                    <stop offset="52%" stopColor={isDark ? '#D2E0F2' : '#8AAEE0'} />
                    <stop offset="100%" stopColor={isDark ? '#8AAEE0' : '#3A67B0'} />
                  </linearGradient>
                </defs>

                <rect
                  x="1"
                  y="1"
                  width="54"
                  height="54"
                  rx="14"
                  ry="14"
                  fill="none"
                  stroke={
                    isError
                      ? isDark
                        ? '#EF4444'
                        : '#DC2626'
                      : isBlueGlow
                        ? isDark
                          ? '#8AAEE0'
                          : '#3A67B0'
                        : isFocused
                          ? isDark
                            ? 'rgba(138, 174, 224, 0.55)'
                            : 'rgba(138, 174, 224, 0.65)'
                          : isDark
                            ? 'rgba(138, 174, 224, 0.24)'
                            : 'rgba(205, 220, 240, 0.92)'
                  }
                  strokeWidth={isError || isBlueGlow ? '2' : '1.4'}
                />

                {isFocused && (
                  <rect
                    x="1"
                    y="1"
                    width="54"
                    height="54"
                    rx="14"
                    ry="14"
                    pathLength="232"
                    fill="none"
                    stroke={`url(#${beamGradId}-${index})`}
                    strokeWidth="2.4"
                    strokeLinecap="round"
                    className="focentia-otp-beam"
                    data-testid={`otp-active-beam-${index}`}
                  />
                )}
              </svg>

              <input
                ref={(el) => {
                  inputRefs.current[index] = el;
                }}
                type="text"
                inputMode="numeric"
                pattern="[0-9]*"
                autoComplete={index === 0 ? 'one-time-code' : 'off'}
                maxLength={CODE_LENGTH}
                value={digit}
                disabled={isMorphing || phase === 'verifying'}
                onFocus={() => setFocusedIndex(index)}
                onBlur={() => setFocusedIndex((prev) => (prev === index ? null : prev))}
                onChange={(e) => handleChange(index, e.target.value)}
                onKeyDown={(e) => handleKeyDown(index, e)}
                onPaste={handlePaste}
                aria-label={`Verification digit ${index + 1}`}
                aria-invalid={isError}
                style={{ fontSize: activeHalf >= 24 ? '21px' : '19px' }}
                className={`ff-flow-input relative z-10 w-full h-full bg-transparent text-center font-medium tabular-nums rounded-[14px] focus:outline-none ${
                  isError
                    ? isDark
                      ? 'text-[#FCA5A5]'
                      : 'text-[#DC2626]'
                    : isBlueGlow
                      ? isDark
                        ? 'text-[#F5F7FA]'
                        : 'text-[#223A5E]'
                      : 'text-[var(--text)]'
                }`}
              />
            </motion.div>
          );
        })}
      </motion.div>

      {/* Error message / Resend control — NO dots or spinner during verification (the zip morph IS the loader) */}
      {phase === 'done' ? (
        <motion.p
          initial={prefersReducedMotion ? { opacity: 1 } : { opacity: 0, y: 6 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.3, ease: EASE_SMOOTH }}
          className="text-[21px] font-medium tracking-[-0.015em] text-[var(--card-ink)]"
          data-testid="otp-success-text"
        >
          You’re in!
        </motion.p>
      ) : isMorphing ? (
        <div
          className="w-full flex flex-col items-center justify-center min-h-[44px]"
          data-testid="otp-verifying-state"
          role="status"
          aria-live="polite"
          aria-label="Verifying code"
        />
      ) : (
        <div className="w-full flex flex-col items-center gap-2 text-center">
          {errorMessage && (
            <p
              data-testid="otp-error"
              role="alert"
              className="text-[12.5px] leading-[1.35] text-[var(--error)]"
            >
              {errorMessage}
            </p>
          )}
          {resendMessage && !errorMessage && (
            <p className="text-[12.5px] leading-[1.35] text-[var(--fg-accent)]">
              {resendMessage}
            </p>
          )}
          {onResendCode && (
            <button
              type="button"
              onClick={handleResendClick}
              disabled={resendCooldown > 0 || resending}
              data-testid="resend-otp-btn"
              className={`focentia-focus min-h-[38px] px-3 text-[13.5px] font-medium transition-colors tabular-nums ${
                resendCooldown > 0 || resending
                  ? 'text-[var(--muted)] opacity-70 cursor-not-allowed'
                  : 'text-[var(--fg-accent)] hover:opacity-80 cursor-pointer'
              }`}
            >
              {resending
                ? 'Sending code…'
                : resendCooldown > 0
                  ? `Resend code (${resendCooldown}s)`
                  : 'Resend code'}
            </button>
          )}
        </div>
      )}
    </div>
  );
}
