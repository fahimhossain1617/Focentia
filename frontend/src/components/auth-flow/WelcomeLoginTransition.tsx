'use client';

import React, { useEffect, useRef, useState } from 'react';
import { motion, useReducedMotion } from 'motion/react';
import { Check } from 'lucide-react';
import { formatWelcomeHeading } from '@/lib/auth-flow/silkWaveLayout';

export type WelcomePhase =
  | 'pressed'     // 0 - 200ms: Log in button pressed
  | 'entering'    // 200 - 600ms: login blurs & fades back; soft blue glow rises; spinner + "Signing you in" appears
  | 'breathing'   // 600 - 1800ms: glow breathes gently at the bottom
  | 'sweeping'    // 1800 - 2400ms: glow swells into large soft orb, sweeps up & leaves through top
  | 'welcome'     // 2400 - 3900ms (1.5s hold): clean check + Welcome back + English focus line
  | 'fading-out'; // 3900 - 4320ms: fade smoothly into Dashboard

export interface WelcomeLoginTransitionProps {
  name: string;
  isDark?: boolean;
  /** Real async auth status while the animation plays. Defaults to 'success' for legacy callers. */
  authState?: 'pending' | 'success' | 'error';
  onPhaseChange?: (phase: WelcomePhase) => void;
  onComplete: () => void;
}

const EASE_SMOOTH: [number, number, number, number] = [0.22, 1, 0.36, 1];
const EASE_SWEEP: [number, number, number, number] = [0.36, 0, 0.2, 1];

/**
 * Choreographed login welcome transition, supporting both Light and Dark mode.
 * Runs immediately on submit while real auth executes behind it, holding gently
 * in 'breathing' until authState resolves to 'success'.
 */
export default function WelcomeLoginTransition({
  name,
  isDark = false,
  authState = 'success',
  onPhaseChange,
  onComplete,
}: WelcomeLoginTransitionProps) {
  const prefersReducedMotion = useReducedMotion();
  const [phase, setPhase] = useState<WelcomePhase>(() =>
    prefersReducedMotion && authState === 'success' ? 'welcome' : 'pressed'
  );
  const minBreathingReachedRef = useRef(false);
  const sweepStartedRef = useRef(false);
  const authStateRef = useRef(authState);
  const onPhaseChangeRef = useRef(onPhaseChange);
  const onCompleteRef = useRef(onComplete);
  const timersRef = useRef<Array<ReturnType<typeof setTimeout>>>([]);

  useEffect(() => {
    authStateRef.current = authState;
  }, [authState]);

  useEffect(() => {
    onPhaseChangeRef.current = onPhaseChange;
    onCompleteRef.current = onComplete;
  }, [onPhaseChange, onComplete]);

  useEffect(() => {
    onPhaseChangeRef.current?.(phase);
  }, [phase]);

  const startFinishSequence = useRef(() => {});
  startFinishSequence.current = () => {
    if (sweepStartedRef.current) return;
    sweepStartedRef.current = true;
    if (prefersReducedMotion) {
      setPhase('welcome');
      timersRef.current.push(setTimeout(() => setPhase('fading-out'), 1200));
      timersRef.current.push(setTimeout(() => onCompleteRef.current(), 1420));
      return;
    }
    setPhase('sweeping');
    timersRef.current.push(setTimeout(() => setPhase('welcome'), 600));
    timersRef.current.push(setTimeout(() => setPhase('fading-out'), 2100));
    timersRef.current.push(setTimeout(() => onCompleteRef.current(), 2520));
  };

  useEffect(() => {
    const timers = timersRef.current;

    if (prefersReducedMotion) {
      if (authStateRef.current === 'success') {
        startFinishSequence.current();
      } else {
        minBreathingReachedRef.current = true;
        setPhase('breathing');
      }
      return () => {
        timers.forEach(clearTimeout);
        timers.length = 0;
      };
    }

    timers.push(setTimeout(() => setPhase('entering'), 200));
    timers.push(setTimeout(() => setPhase('breathing'), 600));
    timers.push(
      setTimeout(() => {
        minBreathingReachedRef.current = true;
        if (authStateRef.current === 'success') {
          startFinishSequence.current();
        }
      }, 1800)
    );

    return () => {
      timers.forEach(clearTimeout);
      timers.length = 0;
    };
  }, [prefersReducedMotion]);

  useEffect(() => {
    if (authState === 'error') {
      timersRef.current.forEach(clearTimeout);
      timersRef.current.length = 0;
      sweepStartedRef.current = false;
      minBreathingReachedRef.current = false;
      return;
    }
    if (authState === 'success' && minBreathingReachedRef.current) {
      startFinishSequence.current();
    }
  }, [authState]);

  const welcomeHeading = formatWelcomeHeading(name);
  const showSpinner = phase === 'entering' || phase === 'breathing';
  const showGlow = phase === 'entering' || phase === 'breathing' || phase === 'sweeping';
  const showWelcome = phase === 'welcome' || phase === 'fading-out';

  return (
    <motion.div
      data-testid="welcome-login-transition"
      data-phase={phase}
      role="status"
      aria-live="polite"
      initial={{ opacity: 1 }}
      animate={{ opacity: phase === 'fading-out' ? 0 : 1 }}
      transition={{ duration: prefersReducedMotion ? 0.2 : 0.42, ease: EASE_SMOOTH }}
      className="fixed inset-0 z-50 flex items-center justify-center overflow-hidden pointer-events-auto"
    >
      {/* Translucent veil during blur-back & signing-in phases */}
      {!prefersReducedMotion && (
        <motion.div
          aria-hidden="true"
          initial={{ opacity: 0 }}
          animate={{
            opacity:
              phase === 'entering' || phase === 'breathing'
                ? 0.46
                : phase === 'sweeping'
                  ? 0.22
                  : 0,
          }}
          transition={{ duration: 0.4, ease: EASE_SMOOTH }}
          className={`pointer-events-none absolute inset-0 ${
            isDark ? 'bg-[#0A0E1A]' : 'bg-[#E9F1FC]'
          }`}
        />
      )}

      {/* Soft Focentia blue glow */}
      {!prefersReducedMotion && showGlow && (
        <motion.div
          aria-hidden="true"
          data-testid="welcome-blue-glow"
          initial={{ y: '86vh', scale: 0.82, opacity: 0 }}
          animate={
            phase === 'entering'
              ? { y: '42vh', scale: 1.02, opacity: 0.96 }
              : phase === 'breathing'
                ? {
                    y: ['42vh', '38vh', '42vh'],
                    scale: [1.02, 1.12, 1.02],
                    opacity: [0.92, 1, 0.92],
                  }
                : {
                    y: '-118vh',
                    scale: 2.05,
                    opacity: [1, 0.98, 0],
                  }
          }
          transition={
            phase === 'entering'
              ? { duration: 0.4, ease: EASE_SMOOTH }
              : phase === 'breathing'
                ? { duration: 1.2, ease: 'easeInOut', repeat: Infinity }
                : { duration: 0.6, ease: EASE_SWEEP }
          }
          className="pointer-events-none absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 w-[min(155vw,860px)] h-[min(155vw,860px)] rounded-full will-change-transform"
          style={{
            background: isDark
              ? 'radial-gradient(circle at 50% 50%, rgba(58, 103, 176, 0.56) 0%, rgba(138, 174, 224, 0.34) 34%, rgba(27, 42, 68, 0.32) 58%, rgba(10, 14, 26, 0) 76%)'
              : 'radial-gradient(circle at 50% 50%, rgba(58, 103, 176, 0.64) 0%, rgba(138, 174, 224, 0.58) 34%, rgba(210, 224, 242, 0.46) 58%, rgba(210, 224, 242, 0) 76%)',
            filter: 'blur(32px)',
          }}
        >
          <div
            className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 w-[54%] h-[54%] rounded-full"
            style={{
              background: isDark
                ? 'radial-gradient(circle at 50% 50%, rgba(138, 174, 224, 0.48) 0%, rgba(58, 103, 176, 0.32) 44%, rgba(17, 24, 39, 0.14) 76%, rgba(10, 14, 26, 0) 100%)'
                : 'radial-gradient(circle at 50% 50%, rgba(255, 255, 255, 0.72) 0%, rgba(138, 174, 224, 0.54) 44%, rgba(34, 58, 94, 0.18) 76%, rgba(58, 103, 176, 0) 100%)',
              filter: 'blur(16px)',
            }}
          />
        </motion.div>
      )}

      {/* Centered "Signing you in" text during entering/breathing (no spinner/dots) */}
      {!prefersReducedMotion && (
        <motion.div
          data-testid="signing-in-indicator"
          initial={{ opacity: 0, y: 8, scale: 0.96 }}
          animate={
            showSpinner
              ? { opacity: 1, y: 0, scale: 1 }
              : { opacity: 0, y: -8, scale: 0.95 }
          }
          transition={{ duration: 0.28, ease: EASE_SMOOTH }}
          className="relative z-10 inline-flex items-center px-4 py-2 pointer-events-none"
        >
          <span
            className={`text-[16px] font-medium tracking-[-0.012em] ${
              isDark ? 'text-[#F5F7FA]' : 'text-[#223A5E]'
            }`}
          >
            Signing you in
          </span>
        </motion.div>
      )}

      {/* Clean Welcome Screen */}
      {showWelcome && (
        <motion.div
          data-testid="welcome-message-panel"
          initial={
            prefersReducedMotion
              ? { opacity: 1 }
              : { opacity: 0, y: 14, scale: 0.97 }
          }
          animate={{ opacity: 1, y: 0, scale: 1 }}
          transition={{ duration: prefersReducedMotion ? 0.15 : 0.42, ease: EASE_SMOOTH }}
          className="absolute inset-0 z-20 flex flex-col items-center justify-center px-6 text-center"
        >
          <div className="max-w-[540px] w-full flex flex-col items-center gap-5">
            <motion.div
              initial={prefersReducedMotion ? { scale: 1 } : { scale: 0.78, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              transition={{ duration: 0.36, ease: EASE_SMOOTH }}
              className={`focentia-glass-circle relative w-[68px] h-[68px] rounded-full border-2 flex items-center justify-center ${
                isDark ? 'border-[#8AAEE0]/80' : 'border-[#3A67B0]/80'
              }`}
            >
              <div
                aria-hidden="true"
                className={`pointer-events-none absolute inset-[3px] rounded-full border ${
                  isDark ? 'border-white/25' : 'border-white/80'
                }`}
              />
              <Check
                className={`relative z-10 w-[30px] h-[30px] ${
                  isDark ? 'text-[#F5F7FA]' : 'text-[#223A5E]'
                }`}
                strokeWidth={2.6}
                aria-hidden="true"
              />
            </motion.div>

            <div className="space-y-2.5">
              <h1
                data-testid="welcome-heading"
                className={`text-[clamp(28px,6.8vw,44px)] font-medium leading-[1.12] tracking-[-0.028em] text-balance break-words ${
                  isDark ? 'text-[#F5F7FA]' : 'text-[#111827]'
                }`}
              >
                {welcomeHeading}
              </h1>
              <p
                data-testid="welcome-bangla-line"
                lang="bn"
                className={`text-[16px] sm:text-[18px] font-normal leading-[1.6] ${
                  isDark ? 'text-[#8AAEE0]' : 'text-[#3A67B0]'
                }`}
              >
                স্বাগতম! আজও ফোকাস শুরু হোক।
              </p>
            </div>
          </div>
        </motion.div>
      )}
    </motion.div>
  );
}
