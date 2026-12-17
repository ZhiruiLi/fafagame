import { isRecord, requireInt, requireString } from "./json-guard.js";
import type { Cell } from "./types.js";

export type BuildingKind = "coop" | "barn" | "greenhouse";

export type BuildingStage = "ordered" | "construction" | "built";

export interface BuildingDef {
  readonly id: BuildingKind;
  readonly name: string;
  readonly price: number;
  readonly buildDays: number;
  readonly width: number;
  readonly depth: number;
  readonly doorOffset: number;
  readonly unlockMinDay: number | null;
  readonly unlockRequiresBuilt: BuildingKind | null;
}

export interface BuildingProgress {
  readonly stage: BuildingStage;
  readonly daysRemaining: number;
}

const KINDS: readonly BuildingKind[] = ["coop", "barn", "greenhouse"];

function isKind(value: string): value is BuildingKind {
  return value === "coop" || value === "barn" || value === "greenhouse";
}

export function parseBuildings(raw: unknown): readonly BuildingDef[] {
  if (!Array.isArray(raw)) {
    throw new Error("Expected buildings to be an array.");
  }
  const defs = raw.map((entry, index) => parseBuilding(entry, index));
  const ids = new Set<string>();
  for (const def of defs) {
    if (ids.has(def.id)) {
      throw new Error(`Duplicate building '${def.id}'.`);
    }
    ids.add(def.id);
  }
  for (const kind of KINDS) {
    if (!ids.has(kind)) {
      throw new Error(`Missing building '${kind}'.`);
    }
  }
  return defs;
}

function parseBuilding(entry: unknown, index: number): BuildingDef {
  if (!isRecord(entry)) {
    throw new Error(`Expected building object at index ${index}.`);
  }
  const context = `buildings[${index}]`;
  const id = requireString(entry, "id", context);
  if (!isKind(id)) {
    throw new Error(`Unknown building '${id}' in ${context}.`);
  }
  const width = requireInt(entry, "width", context);
  const depth = requireInt(entry, "depth", context);
  const doorOffset = requireInt(entry, "doorOffset", context);
  const buildDays = requireInt(entry, "buildDays", context);
  const price = requireInt(entry, "price", context);
  if (width < 1 || depth < 1 || doorOffset < 0 || doorOffset >= width) {
    throw new Error(`Invalid footprint for '${id}'.`);
  }
  if (buildDays < 1 || price < 0) {
    throw new Error(`Invalid cost for '${id}'.`);
  }
  const unlockMinDay = readOptionalInt(entry, "unlockMinDay");
  const requires = readOptionalKind(entry, "unlockRequiresBuilt");
  return {
    id,
    name: requireString(entry, "name", context),
    price,
    buildDays,
    width,
    depth,
    doorOffset,
    unlockMinDay,
    unlockRequiresBuilt: requires,
  };
}

function readOptionalInt(entry: Record<string, unknown>, key: string): number | null {
  const value = entry[key];
  if (value === undefined) {
    return null;
  }
  if (typeof value !== "number" || !Number.isFinite(value)) {
    throw new Error(`Expected integer '${key}'.`);
  }
  return Math.trunc(value);
}

function readOptionalKind(entry: Record<string, unknown>, key: string): BuildingKind | null {
  const value = entry[key];
  if (value === undefined) {
    return null;
  }
  if (typeof value !== "string" || !isKind(value)) {
    throw new Error(`Expected building id '${key}'.`);
  }
  return value;
}

export function isUnlocked(
  def: BuildingDef,
  day: number,
  builtKinds: readonly BuildingKind[],
): boolean {
  if (def.unlockMinDay !== null && day < def.unlockMinDay) {
    return false;
  }
  if (def.unlockRequiresBuilt !== null && !builtKinds.includes(def.unlockRequiresBuilt)) {
    return false;
  }
  return true;
}

export function footprintCells(def: BuildingDef, anchor: Cell): Cell[] {
  const cells: Cell[] = [];
  for (let x = 0; x < def.width; x += 1) {
    for (let y = 0; y < def.depth; y += 1) {
      cells.push({ x: anchor.x + x, y: anchor.y + y });
    }
  }
  return cells;
}

export function doorCell(def: BuildingDef, anchor: Cell): Cell {
  return { x: anchor.x + def.doorOffset, y: anchor.y + def.depth - 1 };
}

export function doorFrontCell(def: BuildingDef, anchor: Cell): Cell {
  const door = doorCell(def, anchor);
  return { x: door.x, y: door.y + 1 };
}

export function canPlace(
  def: BuildingDef,
  anchor: Cell,
  occupied: readonly Cell[],
  isOpenGround: (cell: Cell) => boolean,
  isWalkableFront: (cell: Cell) => boolean,
): boolean {
  for (const cell of footprintCells(def, anchor)) {
    if (!isOpenGround(cell) || occupied.some((taken) => taken.x === cell.x && taken.y === cell.y)) {
      return false;
    }
  }
  return isWalkableFront(doorFrontCell(def, anchor));
}

export interface InteriorPlot {
  tilled: boolean;
  watered: boolean;
  hasCrop: boolean;
  growth: number;
  cropId: string;
  regrowLeft: number;
  sprinkler: string | null;
}

export interface PlacedBuilding {
  id: string;
  kind: BuildingKind;
  anchor: Cell;
  stage: BuildingStage;
  daysRemaining: number;
  price: number;
  buildDays: number;
  hay: number;
  plots: InteriorPlot[];
}

export function emptyPlots(kind: BuildingKind): InteriorPlot[] {
  if (kind !== "greenhouse") {
    return [];
  }
  const plots: InteriorPlot[] = [];
  for (let index = 0; index < 9; index += 1) {
    plots.push({
      tilled: false,
      watered: false,
      hasCrop: false,
      growth: 0,
      cropId: "",
      regrowLeft: 0,
      sprinkler: null,
    });
  }
  return plots;
}

export function plotAt(plots: readonly InteriorPlot[], cell: Cell): InteriorPlot | null {
  if (cell.x < 0 || cell.y < 0 || cell.x > 2 || cell.y > 2) {
    return null;
  }
  return plots[cell.y * 3 + cell.x] ?? null;
}

export function pathsStayOpen(
  start: Cell,
  goalGroups: readonly (readonly Cell[])[],
  open: (cell: Cell) => boolean,
): boolean {
  if (!open(start)) {
    return false;
  }
  const seen = new Set<string>([`${start.x},${start.y}`]);
  const queue: Cell[] = [start];
  let index = 0;
  while (index < queue.length) {
    const cell = queue[index];
    index += 1;
    if (cell === undefined) {
      break;
    }
    const neighbors = [
      { x: cell.x + 1, y: cell.y },
      { x: cell.x - 1, y: cell.y },
      { x: cell.x, y: cell.y + 1 },
      { x: cell.x, y: cell.y - 1 },
    ];
    for (const next of neighbors) {
      const key = `${next.x},${next.y}`;
      if (seen.has(key) || !open(next)) {
        continue;
      }
      if (seen.size > 4000) {
        return false;
      }
      seen.add(key);
      queue.push(next);
    }
  }
  return goalGroups.every((group) => group.some((cell) => seen.has(`${cell.x},${cell.y}`)));
}

export function advanceOvernight(current: BuildingProgress, buildDays: number): BuildingProgress {
  if (current.stage === "ordered") {
    return { stage: "construction", daysRemaining: buildDays };
  }
  if (current.stage === "construction") {
    const next = current.daysRemaining - 1;
    if (next <= 0) {
      return { stage: "built", daysRemaining: 0 };
    }
    return { stage: "construction", daysRemaining: next };
  }
  return current;
}
