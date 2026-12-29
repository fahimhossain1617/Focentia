export interface DotsController {
  setRms(rms: number): void;
  stop(): void;
}

export function createDots(el: HTMLElement): DotsController;
