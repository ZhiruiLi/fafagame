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
import { isRecord, readArray } from "./json-guard.js";
import { sameCell, type Cell } from "./types.js";

export const ROCK_COUNT = 8;
const MAP_WIDTH = 28;
const MAP_HEIGHT = 23;
const TENT: Cell = { x: 4, y: 6 };
const TENT_DOOR: Cell = { x: 4, y: 7 };
const SHIPPING: Cell = { x: 5, y: 6 };
const SPAWN: Cell = { x: 10, y: 5 };
const BOAT: Cell = { x: 12, y: 3 };
const FISHING: Cell = { x: 10, y: 2 };
const BUSHES: readonly Cell[] = [
  { x: 9, y: 13 },
  { x: 10, y: 13 },
  { x: 14, y: 7 },
];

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

function key(cell: Cell): string {
  return cellKey(cell);
}

function orthogonal(cell: Cell): Cell[] {
  return [
    { x: cell.x + 1, y: cell.y },
    { x: cell.x - 1, y: cell.y },
    { x: cell.x, y: cell.y + 1 },
    { x: cell.x, y: cell.y - 1 },
  ];
}

function inSpawnRing(cell: Cell): boolean {
  return Math.max(Math.abs(cell.x - SPAWN.x), Math.abs(cell.y - SPAWN.y)) <= 1;
}

function isPond(cell: Cell): boolean {
  return (cell.x === 6 || cell.x === 7) && (cell.y === 6 || cell.y === 7);
}

function isSoil(cell: Cell): boolean {
  return cell.x >= 8 && cell.x <= 11 && cell.y >= 8 && cell.y <= 11;
}

export function isOpenClearing(cell: Cell): boolean {
  if (cell.x < 4 || cell.x > 22 || cell.y < 5 || cell.y > 20) {
    return false;
  }
  if (isPond(cell) || isSoil(cell)) {
    return false;
  }
  if (BUSHES.some((bush) => sameCell(bush, cell))) {
    return false;
  }
  if (sameCell(cell, TENT) || sameCell(cell, SHIPPING) || sameCell(cell, SPAWN)) {
    return false;
  }
  return true;
}

function baseWalkable(cell: Cell): boolean {
  if (cell.x < 0 || cell.y < 0 || cell.x >= MAP_WIDTH || cell.y >= MAP_HEIGHT) {
    return false;
  }
  if (sameCell(cell, TENT)) {
    return true;
  }
  if (sameCell(cell, FISHING) || sameCell(cell, SHIPPING) || isPond(cell)) {
    return false;
  }
  if (BUSHES.some((bush) => sameCell(bush, cell))) {
    return false;
  }
  if (isSoil(cell)) {
    return true;
  }
  if (cell.x >= 1 && cell.x <= 26 && cell.y >= 3 && cell.y <= 4) {
    return true;
  }
  return cell.x >= 4 && cell.x <= 22 && cell.y >= 5 && cell.y <= 20;
}

function lifeGoals(): Cell[][] {
  const goals = [orthogonal(BOAT), orthogonal(FISHING)];
  for (let x = 8; x <= 11; x += 1) {
    for (let y = 8; y <= 11; y += 1) {
      goals.push(orthogonal({ x, y }));
    }
  }
  return goals;
}

function routeGoals(): Cell[][] {
  return [orthogonal(BOAT), orthogonal(FISHING)];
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
      if (routesStayOpen(TENT_DOOR, rockKeys, blocked)) {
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
      const legal = homeSiteLegal(house, anchor, tent, TENT, openGround, rocks, (start, blocked) =>
        routesStayOpen(start, rockKeys, blocked),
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
    if (sameCell(cell, TENT_DOOR) || inSpawnRing(cell)) {
      throw new Error(`Rock ${id} blocks the tent door or the spawn ring.`);
    }
  }
  for (const start of [TENT_DOOR, SPAWN]) {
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
