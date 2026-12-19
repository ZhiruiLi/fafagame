import { Terrain, findBehavior, type Cell, type SimWorld } from "../sim/index.js";

export const FARM_REPEAT_START_MS = 300;
export const FARM_REPEAT_INTERVAL_MS = 200;
export const FARM_DRAG_SAME_CELL_MS = 120;

export type FarmWhitelistAction = "harvest" | "till" | "plant" | "water";

export function classifySurfaceFarmAction(world: SimWorld, cell: Cell): FarmWhitelistAction | null {
  const terrain = world.terrainAt(cell);
  if (terrain !== Terrain.Soil && terrain !== Terrain.Greenhouse) {
    return null;
  }
  if (world.isMature(cell)) {
    return "harvest";
  }

  const held = world.heldDef;
  if (held !== null && findBehavior(held, "placeable") !== null) {
    return null;
  }

  const toolAction = held !== null ? (findBehavior(held, "tool")?.action ?? "") : "";
  if (toolAction === "till" && !world.isTilled(cell)) {
    return "till";
  }
  if (
    held !== null &&
    findBehavior(held, "seed") !== null &&
    world.isTilled(cell) &&
    !world.hasCrop(cell)
  ) {
    return "plant";
  }
  if (toolAction === "water" && world.isTilled(cell) && !world.isWatered(cell)) {
    return "water";
  }
  return null;
}

export function isInteriorPlotMature(world: SimWorld, cell: Cell): boolean {
  const plot = world.interiorPlot(cell);
  if (plot?.hasCrop !== true) {
    return false;
  }
  const crop = world.catalog.findCrop(plot.cropId);
  return crop !== null && plot.growth >= crop.growthDays;
}

export function classifyInteriorFarmAction(
  world: SimWorld,
  cell: Cell,
): FarmWhitelistAction | null {
  const plot = world.interiorPlot(cell);
  if (plot === null) {
    return null;
  }
  if (isInteriorPlotMature(world, cell)) {
    return "harvest";
  }
  const held = world.heldDef;
  if (held !== null && findBehavior(held, "placeable") !== null) {
    return null;
  }
  const toolAction = held !== null ? (findBehavior(held, "tool")?.action ?? "") : "";
  if (toolAction === "till" && !plot.tilled) {
    return "till";
  }
  if (held !== null && findBehavior(held, "seed") !== null && plot.tilled && !plot.hasCrop) {
    return "plant";
  }
  if (toolAction === "water" && plot.tilled && !plot.watered) {
    return "water";
  }
  return null;
}

export function surfaceCellSignature(world: SimWorld, cell: Cell): string {
  return `${cell.x},${cell.y}:${world.isTilled(cell) ? 1 : 0}:${world.hasCrop(cell) ? 1 : 0}:${world.isWatered(cell) ? 1 : 0}:${world.isMature(cell) ? 1 : 0}`;
}

export function interiorCellSignature(world: SimWorld, cell: Cell): string {
  const p = world.interiorPlot(cell);
  if (p === null) {
    return `${cell.x},${cell.y}:none`;
  }
  const mature = isInteriorPlotMature(world, cell);
  return `${cell.x},${cell.y}:${p.tilled ? 1 : 0}:${p.hasCrop ? 1 : 0}:${p.watered ? 1 : 0}:${mature ? 1 : 0}`;
}

export class FarmRepeatController {
  private holding = false;
  private stoppedForHold = false;
  private holdMs = 0;
  private repeatAccumMs = 0;
  private inRepeat = false;
  private lastSuccessSig: string | null = null;

  private dragging = false;
  private dragStopped = false;
  private lastDragCellKey: string | null = null;
  private readonly cellCooldownUntilMs = new Map<string, number>();

  public get isStoppedForHold(): boolean {
    return this.stoppedForHold;
  }

  public onPrimaryPress(): void {
    this.holding = true;
    this.stoppedForHold = false;
    this.holdMs = 0;
    this.repeatAccumMs = 0;
    this.inRepeat = false;
    this.lastSuccessSig = null;
  }

  public onPrimaryRelease(): void {
    this.holding = false;
    this.stoppedForHold = false;
    this.holdMs = 0;
    this.repeatAccumMs = 0;
    this.inRepeat = false;
    this.lastSuccessSig = null;
  }

  public onMouseDragStart(initialCell: Cell | null, nowMs: number): void {
    this.dragging = true;
    this.dragStopped = false;
    this.lastDragCellKey = initialCell !== null ? `${initialCell.x},${initialCell.y}` : null;
    if (this.lastDragCellKey !== null) {
      this.cellCooldownUntilMs.set(this.lastDragCellKey, nowMs + FARM_DRAG_SAME_CELL_MS);
    }
  }

  public onMouseDragEnd(): void {
    this.dragging = false;
    this.dragStopped = false;
    this.lastDragCellKey = null;
  }

  public stopHold(): void {
    this.stoppedForHold = true;
    this.dragStopped = true;
  }

  public reset(): void {
    this.onPrimaryRelease();
    this.onMouseDragEnd();
    this.cellCooldownUntilMs.clear();
  }

  public recordSuccessSignature(sig: string): void {
    this.lastSuccessSig = sig;
  }

  public shouldSkipSignature(sig: string): boolean {
    return this.lastSuccessSig === sig;
  }

  public tickHold(primaryHeld: boolean, dtMs: number): boolean {
    if (!primaryHeld) {
      if (this.holding) {
        this.onPrimaryRelease();
      }
      return false;
    }
    if (!this.holding) {
      this.onPrimaryPress();
      return false;
    }
    if (this.stoppedForHold) {
      return false;
    }

    const safeDt = Math.max(0, dtMs);
    this.holdMs += safeDt;
    if (!this.inRepeat) {
      if (this.holdMs >= FARM_REPEAT_START_MS) {
        this.inRepeat = true;
        this.repeatAccumMs = this.holdMs - FARM_REPEAT_START_MS;
        return true;
      }
      return false;
    }

    this.repeatAccumMs += safeDt;
    if (this.repeatAccumMs >= FARM_REPEAT_INTERVAL_MS) {
      this.repeatAccumMs -= FARM_REPEAT_INTERVAL_MS;
      return true;
    }
    return false;
  }

  public tryMouseDragCell(cell: Cell | null, inReachFlag: boolean, nowMs: number): boolean {
    if (!this.dragging || this.dragStopped) {
      return false;
    }
    if (cell === null || !inReachFlag) {
      this.dragStopped = true;
      return false;
    }
    const key = `${cell.x},${cell.y}`;
    if (key === this.lastDragCellKey) {
      return false;
    }
    const cd = this.cellCooldownUntilMs.get(key) ?? 0;
    if (nowMs < cd) {
      return false;
    }
    this.lastDragCellKey = key;
    this.cellCooldownUntilMs.set(key, nowMs + FARM_DRAG_SAME_CELL_MS);
    return true;
  }
}
