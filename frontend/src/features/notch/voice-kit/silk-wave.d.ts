export interface SilkWaveController {
  setRms(rms: number): void;
  start(): void;
  stop(): void;
}

export function createSilkWave(
  canvas: HTMLCanvasElement,
  opts?: { light?: boolean }
): SilkWaveController | null;
