export const COLS = 6;
export const ROWS = 8;
export type Board = number[][]; // 0 empty, 2..7 navy shade brick

export interface BrickPlacement {
  shape: number[][];
  x: number;
  landY: number;
  id: number;
}

export const emptyBoard = (): Board =>
  Array.from({ length: ROWS }, () => Array<number>(COLS).fill(0));

export const BUILDING_PLAN: BrickPlacement[] = [
  // Step 1 (rows 6-7): 5 pieces
  { shape: [[1, 1, 1]], x: 0, landY: 7, id: 2 },
  { shape: [[1, 1, 1]], x: 3, landY: 7, id: 4 },
  { shape: [[1, 1], [1, 1]], x: 0, landY: 5, id: 3 },
  { shape: [[1, 1]], x: 2, landY: 6, id: 5 },
  { shape: [[1, 1]], x: 4, landY: 6, id: 6 },
  // Step 2 (rows 4-5): 8 cumulative pieces
  { shape: [[1, 1, 1, 1]], x: 2, landY: 5, id: 2 },
  { shape: [[1, 1, 1]], x: 0, landY: 4, id: 6 },
  { shape: [[1, 1, 1]], x: 3, landY: 4, id: 4 },
  // Step 3 (rows 2-3): 12 cumulative pieces
  { shape: [[1, 1], [1, 1]], x: 4, landY: 2, id: 3 },
  { shape: [[1, 1]], x: 0, landY: 3, id: 5 },
  { shape: [[1, 1]], x: 2, landY: 3, id: 7 },
  { shape: [[1, 1, 1, 1]], x: 0, landY: 2, id: 4 },
  // Step 4 (rows 0-1): 16 cumulative pieces (100% FULL)
  { shape: [[1, 1], [1, 1]], x: 1, landY: 0, id: 6 },
  { shape: [[1], [1]], x: 0, landY: 0, id: 5 },
  { shape: [[1, 1, 1]], x: 3, landY: 1, id: 3 },
  { shape: [[1, 1, 1]], x: 3, landY: 0, id: 7 },
];

export const STEP_PIECE_COUNTS = [5, 8, 12, 16] as const;

export function resolveTargetPieces(progress: number, step?: 1 | 2 | 3 | 4): number {
  if (step && step >= 1 && step <= 4) {
    return STEP_PIECE_COUNTS[step - 1];
  }
  if (progress <= 0.25) return STEP_PIECE_COUNTS[0];
  if (progress <= 0.5) return STEP_PIECE_COUNTS[1];
  if (progress <= 0.75) return STEP_PIECE_COUNTS[2];
  return STEP_PIECE_COUNTS[3];
}

export const stamp = (b: Board, shape: number[][], x: number, y: number, id: number): Board => {
  const next = b.map((row) => [...row]);
  shape.forEach((row, r) =>
    row.forEach((v, c) => {
      if (v && y + r >= 0 && y + r < ROWS && x + c >= 0 && x + c < COLS) {
        next[y + r][x + c] = id;
      }
    })
  );
  return next;
};
