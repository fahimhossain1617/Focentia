'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import {
  FIGI_FALLBACK_CLIP,
  FIGI_POOLS,
  FIGI_TIMINGS,
  type FigiClipId,
} from './figiConfig';

export type FigiMode = 'chat' | 'voice';
export type FigiPhase =
  | 'greeting'
  | 'hi'
  | 'normal'
  | 'working'
  | 'exiting_laptop'
  | 'thank_you'
  | 'good_night'
  | 'voice_listening'
  | 'voice_quiet';

type WorkingStage = 'full_typing' | 'balls' | 'split_intro' | 'split_loop' | 'split_outro';

interface WorkingPlan {
  stage: WorkingStage;
  ballCountRemaining: number;
  lastBallClip: FigiClipId | null;
  loopCyclesRemaining: number;
  pendingExitOutcome: 'thank_you' | 'idle' | null;
}

export interface UseFigiControllerOptions {
  enabled: boolean;
  /** True when the Glory AI page is currently visible (handles keep-alive page switches). */
  isPageActive?: boolean;
  mode: FigiMode;
  isThinking: boolean;
  isTyping: boolean;
  hasError: boolean;
  userIsTyping: boolean;
  /** True when the active request is a known long request (Max / deep thinking mode). */
  isMaxMode?: boolean;
  /** Incremented whenever user types, starts voice input, or sends a message. */
  userActivityNonce?: number;
  /** True when inline voice dictation, transcription, or voice chat is active. */
  isVoiceInputActive?: boolean;
  /** Voice chat only: true when user mic is active & listening, false when muted/quiet */
  isVoiceMicActive?: boolean;
  /** Incremented or toggled when user explicitly sends a message */
  lastMessageSentNonce?: number;
  /** Incremented when an assistant reply finishes successfully */
  lastReplySuccessNonce?: number;
  /** Incremented when an error or cancel occurs */
  lastErrorOrCancelNonce?: number;
}

const GOOD_MORNING_STORAGE_KEY = 'focentia_figi_good_morning_date';

function getLocalTodayKey(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function isGoodNightTime(): boolean {
  const hour = new Date().getHours();
  return hour >= FIGI_TIMINGS.goodNightStartHour || hour < FIGI_TIMINGS.goodNightEndHour;
}

function tryClaimGoodMorningGreeting(): boolean {
  const hour = new Date().getHours();
  if (hour < 5 || hour > 10) return false;
  const todayKey = getLocalTodayKey();
  try {
    const shownDate = localStorage.getItem(GOOD_MORNING_STORAGE_KEY);
    if (shownDate !== todayKey) {
      localStorage.setItem(GOOD_MORNING_STORAGE_KEY, todayKey);
      return true;
    }
    return false;
  } catch {
    return true;
  }
}

function shuffleArray<T>(items: readonly T[]): T[] {
  const arr = [...items];
  for (let i = arr.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    const tmp = arr[i];
    arr[i] = arr[j];
    arr[j] = tmp;
  }
  return arr;
}

function arraysEqual<T>(a: readonly T[], b: readonly T[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i += 1) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

function pickRandomLoopCycles(): number {
  return 3 + Math.floor(Math.random() * 2); // 3 or 4 cycles
}

export function useFigiController({
  enabled,
  isPageActive = true,
  mode,
  isThinking,
  isTyping,
  hasError,
  userIsTyping,
  isMaxMode = false,
  userActivityNonce = 0,
  isVoiceInputActive = false,
  isVoiceMicActive = false,
  lastMessageSentNonce = 0,
  lastReplySuccessNonce = 0,
  lastErrorOrCancelNonce = 0,
}: UseFigiControllerOptions) {
  const [clipId, setClipId] = useState<FigiClipId>('idle_base');
  const [nextClipId, setNextClipId] = useState<FigiClipId | null>('idle_base');
  const [transitionNonce, setTransitionNonce] = useState(0);
  const [urgent, setUrgent] = useState(false);
  const [ignoreCursor, setIgnoreCursor] = useState(false);
  const [fastExit, setFastExit] = useState(false);

  const phaseRef = useRef<FigiPhase>('normal');
  const brokenClipsRef = useRef<Set<FigiClipId>>(new Set());

  const workingPlanRef = useRef<WorkingPlan>({
    stage: 'full_typing',
    ballCountRemaining: 0,
    lastBallClip: null,
    loopCyclesRemaining: 0,
    pendingExitOutcome: null,
  });

  // Shuffle bag state for occasional movements (no immediate repeats)
  const movementBagRef = useRef<FigiClipId[]>([]);
  const lastMovementCycleRef = useRef<FigiClipId[]>([]);
  const lastMovementPlayedRef = useRef<FigiClipId | null>(null);

  const workingStartedAtRef = useRef<number>(0);
  const minWorkingHoldTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const idleActionTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const goodNightTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const isPlayingIdleActionRef = useRef<boolean>(false);
  const isCursorActiveRef = useRef<boolean>(false);
  const goodNightEligibleRef = useRef<boolean>(false);

  const [isTabHidden, setIsTabHidden] = useState<boolean>(() =>
    typeof document !== 'undefined' ? document.hidden : false
  );

  const prevSentNonceRef = useRef(lastMessageSentNonce);
  const prevSuccessNonceRef = useRef(lastReplySuccessNonce);
  const prevErrorNonceRef = useRef(lastErrorOrCancelNonce);
  const prevUserActivityNonceRef = useRef(userActivityNonce);
  const prevModeRef = useRef<FigiMode>(mode);
  const prevVoiceMicRef = useRef(isVoiceMicActive);
  const wasEntryActiveRef = useRef(false);
  const wasLiveRef = useRef(false);

  const clearWorkingTimers = useCallback(() => {
    if (minWorkingHoldTimerRef.current) {
      clearTimeout(minWorkingHoldTimerRef.current);
      minWorkingHoldTimerRef.current = null;
    }
  }, []);

  const clearIdleActionTimer = useCallback(() => {
    if (idleActionTimerRef.current) {
      clearTimeout(idleActionTimerRef.current);
      idleActionTimerRef.current = null;
    }
  }, []);

  const clearGoodNightTimer = useCallback(() => {
    if (goodNightTimerRef.current) {
      clearTimeout(goodNightTimerRef.current);
      goodNightTimerRef.current = null;
    }
  }, []);

  const clearBackgroundTimers = useCallback(() => {
    clearIdleActionTimer();
    clearGoodNightTimer();
  }, [clearIdleActionTimer, clearGoodNightTimer]);

  const clearAllTimers = useCallback(() => {
    clearWorkingTimers();
    clearBackgroundTimers();
  }, [clearWorkingTimers, clearBackgroundTimers]);

  const switchToClip = useCallback((nextId: FigiClipId, isUrgent: boolean) => {
    setUrgent(isUrgent);
    setClipId(nextId);
    setTransitionNonce((n) => n + 1);
  }, []);

  const drawFromBag = useCallback(
    (
      pool: readonly FigiClipId[],
      bagRef: React.MutableRefObject<FigiClipId[]>,
      lastPlayedRef: React.MutableRefObject<FigiClipId | null>,
      lastCycleRef?: React.MutableRefObject<FigiClipId[]>
    ): FigiClipId => {
      const available = pool.filter((id) => !brokenClipsRef.current.has(id));
      if (available.length === 0) return FIGI_FALLBACK_CLIP;
      if (available.length === 1) {
        lastPlayedRef.current = available[0];
        return available[0];
      }

      bagRef.current = bagRef.current.filter((id) => available.includes(id));

      if (bagRef.current.length === 0) {
        let nextCycle = shuffleArray(available);
        if (nextCycle[0] === lastPlayedRef.current) {
          const swapIdx = 1 + Math.floor(Math.random() * (nextCycle.length - 1));
          const tmp = nextCycle[0];
          nextCycle[0] = nextCycle[swapIdx];
          nextCycle[swapIdx] = tmp;
        }
        if (lastCycleRef && available.length >= 3 && arraysEqual(nextCycle, lastCycleRef.current)) {
          for (let attempt = 0; attempt < 4; attempt += 1) {
            const candidate = shuffleArray(available);
            if (candidate[0] === lastPlayedRef.current) {
              const swapIdx = 1 + Math.floor(Math.random() * (candidate.length - 1));
              const tmp = candidate[0];
              candidate[0] = candidate[swapIdx];
              candidate[swapIdx] = tmp;
            }
            if (!arraysEqual(candidate, lastCycleRef.current)) {
              nextCycle = candidate;
              break;
            }
          }
        }
        if (lastCycleRef) {
          lastCycleRef.current = [...nextCycle];
        }
        bagRef.current = nextCycle;
      }

      const picked = bagRef.current.shift()!;
      lastPlayedRef.current = picked;
      return picked;
    },
    []
  );

  const pickNextBallClip = useCallback((lastBall: FigiClipId | null): FigiClipId => {
    const available = FIGI_POOLS.thinkingBalls.filter((id) => !brokenClipsRef.current.has(id));
    if (available.length === 0) return FIGI_FALLBACK_CLIP;
    if (available.length === 1) return available[0];
    return lastBall === available[0] ? available[1] : available[0];
  }, []);

  const canUseSplitSequence = useCallback((): boolean => {
    return (
      !brokenClipsRef.current.has('typing_intro') &&
      !brokenClipsRef.current.has('typing_loop') &&
      !brokenClipsRef.current.has('typing_outro')
    );
  }, []);

  const isLive = enabled && isPageActive && !isTabHidden;

  const scheduleNextIdleAction = useCallback(() => {
    clearIdleActionTimer();
    if (
      !isLive ||
      mode !== 'chat' ||
      phaseRef.current !== 'normal' ||
      isPlayingIdleActionRef.current ||
      isCursorActiveRef.current
    ) {
      return;
    }

    const delayMs =
      FIGI_TIMINGS.idleMovementMinMs +
      Math.random() * (FIGI_TIMINGS.idleMovementMaxMs - FIGI_TIMINGS.idleMovementMinMs);

    idleActionTimerRef.current = setTimeout(() => {
      if (
        !enabled ||
        !isPageActive ||
        (typeof document !== 'undefined' && document.hidden) ||
        mode !== 'chat' ||
        phaseRef.current !== 'normal' ||
        isPlayingIdleActionRef.current ||
        isCursorActiveRef.current
      ) {
        return;
      }
      const plannedAction = drawFromBag(
        FIGI_POOLS.idleMovements,
        movementBagRef,
        lastMovementPlayedRef,
        lastMovementCycleRef
      );
      if (plannedAction === 'idle_base') {
        scheduleNextIdleAction();
        return;
      }
      isPlayingIdleActionRef.current = true;
      switchToClip(plannedAction, false);
      setNextClipId('idle_base');
    }, delayMs);
  }, [clearIdleActionTimer, drawFromBag, enabled, isLive, isPageActive, mode, switchToClip]);

  const scheduleGoodNightIfEligible = useCallback(() => {
    clearGoodNightTimer();
    if (
      !isLive ||
      mode !== 'chat' ||
      phaseRef.current !== 'normal' ||
      !goodNightEligibleRef.current ||
      isCursorActiveRef.current ||
      userIsTyping ||
      isVoiceInputActive ||
      isThinking ||
      isTyping ||
      !isGoodNightTime() ||
      brokenClipsRef.current.has('good_night')
    ) {
      return;
    }

    goodNightTimerRef.current = setTimeout(() => {
      if (
        !enabled ||
        !isPageActive ||
        (typeof document !== 'undefined' && document.hidden) ||
        mode !== 'chat' ||
        phaseRef.current !== 'normal' ||
        !goodNightEligibleRef.current ||
        isCursorActiveRef.current ||
        !isGoodNightTime() ||
        brokenClipsRef.current.has('good_night')
      ) {
        return;
      }
      goodNightEligibleRef.current = false;
      clearIdleActionTimer();
      isPlayingIdleActionRef.current = false;
      phaseRef.current = 'good_night';
      setIgnoreCursor(false);
      switchToClip('good_night', false);
      setNextClipId('idle_base');
    }, FIGI_TIMINGS.goodNightInactivityMs);
  }, [
    clearGoodNightTimer,
    clearIdleActionTimer,
    enabled,
    isLive,
    isPageActive,
    isThinking,
    isTyping,
    isVoiceInputActive,
    mode,
    switchToClip,
    userIsTyping,
  ]);

  const pickNextForVoice = useCallback(
    (targetPhase: 'voice_listening' | 'voice_quiet'): FigiClipId => {
      if (targetPhase === 'voice_listening') {
        const available = FIGI_POOLS.voiceListening.filter((id) => !brokenClipsRef.current.has(id));
        if (available.length === 0) return FIGI_FALLBACK_CLIP;
        return available[Math.floor(Math.random() * available.length)];
      }
      return 'idle_base';
    },
    []
  );

  const enterIdlePhase = useCallback(
    (isUrgent: boolean) => {
      clearAllTimers();
      isPlayingIdleActionRef.current = false;
      setFastExit(false);
      setIgnoreCursor(false);

      const targetPhase: FigiPhase =
        mode === 'voice'
          ? isVoiceMicActive
            ? 'voice_listening'
            : 'voice_quiet'
          : 'normal';
      phaseRef.current = targetPhase;

      const next =
        targetPhase === 'normal'
          ? 'idle_base'
          : pickNextForVoice(targetPhase as 'voice_listening' | 'voice_quiet');
      switchToClip(next, isUrgent);

      if (targetPhase === 'normal') {
        scheduleNextIdleAction();
        scheduleGoodNightIfEligible();
      } else {
        setNextClipId(
          pickNextForVoice(targetPhase as 'voice_listening' | 'voice_quiet')
        );
      }
    },
    [
      clearAllTimers,
      isVoiceMicActive,
      mode,
      pickNextForVoice,
      scheduleGoodNightIfEligible,
      scheduleNextIdleAction,
      switchToClip,
    ]
  );

  const enterThankYouPhase = useCallback(() => {
    clearAllTimers();
    isPlayingIdleActionRef.current = false;
    setFastExit(false);
    setIgnoreCursor(false);

    if (mode !== 'chat' || brokenClipsRef.current.has('thank_you')) {
      enterIdlePhase(true);
      return;
    }

    phaseRef.current = 'thank_you';
    switchToClip('thank_you', true);
    setNextClipId('idle_base');
  }, [clearAllTimers, enterIdlePhase, mode, switchToClip]);

  const enterWorkingPhase = useCallback(
    (knownLong: boolean) => {
      if (phaseRef.current === 'working') {
        return;
      }
      clearAllTimers();
      isPlayingIdleActionRef.current = false;
      goodNightEligibleRef.current = false;
      phaseRef.current = 'working';
      setIgnoreCursor(true);
      setFastExit(false);
      workingStartedAtRef.current = Date.now();

      const useSplitStart = knownLong && canUseSplitSequence();
      const firstBall = pickNextBallClip(workingPlanRef.current.lastBallClip);

      if (useSplitStart) {
        workingPlanRef.current = {
          stage: 'split_intro',
          ballCountRemaining: 0,
          lastBallClip: workingPlanRef.current.lastBallClip,
          loopCyclesRemaining: pickRandomLoopCycles(),
          pendingExitOutcome: null,
        };
        switchToClip('typing_intro', true);
        setNextClipId('typing_loop');
        return;
      }

      if (!brokenClipsRef.current.has('keyboard_typing')) {
        workingPlanRef.current = {
          stage: 'full_typing',
          ballCountRemaining: 0,
          lastBallClip: workingPlanRef.current.lastBallClip,
          loopCyclesRemaining: 0,
          pendingExitOutcome: null,
        };
        switchToClip('keyboard_typing', true);
        setNextClipId(firstBall);
        return;
      }

      // Fallback if keyboard_typing is unavailable: start Stage 2 balls
      workingPlanRef.current = {
        stage: 'balls',
        ballCountRemaining: 1,
        lastBallClip: firstBall,
        loopCyclesRemaining: 0,
        pendingExitOutcome: null,
      };
      switchToClip(firstBall, true);
      setNextClipId(pickNextBallClip(firstBall));
    },
    [canUseSplitSequence, clearAllTimers, pickNextBallClip, switchToClip]
  );

  const beginWorkingExit = useCallback(
    (outcome: 'thank_you' | 'idle') => {
      const plan = workingPlanRef.current;

      if (plan.stage === 'split_intro') {
        phaseRef.current = 'exiting_laptop';
        plan.pendingExitOutcome = outcome;
        setIgnoreCursor(true);
        setFastExit(true);
        setNextClipId('typing_loop');
        return;
      }

      if (plan.stage === 'split_loop') {
        phaseRef.current = 'exiting_laptop';
        plan.pendingExitOutcome = outcome;
        plan.stage = 'split_outro';
        setIgnoreCursor(true);
        setFastExit(true);
        switchToClip('typing_outro', true);
        setNextClipId(outcome === 'thank_you' && mode === 'chat' ? 'thank_you' : 'idle_base');
        return;
      }

      if (plan.stage === 'split_outro') {
        phaseRef.current = 'exiting_laptop';
        plan.pendingExitOutcome = outcome;
        setIgnoreCursor(true);
        setFastExit(true);
        setNextClipId(outcome === 'thank_you' && mode === 'chat' ? 'thank_you' : 'idle_base');
        return;
      }

      // Full keyboard_typing or ball thinking clips -> existing neutral-point exit
      if (outcome === 'thank_you') {
        goodNightEligibleRef.current = true;
        enterThankYouPhase();
      } else {
        goodNightEligibleRef.current = false;
        enterIdlePhase(true);
      }
    },
    [enterIdlePhase, enterThankYouPhase, mode, switchToClip]
  );

  // Listen to browser tab visibility changes: stop timers when hidden, restart idle timer when visible
  useEffect(() => {
    if (typeof document === 'undefined') return;
    const onVisibility = () => {
      setIsTabHidden(document.hidden);
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => document.removeEventListener('visibilitychange', onVisibility);
  }, []);

  // Play Good Morning (first entry 05:00-10:59) OR Hi (every other entry into Glory AI)
  useEffect(() => {
    const entryActive = enabled && isPageActive;
    const enteredNow = entryActive && !wasEntryActiveRef.current;
    wasEntryActiveRef.current = entryActive;

    if (!entryActive) {
      clearBackgroundTimers();
      return;
    }

    if (!enteredNow) return;

    if (
      mode !== 'chat' ||
      phaseRef.current === 'working' ||
      phaseRef.current === 'exiting_laptop' ||
      isThinking ||
      isTyping
    ) {
      return;
    }

    clearAllTimers();
    isPlayingIdleActionRef.current = false;
    goodNightEligibleRef.current = false;
    setFastExit(false);
    setIgnoreCursor(false);

    if (tryClaimGoodMorningGreeting() && !brokenClipsRef.current.has('good_morning')) {
      phaseRef.current = 'greeting';
      switchToClip('good_morning', false);
      setNextClipId('idle_base');
      return;
    }

    if (!brokenClipsRef.current.has('hi')) {
      phaseRef.current = 'hi';
      switchToClip('hi', false);
      setNextClipId('idle_base');
      return;
    }

    enterIdlePhase(false);
  }, [
    enabled,
    isPageActive,
    mode,
    isThinking,
    isTyping,
    clearAllTimers,
    clearBackgroundTimers,
    switchToClip,
    enterIdlePhase,
  ]);

  // Stop background timers when hidden/inactive; restart idle timer from zero when visible again
  useEffect(() => {
    const becameLive = isLive && !wasLiveRef.current;
    wasLiveRef.current = isLive;

    if (!isLive) {
      clearBackgroundTimers();
      return;
    }

    if (becameLive && mode === 'chat' && phaseRef.current === 'normal' && !isPlayingIdleActionRef.current) {
      scheduleNextIdleAction();
      scheduleGoodNightIfEligible();
    }
  }, [isLive, mode, clearBackgroundTimers, scheduleNextIdleAction, scheduleGoodNightIfEligible]);

  // User typing, voice input, or activity cancels pending good night and interrupts morning greeting
  useEffect(() => {
    const activityChanged = userActivityNonce !== prevUserActivityNonceRef.current;
    prevUserActivityNonceRef.current = userActivityNonce;

    if (!enabled) return;

    if (userIsTyping || isVoiceInputActive || activityChanged) {
      goodNightEligibleRef.current = false;
      clearGoodNightTimer();
      if (mode === 'chat' && userIsTyping && phaseRef.current === 'greeting') {
        enterIdlePhase(true);
      }
    }
  }, [
    enabled,
    mode,
    userIsTyping,
    isVoiceInputActive,
    userActivityNonce,
    clearGoodNightTimer,
    enterIdlePhase,
  ]);

  // Message sent -> working phase (cursor completely ignored)
  useEffect(() => {
    if (!enabled) return;
    if (lastMessageSentNonce !== prevSentNonceRef.current) {
      prevSentNonceRef.current = lastMessageSentNonce;
      enterWorkingPhase(isMaxMode);
    }
  }, [enabled, lastMessageSentNonce, isMaxMode, enterWorkingPhase]);

  // Fallback sync with isThinking / isTyping
  useEffect(() => {
    if (!enabled) return;
    if ((isThinking || isTyping) && phaseRef.current !== 'working') {
      enterWorkingPhase(isMaxMode);
    }
  }, [enabled, isThinking, isTyping, isMaxMode, enterWorkingPhase]);

  // Reply finished -> enforce min 1.5s working clip, then exit cleanly (OUTRO if laptop out -> thank_you)
  useEffect(() => {
    if (!enabled) return;
    if (lastReplySuccessNonce !== prevSuccessNonceRef.current) {
      prevSuccessNonceRef.current = lastReplySuccessNonce;
      const elapsed = Date.now() - workingStartedAtRef.current;
      if (phaseRef.current === 'working' && elapsed < FIGI_TIMINGS.minWorkingClipMs) {
        const waitMs = FIGI_TIMINGS.minWorkingClipMs - elapsed;
        clearWorkingTimers();
        minWorkingHoldTimerRef.current = setTimeout(() => {
          if (phaseRef.current === 'working') {
            beginWorkingExit('thank_you');
          }
        }, waitMs);
      } else if (phaseRef.current === 'working') {
        beginWorkingExit('thank_you');
      }
    }
  }, [enabled, lastReplySuccessNonce, clearWorkingTimers, beginWorkingExit]);

  // Error or cancel -> exit cleanly without thank_you (still plays OUTRO if laptop is out)
  useEffect(() => {
    if (!enabled) return;
    if (
      lastErrorOrCancelNonce !== prevErrorNonceRef.current ||
      (hasError && phaseRef.current === 'working')
    ) {
      prevErrorNonceRef.current = lastErrorOrCancelNonce;
      if (phaseRef.current === 'working') {
        clearWorkingTimers();
        goodNightEligibleRef.current = false;
        beginWorkingExit('idle');
      }
    }
  }, [enabled, lastErrorOrCancelNonce, hasError, clearWorkingTimers, beginWorkingExit]);

  // Mode switch (chat <-> voice) & voice mic mute/unmute
  useEffect(() => {
    if (!enabled) return;
    const modeChanged = prevModeRef.current !== mode;
    const micChanged = prevVoiceMicRef.current !== isVoiceMicActive;
    prevModeRef.current = mode;
    prevVoiceMicRef.current = isVoiceMicActive;

    if (modeChanged || (mode === 'voice' && micChanged)) {
      if (phaseRef.current !== 'working' && phaseRef.current !== 'exiting_laptop') {
        enterIdlePhase(true);
      }
    }
  }, [enabled, mode, isVoiceMicActive, enterIdlePhase]);

  // Called by FigiPlayer when current clip ends or typing_loop finishes a cycle
  const handleClipNearEnd = useCallback(() => {
    if (!enabled) return;

    if (
      phaseRef.current === 'greeting' ||
      phaseRef.current === 'hi' ||
      phaseRef.current === 'thank_you' ||
      phaseRef.current === 'good_night'
    ) {
      enterIdlePhase(false);
      return;
    }

    if (phaseRef.current === 'exiting_laptop') {
      const plan = workingPlanRef.current;
      const outcome = plan.pendingExitOutcome || 'idle';

      if (plan.stage === 'split_intro') {
        plan.stage = 'split_loop';
        switchToClip('typing_loop', false);
        setNextClipId('typing_outro');
        return;
      }

      if (plan.stage === 'split_loop') {
        plan.stage = 'split_outro';
        switchToClip('typing_outro', false);
        setNextClipId(outcome === 'thank_you' && mode === 'chat' ? 'thank_you' : 'idle_base');
        return;
      }

      // split_outro finished -> thank_you or idle_base
      plan.pendingExitOutcome = null;
      setFastExit(false);
      if (outcome === 'thank_you') {
        goodNightEligibleRef.current = true;
        enterThankYouPhase();
      } else {
        goodNightEligibleRef.current = false;
        enterIdlePhase(false);
      }
      return;
    }

    if (phaseRef.current === 'working') {
      const plan = workingPlanRef.current;

      if (plan.stage === 'full_typing') {
        // Stage 1 -> Stage 2: 2 ball plays alternating thinking & single_thinking
        const ball1 = pickNextBallClip(plan.lastBallClip);
        const ball2 = pickNextBallClip(ball1);
        plan.stage = 'balls';
        plan.ballCountRemaining = 1; // 1 more left after ball1
        plan.lastBallClip = ball1;
        switchToClip(ball1, false);
        setNextClipId(ball2);
        return;
      }

      if (plan.stage === 'balls') {
        if (plan.ballCountRemaining > 0) {
          const nextBall = pickNextBallClip(plan.lastBallClip);
          plan.ballCountRemaining -= 1;
          plan.lastBallClip = nextBall;
          switchToClip(nextBall, false);
          setNextClipId(canUseSplitSequence() ? 'typing_intro' : pickNextBallClip(nextBall));
          return;
        }

        // Stage 2 / Stage 4 balls done -> Stage 3 split sequence (INTRO -> 3-4 LOOPs -> OUTRO)
        if (canUseSplitSequence()) {
          plan.stage = 'split_intro';
          plan.loopCyclesRemaining = pickRandomLoopCycles();
          switchToClip('typing_intro', false);
          setNextClipId('typing_loop');
          return;
        }

        // Fallback if split clips unavailable: continue balls
        const nextBall = pickNextBallClip(plan.lastBallClip);
        plan.ballCountRemaining = 1;
        plan.lastBallClip = nextBall;
        switchToClip(nextBall, false);
        setNextClipId(pickNextBallClip(nextBall));
        return;
      }

      if (plan.stage === 'split_intro') {
        plan.stage = 'split_loop';
        switchToClip('typing_loop', false);
        setNextClipId('typing_outro');
        return;
      }

      if (plan.stage === 'split_loop') {
        plan.loopCyclesRemaining -= 1;
        if (plan.loopCyclesRemaining > 0) {
          // Keep typing_loop running seamlessly without reloading
          return;
        }
        // Finished 3-4 cycles -> exit at next forward end into OUTRO
        plan.stage = 'split_outro';
        const nextBall = pickNextBallClip(plan.lastBallClip);
        switchToClip('typing_outro', true);
        setNextClipId(nextBall);
        return;
      }

      if (plan.stage === 'split_outro') {
        // Stage 3 done -> Stage 4 (2 ball plays alternating, then Stage 3 again)
        const ball1 = pickNextBallClip(plan.lastBallClip);
        const ball2 = pickNextBallClip(ball1);
        plan.stage = 'balls';
        plan.ballCountRemaining = 1;
        plan.lastBallClip = ball1;
        switchToClip(ball1, false);
        setNextClipId(ball2);
        return;
      }
    }

    if (phaseRef.current === 'normal') {
      if (isPlayingIdleActionRef.current) {
        isPlayingIdleActionRef.current = false;
        switchToClip('idle_base', false);
        scheduleNextIdleAction();
        scheduleGoodNightIfEligible();
      }
      return;
    }

    const targetPhase =
      mode === 'voice'
        ? isVoiceMicActive
          ? 'voice_listening'
          : 'voice_quiet'
        : 'voice_quiet';
    const next = pickNextForVoice(targetPhase);
    switchToClip(next, false);
    setNextClipId(pickNextForVoice(targetPhase));
  }, [
    canUseSplitSequence,
    enabled,
    enterIdlePhase,
    enterThankYouPhase,
    isVoiceMicActive,
    mode,
    pickNextBallClip,
    pickNextForVoice,
    scheduleGoodNightIfEligible,
    scheduleNextIdleAction,
    switchToClip,
  ]);

  const handleClipError = useCallback((brokenId: FigiClipId) => {
    brokenClipsRef.current.add(brokenId);
  }, []);

  const handleCursorActiveChange = useCallback(
    (active: boolean) => {
      const wasActive = isCursorActiveRef.current;
      isCursorActiveRef.current = active;
      if (active) {
        clearIdleActionTimer();
        clearGoodNightTimer();
      } else if (wasActive && phaseRef.current === 'normal' && !isPlayingIdleActionRef.current) {
        scheduleNextIdleAction();
        scheduleGoodNightIfEligible();
      }
    },
    [clearGoodNightTimer, clearIdleActionTimer, scheduleGoodNightIfEligible, scheduleNextIdleAction]
  );

  // Called by FigiPlayer when cursor takes over from any non-thinking clip at a neutral point
  const handleCursorPreempted = useCallback(() => {
    clearIdleActionTimer();
    clearGoodNightTimer();
    isPlayingIdleActionRef.current = false;
    if (phaseRef.current === 'good_night') {
      goodNightEligibleRef.current = false;
    }
    phaseRef.current = 'normal';
    setFastExit(false);
    setIgnoreCursor(false);
    setUrgent(false);
    setClipId('idle_base');
    setNextClipId('idle_base');
    if (!isCursorActiveRef.current) {
      scheduleNextIdleAction();
      scheduleGoodNightIfEligible();
    }
  }, [clearGoodNightTimer, clearIdleActionTimer, scheduleGoodNightIfEligible, scheduleNextIdleAction]);

  useEffect(() => {
    return () => {
      clearAllTimers();
    };
  }, [clearAllTimers]);

  return {
    clipId,
    nextClipId,
    transitionNonce,
    urgent,
    ignoreCursor,
    fastExit,
    onClipNearEnd: handleClipNearEnd,
    onClipError: handleClipError,
    onCursorActiveChange: handleCursorActiveChange,
    onCursorPreempted: handleCursorPreempted,
  };
}
