import { sameGridDir, type GridDir } from "./input/semantic-input.js";

export const CAVE_DAS_MS = 220;
export const CAVE_ARR_MS = 160;
export const CAVE_MIN_TAP_MS = 80;
export const CAVE_BLOCKED_RETRY_MS = 80;

export class CaveStepController {
  private activeDir: GridDir | null = null;
  private holdMs = 0;
  private arrAccumMs = 0;
  private inRepeat = false;
  private pendingInitial = false;
  private cooldownMs = 0;

  public reset(): void {
    this.activeDir = null;
    this.holdMs = 0;
    this.arrAccumMs = 0;
    this.inRepeat = false;
    this.pendingInitial = false;
    this.cooldownMs = 0;
  }

  public notifyStepResult(ok: boolean): void {
    this.cooldownMs = ok ? CAVE_MIN_TAP_MS : CAVE_BLOCKED_RETRY_MS;
  }

  public update(
    heldDir: GridDir | null,
    dtMs: number,
    suspended: boolean,
    animLocked = false,
  ): GridDir | null {
    const safeDt = Math.max(0, dtMs);
    this.cooldownMs = Math.max(0, this.cooldownMs - safeDt);

    if (suspended) {
      this.activeDir = null;
      this.holdMs = 0;
      this.arrAccumMs = 0;
      this.inRepeat = false;
      this.pendingInitial = false;
      return null;
    }

    if (heldDir === null) {
      this.activeDir = null;
      this.holdMs = 0;
      this.arrAccumMs = 0;
      this.inRepeat = false;
      this.pendingInitial = false;
      return null;
    }

    if (!sameGridDir(heldDir, this.activeDir)) {
      this.activeDir = heldDir;
      this.holdMs = 0;
      this.arrAccumMs = 0;
      this.inRepeat = false;
      if (this.cooldownMs <= 0 && !animLocked) {
        this.pendingInitial = false;
        return heldDir;
      }
      this.pendingInitial = true;
      return null;
    }

    if (this.pendingInitial) {
      if (this.cooldownMs <= 0 && !animLocked) {
        this.pendingInitial = false;
        this.holdMs = 0;
        this.arrAccumMs = 0;
        this.inRepeat = false;
        return heldDir;
      }
      return null;
    }

    this.holdMs += safeDt;
    if (!this.inRepeat) {
      if (this.holdMs >= CAVE_DAS_MS) {
        this.inRepeat = true;
        this.arrAccumMs = this.holdMs - CAVE_DAS_MS;
        if (this.cooldownMs <= 0 && !animLocked) {
          return heldDir;
        }
      }
      return null;
    }

    this.arrAccumMs += safeDt;
    if (this.arrAccumMs >= CAVE_ARR_MS && this.cooldownMs <= 0 && !animLocked) {
      this.arrAccumMs -= CAVE_ARR_MS;
      return heldDir;
    }
    return null;
  }
}
