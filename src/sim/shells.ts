import { BOAT_CELL, SAND_X0, SAND_X1, SAND_Y0, SAND_Y1 } from "./island-map.js";
import type { Cell } from "./types.js";

export interface BeachShell {
  readonly x: number;
  readonly y: number;
  readonly itemId: string;
}

export interface ShellWeight {
  readonly itemId: string;
  readonly weight: number;
}

export interface ShellRules {
  readonly cap: number;
  readonly spacing: number;
  readonly despawnChance: number;
  readonly spawnChance: number;
  readonly weights: readonly ShellWeight[];
}

export const SHELL_SAND_X0 = SAND_X0;
export const SHELL_SAND_X1 = SAND_X1;
export const SHELL_SAND_Y0 = SAND_Y0;
export const SHELL_SAND_Y1 = SAND_Y1;
export const SHELL_BOAT: Cell = BOAT_CELL;

export function chebyshev(a: Cell, b: Cell): number {
  return Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y));
}

export function sandCells(): Cell[] {
  const cells: Cell[] = [];
  for (let x = SHELL_SAND_X0; x <= SHELL_SAND_X1; x += 1) {
    for (let y = SHELL_SAND_Y0; y <= SHELL_SAND_Y1; y += 1) {
      if (x === SHELL_BOAT.x && y === SHELL_BOAT.y) {
        continue;
      }
      cells.push({ x, y });
    }
  }
  return cells;
}

export function isEligibleSand(
  cell: Cell,
  shells: readonly BeachShell[],
  spacing: number,
  blockedCell: Cell | null = null,
): boolean {
  if (cell.x < SHELL_SAND_X0 || cell.x > SHELL_SAND_X1) {
    return false;
  }
  if (cell.y < SHELL_SAND_Y0 || cell.y > SHELL_SAND_Y1) {
    return false;
  }
  if (cell.x === SHELL_BOAT.x && cell.y === SHELL_BOAT.y) {
    return false;
  }
  if (blockedCell?.x === cell.x && blockedCell.y === cell.y) {
    return false;
  }
  for (const shell of shells) {
    if (shell.x === cell.x && shell.y === cell.y) {
      return false;
    }
    if (chebyshev(cell, shell) < spacing) {
      return false;
    }
  }
  return true;
}

export function eligibleSandCells(
  shells: readonly BeachShell[],
  spacing: number,
  blockedCell: Cell | null = null,
): readonly Cell[] {
  return sandCells().filter((cell) => isEligibleSand(cell, shells, spacing, blockedCell));
}

function shuffle<T>(items: readonly T[], rng: () => number): T[] {
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rng() * (i + 1));
    const left = copy[i];
    const right = copy[j];
    if (left === undefined || right === undefined) {
      continue;
    }
    copy[i] = right;
    copy[j] = left;
  }
  return copy;
}

function pickWeighted(weights: readonly ShellWeight[], rng: () => number): string {
  const total = weights.reduce((sum, entry) => sum + entry.weight, 0);
  if (total <= 0 || weights.length === 0) {
    throw new Error("Shell weights must be positive.");
  }
  let roll = rng() * total;
  for (const entry of weights) {
    roll -= entry.weight;
    if (roll < 0) {
      return entry.itemId;
    }
  }
  const last = weights[weights.length - 1];
  if (last === undefined) {
    throw new Error("Shell weights must be positive.");
  }
  return last.itemId;
}

export function refreshBeachShells(
  current: readonly BeachShell[],
  rules: ShellRules,
  rng: () => number,
  blockedCell: Cell | null = null,
): BeachShell[] {
  const kept: BeachShell[] = [];
  for (const shell of current) {
    if (rng() >= rules.despawnChance) {
      kept.push(shell);
    }
  }
  if (kept.length >= rules.cap) {
    return kept;
  }
  const placed = [...kept];
  const order = shuffle(eligibleSandCells(placed, rules.spacing, blockedCell), rng);
  for (const cell of order) {
    if (placed.length >= rules.cap) {
      break;
    }
    if (!isEligibleSand(cell, placed, rules.spacing, blockedCell)) {
      continue;
    }
    if (rng() >= rules.spawnChance) {
      continue;
    }
    placed.push({ x: cell.x, y: cell.y, itemId: pickWeighted(rules.weights, rng) });
  }
  return placed;
}
