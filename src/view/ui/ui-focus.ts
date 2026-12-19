import { sameGridDir, type GridDir } from "../input/semantic-input.js";
import type { Rect } from "./ui-theme.js";

export const UI_FOCUS_DAS_MS = 350;
export const UI_FOCUS_ARR_MS = 120;
export const UI_FOCUS_COLOR = "#FFE57F";

export interface FocusGridCoord {
  readonly group: string;
  readonly row: number;
  readonly col: number;
}

export interface FocusNode {
  readonly id: string;
  readonly rect: Rect;
  readonly grid?: FocusGridCoord;
  readonly onConfirm?: () => void;
  readonly onQuickTransfer?: () => void;
}

export class UiFocusController {
  private nodes: FocusNode[] = [];
  private focusedIdState: string | null = null;
  private heldDir: GridDir | null = null;
  private holdMs = 0;
  private arrAccumMs = 0;
  private inRepeat = false;

  public get focusedId(): string | null {
    return this.focusedIdState;
  }

  public get focusedNode(): FocusNode | null {
    if (this.focusedIdState === null) {
      return null;
    }
    return this.nodes.find((n) => n.id === this.focusedIdState) ?? null;
  }

  public clear(): void {
    this.nodes = [];
  }

  public register(node: FocusNode): void {
    this.nodes.push(node);
  }

  public setFocus(id: string | null): void {
    this.focusedIdState = id;
  }

  public reset(): void {
    this.focusedIdState = null;
    this.resetRepeat();
  }

  public resetRepeat(): void {
    this.heldDir = null;
    this.holdMs = 0;
    this.arrAccumMs = 0;
    this.inRepeat = false;
  }

  public ensureValid(defaultId: string | null): string | null {
    if (this.nodes.length === 0) {
      this.focusedIdState = null;
      return null;
    }
    if (this.focusedIdState !== null && this.nodes.some((n) => n.id === this.focusedIdState)) {
      return this.focusedIdState;
    }
    if (defaultId !== null && this.nodes.some((n) => n.id === defaultId)) {
      this.focusedIdState = defaultId;
      return defaultId;
    }
    this.focusedIdState = this.nodes[0]?.id ?? null;
    return this.focusedIdState;
  }

  public updateDirection(dir: GridDir | null, dtMs: number): boolean {
    if (dir === null) {
      this.resetRepeat();
      return false;
    }
    const safeDt = Math.max(0, dtMs);
    if (!sameGridDir(dir, this.heldDir)) {
      this.heldDir = dir;
      this.holdMs = 0;
      this.arrAccumMs = 0;
      this.inRepeat = false;
      return this.move(dir);
    }

    this.holdMs += safeDt;
    if (!this.inRepeat) {
      if (this.holdMs >= UI_FOCUS_DAS_MS) {
        this.inRepeat = true;
        this.arrAccumMs = this.holdMs - UI_FOCUS_DAS_MS;
        return this.move(dir);
      }
      return false;
    }

    this.arrAccumMs += safeDt;
    if (this.arrAccumMs >= UI_FOCUS_ARR_MS) {
      this.arrAccumMs -= UI_FOCUS_ARR_MS;
      return this.move(dir);
    }
    return false;
  }

  public move(dir: GridDir): boolean {
    const current = this.focusedNode;
    if (current === null) {
      if (this.nodes.length > 0 && this.nodes[0] !== undefined) {
        this.focusedIdState = this.nodes[0].id;
        return true;
      }
      return false;
    }

    if (current.grid !== undefined) {
      const targetRow = current.grid.row + dir.dy;
      const targetCol = current.grid.col + dir.dx;
      const exact = this.nodes.find(
        (n) =>
          n.grid !== undefined &&
          n.grid.group === current.grid?.group &&
          n.grid.row === targetRow &&
          n.grid.col === targetCol,
      );
      if (exact !== undefined) {
        this.focusedIdState = exact.id;
        return true;
      }

      // Same-group grid edge: allow jumping to another group in the pressed direction,
      // but never wrap around within the same group.
      const crossGroup = findSpatialNeighbor(
        current,
        this.nodes.filter((n) => n.id !== current.id && n.grid?.group !== current.grid?.group),
        dir,
      );
      if (crossGroup !== null) {
        this.focusedIdState = crossGroup.id;
        return true;
      }
      return false;
    }

    const next = findSpatialNeighbor(
      current,
      this.nodes.filter((n) => n.id !== current.id),
      dir,
    );
    if (next !== null) {
      this.focusedIdState = next.id;
      return true;
    }
    return false;
  }

  public confirm(): boolean {
    const node = this.focusedNode;
    if (node?.onConfirm === undefined) {
      return false;
    }
    node.onConfirm();
    return true;
  }

  public quickTransfer(): boolean {
    const node = this.focusedNode;
    if (node?.onQuickTransfer === undefined) {
      return false;
    }
    node.onQuickTransfer();
    return true;
  }
}

function findSpatialNeighbor(
  current: FocusNode,
  candidates: readonly FocusNode[],
  dir: GridDir,
): FocusNode | null {
  const cx = current.rect.x + current.rect.width * 0.5;
  const cy = current.rect.y + current.rect.height * 0.5;

  let best: FocusNode | null = null;
  let bestScore = Number.POSITIVE_INFINITY;

  for (const cand of candidates) {
    const tx = cand.rect.x + cand.rect.width * 0.5;
    const ty = cand.rect.y + cand.rect.height * 0.5;
    const dx = tx - cx;
    const dy = ty - cy;

    const primary = dx * dir.dx + dy * dir.dy;
    if (primary <= 4) {
      continue;
    }
    const secondary = Math.abs(dir.dx !== 0 ? dy : dx);
    // Strongly favor aligned items along the axis of movement
    const score = primary + secondary * 2.4;
    if (score < bestScore) {
      bestScore = score;
      best = cand;
    }
  }
  return best;
}

export function drawWarmFocusRing(
  ctx: CanvasRenderingContext2D,
  rect: Rect,
  radius = 12,
  lineWidth = 3.5,
): void {
  ctx.save();
  ctx.strokeStyle = "rgba(75, 54, 44, 0.72)";
  ctx.lineWidth = lineWidth + 2.5;
  ctx.beginPath();
  ctx.roundRect(rect.x - 2, rect.y - 2, rect.width + 4, rect.height + 4, radius);
  ctx.stroke();

  ctx.strokeStyle = UI_FOCUS_COLOR;
  ctx.lineWidth = lineWidth;
  ctx.beginPath();
  ctx.roundRect(rect.x - 2, rect.y - 2, rect.width + 4, rect.height + 4, radius);
  ctx.stroke();
  ctx.restore();
}

export function drawDashedHeldOutline(
  ctx: CanvasRenderingContext2D,
  rect: Rect,
  radius = 10,
): void {
  ctx.save();
  ctx.strokeStyle = UI_FOCUS_COLOR;
  ctx.lineWidth = 2.5;
  ctx.setLineDash([6, 4]);
  ctx.beginPath();
  ctx.roundRect(rect.x + 1, rect.y + 1, rect.width - 2, rect.height - 2, radius);
  ctx.stroke();
  ctx.restore();
}
