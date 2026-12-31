'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { motion, useMotionValue, useSpring, useTransform, useReducedMotion } from 'motion/react';
import { ArrowRight, Check } from 'lucide-react';
import { clampSliderProgress, shouldCompleteSlider } from '@/lib/auth-flow/validation';

export interface SlideToStartProps {
  onProgressChange: (progress: number, isDragging: boolean) => void;
  onComplete: () => void;
  disabled?: boolean;
}

const HANDLE_SIZE = 54;
const TRACK_PADDING = 4;

export default function SlideToStart({
  onProgressChange,
  onComplete,
  disabled = false,
}: SlideToStartProps) {
  const prefersReducedMotion = useReducedMotion();
  const trackRef = useRef<HTMLDivElement | null>(null);
  const pointerIdRef = useRef<number | null>(null);
  const isDraggingRef = useRef(false);
  const dragStartOffsetRef = useRef(0);
  const maxTravelRef = useRef(1);

  const [isDragging, setIsDragging] = useState(false);
  const [completed, setCompleted] = useState(false);
  const [maxTravel, setMaxTravel] = useState(240);
  const [liveProgress, setLiveProgress] = useState(0);

  const rawX = useMotionValue(0);
  const springX = useSpring(rawX, {
    stiffness: 380,
    damping: 32,
    mass: 0.7,
  });

  const measureTrack = useCallback(() => {
    const el = trackRef.current;
    if (!el) return;
    const travel = Math.max(1, el.clientWidth - HANDLE_SIZE - TRACK_PADDING * 2);
    maxTravelRef.current = travel;
    setMaxTravel(travel);
    if (completed) {
      rawX.set(travel);
    }
  }, [completed, rawX]);

  useEffect(() => {
    measureTrack();
    const el = trackRef.current;
    if (!el || typeof ResizeObserver === 'undefined') {
      window.addEventListener('resize', measureTrack);
      return () => window.removeEventListener('resize', measureTrack);
    }
    const observer = new ResizeObserver(measureTrack);
    observer.observe(el);
    return () => observer.disconnect();
  }, [measureTrack]);

  const rawFillWidth = useTransform(rawX, (x) =>
    Math.min(maxTravel + HANDLE_SIZE + TRACK_PADDING * 2, Math.max(0, x + HANDLE_SIZE + TRACK_PADDING))
  );
  const springFillWidth = useTransform(springX, (x) =>
    Math.min(maxTravel + HANDLE_SIZE + TRACK_PADDING * 2, Math.max(0, x + HANDLE_SIZE + TRACK_PADDING))
  );

  const restTextOpacity = useTransform(rawX, [0, Math.max(40, maxTravel * 0.42)], [1, 0]);

  const triggerComplete = useCallback(() => {
    if (completed || disabled) return;
    const travel = maxTravelRef.current;
    isDraggingRef.current = false;
    setCompleted(true);
    setIsDragging(false);
    setLiveProgress(1);
    rawX.set(travel);
    onProgressChange(1, false);
    onComplete();
  }, [completed, disabled, onComplete, onProgressChange, rawX]);

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (disabled || completed) return;
    const trackEl = trackRef.current;
    if (!trackEl) return;

    e.preventDefault();
    measureTrack();

    const rect = trackEl.getBoundingClientRect();
    const currentHandleX = rawX.get();
    const pointerLocalX = e.clientX - rect.left - TRACK_PADDING;

    const handleCenterOffset =
      pointerLocalX >= currentHandleX && pointerLocalX <= currentHandleX + HANDLE_SIZE
        ? pointerLocalX - currentHandleX
        : HANDLE_SIZE / 2;

    dragStartOffsetRef.current = handleCenterOffset;
    pointerIdRef.current = e.pointerId;
    isDraggingRef.current = true;
    try {
      trackEl.setPointerCapture(e.pointerId);
    } catch {
      // Ignore synthetic pointer capture errors
    }

    setIsDragging(true);

    const nextX = Math.max(
      0,
      Math.min(maxTravelRef.current, pointerLocalX - handleCenterOffset)
    );
    const nextProgress = clampSliderProgress(nextX / maxTravelRef.current);
    rawX.set(nextX);
    setLiveProgress(nextProgress);
    onProgressChange(nextProgress, true);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!isDraggingRef.current || pointerIdRef.current !== e.pointerId || completed) return;
    const trackEl = trackRef.current;
    if (!trackEl) return;

    e.preventDefault();
    const rect = trackEl.getBoundingClientRect();
    const pointerLocalX = e.clientX - rect.left - TRACK_PADDING;
    const nextX = Math.max(
      0,
      Math.min(maxTravelRef.current, pointerLocalX - dragStartOffsetRef.current)
    );
    const nextProgress = clampSliderProgress(nextX / maxTravelRef.current);

    rawX.set(nextX);
    setLiveProgress(nextProgress);
    onProgressChange(nextProgress, true);
  };

  const finishDrag = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!isDraggingRef.current || pointerIdRef.current !== e.pointerId || completed) return;
    const trackEl = trackRef.current;
    try {
      if (trackEl && trackEl.hasPointerCapture(e.pointerId)) {
        trackEl.releasePointerCapture(e.pointerId);
      }
    } catch {
      // Ignore synthetic pointer release errors
    }
    pointerIdRef.current = null;
    isDraggingRef.current = false;
    setIsDragging(false);

    const finalProgress = clampSliderProgress(rawX.get() / maxTravelRef.current);
    if (shouldCompleteSlider(finalProgress)) {
      triggerComplete();
    } else {
      rawX.set(0);
      setLiveProgress(0);
      onProgressChange(0, false);
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (disabled || completed) return;
    if (e.key === 'Enter' || e.key === 'ArrowRight' || e.key === ' ') {
      e.preventDefault();
      triggerComplete();
    }
  };

  const showGelFill = completed || isDragging || liveProgress > 0.01;

  return (
    <motion.div
      ref={trackRef}
      role="slider"
      tabIndex={disabled ? -1 : 0}
      aria-label="Slide to start focusing"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(liveProgress * 100)}
      aria-valuetext={completed ? 'Let’s go' : 'Slide to start focusing'}
      aria-disabled={disabled}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={finishDrag}
      onPointerCancel={finishDrag}
      onKeyDown={handleKeyDown}
      data-testid="slide-to-start"
      data-completed={completed ? 'true' : 'false'}
      animate={
        completed && !prefersReducedMotion
          ? {
              scale: [1, 1.022, 0.992, 1.008, 1],
              x: [0, 2, -2, 1.5, -1, 0],
            }
          : { scale: 1, x: 0 }
      }
      transition={{ duration: 0.46, ease: [0.22, 1, 0.36, 1] }}
      className="focentia-focus focentia-glass-pill relative h-[62px] w-full rounded-full select-none overflow-hidden cursor-grab active:cursor-grabbing touch-none"
    >
      {/* Subtle glassy top specular reflection across the entire pill */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-4 top-[1px] h-[22px] rounded-full opacity-75"
        style={{
          background:
            'linear-gradient(180deg, rgba(255,255,255,0.68) 0%, rgba(255,255,255,0) 100%)',
        }}
      />

      {/* Silky smooth blurred blue gel aura fill (#223A5E -> #3A67B0 -> #8AAEE0) */}
      <motion.div
        aria-hidden="true"
        className="absolute inset-y-0 left-0 rounded-full overflow-hidden pointer-events-none"
        style={{
          width: completed ? '100%' : isDragging ? rawFillWidth : springFillWidth,
          opacity: showGelFill ? 1 : 0,
          background:
            'linear-gradient(90deg, rgba(34,58,94,0.92) 0%, rgba(58,103,176,0.88) 54%, rgba(138,174,224,0.84) 100%)',
          backdropFilter: 'blur(12px)',
        }}
        transition={{ opacity: { duration: 0.18 } }}
      >
        <div
          className="focentia-gel-blob-a absolute -inset-y-6 -left-8 w-[75%] rounded-full pointer-events-none"
          style={{
            background:
              'radial-gradient(ellipse at center, rgba(169, 202, 242, 0.65) 0%, rgba(138, 174, 224, 0.28) 50%, rgba(58, 103, 176, 0) 75%)',
            filter: 'blur(16px)',
          }}
        />
        <div
          className="focentia-gel-blob-b absolute -inset-y-6 right-0 w-[68%] rounded-full pointer-events-none"
          style={{
            background:
              'radial-gradient(ellipse at center, rgba(255, 255, 255, 0.42) 0%, rgba(201, 219, 242, 0.24) 48%, rgba(34, 58, 94, 0) 76%)',
            filter: 'blur(18px)',
          }}
        />
        <div
          className="absolute inset-x-0 top-0 h-[46%] pointer-events-none"
          style={{
            background:
              'linear-gradient(180deg, rgba(255,255,255,0.28) 0%, rgba(255,255,255,0) 100%)',
          }}
        />

        {completed && !prefersReducedMotion && (
          <div
            className="focentia-light-sweep absolute inset-y-0 left-0 w-[55%] pointer-events-none"
            style={{
              background:
                'linear-gradient(90deg, rgba(255,255,255,0) 0%, rgba(229,237,248,0.65) 45%, rgba(255,255,255,0.85) 55%, rgba(255,255,255,0) 100%)',
              filter: 'blur(8px)',
            }}
          />
        )}
      </motion.div>

      {!completed && (
        <motion.div
          aria-hidden="true"
          style={{ opacity: restTextOpacity }}
          className="absolute inset-0 flex items-center justify-center pl-12 pr-4 pointer-events-none"
        >
          <span className="focentia-shimmer-text text-[16px] font-medium tracking-[-0.01em] whitespace-nowrap">
            Slide to start focusing
          </span>
        </motion.div>
      )}

      {completed && (
        <motion.div
          initial={
            prefersReducedMotion
              ? { opacity: 1 }
              : { opacity: 0, filter: 'blur(8px)', scale: 0.94 }
          }
          animate={{ opacity: 1, filter: 'blur(0px)', scale: 1 }}
          transition={{ duration: 0.32, ease: [0.22, 1, 0.36, 1] }}
          className="absolute inset-0 flex items-center justify-center pr-12 pointer-events-none"
        >
          <span
            className="text-[16px] font-medium text-white tracking-[-0.01em] whitespace-nowrap"
            style={{ textShadow: '0 0 18px rgba(255, 255, 255, 0.65)' }}
          >
            Let’s go
          </span>
        </motion.div>
      )}

      <motion.div
        aria-hidden="true"
        style={{
          x: completed ? maxTravel : isDragging ? rawX : springX,
          width: HANDLE_SIZE,
          height: HANDLE_SIZE,
          top: TRACK_PADDING - 1,
          left: TRACK_PADDING,
          boxShadow:
            '0 6px 18px -4px rgba(34, 58, 94, 0.42), inset 0 1.5px 1px rgba(255, 255, 255, 0.34)',
        }}
        className="absolute rounded-full bg-[#223A5E] text-white flex items-center justify-center border border-white/25 pointer-events-none"
      >
        <motion.span
          key={completed ? 'check' : 'arrow'}
          initial={prefersReducedMotion ? false : { scale: 0.6, opacity: 0 }}
          animate={{ scale: 1, opacity: 1 }}
          transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
          className="inline-flex items-center justify-center"
        >
          {completed ? (
            <Check className="w-5 h-5 stroke-[2.4]" />
          ) : (
            <ArrowRight className="w-5 h-5 stroke-[2.2]" />
          )}
        </motion.span>
      </motion.div>
    </motion.div>
  );
}
