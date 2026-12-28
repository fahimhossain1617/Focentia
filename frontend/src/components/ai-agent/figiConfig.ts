export type FigiClipId =
  | 'idle_base'
  | 'good_morning'
  | 'hi'
  | 'thinking'
  | 'single_thinking'
  | 'keyboard_typing'
  | 'typing_intro'
  | 'typing_loop'
  | 'typing_outro'
  | 'thank_you'
  | 'good_night'
  | 'normal_movement'
  | 'normal_movement_2'
  | 'normal_movement_3'
  | 'playful'
  | 'walking';

/**
 * Resting neutral pose at clip boundaries:
 * - 'belly': standing, facing front, hands resting in front of belly, eyes open (master pose)
 */
export type FigiPose = 'belly';

export interface FigiClipMeta {
  id: FigiClipId;
  path: string;
  trimStart: number;
  trimEnd: number;
  startPose: FigiPose;
  endPose: FigiPose;
  loop?: boolean;
  /** Timestamps (in seconds) within the normalized clip where Figi is in the neutral front-facing master pose. */
  neutralTimesSec: readonly number[];
}

export const FIGI_FALLBACK_CLIP: FigiClipId = 'idle_base';
export const FIGI_POSTER_PATH = '/media/images/figi-poster.webp';
export const FIGI_IDLE_SHEET_PATH = '/media/images/figi_idle_sheet.webp';
export const FIGI_CURSOR_SHEET_PATH = '/media/images/figi_cursor_sheet.webp';

export const FIGI_CIRCLE_RING_COLOR = '#3A67B0';
export const FIGI_CIRCLE_BG_COLOR = '#0B1650';

export const FIGI_TIMINGS = {
  idleMovementMinMs: 5_000,
  idleMovementMaxMs: 8_000,
  goodNightInactivityMs: 5_000,
  goodNightStartHour: 19,
  goodNightEndHour: 5,
  neutralWaitMaxMs: 1_500,
  workingNeutralWaitMaxMs: 4_500,
  minWorkingClipMs: 1_500,
  frameReadyFallbackMs: 900,
  cursorIdleTimeoutMs: 3_000,
  cursorOpenEyeWaitMaxMs: 300,
} as const;

export const FIGI_CLIPS: Record<FigiClipId, FigiClipMeta> = {
  idle_base: {
    id: 'idle_base',
    path: FIGI_IDLE_SHEET_PATH,
    trimStart: 0,
    trimEnd: 8.0,
    startPose: 'belly',
    endPose: 'belly',
    loop: true,
    neutralTimesSec: [0],
  },
  good_morning: {
    id: 'good_morning',
    path: '/media/videos/figi_good_morning.mp4',
    trimStart: 0,
    trimEnd: 5.542,
    startPose: 'belly',
    endPose: 'belly',
    neutralTimesSec: [0.0, 5.333, 5.5],
  },
  hi: {
    id: 'hi',
    path: '/media/videos/figi_hi.mp4',
    trimStart: 0,
    trimEnd: 6.0,
    startPose: 'belly',
    endPose: 'belly',
    neutralTimesSec: [0.0, 3.583, 3.875, 5.375, 5.958],
  },
  thinking: {
    id: 'thinking',
    path: '/media/videos/figi_thinking.mp4',
    trimStart: 0,
    trimEnd: 7.708,
    startPose: 'belly',
    endPose: 'belly',
    neutralTimesSec: [0.0, 0.458, 7.5, 7.667],
  },
  single_thinking: {
    id: 'single_thinking',
    path: '/media/videos/figi_single_thinking.mp4',
    trimStart: 0,
    trimEnd: 6.0,
    startPose: 'belly',
    endPose: 'belly',
    neutralTimesSec: [0.0, 0.5, 0.875, 5.625, 5.958],
  },
  keyboard_typing: {
    id: 'keyboard_typing',
    path: '/media/videos/figi_keyboard_typing.mp4',
    trimStart: 0,
    trimEnd: 8.0,
    startPose: 'belly',
    endPose: 'belly',
    neutralTimesSec: [0.0, 0.375, 7.5, 7.958],
  },
  typing_intro: {
    id: 'typing_intro',
    path: '/media/videos/figi_typing_intro.mp4',
    trimStart: 0,
    trimEnd: 2.958,
    startPose: 'belly',
    endPose: 'belly',
    neutralTimesSec: [0.0, 2.917],
  },
  typing_loop: {
    id: 'typing_loop',
    path: '/media/videos/figi_typing_loop.mp4',
    trimStart: 0,
    trimEnd: 5.333,
    startPose: 'belly',
    endPose: 'belly',
    loop: true,
    neutralTimesSec: [2.667],
  },
  typing_outro: {
    id: 'typing_outro',
    path: '/media/videos/figi_typing_outro.mp4',
    trimStart: 0,
    trimEnd: 2.292,
    startPose: 'belly',
    endPose: 'belly',
    neutralTimesSec: [1.875, 2.25],
  },
  thank_you: {
    id: 'thank_you',
    path: '/media/videos/figi_thank_you.mp4',
    trimStart: 0,
    trimEnd: 6.0,
    startPose: 'belly',
    endPose: 'belly',
    neutralTimesSec: [0.0, 3.625, 3.875, 5.375, 5.958],
  },
  good_night: {
    id: 'good_night',
    path: '/media/videos/figi_good_night.mp4',
    trimStart: 0,
    trimEnd: 7.0,
    startPose: 'belly',
    endPose: 'belly',
    neutralTimesSec: [0.0, 3.583, 3.708, 6.667, 6.958],
  },
  normal_movement: {
    id: 'normal_movement',
    path: '/media/videos/figi_normal_movement.mp4',
    trimStart: 0,
    trimEnd: 8.0,
    startPose: 'belly',
    endPose: 'belly',
    neutralTimesSec: [0.0, 0.5, 1.0, 2.0, 4.5, 6.167, 7.5, 7.958],
  },
  normal_movement_2: {
    id: 'normal_movement_2',
    path: '/media/videos/figi_normal_movement(2).mp4',
    trimStart: 0,
    trimEnd: 7.917,
    startPose: 'belly',
    endPose: 'belly',
    neutralTimesSec: [0.0, 3.542, 6.708, 7.875],
  },
  normal_movement_3: {
    id: 'normal_movement_3',
    path: '/media/videos/figi_normal_movement(3).mp4',
    trimStart: 0,
    trimEnd: 7.792,
    startPose: 'belly',
    endPose: 'belly',
    neutralTimesSec: [0.0, 1.0, 4.375, 7.25, 7.75],
  },
  playful: {
    id: 'playful',
    path: '/media/videos/figi_playful.mp4',
    trimStart: 0,
    trimEnd: 8.708,
    startPose: 'belly',
    endPose: 'belly',
    neutralTimesSec: [0.0, 0.708, 6.458, 8.417, 8.667],
  },
  walking: {
    id: 'walking',
    path: '/media/videos/figi_walking.mp4',
    trimStart: 0,
    trimEnd: 6.0,
    startPose: 'belly',
    endPose: 'belly',
    neutralTimesSec: [0.0, 2.583, 3.125, 5.458, 5.958],
  },
};

export const FIGI_POOLS = {
  /** All movement clips that passed Section 3 master-pose verification (shuffled without repeats). */
  idleMovements: [
    'normal_movement',
    'normal_movement_2',
    'normal_movement_3',
    'playful',
    'walking',
  ] as const satisfies readonly FigiClipId[],
  /** Ball thinking clips alternated in Stage 2 / Stage 4. */
  thinkingBalls: [
    'thinking',
    'single_thinking',
  ] as const satisfies readonly FigiClipId[],
  /** All clips that belong to the thinking/typing flow (cursor ignored, extended neutral wait). */
  working: [
    'keyboard_typing',
    'thinking',
    'single_thinking',
    'typing_intro',
    'typing_loop',
    'typing_outro',
  ] as const satisfies readonly FigiClipId[],
  voiceListening: [
    'normal_movement',
    'normal_movement_2',
    'normal_movement_3',
  ] as const satisfies readonly FigiClipId[],
  voiceQuiet: [
    'idle_base',
  ] as const satisfies readonly FigiClipId[],
} as const;

export function getFigiClipMeta(id: FigiClipId): FigiClipMeta {
  return FIGI_CLIPS[id] || FIGI_CLIPS[FIGI_FALLBACK_CLIP];
}
