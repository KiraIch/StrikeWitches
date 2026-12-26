/** Fixed-step accumulator (01 §1.5). Time beyond maxSubsteps / fixedHz per frame is dropped. */
export class FixedClock {
  private accumulator = 0;
  readonly stepSec: number;

  constructor(
    fixedHz: number,
    private readonly maxSubsteps: number,
  ) {
    this.stepSec = 1 / fixedHz;
  }

  advance(frameSec: number, step: () => void): number {
    this.accumulator += Math.min(Math.max(frameSec, 0), this.maxSubsteps * this.stepSec);
    let steps = 0;
    while (this.accumulator >= this.stepSec - 1e-9 && steps < this.maxSubsteps) {
      step();
      this.accumulator -= this.stepSec;
      steps++;
    }
    return steps;
  }

  /** Interpolation factor between the previous and current simulation state. */
  get alpha(): number {
    return Math.min(1, Math.max(0, this.accumulator / this.stepSec));
  }

  reset(): void {
    this.accumulator = 0;
  }
}
