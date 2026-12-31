'use client';

import React, { useMemo } from 'react';
import { motion, useReducedMotion } from 'motion/react';
import { AIOrbFace } from '@/components/ai-agent/AIOrbFace';
import type { OrbMood } from '@/components/ai-agent/useOrbMood';
import type { GloryMood } from '@/lib/auth-flow/validation';

export interface GloryWrapperProps {
  mood: GloryMood;
  lookAt: { x: number; y: number };
  size: number;
  peeking?: boolean;
  /** Temporarily closes eyes politely during screen transitions or password typing */
  eyesClosed?: boolean;
  /** Dim/blur visual state during outgoing transition */
  exiting?: boolean;
  /** Theme mode passed to real AIOrbFace */
  isLight?: boolean;
  /** Optional className for container positioning */
  className?: string;
}

const EASE_SMOOTH: [number, number, number, number] = [0.22, 1, 0.36, 1];

/**
 * Maps calm onboarding/auth states to mature, clean AIOrbFace moods.
 * Combined with cleanFace={true}, zero lines/symbols/stickers appear.
 */
function mapToRealOrbMood(mood: GloryMood): OrbMood {
  switch (mood) {
    case 'celebrate':
      return 'happy';
    case 'happy':
    case 'excited':
    case 'wink':
      return 'idle';
    case 'curious':
    case 'surprised':
      return 'curious';
    case 'hopeful':
    case 'motivated':
    case 'eager':
    case 'reassuring':
      return 'idle';
    case 'sad':
      return 'concerned';
    default:
      return 'idle';
  }
}

/**
 * GloryWrapper:
 * - Renders Focentia's real Glory (AIOrbFace) at the exact orb size & position from fosentia.zip
 * - Completely calm & static: ZERO floating/bobbing, ZERO bouncing/shaking, ZERO head tilting
 * - ZERO touch, click, hover, or cursor-following response
 * - Keeps the zip's subtle static ground shadow underneath the orb (stationary)
 */
export default function GloryWrapper({
  mood,
  lookAt,
  size,
  eyesClosed = false,
  exiting = false,
  isLight = true,
  className = '',
}: GloryWrapperProps) {
  const prefersReducedMotion = useReducedMotion();

  const realMood = useMemo(() => mapToRealOrbMood(mood), [mood]);

  // Match the zip's exact visual sphere diameter (170 / 200 = 0.85)
  const orbSizePx = Math.max(58, Math.round(size * 0.85));

  return (
    <motion.div
      layout={!prefersReducedMotion}
      layoutId="glory-orb"
      initial={
        prefersReducedMotion
          ? { opacity: 0 }
          : { opacity: 0, scale: 0.96 }
      }
      animate={
        exiting
          ? prefersReducedMotion
            ? { opacity: 0 }
            : { opacity: 0, filter: 'blur(14px)', scale: 0.96 }
          : { opacity: 1, scale: 1, filter: 'blur(0px)' }
      }
      transition={
        exiting
          ? { duration: 0.28, ease: EASE_SMOOTH }
          : prefersReducedMotion
            ? { duration: 0.18 }
            : {
                layout: { type: 'spring', stiffness: 190, damping: 26, mass: 0.9 },
                opacity: { duration: 0.32, ease: EASE_SMOOTH },
                scale: { duration: 0.32, ease: EASE_SMOOTH },
                filter: { duration: 0.28, ease: EASE_SMOOTH },
              }
      }
      aria-hidden="true"
      className={`relative inline-flex flex-col items-center justify-center pointer-events-none select-none cursor-default ${className}`}
      style={{
        width: size,
        height: size,
        WebkitTapHighlightColor: 'transparent',
      }}
      data-testid="glory-wrapper"
    >
      <AIOrbFace
        mood={realMood}
        sizePx={orbSizePx}
        isLight={isLight}
        language="en"
        interactive={false}
        cursorTrackingEnabled={false}
        hideSpeechBubble={true}
        lookAt={lookAt}
        eyesClosed={eyesClosed}
        disableFloat={true}
        cleanFace={true}
      />

      {/* Zip's static soft ground shadow beneath the orb — completely stationary */}
      <div
        aria-hidden="true"
        className="pointer-events-none select-none rounded-full"
        style={{
          position: 'absolute',
          bottom: Math.round(-size * 0.08),
          width: Math.round(orbSizePx * 0.56),
          height: Math.max(8, Math.round(orbSizePx * 0.085)),
          background: isLight
            ? 'radial-gradient(ellipse at center, rgba(34, 58, 94, 0.19) 0%, rgba(58, 103, 176, 0.07) 55%, rgba(58, 103, 176, 0) 78%)'
            : 'radial-gradient(ellipse at center, rgba(4, 10, 26, 0.52) 0%, rgba(16, 36, 72, 0.22) 55%, rgba(10, 18, 36, 0) 78%)',
          filter: 'blur(3px)',
        }}
      />
    </motion.div>
  );
}
