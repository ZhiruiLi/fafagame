import { isRecord, readArray, requireInt, requireString } from "./json-guard.js";
import type { Cell } from "./types.js";

export type FurniturePlane = "floor" | "wall";
export type WallSide = "south" | "north" | "west" | "east";

export interface InteriorGrid {
  readonly id: string;
  readonly width: number;
  readonly depth: number;
  readonly absent: readonly Cell[];
}

export interface PlacedFurniture {
  buildingId: string;
  plane: FurniturePlane;
  x: number;
  y: number;
  itemId: string;
}

export function parseInteriors(raw: unknown): readonly InteriorGrid[] {
  if (!isRecord(raw)) {
    throw new Error("Expected interiors object.");
  }
  const rooms = readArray(raw, "rooms", "interiors");
  const grids = rooms.map((entry, index) => parseRoom(entry, index));
  const ids = new Set<string>();
  for (const grid of grids) {
    if (ids.has(grid.id)) {
      throw new Error(`Duplicate interior '${grid.id}'.`);
    }
    ids.add(grid.id);
  }
  for (const id of ["tent", "house", "coop", "barn", "greenhouse"]) {
    if (!ids.has(id)) {
      throw new Error(`Missing interior '${id}'.`);
    }
  }
  return grids;
}

function parseRoom(entry: unknown, index: number): InteriorGrid {
  if (!isRecord(entry)) {
    throw new Error(`Expected interior object at index ${String(index)}.`);
  }
  const context = `interiors[${String(index)}]`;
  const absentRaw = readArray(entry, "absent", context);
  const absent: Cell[] = [];
  for (const cell of absentRaw) {
    if (!isRecord(cell)) {
      throw new Error(`Expected cell in ${context}.`);
    }
    absent.push({
      x: requireInt(cell, "x", context),
      y: requireInt(cell, "y", context),
    });
  }
  return {
    id: requireString(entry, "id", context),
    width: requireInt(entry, "width", context),
    depth: requireInt(entry, "depth", context),
    absent,
  };
}

export function floorExists(grid: InteriorGrid, x: number, y: number): boolean {
  if (x < 0 || y < 0 || x >= grid.width || y >= grid.depth) {
    return false;
  }
  return !grid.absent.some((cell) => cell.x === x && cell.y === y);
}

export function wallSide(grid: InteriorGrid, x: number, y: number): WallSide | null {
  if (!floorExists(grid, x, y)) {
    return null;
  }
  if (y === 0) {
    return "south";
  }
  if (y === grid.depth - 1) {
    return "north";
  }
  if (x === 0) {
    return "west";
  }
  if (x === grid.width - 1) {
    return "east";
  }
  return null;
}

export function retargetFurniture(
  pieces: readonly PlacedFurniture[],
  buildingId: string,
  to: InteriorGrid,
  acceptBag: (itemId: string) => boolean,
): PlacedFurniture[] {
  const kept = pieces.filter((piece) => piece.buildingId !== buildingId);
  const mine = pieces.filter((piece) => piece.buildingId === buildingId);
  const occupied = new Set<string>();
  const result = kept.map((piece) => ({ ...piece }));
  const pending: PlacedFurniture[] = [];
  for (const piece of mine) {
    if (piece.plane === "floor" && floorExists(to, piece.x, piece.y)) {
      result.push({ ...piece });
      occupied.add(spotKey("floor", piece.x, piece.y));
      continue;
    }
    if (piece.plane === "wall" && wallSide(to, piece.x, piece.y) !== null) {
      result.push({ ...piece });
      occupied.add(spotKey("wall", piece.x, piece.y));
      continue;
    }
    pending.push(piece);
  }
  for (const piece of pending) {
    if (
      piece.plane === "wall" &&
      floorExists(to, piece.x, piece.y) &&
      !occupied.has(spotKey("floor", piece.x, piece.y))
    ) {
      result.push({ ...piece, plane: "floor" });
      occupied.add(spotKey("floor", piece.x, piece.y));
      continue;
    }
    if (acceptBag(piece.itemId)) {
      continue;
    }
    const spot = firstEmptyFloor(to, occupied);
    if (spot !== null) {
      result.push({ ...piece, plane: "floor", x: spot.x, y: spot.y });
      occupied.add(spotKey("floor", spot.x, spot.y));
    }
  }
  return result;
}

function firstEmptyFloor(grid: InteriorGrid, occupied: ReadonlySet<string>): Cell | null {
  for (let y = 0; y < grid.depth; y += 1) {
    for (let x = 0; x < grid.width; x += 1) {
      if (!floorExists(grid, x, y) || occupied.has(spotKey("floor", x, y))) {
        continue;
      }
      return { x, y };
    }
  }
  return null;
}

function spotKey(plane: FurniturePlane, x: number, y: number): string {
  return `${plane}:${String(x)},${String(y)}`;
}
