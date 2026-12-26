/** Steps the look down when frames stay slow; never steps back up and never touches settings. */
const WINDOW_SEC = 3;
/** The main loop clamps a frame to this, so a frame this long was a pause or a hidden tab. */
export const FRAME_CAP_SEC = 0.25;
const COOLDOWN_SEC = 5;
export const MAX_DEGRADE_STAGE = 4;

export class Degrader {
  stage = 0;
  private seconds = 0;
  private frames = 0;
  private cooldown = 0;

  constructor(private readonly limitMs: number) {}

  /** Returns true when the stage just rose. */
  push(frameSec: number): boolean {
    // A hidden tab hands over one huge frame: that is not a slow device.
    if (frameSec >= FRAME_CAP_SEC) return false;
    this.cooldown = Math.max(0, this.cooldown - frameSec);
    this.seconds += frameSec;
    this.frames += 1;
    if (this.seconds < WINDOW_SEC) return false;
    const meanMs = (this.seconds / this.frames) * 1000;
    this.seconds = this.frames = 0;
    if (meanMs <= this.limitMs || this.cooldown > 0 || this.stage >= MAX_DEGRADE_STAGE) return false;
    this.stage += 1;
    this.cooldown = COOLDOWN_SEC;
    return true;
  }
}
