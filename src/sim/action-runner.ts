import { advanceOvernight, type BuildingProgress, type InteriorPlot } from "./buildings.js";
import {
  advanceAnimals,
  cropSurvives,
  isMerchantDay,
  parseSprinklerTier,
  qualityPrice,
  seasonOf,
  seasonsOrAll,
  sprinklerOffsets,
  type BarnAnimal,
  type CropRules,
} from "./farm-rules.js";
import { findBehavior, type CropDef } from "./items.js";
import {
  applySave,
  captureSave,
  remainingRocks,
  restoreInventory,
  serializeSaveDto,
  writeSite,
} from "./save-codec.js";
import { refreshBeachShells, type BeachShell } from "./shells.js";
import {
  CommandResult,
  RejectReason,
  Terrain,
  type SaveBuildingDto,
  type SaveDto,
  type SaveGoodsDto,
  type SaveTileDto,
} from "./types.js";
import type { WorldContext } from "./world-state.js";

export interface ActionCostOptions {
  readonly stamina: number;
  readonly minutes: number;
  readonly dayEndOk: boolean;
  readonly onFaint?: () => void;
  readonly onDayEnd?: () => void;
  readonly ignoreDayEndSaveFailure?: boolean;
}

export interface TimedActionOptions extends ActionCostOptions {
  readonly checkDayBefore?: boolean;
  readonly gate?: () => CommandResult | null;
  readonly effect: () => boolean;
}

export function finishFaint(ctx: WorldContext, cleanup?: () => void): CommandResult {
  cleanup?.();
  const first = !ctx.state.faintHintSeen;
  ctx.state.faintHintSeen = true;
  if (!commitMorning(ctx)) {
    if (first) {
      ctx.state.faintHintSeen = false;
    }
    return ctx.reject(RejectReason.SaveFailed);
  }
  return CommandResult.success().withFaint(first);
}

export function commitActionCost(ctx: WorldContext, options: ActionCostOptions): CommandResult {
  ctx.state.stamina -= options.stamina;
  ctx.state.timeMinutes += options.minutes;
  ctx.touch();
  if (ctx.state.stamina === 0) {
    return finishFaint(ctx, options.onFaint);
  }
  if (ctx.state.timeMinutes >= ctx.content.balance.dayMinutes) {
    options.onDayEnd?.();
    const saved = commitMorning(ctx);
    if (!saved && options.ignoreDayEndSaveFailure !== true) {
      return ctx.reject(RejectReason.SaveFailed);
    }
    return ctx.done(RejectReason.DayEnded, options.dayEndOk);
  }
  return ctx.done(RejectReason.None, true);
}

export function runTimedAction(ctx: WorldContext, options: TimedActionOptions): CommandResult {
  if (ctx.state.isFishing) {
    return ctx.reject(RejectReason.AlreadyFishing);
  }
  if (options.checkDayBefore !== false && ctx.state.timeMinutes >= ctx.content.balance.dayMinutes) {
    commitMorning(ctx);
    return ctx.reject(RejectReason.DayEnded);
  }
  if (options.gate !== undefined) {
    const failed = options.gate();
    if (failed !== null) {
      return failed;
    }
  }
  if (ctx.state.stamina < options.stamina) {
    return ctx.reject(RejectReason.NotEnoughStamina);
  }
  const rejectBefore = ctx.state.lastReject;
  if (!options.effect()) {
    if (ctx.state.lastReject === rejectBefore) {
      ctx.state.lastReject = RejectReason.BadCell;
    }
    return CommandResult.fail(ctx.state.lastReject);
  }
  return commitActionCost(ctx, options);
}

export function advanceClock(ctx: WorldContext, realSeconds: number): CommandResult {
  if (realSeconds <= 0) {
    return ctx.done(RejectReason.None, true);
  }
  ctx.state.minuteFraction += realSeconds * ctx.content.balance.minutesPerRealSecond;
  const whole = Math.trunc(ctx.state.minuteFraction);
  ctx.state.minuteFraction -= whole;
  if (whole <= 0) {
    return ctx.done(RejectReason.None, true);
  }
  ctx.state.timeMinutes += whole;
  if (ctx.state.timeMinutes >= ctx.content.balance.dayMinutes) {
    ctx.state.isFishing = false;
    return commitMorning(ctx)
      ? ctx.done(RejectReason.DayEnded, true)
      : ctx.reject(RejectReason.SaveFailed);
  }
  return ctx.done(RejectReason.None, true);
}

// --- 6-phase morning pipeline ---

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

function growOvernight(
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

function sprinkle(ctx: WorldContext, cells: readonly SaveTileDto[]): SaveTileDto[] {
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

function growPlots(ctx: WorldContext, plots: readonly InteriorPlot[]): InteriorPlot[] {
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

// Phase 1: outdoor farm & greenhouse crop growth + sprinklers
function phaseFarmAndGreenhouse(
  ctx: WorldContext,
  cells: readonly SaveTileDto[],
  nextDay: number,
  seasonChanged: boolean,
): {
  readonly nextCells: SaveTileDto[];
  readonly grownGreenhouse: ReadonlyMap<string, InteriorPlot[]>;
} {
  const grown = cells.map((tile) => growOvernight(ctx, tile, nextDay, seasonChanged));
  const nextCells = sprinkle(ctx, grown);
  const grownGreenhouse = new Map<string, InteriorPlot[]>();
  for (const site of ctx.state.sites) {
    if (site.kind === "greenhouse") {
      grownGreenhouse.set(site.id, growPlots(ctx, site.plots));
    }
  }
  return { nextCells, grownGreenhouse };
}

// Phase 2: building jobs (demolish / relocate / home upgrade) & overnight construction progress
function phaseBuildingsAndJobs(ctx: WorldContext): ReadonlyMap<string, BuildingProgress> {
  ctx.resolveJobs();
  const progress = new Map<string, BuildingProgress>();
  for (const site of ctx.state.sites) {
    progress.set(
      site.id,
      advanceOvernight({ stage: site.stage, daysRemaining: site.daysRemaining }, site.buildDays),
    );
  }
  return progress;
}

// Phase 3: livestock feeding & egg/milk production, merged into next building snapshots
function phaseLivestock(
  ctx: WorldContext,
  buildingProgress: ReadonlyMap<string, BuildingProgress>,
  grownGreenhouse: ReadonlyMap<string, InteriorPlot[]>,
): { readonly animals: BarnAnimal[]; readonly nextBuildings: SaveBuildingDto[] } {
  const hayNow: Record<string, number> = {};
  for (const site of ctx.state.sites) {
    hayNow[site.id] = site.hay;
  }
  const animalStep = advanceAnimals(ctx.state.animals, hayNow, ctx.state.random01);
  const nextBuildings = ctx.state.sites.map((site) => {
    const progressed = buildingProgress.get(site.id) ?? {
      stage: site.stage,
      daysRemaining: site.daysRemaining,
    };
    const plots =
      site.kind === "greenhouse"
        ? (grownGreenhouse.get(site.id) ?? growPlots(ctx, site.plots))
        : site.plots.map((plot) => ({ ...plot }));
    return writeSite({
      ...site,
      stage: progressed.stage,
      daysRemaining: progressed.daysRemaining,
      hay: animalStep.hay[site.id] ?? site.hay,
      plots,
    });
  });
  return { animals: animalStep.animals, nextBuildings };
}

// Phase 4: merchant-day shipping bin settlement
function phaseShippingPayout(
  ctx: WorldContext,
  nextDay: number,
): { readonly shippedGold: number; readonly nextShipping: SaveGoodsDto[] } {
  const merchantMorning = isMerchantDay(nextDay);
  let shippedGold = 0;
  if (merchantMorning) {
    for (const stack of ctx.state.shipping) {
      shippedGold += qualityPrice(ctx.sellPrice(stack.id), stack.quality) * stack.count;
    }
  }
  const nextShipping = merchantMorning ? [] : ctx.state.shipping.map((stack) => ({ ...stack }));
  return { shippedGold, nextShipping };
}

// Phase 5: beach shell refresh
function phaseBeachShells(ctx: WorldContext): BeachShell[] {
  return refreshBeachShells(ctx.state.shells, ctx.content.balance.shells, ctx.state.random01);
}

// Phase 6: return player to bed, reset morning state, persist with rollback on write failure
function phaseMorningReset(
  ctx: WorldContext,
  captured: SaveDto,
  nextDay: number,
  nextCells: SaveTileDto[],
  animals: BarnAnimal[],
  nextBuildings: SaveBuildingDto[],
  shippedGold: number,
  nextShipping: SaveGoodsDto[],
  nextShells: BeachShell[],
): boolean {
  const after = captureSave(ctx);
  const next: SaveDto = {
    ...after,
    openingStay: ctx.state.restTold ? false : captured.openingStay,
    indoors: true,
    location: "tent",
    day: nextDay,
    rodGift:
      captured.rodGift === "ready" && !isMerchantDay(nextDay) ? "waitMerchant" : captured.rodGift,
    timeMinutes: 0,
    stamina: ctx.content.balance.staminaMax,
    gold: after.gold + shippedGold,
    cells: nextCells,
    wateringCharges: ctx.state.wateringCharges,
    hayCoop: 0,
    hayBarn: 0,
    animals,
    buildings: nextBuildings,
    home: writeSite(ctx.state.homeSite),
    furniture: ctx.state.furniture.map((piece) => ({ ...piece })),
    shipping: nextShipping,
    rocks: remainingRocks(ctx),
    shells: nextShells,
  };

  if (ctx.state.saveStorage !== null && !ctx.state.saveStorage.write(serializeSaveDto(next))) {
    applySave(ctx, captured);
    restoreInventory(ctx, captured);
    return false;
  }

  applySave(ctx, next);
  ctx.state.minuteFraction = 0;
  ctx.touch();
  return true;
}

export function commitMorning(ctx: WorldContext): boolean {
  const captured = captureSave(ctx);
  const nextDay = captured.day + 1;
  const seasonChanged = seasonOf(nextDay) !== seasonOf(captured.day);

  const { nextCells, grownGreenhouse } = phaseFarmAndGreenhouse(
    ctx,
    captured.cells,
    nextDay,
    seasonChanged,
  );
  const buildingProgress = phaseBuildingsAndJobs(ctx);
  const { animals, nextBuildings } = phaseLivestock(ctx, buildingProgress, grownGreenhouse);
  const { shippedGold, nextShipping } = phaseShippingPayout(ctx, nextDay);
  const nextShells = phaseBeachShells(ctx);

  return phaseMorningReset(
    ctx,
    captured,
    nextDay,
    nextCells,
    animals,
    nextBuildings,
    shippedGold,
    nextShipping,
    nextShells,
  );
}
