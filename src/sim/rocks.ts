import {
  canPlace,
  cellKey,
  doorFrontCell,
  footprintCells,
  homeSiteLegal,
  pathsStayOpen,
  shippingCellFor,
  type BuildingDef,
  type BuildingKind,
} from "./buildings.js";
import {
  BOAT_CELL,
  FISHING_CELL,
  MAP_HEIGHT,
  MAP_WIDTH,
  SHIPPING_CELL,
  SOIL_X0,
  SOIL_X1,
  SOIL_Y0,
  SOIL_Y1,
  SPAWN_CELL,
  TENT_CELL,
  TENT_DOOR_FRONT,
  isBushCell,
  isClearingBounds,
  isInBounds,
  isPondCell,
  isSoilCell,
  isWalkableTerrain,
  mapTerrain,
  orthogonalNeighbors,
} from "./island-map.js";
import { isRecord, readArray } from "./json-guard.js";
import { sameCell, type Cell } from "./types.js";

export const ROCK_COUNT = 8;

export function parseRockLayout(raw: unknown): readonly Cell[] {
  if (!isRecord(raw)) {
    throw new Error("Invalid rocks.json root.");
  }
  const entries = readArray(raw, "cells", "rocks.json");
  const cells: Cell[] = [];
  for (const entry of entries) {
    if (!isRecord(entry)) {
      throw new Error("Rock cell must be an object.");
    }
    const x = entry["x"];
    const y = entry["y"];
    if (
      typeof x !== "number" ||
      typeof y !== "number" ||
      !Number.isInteger(x) ||
      !Number.isInteger(y)
    ) {
      throw new Error("Rock cell x and y must be integers.");
    }
    cells.push({ x, y });
  }
  return cells;
}

export function parseCaveEntranceCell(raw: unknown, rocks: readonly Cell[]): Cell {
  if (!isRecord(raw)) {
    throw new Error("Invalid rocks.json root.");
  }
  const entry = raw["caveEntranceCell"];
  if (entry === undefined) {
    const fallback = rocks[3] ?? rocks[0];
    if (fallback === undefined) {
      throw new Error("Missing caveEntranceCell in rocks.json.");
    }
    return { x: fallback.x, y: fallback.y };
  }
  if (!isRecord(entry)) {
    throw new Error("caveEntranceCell must be an object.");
  }
  const x = entry["x"];
  const y = entry["y"];
  if (
    typeof x !== "number" ||
    typeof y !== "number" ||
    !Number.isInteger(x) ||
    !Number.isInteger(y)
  ) {
    throw new Error("caveEntranceCell x and y must be integers.");
  }
  const cell: Cell = { x, y };
  if (!rocks.some((candidate) => sameCell(candidate, cell))) {
    throw new Error(`caveEntranceCell (${String(x)},${String(y)}) must exist in rocks.json cells.`);
  }
  return cell;
}

function key(cell: Cell): string {
  return cellKey(cell);
}

function inSpawnRing(cell: Cell): boolean {
  return Math.max(Math.abs(cell.x - SPAWN_CELL.x), Math.abs(cell.y - SPAWN_CELL.y)) <= 1;
}

export function isOpenClearing(cell: Cell): boolean {
  if (!isClearingBounds(cell)) {
    return false;
  }
  if (isPondCell(cell) || isSoilCell(cell)) {
    return false;
  }
  if (isBushCell(cell)) {
    return false;
  }
  if (sameCell(cell, TENT_CELL) || sameCell(cell, SHIPPING_CELL) || sameCell(cell, SPAWN_CELL)) {
    return false;
  }
  return true;
}

function baseWalkable(cell: Cell): boolean {
  if (!isInBounds(cell.x, cell.y)) {
    return false;
  }
  return isWalkableTerrain(mapTerrain(cell.x, cell.y));
}

function lifeGoals(): Cell[][] {
  const goals = [orthogonalNeighbors(BOAT_CELL), orthogonalNeighbors(FISHING_CELL)];
  for (let x = SOIL_X0; x <= SOIL_X1; x += 1) {
    for (let y = SOIL_Y0; y <= SOIL_Y1; y += 1) {
      goals.push(orthogonalNeighbors({ x, y }));
    }
  }
  return goals;
}

function routeGoals(): Cell[][] {
  return [orthogonalNeighbors(BOAT_CELL), orthogonalNeighbors(FISHING_CELL)];
}

function walkable(cell: Cell, rocks: ReadonlySet<string>, blocked: ReadonlySet<string>): boolean {
  return baseWalkable(cell) && !rocks.has(key(cell)) && !blocked.has(key(cell));
}

function routesStayOpen(
  start: Cell,
  rocks: ReadonlySet<string>,
  blocked: ReadonlySet<string>,
): boolean {
  return pathsStayOpen(start, routeGoals(), (cell) => walkable(cell, rocks, blocked));
}

function findDef(buildings: readonly BuildingDef[], id: BuildingKind): BuildingDef {
  const found = buildings.find((def) => def.id === id);
  if (found === undefined) {
    throw new Error(`Missing building def '${id}'.`);
  }
  return found;
}

function hasLegalSite(
  def: BuildingDef,
  rocks: readonly Cell[],
  rockKeys: ReadonlySet<string>,
): boolean {
  const openGround = (cell: Cell): boolean => isOpenClearing(cell) && !rockKeys.has(key(cell));
  const frontOk = (cell: Cell): boolean => walkable(cell, rockKeys, new Set());
  for (let x = 0; x < MAP_WIDTH; x += 1) {
    for (let y = 0; y < MAP_HEIGHT; y += 1) {
      const anchor = { x, y };
      if (!canPlace(def, anchor, rocks, openGround, frontOk)) {
        continue;
      }
      const blocked = new Set(footprintCells(def, anchor).map((cell) => key(cell)));
      if (routesStayOpen(TENT_DOOR_FRONT, rockKeys, blocked)) {
        return true;
      }
    }
  }
  return false;
}

function hasLegalHouse(
  buildings: readonly BuildingDef[],
  rocks: readonly Cell[],
  rockKeys: ReadonlySet<string>,
): boolean {
  const house = findDef(buildings, "house");
  const tent = findDef(buildings, "tent");
  const openGround = (cell: Cell): boolean => isOpenClearing(cell) && !rockKeys.has(key(cell));
  for (let x = 0; x < MAP_WIDTH; x += 1) {
    for (let y = 0; y < MAP_HEIGHT; y += 1) {
      const anchor = { x, y };
      const legal = homeSiteLegal(
        house,
        anchor,
        tent,
        TENT_CELL,
        openGround,
        rocks,
        (start, blocked) => routesStayOpen(start, rockKeys, blocked),
      );
      if (!legal) {
        continue;
      }
      const ship = shippingCellFor(house, anchor);
      const front = doorFrontCell(house, anchor);
      if (rockKeys.has(key(ship)) || rockKeys.has(key(front))) {
        continue;
      }
      return true;
    }
  }
  return false;
}

export function assertRockConstraints(
  layout: readonly Cell[],
  buildings: readonly BuildingDef[],
): void {
  if (layout.length !== ROCK_COUNT) {
    throw new Error(`Expected ${String(ROCK_COUNT)} rocks, found ${String(layout.length)}.`);
  }
  const seen = new Set<string>();
  for (const cell of layout) {
    const id = key(cell);
    if (seen.has(id)) {
      throw new Error(`Duplicate rock at ${id}.`);
    }
    seen.add(id);
    if (!isOpenClearing(cell)) {
      throw new Error(`Rock ${id} is not on open clearing.`);
    }
    if (sameCell(cell, TENT_DOOR_FRONT) || inSpawnRing(cell)) {
      throw new Error(`Rock ${id} blocks the tent door or the spawn ring.`);
    }
  }
  for (const start of [TENT_DOOR_FRONT, SPAWN_CELL]) {
    if (!pathsStayOpen(start, lifeGoals(), (cell) => walkable(cell, seen, new Set()))) {
      throw new Error(`Rocks block a required path from ${key(start)}.`);
    }
  }
  if (!hasLegalHouse(buildings, layout, seen)) {
    throw new Error("Rocks leave no legal house site.");
  }
  for (const id of ["coop", "barn", "greenhouse"] as const) {
    if (!hasLegalSite(findDef(buildings, id), layout, seen)) {
      throw new Error(`Rocks leave no legal ${id} site.`);
    }
  }
}
