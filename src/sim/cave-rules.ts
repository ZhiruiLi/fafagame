import { commitActionCost, finishFaint } from "./action-runner.js";
import { holdingTool } from "./commerce-and-bag.js";
import { tryDiscoverRelic } from "./drift-and-anomalies.js";
import { findBehavior } from "./items.js";
import {
  isRecord,
  readArray,
  readBoolean,
  readInt,
  readNumber,
  readObject,
  readOptionalString,
  readString,
  requireInt,
  requireString,
} from "./json-guard.js";
import {
  CommandResult,
  RejectReason,
  sameCell,
  type CaveMonsterStance,
  type CaveOreKind,
  type CaveTurnEvent,
  type Cell,
  type SaveCaveLayerDto,
  type SaveCaveMonsterDto,
  type SaveCaveOreDto,
} from "./types.js";
import type { WorldContext } from "./world-state.js";

export type CaveTileKind = "Wall" | "Floor" | "Ladder" | "DeepSeal" | "LadderDown";

export type CaveMovePattern =
  | "chase_step"
  | "patrol_step"
  | "mimic_stride"
  | "guard_zone"
  | "passive_dormant"
  | "rolling_grow"
  | "wall_patrol"
  | "queue_sync";

export interface CaveMonsterDropDef {
  readonly itemId: string;
  readonly count: number;
  readonly chance: number;
}

export interface CaveMonsterDef {
  readonly id: string;
  readonly name: string;
  readonly layerMin: number;
  readonly layerMax: number;
  readonly implemented: boolean;
  readonly hostile: boolean;
  readonly maxHp: number;
  readonly hpDamage: number;
  readonly aggroRange: number;
  readonly movePattern: CaveMovePattern;
  readonly drops: readonly CaveMonsterDropDef[];
}

export interface CaveFragmentSpawnDef {
  readonly itemId: string;
  readonly x: number;
  readonly y: number;
}

export interface CaveMonsterSpawnDef {
  readonly monsterId: string;
  readonly x: number;
  readonly y: number;
  readonly groupId?: string;
}

export interface CavePaintedDoorDef {
  readonly id: string;
  readonly layerId: string;
  readonly wallCell: Cell;
  readonly frontCell: Cell;
  readonly requiresLayer2Unlocked: boolean;
}

export interface GhostWallRuntimeState {
  direction: -1 | 0 | 1;
  steps: number;
  active: boolean;
}

export interface CaveLayerDef {
  readonly id: string;
  readonly width: number;
  readonly height: number;
  readonly safeMaxY: number;
  readonly ladderCell: Cell;
  readonly spawnCell: Cell;
  readonly deepSealCells: readonly Cell[];
  readonly tiles: readonly (readonly CaveTileKind[])[];
  readonly clayOreCount: number;
  readonly crystalOreCount: number;
  readonly kilnOreCount: number;
  readonly oreCandidates: readonly Cell[];
  readonly monsterSpawns: readonly CaveMonsterSpawnDef[];
  readonly mudBallSpawns: readonly Cell[];
  readonly fragments: readonly CaveFragmentSpawnDef[];
}

export interface CaveTradeMaterial {
  readonly itemId: string;
  readonly count: number;
}

export interface CaveTradeOfferDef {
  readonly id: string;
  readonly resultItemId: string;
  readonly resultCount: number;
  readonly goldCost: number;
  readonly oncePerSave: boolean;
  readonly materials: readonly CaveTradeMaterial[];
}

export interface CaveOreState {
  readonly id: string;
  readonly x: number;
  readonly y: number;
  readonly kind: CaveOreKind;
}

export interface CaveMonsterState {
  readonly id: string;
  readonly kind: string;
  x: number;
  y: number;
  hp: number;
  stance: CaveMonsterStance;
  aimDx: number;
  aimDy: number;
  size?: 0 | 1 | 2;
  turnCounter?: number;
  patrolDir?: number;
  returningToWall?: boolean;
  groupId?: string | null;
  homeX?: number;
  homeY?: number;
}

export interface CaveLayerState {
  playerCell: Cell;
  lastPlayerDir: { dx: number; dy: number };
  ores: CaveOreState[];
  monsters: CaveMonsterState[];
  mudBalls: Cell[];
  smoothedWalls: Cell[];
}

export const CAVE_LAYER1_LADDER_DOWN_CELL: Cell = { x: 7, y: 13 };
export const CAVE_LAYER1_LADDER_DOWN_RETURN_CELL: Cell = { x: 7, y: 12 };
export const CAVE_LAYER1_LADDER_DOWN_RETURN_ALT_CELL: Cell = { x: 8, y: 12 };

export const CAVE_EAST_MIN_X = 16;

export const GHOST_WALL_LOOP: readonly Cell[] = [
  { x: 18, y: 5 },
  { x: 19, y: 5 },
  { x: 20, y: 5 },
  { x: 21, y: 5 },
  { x: 22, y: 5 },
  { x: 22, y: 6 },
  { x: 22, y: 7 },
  { x: 22, y: 8 },
  { x: 21, y: 8 },
  { x: 20, y: 8 },
  { x: 19, y: 8 },
  { x: 18, y: 8 },
  { x: 18, y: 7 },
  { x: 18, y: 6 },
];

export const GHOST_WALL_EXIT_CELLS: readonly Cell[] = [
  { x: 18, y: 4 },
  { x: 19, y: 4 },
  { x: 20, y: 4 },
  { x: 21, y: 4 },
  { x: 17, y: 5 },
  { x: 17, y: 8 },
  { x: 18, y: 9 },
  { x: 19, y: 9 },
  { x: 20, y: 9 },
  { x: 19, y: 6 },
  { x: 19, y: 7 },
  { x: 20, y: 7 },
  { x: 21, y: 7 },
];

export const GHOST_WALL_TRIGGER_STEPS = 6;

const ORTHO_DIRS: readonly { readonly dx: number; readonly dy: number }[] = [
  { dx: 1, dy: 0 },
  { dx: 0, dy: 1 },
  { dx: -1, dy: 0 },
  { dx: 0, dy: -1 },
];

function parseCellObj(raw: unknown, label: string): Cell {
  if (!isRecord(raw)) {
    throw new Error(`${label} must be an object.`);
  }
  return {
    x: requireInt(raw, "x", label),
    y: requireInt(raw, "y", label),
  };
}

function charToTileKind(ch: string): CaveTileKind {
  switch (ch) {
    case "#":
      return "Wall";
    case ".":
      return "Floor";
    case "L":
      return "Ladder";
    case "D":
      return "DeepSeal";
    default:
      throw new Error(`Unknown cave tile char '${ch}'.`);
  }
}

export function caveTileAt(layer: CaveLayerDef, cell: Cell, layer2Unlocked = false): CaveTileKind {
  if (cell.x < 0 || cell.y < 0 || cell.x >= layer.width || cell.y >= layer.height) {
    return "Wall";
  }
  const base = layer.tiles[cell.y]?.[cell.x] ?? "Wall";
  if (layer.id === "cave_1" && layer2Unlocked && base === "DeepSeal") {
    return sameCell(cell, CAVE_LAYER1_LADDER_DOWN_CELL) ? "LadderDown" : "Wall";
  }
  return base;
}

function assertCaveConnectivity(layer: CaveLayerDef): void {
  const key = (c: Cell): string => `${String(c.x)},${String(c.y)}`;
  const visited = new Set<string>();
  const queue: Cell[] = [layer.spawnCell];
  visited.add(key(layer.spawnCell));

  while (queue.length > 0) {
    const cur = queue.shift();
    if (cur === undefined) {
      break;
    }
    for (const dir of ORTHO_DIRS) {
      const next: Cell = { x: cur.x + dir.dx, y: cur.y + dir.dy };
      if (caveTileAt(layer, next) !== "Floor") {
        continue;
      }
      const id = key(next);
      if (visited.has(id)) {
        continue;
      }
      visited.add(id);
      queue.push(next);
    }
  }

  for (let y = 0; y < layer.height; y += 1) {
    for (let x = 0; x < layer.width; x += 1) {
      if (caveTileAt(layer, { x, y }) === "Floor" && !visited.has(key({ x, y }))) {
        throw new Error(
          `Cave layer '${layer.id}' has unreachable Floor tile at (${String(x)},${String(y)}).`,
        );
      }
    }
  }

  for (const frag of layer.fragments) {
    if (!visited.has(key(frag))) {
      throw new Error(
        `Cave fragment '${frag.itemId}' at (${String(frag.x)},${String(frag.y)}) is unreachable.`,
      );
    }
  }
  for (const ore of layer.oreCandidates) {
    if (!visited.has(key(ore))) {
      throw new Error(`Cave ore candidate at (${String(ore.x)},${String(ore.y)}) is unreachable.`);
    }
  }
}

export function parseCaveLayerDef(raw: unknown): CaveLayerDef {
  if (!isRecord(raw)) {
    throw new Error("Invalid cave layer JSON root.");
  }
  const id = requireString(raw, "id", "cave layer");
  const width = requireInt(raw, "width", "cave layer");
  const height = requireInt(raw, "height", "cave layer");
  const safeMaxY = requireInt(raw, "safeMaxY", "cave layer");
  const ladderCell = parseCellObj(raw["ladderCell"], "ladderCell");
  const spawnCell = parseCellObj(raw["spawnCell"], "spawnCell");
  const deepSealCells = readArray(raw, "deepSealCells", "cave layer").map((entry) =>
    parseCellObj(entry, "deepSealCell"),
  );

  const rawRows = readArray(raw, "tiles", "cave layer");
  if (rawRows.length !== height) {
    throw new Error(
      `Cave layer height mismatch: expected ${String(height)}, got ${String(rawRows.length)}.`,
    );
  }
  const tiles: CaveTileKind[][] = [];
  for (const row of rawRows) {
    if (typeof row !== "string" || row.length !== width) {
      throw new Error(`Cave layer row must be a string of length ${String(width)}.`);
    }
    const parsedRow: CaveTileKind[] = [];
    for (let x = 0; x < width; x += 1) {
      parsedRow.push(charToTileKind(row[x] ?? "#"));
    }
    tiles.push(parsedRow);
  }

  const oreNodesRaw = readObject(raw, "oreNodes", "cave layer");
  const clayOreCount = requireInt(oreNodesRaw, "clayCount", "oreNodes");
  const crystalOreCount = requireInt(oreNodesRaw, "crystalCount", "oreNodes");
  const kilnOreCount = readInt(oreNodesRaw, "kilnCount", 0);
  const oreCandidates = readArray(oreNodesRaw, "candidates", "oreNodes").map((entry) =>
    parseCellObj(entry, "ore candidate"),
  );

  const monsterSpawns: CaveMonsterSpawnDef[] = readArray(raw, "monsterSpawns", "cave layer").map(
    (entry) => {
      if (!isRecord(entry)) {
        throw new Error("Monster spawn must be an object.");
      }
      const groupId = readOptionalString(entry, "groupId");
      return {
        monsterId: requireString(entry, "monsterId", "monster spawn"),
        x: requireInt(entry, "x", "monster spawn"),
        y: requireInt(entry, "y", "monster spawn"),
        ...(groupId !== null && groupId.length > 0 ? { groupId } : {}),
      };
    },
  );

  const mudBallSpawns: Cell[] =
    raw["mudBallSpawns"] !== undefined
      ? readArray(raw, "mudBallSpawns", "cave layer").map((entry) =>
          parseCellObj(entry, "mud ball spawn"),
        )
      : [];

  const fragments: CaveFragmentSpawnDef[] = readArray(raw, "fragments", "cave layer").map(
    (entry) => {
      if (!isRecord(entry)) {
        throw new Error("Fragment spawn must be an object.");
      }
      return {
        itemId: requireString(entry, "itemId", "fragment spawn"),
        x: requireInt(entry, "x", "fragment spawn"),
        y: requireInt(entry, "y", "fragment spawn"),
      };
    },
  );

  const layer: CaveLayerDef = {
    id,
    width,
    height,
    safeMaxY,
    ladderCell,
    spawnCell,
    deepSealCells,
    tiles,
    clayOreCount,
    crystalOreCount,
    kilnOreCount,
    oreCandidates,
    monsterSpawns,
    mudBallSpawns,
    fragments,
  };

  if (caveTileAt(layer, ladderCell) !== "Ladder") {
    throw new Error("ladderCell must point to a Ladder tile.");
  }
  if (caveTileAt(layer, spawnCell) !== "Floor") {
    throw new Error("spawnCell must point to a Floor tile.");
  }
  assertCaveConnectivity(layer);
  return layer;
}

export function parseCavePaintedDoors(raw: unknown): readonly CavePaintedDoorDef[] {
  if (!isRecord(raw)) {
    throw new Error("Invalid cave-painted-doors.json root.");
  }
  const entries = readArray(raw, "doors", "cave-painted-doors.json");
  return entries.map((entry) => {
    if (!isRecord(entry)) {
      throw new Error("Cave painted door entry must be an object.");
    }
    return {
      id: requireString(entry, "id", "cave painted door"),
      layerId: requireString(entry, "layerId", "cave painted door"),
      wallCell: parseCellObj(entry["wallCell"], "wallCell"),
      frontCell: parseCellObj(entry["frontCell"], "frontCell"),
      requiresLayer2Unlocked: readBoolean(entry, "requiresLayer2Unlocked"),
    };
  });
}

export function parseCaveMonsters(raw: unknown): readonly CaveMonsterDef[] {
  if (!isRecord(raw)) {
    throw new Error("Invalid cave-monsters.json root.");
  }
  const entries = readArray(raw, "monsters", "cave-monsters.json");
  return entries.map((entry) => {
    if (!isRecord(entry)) {
      throw new Error("Cave monster entry must be an object.");
    }
    const moveRaw = requireString(entry, "movePattern", "cave monster");
    if (
      moveRaw !== "chase_step" &&
      moveRaw !== "patrol_step" &&
      moveRaw !== "mimic_stride" &&
      moveRaw !== "guard_zone" &&
      moveRaw !== "passive_dormant" &&
      moveRaw !== "rolling_grow" &&
      moveRaw !== "wall_patrol" &&
      moveRaw !== "queue_sync"
    ) {
      throw new Error(`Unknown cave monster movePattern '${moveRaw}'.`);
    }
    const dropsRaw = readArray(entry, "drops", "cave monster");
    const drops: CaveMonsterDropDef[] = dropsRaw.map((drop) => {
      if (!isRecord(drop)) {
        throw new Error("Monster drop must be an object.");
      }
      return {
        itemId: requireString(drop, "itemId", "monster drop"),
        count: Math.max(1, readInt(drop, "count", 1)),
        chance: Math.min(1, Math.max(0, readNumber(drop, "chance", 1))),
      };
    });
    return {
      id: requireString(entry, "id", "cave monster"),
      name: readString(entry, "name"),
      layerMin: readInt(entry, "layerMin", 1),
      layerMax: readInt(entry, "layerMax", 1),
      implemented: readBoolean(entry, "implemented"),
      hostile: readBoolean(entry, "hostile"),
      maxHp: readInt(entry, "maxHp"),
      hpDamage: readInt(entry, "hpDamage"),
      aggroRange: readInt(entry, "aggroRange"),
      movePattern: moveRaw,
      drops,
    };
  });
}

export function parseCaveTrades(raw: unknown): readonly CaveTradeOfferDef[] {
  if (!isRecord(raw)) {
    throw new Error("Invalid cave-trades.json root.");
  }
  const entries = readArray(raw, "offers", "cave-trades.json");
  return entries.map((entry) => {
    if (!isRecord(entry)) {
      throw new Error("Cave trade offer must be an object.");
    }
    const materials = readArray(entry, "materials", "cave trade offer").map((mat) => {
      if (!isRecord(mat)) {
        throw new Error("Cave trade material must be an object.");
      }
      return {
        itemId: requireString(mat, "itemId", "cave trade material"),
        count: Math.max(1, requireInt(mat, "count", "cave trade material")),
      };
    });
    return {
      id: requireString(entry, "id", "cave trade offer"),
      resultItemId: requireString(entry, "resultItemId", "cave trade offer"),
      resultCount: Math.max(1, readInt(entry, "resultCount", 1)),
      goldCost: Math.max(0, readInt(entry, "goldCost", 0)),
      oncePerSave: readBoolean(entry, "oncePerSave"),
      materials,
    };
  });
}

export function generateCaveLayerState(
  layer: CaveLayerDef,
  monsters: readonly CaveMonsterDef[],
  rng: () => number,
): CaveLayerState {
  const pool = [...layer.oreCandidates];
  for (let i = pool.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rng() * (i + 1));
    const tmp = pool[i];
    const swap = pool[j];
    if (tmp !== undefined && swap !== undefined) {
      pool[i] = swap;
      pool[j] = tmp;
    }
  }
  const totalOres = Math.min(
    pool.length,
    layer.clayOreCount + layer.crystalOreCount + layer.kilnOreCount,
  );
  const ores: CaveOreState[] = [];
  for (let i = 0; i < totalOres; i += 1) {
    const cell = pool[i];
    if (cell === undefined) {
      continue;
    }
    const kind: CaveOreKind =
      i < layer.clayOreCount
        ? "clay"
        : i < layer.clayOreCount + layer.crystalOreCount
          ? "crystal"
          : "kiln";
    ores.push({ id: `ore-${String(i + 1)}`, x: cell.x, y: cell.y, kind });
  }

  const monsterMap = new Map<string, CaveMonsterDef>();
  for (const def of monsters) {
    monsterMap.set(def.id, def);
  }
  const spawnedMonsters: CaveMonsterState[] = [];
  layer.monsterSpawns.forEach((spawn, index) => {
    const def = monsterMap.get(spawn.monsterId);
    if (def?.implemented !== true) {
      return;
    }
    spawnedMonsters.push({
      id: `m-${String(index + 1)}`,
      kind: def.id,
      x: spawn.x,
      y: spawn.y,
      hp: def.maxHp,
      stance: "idle",
      aimDx: 0,
      aimDy: 0,
      size: 0,
      turnCounter: 0,
      patrolDir: 0,
      returningToWall: false,
      groupId: spawn.groupId ?? null,
      homeX: spawn.x,
      homeY: spawn.y,
    });
  });

  return {
    playerCell: { ...layer.spawnCell },
    lastPlayerDir: { dx: 0, dy: 1 },
    ores,
    monsters: spawnedMonsters,
    mudBalls: layer.mudBallSpawns.map((cell) => ({ x: cell.x, y: cell.y })),
    smoothedWalls: [],
  };
}

export function captureCaveState(state: CaveLayerState | null): SaveCaveLayerDto | undefined {
  if (state === null) {
    return undefined;
  }
  return {
    playerCell: { x: state.playerCell.x, y: state.playerCell.y },
    lastPlayerDir: { dx: state.lastPlayerDir.dx, dy: state.lastPlayerDir.dy },
    ores: state.ores.map((ore): SaveCaveOreDto => ({
      id: ore.id,
      x: ore.x,
      y: ore.y,
      kind: ore.kind,
    })),
    monsters: state.monsters.map((m): SaveCaveMonsterDto => ({
      id: m.id,
      kind: m.kind,
      x: m.x,
      y: m.y,
      hp: m.hp,
      stance: m.stance,
      aimDx: m.aimDx,
      aimDy: m.aimDy,
      ...((m.size ?? 0) > 0 ? { size: m.size } : {}),
      ...((m.turnCounter ?? 0) > 0 ? { turnCounter: m.turnCounter } : {}),
      ...((m.patrolDir ?? 0) !== 0 ? { patrolDir: m.patrolDir } : {}),
      ...(m.returningToWall === true ? { returningToWall: true } : {}),
      ...(m.groupId !== undefined && m.groupId !== null ? { groupId: m.groupId } : {}),
      ...((m.homeX ?? m.x) !== m.x || (m.homeY ?? m.y) !== m.y
        ? { homeX: m.homeX ?? m.x, homeY: m.homeY ?? m.y }
        : {}),
    })),
    mudBalls: state.mudBalls.map((cell) => ({ x: cell.x, y: cell.y })),
    smoothedWalls: state.smoothedWalls.map((cell) => ({ x: cell.x, y: cell.y })),
  };
}

function clampSize(value: number | undefined): 0 | 1 | 2 {
  if (value === 1) return 1;
  if (value === 2) return 2;
  return 0;
}

export function restoreCaveState(dto: SaveCaveLayerDto): CaveLayerState {
  return {
    playerCell: { x: dto.playerCell.x, y: dto.playerCell.y },
    lastPlayerDir: {
      dx: dto.lastPlayerDir?.dx ?? 0,
      dy: dto.lastPlayerDir?.dy ?? 1,
    },
    ores: dto.ores.map((ore) => ({ id: ore.id, x: ore.x, y: ore.y, kind: ore.kind })),
    monsters: dto.monsters.map((m) => ({
      id: m.id,
      kind: m.kind,
      x: m.x,
      y: m.y,
      hp: m.hp,
      stance: m.stance ?? "idle",
      aimDx: m.aimDx ?? 0,
      aimDy: m.aimDy ?? 0,
      size: clampSize(m.size),
      turnCounter: m.turnCounter ?? 0,
      patrolDir: (((m.patrolDir ?? 0) % 4) + 4) % 4,
      returningToWall: m.returningToWall === true,
      groupId: m.groupId ?? null,
      homeX: m.homeX ?? m.x,
      homeY: m.homeY ?? m.y,
    })),
    mudBalls: (dto.mudBalls ?? []).map((cell) => ({ x: cell.x, y: cell.y })),
    smoothedWalls: (dto.smoothedWalls ?? []).map((cell) => ({ x: cell.x, y: cell.y })),
  };
}

export function caveLayerDefById(ctx: WorldContext, layerId: string): CaveLayerDef | null {
  if (layerId === ctx.content.caveLayer1.id) {
    return ctx.content.caveLayer1;
  }
  if (layerId === ctx.content.caveLayer2.id) {
    return ctx.content.caveLayer2;
  }
  return null;
}

export function currentCaveLayerDef(ctx: WorldContext): CaveLayerDef | null {
  return caveLayerDefById(ctx, ctx.state.placeId);
}

export function currentCaveState(ctx: WorldContext): CaveLayerState | null {
  if (!ctx.state.placeId.startsWith("cave_")) {
    return null;
  }
  return ctx.state.caveLayers[ctx.state.placeId] ?? null;
}

export function resetGhostWall(ctx: WorldContext): void {
  ctx.state.ghostWall = { direction: 0, steps: 0, active: false };
}

function ghostWallLoopIndex(cell: Cell): number {
  return GHOST_WALL_LOOP.findIndex((entry) => entry.x === cell.x && entry.y === cell.y);
}

function updateGhostWallOnMove(ctx: WorldContext, prevCell: Cell, nextCell: Cell): void {
  if (ctx.state.placeId !== ctx.content.caveLayer1.id) {
    resetGhostWall(ctx);
    return;
  }
  const nextIdx = ghostWallLoopIndex(nextCell);
  if (nextIdx < 0) {
    resetGhostWall(ctx);
    return;
  }
  const prevIdx = ghostWallLoopIndex(prevCell);
  if (prevIdx < 0) {
    ctx.state.ghostWall = { direction: 0, steps: 0, active: false };
    return;
  }
  const len = GHOST_WALL_LOOP.length;
  let stepDir: -1 | 0 | 1 = 0;
  if ((prevIdx + 1) % len === nextIdx) {
    stepDir = 1;
  } else if ((prevIdx + len - 1) % len === nextIdx) {
    stepDir = -1;
  }
  if (stepDir === 0) {
    resetGhostWall(ctx);
    return;
  }
  const gw = ctx.state.ghostWall;
  if (gw.direction === 0) {
    gw.direction = stepDir;
    gw.steps = 1;
  } else if (gw.direction === stepDir) {
    gw.steps += 1;
  } else {
    gw.direction = 0;
    gw.steps = 0;
    gw.active = false;
    return;
  }
  gw.active = gw.steps >= GHOST_WALL_TRIGGER_STEPS;
}

function manhattan(a: Cell, b: Cell): number {
  return Math.abs(a.x - b.x) + Math.abs(a.y - b.y);
}

function chebyshev(a: Cell, b: Cell): number {
  return Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y));
}

export function isDoorActive(door: CavePaintedDoorDef, layer2Unlocked: boolean): boolean {
  return !door.requiresLayer2Unlocked || layer2Unlocked;
}

export function activePaintedDoorsOnLayer(
  doors: readonly CavePaintedDoorDef[],
  layerId: string,
  layer2Unlocked: boolean,
): readonly CavePaintedDoorDef[] {
  return doors.filter((door) => door.layerId === layerId && isDoorActive(door, layer2Unlocked));
}

export function isInPaintedDoorSafeZone(
  doors: readonly CavePaintedDoorDef[],
  layerId: string,
  cell: Cell,
  layer2Unlocked: boolean,
): boolean {
  for (const door of doors) {
    if (door.layerId !== layerId || !isDoorActive(door, layer2Unlocked)) {
      continue;
    }
    if (manhattan(cell, door.frontCell) <= 1) {
      return true;
    }
  }
  return false;
}

export function availablePaintedDoorTargets(
  ctx: WorldContext,
  fromDoorId: string,
): readonly CavePaintedDoorDef[] {
  const unlocked = ctx.state.caveLayer2Unlocked;
  return ctx.content.cavePaintedDoors.filter(
    (door) =>
      door.id !== fromDoorId &&
      isDoorActive(door, unlocked) &&
      ctx.state.discoveredPaintedDoors.includes(door.id),
  );
}

function isCaveCellBlocked(
  layer: CaveLayerDef,
  cave: CaveLayerState,
  cell: Cell,
  layer2Unlocked: boolean,
): boolean {
  if (caveTileAt(layer, cell, layer2Unlocked) !== "Floor") {
    return true;
  }
  if (cave.ores.some((ore) => ore.x === cell.x && ore.y === cell.y)) {
    return true;
  }
  if (cave.monsters.some((m) => m.x === cell.x && m.y === cell.y)) {
    return true;
  }
  return false;
}

function isMonsterTargetBlocked(
  ctx: WorldContext,
  layer: CaveLayerDef,
  cave: CaveLayerState,
  cell: Cell,
  unlocked: boolean,
  minX = 0,
): boolean {
  if (cell.y <= layer.safeMaxY || cell.x < minX) {
    return true;
  }
  if (sameCell(cell, cave.playerCell)) {
    return true;
  }
  if (isInPaintedDoorSafeZone(ctx.content.cavePaintedDoors, layer.id, cell, unlocked)) {
    return true;
  }
  return isCaveCellBlocked(layer, cave, cell, unlocked);
}

function monsterDefOf(ctx: WorldContext, kind: string): CaveMonsterDef | null {
  return ctx.content.caveMonsters.find((m) => m.id === kind) ?? null;
}

function ensureCaveLayerToday(ctx: WorldContext, layer: CaveLayerDef): CaveLayerState {
  if (ctx.state.caveDay !== ctx.state.day) {
    ctx.state.caveLayers = {};
    ctx.state.caveDay = ctx.state.day;
  }
  const existing = ctx.state.caveLayers[layer.id];
  if (existing !== undefined) {
    return existing;
  }
  const fresh = generateCaveLayerState(layer, ctx.content.caveMonsters, ctx.state.random01);
  ctx.state.caveLayers[layer.id] = fresh;
  return fresh;
}

function markCaveFaintReturned(ctx: WorldContext): void {
  resetGhostWall(ctx);
  ctx.state.caveEvadeCooldown = 0;
  ctx.state.caveReturnedOnce = true;
  if (ctx.state.placeId === ctx.content.caveLayer2.id) {
    ctx.state.caveLayer2ReturnedOnce = true;
  }
}

function applyMonsterDamage(
  ctx: WorldContext,
  monsterId: string,
  damage: number,
  events: CaveTurnEvent[],
): CommandResult | null {
  ctx.state.hp = Math.max(0, ctx.state.hp - damage);
  events.push({ kind: "playerHit", monsterId, damage });
  ctx.touch();
  if (ctx.state.hp === 0) {
    markCaveFaintReturned(ctx);
    return finishFaint(ctx).withCaveEvents(events);
  }
  return null;
}

function isMonsterForbiddenCell(
  ctx: WorldContext,
  layer: CaveLayerDef,
  cell: Cell,
  unlocked: boolean,
): boolean {
  return (
    cell.y <= layer.safeMaxY ||
    isInPaintedDoorSafeZone(ctx.content.cavePaintedDoors, layer.id, cell, unlocked)
  );
}

function findSideEscapeCell(
  ctx: WorldContext,
  layer: CaveLayerDef,
  cave: CaveLayerState,
  monsterCell: Cell,
  dx: number,
  dy: number,
  unlocked: boolean,
): Cell | null {
  const candidates: readonly Cell[] = [
    { x: monsterCell.x + dy, y: monsterCell.y - dx },
    { x: monsterCell.x - dy, y: monsterCell.y + dx },
    { x: monsterCell.x - dx, y: monsterCell.y - dy },
  ];
  for (const candidate of candidates) {
    if (!isMonsterTargetBlocked(ctx, layer, cave, candidate, unlocked)) {
      return candidate;
    }
  }
  return null;
}

function discoverPaintedDoorAt(
  ctx: WorldContext,
  layer: CaveLayerDef,
  cell: Cell,
  events: CaveTurnEvent[],
): void {
  for (const door of activePaintedDoorsOnLayer(
    ctx.content.cavePaintedDoors,
    layer.id,
    ctx.state.caveLayer2Unlocked,
  )) {
    if (sameCell(door.frontCell, cell) && !ctx.state.discoveredPaintedDoors.includes(door.id)) {
      ctx.state.discoveredPaintedDoors.push(door.id);
      events.push({
        kind: "paintedDoorDiscovered",
        doorId: door.id,
        wallCell: { ...door.wallCell },
      });
    }
  }
}

function advanceCaveTurn(
  ctx: WorldContext,
  stamina: number,
  minutes: number,
  events: CaveTurnEvent[],
  nextEvadeCooldown?: number,
): CommandResult {
  const costRes = commitActionCost(ctx, {
    stamina,
    minutes,
    dayEndOk: true,
    allowZeroStamina: true,
  });
  if (!costRes.ok || costRes.fainted || costRes.reason === RejectReason.DayEnded) {
    return costRes.withCaveEvents(events);
  }
  if (nextEvadeCooldown !== undefined) {
    ctx.state.caveEvadeCooldown = nextEvadeCooldown;
  } else if (ctx.state.caveEvadeCooldown > 0) {
    ctx.state.caveEvadeCooldown -= 1;
  }
  const monsterRes = stepCaveMonsters(ctx, events);
  if (monsterRes !== null) {
    return monsterRes;
  }
  ctx.touch();
  return CommandResult.success().withCaveEvents(events);
}

function computeMimicAim(
  monster: CaveMonsterState,
  playerCell: Cell,
  lastPlayerDir: { readonly dx: number; readonly dy: number },
): { readonly dx: number; readonly dy: number } {
  const dx = playerCell.x - monster.x;
  const dy = playerCell.y - monster.y;
  const absX = Math.abs(dx);
  const absY = Math.abs(dy);
  if (absX > absY) {
    return { dx: Math.sign(dx), dy: 0 };
  }
  if (absY > absX) {
    return { dx: 0, dy: Math.sign(dy) };
  }
  if (lastPlayerDir.dy !== 0 && dy !== 0) {
    return { dx: 0, dy: Math.sign(dy) };
  }
  if (lastPlayerDir.dx !== 0 && dx !== 0) {
    return { dx: Math.sign(dx), dy: 0 };
  }
  return { dx: Math.sign(dx), dy: 0 };
}

function findAdjacentWall(
  layer: CaveLayerDef,
  cell: Cell,
  unlocked: boolean,
  preferredDir: number,
): Cell | null {
  const rightIdx = (preferredDir + 1) % 4;
  const checkOrder = [rightIdx, 0, 1, 2, 3];
  for (const idx of checkOrder) {
    const d = ORTHO_DIRS[idx];
    if (d === undefined) continue;
    const wall: Cell = { x: cell.x + d.dx, y: cell.y + d.dy };
    if (caveTileAt(layer, wall, unlocked) === "Wall") {
      return wall;
    }
  }
  return null;
}

function stepTowardNearestWall(
  ctx: WorldContext,
  layer: CaveLayerDef,
  cave: CaveLayerState,
  start: Cell,
  unlocked: boolean,
): Cell | null {
  const key = (c: Cell): string => `${String(c.x)},${String(c.y)}`;
  const visited = new Set<string>([key(start)]);
  const queue: { readonly cell: Cell; readonly firstStep: Cell | null }[] = [
    { cell: start, firstStep: null },
  ];

  let explored = 0;
  while (queue.length > 0 && explored < 64) {
    const cur = queue.shift();
    if (cur === undefined) break;
    explored += 1;
    if (cur.firstStep !== null && findAdjacentWall(layer, cur.cell, unlocked, 0) !== null) {
      return cur.firstStep;
    }
    for (const d of ORTHO_DIRS) {
      const next: Cell = { x: cur.cell.x + d.dx, y: cur.cell.y + d.dy };
      const id = key(next);
      if (visited.has(id)) continue;
      if (isMonsterTargetBlocked(ctx, layer, cave, next, unlocked)) continue;
      visited.add(id);
      queue.push({ cell: next, firstStep: cur.firstStep ?? next });
    }
  }
  return null;
}

function recordSmoothedWall(cave: CaveLayerState, wallCell: Cell): void {
  if (!cave.smoothedWalls.some((w) => w.x === wallCell.x && w.y === wallCell.y)) {
    cave.smoothedWalls.push({ x: wallCell.x, y: wallCell.y });
  }
}

function chaseStepCandidates(from: Cell, target: Cell): Cell[] {
  const dx = target.x - from.x;
  const dy = target.y - from.y;
  const stepX: Cell | null = dx !== 0 ? { x: from.x + Math.sign(dx), y: from.y } : null;
  const stepY: Cell | null = dy !== 0 ? { x: from.x, y: from.y + Math.sign(dy) } : null;
  const candidates: Cell[] = [];
  if (Math.abs(dx) >= Math.abs(dy)) {
    if (stepX !== null) candidates.push(stepX);
    if (stepY !== null) candidates.push(stepY);
  } else {
    if (stepY !== null) candidates.push(stepY);
    if (stepX !== null) candidates.push(stepX);
  }
  return candidates;
}

function unroundedDamageForSize(size: 0 | 1 | 2): number {
  if (size === 2) return 14;
  if (size === 1) return 12;
  return 10;
}

function tryAbsorbMudBall(
  cave: CaveLayerState,
  monster: CaveMonsterState,
  events: CaveTurnEvent[],
): void {
  const curSize = monster.size ?? 0;
  if (curSize >= 2) {
    return;
  }
  const ballIdx = cave.mudBalls.findIndex((b) => b.x === monster.x && b.y === monster.y);
  if (ballIdx < 0) {
    return;
  }
  cave.mudBalls.splice(ballIdx, 1);
  const nextSize: 0 | 1 | 2 = curSize === 0 ? 1 : 2;
  monster.size = nextSize;
  events.push({
    kind: "unroundedAbsorb",
    monsterId: monster.id,
    cell: { x: monster.x, y: monster.y },
    newSize: nextSize,
  });
}

export function stepCaveMonsters(ctx: WorldContext, events: CaveTurnEvent[]): CommandResult | null {
  const layer = currentCaveLayerDef(ctx);
  const cave = currentCaveState(ctx);
  if (layer === null || cave === null) {
    return null;
  }
  const unlocked = ctx.state.caveLayer2Unlocked;
  const ordered = [...cave.monsters].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  const processedGroups = new Set<string>();

  for (const monster of ordered) {
    const def = monsterDefOf(ctx, monster.kind);
    if (def?.hostile !== true) {
      continue;
    }

    if (def.movePattern === "queue_sync") {
      const groupKey = monster.groupId ?? monster.id;
      if (processedGroups.has(groupKey)) {
        continue;
      }
      processedGroups.add(groupKey);

      const members = ordered.filter((m) => (m.groupId ?? m.id) === groupKey);
      if (members.length === 0) {
        continue;
      }

      const activeMembers: CaveMonsterState[] = [];
      for (const member of members) {
        if (member.stance === "staggered") {
          member.stance = "idle";
          member.aimDx = 0;
          member.aimDy = 0;
        } else {
          activeMembers.push(member);
        }
      }
      if (activeMembers.length === 0) {
        continue;
      }

      // Up to 2 adjacent active members attack this turn (max 12 HP)
      let attacks = 0;
      for (const member of activeMembers) {
        if (attacks >= 2) break;
        if (manhattan(member, cave.playerCell) === 1) {
          attacks += 1;
          const faintRes = applyMonsterDamage(ctx, member.id, def.hpDamage, events);
          if (faintRes !== null) {
            return faintRes;
          }
        }
      }

      const inAggro = activeMembers.some((m) => manhattan(m, cave.playerCell) <= def.aggroRange);
      if (inAggro) {
        // Find active member closest to player
        let closest = activeMembers[0];
        let bestDist = closest !== undefined ? manhattan(closest, cave.playerCell) : 999;
        for (const member of activeMembers) {
          const d = manhattan(member, cave.playerCell);
          if (d < bestDist) {
            bestDist = d;
            closest = member;
          }
        }
        if (closest !== undefined && bestDist > 1) {
          const dxRaw = cave.playerCell.x - closest.x;
          const dyRaw = cave.playerCell.y - closest.y;
          const stepDx = Math.abs(dxRaw) >= Math.abs(dyRaw) ? Math.sign(dxRaw) : 0;
          const stepDy = stepDx === 0 ? Math.sign(dyRaw) : 0;

          if (stepDx !== 0 || stepDy !== 0) {
            // Move front-most active members first along (stepDx, stepDy) so group members never self-block
            const moveOrder = [...activeMembers].sort(
              (a, b) => b.x * stepDx + b.y * stepDy - (a.x * stepDx + a.y * stepDy),
            );
            const movedIds: string[] = [];
            for (const member of moveOrder) {
              const next: Cell = { x: member.x + stepDx, y: member.y + stepDy };
              if (!isMonsterTargetBlocked(ctx, layer, cave, next, unlocked)) {
                member.x = next.x;
                member.y = next.y;
                movedIds.push(member.id);
              }
            }
            if (movedIds.length > 0) {
              events.push({
                kind: "queuerStep",
                groupId: groupKey,
                dx: stepDx,
                dy: stepDy,
                movedIds,
              });
            }
          }
        }
      } else {
        // Out of aggro: slowly return to individual home queue positions
        for (const member of activeMembers) {
          const homeX = member.homeX ?? member.x;
          const homeY = member.homeY ?? member.y;
          if (member.x === homeX && member.y === homeY) {
            continue;
          }
          const candidates = chaseStepCandidates(member, { x: homeX, y: homeY });
          for (const next of candidates) {
            if (!isMonsterTargetBlocked(ctx, layer, cave, next, unlocked)) {
              member.x = next.x;
              member.y = next.y;
              break;
            }
          }
        }
      }
      continue;
    }

    if (def.movePattern === "rolling_grow") {
      if (monster.stance === "staggered") {
        monster.stance = "idle";
        continue;
      }

      const dist = manhattan(monster, cave.playerCell);
      const curSize = monster.size ?? 0;
      if (dist === 1) {
        const dmg = unroundedDamageForSize(curSize);
        const faintRes = applyMonsterDamage(ctx, monster.id, dmg, events);
        if (faintRes !== null) {
          return faintRes;
        }
        tryAbsorbMudBall(cave, monster, events);
        continue;
      }

      if (dist <= def.aggroRange) {
        let shouldMove = true;
        if (curSize === 2) {
          monster.turnCounter = (monster.turnCounter ?? 0) + 1;
          shouldMove = monster.turnCounter % 2 === 0;
        }
        if (shouldMove) {
          const candidates = chaseStepCandidates(monster, cave.playerCell);
          for (const next of candidates) {
            if (!isMonsterTargetBlocked(ctx, layer, cave, next, unlocked, CAVE_EAST_MIN_X)) {
              monster.x = next.x;
              monster.y = next.y;
              break;
            }
          }
        }
      }

      tryAbsorbMudBall(cave, monster, events);
      continue;
    }

    if (def.movePattern === "wall_patrol") {
      if (monster.stance === "staggered") {
        monster.stance = "idle";
        continue;
      }

      const dist = manhattan(monster, cave.playerCell);
      if (dist === 1) {
        // Turn and push player 1 cell away + deduct HP
        const prevPlayer: Cell = { ...cave.playerCell };
        const pushDx = Math.sign(cave.playerCell.x - monster.x);
        const pushDy = Math.sign(cave.playerCell.y - monster.y);
        const pushTarget: Cell = {
          x: cave.playerCell.x + pushDx,
          y: cave.playerCell.y + pushDy,
        };
        if (!isCaveCellBlocked(layer, cave, pushTarget, unlocked)) {
          cave.playerCell = pushTarget;
          updateGhostWallOnMove(ctx, prevPlayer, pushTarget);
        }
        const dmg = def.hpDamage;
        events.push({
          kind: "wallPatcherPush",
          monsterId: monster.id,
          from: prevPlayer,
          to: { ...cave.playerCell },
          damage: dmg,
        });
        const faintRes = applyMonsterDamage(ctx, monster.id, dmg, events);
        if (faintRes !== null) {
          return faintRes;
        }
        continue;
      }

      const mustReturn = monster.returningToWall === true;
      monster.returningToWall = false;

      if (!mustReturn && dist >= 2 && dist <= def.aggroRange) {
        const candidates = chaseStepCandidates(monster, cave.playerCell);
        for (const next of candidates) {
          if (!isMonsterTargetBlocked(ctx, layer, cave, next, unlocked)) {
            monster.x = next.x;
            monster.y = next.y;
            break;
          }
        }
        continue;
      }

      // Either returning to wall or patrolling along wall
      const pDir = monster.patrolDir ?? 0;
      const curWall = findAdjacentWall(layer, monster, unlocked, pDir);
      if (curWall === null) {
        const step = stepTowardNearestWall(ctx, layer, cave, monster, unlocked);
        if (step !== null) {
          monster.x = step.x;
          monster.y = step.y;
          const arrivedWall = findAdjacentWall(layer, monster, unlocked, pDir);
          if (arrivedWall !== null) {
            recordSmoothedWall(cave, arrivedWall);
            events.push({
              kind: "wallPatcherSmear",
              monsterId: monster.id,
              cell: { x: monster.x, y: monster.y },
              wallCell: arrivedWall,
            });
          }
        }
        continue;
      }

      // Deterministic right-hand wall-following patrol
      const tryDirs = [(pDir + 1) % 4, pDir, (pDir + 3) % 4, (pDir + 2) % 4];
      let moved = false;
      for (const dirIdx of tryDirs) {
        const d = ORTHO_DIRS[dirIdx];
        if (d === undefined) continue;
        const next: Cell = { x: monster.x + d.dx, y: monster.y + d.dy };
        if (isMonsterTargetBlocked(ctx, layer, cave, next, unlocked)) {
          continue;
        }
        const nextWall = findAdjacentWall(layer, next, unlocked, dirIdx);
        if (nextWall === null) {
          continue;
        }
        monster.x = next.x;
        monster.y = next.y;
        monster.patrolDir = dirIdx;
        recordSmoothedWall(cave, nextWall);
        events.push({
          kind: "wallPatcherSmear",
          monsterId: monster.id,
          cell: { x: monster.x, y: monster.y },
          wallCell: nextWall,
        });
        moved = true;
        break;
      }
      if (!moved) {
        recordSmoothedWall(cave, curWall);
      }
      continue;
    }

    if (def.movePattern === "mimic_stride") {
      if (monster.stance === "staggered") {
        monster.stance = "idle";
        monster.aimDx = 0;
        monster.aimDy = 0;
        continue;
      }

      const dist = manhattan(monster, cave.playerCell);

      if (monster.stance === "windup") {
        if (dist === 1) {
          monster.stance = "idle";
          monster.aimDx = 0;
          monster.aimDy = 0;
          const faintRes = applyMonsterDamage(ctx, monster.id, def.hpDamage, events);
          if (faintRes !== null) {
            return faintRes;
          }
          continue;
        }
        const from: Cell = { x: monster.x, y: monster.y };
        for (let step = 0; step < 2; step += 1) {
          const next: Cell = { x: monster.x + monster.aimDx, y: monster.y + monster.aimDy };
          if (isMonsterTargetBlocked(ctx, layer, cave, next, unlocked)) {
            break;
          }
          monster.x = next.x;
          monster.y = next.y;
        }
        const to: Cell = { x: monster.x, y: monster.y };
        monster.stance = "idle";
        monster.aimDx = 0;
        monster.aimDy = 0;
        events.push({ kind: "monsterStride", monsterId: monster.id, from, to });
        continue;
      }

      if (dist > def.aggroRange) {
        continue;
      }
      if (dist === 1) {
        const faintRes = applyMonsterDamage(ctx, monster.id, def.hpDamage, events);
        if (faintRes !== null) {
          return faintRes;
        }
        continue;
      }
      const aim = computeMimicAim(monster, cave.playerCell, cave.lastPlayerDir);
      monster.stance = "windup";
      monster.aimDx = aim.dx;
      monster.aimDy = aim.dy;
      events.push({
        kind: "monsterWindup",
        monsterId: monster.id,
        cell: { x: monster.x, y: monster.y },
        dx: aim.dx,
        dy: aim.dy,
      });
      continue;
    }

    // Default chase_step (tuantuan)
    if (monster.stance === "staggered") {
      monster.stance = "idle";
      continue;
    }
    const dist = manhattan(monster, cave.playerCell);
    if (dist > def.aggroRange) {
      continue;
    }
    if (dist === 1) {
      const faintRes = applyMonsterDamage(ctx, monster.id, def.hpDamage, events);
      if (faintRes !== null) {
        return faintRes;
      }
      continue;
    }

    const candidates = chaseStepCandidates(monster, cave.playerCell);
    for (const next of candidates) {
      if (isMonsterTargetBlocked(ctx, layer, cave, next, unlocked)) {
        continue;
      }
      monster.x = next.x;
      monster.y = next.y;
      break;
    }
  }
  return null;
}

export function enterCave(ctx: WorldContext): CommandResult {
  if (ctx.state.isFishing) {
    return ctx.reject(RejectReason.AlreadyFishing);
  }
  if (ctx.state.placeId !== "outdoors" || !ctx.state.caveRevealed) {
    return ctx.reject(RejectReason.BadCell);
  }
  if (!ctx.inReach(ctx.content.caveEntranceCell)) {
    return ctx.reject(RejectReason.BadCell);
  }
  if (ctx.state.timeMinutes >= ctx.content.balance.dayMinutes) {
    return ctx.reject(RejectReason.DayEnded);
  }
  const layer1 = ctx.content.caveLayer1;
  const state = ensureCaveLayerToday(ctx, layer1);
  state.playerCell = { ...layer1.spawnCell };
  ctx.state.placeId = layer1.id;
  resetGhostWall(ctx);
  ctx.state.caveEvadeCooldown = 0;
  ctx.touch();
  return ctx.done(RejectReason.None, true);
}

export function exitCave(ctx: WorldContext): CommandResult {
  const layer1 = ctx.content.caveLayer1;
  const cave = ctx.state.caveLayers[layer1.id];
  if (ctx.state.placeId !== layer1.id || cave === undefined) {
    return ctx.reject(RejectReason.BadCell);
  }
  if (manhattan(cave.playerCell, layer1.ladderCell) !== 1) {
    return ctx.reject(RejectReason.BadCell);
  }
  ctx.state.placeId = "outdoors";
  ctx.state.caveReturnedOnce = true;
  resetGhostWall(ctx);
  ctx.state.caveEvadeCooldown = 0;
  ctx.touch();
  return ctx.done(RejectReason.None, true);
}

export function caveUnsealLayer2(ctx: WorldContext, cell: Cell): CommandResult {
  const layer1 = ctx.content.caveLayer1;
  const cave = ctx.state.caveLayers[layer1.id];
  if (ctx.state.placeId !== layer1.id || cave === undefined) {
    return ctx.reject(RejectReason.BadCell);
  }
  if (ctx.state.caveLayer2Unlocked) {
    return ctx.reject(RejectReason.BadCell);
  }
  if (!holdingTool(ctx, "smash")) {
    return ctx.reject(RejectReason.BadCell);
  }
  const isSeal = layer1.deepSealCells.some((c) => sameCell(c, cell));
  if (!isSeal || chebyshev(cave.playerCell, cell) > 1) {
    return ctx.reject(RejectReason.BadCell);
  }
  const staminaCost = ctx.content.balance.staminaCost.caveUnseal;
  if (ctx.state.stamina < staminaCost) {
    return ctx.reject(RejectReason.NotEnoughStamina);
  }

  ctx.state.caveLayer2Unlocked = true;
  const events: CaveTurnEvent[] = [{ kind: "layerUnsealed", cell: { ...cell } }];

  return advanceCaveTurn(ctx, staminaCost, ctx.content.balance.minuteCost.caveUnseal, events);
}

export function enterCaveLayer2(ctx: WorldContext): CommandResult {
  const layer1 = ctx.content.caveLayer1;
  const layer2 = ctx.content.caveLayer2;
  const cave1 = ctx.state.caveLayers[layer1.id];
  if (ctx.state.placeId !== layer1.id || cave1 === undefined || !ctx.state.caveLayer2Unlocked) {
    return ctx.reject(RejectReason.BadCell);
  }
  if (manhattan(cave1.playerCell, CAVE_LAYER1_LADDER_DOWN_CELL) !== 1) {
    return ctx.reject(RejectReason.BadCell);
  }
  if (ctx.state.timeMinutes >= ctx.content.balance.dayMinutes) {
    return ctx.reject(RejectReason.DayEnded);
  }
  const cave2 = ensureCaveLayerToday(ctx, layer2);
  cave2.playerCell = { ...layer2.spawnCell };
  ctx.state.placeId = layer2.id;
  resetGhostWall(ctx);
  ctx.state.caveEvadeCooldown = 0;
  ctx.touch();
  return ctx.done(RejectReason.None, true);
}

export function exitCaveLayer2(ctx: WorldContext): CommandResult {
  const layer1 = ctx.content.caveLayer1;
  const layer2 = ctx.content.caveLayer2;
  const cave2 = ctx.state.caveLayers[layer2.id];
  if (ctx.state.placeId !== layer2.id || cave2 === undefined) {
    return ctx.reject(RejectReason.BadCell);
  }
  if (manhattan(cave2.playerCell, layer2.ladderCell) !== 1) {
    return ctx.reject(RejectReason.BadCell);
  }
  const cave1 = ensureCaveLayerToday(ctx, layer1);
  const primaryBlocked = cave1.monsters.some((m) =>
    sameCell(m, CAVE_LAYER1_LADDER_DOWN_RETURN_CELL),
  );
  cave1.playerCell = primaryBlocked
    ? { ...CAVE_LAYER1_LADDER_DOWN_RETURN_ALT_CELL }
    : { ...CAVE_LAYER1_LADDER_DOWN_RETURN_CELL };
  ctx.state.placeId = layer1.id;
  ctx.state.caveLayer2ReturnedOnce = true;
  ctx.state.caveReturnedOnce = true;
  resetGhostWall(ctx);
  ctx.state.caveEvadeCooldown = 0;
  ctx.touch();
  return ctx.done(RejectReason.None, true);
}

export function usePaintedDoor(
  ctx: WorldContext,
  fromDoorId: string,
  targetDoorId?: string,
): CommandResult {
  const currentLayer = currentCaveLayerDef(ctx);
  const currentCave = currentCaveState(ctx);
  if (currentLayer === null || currentCave === null) {
    return ctx.reject(RejectReason.BadCell);
  }
  const unlocked = ctx.state.caveLayer2Unlocked;
  const fromDoor = ctx.content.cavePaintedDoors.find(
    (d) => d.id === fromDoorId && d.layerId === currentLayer.id && isDoorActive(d, unlocked),
  );
  if (
    fromDoor === undefined ||
    !sameCell(currentCave.playerCell, fromDoor.frontCell) ||
    !ctx.state.discoveredPaintedDoors.includes(fromDoor.id)
  ) {
    return ctx.reject(RejectReason.BadCell);
  }

  const targets = availablePaintedDoorTargets(ctx, fromDoor.id);
  if (targets.length === 0) {
    return ctx.reject(RejectReason.BadCell);
  }

  let dest: CavePaintedDoorDef | undefined;
  if (targetDoorId !== undefined) {
    dest = targets.find((d) => d.id === targetDoorId);
  } else if (targets.length === 1) {
    dest = targets[0];
  }
  if (dest === undefined) {
    return ctx.reject(RejectReason.BadCell);
  }

  const destLayer = caveLayerDefById(ctx, dest.layerId);
  if (destLayer === null) {
    return ctx.reject(RejectReason.BadCell);
  }

  const destCave = ensureCaveLayerToday(ctx, destLayer);
  let landing: Cell = { ...dest.frontCell };
  if (isCaveCellBlocked(destLayer, destCave, landing, unlocked)) {
    for (const d of ORTHO_DIRS) {
      const alt: Cell = { x: dest.frontCell.x + d.dx, y: dest.frontCell.y + d.dy };
      if (!isCaveCellBlocked(destLayer, destCave, alt, unlocked)) {
        landing = alt;
        break;
      }
    }
  }

  if (currentLayer.id === ctx.content.caveLayer2.id && destLayer.id === ctx.content.caveLayer1.id) {
    ctx.state.caveLayer2ReturnedOnce = true;
    ctx.state.caveReturnedOnce = true;
  }

  destCave.playerCell = landing;
  ctx.state.placeId = destLayer.id;
  resetGhostWall(ctx);
  ctx.state.caveEvadeCooldown = 0;
  ctx.touch();
  return ctx.done(RejectReason.None, true);
}

export function caveMove(ctx: WorldContext, dx: number, dy: number): CommandResult {
  const layer = currentCaveLayerDef(ctx);
  const cave = currentCaveState(ctx);
  if (layer === null || cave === null) {
    return ctx.reject(RejectReason.BadCell);
  }
  if (Math.abs(dx) + Math.abs(dy) !== 1) {
    return ctx.reject(RejectReason.BadCell);
  }
  const prevCell: Cell = { ...cave.playerCell };
  const target: Cell = { x: cave.playerCell.x + dx, y: cave.playerCell.y + dy };
  if (isCaveCellBlocked(layer, cave, target, ctx.state.caveLayer2Unlocked)) {
    return ctx.reject(RejectReason.BadCell);
  }
  cave.playerCell = target;
  cave.lastPlayerDir = { dx, dy };
  updateGhostWallOnMove(ctx, prevCell, target);

  const events: CaveTurnEvent[] = [];
  discoverPaintedDoorAt(ctx, layer, target, events);

  return advanceCaveTurn(
    ctx,
    ctx.content.balance.staminaCost.caveMove,
    ctx.content.balance.minuteCost.caveMove,
    events,
  );
}

export function caveShove(ctx: WorldContext, cell: Cell): CommandResult {
  const layer = currentCaveLayerDef(ctx);
  const cave = currentCaveState(ctx);
  if (layer === null || cave === null) {
    return ctx.reject(RejectReason.BadCell);
  }
  if (manhattan(cave.playerCell, cell) !== 1) {
    return ctx.reject(RejectReason.BadCell);
  }
  const monster = cave.monsters.find((m) => m.x === cell.x && m.y === cell.y);
  if (monster === undefined) {
    return ctx.reject(RejectReason.BadCell);
  }
  const mDef = monsterDefOf(ctx, monster.kind);
  if (mDef?.hostile !== true) {
    return ctx.reject(RejectReason.BadCell);
  }

  const unlocked = ctx.state.caveLayer2Unlocked;
  const dx = monster.x - cave.playerCell.x;
  const dy = monster.y - cave.playerCell.y;
  const backCell: Cell = { x: monster.x + dx, y: monster.y + dy };
  const events: CaveTurnEvent[] = [];

  if (!isMonsterTargetBlocked(ctx, layer, cave, backCell, unlocked)) {
    monster.x = backCell.x;
    monster.y = backCell.y;
  } else if (!isMonsterForbiddenCell(ctx, layer, cave.playerCell, unlocked)) {
    const prevPlayer: Cell = { ...cave.playerCell };
    const monsterCell: Cell = { x: monster.x, y: monster.y };
    cave.playerCell = monsterCell;
    monster.x = prevPlayer.x;
    monster.y = prevPlayer.y;
    cave.lastPlayerDir = { dx, dy };
    updateGhostWallOnMove(ctx, prevPlayer, monsterCell);
    discoverPaintedDoorAt(ctx, layer, monsterCell, events);
  } else {
    const alt = findSideEscapeCell(
      ctx,
      layer,
      cave,
      { x: monster.x, y: monster.y },
      dx,
      dy,
      unlocked,
    );
    if (alt === null) {
      return ctx.reject(RejectReason.BadCell);
    }
    monster.x = alt.x;
    monster.y = alt.y;
  }

  monster.stance = "staggered";
  monster.aimDx = 0;
  monster.aimDy = 0;
  events.push({
    kind: "caveImpact",
    sourceId: "player",
    targetId: monster.id,
    damage: 0,
    knockbackDir: { dx, dy },
    knockbackDistance: 1,
    staggered: true,
  });

  return advanceCaveTurn(
    ctx,
    ctx.content.balance.staminaCost.caveShove,
    ctx.content.balance.minuteCost.caveShove,
    events,
  );
}

export function caveEvade(ctx: WorldContext, dx: number, dy: number): CommandResult {
  const layer = currentCaveLayerDef(ctx);
  const cave = currentCaveState(ctx);
  if (layer === null || cave === null) {
    return ctx.reject(RejectReason.BadCell);
  }
  if (Math.abs(dx) + Math.abs(dy) !== 1) {
    return ctx.reject(RejectReason.BadCell);
  }
  if (ctx.state.caveEvadeCooldown > 0) {
    return ctx.reject(RejectReason.BadCell);
  }

  const unlocked = ctx.state.caveLayer2Unlocked;
  const prevPlayer: Cell = { ...cave.playerCell };
  const f1: Cell = { x: prevPlayer.x + dx, y: prevPlayer.y + dy };
  const f2: Cell = { x: prevPlayer.x + dx * 2, y: prevPlayer.y + dy * 2 };
  const f1Monster = cave.monsters.find((m) => m.x === f1.x && m.y === f1.y);
  const events: CaveTurnEvent[] = [];

  if (f1Monster !== undefined) {
    if (!isCaveCellBlocked(layer, cave, f2, unlocked)) {
      // Priority 1: roll through F1 monster onto empty Floor F2
      cave.playerCell = f2;
      f1Monster.stance = "staggered";
      f1Monster.aimDx = 0;
      f1Monster.aimDy = 0;
      updateGhostWallOnMove(ctx, prevPlayer, f1);
      discoverPaintedDoorAt(ctx, layer, f1, events);
      updateGhostWallOnMove(ctx, f1, f2);
      discoverPaintedDoorAt(ctx, layer, f2, events);
      events.push({ kind: "playerEvaded", from: prevPlayer, to: f2, swappedMonsterId: null });
    } else if (!isMonsterForbiddenCell(ctx, layer, prevPlayer, unlocked)) {
      // Priority 2: invulnerable swap with F1 monster
      cave.playerCell = f1;
      f1Monster.x = prevPlayer.x;
      f1Monster.y = prevPlayer.y;
      f1Monster.stance = "staggered";
      f1Monster.aimDx = 0;
      f1Monster.aimDy = 0;
      updateGhostWallOnMove(ctx, prevPlayer, f1);
      discoverPaintedDoorAt(ctx, layer, f1, events);
      events.push({
        kind: "playerEvaded",
        from: prevPlayer,
        to: f1,
        swappedMonsterId: f1Monster.id,
      });
    } else {
      // Player is in monster-forbidden zone: try side-shifting F1 monster
      const alt = findSideEscapeCell(ctx, layer, cave, f1, dx, dy, unlocked);
      if (alt === null) {
        return ctx.reject(RejectReason.BadCell);
      }
      f1Monster.x = alt.x;
      f1Monster.y = alt.y;
      cave.playerCell = f1;
      f1Monster.stance = "staggered";
      f1Monster.aimDx = 0;
      f1Monster.aimDy = 0;
      updateGhostWallOnMove(ctx, prevPlayer, f1);
      discoverPaintedDoorAt(ctx, layer, f1, events);
      events.push({
        kind: "playerEvaded",
        from: prevPlayer,
        to: f1,
        swappedMonsterId: f1Monster.id,
      });
    }
  } else if (!isCaveCellBlocked(layer, cave, f1, unlocked)) {
    // Priority 3: slide 2 cells if F2 is empty Floor, else 1 cell
    if (!isCaveCellBlocked(layer, cave, f2, unlocked)) {
      cave.playerCell = f2;
      updateGhostWallOnMove(ctx, prevPlayer, f1);
      discoverPaintedDoorAt(ctx, layer, f1, events);
      updateGhostWallOnMove(ctx, f1, f2);
      discoverPaintedDoorAt(ctx, layer, f2, events);
      events.push({ kind: "playerEvaded", from: prevPlayer, to: f2, swappedMonsterId: null });
    } else {
      cave.playerCell = f1;
      updateGhostWallOnMove(ctx, prevPlayer, f1);
      discoverPaintedDoorAt(ctx, layer, f1, events);
      events.push({ kind: "playerEvaded", from: prevPlayer, to: f1, swappedMonsterId: null });
    }
  } else {
    // Priority 4: blocked by wall/ore/seal/ladder/boundary
    return ctx.reject(RejectReason.BadCell);
  }

  cave.lastPlayerDir = { dx, dy };
  return advanceCaveTurn(
    ctx,
    ctx.content.balance.staminaCost.caveEvade,
    ctx.content.balance.minuteCost.caveEvade,
    events,
    2,
  );
}

export function caveHitMonster(ctx: WorldContext, cell: Cell): CommandResult {
  const layer = currentCaveLayerDef(ctx);
  const cave = currentCaveState(ctx);
  if (layer === null || cave === null) {
    return ctx.reject(RejectReason.BadCell);
  }
  const held = ctx.state.inventory.slot(ctx.state.selectedSlot);
  const def = held !== null ? ctx.content.catalog.find(held.id) : null;
  const weapon = def !== null ? findBehavior(def, "weapon") : null;
  if (weapon === null) {
    return ctx.reject(RejectReason.BadCell);
  }
  if (manhattan(cave.playerCell, cell) !== 1) {
    return ctx.reject(RejectReason.BadCell);
  }
  const idx = cave.monsters.findIndex((m) => m.x === cell.x && m.y === cell.y);
  if (idx < 0) {
    return ctx.reject(RejectReason.BadCell);
  }
  const staminaCost = ctx.content.balance.staminaCost.caveHit;
  if (ctx.state.stamina < staminaCost) {
    return ctx.reject(RejectReason.NotEnoughStamina);
  }

  const monster = cave.monsters[idx];
  if (monster === undefined) {
    return ctx.reject(RejectReason.BadCell);
  }
  const events: CaveTurnEvent[] = [];
  monster.hp -= weapon.damage;
  const killed = monster.hp <= 0;
  events.push({
    kind: "monsterHit",
    monsterId: monster.id,
    monsterKind: monster.kind,
    cell: { x: monster.x, y: monster.y },
    damage: weapon.damage,
    killed,
  });

  const mDef = monsterDefOf(ctx, monster.kind);
  const unlocked = ctx.state.caveLayer2Unlocked;
  const hitDx = Math.sign(monster.x - cave.playerCell.x);
  const hitDy = Math.sign(monster.y - cave.playerCell.y);
  let knockbackDistance = 0;
  let staggered = false;

  if (killed) {
    cave.monsters.splice(idx, 1);
    if (mDef !== null) {
      let partial = false;
      for (const drop of mDef.drops) {
        if (drop.chance < 1 && ctx.state.random01() >= drop.chance) {
          continue;
        }
        if (!ctx.give(drop.itemId, drop.count)) {
          partial = true;
        }
      }
      if (partial) {
        events.push({ kind: "dropPartial" });
      }
    }
  } else if (mDef?.movePattern === "mimic_stride") {
    const from: Cell = { x: monster.x, y: monster.y };
    const pushCell: Cell = {
      x: monster.x + hitDx,
      y: monster.y + hitDy,
    };
    if (!isMonsterTargetBlocked(ctx, layer, cave, pushCell, unlocked)) {
      monster.x = pushCell.x;
      monster.y = pushCell.y;
      knockbackDistance = 1;
    }
    monster.stance = "staggered";
    monster.aimDx = 0;
    monster.aimDy = 0;
    staggered = true;
    events.push({
      kind: "monsterStagger",
      monsterId: monster.id,
      from,
      to: { x: monster.x, y: monster.y },
    });
  } else if (mDef?.movePattern === "rolling_grow") {
    const curSize = monster.size ?? 0;
    if (curSize > 0) {
      const nextSize: 0 | 1 = curSize === 2 ? 1 : 0;
      monster.size = nextSize;
      let droppedCell: Cell | null = null;
      for (const d of ORTHO_DIRS) {
        const candidate: Cell = { x: monster.x + d.dx, y: monster.y + d.dy };
        if (
          !sameCell(candidate, cave.playerCell) &&
          !isCaveCellBlocked(layer, cave, candidate, unlocked) &&
          !cave.mudBalls.some((b) => b.x === candidate.x && b.y === candidate.y)
        ) {
          cave.mudBalls.push(candidate);
          droppedCell = candidate;
          break;
        }
      }
      events.push({
        kind: "unroundedDrop",
        monsterId: monster.id,
        cell: droppedCell,
        newSize: nextSize,
      });
    }
    monster.stance = "staggered";
    staggered = true;
  } else if (mDef?.movePattern === "wall_patrol") {
    monster.returningToWall = true;
  }

  events.push({
    kind: "caveImpact",
    sourceId: "player",
    targetId: monster.id,
    damage: weapon.damage,
    knockbackDir: { dx: hitDx, dy: hitDy },
    knockbackDistance,
    staggered,
  });

  return advanceCaveTurn(ctx, staminaCost, ctx.content.balance.minuteCost.caveHit, events);
}

function canFitMultipleDrops(
  ctx: WorldContext,
  drops: readonly { readonly itemId: string; readonly count: number }[],
): boolean {
  for (const drop of drops) {
    if (!ctx.canGive(drop.itemId, drop.count)) {
      return false;
    }
  }
  if (drops.length <= 1) {
    return true;
  }
  const inv = ctx.state.inventory;
  let neededEmpty = 0;
  for (const drop of drops) {
    const def = ctx.content.catalog.require(drop.itemId);
    let existingRoom = 0;
    for (let i = 0; i < inv.capacity; i += 1) {
      const s = inv.slot(i);
      if (s?.id === drop.itemId && (s.quality ?? "normal") === "normal") {
        existingRoom += Math.max(0, def.maxStack - s.count);
      }
    }
    const rem = drop.count - existingRoom;
    if (rem > 0) {
      neededEmpty += Math.ceil(rem / def.maxStack);
    }
  }
  const emptyCount = inv.slots.filter((s) => s === null).length;
  return emptyCount >= neededEmpty;
}

export function caveMineOre(ctx: WorldContext, cell: Cell): CommandResult {
  const layer = currentCaveLayerDef(ctx);
  const cave = currentCaveState(ctx);
  if (layer === null || cave === null) {
    return ctx.reject(RejectReason.BadCell);
  }
  if (!holdingTool(ctx, "smash")) {
    return ctx.reject(RejectReason.BadCell);
  }
  if (chebyshev(cave.playerCell, cell) > 1) {
    return ctx.reject(RejectReason.BadCell);
  }
  const idx = cave.ores.findIndex((ore) => ore.x === cell.x && ore.y === cell.y);
  if (idx < 0) {
    return ctx.reject(RejectReason.BadCell);
  }
  const heldId = ctx.state.inventory.slot(ctx.state.selectedSlot)?.id;
  const staminaCost =
    heldId === "hammer_copper"
      ? Math.max(1, ctx.content.balance.staminaCost.caveMine - 2)
      : ctx.content.balance.staminaCost.caveMine;
  if (ctx.state.stamina < staminaCost) {
    return ctx.reject(RejectReason.NotEnoughStamina);
  }
  const ore = cave.ores[idx];
  if (ore === undefined) {
    return ctx.reject(RejectReason.BadCell);
  }

  let drops: { readonly itemId: string; readonly count: number }[];
  if (ore.kind === "kiln") {
    drops =
      ctx.state.random01() < 0.5
        ? [
            { itemId: "cave_kiln_core", count: 1 },
            { itemId: "cave_ore", count: 1 },
          ]
        : [{ itemId: "cave_kiln_core", count: 1 }];
  } else if (ore.kind === "crystal") {
    drops = [
      { itemId: "cave_ore", count: 1 },
      { itemId: "cave_crystal", count: 1 },
    ];
  } else {
    drops = [{ itemId: "cave_ore", count: ctx.state.random01() < 0.4 ? 2 : 1 }];
  }

  if (!canFitMultipleDrops(ctx, drops)) {
    return ctx.reject(RejectReason.InventoryFull);
  }

  for (const drop of drops) {
    ctx.give(drop.itemId, drop.count);
  }
  cave.ores.splice(idx, 1);
  tryDiscoverRelic(ctx, "caveMineOre");
  const events: CaveTurnEvent[] = [
    { kind: "oreMined", cell: { x: ore.x, y: ore.y }, oreKind: ore.kind },
  ];

  return advanceCaveTurn(ctx, staminaCost, ctx.content.balance.minuteCost.caveMine, events);
}

export function cavePickFragment(ctx: WorldContext, cell: Cell): CommandResult {
  const layer = currentCaveLayerDef(ctx);
  const cave = currentCaveState(ctx);
  if (layer === null || cave === null) {
    return ctx.reject(RejectReason.BadCell);
  }
  if (chebyshev(cave.playerCell, cell) > 1) {
    return ctx.reject(RejectReason.BadCell);
  }
  const frag = layer.fragments.find(
    (entry) =>
      entry.x === cell.x &&
      entry.y === cell.y &&
      !ctx.state.collectedFragments.includes(entry.itemId),
  );
  if (frag === undefined) {
    return ctx.reject(RejectReason.BadCell);
  }
  if (!ctx.canGive(frag.itemId, 1)) {
    return ctx.reject(RejectReason.InventoryFull);
  }
  ctx.give(frag.itemId, 1);
  ctx.state.collectedFragments.push(frag.itemId);
  const events: CaveTurnEvent[] = [
    { kind: "fragmentPicked", itemId: frag.itemId, cell: { x: frag.x, y: frag.y } },
  ];

  return advanceCaveTurn(
    ctx,
    ctx.content.balance.staminaCost.cavePickFragment,
    ctx.content.balance.minuteCost.cavePickFragment,
    events,
  );
}
