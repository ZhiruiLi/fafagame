import { runTimedAction } from "./action-runner.js";
import { plotAt, type InteriorPlot, type PlacedBuilding } from "./buildings.js";
import { holdingTool, selectedSeedCrop, wateringCapacity } from "./commerce-and-bag.js";
import { clearSurfaceAnomalyAt, tryDiscoverRelic } from "./drift-and-anomalies.js";
import {
  canPlantCrop,
  cropSurvives,
  parseSprinklerTier,
  seasonsOrAll,
  sprinklerOffsets,
  stepDir,
  toolFootprint,
  type CropRules,
} from "./farm-rules.js";
import { createEmptyTile } from "./island-map.js";
import { findBehavior, type CropDef } from "./items.js";
import { FarmStep, noteFarm } from "./quest-blackboard.js";
import { eligibleSandCells, type BeachShell } from "./shells.js";
import {
  RejectReason,
  Terrain,
  sameCell,
  type Cell,
  type CommandResult,
  type SaveTileDto,
  type Tile,
} from "./types.js";
import type { WorldContext } from "./world-state.js";

function toCropRules(crop: CropDef): CropRules {
  return {
    seasons: seasonsOrAll(crop.seasons),
    growthDays: crop.growthDays,
    regrowDays: crop.regrowDays,
    minYield: crop.minYield,
    extraChance: crop.extraChance,
    greenhouseOnly: crop.greenhouseOnly,
  };
}

function harvestAmount(ctx: WorldContext, crop: CropDef): number {
  return crop.extraChance > 0 && ctx.state.random01() < crop.extraChance
    ? crop.minYield + 1
    : crop.minYield;
}

function isGreenhouse(tile: Tile): boolean {
  return tile.terrain === Terrain.Greenhouse;
}

function isFarmSoil(tile: Tile): boolean {
  return tile.terrain === Terrain.Soil || tile.terrain === Terrain.Greenhouse;
}

function terrainMatches(actual: Terrain, expected: Terrain): boolean {
  if (expected === Terrain.Soil) {
    return actual === Terrain.Soil || actual === Terrain.Greenhouse;
  }
  return actual === expected;
}

function checkCellGate(ctx: WorldContext, cell: Cell, terrain: Terrain): CommandResult | null {
  const tile = ctx.rawTile(cell.x, cell.y);
  if (tile === null || !ctx.inReach(cell) || !terrainMatches(tile.terrain, terrain)) {
    return ctx.reject(RejectReason.BadCell);
  }
  return null;
}

function work(
  ctx: WorldContext,
  cell: Cell,
  terrain: Terrain,
  stamina: number,
  minutes: number,
  effect: (tile: Tile) => boolean,
): CommandResult {
  let target: Tile | null = null;
  return runTimedAction(ctx, {
    stamina,
    minutes,
    dayEndOk: true,
    gate: () => {
      const failed = checkCellGate(ctx, cell, terrain);
      if (failed !== null) {
        return failed;
      }
      target = ctx.rawTile(cell.x, cell.y);
      return target === null ? ctx.reject(RejectReason.BadCell) : null;
    },
    effect: () => (target !== null ? effect(target) : false),
  });
}

export function clearRockTileToSoil(tile: Tile): boolean {
  if (tile.terrain !== Terrain.Rock) {
    return false;
  }
  tile.terrain = Terrain.Soil;
  tile.tilled = false;
  tile.watered = false;
  tile.hasCrop = false;
  tile.growth = 0;
  tile.cropId = "";
  tile.fruit = false;
  tile.regrowLeft = 0;
  tile.sprinkler = null;
  return true;
}

export function growthLimit(ctx: WorldContext, cropId: string | null): number {
  const crop = ctx.content.catalog.findCrop(
    cropId === null || cropId.length === 0 ? "taro" : cropId,
  );
  return crop !== null ? crop.growthDays : ctx.content.catalog.requireCrop("taro").growthDays;
}

export function isMature(ctx: WorldContext, cell: Cell): boolean {
  const tile = ctx.rawTile(cell.x, cell.y) ?? createEmptyTile(Terrain.Tree);
  if (!tile.hasCrop || tile.regrowLeft > 0) {
    return false;
  }
  return tile.growth >= growthLimit(ctx, tile.cropId);
}

export function rockCells(ctx: WorldContext): readonly Cell[] {
  return ctx.content.rocks.filter(
    (cell) => (ctx.rawTile(cell.x, cell.y)?.terrain ?? Terrain.Tree) === Terrain.Rock,
  );
}

export function smashedRockCells(ctx: WorldContext): readonly Cell[] {
  return ctx.content.rocks.filter(
    (cell) => (ctx.rawTile(cell.x, cell.y)?.terrain ?? Terrain.Tree) === Terrain.Soil,
  );
}

export function shellAt(ctx: WorldContext, cell: Cell): string | null {
  const found = ctx.state.shells.find((shell) => shell.x === cell.x && shell.y === cell.y);
  return found === undefined ? null : found.itemId;
}

export function eligibleSandCount(ctx: WorldContext): number {
  return eligibleSandCells(
    ctx.state.shells,
    ctx.content.balance.shells.spacing,
    ctx.state.beachDrift,
  ).length;
}

export function till(ctx: WorldContext, cell: Cell): CommandResult {
  if (!holdingTool(ctx, "till")) {
    return ctx.reject(RejectReason.BadCell);
  }
  const heldStack = ctx.state.inventory.slot(ctx.state.selectedSlot);
  const held = heldStack === null ? null : ctx.content.catalog.find(heldStack.id);
  const tool = held !== null ? findBehavior(held, "tool") : null;
  const reach = tool?.reach ?? "single";
  const tiles =
    reach === "single" ? [cell] : toolFootprint(cell, stepDir(ctx.playerCell(), cell), reach);
  return work(
    ctx,
    cell,
    Terrain.Soil,
    ctx.content.balance.staminaCost.till,
    ctx.content.balance.minuteCost.till,
    () => {
      let tilled = 0;
      for (const spot of tiles) {
        const tile = ctx.rawTile(spot.x, spot.y);
        if (tile === null || !isFarmSoil(tile) || tile.tilled || tile.sprinkler !== null) {
          continue;
        }
        tile.tilled = true;
        clearSurfaceAnomalyAt(ctx, spot);
        tilled += 1;
      }
      if (tilled === 0) {
        return false;
      }
      tryDiscoverRelic(ctx, "till");
      noteFarm(ctx, FarmStep.Till);
      return true;
    },
  );
}

export function plant(ctx: WorldContext, cell: Cell): CommandResult {
  const crop = selectedSeedCrop(ctx);
  if (crop === null) {
    return ctx.reject(RejectReason.MissingSeed);
  }
  return work(
    ctx,
    cell,
    Terrain.Soil,
    ctx.content.balance.staminaCost.plant,
    ctx.content.balance.minuteCost.plant,
    (tile) => {
      if (!tile.tilled || tile.hasCrop || tile.sprinkler !== null) {
        return false;
      }
      const rules = ctx.content.catalog.findCrop(crop);
      if (rules === null || !canPlantCrop(toCropRules(rules), ctx.state.day, isGreenhouse(tile))) {
        ctx.state.lastReject = RejectReason.OutOfSeason;
        return false;
      }
      if (!ctx.state.inventory.tryRemoveFromSlot(ctx.state.selectedSlot, 1)) {
        ctx.state.lastReject = RejectReason.MissingSeed;
        return false;
      }
      tile.hasCrop = true;
      tile.cropId = crop;
      tile.growth = 0;
      tile.regrowLeft = 0;
      noteFarm(ctx, FarmStep.Plant);
      return true;
    },
  );
}

export function water(ctx: WorldContext, cell: Cell): CommandResult {
  if (!holdingTool(ctx, "water")) {
    return ctx.reject(RejectReason.BadCell);
  }
  if (ctx.state.wateringCharges <= 0) {
    return ctx.reject(RejectReason.EmptyCan);
  }
  const heldStack = ctx.state.inventory.slot(ctx.state.selectedSlot);
  const held = heldStack === null ? null : ctx.content.catalog.find(heldStack.id);
  const tool = held !== null ? findBehavior(held, "tool") : null;
  const reach = tool?.reach ?? "single";
  const tiles =
    reach === "single" ? [cell] : toolFootprint(cell, stepDir(ctx.playerCell(), cell), reach);
  return work(
    ctx,
    cell,
    Terrain.Soil,
    ctx.content.balance.staminaCost.water,
    ctx.content.balance.minuteCost.water,
    () => {
      let watered = 0;
      for (const spot of tiles) {
        if (ctx.state.wateringCharges <= 0) {
          break;
        }
        const tile = ctx.rawTile(spot.x, spot.y);
        if (tile === null || !isFarmSoil(tile) || !tile.tilled || tile.watered) {
          continue;
        }
        tile.watered = true;
        ctx.state.wateringCharges -= 1;
        watered += 1;
      }
      if (watered === 0) {
        return false;
      }
      noteFarm(ctx, FarmStep.Water);
      return true;
    },
  );
}

export function harvest(ctx: WorldContext, cell: Cell): CommandResult {
  return work(
    ctx,
    cell,
    Terrain.Soil,
    ctx.content.balance.staminaCost.harvest,
    ctx.content.balance.minuteCost.harvest,
    (tile) => {
      if (!tile.hasCrop) {
        ctx.state.lastReject = RejectReason.NoCrop;
        return false;
      }
      const crop = ctx.content.catalog.findCrop(tile.cropId.length === 0 ? "taro" : tile.cropId);
      if (crop === null) {
        ctx.state.lastReject = RejectReason.NoCrop;
        return false;
      }
      if (tile.growth < crop.growthDays || tile.regrowLeft > 0) {
        ctx.state.lastReject = RejectReason.NotMature;
        return false;
      }
      const amount = harvestAmount(ctx, crop);
      if (!ctx.canGive(crop.produce, amount)) {
        ctx.state.lastReject = RejectReason.InventoryFull;
        return false;
      }
      if (crop.regrowDays > 0) {
        tile.regrowLeft = crop.regrowDays;
        tile.watered = false;
      } else {
        tile.hasCrop = false;
        tile.growth = 0;
        tile.cropId = "";
        tile.regrowLeft = 0;
        tile.watered = false;
      }
      ctx.give(crop.produce, amount);
      return true;
    },
  );
}

export function forage(ctx: WorldContext, cell: Cell): CommandResult {
  return work(
    ctx,
    cell,
    Terrain.Bush,
    ctx.content.balance.staminaCost.forage,
    ctx.content.balance.minuteCost.forage,
    (tile) => {
      if (!tile.fruit) {
        return false;
      }
      if (!ctx.canGive(ctx.content.catalog.bushProduce, 1)) {
        ctx.state.lastReject = RejectReason.InventoryFull;
        return false;
      }
      tile.fruit = false;
      tile.fruitReadyDay = ctx.state.day + ctx.content.balance.fruitRegrowDays;
      ctx.give(ctx.content.catalog.bushProduce, 1);
      return true;
    },
  );
}

export function isCaveEntranceCellEmpty(ctx: WorldContext): boolean {
  const cell = ctx.content.caveEntranceCell;
  const tile = ctx.rawTile(cell.x, cell.y);
  if (tile === null) {
    return false;
  }
  if (tile.hasCrop || (tile.sprinkler !== null && tile.sprinkler.length > 0)) {
    return false;
  }
  return !ctx.reservedCells(null).some((taken) => sameCell(taken, cell));
}

export function tryRevealPendingCaveEntrance(ctx: WorldContext): boolean {
  if (!ctx.state.caveEntrancePending || ctx.state.caveRevealed) {
    return false;
  }
  if (!isCaveEntranceCellEmpty(ctx)) {
    return false;
  }
  const tile = ctx.rawTile(ctx.content.caveEntranceCell.x, ctx.content.caveEntranceCell.y);
  if (tile === null) {
    return false;
  }
  tile.terrain = Terrain.CaveEntrance;
  tile.tilled = false;
  tile.watered = false;
  tile.hasCrop = false;
  tile.growth = 0;
  tile.cropId = "";
  tile.fruit = false;
  tile.regrowLeft = 0;
  tile.sprinkler = null;
  ctx.state.caveRevealed = true;
  ctx.state.caveEntrancePending = false;
  return true;
}

export function smashRock(ctx: WorldContext, cell: Cell): CommandResult {
  if (!holdingTool(ctx, "smash")) {
    return ctx.reject(RejectReason.BadCell);
  }
  const heldId = ctx.state.inventory.slot(ctx.state.selectedSlot)?.id;
  const staminaCost =
    heldId === "hammer_copper"
      ? Math.max(1, ctx.content.balance.staminaCost.smash - 2)
      : ctx.content.balance.staminaCost.smash;
  const isEntrance = sameCell(cell, ctx.content.caveEntranceCell);
  return work(
    ctx,
    cell,
    Terrain.Rock,
    staminaCost,
    ctx.content.balance.minuteCost.smash,
    (tile) => {
      if (!clearRockTileToSoil(tile)) {
        return false;
      }
      if (isEntrance) {
        tile.terrain = Terrain.CaveEntrance;
        ctx.state.caveRevealed = true;
        ctx.state.caveEntrancePending = false;
      }
      return true;
    },
  );
}

export function pickShell(ctx: WorldContext, cell: Cell): CommandResult {
  let foundIndex = -1;
  let foundShell: BeachShell | undefined;
  return runTimedAction(ctx, {
    stamina: ctx.content.balance.staminaCost.pickShell,
    minutes: ctx.content.balance.minuteCost.pickShell,
    dayEndOk: true,
    gate: () => {
      if (!ctx.inReach(cell)) {
        return ctx.reject(RejectReason.BadCell);
      }
      foundIndex = ctx.state.shells.findIndex((shell) => shell.x === cell.x && shell.y === cell.y);
      foundShell = foundIndex < 0 ? undefined : ctx.state.shells[foundIndex];
      return foundShell === undefined ? ctx.reject(RejectReason.BadCell) : null;
    },
    effect: () => {
      if (foundShell === undefined || foundIndex < 0) {
        return false;
      }
      if (!ctx.canGive(foundShell.itemId, 1)) {
        ctx.state.lastReject = RejectReason.InventoryFull;
        return false;
      }
      ctx.state.shells.splice(foundIndex, 1);
      ctx.give(foundShell.itemId, 1);
      return true;
    },
  });
}

export function refillCan(ctx: WorldContext, cell: Cell): CommandResult {
  if (!holdingTool(ctx, "water")) {
    return ctx.reject(RejectReason.BadCell);
  }
  const terrain = ctx.rawTile(cell.x, cell.y)?.terrain ?? Terrain.Tree;
  if (terrain !== Terrain.Pond || !ctx.inReach(cell)) {
    return ctx.reject(RejectReason.BadCell);
  }
  ctx.state.wateringCharges = wateringCapacity(ctx);
  ctx.touch();
  return ctx.done(RejectReason.None, true);
}

export function placeSprinkler(ctx: WorldContext, cell: Cell): CommandResult {
  const heldStack = ctx.state.inventory.slot(ctx.state.selectedSlot);
  const held = heldStack === null ? null : ctx.content.catalog.find(heldStack.id);
  const place = held === null ? null : findBehavior(held, "placeable");
  if (held === null || place === null) {
    return ctx.reject(RejectReason.BadCell);
  }
  if (place.kind !== "sprinkler") {
    return ctx.reject(RejectReason.BadCell);
  }
  const itemId = held.id;
  return work(ctx, cell, Terrain.Soil, 0, 0, (tile) => {
    if (!tile.tilled || tile.hasCrop || tile.sprinkler !== null) {
      return false;
    }
    if (!ctx.state.inventory.tryRemoveFromSlot(ctx.state.selectedSlot, 1)) {
      return false;
    }
    tile.sprinkler = itemId;
    clearSurfaceAnomalyAt(ctx, cell);
    return true;
  });
}

export function beginFishing(ctx: WorldContext, cell: Cell): CommandResult {
  if (ctx.state.isFishing) {
    return ctx.reject(RejectReason.AlreadyFishing);
  }
  if (!holdingTool(ctx, "fish")) {
    return ctx.reject(RejectReason.BadCell);
  }
  return runTimedAction(ctx, {
    stamina: ctx.content.balance.staminaCost.fish,
    minutes: ctx.content.balance.minuteCost.fish,
    dayEndOk: false,
    ignoreDayEndSaveFailure: true,
    gate: () => checkCellGate(ctx, cell, Terrain.Fishing),
    effect: () => {
      ctx.state.isFishing = true;
      return true;
    },
    onFaint: () => {
      ctx.state.isFishing = false;
    },
    onDayEnd: () => {
      ctx.state.isFishing = false;
    },
  });
}

export function resolveFishing(ctx: WorldContext, hooked: boolean): CommandResult {
  if (!ctx.state.isFishing) {
    return ctx.reject(RejectReason.BadCell);
  }
  ctx.state.isFishing = false;
  if (hooked && !ctx.give(ctx.content.catalog.fishProduce, 1)) {
    return ctx.reject(RejectReason.InventoryFull);
  }
  ctx.touch();
  return ctx.done(RejectReason.None, true);
}

export function workPlot(
  ctx: WorldContext,
  _plot: InteriorPlot,
  stamina: number,
  minutes: number,
  effect: () => boolean,
): CommandResult {
  return runTimedAction(ctx, {
    stamina,
    minutes,
    dayEndOk: false,
    checkDayBefore: false,
    effect,
  });
}

export function useGreenhouseCell(
  ctx: WorldContext,
  site: PlacedBuilding,
  cell: Cell,
): CommandResult {
  const plot = plotAt(site.plots, cell);
  if (plot === null) {
    return ctx.reject(RejectReason.BadCell);
  }
  if (holdingTool(ctx, "till")) {
    return workPlot(
      ctx,
      plot,
      ctx.content.balance.staminaCost.till,
      ctx.content.balance.minuteCost.till,
      () => {
        if (plot.tilled || plot.sprinkler !== null) {
          return false;
        }
        plot.tilled = true;
        noteFarm(ctx, FarmStep.Till);
        return true;
      },
    );
  }
  if (holdingTool(ctx, "water")) {
    return workPlot(
      ctx,
      plot,
      ctx.content.balance.staminaCost.water,
      ctx.content.balance.minuteCost.water,
      () => {
        if (!plot.tilled || plot.watered) {
          return false;
        }
        if (ctx.state.wateringCharges <= 0) {
          ctx.state.lastReject = RejectReason.EmptyCan;
          return false;
        }
        ctx.state.wateringCharges -= 1;
        plot.watered = true;
        noteFarm(ctx, FarmStep.Water);
        return true;
      },
    );
  }
  const heldStack = ctx.state.inventory.slot(ctx.state.selectedSlot);
  const held = heldStack === null ? null : ctx.content.catalog.find(heldStack.id);
  const seed = held === null ? null : findBehavior(held, "seed");
  if (held !== null && seed !== null) {
    const crop = ctx.content.catalog.findCrop(seed.crop);
    if (crop === null || !canPlantCrop(toCropRules(crop), ctx.state.day, true)) {
      return ctx.reject(RejectReason.OutOfSeason);
    }
    return workPlot(
      ctx,
      plot,
      ctx.content.balance.staminaCost.plant,
      ctx.content.balance.minuteCost.plant,
      () => {
        if (!plot.tilled || plot.hasCrop || plot.sprinkler !== null) {
          return false;
        }
        if (!ctx.state.inventory.tryRemoveFromSlot(ctx.state.selectedSlot, 1)) {
          ctx.state.lastReject = RejectReason.MissingSeed;
          return false;
        }
        plot.hasCrop = true;
        plot.cropId = crop.id;
        plot.growth = 0;
        noteFarm(ctx, FarmStep.Plant);
        return true;
      },
    );
  }
  const place = held === null ? null : findBehavior(held, "placeable");
  if (held !== null && place?.kind === "sprinkler") {
    return workPlot(ctx, plot, 0, 0, () => {
      if (!plot.tilled || plot.hasCrop || plot.sprinkler !== null) {
        return false;
      }
      if (!ctx.state.inventory.tryRemoveFromSlot(ctx.state.selectedSlot, 1)) {
        return false;
      }
      plot.sprinkler = held.id;
      return true;
    });
  }
  if (!plot.hasCrop) {
    return ctx.reject(RejectReason.NoCrop);
  }
  const crop = ctx.content.catalog.findCrop(plot.cropId);
  if (crop === null || plot.growth < crop.growthDays || plot.regrowLeft > 0) {
    return ctx.reject(RejectReason.NotMature);
  }
  const amount = harvestAmount(ctx, crop);
  if (!ctx.canGive(crop.produce, amount)) {
    return ctx.reject(RejectReason.InventoryFull);
  }
  ctx.give(crop.produce, amount);
  if (crop.regrowDays > 0) {
    plot.regrowLeft = crop.regrowDays;
  } else {
    plot.hasCrop = false;
    plot.cropId = "";
    plot.growth = 0;
  }
  ctx.touch();
  return ctx.done(RejectReason.None, true);
}

export function interiorPlot(ctx: WorldContext, cell: Cell): InteriorPlot | null {
  const site = ctx.state.sites.find((entry) => entry.id === ctx.state.placeId);
  if (site?.kind !== "greenhouse") {
    return null;
  }
  const plot = plotAt(site.plots, cell);
  return plot === null ? null : { ...plot };
}

// --- Overnight growth & sprinklers ---

export function growOvernight(
  ctx: WorldContext,
  tile: SaveTileDto,
  nextDay: number,
  seasonChanged: boolean,
): SaveTileDto {
  const terrain = ctx.rawTile(tile.x, tile.y)?.terrain ?? Terrain.Tree;
  const greenhouse = terrain === Terrain.Greenhouse;
  const farm = terrain === Terrain.Soil || greenhouse;
  let growth = tile.growth;
  let hasCrop = tile.hasCrop;
  let cropId = tile.cropId ?? "";
  let regrowLeft = tile.regrowLeft ?? 0;
  if (hasCrop && cropId.length === 0) {
    cropId = "taro";
  }
  const crop = hasCrop ? ctx.content.catalog.findCrop(cropId) : null;
  if (farm && crop !== null && tile.watered) {
    if (growth < crop.growthDays) {
      growth += 1;
    } else if (regrowLeft > 0) {
      regrowLeft -= 1;
    }
  }
  if (
    farm &&
    crop !== null &&
    seasonChanged &&
    !cropSurvives(toCropRules(crop), nextDay, greenhouse)
  ) {
    hasCrop = false;
    growth = 0;
    cropId = "";
    regrowLeft = 0;
  }
  let fruit = tile.fruit;
  if (terrain === Terrain.Bush && !fruit && nextDay >= tile.fruitReadyDay) {
    fruit = true;
  }
  return {
    x: tile.x,
    y: tile.y,
    tilled: tile.tilled,
    watered: false,
    hasCrop,
    growth,
    cropId: cropId.length === 0 ? null : cropId,
    fruit,
    fruitReadyDay: tile.fruitReadyDay,
    regrowLeft,
    sprinkler: tile.sprinkler ?? null,
  };
}

export function sprinkle(ctx: WorldContext, cells: readonly SaveTileDto[]): SaveTileDto[] {
  const watered = new Set<string>();
  for (const tile of cells) {
    if (tile.sprinkler === undefined || tile.sprinkler === null || tile.sprinkler.length === 0) {
      continue;
    }
    const def = ctx.content.catalog.find(tile.sprinkler);
    const place = def !== null ? findBehavior(def, "placeable") : null;
    const tier = parseSprinklerTier(place?.home ?? "");
    if (tier === null) {
      continue;
    }
    for (const offset of sprinklerOffsets(tier)) {
      watered.add(`${tile.x + offset.x},${tile.y + offset.y}`);
    }
  }
  return cells.map((tile) => {
    const terrain = ctx.rawTile(tile.x, tile.y)?.terrain;
    const farm = terrain === Terrain.Soil || terrain === Terrain.Greenhouse;
    if (!farm || !tile.tilled || !watered.has(`${tile.x},${tile.y}`)) {
      return tile;
    }
    return { ...tile, watered: true };
  });
}

export function growPlots(ctx: WorldContext, plots: readonly InteriorPlot[]): InteriorPlot[] {
  const next = plots.map((plot) => {
    const copy = { ...plot, watered: false };
    const crop = copy.hasCrop ? ctx.content.catalog.findCrop(copy.cropId) : null;
    if (crop !== null && plot.watered) {
      if (copy.growth < crop.growthDays) {
        copy.growth += 1;
      } else if (copy.regrowLeft > 0) {
        copy.regrowLeft -= 1;
      }
    }
    return copy;
  });
  const watered = new Set<number>();
  next.forEach((plot, index) => {
    if (plot.sprinkler === null) {
      return;
    }
    const def = ctx.content.catalog.find(plot.sprinkler);
    const place = def !== null ? findBehavior(def, "placeable") : null;
    const tier = parseSprinklerTier(place?.home ?? "");
    if (tier === null) {
      return;
    }
    const origin = { x: index % 3, y: Math.floor(index / 3) };
    for (const offset of sprinklerOffsets(tier)) {
      const x = origin.x + offset.x;
      const y = origin.y + offset.y;
      if (x >= 0 && y >= 0 && x <= 2 && y <= 2) {
        watered.add(y * 3 + x);
      }
    }
  });
  return next.map((plot, index) =>
    plot.tilled && watered.has(index) ? { ...plot, watered: true } : plot,
  );
}
