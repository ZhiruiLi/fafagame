import { SimWorld, type Cell } from "../sim/index.js";
import { sameGridDir, type GridDir } from "./input/semantic-input.js";

export const LAYOUT_CURSOR_DAS_MS = 220;
export const LAYOUT_CURSOR_ARR_MS = 120;

export class LayoutCursorController {
  private cursorCell: Cell | null = null;
  private heldDir: GridDir | null = null;
  private holdMs = 0;
  private arrAccumMs = 0;
  private inRepeat = false;

  public get cell(): Cell | null {
    return this.cursorCell;
  }

  public enter(initialCell: Cell): void {
    this.cursorCell = clampToMap(initialCell);
    this.resetRepeat();
  }

  public exit(): void {
    this.cursorCell = null;
    this.resetRepeat();
  }

  public onPointerMove(cell: Cell | null, movedEnough: boolean): void {
    if (!movedEnough || cell === null) {
      return;
    }
    this.cursorCell = clampToMap(cell);
  }

  public update(dir: GridDir | null, dtMs: number): Cell | null {
    if (this.cursorCell === null) {
      return null;
    }
    if (dir === null) {
      this.resetRepeat();
      return this.cursorCell;
    }

    const safeDt = Math.max(0, dtMs);
    if (!sameGridDir(dir, this.heldDir)) {
      this.heldDir = dir;
      this.holdMs = 0;
      this.arrAccumMs = 0;
      this.inRepeat = false;
      this.stepBy(dir);
      return this.cursorCell;
    }

    this.holdMs += safeDt;
    if (!this.inRepeat) {
      if (this.holdMs >= LAYOUT_CURSOR_DAS_MS) {
        this.inRepeat = true;
        this.arrAccumMs = this.holdMs - LAYOUT_CURSOR_DAS_MS;
        this.stepBy(dir);
      }
      return this.cursorCell;
    }

    this.arrAccumMs += safeDt;
    if (this.arrAccumMs >= LAYOUT_CURSOR_ARR_MS) {
      this.arrAccumMs -= LAYOUT_CURSOR_ARR_MS;
      this.stepBy(dir);
    }
    return this.cursorCell;
  }

  private stepBy(dir: GridDir): void {
    if (this.cursorCell === null) {
      return;
    }
    // Note: in surface coordinates y increases northward (W = -1 on screen means y + 1 in sim grid)
    this.cursorCell = clampToMap({
      x: this.cursorCell.x + dir.dx,
      y: this.cursorCell.y - dir.dy,
    });
  }

  private resetRepeat(): void {
    this.heldDir = null;
    this.holdMs = 0;
    this.arrAccumMs = 0;
    this.inRepeat = false;
  }
}

function clampToMap(cell: Cell): Cell {
  return {
    x: Math.max(0, Math.min(SimWorld.width - 1, cell.x)),
    y: Math.max(0, Math.min(SimWorld.height - 1, cell.y)),
  };
}
