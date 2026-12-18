import { commitActionCost, finishFaint } from "./action-runner.js";
import { holdingTool } from "./commerce-and-bag.js";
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
  type CaveOreKind,
  type CaveTurnEvent,
  type Cell,
  type SaveCaveLayerDto,
  type SaveCaveMonsterDto,
  type SaveCaveOreDto,
} from "./types.js";
import type { WorldContext } from "./world-state.js";

export type CaveTileKind = "Wall" | "Floor" | "Ladder" | "DeepSeal";

export type CaveMovePattern = "chase_step" | "patrol_step" | "guard_zone" | "passive_dormant";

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
}

export interface CaveLayerState {
  playerCell: Cell;
  ores: CaveOreState[];
  monsters: CaveMonsterState[];
}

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

export function caveTileAt(layer: CaveLayerDef, cell: Cell): CaveTileKind {
  if (cell.x < 0 || cell.y < 0 || cell.x >= layer.width || cell.y >= layer.height) {
    return "Wall";
  }
  return layer.tiles[cell.y]?.[cell.x] ?? "Wall";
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
    throw new Error("Invalid cave-layer-1.json root.");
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
  const totalOres = Math.min(pool.length, layer.clayOreCount + layer.crystalOreCount);
  const ores: CaveOreState[] = [];
  for (let i = 0; i < totalOres; i += 1) {
    const cell = pool[i];
    if (cell === undefined) {
      continue;
    }
    const kind: CaveOreKind = i < layer.clayOreCount ? "clay" : "crystal";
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
    });
  });

  return {
    playerCell: { ...layer.spawnCell },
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
    })),
  };
}

export function restoreCaveState(dto: SaveCaveLayerDto): CaveLayerState {
  return {
    playerCell: { x: dto.playerCell.x, y: dto.playerCell.y },
    ores: dto.ores.map((ore) => ({ id: ore.id, x: ore.x, y: ore.y, kind: ore.kind })),
    monsters: dto.monsters.map((m) => ({
      id: m.id,
      kind: m.kind,
      x: m.x,
      y: m.y,
      hp: m.hp,
    })),
  };
}

function manhattan(a: Cell, b: Cell): number {
  return Math.abs(a.x - b.x) + Math.abs(a.y - b.y);
}

function chebyshev(a: Cell, b: Cell): number {
  return Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y));
}

function isCaveCellBlocked(layer: CaveLayerDef, cave: CaveLayerState, cell: Cell): boolean {
  if (caveTileAt(layer, cell) !== "Floor") {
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

export function stepCaveMonsters(ctx: WorldContext, events: CaveTurnEvent[]): CommandResult | null {
  const cave = ctx.state.caveState;
  const layer = ctx.content.caveLayer1;
  if (cave === null) {
    return null;
  }
  const ordered = [...cave.monsters].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  for (const monster of ordered) {
    const def = monsterDefOf(ctx, monster.kind);
    if (def?.hostile !== true) {
      continue;
    }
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
        ctx.state.caveReturnedOnce = true;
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
      if (isCaveCellBlocked(layer, cave, next)) {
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
  if (ctx.state.caveDay !== ctx.state.day || ctx.state.caveState === null) {
    ctx.state.caveState = generateCaveLayerState(
      ctx.content.caveLayer1,
      ctx.content.caveMonsters,
      ctx.state.random01,
    );
    ctx.state.caveDay = ctx.state.day;
  } else {
    ctx.state.caveState.playerCell = { ...ctx.content.caveLayer1.spawnCell };
  }
  ctx.state.placeId = ctx.content.caveLayer1.id;
  ctx.touch();
  return ctx.done(RejectReason.None, true);
}

export function exitCave(ctx: WorldContext): CommandResult {
  if (ctx.state.placeId !== ctx.content.caveLayer1.id || ctx.state.caveState === null) {
    return ctx.reject(RejectReason.BadCell);
  }
  if (manhattan(ctx.state.caveState.playerCell, ctx.content.caveLayer1.ladderCell) !== 1) {
    return ctx.reject(RejectReason.BadCell);
  }
  ctx.state.placeId = "outdoors";
  ctx.state.caveReturnedOnce = true;
  ctx.touch();
  return ctx.done(RejectReason.None, true);
}

export function caveMove(ctx: WorldContext, dx: number, dy: number): CommandResult {
  if (ctx.state.placeId !== ctx.content.caveLayer1.id || ctx.state.caveState === null) {
    return ctx.reject(RejectReason.BadCell);
  }
  if (Math.abs(dx) + Math.abs(dy) !== 1) {
    return ctx.reject(RejectReason.BadCell);
  }
  const cave = ctx.state.caveState;
  const target: Cell = { x: cave.playerCell.x + dx, y: cave.playerCell.y + dy };
  if (isCaveCellBlocked(ctx.content.caveLayer1, cave, target)) {
    return ctx.reject(RejectReason.BadCell);
  }
  cave.playerCell = target;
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
  if (ctx.state.placeId !== ctx.content.caveLayer1.id || ctx.state.caveState === null) {
    return ctx.reject(RejectReason.BadCell);
  }
  const held = ctx.state.inventory.slot(ctx.state.selectedSlot);
  const def = held !== null ? ctx.content.catalog.find(held.id) : null;
  const weapon = def !== null ? findBehavior(def, "weapon") : null;
  if (weapon === null) {
    return ctx.reject(RejectReason.BadCell);
  }
  const cave = ctx.state.caveState;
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
    cell: { x: monster.x, y: monster.y },
    damage: weapon.damage,
    killed,
  });

  if (killed) {
    cave.monsters.splice(idx, 1);
    const mDef = monsterDefOf(ctx, monster.kind);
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

export function caveMineOre(ctx: WorldContext, cell: Cell): CommandResult {
  if (ctx.state.placeId !== ctx.content.caveLayer1.id || ctx.state.caveState === null) {
    return ctx.reject(RejectReason.BadCell);
  }
  if (!holdingTool(ctx, "smash")) {
    return ctx.reject(RejectReason.BadCell);
  }
  const cave = ctx.state.caveState;
  if (chebyshev(cave.playerCell, cell) > 1) {
    return ctx.reject(RejectReason.BadCell);
  }
  const idx = cave.ores.findIndex((ore) => ore.x === cell.x && ore.y === cell.y);
  if (idx < 0) {
    return ctx.reject(RejectReason.BadCell);
  }
  const staminaCost = ctx.content.balance.staminaCost.caveMine;
  if (ctx.state.stamina < staminaCost) {
    return ctx.reject(RejectReason.NotEnoughStamina);
  }
  const ore = cave.ores[idx];
  if (ore === undefined) {
    return ctx.reject(RejectReason.BadCell);
  }

  const drops: { readonly itemId: string; readonly count: number }[] =
    ore.kind === "crystal"
      ? [
          { itemId: "cave_ore", count: 1 },
          { itemId: "cave_crystal", count: 1 },
        ]
      : [{ itemId: "cave_ore", count: ctx.state.random01() < 0.4 ? 2 : 1 }];

  // Verify every drop fits atomically before mutating.
  for (const drop of drops) {
    if (!ctx.canGive(drop.itemId, drop.count)) {
      return ctx.reject(RejectReason.InventoryFull);
    }
  }
  if (drops.length === 2) {
    // When two distinct items drop, ensure we don't both claim the last single empty slot.
    const oreDef = ctx.content.catalog.require("cave_ore");
    const cryDef = ctx.content.catalog.require("cave_crystal");
    const inv = ctx.state.inventory;
    const hasOrePartial = inv.slots.some((s) => s?.id === "cave_ore" && s.count < oreDef.maxStack);
    const hasCryPartial = inv.slots.some(
      (s) => s?.id === "cave_crystal" && s.count < cryDef.maxStack,
    );
    const emptyCount = inv.slots.filter((s) => s === null).length;
    const neededEmpty = (hasOrePartial ? 0 : 1) + (hasCryPartial ? 0 : 1);
    if (emptyCount < neededEmpty) {
      return ctx.reject(RejectReason.InventoryFull);
    }
  }

  for (const drop of drops) {
    ctx.give(drop.itemId, drop.count);
  }
  cave.ores.splice(idx, 1);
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
  if (ctx.state.placeId !== ctx.content.caveLayer1.id || ctx.state.caveState === null) {
    return ctx.reject(RejectReason.BadCell);
  }
  const cave = ctx.state.caveState;
  if (chebyshev(cave.playerCell, cell) > 1) {
    return ctx.reject(RejectReason.BadCell);
  }
  const frag = ctx.content.caveLayer1.fragments.find(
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
