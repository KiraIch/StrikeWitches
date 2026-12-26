/** In-mission hints (09 A8): a pure state machine that never touches the simulation. */
import type { TutorialStep } from '../core/types';

export interface TutorialFacts {
  coreEnemy: boolean;
  coreExposed: boolean;
  lowAmmo: boolean;
}

export class Tutorial {
  private index = 0;
  private shown = false;
  private elapsed = 0;

  constructor(private readonly steps: readonly TutorialStep[]) {}

  /** The step on screen, or null. */
  get current(): TutorialStep | null {
    return this.shown ? (this.steps[this.index] ?? null) : null;
  }

  update(dt: number, facts: TutorialFacts): void {
    const step = this.steps[this.index];
    if (!step) return;
    if (!this.shown) {
      const ready =
        step.trigger === 'start' ||
        step.trigger === 'previous_done' ||
        (step.trigger === 'core_enemy' && facts.coreEnemy) ||
        (step.trigger === 'core_exposed' && facts.coreExposed) ||
        (step.trigger === 'low_ammo' && facts.lowAmmo);
      if (!ready) return;
      this.shown = true;
      this.elapsed = 0;
    }
    this.elapsed += dt;
    if (this.elapsed >= step.timeoutSec) this.next();
  }

  /** An action only completes the hint that is on screen. */
  complete(on: TutorialStep['completeOn']): void {
    if (this.current?.completeOn === on) this.next();
  }

  private next(): void {
    this.index += 1;
    this.shown = false;
  }
}

export const tutorialText = (step: TutorialStep, device: string): string =>
  device === 'touch' ? step.touchText : device === 'gamepad' ? step.padText : step.text;
