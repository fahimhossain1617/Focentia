'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import {
  FIGI_FALLBACK_CLIP,
  FIGI_POOLS,
  FIGI_TIMINGS,
  type FigiClipId,
} from './figiConfig';

export type FigiMode = 'chat' | 'voice';
export type FigiPhase = 'greeting' | 'normal' | 'working' | 'voice_listening' | 'voice_quiet';

export interface UseFigiControllerOptions {
  enabled: boolean;
  mode: FigiMode;
  isThinking: boolean;
  isTyping: boolean;
  hasError: boolean;
  userIsTyping: boolean;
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

function pickInitialGreeting(): FigiClipId {
  const hour = new Date().getHours();
  const todayKey = getLocalTodayKey();

  if (hour >= 5 && hour <= 10) {
    try {
      const shownDate = localStorage.getItem(GOOD_MORNING_STORAGE_KEY);
      if (shownDate !== todayKey) {
        localStorage.setItem(GOOD_MORNING_STORAGE_KEY, todayKey);
        return 'good_morning';
      }
    } catch {
      return 'good_morning';
    }
  }

  return 'idle_base';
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

export function useFigiController({
  enabled,
  mode,
  isThinking,
  isTyping,
  hasError,
  userIsTyping,
  isVoiceMicActive = false,
  lastMessageSentNonce = 0,
  lastReplySuccessNonce = 0,
  lastErrorOrCancelNonce = 0,
}: UseFigiControllerOptions) {
  const initialClipRef = useRef<FigiClipId | null>(null);
  if (initialClipRef.current === null && typeof window !== 'undefined') {
    initialClipRef.current = pickInitialGreeting();
  }

  const [clipId, setClipId] = useState<FigiClipId>(
    () => initialClipRef.current || 'idle_base'
  );
  const [nextClipId, setNextClipId] = useState<FigiClipId | null>('idle_base');
  const [transitionNonce, setTransitionNonce] = useState(0);
  const [urgent, setUrgent] = useState(false);
  const [ignoreCursor, setIgnoreCursor] = useState(false);

  const phaseRef = useRef<FigiPhase>(
    (initialClipRef.current || 'idle_base') === 'good_morning' ? 'greeting' : 'normal'
  );
  const brokenClipsRef = useRef<Set<FigiClipId>>(new Set());

  // Shuffle bag state for occasional movements (4.2) and working clips (4.3)
  const movementBagRef = useRef<FigiClipId[]>([]);
  const lastMovementCycleRef = useRef<FigiClipId[]>([]);
  const lastMovementPlayedRef = useRef<FigiClipId | null>(null);

  const workingBagRef = useRef<FigiClipId[]>([]);
  const lastWorkingPlayedRef = useRef<FigiClipId | null>(null);

  const workingStartedAtRef = useRef<number>(0);
  const minWorkingHoldTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const idleActionTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const isPlayingIdleActionRef = useRef<boolean>(false);
  const isCursorActiveRef = useRef<boolean>(false);

  const prevSentNonceRef = useRef(lastMessageSentNonce);
  const prevSuccessNonceRef = useRef(lastReplySuccessNonce);
  const prevErrorNonceRef = useRef(lastErrorOrCancelNonce);
  const prevModeRef = useRef<FigiMode>(mode);
  const prevVoiceMicRef = useRef(isVoiceMicActive);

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

      // Filter current bag in case a clip broke mid-cycle
      bagRef.current = bagRef.current.filter((id) => available.includes(id));

      if (bagRef.current.length === 0) {
        let nextCycle = shuffleArray(available);
        // Ensure first item of new cycle differs from last item played
        if (nextCycle[0] === lastPlayedRef.current) {
          const swapIdx = 1 + Math.floor(Math.random() * (nextCycle.length - 1));
          const tmp = nextCycle[0];
          nextCycle[0] = nextCycle[swapIdx];
          nextCycle[swapIdx] = tmp;
        }
        // Ensure cycle order differs from previous cycle when >= 3 items exist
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

  const scheduleNextIdleAction = useCallback(() => {
    clearIdleActionTimer();
    if (!enabled || mode !== 'chat' || phaseRef.current !== 'normal' || isPlayingIdleActionRef.current) {
      return;
    }

    const delayMs =
      FIGI_TIMINGS.idleActionMinMs +
      Math.random() * (FIGI_TIMINGS.idleActionMaxMs - FIGI_TIMINGS.idleActionMinMs);

    idleActionTimerRef.current = setTimeout(() => {
      if (!enabled || phaseRef.current !== 'normal' || isPlayingIdleActionRef.current) {
        return;
      }
      if (isCursorActiveRef.current) {
        // Paused while cursor-follow is active; will restart after 3s stillness.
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
  }, [clearIdleActionTimer, drawFromBag, enabled, mode, switchToClip]);

  // Schedule first occasional movement when starting directly in calm idle
  useEffect(() => {
    if (enabled && mode === 'chat' && phaseRef.current === 'normal' && !isPlayingIdleActionRef.current) {
      scheduleNextIdleAction();
    }
    return () => {
      clearIdleActionTimer();
    };
  }, [enabled, mode, scheduleNextIdleAction, clearIdleActionTimer]);

  const pickNextForPhase = useCallback(
    (targetPhase: FigiPhase): FigiClipId => {
      if (targetPhase === 'voice_listening') {
        const available = FIGI_POOLS.voiceListening.filter((id) => !brokenClipsRef.current.has(id));
        if (available.length === 0) return FIGI_FALLBACK_CLIP;
        return available[Math.floor(Math.random() * available.length)];
      }
      if (targetPhase === 'voice_quiet') {
        return 'idle_base';
      }
      if (targetPhase === 'working') {
        return drawFromBag(FIGI_POOLS.working, workingBagRef, lastWorkingPlayedRef);
      }
      return 'idle_base';
    },
    [drawFromBag]
  );

  const enterWorkingPhase = useCallback(() => {
    if (phaseRef.current === 'working') {
      return;
    }
    clearWorkingTimers();
    clearIdleActionTimer();
    isPlayingIdleActionRef.current = false;
    phaseRef.current = 'working';
    setIgnoreCursor(true);
    workingStartedAtRef.current = Date.now();
    const firstWorking = pickNextForPhase('working');
    switchToClip(firstWorking, true);
    setNextClipId(pickNextForPhase('working'));
  }, [clearIdleActionTimer, clearWorkingTimers, pickNextForPhase, switchToClip]);

  const enterIdlePhase = useCallback(
    (isUrgent: boolean) => {
      clearWorkingTimers();
      clearIdleActionTimer();
      isPlayingIdleActionRef.current = false;
      setIgnoreCursor(false);

      const targetPhase: FigiPhase =
        mode === 'voice'
          ? isVoiceMicActive
            ? 'voice_listening'
            : 'voice_quiet'
          : 'normal';
      phaseRef.current = targetPhase;

      const next = pickNextForPhase(targetPhase);
      switchToClip(next, isUrgent);

      if (targetPhase === 'normal') {
        scheduleNextIdleAction();
      } else {
        setNextClipId(pickNextForPhase(targetPhase));
      }
    },
    [
      clearIdleActionTimer,
      clearWorkingTimers,
      isVoiceMicActive,
      mode,
      pickNextForPhase,
      scheduleNextIdleAction,
      switchToClip,
    ]
  );

  // 1. User starts typing during greeting -> calm idle
  useEffect(() => {
    if (!enabled || mode !== 'chat') return;
    if (userIsTyping && phaseRef.current === 'greeting') {
      enterIdlePhase(true);
    }
  }, [enabled, mode, userIsTyping, enterIdlePhase]);

  // 2. Message sent -> working phase (cursor ignored)
  useEffect(() => {
    if (!enabled) return;
    if (lastMessageSentNonce !== prevSentNonceRef.current) {
      prevSentNonceRef.current = lastMessageSentNonce;
      enterWorkingPhase();
    }
  }, [enabled, lastMessageSentNonce, enterWorkingPhase]);

  // 3. Fallback sync with isThinking / isTyping
  useEffect(() => {
    if (!enabled) return;
    if ((isThinking || isTyping) && phaseRef.current !== 'working') {
      enterWorkingPhase();
    }
  }, [enabled, isThinking, isTyping, enterWorkingPhase]);

  // 4. Reply finished -> enforce min 1.5s working clip, then return cleanly to idle (master pose)
  useEffect(() => {
    if (!enabled) return;
    if (lastReplySuccessNonce !== prevSuccessNonceRef.current) {
      prevSuccessNonceRef.current = lastReplySuccessNonce;
      const finishWorking = () => {
        enterIdlePhase(true);
      };

      const elapsed = Date.now() - workingStartedAtRef.current;
      if (phaseRef.current === 'working' && elapsed < FIGI_TIMINGS.minWorkingClipMs) {
        const waitMs = FIGI_TIMINGS.minWorkingClipMs - elapsed;
        if (minWorkingHoldTimerRef.current) clearTimeout(minWorkingHoldTimerRef.current);
        minWorkingHoldTimerRef.current = setTimeout(() => {
          if (phaseRef.current === 'working') {
            finishWorking();
          }
        }, waitMs);
      } else if (phaseRef.current === 'working') {
        finishWorking();
      }
    }
  }, [enabled, lastReplySuccessNonce, enterIdlePhase]);

  // 5. Error or cancel -> return to calm idle
  useEffect(() => {
    if (!enabled) return;
    if (
      lastErrorOrCancelNonce !== prevErrorNonceRef.current ||
      (hasError && phaseRef.current === 'working')
    ) {
      prevErrorNonceRef.current = lastErrorOrCancelNonce;
      if (phaseRef.current === 'working') {
        enterIdlePhase(true);
      }
    }
  }, [enabled, lastErrorOrCancelNonce, hasError, enterIdlePhase]);

  // 6. Mode switch (chat <-> voice) & voice mic mute/unmute
  useEffect(() => {
    if (!enabled) return;
    const modeChanged = prevModeRef.current !== mode;
    const micChanged = prevVoiceMicRef.current !== isVoiceMicActive;
    prevModeRef.current = mode;
    prevVoiceMicRef.current = isVoiceMicActive;

    if (modeChanged || (mode === 'voice' && micChanged)) {
      if (phaseRef.current !== 'working') {
        enterIdlePhase(true);
      }
    }
  }, [enabled, mode, isVoiceMicActive, enterIdlePhase]);

  // Called by FigiPlayer when current clip reaches trimEnd
  const handleClipNearEnd = useCallback(() => {
    if (!enabled) return;

    if (phaseRef.current === 'greeting') {
      enterIdlePhase(false);
      return;
    }

    if (phaseRef.current === 'working') {
      const next = pickNextForPhase('working');
      switchToClip(next, false);
      setNextClipId(pickNextForPhase('working'));
      return;
    }

    if (phaseRef.current === 'normal') {
      if (isPlayingIdleActionRef.current) {
        isPlayingIdleActionRef.current = false;
        switchToClip('idle_base', false);
        scheduleNextIdleAction();
      }
      return;
    }

    const targetPhase: FigiPhase =
      mode === 'voice'
        ? isVoiceMicActive
          ? 'voice_listening'
          : 'voice_quiet'
        : 'normal';
    const next = pickNextForPhase(targetPhase);
    switchToClip(next, false);
    setNextClipId(pickNextForPhase(targetPhase));
  }, [
    enabled,
    enterIdlePhase,
    isVoiceMicActive,
    mode,
    pickNextForPhase,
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
        // Pause 20-30s calm timer while following cursor
        clearIdleActionTimer();
      } else if (wasActive && phaseRef.current === 'normal' && !isPlayingIdleActionRef.current) {
        // Restart 20-30s calm timer after cursor has been still for 3s
        scheduleNextIdleAction();
      }
    },
    [clearIdleActionTimer, scheduleNextIdleAction]
  );

  // Called by FigiPlayer when cursor takes over from a movement or greeting at a neutral point
  const handleCursorPreempted = useCallback(() => {
    clearIdleActionTimer();
    isPlayingIdleActionRef.current = false;
    isCursorActiveRef.current = true;
    phaseRef.current = 'normal';
    setIgnoreCursor(false);
    setUrgent(false);
    setClipId('idle_base');
    setNextClipId('idle_base');
  }, [clearIdleActionTimer]);

  useEffect(() => {
    return () => {
      clearWorkingTimers();
      clearIdleActionTimer();
    };
  }, [clearWorkingTimers, clearIdleActionTimer]);

  return {
    clipId,
    nextClipId,
    transitionNonce,
    urgent,
    ignoreCursor,
    onClipNearEnd: handleClipNearEnd,
    onClipError: handleClipError,
    onCursorActiveChange: handleCursorActiveChange,
    onCursorPreempted: handleCursorPreempted,
  };
}
