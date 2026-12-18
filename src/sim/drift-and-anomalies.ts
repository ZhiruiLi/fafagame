import { runTimedAction } from "./action-runner.js";
import { footprintCells } from "./buildings.js";
import {
  BOAT_CELL,
  MAP_HEIGHT,
  MAP_WIDTH,
  SAND_X0,
  SAND_X1,
  SAND_Y0,
  SAND_Y1,
} from "./island-map.js";
import {
  isRecord,
  readArray,
  readBoolean,
  readInt,
  readNumber,
  readObject,
  readOptionalString,
  requireInt,
  requireNumber,
  requireString,
} from "./json-guard.js";
import type { BeachShell } from "./shells.js";
import {
  RejectReason,
  Terrain,
  sameCell,
  type Cell,
  type CommandResult,
  type SaveBuildingDto,
  type SaveDriftRelicDto,
  type SaveSurfaceAnomalyDto,
  type SaveTileDto,
  type SurfaceAnomalyKind,
} from "./types.js";
import type { WorldContext } from "./world-state.js";

export interface DriftRelicUnlockDef {
  readonly minDay?: number;
  readonly orCaveReturnedOnce?: boolean;
  readonly afterCollected?: string;
  readonly orCaveLayer2ReturnedOnce?: boolean;
}

export interface DriftRelicEntryDef {
  readonly itemId: string;
  readonly unlock: DriftRelicUnlockDef;
}

export interface DriftRelicsConfig {
  readonly chance: number;
  readonly pityDays: number;
  readonly relics: readonly DriftRelicEntryDef[];
}

export type RelicDiscoverySource = "till" | "caveMineOre";

export interface RelicDiscoveryEntryDef {
  readonly itemId: string;
  readonly source: RelicDiscoverySource;
  readonly chance: number;
  readonly minDay: number;
  readonly requiresCaveRevealed: boolean;
  readonly requiresCaveLayer2Unlocked: boolean;
  readonly enabled: boolean;
}

export interface RelicDiscoveriesConfig {
  readonly discoveries: readonly RelicDiscoveryEntryDef[];
}

export type BeachDriftState = SaveDriftRelicDto;
export type SurfaceAnomalyState = SaveSurfaceAnomalyDto;

export function parseDriftRelics(raw: unknown): DriftRelicsConfig {
  if (!isRecord(raw)) {
    throw new Error("Invalid drift-relics.json root.");
  }
  const chance = Math.min(1, Math.max(0, requireNumber(raw, "chance", "drift-relics.json")));
  const pityDays = Math.max(1, requireInt(raw, "pityDays", "drift-relics.json"));
  const relics = readArray(raw, "relics", "drift-relics.json").map((entry): DriftRelicEntryDef => {
    if (!isRecord(entry)) {
      throw new Error("Drift relic entry must be an object.");
    }
    const itemId = requireString(entry, "itemId", "drift relic");
    const unlockRaw = readObject(entry, "unlock", `drift relic '${itemId}'`);
    const minDayRaw = unlockRaw["minDay"];
    const afterCollected = readOptionalString(unlockRaw, "afterCollected");
    const unlock: DriftRelicUnlockDef = {
      ...(typeof minDayRaw === "number" ? { minDay: Math.trunc(minDayRaw) } : {}),
      ...(readBoolean(unlockRaw, "orCaveReturnedOnce") ? { orCaveReturnedOnce: true } : {}),
      ...(afterCollected !== null && afterCollected.length > 0 ? { afterCollected } : {}),
      ...(readBoolean(unlockRaw, "orCaveLayer2ReturnedOnce")
        ? { orCaveLayer2ReturnedOnce: true }
        : {}),
    };
    return { itemId, unlock };
  });
  return { chance, pityDays, relics };
}

export function parseRelicDiscoveries(raw: unknown): RelicDiscoveriesConfig {
  if (!isRecord(raw)) {
    throw new Error("Invalid relic-discoveries.json root.");
  }
  const discoveries = readArray(raw, "discoveries", "relic-discoveries.json").map(
    (entry): RelicDiscoveryEntryDef => {
      if (!isRecord(entry)) {
        throw new Error("Relic discovery entry must be an object.");
      }
      const itemId = requireString(entry, "itemId", "relic discovery");
      const sourceRaw = requireString(entry, "source", `relic discovery '${itemId}'`);
      if (sourceRaw !== "till" && sourceRaw !== "caveMineOre") {
        throw new Error(
          `Invalid relic discovery source '${sourceRaw}' for '${itemId}'. Only 'till' and 'caveMineOre' are allowed.`,
        );
      }
      return {
        itemId,
        source: sourceRaw,
        chance: Math.min(1, Math.max(0, readNumber(entry, "chance", 0))),
        minDay: Math.max(1, readInt(entry, "minDay", 1)),
        requiresCaveRevealed: readBoolean(entry, "requiresCaveRevealed"),
        requiresCaveLayer2Unlocked: readBoolean(entry, "requiresCaveLayer2Unlocked"),
        enabled: readBoolean(entry, "enabled"),
      };
    },
  );
  return { discoveries };
}

export function isDriftRelicUnlocked(
  entry: DriftRelicEntryDef,
  day: number,
  collectedFragments: readonly string[],
  caveReturnedOnce: boolean,
  caveLayer2ReturnedOnce: boolean,
): boolean {
  const { unlock } = entry;
  const hasAnyRule =
    unlock.minDay !== undefined ||
    unlock.orCaveReturnedOnce === true ||
    unlock.afterCollected !== undefined ||
    unlock.orCaveLayer2ReturnedOnce === true;
  if (!hasAnyRule) {
    return true;
  }
  if (unlock.minDay !== undefined && day >= unlock.minDay) {
    return true;
  }
  if (unlock.orCaveReturnedOnce === true && caveReturnedOnce) {
    return true;
  }
  if (unlock.afterCollected !== undefined && collectedFragments.includes(unlock.afterCollected)) {
    return true;
  }
  if (unlock.orCaveLayer2ReturnedOnce === true && caveLayer2ReturnedOnce) {
    return true;
  }
  return false;
}

export function eligibleDriftSandCells(shells: readonly BeachShell[]): Cell[] {
  const cells: Cell[] = [];
  for (let x = SAND_X0; x <= SAND_X1; x += 1) {
    for (let y = SAND_Y0; y <= SAND_Y1; y += 1) {
      if (x === BOAT_CELL.x && y === BOAT_CELL.y) {
        continue;
      }
      if (shells.some((s) => s.x === x && s.y === y)) {
        continue;
      }
      cells.push({ x, y });
    }
  }
  return cells;
}

export function refreshBeachDrift(
  currentDrift: BeachDriftState | null,
  currentMissDays: number,
  config: DriftRelicsConfig,
  nextDay: number,
  collectedFragments: readonly string[],
  caveReturnedOnce: boolean,
  caveLayer2ReturnedOnce: boolean,
  nextShells: readonly BeachShell[],
  rng: () => number,
): { readonly beachDrift: BeachDriftState | null; readonly driftMissDays: number } {
  // Rule 1: existing drift on beach stays until picked up; never despawns or re-rolls.
  if (currentDrift !== null) {
    return { beachDrift: { ...currentDrift }, driftMissDays: currentMissDays };
  }

  // Rule 2: build candidate pool in strict config order.
  const candidates = config.relics.filter(
    (entry) =>
      !collectedFragments.includes(entry.itemId) &&
      isDriftRelicUnlocked(
        entry,
        nextDay,
        collectedFragments,
        caveReturnedOnce,
        caveLayer2ReturnedOnce,
      ),
  );

  // Rule 3: empty candidate pool resets pity counter.
  if (candidates.length === 0) {
    return { beachDrift: null, driftMissDays: 0 };
  }

  // Rule 4: roll chance or hit pityDays.
  const waitingDay = currentMissDays + 1;
  const hit = waitingDay >= config.pityDays || rng() < config.chance;
  if (!hit) {
    return { beachDrift: null, driftMissDays: currentMissDays + 1 };
  }

  // Rule 5 & 6: pick first candidate in config order and an eligible sand cell.
  const chosen = candidates[0];
  if (chosen === undefined) {
    return { beachDrift: null, driftMissDays: 0 };
  }
  const eligible = eligibleDriftSandCells(nextShells);
  if (eligible.length === 0) {
    // No eligible cell: do not spawn and do not increment driftMissDays.
    return { beachDrift: null, driftMissDays: currentMissDays };
  }
  const cell = eligible[Math.floor(rng() * eligible.length)] ?? eligible[0];
  if (cell === undefined) {
    return { beachDrift: null, driftMissDays: currentMissDays };
  }
  return {
    beachDrift: { x: cell.x, y: cell.y, itemId: chosen.itemId },
    driftMissDays: 0,
  };
}

export function pickDriftRelic(ctx: WorldContext, cell: Cell): CommandResult {
  return runTimedAction(ctx, {
    stamina: 0,
    minutes: 2,
    dayEndOk: true,
    gate: () => {
      const drift = ctx.state.beachDrift;
      if (drift === null || !sameCell(drift, cell) || !ctx.inReach(cell)) {
        return ctx.reject(RejectReason.BadCell);
      }
      if (!ctx.canGive(drift.itemId, 1)) {
        return ctx.reject(RejectReason.InventoryFull);
      }
      return null;
    },
    effect: () => {
      const drift = ctx.state.beachDrift;
      if (drift === null) {
        return false;
      }
      if (!ctx.give(drift.itemId, 1)) {
        ctx.state.lastReject = RejectReason.InventoryFull;
        return false;
      }
      if (!ctx.state.collectedFragments.includes(drift.itemId)) {
        ctx.state.collectedFragments.push(drift.itemId);
      }
      ctx.state.beachDrift = null;
      ctx.state.driftMissDays = 0;
      return true;
    },
  });
}

export function tryDiscoverRelic(ctx: WorldContext, source: RelicDiscoverySource): string | null {
  const entries = ctx.content.relicDiscoveries.discoveries;
  if (entries.length === 0) {
    return null;
  }
  const candidates = entries.filter(
    (entry) =>
      entry.enabled &&
      entry.source === source &&
      !ctx.state.collectedFragments.includes(entry.itemId) &&
      ctx.state.day >= entry.minDay &&
      (!entry.requiresCaveRevealed || ctx.state.caveRevealed) &&
      (!entry.requiresCaveLayer2Unlocked || ctx.state.caveLayer2Unlocked) &&
      ctx.canGive(entry.itemId, 1),
  );
  if (candidates.length === 0) {
    return null;
  }
  for (const entry of candidates) {
    if (ctx.state.random01() < entry.chance) {
      if (ctx.give(entry.itemId, 1)) {
        ctx.state.collectedFragments.push(entry.itemId);
        return entry.itemId;
      }
    }
  }
  return null;
}

export function clearSurfaceAnomalyAt(ctx: WorldContext, cell: Cell): void {
  const anomaly = ctx.state.surfaceAnomaly;
  if (anomaly !== null && sameCell(anomaly, cell)) {
    ctx.state.surfaceAnomaly = null;
  }
}

export function clearSurfaceAnomalyInCells(ctx: WorldContext, cells: readonly Cell[]): void {
  const anomaly = ctx.state.surfaceAnomaly;
  if (anomaly !== null && cells.some((c) => sameCell(c, anomaly))) {
    ctx.state.surfaceAnomaly = null;
  }
}

function collectAnomalyBlockedKeys(
  ctx: WorldContext,
  nextCells: readonly SaveTileDto[],
  nextBuildings: readonly SaveBuildingDto[],
  nextShells: readonly BeachShell[],
  nextDrift: BeachDriftState | null,
): Set<string> {
  const blocked = new Set<string>();
  const key = (x: number, y: number): string => `${String(x)},${String(y)}`;

  blocked.add(key(BOAT_CELL.x, BOAT_CELL.y));
  for (const shell of nextShells) {
    blocked.add(key(shell.x, shell.y));
  }
  if (nextDrift !== null) {
    blocked.add(key(nextDrift.x, nextDrift.y));
  }
  for (const tile of nextCells) {
    if (tile.tilled || tile.hasCrop || (tile.sprinkler !== undefined && tile.sprinkler !== null)) {
      blocked.add(key(tile.x, tile.y));
    }
  }
  for (const taken of ctx.reservedCells(null)) {
    blocked.add(key(taken.x, taken.y));
  }
  for (const site of nextBuildings) {
    const def = ctx.content.buildings.find((b) => b.id === site.kind);
    if (def !== undefined) {
      for (const c of footprintCells(def, { x: site.anchorX, y: site.anchorY })) {
        blocked.add(key(c.x, c.y));
      }
    }
  }
  return blocked;
}

export function anomalyCandidatesForKind(
  ctx: WorldContext,
  kind: SurfaceAnomalyKind,
  nextCells: readonly SaveTileDto[],
  nextBuildings: readonly SaveBuildingDto[],
  nextShells: readonly BeachShell[],
  nextDrift: BeachDriftState | null,
): Cell[] {
  const blocked = collectAnomalyBlockedKeys(ctx, nextCells, nextBuildings, nextShells, nextDrift);
  const key = (x: number, y: number): string => `${String(x)},${String(y)}`;
  const homeAnchor = ctx.state.homeSite.anchor;
  const result: Cell[] = [];

  // Sand candidates
  for (let x = SAND_X0; x <= SAND_X1; x += 1) {
    const yStart = kind === "neat_pebbles" ? SAND_Y0 + 1 : SAND_Y0;
    const yEnd = kind === "neat_pebbles" ? SAND_Y0 + 1 : SAND_Y1;
    for (let y = yStart; y <= yEnd; y += 1) {
      if (y < SAND_Y0 || y > SAND_Y1) continue;
      if (!blocked.has(key(x, y))) {
        result.push({ x, y });
      }
    }
  }

  // Empty grass candidates near home (distance 3..6)
  for (let x = 0; x < MAP_WIDTH; x += 1) {
    for (let y = 0; y < MAP_HEIGHT; y += 1) {
      const dist = Math.max(Math.abs(x - homeAnchor.x), Math.abs(y - homeAnchor.y));
      if (dist < 3 || dist > 6) {
        continue;
      }
      const tile = ctx.rawTile(x, y);
      if (tile === null) {
        continue;
      }
      if (tile.terrain !== Terrain.Clearing && tile.terrain !== Terrain.Soil) {
        continue;
      }
      if (blocked.has(key(x, y))) {
        continue;
      }
      result.push({ x, y });
    }
  }

  return result;
}

export function refreshSurfaceAnomaly(
  ctx: WorldContext,
  nextDay: number,
  nextCells: readonly SaveTileDto[],
  nextBuildings: readonly SaveBuildingDto[],
  nextShells: readonly BeachShell[],
  nextDrift: BeachDriftState | null,
  nextCaveReturnedOnce: boolean,
  nextCaveLayer2ReturnedOnce: boolean,
  rng: () => number,
): SurfaceAnomalyState | null {
  // Check wet_clay_prints first, then neat_pebbles.
  if (nextCaveLayer2ReturnedOnce && rng() < 0.2) {
    const candidates = anomalyCandidatesForKind(
      ctx,
      "wet_clay_prints",
      nextCells,
      nextBuildings,
      nextShells,
      nextDrift,
    );
    if (candidates.length > 0) {
      const cell = candidates[Math.floor(rng() * candidates.length)] ?? candidates[0];
      if (cell !== undefined) {
        return { x: cell.x, y: cell.y, kind: "wet_clay_prints" };
      }
    }
  }

  if (nextDay >= 6 && nextCaveReturnedOnce && rng() < 0.15) {
    const candidates = anomalyCandidatesForKind(
      ctx,
      "neat_pebbles",
      nextCells,
      nextBuildings,
      nextShells,
      nextDrift,
    );
    if (candidates.length > 0) {
      const cell = candidates[Math.floor(rng() * candidates.length)] ?? candidates[0];
      if (cell !== undefined) {
        return { x: cell.x, y: cell.y, kind: "neat_pebbles" };
      }
    }
  }

  return null;
}
