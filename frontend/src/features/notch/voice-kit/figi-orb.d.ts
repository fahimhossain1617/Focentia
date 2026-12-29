export interface FigiOrbController {
  setLevel(level: number | null): void;
  destroy(): void;
}

export function createFigiOrb(
  canvas: HTMLCanvasElement,
  opts?: { light?: boolean }
): FigiOrbController | null;
