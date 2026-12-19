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
  "chase_step" | "patrol_step" | "mimic_stride" | "guard_zone" | "passive_dormant";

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
  readonly staminaDamage: number;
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
}

export interface CaveLayerState {
  playerCell: Cell;
  lastPlayerDir: { dx: number; dy: number };
  ores: CaveOreState[];
  monsters: CaveMonsterState[];
}

export const CAVE_LAYER1_LADDER_DOWN_CELL: Cell = { x: 7, y: 13 };
export const CAVE_LAYER1_LADDER_DOWN_RETURN_CELL: Cell = { x: 7, y: 12 };
export const CAVE_LAYER1_LADDER_DOWN_RETURN_ALT_CELL: Cell = { x: 8, y: 12 };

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
    const dirs: readonly Cell[] = [
      { x: cur.x + 1, y: cur.y },
      { x: cur.x - 1, y: cur.y },
      { x: cur.x, y: cur.y + 1 },
      { x: cur.x, y: cur.y - 1 },
    ];
    for (const next of dirs) {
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
      return {
        monsterId: requireString(entry, "monsterId", "monster spawn"),
        x: requireInt(entry, "x", "monster spawn"),
        y: requireInt(entry, "y", "monster spawn"),
      };
    },
  );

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
      moveRaw !== "passive_dormant"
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
      staminaDamage: readInt(entry, "staminaDamage"),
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
    });
  });

  return {
    playerCell: { ...layer.spawnCell },
    lastPlayerDir: { dx: 0, dy: 1 },
    ores,
    monsters: spawnedMonsters,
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
    })),
  };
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
    })),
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

function manhattan(a: Cell, b: Cell): number {
  return Math.abs(a.x - b.x) + Math.abs(a.y - b.y);
}

function chebyshev(a: Cell, b: Cell): number {
  return Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y));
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
  ctx.state.caveReturnedOnce = true;
  if (ctx.state.placeId === ctx.content.caveLayer2.id) {
    ctx.state.caveLayer2ReturnedOnce = true;
  }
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
  // Diagonal tie: prefer player's last movement axis if it moves toward player, otherwise X axis.
  if (lastPlayerDir.dy !== 0 && dy !== 0) {
    return { dx: 0, dy: Math.sign(dy) };
  }
  if (lastPlayerDir.dx !== 0 && dx !== 0) {
    return { dx: Math.sign(dx), dy: 0 };
  }
  return { dx: Math.sign(dx), dy: 0 };
}

export function stepCaveMonsters(ctx: WorldContext, events: CaveTurnEvent[]): CommandResult | null {
  const layer = currentCaveLayerDef(ctx);
  const cave = currentCaveState(ctx);
  if (layer === null || cave === null) {
    return null;
  }
  const unlocked = ctx.state.caveLayer2Unlocked;
  const ordered = [...cave.monsters].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));

  for (const monster of ordered) {
    const def = monsterDefOf(ctx, monster.kind);
    if (def?.hostile !== true) {
      continue;
    }

    if (def.movePattern === "mimic_stride") {
      // Case A: staggered -> skip turn and recover to idle
      if (monster.stance === "staggered") {
        monster.stance = "idle";
        monster.aimDx = 0;
        monster.aimDy = 0;
        continue;
      }

      const dist = manhattan(monster, cave.playerCell);

      // Case C: windup -> attack if adjacent, otherwise stride up to 2 tiles along locked axis
      if (monster.stance === "windup") {
        if (dist === 1) {
          const dmg = def.staminaDamage;
          ctx.state.stamina = Math.max(0, ctx.state.stamina - dmg);
          monster.stance = "idle";
          monster.aimDx = 0;
          monster.aimDy = 0;
          events.push({ kind: "playerHit", monsterId: monster.id, damage: dmg });
          ctx.touch();
          if (ctx.state.stamina === 0) {
            markCaveFaintReturned(ctx);
            return finishFaint(ctx).withCaveEvents(events);
          }
          continue;
        }
        const from: Cell = { x: monster.x, y: monster.y };
        for (let step = 0; step < 2; step += 1) {
          const next: Cell = { x: monster.x + monster.aimDx, y: monster.y + monster.aimDy };
          if (next.y <= layer.safeMaxY) {
            break;
          }
          if (sameCell(next, cave.playerCell)) {
            break;
          }
          if (isCaveCellBlocked(layer, cave, next, unlocked)) {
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

      // Case B: idle
      if (dist > def.aggroRange) {
        continue;
      }
      if (dist === 1) {
        const dmg = def.staminaDamage;
        ctx.state.stamina = Math.max(0, ctx.state.stamina - dmg);
        events.push({ kind: "playerHit", monsterId: monster.id, damage: dmg });
        ctx.touch();
        if (ctx.state.stamina === 0) {
          markCaveFaintReturned(ctx);
          return finishFaint(ctx).withCaveEvents(events);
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
    const dist = manhattan(monster, cave.playerCell);
    if (dist > def.aggroRange) {
      continue;
    }
    if (dist === 1) {
      const dmg = def.staminaDamage;
      ctx.state.stamina = Math.max(0, ctx.state.stamina - dmg);
      events.push({ kind: "playerHit", monsterId: monster.id, damage: dmg });
      ctx.touch();
      if (ctx.state.stamina === 0) {
        markCaveFaintReturned(ctx);
        return finishFaint(ctx).withCaveEvents(events);
      }
      continue;
    }

    const dx = cave.playerCell.x - monster.x;
    const dy = cave.playerCell.y - monster.y;
    const stepX: Cell | null = dx !== 0 ? { x: monster.x + Math.sign(dx), y: monster.y } : null;
    const stepY: Cell | null = dy !== 0 ? { x: monster.x, y: monster.y + Math.sign(dy) } : null;
    const candidates: Cell[] = [];
    if (Math.abs(dx) >= Math.abs(dy)) {
      if (stepX !== null) candidates.push(stepX);
      if (stepY !== null) candidates.push(stepY);
    } else {
      if (stepY !== null) candidates.push(stepY);
      if (stepX !== null) candidates.push(stepX);
    }

    for (const next of candidates) {
      if (next.y <= layer.safeMaxY) {
        continue;
      }
      if (sameCell(next, cave.playerCell)) {
        continue;
      }
      if (isCaveCellBlocked(layer, cave, next, unlocked)) {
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

  const costRes = commitActionCost(ctx, {
    stamina: staminaCost,
    minutes: ctx.content.balance.minuteCost.caveUnseal,
    dayEndOk: true,
  });
  if (!costRes.ok || costRes.fainted || costRes.reason === RejectReason.DayEnded) {
    return costRes.withCaveEvents(events);
  }
  const monsterRes = stepCaveMonsters(ctx, events);
  if (monsterRes !== null) {
    return monsterRes;
  }
  ctx.touch();
  return CommandResult.success().withCaveEvents(events);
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
  const target: Cell = { x: cave.playerCell.x + dx, y: cave.playerCell.y + dy };
  if (isCaveCellBlocked(layer, cave, target, ctx.state.caveLayer2Unlocked)) {
    return ctx.reject(RejectReason.BadCell);
  }
  cave.playerCell = target;
  cave.lastPlayerDir = { dx, dy };
  const events: CaveTurnEvent[] = [];
  const costRes = commitActionCost(ctx, {
    stamina: ctx.content.balance.staminaCost.caveMove,
    minutes: ctx.content.balance.minuteCost.caveMove,
    dayEndOk: true,
  });
  if (!costRes.ok || costRes.fainted || costRes.reason === RejectReason.DayEnded) {
    return costRes.withCaveEvents(events);
  }
  const monsterRes = stepCaveMonsters(ctx, events);
  if (monsterRes !== null) {
    return monsterRes;
  }
  ctx.touch();
  return CommandResult.success().withCaveEvents(events);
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
    // Toddler stagger & 1-cell orthogonal knockback away from player
    const from: Cell = { x: monster.x, y: monster.y };
    const pushCell: Cell = {
      x: monster.x + Math.sign(monster.x - cave.playerCell.x),
      y: monster.y + Math.sign(monster.y - cave.playerCell.y),
    };
    if (
      pushCell.y > layer.safeMaxY &&
      !sameCell(pushCell, cave.playerCell) &&
      !isCaveCellBlocked(layer, cave, pushCell, ctx.state.caveLayer2Unlocked)
    ) {
      monster.x = pushCell.x;
      monster.y = pushCell.y;
    }
    monster.stance = "staggered";
    monster.aimDx = 0;
    monster.aimDy = 0;
    events.push({
      kind: "monsterStagger",
      monsterId: monster.id,
      from,
      to: { x: monster.x, y: monster.y },
    });
  }

  const costRes = commitActionCost(ctx, {
    stamina: staminaCost,
    minutes: ctx.content.balance.minuteCost.caveHit,
    dayEndOk: true,
  });
  if (!costRes.ok || costRes.fainted || costRes.reason === RejectReason.DayEnded) {
    return costRes.withCaveEvents(events);
  }
  const monsterRes = stepCaveMonsters(ctx, events);
  if (monsterRes !== null) {
    return monsterRes;
  }
  ctx.touch();
  return CommandResult.success().withCaveEvents(events);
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
  // When two distinct items drop, verify empty slots cover both without double-claiming one slot.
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

  const costRes = commitActionCost(ctx, {
    stamina: staminaCost,
    minutes: ctx.content.balance.minuteCost.caveMine,
    dayEndOk: true,
  });
  if (!costRes.ok || costRes.fainted || costRes.reason === RejectReason.DayEnded) {
    return costRes.withCaveEvents(events);
  }
  const monsterRes = stepCaveMonsters(ctx, events);
  if (monsterRes !== null) {
    return monsterRes;
  }
  ctx.touch();
  return CommandResult.success().withCaveEvents(events);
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

  const costRes = commitActionCost(ctx, {
    stamina: ctx.content.balance.staminaCost.cavePickFragment,
    minutes: ctx.content.balance.minuteCost.cavePickFragment,
    dayEndOk: true,
  });
  if (!costRes.ok || costRes.fainted || costRes.reason === RejectReason.DayEnded) {
    return costRes.withCaveEvents(events);
  }
  const monsterRes = stepCaveMonsters(ctx, events);
  if (monsterRes !== null) {
    return monsterRes;
  }
  ctx.touch();
  return CommandResult.success().withCaveEvents(events);
}
