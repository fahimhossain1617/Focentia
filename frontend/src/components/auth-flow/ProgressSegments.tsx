'use client';

import React from 'react';
import { motion, useReducedMotion } from 'motion/react';
import { ArrowLeft } from 'lucide-react';

export interface ProgressSegmentsProps {
  /** 1 = Name, 2 = Date of birth, 3 = Log in */
  currentStep: 1 | 2 | 3;
}

const EASE_SMOOTH: [number, number, number, number] = [0.22, 1, 0.36, 1];

export default function ProgressSegments({ currentStep }: ProgressSegmentsProps) {
  const prefersReducedMotion = useReducedMotion();

  return (
    <motion.div
      initial={
        prefersReducedMotion
          ? { opacity: 0 }
          : { opacity: 0, filter: 'blur(12px)' }
      }
      animate={{ opacity: 1, filter: 'blur(0px)' }}
      transition={{ duration: 0.3, delay: prefersReducedMotion ? 0 : 0.15, ease: EASE_SMOOTH }}
      className="w-full"
    >
      {/* Three thin progress segments: 3px height, rounded, 6px gap */}
      <div
        className="w-full grid grid-cols-3 gap-[6px]"
        role="progressbar"
        aria-label="Onboarding progress"
        aria-valuemin={1}
        aria-valuemax={3}
        aria-valuenow={currentStep}
      >
        {[1, 2, 3].map((segment) => {
          const filled = segment <= currentStep;
          return (
            <div
              key={segment}
              className="h-[3px] w-full rounded-full bg-[var(--border)] overflow-hidden"
            >
              <motion.div
                initial={false}
                animate={{ scaleX: filled ? 1 : 0 }}
                transition={{
                  duration: prefersReducedMotion ? 0.1 : 0.35,
                  ease: EASE_SMOOTH,
                }}
                style={{ transformOrigin: 'left center' }}
                className="h-full w-full rounded-full bg-[var(--primary)]"
              />
            </div>
          );
        })}
      </div>
    </motion.div>
  );
}

export interface FixedBackButtonProps {
  onClick: () => void;
  label: string;
}

/**
 * Fixed top-left Back arrow pinned to the browser window corner (16px inset)
 * across both mobile phones and laptops.
 */
export function FixedBackButton({ onClick, label }: FixedBackButtonProps) {
  const prefersReducedMotion = useReducedMotion();

  return (
    <motion.button
      type="button"
      onClick={onClick}
      aria-label={label}
      data-testid="fixed-back-button"
      initial={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, x: -6 }}
      animate={{ opacity: 1, x: 0 }}
      exit={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, x: -6 }}
      transition={{ duration: 0.22, ease: EASE_SMOOTH }}
      style={{
        top: 'max(10px, env(safe-area-inset-top))',
        left: '8px',
      }}
      className="focentia-focus fixed z-40 inline-flex items-center justify-center w-11 h-11 rounded-full bg-transparent border-0 focentia-ink-text hover:opacity-70 active:scale-90 transition-all cursor-pointer"
    >
      <ArrowLeft className="w-[22px] h-[22px] stroke-[2]" />
    </motion.button>
  );
}
