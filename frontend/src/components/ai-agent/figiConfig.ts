export type FigiClipId =
  | 'idle_base'
  | 'good_morning'
  | 'thinking'
  | 'normal_movement'
  | 'normal_movement_2'
  | 'normal_movement_3'
  | 'playful';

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
  idleActionMinMs: 20_000,
  idleActionMaxMs: 30_000,
  neutralWaitMaxMs: 1_500,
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
  thinking: {
    id: 'thinking',
    path: '/media/videos/figi_thinking.mp4',
    trimStart: 0,
    trimEnd: 7.708,
    startPose: 'belly',
    endPose: 'belly',
    neutralTimesSec: [0.0, 0.458, 7.5, 7.667],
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
};

export const FIGI_POOLS = {
  /** All movement clips that passed Section 3 master-pose verification (shuffled without repeats). */
  idleMovements: [
    'normal_movement',
    'normal_movement_2',
    'normal_movement_3',
    'playful',
  ] as const satisfies readonly FigiClipId[],
  /** Thinking/typing clips that passed Section 3 master-pose verification. */
  working: [
    'thinking',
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
